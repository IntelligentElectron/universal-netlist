/**
 * The copper of a board as it lies on each layer, and how a net's copper joins up: every
 * track, pour, pad and via as shapes (`copperItems`), every hole (`holes`), and the graph of
 * one net along its track centre lines (`netGraph`) with the shortest path on it (`shortestPath`).
 *
 * A layer with `unconnectedPads: false` has only the pads the layer draws. A negative layer
 * has the copper it leaves: its plane less what is drawn on it and less what each hole takes.
 */

import { boundsOf } from "./measure.js";
import { padRules } from "./pad-rules.js";
import { planeCopper } from "./plane.js";
import { padExtent } from "./render.js";
import {
  CHORD,
  areaShape,
  closest,
  crossings,
  depth,
  figureShapes,
  holeShape,
  near,
  padShape,
  project,
  strokeShapes,
  touchingPairs,
  tree,
  type Shape,
  type Tree,
  type XY,
} from "./shapes.js";
import { straight } from "./plane.js";
import type { BoardPoint, UniversalBoard } from "./universal-board.js";
import {
  copperNames,
  isBottom,
  netsByPin,
  placedDrawings,
  placedPads,
  type Figure,
} from "./view.js";

export interface CopperItem {
  kind: "track" | "pour" | "via" | "pad" | "drawn";
  layer: string;
  /** The net the copper is on; empty for copper on no net. */
  net: string;
  /** The component of a pad, or of copper its footprint draws. */
  refdes?: string;
  pin?: string;
  /** A track's, a pour's or a via's place in its net's list. */
  index?: number;
  /** Where a pad or a via is placed. */
  x?: number;
  y?: number;
  padstack?: string;
  /** A track's width and its centre line. */
  width?: number;
  path?: XY[];
  shapes: Shape[];
}

/** Which copper to state: a net's, a component's, one pin's, or what may reach a point. */
export interface Select {
  net?: string;
  refdes?: string;
  pin?: string;
  around?: XY;
  /** One copper layer: the copper on the others is left out, and their planes are not worked out. */
  layer?: string;
  /** `false` leaves out the copper of negative layers, which is the costly part. */
  planes?: false;
}

/** A shape as figures of a drawing: its area where it is filled, its paths drawn with a pen where it is grown. */
const asFigures = (shape: Shape): Figure[] => {
  const closed = (ring: XY[]) => (ring.length > 1 ? ring : [ring[0], ring[0]]);
  return [
    ...(shape.filled
      ? [
          {
            points: shape.rings[0].slice(0, -1),
            voids: shape.rings.slice(1).map((v) => v.slice(0, -1)),
          },
        ]
      : []),
    ...(shape.r > 0
      ? shape.rings.map((ring) => ({ points: closed(ring), width: 2 * shape.r }))
      : []),
  ].map((f) => ("voids" in f && !f.voids.length ? { points: f.points } : f)) as Figure[];
};

type Piece = {
  net: string;
  points: readonly BoardPoint[];
  voids?: ReadonlyArray<readonly BoardPoint[]>;
};
const planes = new WeakMap<UniversalBoard, Map<string, Piece[]>>();
const planeCuts = new WeakMap<UniversalBoard, Map<string, Figure[]>>();

/**
 * The copper a negative layer leaves, each piece under its net: the layer's pours, or the
 * board outline under no net where it has none, less the figures drawn on the layer and the
 * antipad or thermal of each hole. The subtraction is the cost, seconds for a plane with
 * thousands of holes: it is done for one net's planes at a time, where `net` names one, and
 * kept for the board.
 */
