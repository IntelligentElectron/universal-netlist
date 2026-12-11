/**
 * Draw one KiCad sheet instance as SVG, from its `.kicad_sch` file.
 *
 * The drawing works in the file's millimetres (y down) and is scaled once to
 * the SVG's mils, the unit every page tool uses. Symbols are drawn from the
 * file's embedded `lib_symbols`, placed with the same transform the
 * connectivity engine uses, so pins land where `query_page` puts them.
 */

import { childByTag, childrenByTag, parseSexpr, type SExpr } from "../sexpr.js";
import { kicadAdvance } from "../../../boards/kicad/glyphs.js";
import { faceAdvance, FACE_EM } from "./face-widths.js";
import { symbolTransform, type Point } from "./connectivity.js";
import { DEFAULT_DRAWING_SHEET, layoutDrawingSheet, type DrawingSheet } from "./drawing-sheet.js";
import { DEFAULT_PPI, imageSvg } from "./image.js";

type Node = SExpr[];

const WIRE = "#008400";
const BUS = "#0000a4";
const BODY = "#840000";
const FILL = "#ffffc2";
const PIN_NAME = "#006464";
const PIN_NUMBER = "#a90000";
const FIELD = "#006464";
const TEXT = "#000000";
const LABEL = "#000000";
const GLOBAL = "#840000";
const SHEET = "#840084";
const BORDER = "#840000";
const FLAG = "#484848";
const FLAG_FIELD = "#840084";
const RULE_AREA = "#ff0000";

/** Text smaller than this (0.1 mm, 4 mil) is not drawn. */
const MIN_TEXT_MM = 0.1;

/** Millimetres per mil. */
const MM_PER_MIL = 0.0254;

/** The size of a pin's graphic, in millimetres, when a project states none: KiCad's 25 mil. */
export const PIN_SYMBOL_SIZE = 25 * MM_PER_MIL;

const num = (node: SExpr | undefined): number => {
  const value = typeof node === "string" ? Number(node) : NaN;
  return Number.isFinite(value) ? value : 0;
};
const str = (node: SExpr | undefined): string => (typeof node === "string" ? node : "");
const at = (node: Node | undefined): Point => ({ x: num(node?.[1]), y: num(node?.[2]) });
const n = (v: number): string => String(Math.round(v * 1000) / 1000);
const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** `text` with each `${NAME}` KiCad resolves replaced, as deep as KiCad goes; others stay as written. */
export const expand = (
  text: string,
  variable: (token: string) => string | undefined,
  depth = 0
): string =>
  text.includes("${")
    ? text.replace(/\$\{([^${}]+)\}/g, (raw, token: string) => {
        // An ERC directive (`${ERC_ERROR ...}`, `${ERC_WARNING ...}`) shows nothing.
        if (/^ERC_(ERROR|WARNING)\b/.test(token)) return "";
        const value = variable(token);
        return value === undefined ? raw : depth < 10 ? expand(value, variable, depth + 1) : value;
      })
    : text;

/** One sheet instance, as the design gives it. */
export interface SheetContext {
  /** The instance path by uuids (`/<root>/<sheet>`), which picks each symbol's reference and unit. */
  uuidPath: string;
  /** The sheet size in millimetres, and its name (`A4`, `User`). */
  paper: { width: number; height: number; name?: string };
  /** The project's size for pin graphics in millimetres; 0 sizes them from each pin's text. */
  pinSymbolSize?: number;
  /** Each symbol's reference, unit, value and footprint on this instance, by uuid. */
  symbols?: ReadonlyMap<
    string,
    { reference: string; unit: number; value: string; footprint: string }
  >;
  /** A text variable outside any symbol: the sheet's, the page's, the title block's, the project's. */
  variable?: (token: string) => string | undefined;
  /**
   * When the project shows intersheet references, the text a global label of
   * this name shows: the other pages it is on.
   */
  intersheetRefs?: (label: string) => string;
  /** How the project marks a unit after its reference (`subpart_id_separator`, `subpart_first_id`). */
  subpart?: { separator?: string; firstId?: number };
  /** The drawing sheet the project names; KiCad's default when absent. */
  drawingSheet?: DrawingSheet;
  /** Whether this is the design's first page, which a drawing sheet's page options tell apart. */
  firstPage?: boolean;
}

/** `(tag)`, `(tag yes)` or a bare `tag` among a node's children. */
const yes = (node: Node, tag: string): boolean =>
  node.some((c) => c === tag || (Array.isArray(c) && c[0] === tag && c[1] !== "no"));

/** `hide`, `(hide)` or `(hide yes)` among a node's children, or in its `effects`. */
const hidden = (node: Node): boolean => {
  const own = (n: Node) =>
    n.some((c) => c === "hide" || (Array.isArray(c) && c[0] === "hide" && c[1] !== "no"));
  return own(node) || own(childByTag(node, "effects") ?? []);
};

interface TextStyle {
  size: number;
  h: "start" | "middle" | "end";
  v: "top" | "middle" | "bottom";
  bold?: boolean;
  italic?: boolean;
}

/** A text's size and justification from its `effects`; KiCad centres text by default. */
const style = (
  node: Node,
  h: TextStyle["h"] = "middle",
  v: TextStyle["v"] = "middle"
): TextStyle => {
  const effects = childByTag(node, "effects");
  // A size of 0 is a size: KiCad draws such text not at all, and only a missing size is 1.27.
  const sized = childByTag(childByTag(effects, "font"), "size");
  const size = sized ? num(sized[1]) : 1.27;
  const justify = childByTag(effects, "justify") ?? [];
  return {
    size,
    h: justify.includes("left") ? "start" : justify.includes("right") ? "end" : h,
    v: justify.includes("top") ? "top" : justify.includes("bottom") ? "bottom" : v,
  };
};

/**
 * `text` in today's overbar markup, `~{...}`, from the markup of files before
 * format 20210606, where each `~` turns the overbar on or off, a space, `}` or
 * `)` ends it, and `~~` is a tilde: KiCad's own conversion on reading them.
 */
