/**
 * run_drc: the defects that are wrong on any board from any fabricator, found from the copper
 * alone. No check compares anything with a number: these two nets touch, this net is in
 * pieces, this track ends in nothing.
 */

import { difference, union } from "polyclip-ts";
import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import {
  SLACK,
  contacts,
  copperItems,
  holes,
  islands,
  layerTrees,
  planeHoles,
  type CopperItem,
} from "../../boards/connectivity.js";
import { UNFILLED_ZONES, loadBoard } from "../../boards/load.js";
import { boundsOf, ringArea } from "../../boards/measure.js";
import {
  areaShape,
  around,
  closest,
  depth,
  touchingPairs,
  tree,
  type Shape,
  type Tree,
  type XY,
} from "../../boards/shapes.js";
import type { UniversalBoard, UniversalBoardOrigin } from "../../boards/universal-board.js";
import { pageEntries } from "../pagination.js";
import type { ServiceContext } from "../context.js";

export const DRC_CHECKS = [
  "open",
  "short",
  "dangling_track",
  "dangling_via",
  "off_board",
  "hole_overlap",
  "isolated_pour",
] as const;
export type DrcCheck = (typeof DRC_CHECKS)[number];

/** A piece of copper a violation names. */
export interface DrcObject {
  kind: CopperItem["kind"];
  /** Left out for copper on no net. */
  net?: string;
  /** A pad's pin, as `refdes.pin`, or the component that draws the copper. */
  pin?: string;
  refdes?: string;
  /** Where a pad or a via is placed. */
  at?: XY;
}

export type DrcViolation =
  | { check: "open"; net: string; groups: string[][] }
  | {
      check: "short";
      nets: [string, string];
      layer: string;
      objects: [DrcObject, DrcObject];
      at: XY;
    }
  | { check: "dangling_track"; net: string; layer: string; at: XY }
  | { check: "dangling_via"; net?: string; at: XY; layers: string[] }
  | { check: "off_board"; object: DrcObject; layer: string; at: XY }
  | { check: "hole_overlap"; holes: [DrcObject, DrcObject]; at: XY }
  | { check: "isolated_pour"; net: string; layer: string; area: number; at: XY };

export interface DrcResult {
  /** Each check that ran, with its true count of violations. */
  checks: Partial<Record<DrcCheck, number>>;
  violationCount: number;
  violations: DrcViolation[];
  notes?: string[];
}

export interface BoardDrcResult extends DrcResult {
  board: string;
  nextOffset?: number;
}

const round = (v: number): number => Math.round(v * 10) / 10;
const point = ([x, y]: XY): XY => [round(x), round(y)];

const objectOf = (item: CopperItem): DrcObject => ({
  kind: item.kind,
  ...(item.net ? { net: item.net } : {}),
  ...(item.kind === "pad" && item.pin !== undefined
    ? { pin: `${item.refdes}.${item.pin}` }
    : item.refdes !== undefined
      ? { refdes: item.refdes }
      : {}),
  ...(item.x !== undefined ? { at: point([item.x, item.y!]) } : {}),
});

/** A point inside a filled shape: the middle of the first stretch a level line runs inside it. */
const pointInside = (shape: Shape): XY => {
  const { minY: lo, maxY: hi } = boundsOf([shape.rings[0]])!;
  for (const f of [0.5, 0.25, 0.75, 0.1, 0.9, 0.37, 0.63]) {
    const y = lo + (hi - lo) * f;
    const xs: number[] = [];
    for (const ring of shape.rings)
      for (let k = 1; k < ring.length; k++) {
        const [[xa, ya], [xb, yb]] = [ring[k - 1], ring[k]];
        if (ya > y !== yb > y) xs.push(xa + ((y - ya) * (xb - xa)) / (yb - ya));
      }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2)
      if (xs[k + 1] - xs[k] > 2 * SLACK) return point([(xs[k] + xs[k + 1]) / 2, y]);
  }
  return point(shape.rings[0][0]);
};