const planePieces = (board: UniversalBoard, layer: string, net?: string, around?: XY): Piece[] => {
  const all: Piece[] = Object.entries(board.copper ?? {}).flatMap(([name, c]) =>
    (c.pours ?? []).filter((p) => p.layer === layer).map((p) => ({ net: name, ...p }))
  );
  if (!all.length)
    for (const l of board.layers.filter((x) => x.type === "outline"))
      for (const f of board.drawings?.[l.name] ?? [])
        if (!("text" in f) && !("width" in f)) all.push({ net: "", ...f });
  if (net === undefined) {
    // only the planes that reach the point asked about
    const reaching = all.filter((piece) => {
      const box = boundsOf([piece.points], true);
      return (
        !around ||
        (!!box &&
          around[0] >= box.minX &&
          around[0] <= box.maxX &&
          around[1] >= box.minY &&
          around[1] <= box.maxY)
      );
    });
    return [...new Set(reaching.map((piece) => piece.net))].flatMap((name) =>
      planePieces(board, layer, name)
    );
  }
  const base = all.filter((piece) => piece.net === net);
  if (!base.length) return [];
  const kept = planes.get(board) ?? new Map<string, Piece[]>();
  planes.set(board, kept);
  const key = `${layer}\n${net}`;
  let pieces = kept.get(key);
  if (pieces) return pieces;
  const cuts = cutsOf(board, layer);
  try {
    pieces = base.flatMap(({ points, voids }) =>
      planeCopper([{ points: [...points], voids: voids?.map((v) => [...v]) }], cuts).map(
        (area) => ({ net, ...area })
      )
    );
  } catch {
    // an uncut plane would be measured as copper that is not there
    throw new Error(`The copper of plane layer '${layer}' could not be worked out.`);
  }
  kept.set(key, pieces);
  return pieces;
};

/** What a negative layer draws, which its plane leaves out: its figures and each hole's antipad or thermal. */
const cutsOf = (board: UniversalBoard, layer: string): Figure[] => {
  const kept = planeCuts.get(board) ?? new Map<string, Figure[]>();
  planeCuts.set(board, kept);
  const known = kept.get(layer);
  if (known) return known;
  const cuts: Figure[] = [...(board.drawings?.[layer] ?? [])];
  const rules = padRules(board);
  const opposite = new Map(board.layers.map((l) => [l.name, l.opposite]));
  const nets = netsByPin(board);
  const hole = (
    padstack: string,
    net: string | undefined,
    at: { x: number; y: number; rotation?: number },
    mirrored: boolean
  ) => {
    const key = mirrored ? (opposite.get(layer) ?? layer) : layer;
    const taken = rules.atHole(padstack, net, layer, at.x, at.y, key);
    if (taken)
      cuts.push(...asFigures(padShape(taken, { ...at, rotation: at.rotation ?? 0 }, mirrored, "")));
  };
  for (const refdes of Object.keys(board.components)) {
    const mirrored = isBottom(board, board.components[refdes].layer);
    for (const placed of placedDrawings(board, refdes))
      if (placed.layer === layer) cuts.push(placed.figure);
    for (const pad of placedPads(board, refdes, nets)) hole(pad.padstack, pad.net, pad, mirrored);
  }
  for (const [net, c] of Object.entries(board.copper ?? {}))
    for (const via of c.vias ?? []) hole(via.padstack, net || undefined, via, false);
  kept.set(layer, cuts);
  return cuts;
};