export function newOverbar(text: string): string {
  if (text === "~") return text;
  let out = "";
  let over = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === "~") {
      if (text[i + 1] === "~") {
        out += text[i + 2] === "{" ? "~~{}" : "~";
        i++;
      } else if (text[i + 1] === "{") {
        return text;
      } else {
        out += over ? "}" : "~{";
        over = !over;
      }
      continue;
    }
    if (over && (c === " " || c === "}" || c === ")")) {
      out += "}";
      over = false;
    }
    out += c;
  }
  return over ? `${out}}` : out;
}

/** Set while drawing a file older than format 20210606, whose texts use the old overbar markup. */
let oldOverbars = false;

/** One text, possibly several lines, drawn at `p` turned `angle` degrees counterclockwise. */
function textSvg(text: string, p: Point, angle: number, s: TextStyle, colour: string): string {
  // Libraries hide pin names and numbers by sizing them to a mil or so; KiCad shows nothing.
  if (!text || s.size < MIN_TEXT_MM) return "";
  if (oldOverbars) text = newOverbar(text);
  // KiCad markup: _{sub} and ^{super} are drawn as plain text, ~{name} with an overbar.
  const lines = text.replace(/[_^]\{([^}]*)\}/g, "$1").split("\n");
  const marked = (line: string) =>
    line
      .split(/~\{([^}]*)\}/)
      .map((part, i) =>
        i % 2 ? `<tspan text-decoration="overline">${esc(part)}</tspan>` : esc(part)
      )
      .join("");
  // Liberation Sans' cap height is about 0.72 em; KiCad's size is the cap height.
  const em = s.size / 0.72;
  const lineHeight = em * 1.15;
  const first =
    s.v === "top"
      ? s.size
      : s.v === "middle"
        ? s.size / 2 - ((lines.length - 1) * lineHeight) / 2
        : -(lines.length - 1) * lineHeight;
  const turn = ((angle % 360) + 360) % 360;
  const rotate = turn ? ` transform="rotate(${n(-turn)} ${n(p.x)} ${n(p.y)})"` : "";
  const spans = lines
    .map(
      (line, i) =>
        `<tspan x="${n(p.x)}" y="${n(p.y + first + i * lineHeight)}">${marked(line)}</tspan>`
    )
    .join("");
  const face = (s.bold ? ` font-weight="bold"` : "") + (s.italic ? ` font-style="italic"` : "");
  return `<text font-size="${n(em)}" fill="${colour}" text-anchor="${s.h}"${face}${rotate}>${spans}</text>`;
}

/** The circle through three points, as an SVG arc path from the first to the last. */
function arcPath(a: Point, m: Point, b: Point): string {
  const d = 2 * (a.x * (m.y - b.y) + m.x * (b.y - a.y) + b.x * (a.y - m.y));
  if (Math.abs(d) < 1e-9) return `M${n(a.x)} ${n(a.y)}L${n(b.x)} ${n(b.y)}`;
  const sq = (p: Point) => p.x * p.x + p.y * p.y;
  const cx = (sq(a) * (m.y - b.y) + sq(m) * (b.y - a.y) + sq(b) * (a.y - m.y)) / d;
  const cy = (sq(a) * (b.x - m.x) + sq(m) * (a.x - b.x) + sq(b) * (m.x - a.x)) / d;
  const r = Math.hypot(a.x - cx, a.y - cy);
  const cross = (m.x - a.x) * (b.y - a.y) - (m.y - a.y) * (b.x - a.x);
  // The mid point decides the side: the arc through it is the long one when it lies past the chord's centre.
  const chordMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const large = Math.hypot(m.x - chordMid.x, m.y - chordMid.y) > r ? 1 : 0;
  // SVG sweeps clockwise on the page (y down) with flag 1: the turn from a through m to b.
  const sweep = cross > 0 ? 1 : 0;
  return `M${n(a.x)} ${n(a.y)}A${n(r)} ${n(r)} 0 ${large} ${sweep} ${n(b.x)} ${n(b.y)}`;
}

/** The dash pattern of a line of `type` and `width`, as KiCad plots it. */
const dashOf = (type: string, width: number): string =>
  type === "dash"
    ? ` stroke-dasharray="${n(width * 11)} ${n(width * 4)}"`
    : type === "dot"
      ? ` stroke-dasharray="${n(width)} ${n(width * 4)}"`
      : type === "dash_dot"
        ? ` stroke-dasharray="${n(width * 11)} ${n(width * 4)} ${n(width)} ${n(width * 4)}"`
        : "";

/** A shape's stroke and fill attributes, from its `stroke` and `fill` nodes. */
function paint(node: Node, colour: string): string {
  const stroke = childByTag(node, "stroke");
  const width = num(childByTag(stroke, "width")?.[1]) || 0.1524;
  const dash = dashOf(str(childByTag(stroke, "type")?.[1]), width);
  const fillType = str(childByTag(childByTag(node, "fill"), "type")?.[1]);
  const fill = fillType === "outline" ? colour : fillType === "background" ? FILL : "none";
  return `stroke="${colour}" stroke-width="${n(width)}" fill="${fill}"${dash}`;
}

/** The library shapes of one drawn unit, through `place`, which maps library to sheet points. */
function shapesSvg(
  owner: Node,
  place: (p: Point) => Point,
  colour = BODY,
  resolve?: (text: string) => string
): string[] {
  const out: string[] = [];
  for (const shape of owner) {
    if (!Array.isArray(shape)) continue;
    const kind = shape[0];
    if (kind === "rectangle") {
      const a = place(at(childByTag(shape, "start")));
      const b = place(at(childByTag(shape, "end")));
      out.push(
        `<rect x="${n(Math.min(a.x, b.x))}" y="${n(Math.min(a.y, b.y))}" width="${n(Math.abs(b.x - a.x))}" height="${n(Math.abs(b.y - a.y))}" ${paint(shape, colour)}/>`
      );
    } else if (kind === "polyline" || kind === "bezier") {
      const pts = childrenByTag(childByTag(shape, "pts"), "xy").map((xy) => place(at(xy)));
      if (pts.length < 2) continue;
      const d =
        kind === "bezier" && pts.length === 4
          ? `M${n(pts[0]!.x)} ${n(pts[0]!.y)}C${pts
              .slice(1)
              .map((p) => `${n(p.x)} ${n(p.y)}`)
              .join(" ")}`
          : `M${pts.map((p) => `${n(p.x)} ${n(p.y)}`).join("L")}`;
      out.push(`<path d="${d}" ${paint(shape, colour)}/>`);
    } else if (kind === "circle") {
      const c = place(at(childByTag(shape, "center")));
      const r = num(childByTag(shape, "radius")?.[1]);
      out.push(`<circle cx="${n(c.x)}" cy="${n(c.y)}" r="${n(r)}" ${paint(shape, colour)}/>`);
    } else if (kind === "arc") {
      const mid = childByTag(shape, "mid");
      if (!mid) continue;
      out.push(
        `<path d="${arcPath(place(at(childByTag(shape, "start"))), place(at(mid)), place(at(childByTag(shape, "end"))))}" ${paint(shape, colour)}/>`
      );
    } else if (resolve && kind === "text" && !hidden(shape)) {
      const p = place(at(childByTag(shape, "at")));
      out.push(textSvg(resolve(str(shape[1])), p, 0, style(shape), BODY));
    }
  }
  return out;
}

