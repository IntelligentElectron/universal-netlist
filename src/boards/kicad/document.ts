/**
 * A KiCad board (`.kicad_pcb`) as a Universal Board document: its layers, its stackup, its
 * outline, its components with their pins, its nets, footprints and padstacks, its tracks,
 * vias and zone fills. docs/kicad-pcb-format.md states each rule here with its evidence.
 * Drawings and rules are not read yet.
 */
import {
  childByTag,
  childrenByTag,
  isList,
  parseSexpr,
  type SExpr,
} from "../../parsers/kicad/sexpr.js";
import { kicadPinName, kicadPinType } from "../../parsers/kicad/netlist-parser.js";
import { componentName, footprintName, unnamedPadstackName, uniqueName } from "../naming.js";
import { ringArea } from "../measure.js";
import { clean, placer } from "../placement.js";
import type {
  BoardDrawings,
  BoardFootprint,
  BoardLayer,
  BoardNetCopper,
  BoardPad,
  BoardPadstack,
  BoardPoint,
  UniversalBoard,
} from "../universal-board.js";

type Node = SExpr[];

/** What a board holds that the document does not state, as counts. */
export interface KicadLeftOut {
  /** Curves and polygons with arcs on the outline layer. */
  outlineCurves: number;
  /** Lines and arcs of the outline layer that close no ring, stated as lines. */
  openOutlines: number;
  /** Vias whose layers the board does not have. */
  vias: number;
  /** Vias with no drill the file states: a micro via, or a net class with none. */
  viaDrills: number;
  /** Zone fills on no copper layer, of fewer than three points, or with arcs. */
  fills: number;
  /** Zones whose fill is stored as segments. */
  fillSegments: number;
  /** Primitives of custom pads that are arcs, curves, rings or polygons with arcs. */
  customPads: number;
  /** Mask and paste openings of polygon pads with a margin. */
  maskOpenings: number;
  /** Pads on a net that have no number, so they state no pin. */
  unnamedPins: number;
  /** Pads with a figure of their own on each layer, stated by their first figure. */
  padstackPads: number;
}

export interface KicadDocument {
  board: UniversalBoard;
  formatVersion?: string;
  leftOut: KicadLeftOut;
}