/** The copper of a board, or of what `select` names, as it lies on each copper layer. */
export const copperItems = (board: UniversalBoard, select: Select = {}): CopperItem[] => {
  const byName = new Map(board.layers.map((l) => [l.name, l]));
  const wanted = copperNames(board).filter(
    (name) => select.layer === undefined || name === select.layer
  );
  const positive = wanted.filter((name) => !byName.get(name)!.negative);
  const drawn = new Set(positive);
  const rules = padRules(board);
  const nets = netsByPin(board);
  const padstacks = board.padstacks ?? {};
  const out: CopperItem[] = [];
  const [px, py] = select.around ?? [0, 0];
  /** Whether a box, grown by a margin, may hold the point asked about. */
  const reaches = (box: ReturnType<typeof boundsOf>, by = 0): boolean =>
    !select.around ||
    (!!box &&
      px >= box.minX - by &&
      px <= box.maxX + by &&
      py >= box.minY - by &&
      py <= box.maxY + by);
  const at = (x: number, y: number) => ({ minX: x, minY: y, maxX: x, maxY: y });
  const figure = (f: Figure, layer: string, what: string, refdes?: string) => {
    if ("text" in f || !reaches(boundsOf([f.points], !("width" in f)), "width" in f ? f.width : 0))
      return;
    out.push({
      kind: "drawn",
      layer,
      net: "",
      ...(refdes ? { refdes } : {}),
      shapes: figureShapes(f, what),
    });
  };

  if (select.refdes === undefined) {
    for (const [net, copper] of Object.entries(board.copper ?? {})) {
      if (select.net !== undefined && net !== select.net) continue;
      (copper.tracks ?? []).forEach((track, index) => {
        if (!drawn.has(track.layer) || !reaches(boundsOf([track.points]), track.width)) return;
        out.push({
          kind: "track",
          layer: track.layer,
          net,
          index,
          width: track.width,
          path: straight(track.points, false, CHORD),
          shapes: strokeShapes(track.points, track.width, track.cap, "track"),
        });
      });
      (copper.pours ?? []).forEach((pour, index) => {
        if (!drawn.has(pour.layer) || !reaches(boundsOf([pour.points], true))) return;
        out.push({
          kind: "pour",
          layer: pour.layer,
          net,
          index,
          shapes: [areaShape(pour.points, pour.voids, "pour")],
        });
      });
      (copper.vias ?? []).forEach((via, index) => {
        for (const layer of positive) {
          const pad = padstacks[via.padstack]?.pads[layer];
          if (!pad || !reaches(at(via.x, via.y), padExtent(pad))) continue;
          if (!rules.drawn(via.padstack, pad, net || undefined, layer, via.x, via.y)) continue;
          out.push({
            kind: "via",
            layer,
            net,
            index,
            x: via.x,
            y: via.y,
            padstack: via.padstack,
            shapes: [padShape(pad, { ...via, rotation: via.rotation ?? 0 }, false, "via")],
          });
        }
      });
    }
    for (const layer of wanted.filter(
      (name) => select.planes !== false && byName.get(name)!.negative
    ))
      for (const piece of planePieces(board, layer, select.net, select.around))
        if (reaches(boundsOf([piece.points], true)))
          out.push({
            kind: "pour",
            layer,
            net: piece.net,
            shapes: [areaShape(piece.points, piece.voids, "plane")],
          });
  }

  const opposite = new Map(board.layers.map((l) => [l.name, l.opposite]));
  const parts =
    select.refdes !== undefined
      ? [select.refdes]
      : Object.keys(select.net !== undefined ? (board.nets[select.net] ?? {}) : board.components);
  for (const refdes of parts) {
    if (!Object.hasOwn(board.components, refdes)) continue;
    const mirrored = isBottom(board, board.components[refdes].layer);
    for (const pad of placedPads(board, refdes, nets)) {
      if (select.net !== undefined && pad.net !== select.net) continue;
      if (select.pin !== undefined && pad.pin !== select.pin) continue;
      for (const layer of positive) {
        const key = mirrored ? (opposite.get(layer) ?? layer) : layer;
        const shape = padstacks[pad.padstack]?.pads[key];
        if (!shape || !reaches(at(pad.x, pad.y), padExtent(shape))) continue;
        if (!rules.drawn(pad.padstack, shape, pad.net, layer, pad.x, pad.y, key)) continue;
        const name = `pad ${refdes}${pad.pin === undefined ? "" : `.${pad.pin}`}`;
        out.push({
          kind: "pad",
          layer,
          net: pad.net ?? "",
          refdes,
          ...(pad.pin === undefined ? {} : { pin: pad.pin }),
          x: pad.x,
          y: pad.y,
          padstack: pad.padstack,
          shapes: [padShape(shape, { ...pad, rotation: pad.rotation ?? 0 }, mirrored, name)],
        });
      }
    }
    // copper a footprint draws with no net is its component's copper
    if (select.net === undefined && select.pin === undefined)
      for (const placed of placedDrawings(board, refdes))
        if (drawn.has(placed.layer))
          figure(placed.figure, placed.layer, `drawn copper of ${refdes}`, refdes);
  }
  if (select.net === undefined && select.refdes === undefined)
    for (const layer of positive)
      for (const f of board.drawings?.[layer] ?? []) figure(f, layer, "drawn copper");
  return out.filter((item) => item.shapes.length);
};