/**
 * A pin's line from its outer `tip` to its inner `root`, `out` being a point
 * outward of the root, which orients a pin of length 0, with the graphic its
 * `shape` names, as KiCad draws it: `outer` sizes the bubble and the low
 * markers outside the body, `inner` the clock wedge.
 */
function pinSvg(
  shape: string,
  tip: Point,
  root: Point,
  out: Point,
  { outer: r, inner: c }: { outer: number; inner: number }
): string[] {
  // d runs from the root out to the tip; p across the pin; u up a horizontal pin, left of a vertical one.
  const d = { x: Math.sign(out.x - root.x), y: Math.sign(out.y - root.y) };
  const p = { x: d.y, y: d.x };
  const u = d.y === 0 ? { x: 0, y: -1 } : { x: -1, y: 0 };
  const at = (...steps: [Point, number][]): Point =>
    steps.reduce((q, [v, k]) => ({ x: q.x + v.x * k, y: q.y + v.y * k }), root);
  const line = (...pts: Point[]) =>
    `<path d="M${pts.map((q) => `${n(q.x)} ${n(q.y)}`).join("L")}" fill="none" stroke="${BODY}" stroke-width="0.1524"/>`;
  const bubble = `<circle cx="${n(at([d, r]).x)}" cy="${n(at([d, r]).y)}" r="${n(r)}" fill="none" stroke="${BODY}" stroke-width="0.1524"/>`;
  const wedge = line(at([p, c]), at([d, -2 * c]), at([p, -c]));
  const low = line(at([d, 2 * r]), at([d, 2 * r], [u, 2 * r]), root);
  // The pin's own line starts at its tip, where query_page puts the pin.
  const from = (start: Point) =>
    `<line x1="${n(tip.x)}" y1="${n(tip.y)}" x2="${n(start.x)}" y2="${n(start.y)}" stroke="${BODY}" stroke-width="0.1524"/>`;
  switch (shape) {
    case "inverted":
      return [bubble, from(at([d, 2 * r]))];
    case "clock":
      return [from(root), wedge];
    case "inverted_clock":
      return [bubble, from(at([d, 2 * r])), wedge];
    case "input_low":
      return [from(root), low];
    case "clock_low":
      return [from(root), wedge, low];
    case "output_low":
      return [from(root), line(at([u, 2 * r]), at([d, 2 * r]))];
    case "edge_clock_high":
      return [from(at([d, 2 * c])), line(at([p, c]), at([d, 2 * c]), at([p, -c]))];
    case "non_logic":
      return [
        from(root),
        line(at([d, r], [p, -r]), at([d, -r], [p, r])),
        line(at([d, r], [p, r]), at([d, -r], [p, -r])),
      ];
    default:
      return [from(root)];
  }
}

interface Placed {
  at: Point;
  transform: ReturnType<typeof symbolTransform>;
}

const apply = ({ at: o, transform: t }: Placed, p: Point): Point => ({
  x: o.x + t.x1 * p.x + t.y1 * p.y,
  y: o.y + t.x2 * p.x + t.y2 * p.y,
});

/** One placed symbol: its unit's shapes, pins and visible fields. */
/**
 * A unit's mark after its reference, as the project's `subpart_id_separator`
 * and `subpart_first_id` set it: a letter from A (AA after Z) or a number from 1,
 * after the separator, none by default.
 */
export function subReference(
  unit: number,
  { separator = "", firstId = 65 }: { separator?: string; firstId?: number } = {}
): string {
  if (firstId >= 48 && firstId <= 57) return `${separator}${unit}`;
  const u = unit - 1;
  const letters =
    u >= 26
      ? String.fromCharCode(firstId + Math.floor(u / 26) - 1, firstId + (u % 26))
      : String.fromCharCode(firstId + u);
  return `${separator}${letters}`;
}