/** A board file begins with this word; one real file has it on a line of its own after the bracket. */
export const isKicadBoard = (head: string): boolean => /^\uFEFF?\s*\(\s*kicad_pcb\b/.test(head);

const um = (mm: number): number => clean(mm * 1000) || 0; // never -0
const num = (node: Node | undefined, i = 1): number | undefined => {
  const v = node?.[i];
  return typeof v === "string" && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined;
};
const str = (node: Node | undefined, i = 1): string | undefined => {
  const v = node?.[i];
  return typeof v === "string" ? v : undefined;
};
const turned = (degrees: number): number => clean(((degrees % 360) + 360) % 360);

/** Why a file named `.kicad_pcb` is not a board, in plain words. */
export const notABoard = (name: string, text: string): string => {
  const head = text.slice(0, 400);
  if (!text.trim()) return `'${name}' is empty.`;
  if (head.startsWith("version https://git-lfs"))
    return `'${name}' is a Git LFS pointer, the placeholder Git leaves for a large file. Run 'git lfs pull' in its repository to get the board.`;
  if (/^(<<<<<<<|>>>>>>>) /m.test(text))
    return `'${name}' holds the markers of an unfinished Git merge, so it is two versions of the board in one file. Resolve the merge and save the board again.`;
  return `'${name}' is not a KiCad board: a board file starts with '(kicad_pcb'.`;
};

// ---------------------------------------------------------------------------------------
// Layers
// ---------------------------------------------------------------------------------------

interface KicadLayers {
  layers: BoardLayer[];
  /** The document's name of a layer the file names (its canonical name or the designer's). */
  nameOf: Map<string, string>;
  copper: string[]; // canonical names, top to bottom
  canonical: string[];
}

const layerType = (canonical: string): BoardLayer["type"] => {
  if (canonical.endsWith(".Cu")) return "copper";
  if (canonical.endsWith(".Mask")) return "soldermask";
  if (canonical.endsWith(".Paste")) return "paste";
  if (canonical.endsWith(".SilkS") || canonical.endsWith(".Silkscreen")) return "silkscreen";
  if (canonical === "Edge.Cuts") return "outline";
  return "drawing";
};

const oppositeOf = (canonical: string): string | undefined =>
  canonical.startsWith("F.")
    ? `B.${canonical.slice(2)}`
    : canonical.startsWith("B.")
      ? `F.${canonical.slice(2)}`
      : undefined;

const readLayers = (root: Node): KicadLayers => {
  const table = (childByTag(root, "layers") ?? []).slice(1).filter(isList);
  const rows = table.map((row) => ({
    canonical: str(row, 1) ?? "",
    user: str(row, 3) === "hide" ? undefined : str(row, 3),
  }));
  const taken = new Set<string>();
  const nameOf = new Map<string, string>();
  for (const row of rows) {
    const name = uniqueName(row.user || row.canonical, taken);
    taken.add(name);
    nameOf.set(row.canonical, name);
  }
  const copper = rows.filter((r) => r.canonical.endsWith(".Cu")).map((r) => r.canonical);
  // the table lists B.Cu before the inner layers in some releases: the bottom is always last
  const ordered = [...copper.filter((c) => c !== "B.Cu"), ...copper.filter((c) => c === "B.Cu")];
  const byCanonical = new Map(rows.map((r) => [r.canonical, r]));
  const entry = (canonical: string, extra: Partial<BoardLayer> = {}): BoardLayer => {
    const opposite = oppositeOf(canonical);
    return {
      name: nameOf.get(canonical)!,
      type: layerType(canonical),
      ...extra,
      ...(opposite && nameOf.has(opposite) ? { opposite: nameOf.get(opposite)! } : {}),
    };
  };

  const layers: BoardLayer[] = [];
  const placed = new Set<string>();
  const stackup = childByTag(childByTag(root, "setup"), "stackup");
  for (const item of childrenByTag(stackup, "layer")) {
    const id = str(item, 1) ?? "";
    const physical = (part: Node): Partial<BoardLayer> => {
      const thickness = num(childByTag(part, "thickness"));
      const material = str(childByTag(part, "material"));
      return {
        ...(thickness !== undefined ? { thickness: um(thickness) } : {}),
        ...(material ? { material } : {}),
      };
    };
    if (byCanonical.has(id)) {
      if (placed.has(id)) continue;
      placed.add(id);
      layers.push(entry(id, physical(item)));
      continue;
    }
    // a dielectric: the file names it `dielectric N` and states core or prepreg as its type
    if (!id.startsWith("dielectric")) continue;
    const kind = str(childByTag(item, "type"));
    // a dielectric of several sheets lists each after the word `addsublayer`: one layer per sheet
    const sheets: Node[] = [["layer"]];
    for (const child of item.slice(2))
      if (child === "addsublayer") sheets.push(["layer"]);
      else sheets.at(-1)!.push(child);
    for (const sheet of sheets) {
      const er = num(childByTag(sheet, "epsilon_r"));
      const loss = num(childByTag(sheet, "loss_tangent"));
      const name = uniqueName(id, taken);
      taken.add(name);
      layers.push({
        name,
        type: "dielectric",
        ...physical(sheet),
        ...(er !== undefined && er > 0 ? { dielectricConstant: er } : {}),
        ...(loss !== undefined && loss >= 0 ? { lossTangent: loss } : {}),
        ...(kind === "core" || kind === "prepreg" ? { dielectricType: kind } : {}),
      });
    }
  }
  // without a stackup the copper layers, top to bottom, are all the file says of it
  for (const canonical of [...ordered, ...rows.map((r) => r.canonical)])
    if (!placed.has(canonical)) {
      placed.add(canonical);
      layers.push(entry(canonical));
    }
  return { layers, nameOf, copper: ordered, canonical: rows.map((r) => r.canonical) };
};

// ---------------------------------------------------------------------------------------
// Graphics on the outline layer
// ---------------------------------------------------------------------------------------

type XY = readonly [number, number];
interface Segment {
  a: XY;
  b: XY;
  /** The arc from a to b: its centre and its direction with Y up. */
  arc?: { c: XY; dir: "cw" | "ccw" };
  width: number;
}

const xy = (node: Node | undefined, flip: number): XY | undefined => {
  const x = num(node, 1);
  const y = num(node, 2);
  return x === undefined || y === undefined ? undefined : [um(x), um(flip * y)];
};

const circumcentre = (a: XY, b: XY, c: XY): XY | undefined => {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-9) return undefined;
  const a2 = a[0] ** 2 + a[1] ** 2;
  const b2 = b[0] ** 2 + b[1] ** 2;
  const c2 = c[0] ** 2 + c[1] ** 2;
  return [
    clean((a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d),
    clean((a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d),
  ];
};

const strokeWidth = (item: Node): number =>
  um(num(childByTag(childByTag(item, "stroke"), "width")) ?? num(childByTag(item, "width")) ?? 0);

/**
 * The lines and arcs of one graphic item, with Y up (`flip` is -1 for page coordinates, +1 for
 * the stored coordinates of a footprint on the bottom). Undefined for a kind not read here.
 */
const segmentsOf = (item: Node, flip: number): Segment[] | "closed" | undefined => {
  const kind = (item[0] as string).replace(/^(gr|fp)_/, "");
  const width = strokeWidth(item);
  const start = xy(childByTag(item, "start"), flip);
  const end = xy(childByTag(item, "end"), flip);
  if (kind === "line" && start && end) return [{ a: start, b: end, width }];
  if (kind === "arc" && start && end) {
    const mid = xy(childByTag(item, "mid"), flip);
    if (mid) {
      const c = circumcentre(start, mid, end);
      if (!c) return [{ a: start, b: end, width }];
      const cross =
        (mid[0] - start[0]) * (end[1] - start[1]) - (mid[1] - start[1]) * (end[0] - start[0]);
      // with Y up, the end to the right of start->mid (cross < 0) is a clockwise arc
      return [{ a: start, b: end, arc: { c, dir: cross < 0 ? "cw" : "ccw" }, width }];
    }
    // the older form: `start` is the centre, `end` the arc's first point, `angle` the sweep,
    // clockwise on the page for a positive angle
    const sweep = num(childByTag(item, "angle"));
    if (sweep === undefined) return undefined;
    const t = (-flip * sweep * Math.PI) / 180; // with Y up
    const [dx, dy] = [end[0] - start[0], end[1] - start[1]];
    const b: XY = [
      clean(start[0] + dx * Math.cos(-t) - dy * Math.sin(-t)),
      clean(start[1] + dx * Math.sin(-t) + dy * Math.cos(-t)),
    ];
    return [{ a: end, b, arc: { c: start, dir: t > 0 ? "cw" : "ccw" }, width }];
  }
  if (kind === "rect" || kind === "circle" || kind === "poly") return "closed";
  return undefined;
};

/** A closed graphic item (rectangle, circle, polygon without arcs) as a ring. */
const closedRing = (item: Node, flip: number): BoardPoint[] | undefined => {
  const kind = (item[0] as string).replace(/^(gr|fp)_/, "");
  const start = xy(childByTag(item, "start"), flip);
  const end = xy(childByTag(item, "end"), flip);
  if (kind === "rect" && start && end)
    return [
      [start[0], start[1]],
      [end[0], start[1]],
      [end[0], end[1]],
      [start[0], end[1]],
    ];
  if (kind === "circle") {
    const c = xy(childByTag(item, "center"), flip);
    if (!c || !end) return undefined;
    const r = Math.hypot(end[0] - c[0], end[1] - c[1]);
    return [
      [clean(c[0] + r), c[1]],
      [clean(c[0] - r), c[1], c[0], c[1], "ccw"],
      [clean(c[0] + r), c[1], c[0], c[1], "ccw"],
    ];
  }
  if (kind === "poly") {
    const pts = childByTag(item, "pts");
    if (!pts || childrenByTag(pts, "arc").length) return undefined;
    const ring = childrenByTag(pts, "xy").flatMap((p) => {
      const q = xy(p, flip);
      return q ? [[q[0], q[1]] as BoardPoint] : [];
    });
    return ring.length >= 3 ? ring : undefined;
  }
  return undefined;
};

// shortcut: ends up to 1 um apart are one joint (33 nm is the widest gap on the fixture boards);
// move to KiCad's own joining distance once a board decides it.
const JOINT = 1;
const cell = (p: XY, dx = 0, dy = 0): string =>
  `${Math.round(p[0] / JOINT) + dx},${Math.round(p[1] / JOINT) + dy}`;
const joined = (p: XY, q: XY): boolean =>
  Math.abs(p[0] - q[0]) <= JOINT && Math.abs(p[1] - q[1]) <= JOINT;

/** Chain segments that meet end to end into closed rings; what closes no ring comes back as it was. */
const chain = (segments: Segment[]): { rings: BoardPoint[][]; open: Segment[] } => {
  const at = new Map<string, number[]>();
  segments.forEach((s, i) => {
    for (const p of [s.a, s.b]) at.set(cell(p), [...(at.get(cell(p)) ?? []), i]);
  });
  const near = (p: XY): number[] =>
    [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dy) => at.get(cell(p, dx, dy)) ?? []));
  const used = new Set<number>();
  const rings: BoardPoint[][] = [];
  for (let first = 0; first < segments.length; first++) {
    if (used.has(first)) continue;
    const walked = [first];
    const ring: BoardPoint[] = [];
    const start = segments[first].a;
    let here = segments[first].b;
    const push = (s: Segment, forward: boolean): void => {
      const to = forward ? s.b : s.a;
      if (!s.arc) ring.push([to[0], to[1]]);
      else {
        const dir = forward ? s.arc.dir : s.arc.dir === "cw" ? "ccw" : "cw";
        ring.push([to[0], to[1], s.arc.c[0], s.arc.c[1], dir]);
      }
    };
    push(segments[first], true);
    const seen = new Set<number>([first]);
    while (!joined(here, start)) {
      const from = here;
      const next = near(from).find(
        (i) =>
          !seen.has(i) &&
          !used.has(i) &&
          (joined(segments[i].a, from) || joined(segments[i].b, from))
      );
      if (next === undefined) break;
      seen.add(next);
      walked.push(next);
      const forward = joined(segments[next].a, from);
      push(segments[next], forward);
      here = forward ? segments[next].b : segments[next].a;
    }
    if (joined(here, start) && (ring.length >= 3 || ring.some((q) => q.length === 5))) {
      walked.forEach((i) => used.add(i));
      // the last point is the first: as a plain point it moves to the front, as an arc's end the start goes there
      rings.push([ring.at(-1)!.length === 2 ? ring.pop()! : [start[0], start[1]], ...ring]);
    }
  }
  return { rings, open: segments.filter((_, i) => !used.has(i)) };
};