/** The area of a filled shape: its first ring less the others. */
const areaOf = (shape: Shape): number =>
  shape.rings.reduce((sum, ring, k) => sum + (k ? -1 : 1) * ringArea(ring), 0);

/**
 * The board an outline layer states, as one filled shape. A closed figure inside an odd number
 * of others is a cutout and the rest are board, so a figure drawn twice, or two that overlap,
 * add up to one board rather than cancel.
 */
const boardArea = (drawn: ReturnType<typeof areaShape>[]): Shape => {
  const ring = (points: XY[]): Shape => ({ rings: [points], filled: true, r: 0, what: "" });
  const area = drawn.map((f) => Math.abs(ringArea(f.rings[0])));
  const box = drawn.map((f) => boundsOf([f.rings[0]])!);
  /** Whether figure a's box lies within figure b's, the cheap test before the ring itself. */
  const within = (a: number, b: number) =>
    box[a].minX >= box[b].minX - SLACK &&
    box[a].maxX <= box[b].maxX + SLACK &&
    box[a].minY >= box[b].minY - SLACK &&
    box[a].maxY <= box[b].maxY + SLACK;
  const onOrIn = (a: number, b: number, test: (d: number) => boolean) =>
    within(a, b) && drawn[a].rings[0].every((v) => test(depth(ring(drawn[b].rings[0]), v)));
  // a copy of a figure, drawn the other way round, differs in area by its chords alone
  const copy = (a: number, b: number) =>
    Math.abs(area[a] - area[b]) <= area[b] * 1e-6 && onOrIn(a, b, (d) => Math.abs(d) <= SLACK);
  const kept = drawn.map((_, a) => a).filter((a) => !drawn.slice(0, a).some((_, b) => copy(a, b)));
  const cut = new Set(
    kept.filter(
      (a) => kept.filter((b) => area[a] < area[b] && onOrIn(a, b, (d) => d <= SLACK)).length % 2
    )
  );
  const holes = kept.flatMap((a) => (cut.has(a) ? [drawn[a].rings[0]] : drawn[a].rings.slice(1)));
  const board = kept.filter((a) => !cut.has(a)).map((a) => [drawn[a].rings[0]]);
  if (board.length === 1 && !holes.length) return { ...drawn[kept[0]], what: "board outline" };
  try {
    const whole = board.length ? (union(board[0], ...board.slice(1)) as XY[][][]) : [];
    const rest = holes.length ? (difference(whole, ...holes.map((h) => [h])) as XY[][][]) : whole;
    return { rings: rest.flat(), filled: true, r: 0, what: "board outline" };
  } catch {
    // shortcut: figures the clipper cannot take are read as drawn, each edge a boundary
    return { rings: drawn.flatMap((f) => f.rings), filled: true, r: 0, what: "board outline" };
  }
};

/**
 * The board outline of each outline layer as one filled shape, cutouts as its further rings.
 * Several outline layers (a design outline beside a routed one) each state the whole board.
 */
const outlinesOf = (board: UniversalBoard): Shape[] =>
  board.layers
    .filter((l) => l.type === "outline")
    .map((layer) => (board.drawings?.[layer.name] ?? []).filter((f) => !("text" in f)))
    // a layer that draws its outline as an open line states no area
    .filter((figures) => figures.length && figures.every((f) => !("width" in f)))
    .map((figures) =>
      boardArea(
        figures.flatMap((f) =>
          "width" in f || "text" in f ? [] : [areaShape(f.points, f.voids, "board outline")]
        )
      )
    )
    .filter((shape) => shape.rings.length);

/**
 * A point of a shape that lies off the board an outline states, if one does; with `crossing`,
 * only of a shape that crosses the edge.
 */