function symbolSvg(node: Node, lib: Node, sheet: SheetContext, version: number): string[] {
  const { uuidPath, pinSymbolSize = PIN_SYMBOL_SIZE } = sheet;
  const out: string[] = [];
  const atNode = childByTag(node, "at");
  const placed: Placed = {
    at: at(atNode),
    transform: symbolTransform(num(atNode?.[3]), str(childByTag(node, "mirror")?.[1]) || null),
  };
  const place = (p: Point) => apply(placed, p);
  const instance = childrenByTag(childByTag(node, "instances"), "project")
    .flatMap((project) => childrenByTag(project, "path"))
    .find((path) => str(path[1]) === uuidPath);
  // The instance as the design has it: a KiCad 6 file keeps it in its root sheet.
  const known = sheet.symbols?.get(str(childByTag(node, "uuid")?.[1]));
  const unit =
    num(childByTag(instance, "unit")?.[1]) ||
    known?.unit ||
    num(childByTag(node, "unit")?.[1]) ||
    1;
  const bodyStyle =
    num(childByTag(node, "body_style")?.[1] ?? childByTag(node, "convert")?.[1]) || 1;
  const reference = str(childByTag(instance, "reference")?.[1]) || known?.reference || "";

  const units = Math.max(
    1,
    ...childrenByTag(lib, "symbol").map((sub) => Number(/_(\d+)_\d+$/.exec(str(sub[1]))?.[1] ?? 0))
  );
  const symbolAngle = Math.round(num(atNode?.[3]) / 90) * 90;
  const mirror = str(childByTag(node, "mirror")?.[1]);
  const unitName = str(
    childByTag(
      childrenByTag(lib, "symbol").find(
        (sub) => new RegExp(`_${unit}_\\d+$`).test(str(sub[1])) && childByTag(sub, "unit_name")
      ),
      "unit_name"
    )?.[1]
  );
  const letter = units > 1 ? unitName || subReference(unit, sheet.subpart) : "";
  const fields = new Map(
    childrenByTag(node, "property").map((field) => {
      const name = str(field[1]);
      const own = str(field[2]);
      const value =
        name === "Reference" && reference
          ? `${reference}${letter}`
          : name === "Value" && known
            ? known.value
            : name === "Footprint" && known
              ? known.footprint
              : own;
      return [name, value] as const;
    })
  );
  const libId = str(childByTag(node, "lib_id")?.[1]);
  const footprint = fields.get("Footprint") ?? "";
  const libField = (name: string) =>
    str(childrenByTag(lib, "property").find((p) => str(p[1]) === name)?.[2]);
  // KiCad's symbol variables, then its fields by name, then the sheet's.
  const variable = (token: string): string | undefined => {
    const special: Record<string, string> = {
      REFERENCE: fields.get("Reference") ?? "",
      VALUE: fields.get("Value") ?? "",
      FOOTPRINT: footprint,
      DATASHEET: fields.get("Datasheet") ?? "",
      SHORT_REFERENCE: reference || (fields.get("Reference") ?? ""),
      UNIT: letter,
      FOOTPRINT_LIBRARY: footprint.includes(":") ? footprint.split(":")[0]! : "",
      FOOTPRINT_NAME: footprint.split(":").at(-1)!,
      SYMBOL_LIBRARY: libId.includes(":") ? libId.split(":")[0]! : "",
      SYMBOL_NAME: libId.split(":").at(-1)!,
      SYMBOL_DESCRIPTION: libField("Description") || libField("ki_description"),
      SYMBOL_KEYWORDS: libField("ki_keywords"),
      DNP: yes(node, "dnp") ? "DNP" : "",
      EXCLUDE_FROM_BOM: childByTag(node, "in_bom")?.[1] === "no" ? "Excluded from BOM" : "",
      EXCLUDE_FROM_BOARD: childByTag(node, "on_board")?.[1] === "no" ? "Excluded from board" : "",
      EXCLUDE_FROM_SIM: yes(node, "exclude_from_sim") ? "Excluded from simulation" : "",
    };
    if (Object.hasOwn(special, token)) return special[token];
    for (const [name, value] of fields)
      if (name === token || name.toUpperCase() === token) return value;
    // shortcut: KiCad infers a SIM.* value from the simulation model; a model no field states reads empty.
    if (token.startsWith("SIM.")) return "";
    return sheet.variable?.(token);
  };
  const alternates = new Map(
    childrenByTag(node, "pin").flatMap((p) => {
      const alternate = childByTag(p, "alternate");
      return alternate ? [[str(p[1]), str(alternate[1])] as const] : [];
    })
  );
  const pinNames = childByTag(lib, "pin_names");
  const namesHidden = !!pinNames && hidden(pinNames);
  const nameOffset = pinNames ? num(childByTag(pinNames, "offset")?.[1] ?? "0.508") : 0.508;
  const numbersHidden = !!childByTag(lib, "pin_numbers") && hidden(childByTag(lib, "pin_numbers")!);

  const owners: Node[] = [lib, ...childrenByTag(lib, "symbol")].filter((owner) => {
    if (owner === lib) return true;
    const match = /_(\d+)_(\d+)$/.exec(str(owner[1]));
    const u = match ? Number(match[1]) : 0;
    const s = match ? Number(match[2]) : 0;
    return (u === 0 || u === unit) && (s === 0 || s === bodyStyle);
  });
  // Every unit's body first, then the pins, so a filled body drawn after a pin's unit covers no pin text.
  for (const owner of owners)
    out.push(...shapesSvg(owner, place, BODY, (t) => expand(t, variable)));
  for (const owner of owners) {
    for (const pin of childrenByTag(owner, "pin")) {
      if (hidden(pin)) continue;
      const pinAt = childByTag(pin, "at");
      const p = at(pinAt);
      const length = num(childByTag(pin, "length")?.[1]);
      const rad = (num(pinAt?.[3]) * Math.PI) / 180;
      const dir = { x: Math.round(Math.cos(rad)), y: Math.round(Math.sin(rad)) };
      const tip = place(p);
      const end = place({ x: p.x + dir.x * length, y: p.y + dir.y * length });
      // The pin's direction on the sheet, from its outer tip to its inner end.
      const dx = Math.sign(end.x - tip.x);
      const dy = Math.sign(end.y - tip.y);
      const vertical = dx === 0;
      const angle = vertical ? 90 : 0;
      // A placed symbol may choose an alternate function for a pin; KiCad shows its name.
      // KiCad keeps no spaces in a pin's name: it reads each as an underscore.
      const name = (
        alternates.get(str(childByTag(pin, "number")?.[1])) ?? str(childByTag(pin, "name")?.[1])
      ).replace(/ /g, "_");
      const nameNode = childByTag(pin, "name") ?? [];
      const numberNode = childByTag(pin, "number") ?? [];
      out.push(
        ...pinSvg(str(pin[2]), tip, end, place({ x: p.x - dir.x, y: p.y - dir.y }), {
          outer: pinSymbolSize || style(numberNode).size / 2,
          inner: pinSymbolSize || (style(nameNode).size || style(numberNode).size) / 2,
        })
      );
      if (!namesHidden && name && (name !== "~" || version >= 20250318) && !hidden(nameNode)) {
        const s = style(nameNode);
        if (nameOffset > 0) {
          // Inside the body, past the pin's inner end.
          const q = { x: end.x + dx * nameOffset, y: end.y + dy * nameOffset };
          const toward = vertical ? (dy < 0 ? "start" : "end") : dx > 0 ? "start" : "end";
          out.push(textSvg(name, q, angle, { ...s, h: toward, v: "middle" }, PIN_NAME));
        } else {
          const q = {
            x: (tip.x + end.x) / 2 - (vertical ? 0.4 : 0),
            y: (tip.y + end.y) / 2 - (vertical ? 0 : 0.4),
          };
          out.push(textSvg(name, q, angle, { ...s, h: "middle", v: "bottom" }, PIN_NAME));
        }
      }
      const number = str(childByTag(pin, "number")?.[1]);
      if (!numbersHidden && number && !hidden(numberNode)) {
        const q = {
          x: (tip.x + end.x) / 2 - (vertical ? 0.3 : 0),
          y: (tip.y + end.y) / 2 - (vertical ? 0 : 0.3),
        };
        out.push(
          textSvg(number, q, angle, { ...style(numberNode), h: "middle", v: "bottom" }, PIN_NUMBER)
        );
      }
    }
  }

  // A field's angle and justification are the symbol's: KiCad turns them with
  // it, then keeps the text readable by turning it half round and swapping its
  // justification when it would read upside down or downwards.
  for (const field of childrenByTag(node, "property")) {
    if (hidden(field)) continue;
    const name = str(field[1]);
    const shown = expand(fields.get(name) ?? "", variable);
    // Before format 20250318 a field of "~" is empty; from it on, a tilde (kicad-cli 10).
    if (!shown || (shown === "~" && version < 20250318)) continue;
    const value = yes(field, "show_name") ? `${name}: ${shown}` : shown;
    const fieldAt = childByTag(field, "at");
    let angle = (((Math.round(num(fieldAt?.[3]) / 90) * 90 + symbolAngle) % 360) + 360) % 360;
    const s = style(field);
    let { h, v } = s;
    // A mirror flips the justification along the axis the text runs on.
    if ((mirror === "y" && angle % 180 === 0) || (mirror === "x" && angle % 180 !== 0))
      h = swapH(h);
    if (angle >= 180) {
      angle -= 180;
      h = swapH(h);
      v = swapV(v);
    }
    out.push(textSvg(value, at(fieldAt), angle, { ...s, h, v }, FIELD));
  }
  return out;
}