/** A ring with each arc as 32 chords a turn, for the inside test. */
const chords = (ring: readonly BoardPoint[]): XY[] => {
  const out: XY[] = [];
  ring.forEach((p, i) => {
    if (p.length === 5) {
      const from = ring[(i + ring.length - 1) % ring.length];
      const [cx, cy] = [p[2], p[3]];
      const r = Math.hypot(p[0] - cx, p[1] - cy);
      const a = Math.atan2(from[1] - cy, from[0] - cx);
      let turn = Math.atan2(p[1] - cy, p[0] - cx) - a;
      if (p[4] === "ccw" && turn <= 1e-12) turn += 2 * Math.PI;
      if (p[4] === "cw" && turn >= -1e-12) turn -= 2 * Math.PI;
      const n = Math.ceil((Math.abs(turn) * 16) / Math.PI);
      for (let k = 1; k < n; k++)
        out.push([cx + r * Math.cos(a + (turn * k) / n), cy + r * Math.sin(a + (turn * k) / n)]);
    }
    out.push([p[0], p[1]]);
  });
  return out;
};

const inside = (p: BoardPoint, ring: readonly XY[]): boolean => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

// ---------------------------------------------------------------------------------------
// Pads and padstacks
// ---------------------------------------------------------------------------------------

interface Margins {
  mask: number;
  paste: number;
  pasteRatio: number;
}

const expandLayers = (names: string[], all: KicadLayers): string[] => {
  const out: string[] = [];
  for (const n of names) {
    if (n.startsWith("*.")) out.push(...all.canonical.filter((c) => c.endsWith(n.slice(1))));
    else if (n.startsWith("F&B.")) out.push(`F.${n.slice(4)}`, `B.${n.slice(4)}`);
    else out.push(n);
  }
  return [...new Set(out)].filter((c) => all.nameOf.has(c));
};

/** A pad figure of the given size (mm), or undefined when a side is not positive. */
const figure = (
  shape: string,
  w: number,
  h: number,
  radius: number,
  polygon: BoardPoint[] | undefined,
  at: { x?: number; y?: number }
): BoardPad | undefined => {
  if (polygon) return { shape: "polygon", points: polygon, ...at };
  if (!(w > 0 && h > 0)) return undefined;
  if (shape === "circle") return { shape: "circle", width: um(w), ...at };
  if (shape === "oval")
    return w === h
      ? { shape: "circle", width: um(w), ...at }
      : { shape: "oval", width: um(w), height: um(h), ...at };
  if (shape === "roundrect" && radius > 0)
    return {
      shape: "roundrect",
      width: um(w),
      height: um(h),
      radius: um(Math.min(radius, w / 2, h / 2)),
      ...at,
    };
  return { shape: "rectangle", width: um(w), height: um(h), ...at };
};

// ---------------------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------------------

const EDGE = "Edge.Cuts";
const GRAPHICS = /^(gr|fp)_(line|arc|rect|circle|poly|curve)$/;