const offOutline = (
  outline: Shape,
  edge: Tree,
  shape: Shape,
  crossing: boolean
): XY | undefined => {
  // the box around the shape first: most copper is nowhere near the edge
  const bounds = boundsOf(shape.rings)!;
  const [x0, x1, y0, y1] = [
    bounds.minX - shape.r,
    bounds.maxX + shape.r,
    bounds.minY - shape.r,
    bounds.maxY + shape.r,
  ];
  const box: Shape = {
    rings: [
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
        [x0, y0],
      ],
    ],
    filled: true,
    r: 0,
    what: "",
  };
  const clear = closest(edge, tree([box]));
  const nearest = clear && clear.gap > SLACK ? clear : closest(edge, tree([shape]));
  if (!nearest) return undefined;
  // clear of the edge: wholly on the board or wholly off it
  if (nearest.gap > SLACK)
    return !crossing && depth(outline, shape.rings[0][0]) > 0 ? shape.rings[0][0] : undefined;
  // grown past the edge: its centre line nearer the edge than its radius
  if (shape.r > 0) {
    const centre = closest(edge, tree([{ ...shape, r: 0 }]))!;
    if (centre.gap < shape.r - SLACK) return centre.from;
  }
  // at the edge: a vertex off the board, or an area over a corner of the edge
  return (
    shape.rings.flat().find((v) => depth(outline, v) > SLACK) ??
    (shape.filled ? outline.rings.flat().find((v) => depth(shape, v) < -SLACK) : undefined)
  );
};

/**
 * The ends of a track one piece of copper touching it joins, as the golden table in
 * docs/decision-tables/dangling-track states it. The copper joins the ends the track's round
 * end reaches. Where `oneEndPerTrack` (a KiCad board), another track that reaches both ends
 * joins one: the start if its own ends lie nearer the start, else the end.
 */
export const joinedEnds = (
  isTrack: boolean,
  atStart: boolean,
  atEnd: boolean,
  oneEndPerTrack: boolean,
  nearerStart: boolean
): [start: boolean, end: boolean] =>
  isTrack && oneEndPerTrack && atStart && atEnd ? [nearerStart, !nearerStart] : [atStart, atEnd];

/**
 * The violations of a board, every check or those named. `origin` is where the document came
 * from, as its metadata states it: a track lying on one other track is read as the board's own
 * tool reads it.
 */