/**
 * A text box's or table cell's text in the box at `p` of `size`: against its
 * margins (left, top, right, bottom) on a side it is justified to, at the
 * box's centre on an axis it is centred on, as kicad-cli places it.
 */
function boxText(node: Node, text: string, p: Point, size: Point): string {
  const margins = childByTag(node, "margins");
  const s = style(node);
  // A box that states no margins has KiCad's: three quarters of the text size, and half the stroke.
  const stroke = Math.max(0, num(childByTag(childByTag(node, "stroke"), "width")?.[1]));
  const [ml, mt, mr, mb] = margins
    ? [1, 2, 3, 4].map((i) => num(margins[i]))
    : Array<number>(4).fill(0.75 * s.size + stroke / 2);
  const font = childByTag(childByTag(node, "effects"), "font");
  const sizeX = num(childByTag(font, "size")?.[2]) || s.size;
  const thickness = num(childByTag(font, "thickness")?.[1]);
  text = wrapText(text, size.x - ml! - mr!, sizeX, {
    thickness,
    face: str(childByTag(font, "face")?.[1]),
    bold: yes(font ?? [], "bold"),
  });
  const x = s.h === "start" ? p.x + ml! : s.h === "end" ? p.x + size.x - mr! : p.x + size.x / 2;
  const y = s.v === "top" ? p.y + mt! : s.v === "bottom" ? p.y + size.y - mb! : p.y + size.y / 2;
  return textSvg(text, { x, y }, 0, s, TEXT);
}

/**
 * A line's width as KiCad measures it, its markup drawn as plain text: in its
 * stroke font, or with the widths of a TrueType `face` at an em of 1.4 times `size`.
 */
const lineWidth = (line: string, size: number, face: string, bold: boolean): number => {
  const chars = [...line.replace(/[~_^]\{([^}]*)\}/g, "$1")];
  return face
    ? chars.reduce((a, c) => a + faceAdvance(face, c, bold), 0) * size * FACE_EM
    : (chars.reduce((a, c) => a + (kicadAdvance(c) ?? 16), 0) * size) / 21;
};

/**
 * `text` broken into lines no wider than `column`, as KiCad breaks a text box's
 * text: at spaces, the spaces a break falls on dropped, a word wider than the
 * column left whole on its own line, and its own line breaks kept.
 */
export function wrapText(
  text: string,
  column: number,
  size: number,
  {
    thickness = 0,
    face = "",
    bold = false,
  }: { thickness?: number; face?: string; bold?: boolean } = {}
): string {
  // A text that states no pen width is drawn with KiCad's default for its size.
  const pen = thickness || size * (bold ? 1 / 5 : 1 / 8);
  const space = lineWidth(" ", size, face, bold);
  return text
    .split("\n")
    .map((line) => {
      let out = "";
      let width = 0;
      let spaces = "";
      let bury = false;
      for (const word of line.split(/( )/).filter(Boolean)) {
        const wordWidth = word === " " ? 0 : lineWidth(word, size, face, bold);
        if (width + spaces.length * space + wordWidth > column - pen && spaces) {
          out += "\n";
          width = 0;
          spaces = "";
          bury = true;
        }
        if (word === " ") spaces += word;
        else {
          // As KiCad's own breaker does, spaces dropped after a break still count in the width.
          if (bury) bury = false;
          else out += spaces;
          out += word;
          width += spaces.length * space + wordWidth;
          spaces = "";
        }
      }
      return out;
    })
    .join("\n");
}