export const readKicadDocument = (text: string, name: string): KicadDocument | string => {
  // a file with the markers of a merge is two versions of the board, wherever the markers are
  if (!isKicadBoard(text.slice(0, 400)) || /^<<<<<<< /m.test(text)) return notABoard(name, text);
  let root: Node;
  try {
    root = parseSexpr(text)[0] as Node;
  } catch {
    return `'${name}' could not be read as a KiCad board: it is cut short or damaged. Open it in KiCad and save it again, or get a fresh copy of the file.`;
  }
  const all = readLayers(root);
  const docName = (canonical: string): string => all.nameOf.get(canonical) ?? canonical;
  const topCopper = all.copper[0];
  const bottomCopper = all.copper.at(-1);
  const leftOut: KicadLeftOut = {
    outlineCurves: 0,
    openOutlines: 0,
    vias: 0,
    viaDrills: 0,
    fills: 0,
    fillSegments: 0,
    customPads: 0,
    maskOpenings: 0,
    unnamedPins: 0,
    padstackPads: 0,
  };

  const setup = childByTag(root, "setup");
  const board: Margins = {
    mask: num(childByTag(setup, "pad_to_mask_clearance")) ?? 0,
    paste: num(childByTag(setup, "pad_to_paste_clearance")) ?? 0,
    pasteRatio: num(childByTag(setup, "pad_to_paste_clearance_ratio")) ?? 0,
  };

  // nets: the older syntax numbers them in a table, the newer names them where they are used
  const netTable = new Map<string, string>();
  for (const n of childrenByTag(root, "net"))
    if (n.length > 2) netTable.set(str(n, 1)!, str(n, 2)!);
  const netOf = (node: Node | undefined): string | undefined => {
    if (!node) return undefined;
    if (node.length > 2) return str(node, 2) || undefined;
    const only = str(node, 1) ?? "";
    return (netTable.size ? netTable.get(only) : only) || undefined;
  };
  const nets: UniversalBoard["nets"] = {};
  for (const netName of netTable.values()) if (netName) nets[netName] = {};

  const padstacks: Record<string, BoardPadstack> = {};
  const padstackNames = new Map<string, string>();
  const padstackName = (stack: BoardPadstack): string => {
    const k = JSON.stringify(stack);
    let n = padstackNames.get(k);
    if (!n) {
      n = unnamedPadstackName(padstackNames.size + 1);
      padstackNames.set(k, n);
      padstacks[n] = stack;
    }
    return n;
  };

  const footprints: Record<string, BoardFootprint> = {};
  const footprintByContent = new Map<string, string>();
  const footprintNames = new Set<string>();
  const components: UniversalBoard["components"] = {};
  const outline: Segment[] = [];
  const outlineRings: BoardPoint[][] = [];

  const outlineItem = (item: Node, flip: number, place: (p: XY) => XY, mirrored: boolean): void => {
    const segs = segmentsOf(item, flip);
    const turn = (dir: "cw" | "ccw"): "cw" | "ccw" => (mirrored === (dir === "cw") ? "ccw" : "cw");
    if (segs === "closed") {
      const ring = closedRing(item, flip);
      if (!ring) return void leftOut.outlineCurves++;
      outlineRings.push(
        ring.map((p): BoardPoint => {
          const q = place([p[0], p[1]]);
          if (p.length === 2) return [q[0], q[1]];
          const c = place([p[2], p[3]]);
          return [q[0], q[1], c[0], c[1], turn(p[4])];
        })
      );
    } else if (!segs) leftOut.outlineCurves++;
    else
      for (const s of segs)
        outline.push({
          a: place(s.a),
          b: place(s.b),
          width: s.width,
          ...(s.arc ? { arc: { c: place(s.arc.c), dir: turn(s.arc.dir) } } : {}),
        });
  };
  const onEdge = (item: SExpr): item is Node =>
    isList(item) && GRAPHICS.test(item[0] as string) && str(childByTag(item, "layer")) === EDGE;

  for (const item of root.filter(onEdge)) outlineItem(item, -1, (p) => p, false);

  const footprintNodes = [...childrenByTag(root, "footprint"), ...childrenByTag(root, "module")];
  // Two forms of a pad's `pinfunction` are in files: the symbol's pin name, and that name with
  // `_<pad number>` after it. A board where every pad has the second form is read as that form.
  const functions = footprintNodes.flatMap((fp) =>
    childrenByTag(fp, "pad").flatMap((pad) => {
      const written = str(childByTag(pad, "pinfunction"));
      return written ? [written.endsWith(`_${str(pad, 1) ?? ""}`)] : [];
    })
  );
  const numbered = functions.length > 0 && functions.every(Boolean);

  let unnamedComponents = 0;
  let unnamedFootprints = 0;
  for (const fp of footprintNodes) {
    const at = childByTag(fp, "at");
    const fx = um(num(at, 1) ?? 0);
    const fy = um(-(num(at, 2) ?? 0));
    const rot = num(at, 3) ?? 0;
    const side = str(childByTag(fp, "layer")) ?? topCopper;
    const bottom = side === bottomCopper && all.copper.length > 1;
    // A footprint on the bottom is stored already flipped top to bottom: its stored y, kept as it
    // is, is the footprint seen from above mounted on the top, and its turn is half a turn more.
    const flip = bottom ? 1 : -1;
    const rotation = turned(bottom ? rot + 180 : rot);
    const layerName = (canonical: string): string =>
      docName(bottom ? (oppositeOf(canonical) ?? canonical) : canonical);
    const fpMargins = {
      mask: num(childByTag(fp, "solder_mask_margin")),
      paste: num(childByTag(fp, "solder_paste_margin")),
      pasteRatio:
        num(childByTag(fp, "solder_paste_ratio")) ??
        num(childByTag(fp, "solder_paste_margin_ratio")),
    };

    let refdes: string | undefined;
    const properties: Record<string, string> = {};
    for (const p of childrenByTag(fp, "property")) {
      const [k, v] = [str(p, 1), str(p, 2)];
      if (k === "Reference") refdes = v;
      // KiCad's own `ki_` fields are bookkeeping
      else if (k && v && !k.startsWith("ki_")) properties[k] = v;
    }
    // the schematic sheet a part comes from: a property in KiCad 6 and 7 files, a token of its own
    // later. shortcut: stated under the property names until the schema has a key for it.
    for (const [token, key] of [
      ["sheetname", "Sheetname"],
      ["sheetfile", "Sheetfile"],
    ]) {
      const v = str(childByTag(fp, token));
      if (v) properties[key] ??= v;
    }
    for (const t of childrenByTag(fp, "fp_text")) {
      if (str(t, 1) === "reference") refdes = str(t, 2);
      else if (str(t, 1) === "value" && str(t, 2)) properties.Value = str(t, 2)!;
    }
    const taken = new Set(Object.keys(components));
    const ref = uniqueName(refdes || componentName(++unnamedComponents), taken);
    const compPins: NonNullable<UniversalBoard["components"][string]["pins"]> = {};

    const body: BoardFootprint = { pads: [] };
    for (const pad of childrenByTag(fp, "pad")) {
      const type = str(pad, 2) ?? "";
      const pin = str(pad, 1) || undefined;
      const shape = str(pad, 3) ?? "";
      const pa = childByTag(pad, "at");
      const theta = num(pa, 3) ?? 0; // absolute: the footprint's turn is in it
      const size = childByTag(pad, "size");
      const [w, h] = [num(size, 1) ?? 0, num(size, 2) ?? num(size, 1) ?? 0];
      const drill = childByTag(pad, "drill");
      const off = childByTag(drill, "offset");
      const figureAt = off ? { x: um(num(off, 1) ?? 0), y: um(flip * (num(off, 2) ?? 0)) } : {};
      const layers = expandLayers(
        (childByTag(pad, "layers") ?? [])
          .slice(1)
          .filter((l): l is string => typeof l === "string"),
        all
      );
      const onCopper = layers.some((l) => l.endsWith(".Cu"));
      // a `padstack` block states another figure for the inner layers, the back, or each layer
      const perLayer = childByTag(pad, "padstack");
      const perLayerMode = str(childByTag(perLayer, "mode"));
      const ownFigure = (canonical: string): Node | undefined =>
        childrenByTag(perLayer, "layer").find(
          (l) =>
            str(l, 1) ===
            (perLayerMode === "custom" || canonical === "B.Cu"
              ? canonical
              : canonical === "F.Cu"
                ? ""
                : "Inner")
        );

      const radius =
        shape === "roundrect"
          ? (num(childByTag(pad, "roundrect_rratio")) ?? 0.25) * Math.min(w, h)
          : 0;
      let polygon: BoardPoint[] | undefined;
      const delta = childByTag(pad, "rect_delta");
      const chamfered = (childByTag(pad, "chamfer") ?? []).slice(1) as string[];
      if (shape === "trapezoid" && delta) {
        // rect_delta (dy dx): the left and right sides grow and shrink by dy, the top and bottom by dx
        const [dy, dx] = [-(num(delta, 1) ?? 0) / 2, -(num(delta, 2) ?? 0) / 2];
        const page: [number, number][] = [
          [-w / 2 - dx, -h / 2 + dy],
          [w / 2 + dx, -h / 2 - dy],
          [w / 2 - dx, h / 2 + dy],
          [-w / 2 + dx, h / 2 - dy],
        ];
        polygon = page.map(([x, y]): BoardPoint => [um(x), um(flip * y)]);
      } else if (chamfered.length && (shape === "roundrect" || shape === "rect")) {
        // corners cut by the chamfer, the others rounded by the radius: around the pad counterclockwise, Y up
        const c = (num(childByTag(pad, "chamfer_ratio")) ?? 0) * Math.min(w, h);
        const [X, Y] = [w / 2, h / 2];
        polygon = [];
        for (const [lx, ly] of [
          [1, -1],
          [1, 1],
          [-1, 1],
          [-1, -1],
        ]) {
          const name = `${ly / flip < 0 ? "top" : "bottom"}_${lx < 0 ? "left" : "right"}`;
          const cutBy = chamfered.includes(name) ? c : radius;
          // the corner is entered along one side and left along the other
          const alongX = lx * ly < 0;
          const entry: [number, number] = alongX
            ? [lx * (X - cutBy), ly * Y]
            : [lx * X, ly * (Y - cutBy)];
          const exit: [number, number] = alongX
            ? [lx * X, ly * (Y - cutBy)]
            : [lx * (X - cutBy), ly * Y];
          if (!(cutBy > 0)) polygon.push([um(lx * X), um(ly * Y)]);
          else if (chamfered.includes(name))
            polygon.push([um(entry[0]), um(entry[1])], [um(exit[0]), um(exit[1])]);
          else
            polygon.push(
              [um(entry[0]), um(entry[1])],
              [um(exit[0]), um(exit[1]), um(lx * (X - radius)), um(ly * (Y - radius)), "ccw"]
            );
        }
      }
      const anchor =
        shape === "custom"
          ? (str(childByTag(childByTag(pad, "options"), "anchor")) ?? "circle")
          : shape;

      const maskMargin = num(childByTag(pad, "solder_mask_margin")) ?? fpMargins.mask ?? board.mask;
      const pasteMargin =
        num(childByTag(pad, "solder_paste_margin")) ?? fpMargins.paste ?? board.paste;
      const pasteRatio =
        num(childByTag(pad, "solder_paste_margin_ratio")) ??
        fpMargins.pasteRatio ??
        board.pasteRatio;

      const stack: BoardPadstack = { pads: {} };
      if (type === "thru_hole" || type === "np_thru_hole") {
        if (str(drill, 1) === "oval") {
          const [dw, dh] = [num(drill, 2) ?? 0, num(drill, 3) ?? num(drill, 2) ?? 0];
          if (dw > 0 && dh > 0) {
            if (dw === dh) stack.drill = um(dw);
            else stack.slot = { width: um(dw), height: um(dh) };
          }
        } else if ((num(drill, 1) ?? 0) > 0) stack.drill = um(num(drill, 1)!);
        if (type === "np_thru_hole") stack.plated = false;
      }
      // an unplated hole no smaller than its pad has no copper around it: KiCad flashes nothing on copper
      const noCopper =
        type === "np_thru_hole" &&
        Math.max(w, h) <= (num(drill, str(drill, 1) === "oval" ? 2 : 1) ?? 0);
      for (const canonical of layers) {
        let grow: [number, number] = [0, 0];
        let [kind, r] = [anchor, radius];
        if (canonical.endsWith(".Cu")) {
          if (noCopper) continue;
          const own = ownFigure(canonical);
          if (own) {
            const word = str(childByTag(own, "shape")) ?? shape;
            const [ow, oh] = [num(childByTag(own, "size"), 1), num(childByTag(own, "size"), 2)];
            const shift = childByTag(own, "offset");
            // shortcut: a trapezoid, chamfered or custom figure of one layer is stated by the pad's
            // own figure and counted; no fixture pad on film has one that is proven here
            if (!["circle", "oval", "rect", "roundrect"].includes(word) || ow === undefined) {
              leftOut.padstackPads++;
            } else {
              const f = figure(
                word,
                ow,
                oh ?? ow,
                word === "roundrect"
                  ? (num(childByTag(own, "roundrect_rratio")) ?? 0.25) * Math.min(ow, oh ?? ow)
                  : 0,
                undefined,
                shift ? { x: um(num(shift, 1) ?? 0), y: um(flip * (num(shift, 2) ?? 0)) } : {}
              );
              if (f) stack.pads[layerName(canonical)] = f;
              continue;
            }
          }
        } else if (canonical.endsWith(".Mask")) {
          // the mask opening is the pad's outline moved out by the margin: corners round by it
          // a pad on no copper layer is opened as drawn
          const m = onCopper ? maskMargin : 0;
          grow = [m, m];
          if (anchor === "roundrect") r = radius + m;
          else if (anchor === "rect" && m > 0) [kind, r] = ["roundrect", m];
        } else if (canonical.endsWith(".Paste")) {
          // a pad on paste alone is flashed as drawn; otherwise the pad is resized and keeps its corner ratio
          if (onCopper) grow = [pasteMargin + pasteRatio * w, pasteMargin + pasteRatio * h];
          // grown alike on both axes the outline moves and its corners with it; otherwise the pad is
          // resized and keeps its corner ratio
          if (anchor === "roundrect")
            r =
              grow[0] === grow[1]
                ? Math.max(0, radius + grow[0])
                : (radius / Math.min(w, h)) * Math.min(w + 2 * grow[0], h + 2 * grow[1]);
        } else continue; // a pad on a drawing layer is not a figure of the padstack
        if (polygon && (grow[0] || grow[1])) {
          leftOut.maskOpenings++;
          continue;
        }
        const f = figure(kind, w + 2 * grow[0], h + 2 * grow[1], r, polygon, figureAt);
        if (f) stack.pads[layerName(canonical)] = f;
      }

      const px = um(num(pa, 1) ?? 0);
      const py = um(flip * (num(pa, 2) ?? 0));
      const turn = turned(bottom ? rot - theta : theta - rot);

      // A custom pad is its anchor and its primitives, which KiCad flashes merged into one polygon.
      // Each is stated as a figure of its own on the same pin: together they cover the same copper.
      const extra: Record<string, BoardPad>[] = [];
      if (shape === "custom") {
        const grown = (canonical: string): number | undefined =>
          canonical.endsWith(".Cu")
            ? 0
            : canonical.endsWith(".Mask")
              ? onCopper
                ? maskMargin
                : 0
              : canonical.endsWith(".Paste")
                ? !onCopper || (pasteMargin === 0 && pasteRatio === 0)
                  ? 0
                  : undefined
                : undefined;
        const local = (node: Node | undefined): [number, number] | undefined => {
          const [x, y] = [num(node, 1), num(node, 2)];
          return x === undefined || y === undefined ? undefined : [x, flip * y];
        };
        // one figure on every layer of the pad: `make` gets the growth of the layer and returns the figure
        const add = (make: (g: number) => BoardPad | undefined): void => {
          const set: Record<string, BoardPad> = {};
          for (const canonical of layers) {
            const g = grown(canonical);
            if (g === undefined) {
              if (canonical.endsWith(".Paste")) leftOut.maskOpenings++;
              continue;
            }
            const f = make(g);
            if (f) set[layerName(canonical)] = f;
          }
          if (Object.keys(set).length) extra.push(set);
        };
        // a stroke with round ends is an oval
        const stroke = (a: [number, number], b: [number, number], width: number): void =>
          add((g) => {
            const t = width + 2 * g;
            const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (!(t > 0)) return undefined;
            const at = { x: um((a[0] + b[0]) / 2), y: um((a[1] + b[1]) / 2) };
            if (length === 0) return { shape: "circle", width: um(t), ...at };
            const angle = turned((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI);
            return {
              shape: "oval",
              width: um(length + t),
              height: um(t),
              ...at,
              ...(angle ? { rotation: angle } : {}),
            };
          });
        const filledPolygon = (ring: [number, number][], width: number): void => {
          add((g) =>
            g < 0
              ? undefined
              : { shape: "polygon", points: ring.map(([x, y]): BoardPoint => [um(x), um(y)]) }
          );
          ring.forEach((a, i) => stroke(a, ring[(i + 1) % ring.length], width));
        };
        for (const prim of (childByTag(pad, "primitives") ?? []).filter(isList)) {
          const kind = prim[0] as string;
          const width =
            num(childByTag(prim, "width")) ??
            num(childByTag(childByTag(prim, "stroke"), "width")) ??
            0;
          const fill = str(childByTag(prim, "fill"));
          const filled = fill === undefined ? true : fill === "yes" || fill === "solid";
          const [a, b] = [local(childByTag(prim, "start")), local(childByTag(prim, "end"))];
          if (kind === "gr_poly") {
            const pts = childByTag(prim, "pts");
            const ring = childrenByTag(pts, "xy").flatMap((q) => (local(q) ? [local(q)!] : []));
            if (childrenByTag(pts, "arc").length || ring.length < 3 || !filled)
              leftOut.customPads++;
            else filledPolygon(ring, width);
          } else if (kind === "gr_line" && a && b) stroke(a, b, width);
          else if (kind === "gr_rect" && a && b && filled)
            filledPolygon(
              [
                [a[0], a[1]],
                [b[0], a[1]],
                [b[0], b[1]],
                [a[0], b[1]],
              ],
              width
            );
          else if (kind === "gr_circle" && filled && b) {
            const c = local(childByTag(prim, "center"));
            if (!c) leftOut.customPads++;
            else {
              const d = 2 * Math.hypot(b[0] - c[0], b[1] - c[1]) + width;
              add((g) =>
                d + 2 * g > 0
                  ? { shape: "circle", width: um(d + 2 * g), x: um(c[0]), y: um(c[1]) }
                  : undefined
              );
            }
          } else leftOut.customPads++; // an arc, a curve, a ring or a rectangle left open
        }
      }
      const round =
        Object.values(stack.pads).every((f) => f.shape === "circle" && !f.x && !f.y) && !stack.slot;
      body.pads.push({
        ...(pin ? { pin } : {}),
        x: px,
        y: py,
        ...(turn && !round ? { rotation: turn } : {}),
        padstack: padstackName(stack),
      });

      for (const set of extra)
        body.pads.push({
          ...(pin ? { pin } : {}),
          x: px,
          y: py,
          ...(turn ? { rotation: turn } : {}),
          padstack: padstackName({ pads: set }),
        });

      const net = netOf(childByTag(pad, "net"));
      if (net) {
        if (!pin) leftOut.unnamedPins++;
        else {
          const members = ((nets[net] ??= {})[ref] ??= []);
          if (!members.includes(pin)) members.push(pin);
        }
      }
      if (pin) {
        // absent where it is the pin's number itself or KiCad's `~` for no name
        const written = str(childByTag(pad, "pinfunction"));
        const named = numbered ? kicadPinName(written, pin) : written;
        const fn = named === pin || named === "~" ? undefined : named;
        const pt = str(childByTag(pad, "pintype"));
        const typed = kicadPinType(pt);
        const entry = {
          ...(fn ? { name: fn } : {}),
          ...(typed ? { type: typed } : {}),
          ...(pt?.endsWith("+no_connect") ? { noConnect: true as const } : {}),
        };
        if (Object.keys(entry).length) compPins[pin] = { ...compPins[pin], ...entry };
      }
    }

    // the footprint's own outline graphics, placed on the board
    const toBoard = placer({ x: fx, y: fy, rotation }, bottom);
    for (const item of fp.filter(onEdge))
      outlineItem(item, flip, ([x, y]) => toBoard(x, y), bottom);

    const libName = str(fp, 1) || footprintName(++unnamedFootprints);
    // two placements of one footprint may list its pads in another order
    const content = `${libName}\0${JSON.stringify(body.pads.map((p) => JSON.stringify(p)).sort())}`;
    let fpName = footprintByContent.get(content);
    if (!fpName) {
      fpName = uniqueName(libName, footprintNames);
      footprintNames.add(fpName);
      footprintByContent.set(content, fpName);
      footprints[fpName] = body;
    }
    components[ref] = {
      footprint: fpName,
      layer: docName(bottom ? bottomCopper! : topCopper),
      x: fx,
      y: fy,
      rotation,
      ...(Object.keys(properties).length ? { properties } : {}),
      ...(Object.keys(compPins).length ? { pins: compPins } : {}),
    };
  }
  // a net only tracks, vias or zones are on is a net of the board too
  // -------------------------------------------------------------------------------------
  // Copper: tracks, vias and zone fills, each under its net ("" for copper on no net)
  // -------------------------------------------------------------------------------------
  const copper: NonNullable<UniversalBoard["copper"]> = {};
  const copperOf = (item: Node): BoardNetCopper => {
    const net = netOf(childByTag(item, "net")) ?? "";
    if (net) nets[net] ??= {};
    return (copper[net] ??= {});
  };
  const xy = (node: Node | undefined): [number, number] => [
    um(num(node, 1) ?? 0),
    um(-(num(node, 2) ?? 0)),
  ];
  const copperNames = new Set(all.copper.map(docName));
  const copperLayer = (item: Node): string | undefined => {
    const canonical = str(childByTag(item, "layer"));
    return canonical && all.nameOf.has(canonical) ? docName(canonical) : undefined;
  };
  const fillsDrawn: BoardDrawings = {};
  // A track names one layer, or its copper layer and the mask layer it opens: the opening is the
  // track drawn wider by its `solder_mask_margin` on each side.
  const trackLayer = (item: Node, width: number, points: BoardPoint[]): string | undefined => {
    const named = (childByTag(item, "layers") ?? []).slice(1).map(String);
    for (const mask of named.filter((l) => l.endsWith(".Mask") && all.nameOf.has(l)))
      (fillsDrawn[docName(mask)] ??= []).push({
        points,
        width: width + 2 * um(num(childByTag(item, "solder_mask_margin")) ?? 0),
      });
    const layer = copperLayer(item) ?? docName(named.find((l) => l.endsWith(".Cu")) ?? "");
    return copperNames.has(layer) ? layer : undefined;
  };

  // where a track ends on each layer: a via whose unused pads are removed keeps a pad there
  const trackEnds = new Map<string, Set<string>>();
  const spot = (p: XY): string => `${Math.round(p[0])},${Math.round(p[1])}`;
  const endAt = (layer: string, ...ends: XY[]): void => {
    if (!trackEnds.has(layer)) trackEnds.set(layer, new Set());
    for (const p of ends) trackEnds.get(layer)!.add(spot(p));
  };
  for (const item of childrenByTag(root, "segment")) {
    const [a, b] = [xy(childByTag(item, "start")), xy(childByTag(item, "end"))];
    const width = um(num(childByTag(item, "width")) ?? 0);
    const layer = trackLayer(item, width, [a, b]);
    if (!layer) continue;
    (copperOf(item).tracks ??= []).push({ layer, width, points: [a, b] });
    endAt(layer, a, b);
  }
  for (const item of childrenByTag(root, "arc")) {
    const [a, m, b] = [
      xy(childByTag(item, "start")),
      xy(childByTag(item, "mid")),
      xy(childByTag(item, "end")),
    ];
    const c = circumcentre(a, m, b);
    const cross = (m[0] - a[0]) * (b[1] - a[1]) - (m[1] - a[1]) * (b[0] - a[0]);
    const width = um(num(childByTag(item, "width")) ?? 0);
    const points: BoardPoint[] = [a, c ? [b[0], b[1], c[0], c[1], cross < 0 ? "cw" : "ccw"] : b];
    const layer = trackLayer(item, width, points);
    if (!layer) continue;
    (copperOf(item).tracks ??= []).push({ layer, width, points });
    endAt(layer, a, b);
  }

  // A KiCad 4 or 5 via may state no drill: its hole is the `via_drill` of its net's class.
  const classDrill = new Map<string, number>();
  let defaultDrill: number | undefined;
  for (const cls of childrenByTag(root, "net_class")) {
    const drill = num(childByTag(cls, "via_drill"));
    if (drill === undefined) continue;
    if (str(cls, 1) === "Default") defaultDrill = drill;
    for (const member of childrenByTag(cls, "add_net")) classDrill.set(str(member, 1) ?? "", drill);
  }
  // `(tenting front back)` names the tented sides; `(tenting (front yes) (back no))` states each
  const tented = (node: Node | undefined, side: string): boolean | undefined => {
    if (!node) return undefined;
    const stated = str(childByTag(node, side));
    if (stated === "yes" || stated === "no") return stated === "yes";
    return node.some(isList) ? undefined : node.includes(side);
  };
  // a board that states no tenting is plotted with its vias covered
  const boardTented = (side: string): boolean => tented(childByTag(setup, "tenting"), side) ?? true;
  for (const item of childrenByTag(root, "via")) {
    const kind = item.find((w) => w === "blind" || w === "micro");
    const named = (childByTag(item, "layers") ?? []).slice(1).filter((l) => typeof l === "string");
    const [from, to] = [all.copper.indexOf(named[0]), all.copper.indexOf(named[1])];
    if (from < 0 || to < 0) {
      leftOut.vias++;
      continue;
    }
    const span = all.copper.slice(Math.min(from, to), Math.max(from, to) + 1);
    const net = netOf(childByTag(item, "net")) ?? "";
    const at = xy(childByTag(item, "at"));
    // the size on each layer: the via's own, or the one its `padstack` states for that layer
    const stated = childByTag(item, "padstack");
    const mode = str(childByTag(stated, "mode"));
    const own = num(childByTag(item, "size")) ?? 0;
    const sizeOn = (canonical: string): number => {
      const key =
        mode === "custom"
          ? canonical
          : canonical === span.at(-1)
            ? "B.Cu"
            : canonical === span[0]
              ? ""
              : "Inner";
      const entry = childrenByTag(stated, "layer").find((l) => str(l, 1) === key);
      return num(childByTag(entry, "size")) ?? own;
    };
    // `remove_unused_layers`: a pad stays where a track ends on the via or a zone connects to it,
    // and on the two end layers where `keep_end_layers` says so
    // a via on no net keeps every pad
    const removes = net !== "" && str(childByTag(item, "remove_unused_layers")) === "yes";
    const keepsEnds = str(childByTag(item, "keep_end_layers")) === "yes";
    const zoneLayers = new Set((childByTag(item, "zone_layer_connections") ?? []).slice(1));
    const pads: BoardPadstack["pads"] = {};
    span.forEach((canonical, i) => {
      const layer = docName(canonical);
      const end = i === 0 || i === span.length - 1;
      if (
        removes &&
        !(end && keepsEnds) &&
        !zoneLayers.has(canonical) &&
        !trackEnds.get(layer)?.has(spot(at))
      )
        return;
      const size = sizeOn(canonical);
      if (size > 0) pads[layer] = { shape: "circle", width: um(size) };
    });
    // The mask is open over a via on a side that is not tented: the via's own `tenting` says so,
    // else the board's. The opening is the via's pad on that side, wider by the board's margin.
    span.forEach((canonical, i) => {
      if (i !== 0 && i !== span.length - 1) return;
      const side =
        canonical === all.copper[0] ? "front" : canonical === all.copper.at(-1) ? "back" : "";
      const mask = side === "front" ? "F.Mask" : "B.Mask";
      if (
        (!side || !all.nameOf.has(mask) || tented(childByTag(item, "tenting"), side)) ??
        boardTented(side)
      )
        return;
      const size = sizeOn(canonical) + 2 * board.mask;
      if (size > 0) pads[docName(mask)] = { shape: "circle", width: um(size) };
    });
    const drill =
      num(childByTag(item, "drill")) ??
      (kind === "micro" ? undefined : (classDrill.get(net) ?? defaultDrill));
    if (drill === undefined) leftOut.viaDrills++;
    if (net) nets[net] ??= {};
    ((copper[net] ??= {}).vias ??= []).push({
      x: at[0],
      y: at[1],
      padstack: padstackName({ ...(drill ? { drill: um(drill) } : {}), pads }),
    });
  }

  // A zone's copper is its stored fill. A board older than KiCad 6 whose zone does not say
  // `filled_areas_thickness no` stores the fill without the stroke of its outline: the copper is
  // the polygon plus its outline drawn with a round pen of the zone's minimum width.
  const stamp = Number(str(childByTag(root, "version")) ?? 0);
  for (const zone of childrenByTag(root, "zone")) {
    const conductors = copperOf(zone);
    const fill = childByTag(zone, "fill");
    const stroked =
      stamp < 20211014 && str(childByTag(fill, "filled_areas_thickness")) !== "no"
        ? um(num(childByTag(zone, "min_thickness")) ?? 0)
        : 0;
    if (childByTag(zone, "fill_segments")) leftOut.fillSegments++;
    for (const filled of childrenByTag(zone, "filled_polygon")) {
      const layer = copperLayer(filled) ?? copperLayer(zone);
      const pts = childByTag(filled, "pts");
      const points = childrenByTag(pts, "xy").map((q): BoardPoint => xy(q));
      if (!layer || points.length < 3 || childrenByTag(pts, "arc").length) {
        leftOut.fills++;
        continue;
      }
      // a fill on a mask or paste layer is an opening of that layer, a figure drawn on it
      if (!copperNames.has(layer)) {
        (fillsDrawn[layer] ??= []).push({ points });
        continue;
      }
      (conductors.pours ??= []).push({ layer, points });
      if (stroked > 0)
        (conductors.tracks ??= []).push({ layer, width: stroked, points: [...points, points[0]] });
    }
  }
  for (const net of Object.keys(copper)) if (!Object.keys(copper[net]).length) delete copper[net];

  // the outline: every closed ring an area, a ring inside another its void
  const { rings, open } = chain(outline);
  const areas: { points: BoardPoint[]; voids?: BoardPoint[][] }[] = [];
  const flat = new Map<BoardPoint[], XY[]>();
  const within = (p: BoardPoint, ring: BoardPoint[]): boolean => {
    if (!flat.has(ring)) flat.set(ring, chords(ring));
    return inside(p, flat.get(ring)!);
  };
  const bySize = [...outlineRings, ...rings]
    .map((ring) => ({ ring, area: ringArea(ring) }))
    .sort((a, b) => b.area - a.area);
  for (const { ring } of bySize) {
    const holder = areas.find(
      (a) => within(ring[0], a.points) && !(a.voids ?? []).some((v) => within(ring[0], v))
    );
    if (holder) (holder.voids ??= []).push(ring);
    else areas.push({ points: ring });
  }
  leftOut.openOutlines = open.length;
  const drawings: BoardDrawings = {};
  const edgeItems = [
    ...areas,
    ...open.map((s) => ({
      points: [
        [s.a[0], s.a[1]] as BoardPoint,
        (s.arc
          ? [s.b[0], s.b[1], s.arc.c[0], s.arc.c[1], s.arc.dir]
          : [s.b[0], s.b[1]]) as BoardPoint,
      ],
      width: s.width,
    })),
  ];
  if (edgeItems.length && all.nameOf.has(EDGE)) drawings[all.nameOf.get(EDGE)!] = edgeItems;
  for (const [layer, items] of Object.entries(fillsDrawn)) (drawings[layer] ??= []).push(...items);

  return {
    board: {
      layers: all.layers,
      nets,
      components,
      ...(Object.keys(footprints).length ? { footprints } : {}),
      ...(Object.keys(padstacks).length ? { padstacks } : {}),
      ...(Object.keys(copper).length ? { copper } : {}),
      ...(Object.keys(drawings).length ? { drawings } : {}),
    },
    formatVersion: str(childByTag(root, "version")),
    leftOut,
  };
};