export const runChecks = (
  board: UniversalBoard,
  only?: readonly DrcCheck[],
  origin?: UniversalBoardOrigin
): DrcResult => {
  const run = new Set(only?.length ? only : DRC_CHECKS);
  const notes: string[] = [];
  const items = [...copperItems(board), ...planeHoles(board)];
  const trees = layerTrees(items);
  const touches = contacts(items, trees);
  const island = islands(board, items, touches);
  const touching = items.map(() => [] as number[]);
  for (const [a, b] of touches) {
    touching[a].push(b);
    touching[b].push(a);
  }
  const found: Record<DrcCheck, DrcViolation[]> = Object.fromEntries(
    DRC_CHECKS.map((c) => [c, []])
  ) as unknown as Record<DrcCheck, DrcViolation[]>;

  if (run.has("open")) {
    const groupsOf = new Map<string, Map<number, Set<string>>>();
    items.forEach((item, k) => {
      if (item.kind !== "pad" || !item.net || item.pin === undefined) return;
      const byIsland = groupsOf.get(item.net) ?? new Map<number, Set<string>>();
      groupsOf.set(item.net, byIsland);
      const group = byIsland.get(island[k]) ?? new Set<string>();
      byIsland.set(island[k], group);
      group.add(`${item.refdes}.${item.pin}`);
    });
    for (const [net, byIsland] of groupsOf)
      if (byIsland.size > 1)
        found.open.push({ check: "open", net, groups: [...byIsland.values()].map((g) => [...g]) });
  }

  if (run.has("short")) {
    // an item's tree is built once: a pour may meet many items
    const own = new Map<CopperItem, Tree>();
    const treeOf = (item: CopperItem): Tree =>
      own.get(item) ?? own.set(item, tree(item.shapes)).get(item)!;
    // the pads of each net tie, by the pair of nets it joins on purpose
    const tied = new Map<string, CopperItem[]>();
    const pairKey = (a: string, b: string) => (a < b ? `${a}\n${b}` : `${b}\n${a}`);
    for (const [refdes, placed] of Object.entries(board.components))
      for (const group of board.footprints?.[placed.footprint]?.netTies ?? []) {
        const pads = items.filter(
          (item) => item.kind === "pad" && item.refdes === refdes && group.includes(item.pin ?? "")
        );
        const nets = [...new Set(pads.map((pad) => pad.net))];
        for (const n of nets)
          for (const m of nets)
            if (n < m) tied.set(pairKey(n, m), [...(tied.get(pairKey(n, m)) ?? []), ...pads]);
      }
    const short = (p: CopperItem, q: CopperItem, at: XY) =>
      found.short.push({
        check: "short",
        nets: [p.net, q.net],
        layer: p.layer,
        objects: [objectOf(p), objectOf(q)],
        at: point(at),
      });
    // copper on no net (a footprint's drawn copper, a track, via or pour the file puts on
    // none) joins the net it touches; a piece of it that touches two nets shorts them
    const bridged = new Map<number, Map<string, { item: number; at: number }>>();
    for (const [a, b] of touches) {
      const [p, q] = [items[a], items[b]];
      if (!p.net || !q.net) {
        if (!p.net && !q.net) continue;
        const [d, o] = p.net ? [b, a] : [a, b];
        const nets = bridged.get(island[d]) ?? new Map<string, { item: number; at: number }>();
        bridged.set(island[d], nets);
        if (!nets.has(items[o].net)) nets.set(items[o].net, { item: o, at: d });
        continue;
      }
      if (p.net === q.net) continue;
      const at = closest(treeOf(p), treeOf(q))!.from;
      // two nets a net tie joins touch inside its pads on purpose
      const tie = tied.get(pairKey(p.net, q.net));
      if (
        tie?.some((pad) => pad.layer === p.layer && pad.shapes.some((s) => depth(s, at) <= SLACK))
      )
        continue;
      short(p, q, at);
    }
    // the components whose copper is in each piece on no net
    const owners = new Map<number, Set<string>>();
    items.forEach((item, k) => {
      if (!item.net && item.refdes !== undefined)
        owners.set(island[k], (owners.get(island[k]) ?? new Set()).add(item.refdes));
    });
    for (const [piece, nets] of bridged) {
      const names = [...nets.keys()];
      for (const [i, n] of names.entries())
        for (const m of names.slice(i + 1)) {
          // a net tie's own copper joins its nets on purpose
          if (tied.get(pairKey(n, m))?.some((pad) => owners.get(piece)?.has(pad.refdes!))) continue;
          const [p, q] = [nets.get(n)!, nets.get(m)!];
          short(
            items[p.item],
            items[q.item],
            closest(treeOf(items[p.at]), treeOf(items[p.item]))!.from
          );
        }
    }
  }

  const outlines = outlinesOf(board).map((o) => ({ o, edge: tree([{ ...o, filled: false }]) }));
  /** A track on no net drawn along the board edge: the outline itself drawn in copper. */
  const edgeDrawing = (item: CopperItem): boolean =>
    !item.net &&
    item.kind === "track" &&
    outlines.some(({ o }) =>
      item.path!.every(
        (p, k) =>
          Math.abs(depth(o, p)) <= SLACK &&
          (k === 0 ||
            Math.abs(
              depth(o, [(p[0] + item.path![k - 1][0]) / 2, (p[1] + item.path![k - 1][1]) / 2])
            ) <= SLACK)
      )
    );

  if (run.has("dangling_track")) {
    // an item's tree is built once: a pour may meet many track ends
    const own = new Map<CopperItem, Tree>();
    const reaches = (item: CopperItem, end: XY, r: number): boolean =>
      around(own.get(item) ?? own.set(item, tree(item.shapes)).get(item)!, end, r, SLACK).size > 0;
    const oneEndPerTrack = origin?.type === "vendor" && origin.source.vendor === "kicad";
    items.forEach((track, k) => {
      // a track on no net (artwork, a logo) has no net to dangle from
      if (track.kind !== "track" || !track.net) return;
      const [start, end] = [track.path![0], track.path!.at(-1)!];
      const met = [false, false];
      // Each piece of copper that touches the track joins the ends its round end reaches,
      // whatever its net: an end on copper of another net is a short, not an end in nothing.
      // On a KiCad board a track that reaches both ends joins one, the end nearer its own
      // ends, so a short track lying on one other track still ends in nothing, as KiCad
      // reports it (TestTrackEndpointDangling). Altium's own check reports no such track.
      for (const o of touching[k]) {
        const other = items[o];
        const [atStart, atEnd] = [start, end].map((p) => reaches(other, p, track.width! / 2));
        // in whole nanometres, as KiCad compares the two: ends a fraction of one apart tie
        const far = (p: XY) =>
          other.kind === "track"
            ? Math.min(
                ...[other.path![0], other.path!.at(-1)!].map((q) =>
                  Math.trunc(
                    Math.hypot(Math.round((p[0] - q[0]) * 1000), Math.round((p[1] - q[1]) * 1000))
                  )
                )
              )
            : 0;
        const [joinsStart, joinsEnd] = joinedEnds(
          other.kind === "track",
          atStart,
          atEnd,
          oneEndPerTrack,
          far(start) < far(end)
        );
        met[0] ||= joinsStart;
        met[1] ||= joinsEnd;
        if (met[0] && met[1]) break;
      }
      [start, end].forEach((p, e) => {
        if (!met[e])
          found.dangling_track.push({
            check: "dangling_track",
            net: track.net,
            layer: track.layer,
            at: point(p),
          });
      });
    });
  }

  if (run.has("dangling_via")) {
    const vias = new Map<string, number[]>();
    items.forEach((item, k) => {
      if (item.kind !== "via") return;
      const key = `${item.net}\n${item.index}`;
      if (!vias.get(key)?.push(k)) vias.set(key, [k]);
    });
    for (const own of vias.values()) {
      const via = items[own[0]];
      // a layer once: a via's pad and its hole wall are two items on it
      const layers = [
        ...new Set(
          own
            .filter((k) =>
              touching[k].some(
                // another via joins nothing: two vias that only touch each other still lead nowhere
                (o) => items[o].net === via.net && items[o].kind !== "via"
              )
            )
            .map((k) => items[k].layer)
        ),
      ];
      // a hole with no plating, or a padstack with no hole (a pad placed on its own), joins no
      // layers by design; a via on no net that touches nothing is a hole of its own, as KiCad
      // has it. A drilled via with a pad on one layer is a via whose other pads were removed,
      // and KiCad reports it.
      const stack = board.padstacks?.[via.padstack!];
      const alone = own.every((k) => !touching[k].some((o) => items[o].net === via.net));
      if (stack?.plated === false || (!stack?.drill && !stack?.slot) || (!via.net && alone))
        continue;
      if (layers.length < 2)
        found.dangling_via.push({
          check: "dangling_via",
          ...(via.net ? { net: via.net } : {}),
          at: point([via.x!, via.y!]),
          layers,
        });
    }
  }

  if (run.has("off_board")) {
    // an outline that leaves most components off the board is not the board's
    const placed = Object.values(board.components);
    const outside = placed.filter((c) => outlines.every(({ o }) => depth(o, [c.x, c.y]) > 0));
    if (!outlines.length) notes.push("The board has no closed outline, so off_board did not run.");
    else if (outside.length > placed.length / 2)
      notes.push(
        `The board outline leaves ${outside.length} of ${placed.length} components off the board, so it is not read with confidence and off_board did not run.`
      );
    else {
      // a via or a pad is one object on all its layers, named once
      const named = new Set<string>();
      for (const item of items) {
        const key =
          item.kind === "via" || item.kind === "pad"
            ? `${item.kind}\n${item.net}\n${item.index ?? `${item.refdes}.${item.pin}`}\n${item.x},${item.y}`
            : undefined;
        if ((key !== undefined && named.has(key)) || edgeDrawing(item)) continue;
        let at: XY | undefined;
        for (const shape of item.shapes) {
          // off the board only where every outline puts it off; copper on no net wholly off
          // the board is artwork beside it (a title, a drill chart), not copper of the board
          const off = outlines.map(({ o, edge }) => offOutline(o, edge, shape, !item.net));
          if (off.every(Boolean)) at = off[0];
          if (at) break;
        }
        if (!at) continue;
        if (key !== undefined) named.add(key);
        found.off_board.push({
          check: "off_board",
          object: objectOf(item),
          layer: item.layer,
          at: point(at),
        });
      }
    }
  }

  if (run.has("hole_overlap")) {
    const all = holes(board);
    for (const [a, b] of touchingPairs(tree(all.map((h) => h.shape)), SLACK)) {
      const [p, q] = [all[a], all[b]];
      if (Math.max(p.first, q.first) > Math.min(p.last, q.last)) continue;
      const object = (h: (typeof all)[number]): DrcObject => ({
        kind: h.refdes === undefined ? "via" : "pad",
        ...(h.net ? { net: h.net } : {}),
        ...(h.refdes !== undefined
          ? h.pin !== undefined
            ? { pin: `${h.refdes}.${h.pin}` }
            : { refdes: h.refdes }
          : {}),
        at: point([h.x, h.y]),
      });
      found.hole_overlap.push({
        check: "hole_overlap",
        holes: [object(p), object(q)],
        at: point(closest(tree([p.shape]), tree([q.shape]))!.from),
      });
    }
  }

  if (run.has("isolated_pour")) {
    // an island of a net that holds pours alone is joined to nothing else of its net
    const joined = new Set(
      items.flatMap((item, k) => (item.kind === "pour" || item.kind === "drawn" ? [] : [island[k]]))
    );
    items.forEach((pour, k) => {
      // a pour on no net has no net to be cut off from
      if (pour.kind !== "pour" || !pour.net || joined.has(island[k])) return;
      found.isolated_pour.push({
        check: "isolated_pour",
        net: pour.net,
        layer: pour.layer,
        area: round(areaOf(pour.shapes[0])),
        at: pointInside(pour.shapes[0]),
      });
    });
  }

  if (!items.some((item) => item.kind !== "pad" && item.kind !== "drawn"))
    notes.push("The board has no tracks, vias or pours: nothing joins its pads.");
  if (items.some((item) => item.kind === "pour"))
    notes.push(
      "Pours are read as the file stores them; a pour not refilled since its last edit is checked as it stands."
    );
  const ran = DRC_CHECKS.filter((c) => run.has(c));
  // two items can state one finding (two tracks ending at one point): it is reported once
  for (const c of ran)
    found[c] = [...new Map(found[c].map((v) => [JSON.stringify(v), v])).values()];
  const violations = ran.flatMap((c) => found[c]);
  return {
    checks: Object.fromEntries(ran.map((c) => [c, found[c].length])),
    violationCount: violations.length,
    violations,
    ...(notes.length ? { notes } : {}),
  };
};

export interface DrcOptions {
  checks?: readonly DrcCheck[];
  maxResults: number;
  offset: number;
}

export const runDrc = async (
  boardPath: string,
  { checks, maxResults, offset }: DrcOptions,
  context: ServiceContext
): Promise<BoardDrcResult | ErrorResult> => {
  const filePath = resolvePath(boardPath, context.root);
  const loaded = await loadBoard(filePath, readOnce(context.parser.files));
  if (typeof loaded === "string") return { error: loaded };
  const { notes: found = [], ...result } = runChecks(loaded.board, checks, loaded.origin);
  const page = pageEntries(result.violations, "violations", maxResults, offset);
  const notes = [
    ...found,
    // the zones the file keeps unfilled, as its reader's note names them
    ...(loaded.note?.match(UNFILLED_ZONES) ?? []),
    ...(page.note ? [page.note] : []),
  ];
  return {
    board: filePath,
    ...result,
    violations: page.items,
    ...(notes.length ? { notes } : {}),
    ...(page.next_offset !== undefined ? { nextOffset: page.next_offset } : {}),
  };
};