export interface Hole {
  net: string;
  refdes?: string;
  pin?: string;
  /** The copper layers the hole passes through, by their place in the stackup's copper. */
  first: number;
  last: number;
  /** Where the pad or the via of the hole is placed. */
  x: number;
  y: number;
  shape: Shape;
  padstack: string;
  /** A via's place in its net's list. */
  index?: number;
}

/** The holes of a board, or of what `select` names: each pad's and each via's drill or slot. */
export const holes = (board: UniversalBoard, select: Select = {}): Hole[] => {
  const order = copperNames(board);
  const opposite = new Map(board.layers.map((l) => [l.name, l.opposite]));
  const nets = netsByPin(board);
  const out: Hole[] = [];
  const add = (
    padstack: string,
    at: { x: number; y: number; rotation?: number },
    mirrored: boolean,
    what: string,
    owner: Pick<Hole, "net" | "refdes" | "pin" | "index">
  ) => {
    const stack = board.padstacks?.[padstack];
    const shape = stack && holeShape(stack, { ...at, rotation: at.rotation ?? 0 }, mirrored, what);
    if (!stack || !shape) return;
    // A document states no hole depth. A component's hole runs through the board. A via's runs
    // between the outermost layers it has a pad on, and through the board with a pad on fewer
    // than two: a via joins two layers, so one that keeps one pad had the others removed.
    const on = order
      .map((layer, k) => (stack.pads[mirrored ? (opposite.get(layer) ?? layer) : layer] ? k : -1))
      .filter((k) => k >= 0);
    const through = owner.refdes !== undefined || on.length < 2;
    out.push({
      ...owner,
      first: through ? 0 : on[0],
      last: through ? order.length - 1 : on.at(-1)!,
      x: at.x,
      y: at.y,
      shape,
      padstack,
    });
  };
  if (select.refdes === undefined)
    for (const [net, copper] of Object.entries(board.copper ?? {}))
      if (select.net === undefined || net === select.net)
        (copper.vias ?? []).forEach((via, index) =>
          add(via.padstack, via, false, "via hole", { net, index })
        );
  const parts =
    select.refdes !== undefined
      ? [select.refdes]
      : Object.keys(select.net !== undefined ? (board.nets[select.net] ?? {}) : board.components);
  for (const refdes of parts) {
    if (!Object.hasOwn(board.components, refdes)) continue;
    const mirrored = isBottom(board, board.components[refdes].layer);
    for (const pad of placedPads(board, refdes, nets)) {
      if (select.net !== undefined && pad.net !== select.net) continue;
      if (select.pin !== undefined && pad.pin !== select.pin) continue;
      const name = `hole of ${refdes}${pad.pin === undefined ? "" : `.${pad.pin}`}`;
      add(pad.padstack, pad, mirrored, name, {
        net: pad.net ?? "",
        refdes,
        ...(pad.pin === undefined ? {} : { pin: pad.pin }),
      });
    }
  }
  return out;
};

/** Copper within this of other copper touches it: half a micrometre covers a file's rounding. */
export const SLACK = 0.5;

interface Edge {
  to: string;
  length: number;
  layer: string;
}

/** The name of a pin's or a via's place in a net's graph. A pin is one place on every layer and pad it has. */
export const pinNode = (refdes: string, pin: string): string => `pin:${refdes}.${pin}`;
export const viaNode = (index: number): string => `via:${index}`;
const nodeOf = (item: CopperItem): string =>
  item.kind === "via" ? viaNode(item.index!) : pinNode(item.refdes!, item.pin ?? "");

/**
 * A net's copper as a graph of lengths along its track centre lines.
 *
 * - A track end joins every track whose centre line it meets, to within a micrometre; an end
 *   that meets none joins the nearest track its copper touches, by the straight step to that
 *   track's centre line.
 * - Two tracks that touch with no end of one on the other join where their centre lines are
 *   nearest: where they cross.
 * - A pad or a via joins each track that touches it in two ways, and a path takes the shorter.
 *   A run of tracks that stops inside the pad is at the pad there, with nothing added. Where
 *   a track's centre line crosses the pad's edge, the straight step from there to the pad's
 *   position stands for the track inside the pad, so track that wanders inside a pad is not
 *   counted. A track whose copper touches the pad while its centre line stays outside joins
 *   at its nearest point with nothing added. KiCad's own net lengths agree with this rule.
 * - Pads and vias that touch join by the straight step between their positions.
 *
 * A via and a pin are one place on all their layers: the height of a hole is not a length here.
 */
