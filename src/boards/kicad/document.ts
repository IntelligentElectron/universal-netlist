/**
 * A KiCad board (`.kicad_pcb`) as a Universal Board document: its layers, its stackup, its
 * outline, its components with their pins, its nets, footprints and padstacks, its tracks,
 * vias and zone fills, its drawings and texts, and its design rules (`rules.ts`).
 * docs/kicad-pcb-format.md states each rule here with its evidence.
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
import { drawnThickness, kicadTextLines } from "./glyphs.js";
import { readKicadRules, type KicadRules } from "./rules.js";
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
  /** Curves and polygons of the outline layer with a point missing. */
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
  /** Primitives of custom pads that are unfilled shapes of no line width, or have a point missing. */
  customPads: number;
  /** Mask and paste openings that leave nothing of a polygon pad's side, and paste openings of custom pads with a margin. */
  maskOpenings: number;
  /** Pads on a net that have no number, so they state no pin. */
  unnamedPins: number;
  /** Pads with a figure of their own on each layer, stated by their first figure. */
  padstackPads: number;
  /** Pad figures and footprint drawings on a layer the board does not have (for a part on the bottom, the twin of the layer the file names). */
  absentLayer: number;
  /** Graphic shapes not read: polygons with arcs. */
  graphics: number;
  /** Visible texts stated without the lines that draw them: markup, variables, knockout, an unknown character. */
  texts: number;
  /** Text boxes, dimensions, tables and barcodes: not read yet. */
  otherDrawings: number;
  /** Zones saved unfilled: their `fill` does not say `yes` and they store no copper. */
  unfilledZones: number;
  /** Shapes drawn dashed or dotted, stated as solid lines. */
  dashedLines: number;
}