/** A table: each shown cell's fill and text, its outer border and header rule, and the rules between cells. */
function tableSvg(table: Node, resolve: (text: string) => string): string[] {
  const out: string[] = [];
  const cells = childrenByTag(childByTag(table, "cells"), "table_cell");
  const line = (node: Node | undefined) => {
    const stroke = childByTag(node, "stroke");
    const width = num(childByTag(stroke, "width")?.[1]) || 0.1524;
    return `stroke="${TEXT}" stroke-width="${n(width)}"`;
  };
  const border = childByTag(table, "border");
  const separators = childByTag(table, "separators");
  const on = (node: Node | undefined, tag: string) => str(childByTag(node, tag)?.[1]) === "yes";
  const columns = childByTag(table, "column_widths")?.slice(1).map(num) ?? [];
  const rows = childByTag(table, "row_heights")?.slice(1).map(num) ?? [];
  const origin = at(childByTag(cells[0], "at"));
  const right = origin.x + columns.reduce((a, b) => a + b, 0);
  const bottom = origin.y + rows.reduce((a, b) => a + b, 0);
  const segment = (x1: number, y1: number, x2: number, y2: number, node: Node | undefined) =>
    `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" ${line(node)}/>`;
  for (const cell of cells) {
    const span = childByTag(cell, "span");
    // A cell another cell's span covers is drawn by that cell.
    if (span && num(span[1]) === 0 && num(span[2]) === 0) continue;
    const p = at(childByTag(cell, "at"));
    const size = at(childByTag(cell, "size"));
    const fill = childByTag(cell, "fill");
    if (str(childByTag(fill, "type")?.[1]) === "color") {
      const c = childByTag(fill, "color") ?? [];
      out.push(
        `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(size.x)}" height="${n(size.y)}" fill="rgb(${[1, 2, 3].map((i) => Math.round(num(c[i]))).join(",")})" stroke="none"/>`
      );
    }
    out.push(boxText(cell, resolve(str(cell[1])), p, size));
    const header = p.y === origin.y && on(border, "header");
    if (p.x + size.x < right - 1e-6 && on(separators, "cols"))
      out.push(segment(p.x + size.x, p.y, p.x + size.x, p.y + size.y, separators));
    if (p.y + size.y < bottom - 1e-6 && (header || on(separators, "rows")))
      out.push(
        segment(p.x, p.y + size.y, p.x + size.x, p.y + size.y, header ? border : separators)
      );
  }
  if (on(border, "external"))
    out.push(
      `<rect x="${n(origin.x)}" y="${n(origin.y)}" width="${n(right - origin.x)}" height="${n(bottom - origin.y)}" fill="none" ${line(border)}/>`
    );
  return out;
}

/** A global or hierarchical label's outline, drawn around its text. */
function labelShape(p: Point, angle: number, text: string, size: number, global: boolean): string {
  // Liberation Sans runs about 0.9 of the cap height per character.
  const width = text.length * size * 0.9 + size * (global ? 2.2 : 1.8);
  const h = size * 0.9;
  // Drawn pointing right from its anchor, then turned.
  const pts = [
    [0, 0],
    [h, -h],
    [width, -h],
    [width, h],
    [h, h],
  ];
  const turn = ((angle % 360) + 360) % 360;
  const rotate = turn ? ` transform="rotate(${n(-turn)} ${n(p.x)} ${n(p.y)})"` : "";
  const d = `M${pts.map(([x, y]) => `${n(p.x + x!)} ${n(p.y + y!)}`).join("L")}Z`;
  return `<path d="${d}" fill="none" stroke="${global ? GLOBAL : LABEL}" stroke-width="0.1524"${rotate}/>`;
}

/** The drawing sheet's frame, title block and images on this page, its texts resolved by `resolve`. */
function frameSvg(sheet: SheetContext, resolve: (text: string) => string): string[] {
  const shapes = layoutDrawingSheet(
    sheet.drawingSheet ?? DEFAULT_DRAWING_SHEET,
    sheet.paper,
    sheet.firstPage ?? true
  );
  // A drawing-sheet text keeps a `~` as written whatever the schematic's age.
  const old = oldOverbars;
  oldOverbars = false;
  const out = shapes.map((shape) => {
    if (shape.kind === "line")
      return `<path d="M${shape.points.map((p) => `${n(p.x)} ${n(p.y)}`).join("L")}" fill="none" stroke="${BORDER}" stroke-width="${n(shape.width)}"/>`;
    if (shape.kind === "bitmap") return imageSvg(shape.png, shape.x, shape.y, shape.scale);
    const { text, x, y, angle, ...s } = shape;
    // `\n` breaks the line and `\\` is one backslash, in the text or in a value a variable brings.
    const shown = resolve(text).replace(/\\([\\n])/g, (_, c: string) => (c === "n" ? "\n" : "\\"));
    return textSvg(shown, { x, y }, angle, s, BORDER);
  });
  oldOverbars = old;
  return out;
}

/** Swap a justification end for end, as KiCad does to keep turned text readable. */
const swapH = (h: TextStyle["h"]): TextStyle["h"] =>
  h === "start" ? "end" : h === "end" ? "start" : h;
const swapV = (v: TextStyle["v"]): TextStyle["v"] =>
  v === "top" ? "bottom" : v === "bottom" ? "top" : v;

/** The size of a net class flag's or directive label's head: KiCad's 20 mil, whatever the text size. */
const FLAG_HEAD = 0.508;

/**
 * A net class flag or directive label: a stem `length` long from its anchor
 * and the head its shape names, then its shown fields. The stem points up for
 * a horizontal label justified left, down justified right, and for a vertical
 * one left, or right justified right, as KiCad orients it.
 */