export const netGraph = (items: readonly CopperItem[]): Map<string, Edge[]> => {
  const graph = new Map<string, Edge[]>();
  const edge = (a: string, b: string, length: number, layer: string) => {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      if (!graph.get(from)?.push({ to, length, layer })) graph.set(from, [{ to, length, layer }]);
    }
  };
  for (const layer of new Set(items.map((item) => item.layer))) {
    const tracks = items.filter((item) => item.kind === "track" && item.layer === layer);
    const ends = items.filter(
      (item) => (item.kind === "pad" || item.kind === "via") && item.layer === layer
    );
    const lines = tracks.map((t): Shape => ({
      rings: [t.path!],
      filled: false,
      r: t.width! / 2,
      what: "",
    }));
    const trackTree = tree(lines);
    const lengths = tracks.map((t) => project(t.path!, t.path!.at(-1)!).s);
    /** The places along each track, by their length from its start. */
    const stations = tracks.map((_, t) => [
      { s: 0, node: `${layer}:${t}:start` },
      { s: lengths[t], node: `${layer}:${t}:end` },
    ]);
    const attach = (t: number, s: number, node: string, length: number) => {
      const station = `${layer}:${t}@${s}`;
      stations[t].push({ s, node: station });
      edge(station, node, length, layer);
    };
    const joined = new Set<string>();
    /** The track ends no other track's centre line meets: where a run of tracks stops. */
    const free = new Set<string>();
    tracks.forEach((track, t) => {
      for (const [name, end] of [
        ["start", track.path![0]],
        ["end", track.path!.at(-1)!],
      ] as const) {
        const dot = tree([{ rings: [[end]], filled: false, r: lines[t].r, what: "" }]);
        const met = [...near(trackTree, dot, SLACK)]
          .filter((u) => u !== t)
          .map((u) => ({ u, ...project(tracks[u].path!, end) }))
          .sort((a, b) => a.d - b.d);
        const exact = met.filter((m) => m.d <= 1);
        if (!exact.length) free.add(`${t}:${name}`);
        for (const m of exact.length ? exact : met.slice(0, 1)) {
          attach(m.u, m.s, `${layer}:${t}:${name}`, m.d);
          joined.add(`${Math.min(t, m.u)}:${Math.max(t, m.u)}`);
        }
      }
    });
    tracks.forEach((track, t) => {
      for (const u of near(trackTree, tree([lines[t]]), SLACK)) {
        if (u <= t || joined.has(`${t}:${u}`)) continue;
        const centre = (k: number) => tree([{ ...lines[k], r: 0 }]);
        const nearest = closest(centre(t), centre(u))!;
        const crossing = `${layer}:${t}x${u}`;
        attach(t, project(track.path!, nearest.from).s, crossing, 0);
        attach(u, project(tracks[u].path!, nearest.to).s, crossing, nearest.gap);
      }
    });
    const endTree = tree(ends.map((item) => item.shapes[0]));
    ends.forEach((item, k) => {
      const own = tree(item.shapes);
      const position: XY = [item.x!, item.y!];
      for (const t of near(trackTree, own, SLACK)) {
        const path = tracks[t].path!;
        const pad = item.shapes[0];
        const entries = crossings(path, pad);
        for (const { at, s } of entries)
          attach(t, s, nodeOf(item), Math.hypot(at[0] - position[0], at[1] - position[1]));
        // a run of tracks that stops inside the pad is at the pad as it is
        const inside = (["start", "end"] as const).filter(
          (name) =>
            free.has(`${t}:${name}`) && depth(pad, name === "start" ? path[0] : path.at(-1)!) <= 0
        );
        for (const name of inside) attach(t, name === "start" ? 0 : lengths[t], nodeOf(item), 0);
        // a centre line that stays outside the pad meets it where it comes nearest
        if (!entries.length && !inside.length) {
          const nearest = project(path, position);
          attach(t, nearest.s, nodeOf(item), nearest.d);
        }
      }
      for (const other of near(endTree, own, SLACK))
        if (other > k && nodeOf(ends[other]) !== nodeOf(item))
          edge(
            nodeOf(item),
            nodeOf(ends[other]),
            Math.hypot(ends[other].x! - item.x!, ends[other].y! - item.y!),
            layer
          );
    });
    for (const along of stations) {
      along.sort((a, b) => a.s - b.s);
      for (let k = 1; k < along.length; k++)
        edge(along[k - 1].node, along[k].node, along[k].s - along[k - 1].s, layer);
    }
  }
  return graph;
};