export interface KicadDocument {
  board: UniversalBoard;
  formatVersion?: string;
  leftOut: KicadLeftOut;
  /** The rules read, with what the rule files hold that the document states another way or not at all. */
  rules: KicadRules;
  /** The net and layers of each zone saved unfilled, which states no copper. */
  unfilledZones: Array<{ net: string; layers: string[] }>;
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

/**
 * The layer that takes a layer's place when the board is turned over. `copper` is the board's
 * copper, top to bottom: a copper layer's twin is the one as far from the bottom as it is from
 * the top, the inner ones too, and the middle one of an odd number has none.
 */
const oppositeOf = (canonical: string, copper: readonly string[]): string | undefined => {
  const at = copper.indexOf(canonical);
  if (at >= 0) return at === copper.length - 1 - at ? undefined : copper[copper.length - 1 - at];
  return canonical.startsWith("F.")
    ? `B.${canonical.slice(2)}`
    : canonical.startsWith("B.")
      ? `F.${canonical.slice(2)}`
      : undefined;
};

/**
 * KiCad 4 and 5 let the designer rename a copper layer, and then write the new name wherever the
 * layer is meant: `(0 Top signal)` in the table, `(layer Top)` on a track. The layer is known by
 * its number: 0 is the front and 31 the back, and in a version 3 file 15 is the front and 0 the
 * back. This gives such a file the form KiCad 6 writes, the standard name everywhere and the
 * designer's name as the fourth word of the table row.
 */
const standardCopperNames = (root: Node): void => {
  const [front, back] = str(childByTag(root, "version")) === "3" ? ["15", "0"] : ["0", "31"];
  const renamed = new Map<string, string>();
  const rows = (childByTag(root, "layers") ?? []).slice(1).filter(isList);
  for (const row of rows) {
    const [id, name, type] = [str(row, 0), str(row, 1), str(row, 2)];
    if (!id || !name || name.endsWith(".Cu") || !/^(signal|power|mixed|jumper)$/.test(type ?? ""))
      continue;
    // a name two rows share says which layer nowhere: left as written
    if (rows.some((other) => other !== row && str(other, 1) === name)) continue;
    const standard = id === front ? "F.Cu" : id === back ? "B.Cu" : `In${id}.Cu`;
    renamed.set(name, standard);
    row.splice(1, 2, standard, type!, name);
  }
  if (!renamed.size) return;
  const walk = (node: Node, table: boolean): void => {
    const names = !table && (node[0] === "layer" || node[0] === "layers");
    for (let i = 1; i < node.length; i++) {
      const child = node[i];
      if (isList(child)) walk(child, false);
      else if (names && renamed.has(child)) node[i] = renamed.get(child)!;
    }
  };
  for (const child of root) if (isList(child)) walk(child, child[0] === "layers");
};

const readLayers = (root: Node): KicadLayers => {
  const table = (childByTag(root, "layers") ?? []).slice(1).filter(isList);
  const rows = table.map((row) => ({
    canonical: str(row, 1) ?? "",
    use: str(row, 2),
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
    const opposite = oppositeOf(canonical, ordered);
    const use = byCanonical.get(canonical)?.use;
    return {
      name: nameOf.get(canonical)!,
      type: layerType(canonical),
      ...(canonical.endsWith(".Cu") && (use === "power" || use === "mixed" || use === "jumper")
        ? { use }
        : {}),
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
  /** The points between a and b of a curve stated as chords: one item of the outline, joined by its two ends. */
  via?: XY[];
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

// shortcut: a width below zero (4 corpus boards) is stated as zero; what KiCad draws for it is open
const strokeWidth = (item: Node): number =>
  Math.max(
    0,
    um(num(childByTag(childByTag(item, "stroke"), "width")) ?? num(childByTag(item, "width")) ?? 0)
  );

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
  if (kind === "curve") {
    // a cubic Bezier through its four control points, as 32 chords
    const q = childrenByTag(childByTag(item, "pts"), "xy").flatMap((p) => {
      const at = xy(p, flip);
      return at ? [at] : [];
    });
    if (q.length !== 4) return undefined;
    const at = (t: number): XY => {
      const u = 1 - t;
      const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      return [
        clean(k[0] * q[0][0] + k[1] * q[1][0] + k[2] * q[2][0] + k[3] * q[3][0]),
        clean(k[0] * q[0][1] + k[1] * q[1][1] + k[2] * q[2][1] + k[3] * q[3][1]),
      ];
    };
    return Array.from({ length: 32 }, (_, i) => ({
      a: i === 0 ? q[0] : at(i / 32),
      b: i === 31 ? q[3] : at((i + 1) / 32),
      width,
    }));
  }
  return undefined;
};

/** The text of a footprint text. KiCad 6 writes `locked` before the text of a locked one. */
const fpText = (t: Node): string | undefined =>
  t[2] === "locked" && typeof t[3] === "string" ? t[3] : str(t, 2);

type Drawn = BoardDrawings[string][number];

/**
 * The lines of a dimension, with Y up. KiCad 4 and 5 store them; KiCad 6 on stores the two
 * measured points, the height of the crossbar over them and the style, and the lines follow:
 * an extension line from each point, starting `extension_offset` away from it and passing the
 * crossbar by `extension_height`; the crossbar; and two arrow lines of `arrow_length` at each
 * of its ends, 27.5 degrees either side of it. Undefined for a kind not read (leader, radial, centre).
 */
const dimensionLines = (item: Node): Drawn[] | undefined => {
  const pair = (node: Node | undefined): [XY, XY] | undefined => {
    const [a, b] = childrenByTag(childByTag(node, "pts") ?? node, "xy").map((p) => xy(p, -1));
    return a && b ? [a, b] : undefined;
  };
  const style = childByTag(item, "style");
  const width = um(num(childByTag(style, "thickness")) ?? num(childByTag(item, "width")) ?? 0);
  const line = (a: XY, b: XY): Drawn => ({
    points: [
      [clean(a[0]), clean(a[1])],
      [clean(b[0]), clean(b[1])],
    ],
    width,
  });
  const stored = ["feature1", "feature2", "crossbar", "arrow1a", "arrow1b", "arrow2a", "arrow2b"]
    .map((tag) => pair(childByTag(item, tag)))
    .filter((p): p is [XY, XY] => !!p);
  if (stored.length) return stored.map(([a, b]) => line(a, b));

  const kind = str(childByTag(item, "type"));
  const ends = pair(item);
  const height = num(childByTag(item, "height"));
  if (!ends || height === undefined || (kind !== "aligned" && kind !== "orthogonal"))
    return undefined;
  const [p, q] = ends;
  const h = um(height);
  // the unit vector the crossbar is moved along, for a positive height
  let n: XY;
  let [c1, c2]: [XY, XY] = [p, q];
  if (kind === "aligned") {
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!length) return undefined;
    n = [(q[1] - p[1]) / length, -(q[0] - p[0]) / length];
    c1 = [p[0] + n[0] * h, p[1] + n[1] * h];
    c2 = [q[0] + n[0] * h, q[1] + n[1] * h];
  } else if ((num(childByTag(item, "orientation")) ?? 0) === 0) {
    // measured along x: the crossbar is level, the height moves it down the page
    n = [0, -1];
    c1 = [p[0], p[1] - h];
    c2 = [q[0], p[1] - h];
  } else {
    n = [1, 0];
    c1 = [p[0] + h, p[1]];
    c2 = [p[0] + h, q[1]];
  }
  const offset = um(num(childByTag(style, "extension_offset")) ?? 0);
  const past = um(num(childByTag(style, "extension_height")) ?? 0);
  const arrow = um(num(childByTag(style, "arrow_length")) ?? 0);
  const out: Drawn[] = [];
  for (const [from, to] of [
    [p, c1],
    [q, c2],
  ] as [XY, XY][]) {
    const reach = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (!reach) continue;
    const u: XY = [(to[0] - from[0]) / reach, (to[1] - from[1]) / reach];
    out.push(
      line(
        [from[0] + u[0] * offset, from[1] + u[1] * offset],
        [to[0] + u[0] * past, to[1] + u[1] * past]
      )
    );
  }
  out.push(line(c1, c2));
  const span = Math.hypot(c2[0] - c1[0], c2[1] - c1[1]);
  if (span && arrow) {
    const along: XY = [(c2[0] - c1[0]) / span, (c2[1] - c1[1]) / span];
    const [cos, sin] = [Math.cos((27.5 * Math.PI) / 180), Math.sin((27.5 * Math.PI) / 180)];
    for (const [tip, sign] of [
      [c1, 1],
      [c2, -1],
    ] as [XY, number][])
      for (const side of [1, -1])
        out.push(
          line(tip, [
            tip[0] + sign * arrow * (along[0] * cos - side * along[1] * sin),
            tip[1] + sign * arrow * (along[1] * cos + side * along[0] * sin),
          ])
        );
  }
  return out;
};

/**
 * One graphic item as the lines and areas it draws, with Y up. A closed shape that is filled is
 * an area, and its outline a line where it has a width. Undefined for a shape not read here.
 */
const figuresOf = (item: Node, flip: number): Drawn[] | undefined => {
  const segs = segmentsOf(item, flip);
  if (!segs) return undefined;
  if (segs !== "closed") {
    // a curve is one line through its chords
    if ((item[0] as string).endsWith("curve"))
      return [
        {
          points: [segs[0].a, ...segs.map((s) => s.b)].map((p): BoardPoint => [p[0], p[1]]),
          width: segs[0].width,
        },
      ];
    return segs.map((s) => ({
      points: [
        [s.a[0], s.a[1]],
        s.arc ? [s.b[0], s.b[1], s.arc.c[0], s.arc.c[1], s.arc.dir] : [s.b[0], s.b[1]],
      ],
      width: s.width,
    }));
  }
  const ring = closedRing(item, flip);
  if (!ring) return undefined;
  const width = strokeWidth(item);
  const stated = childByTag(item, "fill");
  const word = str(stated, 1) ?? str(childByTag(stated, "type"));
  // an older polygon states no fill and is filled
  const filled =
    word === undefined ? (item[0] as string).endsWith("poly") : word === "solid" || word === "yes";
  const [first, last] = [ring[0], ring[ring.length - 1]];
  const closed: BoardPoint[] =
    first[0] === last[0] && first[1] === last[1] ? ring : [...ring, [first[0], first[1]]];
  return [
    ...(filled ? [{ points: ring }] : []),
    ...(width > 0 || !filled ? [{ points: closed, width }] : []),
  ];
};

/**
 * The corners of a polygon in the order written, `at` placing each. An arc among them (`start`,
 * `mid`, `end`) is its start and then its end with the centre and the direction with Y up.
 */
const ringOf = (
  pts: Node | undefined,
  at: (node: Node | undefined) => XY | undefined
): BoardPoint[] | undefined => {
  const ring: BoardPoint[] = [];
  const corner = (p: XY): void => {
    const last = ring.at(-1);
    if (!last || last[0] !== p[0] || last[1] !== p[1]) ring.push([p[0], p[1]]);
  };
  for (const node of (pts ?? []).filter(isList)) {
    if (node[0] === "xy") {
      const p = at(node);
      if (p) corner(p);
    } else if (node[0] === "arc") {
      const [a, m, b] = ["start", "mid", "end"].map((tag) => at(childByTag(node, tag)));
      if (!a || !m || !b) return undefined;
      corner(a);
      const c = circumcentre(a, m, b);
      const cross = (m[0] - a[0]) * (b[1] - a[1]) - (m[1] - a[1]) * (b[0] - a[0]);
      if (c) ring.push([b[0], b[1], c[0], c[1], cross < 0 ? "cw" : "ccw"]);
      else corner(b);
    }
  }
  return ring.length >= 3 || (ring.length === 2 && ring.some((p) => p.length === 5))
    ? ring
    : undefined;
};

/**
 * A line along an arc, narrower than the arc's diameter and round at both ends, as a ring: the
 * outer arc, the end's half circle, the inner arc back and the start's half circle.
 */
const arcBand = (a: XY, b: XY, c: XY, dir: "cw" | "ccw", width: number): BoardPoint[] => {
  const r = Math.hypot(a[0] - c[0], a[1] - c[1]);
  const back = dir === "cw" ? "ccw" : "cw";
  const on = (p: XY, radius: number): XY => [
    clean(c[0] + ((p[0] - c[0]) * radius) / r),
    clean(c[1] + ((p[1] - c[1]) * radius) / r),
  ];
  const [outer, inner] = [r + width / 2, r - width / 2];
  const [ao, bo, bi, ai] = [on(a, outer), on(b, outer), on(b, inner), on(a, inner)];
  return [
    [ao[0], ao[1]],
    [bo[0], bo[1], c[0], c[1], dir],
    [bi[0], bi[1], b[0], b[1], dir],
    [ai[0], ai[1], c[0], c[1], back],
    [ao[0], ao[1], a[0], a[1], dir],
  ];
};

/** A closed graphic item (rectangle, circle, polygon) as a ring. */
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
    return ringOf(childByTag(item, "pts"), (p) => xy(p, flip));
  }
  return undefined;
};

// KiCad joins two outline ends up to 10 um apart, measured in a straight line
// (docs/kicad-pcb-format.md section 3, Outline).
const JOINT = 10;
// ends this near are the same point: the reader's own rounding of a placed footprint's lines
const SAME = 1;
const gap = (p: XY, q: XY): number => Math.hypot(p[0] - q[0], p[1] - q[1]);

/**
 * Chain segments that meet end to end into closed rings; what closes no ring comes back as it
 * was. Ends that meet exactly are chained first, and what is left with the full joining distance,
 * so that a drawing of lines shorter than that distance keeps the shapes its ends state.
 */
const chain = (segments: Segment[]): { rings: BoardPoint[][]; open: Segment[] } => {
  const exact = chainAt(segments, SAME);
  const rest = chainAt(exact.open, JOINT);
  return { rings: [...exact.rings, ...rest.rings], open: rest.open };
};

const chainAt = (
  segments: Segment[],
  joint: number
): { rings: BoardPoint[][]; open: Segment[] } => {
  const cell = (p: XY, dx = 0, dy = 0): string =>
    `${Math.floor(p[0] / joint) + dx},${Math.floor(p[1] / joint) + dy}`;
  const joined = (p: XY, q: XY): boolean => gap(p, q) <= joint + 1e-6;
  // a line from a point to itself joins nothing
  const live = segments.map((s) => !!s.arc || !!s.via || gap(s.a, s.b) > 0);
  const at = new Map<string, number[]>();
  segments.forEach((s, i) => {
    if (!live[i]) return;
    for (const p of [s.a, s.b]) {
      const here = at.get(cell(p));
      if (here) here.push(i);
      else at.set(cell(p), [i]);
    }
  });
  /** The live segments, other than `self`, with an end at `p`. */
  const near = (p: XY, self: number): number[] =>
    [-1, 0, 1]
      .flatMap((dx) => [-1, 0, 1].flatMap((dy) => at.get(cell(p, dx, dy)) ?? []))
      .filter(
        (i) => i !== self && live[i] && (joined(segments[i].a, p) || joined(segments[i].b, p))
      );
  // A segment with an end that meets no other is on no ring, and neither is what only it held:
  // taken out one after another, so a long open chain costs its length once.
  const loose = segments.flatMap((_, i) => (live[i] ? [i] : []));
  while (loose.length) {
    const i = loose.pop()!;
    if (!live[i]) continue;
    const ends = [near(segments[i].a, i), near(segments[i].b, i)];
    if (ends[0].length && ends[1].length) continue;
    live[i] = false;
    loose.push(...ends[0], ...ends[1]);
  }
  const used = new Set<number>();
  const rings: BoardPoint[][] = [];
  for (let first = 0; first < segments.length; first++) {
    if (!live[first] || used.has(first)) continue;
    const walked = [first];
    const ring: BoardPoint[] = [];
    const start = segments[first].a;
    let here = segments[first].b;
    const push = (s: Segment, forward: boolean): void => {
      const to = forward ? s.b : s.a;
      for (const q of forward ? (s.via ?? []) : [...(s.via ?? [])].reverse())
        ring.push([q[0], q[1]]);
      if (!s.arc) ring.push([to[0], to[1]]);
      else {
        const dir = forward ? s.arc.dir : s.arc.dir === "cw" ? "ccw" : "cw";
        ring.push([to[0], to[1], s.arc.c[0], s.arc.c[1], dir]);
      }
    };
    push(segments[first], true);
    const seen = new Set<number>([first]);
    const reach = (i: number, p: XY): number =>
      Math.min(gap(segments[i].a, p), gap(segments[i].b, p));
    for (;;) {
      const from = here;
      // the nearest end of a segment not yet walked
      const next = near(from, walked.at(-1)!)
        .filter((i) => !seen.has(i) && !used.has(i))
        .sort((x, y) => reach(x, from) - reach(y, from))[0];
      // back at the start, unless a segment not yet walked is nearer than the start is
      if (next === undefined || (joined(from, start) && reach(next, from) >= gap(from, start)))
        break;
      seen.add(next);
      walked.push(next);
      const forward = gap(segments[next].a, from) <= gap(segments[next].b, from);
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

/** A trapezoid pad's corners. `rect_delta (dy dx)`: the left and right sides grow and shrink by dy, the top and bottom by dx. */
const trapezoidRing = (w: number, h: number, delta: Node, flip: number): BoardPoint[] => {
  const [dy, dx] = [-(num(delta, 1) ?? 0) / 2, -(num(delta, 2) ?? 0) / 2];
  const page: [number, number][] = [
    [-w / 2 - dx, -h / 2 + dy],
    [w / 2 + dx, -h / 2 - dy],
    [w / 2 - dx, h / 2 + dy],
    [-w / 2 + dx, h / 2 - dy],
  ];
  return page.map(([x, y]): BoardPoint => [um(x), um(flip * y)]);
};

/**
 * A convex ring with its outline moved out by `m` micrometres (in for a negative `m`). Moved out,
 * a corner is an arc about the corner; moved in, two sides meet where their lines cross.
 * Undefined where the moved outline is not the same sides in the same order.
 */
const offsetRing = (ring: BoardPoint[], m: number): BoardPoint[] | undefined => {
  if (m === 0) return ring;
  const round = m > 0;
  const area = ring.reduce((sum, p, i) => {
    const q = ring[(i + 1) % ring.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0);
  // a ring of corners alone may come the other way round
  if (area < 0) {
    if (ring.some((p) => p.length === 5)) return undefined;
    ring = [...ring].reverse();
  }
  interface Side {
    a: XY;
    b: XY;
    /** The corner the side leaves from, and for an arc its centre. */
    from: XY;
    c?: XY;
  }
  const sides: Side[] = [];
  for (const [i, p] of ring.entries()) {
    const q = ring[(i + 1) % ring.length];
    const [a, b]: XY[] = [
      [p[0], p[1]],
      [q[0], q[1]],
    ];
    if (a[0] === b[0] && a[1] === b[1]) continue;
    if (q.length === 5) {
      const c: XY = [q[2], q[3]];
      const r = Math.hypot(a[0] - c[0], a[1] - c[1]);
      if (q[4] !== "ccw" || !(r + m > 0)) return undefined;
      const on = (v: XY): XY => [
        c[0] + ((v[0] - c[0]) * (r + m)) / r,
        c[1] + ((v[1] - c[1]) * (r + m)) / r,
      ];
      sides.push({ a: on(a), b: on(b), from: a, c });
    } else {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // the outward normal of a counterclockwise ring is to the right of the way round
      const n: XY = [((b[1] - a[1]) / length) * m, (-(b[0] - a[0]) / length) * m];
      sides.push({ a: [a[0] + n[0], a[1] + n[1]], b: [b[0] + n[0], b[1] + n[1]], from: a });
    }
  }
  if (sides.length < 3) return undefined;
  const apart = (p: XY, q: XY): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-3;
  if (!round)
    for (const [i, side] of sides.entries()) {
      const before = sides[(i + sides.length - 1) % sides.length];
      if (!apart(before.b, side.a)) continue;
      // two straight sides meet where their lines cross
      if (before.c || side.c) return undefined;
      const d1: XY = [before.b[0] - before.a[0], before.b[1] - before.a[1]];
      const d2: XY = [side.b[0] - side.a[0], side.b[1] - side.a[1]];
      const det = d1[0] * d2[1] - d1[1] * d2[0];
      if (!det) return undefined;
      const t = ((side.a[0] - before.a[0]) * d2[1] - (side.a[1] - before.a[1]) * d2[0]) / det;
      const cross: XY = [before.a[0] + t * d1[0], before.a[1] + t * d1[1]];
      // a side the move leaves nothing of
      if ((cross[0] - before.a[0]) * d1[0] + (cross[1] - before.a[1]) * d1[1] <= 0)
        return undefined;
      if ((side.b[0] - cross[0]) * d2[0] + (side.b[1] - cross[1]) * d2[1] <= 0) return undefined;
      before.b = cross;
      side.a = cross;
    }
  const out: BoardPoint[] = [];
  const point = (v: XY): [number, number] => [clean(v[0]), clean(v[1])];
  for (const [i, side] of sides.entries()) {
    const before = sides[(i + sides.length - 1) % sides.length];
    if (round && apart(before.b, side.a)) out.push([...point(side.a), ...point(side.from), "ccw"]);
    out.push(side.c ? [...point(side.b), ...point(side.c), "ccw"] : point(side.b));
  }
  // the ring starts on a point a straight side ends at
  const first = out.findIndex((q) => q.length === 2);
  return first < 0 ? undefined : [...out.slice(first), ...out.slice(0, first)];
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

export const readKicadDocument = (
  text: string,
  name: string,
  /** The text of the project file beside the board (`.kicad_pro`), which holds its text variables. */
  project?: string,
  /** The text of the custom rules file beside the board (`.kicad_dru`). */
  customRules?: string
): KicadDocument | string => {
  // a file with the markers of a merge is two versions of the board, wherever the markers are
  if (!isKicadBoard(text.slice(0, 400)) || /^<<<<<<< /m.test(text)) return notABoard(name, text);
  let root: Node;
  try {
    root = parseSexpr(text)[0] as Node;
  } catch {
    return `'${name}' could not be read as a KiCad board: it is cut short or damaged. Open it in KiCad and save it again, or get a fresh copy of the file.`;
  }
  // A board with nothing on it has no layer table (KiCad writes one for a new project). A file
  // with footprints and no table is a fragment: its parts are on layers it does not state.
  if (
    !childByTag(root, "layers")?.slice(1).some(isList) &&
    root.some((c) => isList(c) && (c[0] === "footprint" || c[0] === "module"))
  )
    return `'${name}' has footprints and no layer table, so it is not a whole KiCad board. Open it in KiCad and save it again, or get the complete file.`;
  standardCopperNames(root);
  const all = readLayers(root);
  const docName = (canonical: string): string => all.nameOf.get(canonical) ?? canonical;
  const topCopper = all.copper[0];
  const bottomCopper = all.copper.at(-1);
  const leftOut: KicadLeftOut = {
    outlineCurves: 0,
    graphics: 0,
    texts: 0,
    otherDrawings: 0,
    unfilledZones: 0,
    dashedLines: 0,
    openOutlines: 0,
    vias: 0,
    viaDrills: 0,
    fills: 0,
    fillSegments: 0,
    customPads: 0,
    maskOpenings: 0,
    unnamedPins: 0,
    padstackPads: 0,
    absentLayer: 0,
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

  const netShapes: NonNullable<UniversalBoard["copper"]> = {};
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
    else if (/curve$/.test(item[0] as string) && segs.length > 1)
      outline.push({
        a: place(segs[0].a),
        b: place(segs.at(-1)!.b),
        via: segs.slice(1).map((s) => place(s.a)),
        width: segs[0].width,
      });
    else
      for (const s of segs)
        outline.push({
          a: place(s.a),
          b: place(s.b),
          width: s.width,
          ...(s.arc ? { arc: { c: place(s.arc.c), dir: turn(s.arc.dir) } } : {}),
        });
  };
  // ---------------------------------------------------------------------------------------
  // Drawings: the graphics and texts of every layer but the outline's
  // ---------------------------------------------------------------------------------------
  const drawn: BoardDrawings = {};
  const layersOf = (item: Node): string[] =>
    [
      str(childByTag(item, "layer")),
      ...(childByTag(item, "layers") ?? []).slice(1).map(String),
    ].filter((l): l is string => !!l && all.nameOf.has(l));
  const isGraphic = (item: SExpr): item is Node => isList(item) && GRAPHICS.test(item[0] as string);
  /** A shape on a mask layer that also names a copper layer is wider there by its mask margin. */
  const onLayer = (item: Node, canonical: string, figures: Drawn[]): Drawn[] => {
    const margin = um(num(childByTag(item, "solder_mask_margin")) ?? 0);
    return canonical.endsWith(".Mask") && margin
      ? figures.map((f) => ("width" in f ? { ...f, width: f.width + 2 * margin } : f))
      : figures;
  };

  // the values a `${NAME}` in a text stands for: the project's text variables, then the title block
  const variables = new Map<string, string>();
  const title = childByTag(root, "title_block");
  for (const [key, tag] of [
    ["TITLE", "title"],
    ["ISSUE_DATE", "date"],
    ["REVISION", "rev"],
    ["COMPANY", "company"],
  ])
    variables.set(key, str(childByTag(title, tag)) ?? "");
  for (const c of childrenByTag(title, "comment"))
    variables.set(`COMMENT${str(c, 1)}`, str(c, 2) ?? "");
  try {
    const stated = (JSON.parse(project ?? "{}") as { text_variables?: Record<string, unknown> })
      .text_variables;
    for (const [key, value] of Object.entries(stated ?? {})) variables.set(key, String(value));
  } catch {
    // a project file that is not JSON states no variables
  }
  const expanded = (content: string): string =>
    content.replace(/\$\{([^}]+)\}/g, (whole, key: string) => variables.get(key) ?? whole);

  const flag = (node: Node | undefined, word: string): boolean =>
    !!node && (node.includes(word) || str(childByTag(node, word)) === "yes");
  /**
   * A text as the document states it: its anchor, size and setting, and the lines that draw it
   * in KiCad's stroke font. `upright`: a footprint's text is drawn turned upright.
   */
  const textOf = (
    item: Node,
    written: string,
    at: XY,
    stored: number,
    upright: boolean
  ): Drawn | undefined => {
    const content = expanded(written);
    const effects = childByTag(item, "effects");
    if (!content.trim() || flag(item, "hide") || flag(effects, "hide")) return undefined;
    const font = childByTag(effects, "font");
    const size = childByTag(font, "size");
    const [h, w] = [um(num(size, 1) ?? 0), um(num(size, 2) ?? num(size, 1) ?? 0)];
    if (!(h > 0 && w > 0)) return void leftOut.texts++;
    const justify = (childByTag(effects, "justify") ?? []).slice(1);
    const horizontal = justify.includes("left")
      ? "left"
      : justify.includes("right")
        ? "right"
        : "center";
    const vertical = justify.includes("top")
      ? "top"
      : justify.includes("bottom")
        ? "bottom"
        : "center";
    const mirrored = justify.includes("mirror");
    const angle = ((stored % 360) + 360) % 360;
    const rotation = turned(
      upright &&
        !flag(item, "unlocked") &&
        !flag(childByTag(item, "at"), "unlocked") &&
        angle > 90 &&
        angle <= 270
        ? angle - 180
        : angle
    );
    const thickness = num(childByTag(font, "thickness"));
    const face = str(childByTag(font, "face"));
    const setting = {
      width: w,
      height: h,
      // a text that states no thickness is drawn an eighth of its smaller side thick
      thickness: thickness === undefined ? Math.min(w, h) / 8 : um(thickness),
    };
    // an outline font is stored drawn: the polygons of its `render_cache`, each an outline and its holes
    const cached = childrenByTag(childByTag(item, "render_cache"), "polygon").flatMap((polygon) => {
      const [ring, ...voids] = childrenByTag(polygon, "pts")
        .map((pts) =>
          childrenByTag(pts, "xy").map((q): BoardPoint => [
            um(num(q, 1) ?? 0),
            um(-(num(q, 2) ?? 0)),
          ])
        )
        .filter((points) => points.length >= 3);
      return ring ? [{ points: ring, ...(voids.length ? { voids } : {}) }] : [];
    });
    // a variable with no value, a tab and a knockout are set by rules this reader does not have: the text is stated without its lines
    const plain = !/\$\{|\t/.test(content) && !flag(childByTag(item, "layer"), "knockout");
    const lines =
      !face && plain
        ? kicadTextLines({
            text: content,
            x: at[0],
            y: at[1],
            ...setting,
            horizontal,
            vertical,
            rotation,
            mirrored,
            italic: flag(font, "italic"),
          })
        : undefined;
    const width = clean(drawnThickness(setting));
    const shapes = face
      ? cached
      : (lines ?? []).map(([a, b]) => ({
          points: [
            [clean(a[0]), clean(a[1])],
            [clean(b[0]), clean(b[1])],
          ] as BoardPoint[],
          width,
        }));
    // a text of characters that draw nothing has no lines and is whole
    if (!shapes.length && (face || !lines)) leftOut.texts++;
    return {
      text: content,
      x: at[0],
      y: at[1],
      height: h,
      ...(rotation ? { rotation } : {}),
      charWidth: w,
      ...(width > 0 ? { lineWidth: width } : {}),
      ...(mirrored ? { mirrored: true as const } : {}),
      ...(horizontal !== "center" ? { justify: horizontal } : {}),
      ...(face ? { font: face } : {}),
      ...(shapes.length ? { shapes } : {}),
    };
  };

  /** A dimension: its lines and its text. One inside a footprint is stored in board coordinates too. */
  const dimension = (item: Node): void => {
    const on = layersOf(item).map(docName);
    const lines = dimensionLines(item);
    if (!lines || !on.length) return void leftOut.otherDrawings++;
    const label = childByTag(item, "gr_text");
    const at = childByTag(label, "at");
    let place: XY = [um(num(at, 1) ?? 0), um(-(num(at, 2) ?? 0))];
    let angle = num(at, 3) ?? 0;
    // KiCad 4 and 5 store a text position KiCad no longer uses: the text is set along the
    // crossbar, upright, its centre one text height and one line thickness above the crossbar
    const bar = childrenByTag(childByTag(childByTag(item, "crossbar"), "pts"), "xy").map(
      (q): XY => [um(num(q, 1) ?? 0), um(-(num(q, 2) ?? 0))]
    );
    const font = childByTag(childByTag(label, "effects"), "font");
    if (bar[0] && bar[1]) {
      let along = Math.atan2(bar[1][1] - bar[0][1], bar[1][0] - bar[0][0]);
      if (along > Math.PI / 2 + 1e-9) along -= Math.PI;
      else if (along <= -Math.PI / 2 + 1e-9) along += Math.PI;
      const away = um(
        (num(childByTag(font, "size"), 1) ?? 0) + (num(childByTag(font, "thickness")) ?? 0)
      );
      place = [
        clean((bar[0][0] + bar[1][0]) / 2 - Math.sin(along) * away),
        clean((bar[0][1] + bar[1][1]) / 2 + Math.cos(along) * away),
      ];
      angle = clean((along * 180) / Math.PI);
    }
    const text = label && textOf(label, str(label, 1) ?? "", place, angle, false);
    for (const layer of on) (drawn[layer] ??= []).push(...lines, ...(text ? [text] : []));
  };

  for (const item of root.filter(isList)) {
    const tag = item[0] as string;
    if (tag === "gr_text") {
      const at = childByTag(item, "at");
      const text = textOf(
        item,
        // KiCad 6 writes `locked` before the text of a locked text
        (item[1] === "locked" && typeof item[2] === "string" ? item[2] : str(item, 1)) ?? "",
        [um(num(at, 1) ?? 0), um(-(num(at, 2) ?? 0))],
        num(at, 3) ?? 0,
        false
      );
      if (text)
        for (const canonical of layersOf(item)) (drawn[docName(canonical)] ??= []).push(text);
    } else if (tag === "dimension") dimension(item);
    else if (/^(gr_text_box|table|barcode)$/.test(tag)) leftOut.otherDrawings++;
    else if (isGraphic(item)) {
      const on = layersOf(item).filter((l) => l !== EDGE);
      if (!on.length) continue;
      const figures = figuresOf(item, -1);
      if (/^(dash|dot)/.test(str(childByTag(childByTag(item, "stroke"), "type")) ?? ""))
        leftOut.dashedLines++;
      if (!figures) {
        leftOut.graphics++;
        continue;
      }
      // a shape on a copper layer that states a net is copper of that net
      const net = netOf(childByTag(item, "net"));
      for (const canonical of on) {
        if (net && canonical.endsWith(".Cu")) {
          nets[net] ??= {};
          for (const f of figures)
            if ("width" in f)
              ((netShapes[net] ??= {}).tracks ??= []).push({
                layer: docName(canonical),
                width: f.width,
                points: f.points,
              });
            else if (!("text" in f))
              ((netShapes[net] ??= {}).pours ??= []).push({
                layer: docName(canonical),
                points: f.points,
              });
        } else (drawn[docName(canonical)] ??= []).push(...onLayer(item, canonical, figures));
      }
    }
  }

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
      docName(bottom ? (oppositeOf(canonical, all.copper) ?? canonical) : canonical);
    // The footprint is stated as if mounted on the top, so what a part on the bottom has on a
    // layer is stated on that layer's twin. A board without the layer cannot state it: counted.
    const inFrame = (canonical: string): boolean => {
      const stated = bottom ? (oppositeOf(canonical, all.copper) ?? canonical) : canonical;
      if (!all.nameOf.has(stated)) leftOut.absentLayer++;
      return all.nameOf.has(stated);
    };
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
      if (str(t, 1) === "reference") refdes = fpText(t);
      else if (str(t, 1) === "value" && fpText(t)) properties.Value = fpText(t)!;
    }
    const taken = new Set(Object.keys(components));
    const ref = uniqueName(refdes || componentName(++unnamedComponents), taken);
    const compPins: NonNullable<UniversalBoard["components"][string]["pins"]> = {};

    const body: BoardFootprint = { pads: [] };
    // a net tie: the pad groups it joins, or, in a file before KiCad 7, every pad of a footprint tagged "net tie"
    const tieNode = childByTag(fp, "net_tie_pad_groups");
    const ties = tieNode
      ? tieNode.slice(1).map((g) =>
          String(g)
            .split(",")
            .map((n) => n.trim())
            .filter(Boolean)
        )
      : /^net tie/i.test(str(childByTag(fp, "tags")) ?? "")
        ? [
            [
              ...new Set(
                childrenByTag(fp, "pad")
                  .map((p) => str(p, 1))
                  .filter((n): n is string => !!n)
              ),
            ],
          ]
        : [];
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
      ).filter(inFrame);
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
      const delta = childByTag(pad, "rect_delta");
      const chamfered = (childByTag(pad, "chamfer") ?? []).slice(1) as string[];
      /** The pad's polygon at a size: a trapezoid, or a rectangle with corners cut. */
      const ringAt = (w: number, h: number, radius: number): BoardPoint[] | undefined => {
        // rect_delta (dy dx): the left and right sides grow and shrink by dy, the top and bottom by dx
        if (shape === "trapezoid" && delta) return trapezoidRing(w, h, delta, flip);
        if (!(chamfered.length && (shape === "roundrect" || shape === "rect"))) return undefined;
        // corners cut by the chamfer, the others rounded by the radius: around the pad counterclockwise, Y up
        const c = (num(childByTag(pad, "chamfer_ratio")) ?? 0) * Math.min(w, h);
        const [X, Y] = [w / 2, h / 2];
        const polygon: BoardPoint[] = [];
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
        return polygon;
      };
      const polygon = ringAt(w, h, radius);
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
        if (canonical.endsWith(".Cu") && noCopper) continue;
        // the figure the pad states for this layer's copper; the back's mask and paste follow the back's
        const own = canonical.endsWith(".Cu")
          ? ownFigure(canonical)
          : canonical.startsWith("B.")
            ? ownFigure("B.Cu")
            : undefined;
        if (own) {
          const word = str(childByTag(own, "shape")) ?? shape;
          const [ow, oh] = [num(childByTag(own, "size"), 1), num(childByTag(own, "size"), 2)];
          const shift = childByTag(own, "offset");
          const at = shift ? { x: um(num(shift, 1) ?? 0), y: um(flip * (num(shift, 2) ?? 0)) } : {};
          const ownDelta = childByTag(own, "rect_delta");
          // the opening's margin; a paste margin on such a figure is not proven on any film
          const m = canonical.endsWith(".Cu")
            ? 0
            : canonical.endsWith(".Mask")
              ? maskMargin
              : pasteMargin || pasteRatio
                ? undefined
                : 0;
          const basic = ["circle", "oval", "rect", "roundrect"].includes(word);
          if (
            ow === undefined ||
            m === undefined ||
            !(basic || (word === "trapezoid" && ownDelta && m === 0))
          ) {
            // shortcut: a chamfered or custom figure of one layer, or a trapezoid opened wider than
            // itself, is stated by the pad's own figure and counted; no film here has one
            leftOut.padstackPads++;
          } else {
            const ratio = num(childByTag(own, "roundrect_rratio")) ?? 0.25;
            const f = figure(
              word === "rect" && m > 0 ? "roundrect" : word,
              ow + 2 * m,
              (oh ?? ow) + 2 * m,
              word === "roundrect" ? ratio * Math.min(ow, oh ?? ow) + m : m,
              word === "trapezoid" ? trapezoidRing(ow, oh ?? ow, ownDelta!, flip) : undefined,
              at
            );
            if (f) stack.pads[layerName(canonical)] = f;
            continue;
          }
        }
        if (canonical.endsWith(".Cu")) {
          // the pad's own figure, as it is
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
        }
        // a pad on any other layer (silkscreen, adhesive, a user layer) is drawn there as it is
        let ring = polygon;
        if (polygon && (grow[0] || grow[1])) {
          // a mask opening is the outline moved by the margin; a paste opening is a trapezoid's
          // outline moved by the width's amount, and a cut rectangle drawn again at the new size
          ring = canonical.endsWith(".Mask")
            ? offsetRing(polygon, um(grow[0]))
            : !(w + 2 * grow[0] > 0 && h + 2 * grow[1] > 0)
              ? undefined
              : shape === "trapezoid"
                ? offsetRing(polygon, um(grow[0]))
                : ringAt(
                    w + 2 * grow[0],
                    h + 2 * grow[1],
                    (radius / Math.min(w, h)) * Math.min(w + 2 * grow[0], h + 2 * grow[1])
                  );
          if (!ring) {
            leftOut.maskOpenings++;
            continue;
          }
        }
        const f = figure(kind, w + 2 * grow[0], h + 2 * grow[1], r, ring, figureAt);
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
        // the least a paste opening is drawn in from the copper, where both paste figures shrink it
        const shrink =
          pasteMargin <= 0 && pasteRatio <= 0 ? -(pasteMargin + pasteRatio * Math.min(w, h)) : 0;
        // `thin`: the smallest extent of the figure, which a shrink of half of it leaves nothing of
        const add = (make: (g: number) => BoardPad | undefined, thin: number): void => {
          const set: Record<string, BoardPad> = {};
          for (const canonical of layers) {
            const g = grown(canonical);
            if (g === undefined) {
              if (canonical.endsWith(".Paste") && !(shrink > 0 && thin <= 2 * shrink))
                leftOut.maskOpenings++;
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
          }, width);
        // a stroke along an arc, in micrometres
        const arcStroke = (a: XY, b: XY, c: XY, dir: "cw" | "ccw", width: number): void => {
          const r = Math.hypot(a[0] - c[0], a[1] - c[1]);
          const mm = (p: XY): [number, number] => [p[0] / 1000, p[1] / 1000];
          // a band as wide as its arc's diameter has no inner side: chords of at most 10 degrees
          if (r <= um(width / 2 + Math.max(0, maskMargin))) {
            const from = Math.atan2(a[1] - c[1], a[0] - c[0]);
            let sweep = Math.atan2(b[1] - c[1], b[0] - c[0]) - from;
            if (dir === "ccw" && sweep <= 0) sweep += 2 * Math.PI;
            if (dir === "cw" && sweep >= 0) sweep -= 2 * Math.PI;
            const n = r ? Math.ceil(Math.abs(sweep) / (Math.PI / 18)) : 1;
            const at = (k: number): XY =>
              k === n
                ? b
                : [
                    c[0] + r * Math.cos(from + (sweep * k) / n),
                    c[1] + r * Math.sin(from + (sweep * k) / n),
                  ];
            for (let k = 0; k < n; k++) stroke(mm(k ? at(k) : a), mm(at(k + 1)), width);
            return;
          }
          add((g) => {
            const t = um(width + 2 * g);
            return t > 0 ? { shape: "polygon", points: arcBand(a, b, c, dir, t) } : undefined;
          }, width);
        };
        const inUm = (q: [number, number] | undefined): XY | undefined =>
          q ? [um(q[0]), um(q[1])] : undefined;
        // the edges of a ring in micrometres, each a stroke
        const edges = (ring: BoardPoint[], width: number): void =>
          ring.forEach((a, i) => {
            const b = ring[(i + 1) % ring.length];
            if (b.length === 5) arcStroke([a[0], a[1]], [b[0], b[1]], [b[2], b[3]], b[4], width);
            else if (i + 1 < ring.length || a[0] !== b[0] || a[1] !== b[1])
              stroke([a[0] / 1000, a[1] / 1000], [b[0] / 1000, b[1] / 1000], width);
          });
        const polygon = (ring: BoardPoint[], width: number, filled: boolean): void => {
          if (filled)
            add(
              (g) => (g < 0 ? undefined : { shape: "polygon", points: ring }),
              Math.min(
                Math.max(...ring.map((q) => q[0])) - Math.min(...ring.map((q) => q[0])),
                Math.max(...ring.map((q) => q[1])) - Math.min(...ring.map((q) => q[1]))
              ) /
                1000 +
                width
            );
          edges(ring, width);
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
          // an unfilled shape of no width is on the film as a line 0.1 mm wide: whether that is
          // the pad's copper or the plot's pen is open (docs/kicad-pcb-format.md section 4)
          if (!filled && !(width > 0) && /^gr_(poly|rect|circle)$/.test(kind)) leftOut.customPads++;
          else if (kind === "gr_poly") {
            const ring = ringOf(childByTag(prim, "pts"), (q) => inUm(local(q)));
            if (!ring) leftOut.customPads++;
            else polygon(ring, width, filled);
          } else if (kind === "gr_line" && a && b) stroke(a, b, width);
          else if (kind === "gr_rect" && a && b)
            polygon(
              [
                [um(a[0]), um(a[1])],
                [um(b[0]), um(a[1])],
                [um(b[0]), um(b[1])],
                [um(a[0]), um(b[1])],
              ],
              width,
              filled
            );
          else if (kind === "gr_circle" && b && local(childByTag(prim, "center"))) {
            const c = local(childByTag(prim, "center"))!;
            const r = Math.hypot(b[0] - c[0], b[1] - c[1]);
            const d = 2 * r + width;
            if (filled)
              add(
                (g) =>
                  d + 2 * g > 0
                    ? { shape: "circle", width: um(d + 2 * g), x: um(c[0]), y: um(c[1]) }
                    : undefined,
                d
              );
            else {
              // a ring: two half circles
              const [east, west, centre] = [
                inUm([c[0] + r, c[1]])!,
                inUm([c[0] - r, c[1]])!,
                inUm(c)!,
              ];
              arcStroke(east, west, centre, "ccw", width);
              arcStroke(west, east, centre, "ccw", width);
            }
          } else if (kind === "gr_arc" || kind === "gr_curve") {
            const segs = segmentsOf(prim, flip);
            if (!segs || segs === "closed") leftOut.customPads++;
            else
              for (const sg of segs)
                if (sg.arc) arcStroke(sg.a, sg.b, sg.arc.c, sg.arc.dir, width);
                else
                  stroke([sg.a[0] / 1000, sg.a[1] / 1000], [sg.b[0] / 1000, sg.b[1] / 1000], width);
          } else leftOut.customPads++;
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
    // the footprint's graphics, in its own frame, and its texts, on the board where they are
    for (const item of fp.filter(isGraphic)) {
      const on = layersOf(item).filter((l) => l !== EDGE);
      if (!on.length) continue;
      const figures = figuresOf(item, flip);
      if (/^(dash|dot)/.test(str(childByTag(childByTag(item, "stroke"), "type")) ?? ""))
        leftOut.dashedLines++;
      if (!figures) {
        leftOut.graphics++;
        continue;
      }
      for (const canonical of on.filter(inFrame))
        ((body.drawings ??= {})[layerName(canonical)] ??= []).push(
          ...onLayer(item, canonical, figures)
        );
    }
    const placedText = (item: Node, content: string): void => {
      const own = childByTag(item, "at");
      if (!own || !layersOf(item).length) return;
      // the footprint's point plus the text's offset turned by the footprint's angle, on the page
      const [ox, oy] = [num(own, 1) ?? 0, num(own, 2) ?? 0];
      const [c, sn] = [Math.cos((rot * Math.PI) / 180), Math.sin((rot * Math.PI) / 180)];
      const at: XY = [clean(fx + um(ox * c + oy * sn)), clean(fy - um(-ox * sn + oy * c))];
      const text = textOf(
        item,
        content
          // the reference as the board writes it, which several footprints may share
          .replace(/\$\{REFERENCE\}|%R/g, refdes ?? "")
          .replace(/\$\{VALUE\}|%V/g, properties.Value ?? ""),
        at,
        num(own, 3) ?? 0,
        true
      );
      if (text)
        for (const canonical of layersOf(item)) (drawn[docName(canonical)] ??= []).push(text);
    };
    for (const t of childrenByTag(fp, "fp_text")) placedText(t, fpText(t) ?? "");
    for (const t of childrenByTag(fp, "property")) placedText(t, str(t, 2) ?? "");
    leftOut.otherDrawings += childrenByTag(fp, "fp_text_box").length;
    for (const item of childrenByTag(fp, "dimension")) dimension(item);

    const toBoard = placer({ x: fx, y: fy, rotation }, bottom);
    for (const item of fp.filter(onEdge))
      outlineItem(item, flip, ([x, y]) => toBoard(x, y), bottom);

    if (ties.some((g) => g.length > 1)) body.netTies = ties.filter((g) => g.length > 1);
    const libName = str(fp, 1) || footprintName(++unnamedFootprints);
    // two placements of one footprint may list its pads in another order
    const content = `${libName}\0${JSON.stringify(body.pads.map((p) => JSON.stringify(p)).sort())}\0${JSON.stringify(body.drawings ?? {})}\0${JSON.stringify(body.netTies ?? [])}`;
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
  const fillsDrawn = drawn;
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
  const viaStacks = new Set<string>();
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
  // a board older than KiCad 8 states it as a plot option: vias on the mask layers, or not
  const viasOnMask = str(childByTag(childByTag(setup, "pcbplotparams"), "viasonmask"));
  const boardTented = (side: string): boolean =>
    tented(childByTag(setup, "tenting"), side) ?? !(viasOnMask === "true" || viasOnMask === "yes");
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
      if (!side || !all.nameOf.has(mask)) return;
      if (tented(childByTag(item, "tenting"), side) ?? boardTented(side)) return;
      const size = sizeOn(canonical) + 2 * board.mask;
      if (size > 0) pads[docName(mask)] = { shape: "circle", width: um(size) };
    });
    const drill =
      num(childByTag(item, "drill")) ??
      (kind === "micro" ? undefined : (classDrill.get(net) ?? defaultDrill));
    if (drill === undefined) leftOut.viaDrills++;
    if (net) nets[net] ??= {};
    const viaStack = padstackName({ ...(drill ? { drill: um(drill) } : {}), pads });
    viaStacks.add(viaStack);
    ((copper[net] ??= {}).vias ??= []).push({ x: at[0], y: at[1], padstack: viaStack });
  }

  // A zone's copper is its stored fill. A board older than KiCad 6 whose zone does not say
  // `filled_areas_thickness no` stores the fill without the stroke of its outline: the copper is
  // the polygon plus its outline drawn with a round pen of the zone's minimum width.
  for (const [net, shapes] of Object.entries(netShapes)) {
    ((copper[net] ??= {}).tracks ??= []).push(...(shapes.tracks ?? []));
    if (shapes.pours) (copper[net].pours ??= []).push(...shapes.pours);
    if (!copper[net].tracks!.length) delete copper[net].tracks;
  }
  const stamp = Number(str(childByTag(root, "version")) ?? 0);
  const unfilledZones: KicadDocument["unfilledZones"] = [];
  for (const zone of childrenByTag(root, "zone")) {
    const conductors = copperOf(zone);
    const fill = childByTag(zone, "fill");
    const stroked =
      stamp < 20211014 && str(childByTag(zone, "filled_areas_thickness")) !== "no"
        ? um(num(childByTag(zone, "min_thickness")) ?? 0)
        : 0;
    if (childByTag(zone, "fill_segments")) leftOut.fillSegments++;
    // a filled zone says `fill yes`; one that does not was saved unfilled and stores no copper
    if (
      !childByTag(zone, "keepout") &&
      fill?.[1] !== "yes" &&
      !childByTag(zone, "filled_polygon")
    ) {
      leftOut.unfilledZones++;
      // the copper layers the zone is on, a wildcard (`*.Cu`, `F&B.Cu`) as the file writes it
      const layers = [
        ...(childByTag(zone, "layer") ?? []).slice(1),
        ...(childByTag(zone, "layers") ?? []).slice(1),
      ]
        .map(String)
        .map((l) => (all.nameOf.has(l) ? docName(l) : l))
        .filter((l) => copperNames.has(l) || l.endsWith(".Cu"));
      if (layers.length) unfilledZones.push({ net: netOf(childByTag(zone, "net")) ?? "", layers });
    }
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
        ...(s.via ?? []).map((q): BoardPoint => [q[0], q[1]]),
        (s.arc
          ? [s.b[0], s.b[1], s.arc.c[0], s.arc.c[1], s.arc.dir]
          : [s.b[0], s.b[1]]) as BoardPoint,
      ],
      width: s.width,
    })),
  ];
  if (edgeItems.length && all.nameOf.has(EDGE)) drawings[all.nameOf.get(EDGE)!] = edgeItems;
  for (const [layer, items] of Object.entries(fillsDrawn)) (drawings[layer] ??= []).push(...items);

  const read = readKicadRules(root, project, customRules, {
    nets: Object.keys(nets),
    copper: all.copper.map(docName),
    copperLayer: (named) => {
      const canonical = all.nameOf.has(named)
        ? named
        : [...all.nameOf].find(([, shown]) => shown === named)?.[0];
      return canonical && all.copper.includes(canonical) ? docName(canonical) : undefined;
    },
    viaPadstacks: (diameter, drill) =>
      [...viaStacks].filter((n) => {
        const pad = padstacks[n].pads[docName(all.copper[0])];
        return padstacks[n].drill === drill && pad?.shape === "circle" && pad.width === diameter;
      }),
  });

  return {
    board: {
      layers: all.layers,
      nets,
      components,
      ...(Object.keys(footprints).length ? { footprints } : {}),
      ...(Object.keys(padstacks).length ? { padstacks } : {}),
      ...(Object.keys(copper).length ? { copper } : {}),
      ...(Object.keys(drawings).length ? { drawings } : {}),
      ...(read.rules ? { rules: read.rules } : {}),
    },
    rules: read,
    formatVersion: str(childByTag(root, "version")),
    leftOut,
    unfilledZones,
  };
};
