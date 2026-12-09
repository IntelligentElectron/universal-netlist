/**
 * A KiCad board (`.kicad_pcb`) as a Universal Board document: its layers, its stackup and its
 * outline. docs/kicad-pcb-format.md states each rule here with its evidence. Components, nets,
 * copper, drawings and rules are not read yet.
 */
import {
  childByTag,
  childrenByTag,
  isList,
  parseSexpr,
  type SExpr,
} from "../../parsers/kicad/sexpr.js";
import { uniqueName } from "../naming.js";
import { ringArea } from "../measure.js";
import { clean, placer } from "../placement.js";
import type { BoardDrawings, BoardLayer, BoardPoint, UniversalBoard } from "../universal-board.js";

type Node = SExpr[];

/** What a board holds that the document does not state, as counts. */
export interface KicadLeftOut {
  /** Curves and polygons with arcs on the outline layer. */
  outlineCurves: number;
  /** Lines and arcs of the outline layer that close no ring, stated as lines. */
  openOutlines: number;
  /** Footprints, tracks, vias and zones: not read yet. */
  footprints: number;
  copper: number;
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
  return { layers, nameOf, copper: ordered };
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
  const leftOut: KicadLeftOut = { outlineCurves: 0, openOutlines: 0, footprints: 0, copper: 0 };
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

  const bottomCopper = all.copper.at(-1);
  for (const fp of [...childrenByTag(root, "footprint"), ...childrenByTag(root, "module")]) {
    leftOut.footprints++;
    const at = childByTag(fp, "at");
    const bottom = all.copper.length > 1 && str(childByTag(fp, "layer")) === bottomCopper;
    // A footprint on the bottom is stored already flipped top to bottom: its stored y, kept as it
    // is, is the footprint seen from above mounted on the top, and its turn is half a turn more.
    const flip = bottom ? 1 : -1;
    const toBoard = placer(
      {
        x: um(num(at, 1) ?? 0),
        y: um(-(num(at, 2) ?? 0)),
        rotation: turned((num(at, 3) ?? 0) + (bottom ? 180 : 0)),
      },
      bottom
    );
    for (const item of fp.filter(onEdge))
      outlineItem(item, flip, ([x, y]) => toBoard(x, y), bottom);
  }
  for (const tag of ["segment", "arc", "via", "zone"])
    leftOut.copper += childrenByTag(root, tag).length;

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

  return {
    board: {
      layers: all.layers,
      nets: {},
      components: {},
      ...(Object.keys(drawings).length ? { drawings } : {}),
    },
    formatVersion: str(childByTag(root, "version")),
    leftOut,
  };
};