export interface RoutedPath {
  length: number;
  /** The length on each layer the path runs on. */
  byLayer: Record<string, number>;
  /** The vias the path changes layer through. */
  viaCount: number;
}

/** The shortest path between two places of a graph; undefined when none joins them. */
export const shortestPath = (
  graph: ReadonlyMap<string, readonly Edge[]>,
  from: string,
  to: string
): RoutedPath | undefined => {
  const best = new Map<string, number>([[from, 0]]);
  const back = new Map<string, { from: string; layer: string; length: number }>();
  // a heap of [length, place], smallest first
  const heap: Array<[number, string]> = [[0, from]];
  const swap = (a: number, b: number) => ([heap[a], heap[b]] = [heap[b], heap[a]]);
  while (heap.length) {
    const [length, node] = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ;) {
        const [l, r] = [2 * k + 1, 2 * k + 2];
        let min = k;
        if (l < heap.length && heap[l][0] < heap[min][0]) min = l;
        if (r < heap.length && heap[r][0] < heap[min][0]) min = r;
        if (min === k) break;
        swap(k, min);
        k = min;
      }
    }
    if (node === to) break;
    if (length > best.get(node)!) continue;
    for (const next of graph.get(node) ?? []) {
      const reached = length + next.length;
      if (reached >= (best.get(next.to) ?? Infinity)) continue;
      best.set(next.to, reached);
      back.set(next.to, { from: node, layer: next.layer, length: next.length });
      heap.push([reached, next.to]);
      for (let k = heap.length - 1; k > 0;) {
        const parent = (k - 1) >> 1;
        if (heap[parent][0] <= heap[k][0]) break;
        swap(k, parent);
        k = parent;
      }
    }
  }
  const length = best.get(to);
  if (length === undefined) return undefined;
  const byLayer: Record<string, number> = {};
  let viaCount = 0;
  let leaves: string | undefined;
  for (let node = to; back.has(node); node = back.get(node)!.from) {
    const step = back.get(node)!;
    byLayer[step.layer] = (byLayer[step.layer] ?? 0) + step.length;
    // a via the path comes into on one layer and leaves on another
    if (node.startsWith("via:") && leaves !== undefined && leaves !== step.layer) viaCount++;
    leaves = step.layer;
  }
  return { length, byLayer, viaCount };
};

/** Whether two places of a net are joined by copper that touches, pours and planes included. */
export const touching = (items: readonly CopperItem[], from: string, to: string): boolean => {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    const p = parent.get(k) ?? k;
    if (p === k) return k;
    const root = find(p);
    parent.set(k, root);
    return root;
  };
  const name = (item: CopperItem, k: number) =>
    item.kind === "pad" || item.kind === "via" ? nodeOf(item) : `item:${k}`;
  for (const layer of new Set(items.map((item) => item.layer))) {
    const on = items.flatMap((item, k) => (item.layer === layer ? [{ item, k }] : []));
    const owner: number[] = [];
    const all = tree(on.flatMap(({ item }, o) => item.shapes.map((s) => (owner.push(o), s))));
    for (const { item, k } of on)
      for (const s of near(all, tree(item.shapes), SLACK))
        parent.set(find(name(item, k)), find(name(on[owner[s]].item, on[owner[s]].k)));
  }
  return find(from) === find(to);
};

/** The copper of one layer: the items on it, their shapes in one tree, and the item of each shape. */
export interface LayerTree {
  layer: string;
  on: number[];
  owner: number[];
  all: Tree;
}