function flagSvg(node: Node, resolve: (text: string) => string): string[] {
  const atNode = childByTag(node, "at");
  const o = at(atNode);
  const vertical = Math.round(num(atNode?.[3]) / 90) % 2 !== 0;
  const right = (childByTag(childByTag(node, "effects"), "justify") ?? []).includes("right");
  const d = vertical ? { x: right ? 1 : -1, y: 0 } : { x: 0, y: right ? 1 : -1 };
  // Across the stem.
  const p = { x: -d.y, y: d.x };
  const q = (along: number, across = 0) => ({
    x: o.x + d.x * along + p.x * across,
    y: o.y + d.y * along + p.y * across,
  });
  const length = num(childByTag(node, "length")?.[1]);
  const shape = str(childByTag(node, "shape")?.[1]);
  const stroke = `stroke="${FLAG}" stroke-width="0.1524"`;
  const path = (pts: Point[], close = false) =>
    `<path d="M${pts.map((v) => `${n(v.x)} ${n(v.y)}`).join("L")}${close ? "Z" : ""}" fill="none" ${stroke}/>`;
  const out: string[] = [];
  if (shape === "dot" || shape === "round") {
    // KiCad shrinks the dot's head to 0.7 of the round one's and fills it.
    const r = shape === "dot" ? Math.round(FLAG_HEAD * 0.7 * 1e4) / 1e4 : FLAG_HEAD;
    const c = q(length);
    out.push(
      path([o, q(length - r)]),
      `<circle cx="${n(c.x)}" cy="${n(c.y)}" r="${n(r)}" fill="${shape === "dot" ? FLAG : "none"}" ${stroke}/>`
    );
  } else if (shape === "diamond") {
    const s = FLAG_HEAD;
    out.push(
      path(
        [o, q(length - s), q(length, 2 * s), q(length + s), q(length, -2 * s), q(length - s)],
        true
      )
    );
  } else if (shape === "rectangle") {
    const s = FLAG_HEAD * 0.8;
    out.push(
      path(
        [
          o,
          q(length - s),
          q(length - s, 2 * s),
          q(length + s, 2 * s),
          q(length + s, -2 * s),
          q(length - s, -2 * s),
          q(length - s),
        ],
        true
      )
    );
  }
  // Its fields at their own place, turned as they say and kept readable.
  for (const field of childrenByTag(node, "property")) {
    if (hidden(field)) continue;
    const value = resolve(str(field[2]));
    if (!value) continue;
    const name = str(field[1]);
    const shown =
      str(childByTag(field, "show_name")?.[1]) === "yes"
        ? `${name === "Netclass" ? "Net Class" : name}: ${value}`
        : value;
    const fieldAt = childByTag(field, "at");
    let angle = (((Math.round(num(fieldAt?.[3]) / 90) * 90) % 360) + 360) % 360;
    const s = style(field);
    let { h, v } = s;
    if (angle >= 180) {
      angle -= 180;
      h = swapH(h);
      v = swapV(v);
    }
    const font = childByTag(childByTag(field, "effects"), "font") ?? [];
    out.push(
      textSvg(
        shown,
        at(fieldAt),
        angle,
        { ...s, h, v, bold: yes(font, "bold"), italic: yes(font, "italic") },
        FLAG_FIELD
      )
    );
  }
  return out;
}

/** A rule area's outline: closed, dashed unless its stroke says otherwise, red unless it gives a colour. */
function ruleAreaSvg(node: Node): string[] {
  return childrenByTag(node, "polyline").flatMap((poly) => {
    const pts = childrenByTag(childByTag(poly, "pts"), "xy").map(at);
    if (pts.length < 2) return [];
    const stroke = childByTag(poly, "stroke");
    const width = num(childByTag(stroke, "width")?.[1]) || 0.1524;
    const type = str(childByTag(stroke, "type")?.[1]);
    const color = childByTag(stroke, "color");
    const colour =
      color && num(color[4]) > 0
        ? `rgb(${[1, 2, 3].map((i) => Math.round(num(color[i]))).join(",")})`
        : RULE_AREA;
    return [
      `<path d="M${pts.map((v) => `${n(v.x)} ${n(v.y)}`).join("L")}Z" fill="none" stroke="${colour}" stroke-width="${n(width)}"${dashOf(!type || type === "default" ? "dash" : type, width)}/>`,
    ];
  });
}

/** An image's PNG, base64, from its `data`: one or more strings, or a KiCad 6 file's bare words. */
const imageData = (node: Node): string =>
  (childByTag(node, "data") ?? []).slice(1).map(str).join("").replace(/[|\s]/g, "");