/** The items of each layer in one tree. */
export const layerTrees = (items: readonly CopperItem[]): LayerTree[] => {
  const byLayer = new Map<string, number[]>();
  items.forEach((item, k) => {
    if (!byLayer.get(item.layer)?.push(k)) byLayer.set(item.layer, [k]);
  });
  return [...byLayer].map(([layer, on]) => {
    const owner: number[] = [];
    const all = tree(on.flatMap((k) => items[k].shapes.map((s) => (owner.push(k), s))));
    return { layer, on, owner, all };
  });
};

/** Each pair of items, by their place in the list, whose copper touches on the layer they share. */
export const contacts = (
  items: readonly CopperItem[],
  trees: readonly LayerTree[] = layerTrees(items)
): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  for (const { owner, all } of trees) {
    const seen = new Set<string>();
    for (const [i, j] of touchingPairs(all, SLACK)) {
      const [a, b] = [owner[i], owner[j]];
      const key = a < b ? `${a} ${b}` : `${b} ${a}`;
      if (a === b || seen.has(key)) continue;
      seen.add(key);
      out.push(a < b ? [a, b] : [b, a]);
    }
  }
  return out;
};

/**
 * Where an item's copper goes on through the board: a via, or a pad with a plated hole, is
 * one place on every layer it has copper on. Undefined for copper that stays on its layer.
 */
const throughKey = (board: UniversalBoard, item: CopperItem): string | undefined => {
  if (item.kind !== "via" && item.kind !== "pad") return undefined;
  const stack = board.padstacks?.[item.padstack!];
  if (!stack || (!stack.drill && !stack.slot) || stack.plated === false) return undefined;
  return item.kind === "via"
    ? `${item.net}\nvia:${item.index}`
    : `pad:${item.refdes}.${item.pin ?? ""}@${item.x},${item.y}`;
};

/**
 * The islands of each net's copper: a number per item, the same for items of one net that its
 * own copper joins, on a layer by touching and across layers through vias and plated holes.
 * The pads of one pin are one place, as KiCad's ratsnest has them. Copper of another net that
 * touches joins nothing.
 */
export const islands = (
  board: UniversalBoard,
  items: readonly CopperItem[],
  touches: ReadonlyArray<readonly [number, number]>
): number[] => {
  const parent = items.map((_, k) => k);
  const find = (k: number): number => {
    while (parent[k] !== k) k = parent[k] = parent[parent[k]];
    return k;
  };
  const join = (a: number, b: number) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  for (const [a, b] of touches) if (items[a].net === items[b].net) join(a, b);
  const through = new Map<string, number>();
  const same = (key: string | undefined, k: number) => {
    if (key === undefined) return;
    const first = through.get(key);
    if (first === undefined) through.set(key, k);
    else join(first, k);
  };
  items.forEach((item, k) => {
    same(throughKey(board, item), k);
    if (item.kind === "pad" && item.pin !== undefined) same(pinNode(item.refdes!, item.pin), k);
  });
  return items.map((_, k) => find(k));
};

/**
 * The plated holes on each negative layer they pass through, as copper: on a plane layer a
 * via or a pin is joined by the plane copper its hole wall touches, through a thermal, and
 * kept apart by an antipad. Also on each layer that leaves unconnected pads out: a hole whose
 * pad is gone there is still joined by copper of its net that covers it.
 */
export const planeHoles = (board: UniversalBoard): CopperItem[] => {
  const order = copperNames(board);
  // and on a layer that leaves unconnected pads out, where the wall is copper with no pad round it
  const negative = new Set(
    board.layers.filter((l) => l.negative || l.unconnectedPads === false).map((l) => l.name)
  );
  if (!negative.size) return [];
  return holes(board).flatMap((hole) =>
    board.padstacks?.[hole.padstack]?.plated === false
      ? []
      : order
          .slice(hole.first, hole.last + 1)
          .filter((layer) => negative.has(layer))
          .map(
            (layer): CopperItem => ({
              kind: hole.refdes === undefined ? "via" : "pad",
              layer,
              net: hole.net,
              ...(hole.refdes === undefined ? { index: hole.index } : { refdes: hole.refdes }),
              ...(hole.pin === undefined ? {} : { pin: hole.pin }),
              x: hole.x,
              y: hole.y,
              padstack: hole.padstack,
              shapes: [hole.shape],
            })
          )
  );
};