/** Draw a sheet file as one instance of it. */
export function renderKicadSheet(content: string, sheet: SheetContext): string {
  const { paper } = sheet;
  const resolve = (text: string) => (sheet.variable ? expand(text, sheet.variable) : text);
  const root = parseSexpr(content)[0];
  if (!Array.isArray(root)) return "";
  const version = num(childByTag(root, "version")?.[1]);
  oldOverbars = version < 20210606;
  const libs = new Map<string, Node>();
  for (const lib of childrenByTag(childByTag(root, "lib_symbols"), "symbol"))
    libs.set(str(lib[1]), lib);

  // The drawing sheet names the KiCad that plots it; this names the one that saved the file.
  const savedBy = str(childByTag(root, "generator_version")?.[1]);
  const frameText = (text: string) =>
    expand(text, (token) =>
      token === "KICAD_VERSION"
        ? `KiCad E.D.A.${savedBy ? ` ${savedBy}` : ""}`
        : sheet.variable?.(token)
    );
  // The drawing sheet first, then images, which KiCad keeps behind everything else.
  const out: string[] = frameSvg(sheet, frameText);
  // KiCad sizes an image in a file older than KiCad 8's (20231120) at 300 ppi, whatever it states.
  const ppi = num(childByTag(root, "version")?.[1]) < 20231120 ? DEFAULT_PPI : undefined;
  for (const image of childrenByTag(root, "image")) {
    const p = at(childByTag(image, "at"));
    out.push(imageSvg(imageData(image), p.x, p.y, num(childByTag(image, "scale")?.[1]) || 1, ppi));
  }

  // Graphic lines and shapes drawn on the sheet itself; its text items come below.
  out.push(...shapesSvg(root, (p) => p, "#0000c2"));
  for (const area of childrenByTag(root, "rule_area")) out.push(...ruleAreaSvg(area));

  for (const [kind, colour, width] of [
    ["wire", WIRE, 0.1524],
    ["bus", BUS, 0.3048],
  ] as const) {
    for (const w of childrenByTag(root, kind)) {
      const pts = childrenByTag(childByTag(w, "pts"), "xy").map(at);
      if (pts.length >= 2) {
        out.push(
          `<path d="M${pts.map((p) => `${n(p.x)} ${n(p.y)}`).join("L")}" fill="none" stroke="${colour}" stroke-width="${width}"/>`
        );
      }
    }
  }
  for (const e of childrenByTag(root, "bus_entry")) {
    const p = at(childByTag(e, "at"));
    const s = at(childByTag(e, "size"));
    out.push(
      `<line x1="${n(p.x)}" y1="${n(p.y)}" x2="${n(p.x + s.x)}" y2="${n(p.y + s.y)}" stroke="${WIRE}" stroke-width="0.1524"/>`
    );
  }
  for (const j of childrenByTag(root, "junction")) {
    const p = at(childByTag(j, "at"));
    const d = num(childByTag(j, "diameter")?.[1]) || 0.9144;
    out.push(`<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${n(d / 2)}" fill="${WIRE}"/>`);
  }
  for (const nc of childrenByTag(root, "no_connect")) {
    const p = at(childByTag(nc, "at"));
    const r = 0.635;
    out.push(
      `<path d="M${n(p.x - r)} ${n(p.y - r)}L${n(p.x + r)} ${n(p.y + r)}M${n(p.x + r)} ${n(p.y - r)}L${n(p.x - r)} ${n(p.y + r)}" stroke="#0000ff" stroke-width="0.1524"/>`
    );
  }

  for (const node of childrenByTag(root, "symbol")) {
    const libName = str(childByTag(node, "lib_name")?.[1]) || str(childByTag(node, "lib_id")?.[1]);
    const lib = libs.get(libName) ?? libs.get(str(childByTag(node, "lib_id")?.[1]));
    if (lib) out.push(...symbolSvg(node, lib, sheet, version));
  }

  for (const [kind, colour] of [
    ["label", LABEL],
    ["global_label", GLOBAL],
    ["hierarchical_label", GLOBAL],
  ] as const) {
    for (const label of childrenByTag(root, kind)) {
      const atNode = childByTag(label, "at");
      const p = at(atNode);
      const angle = num(atNode?.[3]);
      const s = style(label, "start", "bottom");
      const text = resolve(str(label[1]));
      // A label's own fields: KiCad shows the page list of a global label when the project asks for it.
      for (const field of childrenByTag(label, "property")) {
        const name = str(field[1]);
        // KiCad 6 names the field "Intersheet References", KiCad 7 on "Intersheetrefs".
        const refs = name === "Intersheetrefs" || name === "Intersheet References";
        if (refs ? sheet.intersheetRefs === undefined : hidden(field)) continue;
        const shown = refs ? sheet.intersheetRefs!(str(label[1])) : resolve(str(field[2]));
        if (!shown) continue;
        const fieldAt = childByTag(field, "at");
        out.push(
          textSvg(
            yes(field, "show_name") ? `${name}: ${shown}` : shown,
            at(fieldAt),
            num(fieldAt?.[3]) % 180,
            style(field, "start", "bottom"),
            colour
          )
        );
      }
      if (kind === "label") {
        out.push(
          textSvg(
            text,
            p,
            angle % 180,
            { ...s, h: angle === 180 || angle === 270 ? "end" : "start" },
            colour
          )
        );
        continue;
      }
      out.push(labelShape(p, angle, text, s.size, kind === "global_label"));
      // The text sits inside the outline, past its point.
      const rad = (angle * Math.PI) / 180;
      const off = s.size * (kind === "global_label" ? 1.3 : 1);
      const q = { x: p.x + Math.cos(rad) * off, y: p.y - Math.sin(rad) * off };
      // Turned 90 the text runs up from its anchor, turned 180 or 270 it runs back.
      const flip = angle === 180 || angle === 270;
      out.push(
        textSvg(text, q, angle % 180, { ...s, h: flip ? "end" : "start", v: "middle" }, colour)
      );
    }
  }

  // A net class flag is KiCad 6's name for a directive label.
  for (const flag of [
    ...childrenByTag(root, "netclass_flag"),
    ...childrenByTag(root, "directive_label"),
  ])
    out.push(...flagSvg(flag, resolve));

  for (const sheet of childrenByTag(root, "sheet")) {
    const p = at(childByTag(sheet, "at"));
    const size = at(childByTag(sheet, "size"));
    out.push(
      `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(size.x)}" height="${n(size.y)}" fill="none" stroke="${SHEET}" stroke-width="0.1524"/>`
    );
    for (const field of childrenByTag(sheet, "property")) {
      if (hidden(field)) continue;
      const fieldAt = childByTag(field, "at");
      out.push(
        textSvg(
          // KiCad shows a sheet's file field after "File: ", and a field after its name when told to.
          (/^Sheet ?file$/i.test(str(field[1]))
            ? "File: "
            : yes(field, "show_name")
              ? `${str(field[1])}: `
              : "") + resolve(str(field[2])),
          at(fieldAt),
          num(fieldAt?.[3]),
          style(field, "start", "bottom"),
          SHEET
        )
      );
    }
    for (const pin of childrenByTag(sheet, "pin")) {
      const pinAt = childByTag(pin, "at");
      const q = at(pinAt);
      const angle = num(pinAt?.[3]);
      // A sheet pin's text runs into the sheet from its edge.
      const inward = angle === 180 ? "start" : "end";
      const shift = angle === 180 ? 1 : -1;
      out.push(
        textSvg(
          str(pin[1]),
          { x: q.x + shift * 0.8, y: q.y },
          angle % 180,
          { ...style(pin), h: inward, v: "middle" },
          SHEET
        )
      );
    }
  }

  for (const t of [...childrenByTag(root, "text"), ...childrenByTag(root, "text_box")]) {
    const atNode = childByTag(t, "at");
    const p = at(atNode);
    if (t[0] === "text_box") {
      // A box may be stored with a negative size, running left or up from its point.
      const stored = at(childByTag(t, "size"));
      const size = { x: Math.abs(stored.x), y: Math.abs(stored.y) };
      Object.assign(p, { x: Math.min(p.x, p.x + stored.x), y: Math.min(p.y, p.y + stored.y) });
      out.push(
        `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(size.x)}" height="${n(size.y)}" ${paint(t, TEXT)}/>`
      );
      out.push(boxText(t, resolve(str(t[1])), p, size));
    } else {
      // KiCad centres a text item that states no justification, and draws one
      // turned 180 or 270 as it draws one turned 0 or 90, its justification kept.
      out.push(textSvg(resolve(str(t[1])), p, num(atNode?.[3]) % 180, style(t), TEXT));
    }
  }

  for (const table of childrenByTag(root, "table")) out.push(...tableSvg(table, resolve));

  const width = Math.round(paper.width / MM_PER_MIL);
  const height = Math.round(paper.height / MM_PER_MIL);
  return (
    // The drawing is in millimetres; the SVG's own units are mils, as page views are.
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" ` +
    `font-family="Liberation Sans, Arial, sans-serif" stroke-linecap="round">` +
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>` +
    `<g transform="scale(${1 / MM_PER_MIL})">${out.join("")}</g></svg>`
  );
}
