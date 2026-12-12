/**
 * The figures of a Universal Board document as shapes to measure between: a pad, a hole, a
 * stroked path or an area becomes paths of straight steps grown by a radius. `closest` gives
 * the smallest edge to edge gap between two sets of shapes and where it is, `near` the shapes
 * a shape touches. Both search a tree of boxes over the shapes' steps, so only nearby steps
 * are compared.
 */

import { straight } from "./plane.js";
import { placer, type Placement } from "./placement.js";
import type { BoardPad, BoardPadstack, BoardPoint } from "./universal-board.js";
import type { Figure } from "./view.js";

export type XY = [number, number];

/** How far a chord may lie from the arc it stands for, in micrometres. */
export const CHORD = 0.1;

export interface Shape {
  /** Paths of straight steps. A closed path repeats its first point; a path of one point is a dot. */
  rings: XY[][];
  /** The inside of the paths is part of the shape, by the even-odd rule: a void is outside. */
  filled: boolean;
  /** The shape is its paths grown by this radius. */
  r: number;
  /** What the shape is, in words for an answer. */
  what: string;
}

const size = (v: number): string => String(Math.round(v * 10) / 10);

/** A pad figure of a padstack, placed on the board. */
export const padShape = (pad: BoardPad, at: Placement, mirrored: boolean, what: string): Shape => {
  const own = placer({ x: pad.x ?? 0, y: pad.y ?? 0, rotation: pad.rotation ?? 0 }, false);
  const onBoard = placer(at, mirrored);
  const put = (x: number, y: number): XY => onBoard(...own(x, y));
  if (pad.shape === "circle")
    return {
      rings: [[put(0, 0)]],
      filled: false,
      r: pad.width / 2,
      what: `${what}, circle ${size(pad.width)}`,
    };
  if (pad.shape === "polygon")
    return {
      rings: [pad.points, ...(pad.voids ?? [])].map((ring) =>
        straight(ring, true, CHORD).map(([x, y]) => put(x, y))
      ),
      filled: true,
      r: 0,
      what: `${what}, polygon`,
    };
  const { width: w, height: h } = pad;
  const sized = `${what}, ${pad.shape} ${size(w)} x ${size(h)}`;
  if (pad.shape === "oval") {
    const r = Math.min(w, h) / 2;
    return {
      rings: [[put(r - w / 2, r - h / 2), put(w / 2 - r, h / 2 - r)]],
      filled: false,
      r,
      what: sized,
    };
  }
  const r = pad.shape === "roundrect" ? Math.min(pad.radius, w / 2, h / 2) : 0;
  const [a, b] = [w / 2 - r, h / 2 - r];
  return {
    rings: [[put(-a, -b), put(a, -b), put(a, b), put(-a, b), put(-a, -b)]],
    filled: true,
    r,
    what: sized,
  };
};

/** The hole of a padstack, placed on the board: a drill, a square or a slot. */
export const holeShape = (
  stack: BoardPadstack,
  at: Placement,
  mirrored: boolean,
  what: string
): Shape | undefined => {
  if (stack.slot) return padShape({ shape: "oval", ...stack.slot }, at, mirrored, what);
  if (!stack.drill) return undefined;
  const d = stack.drill;
  return padShape(
    stack.square ? { shape: "rectangle", width: d, height: d } : { shape: "circle", width: d },
    at,
    mirrored,
    what
  );
};

/** A closed area with its voids. */
export const areaShape = (
  points: readonly BoardPoint[],
  voids: ReadonlyArray<readonly BoardPoint[]> | undefined,
  what: string
): Shape => ({
  rings: [points, ...(voids ?? [])].map((ring) => straight(ring, true, CHORD)),
  filled: true,
  r: 0,
  what,
});

/** The rectangle a flat pen of half width `r` covers from `a` to `b`, drawn `past` each end. */
const bar = ([ax, ay]: XY, [bx, by]: XY, r: number, pastA: number, pastB: number): XY[] => {
  const len = Math.hypot(bx - ax, by - ay);
  const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
  const [sx, sy, ex, ey] = [ax - ux * pastA, ay - uy * pastA, bx + ux * pastB, by + uy * pastB];
  const first: XY = [sx - uy * r, sy + ux * r];
  return [
    first,
    [sx + uy * r, sy - ux * r],
    [ex + uy * r, ey - ux * r],
    [ex - uy * r, ey + ux * r],
    first,
  ];
};

/**
 * A stroked path. Its ends are round unless `cap` says otherwise; a path with flat or square
 * ends is its inner steps with round joints and a rectangle for each end step.
 */
export const strokeShapes = (
  points: readonly BoardPoint[],
  width: number,
  cap: "square" | "flat" | undefined,
  what: string
): Shape[] => {
  const path = straight(points, false, CHORD);
  const r = width / 2;
  const named = `${what}, width ${size(width)}`;
  const round: Shape = { rings: [path], filled: false, r, what: named };
  const [n, past] = [path.length, cap === "square" ? r : 0];
  const moves = (k: number) => path[k][0] !== path[k + 1][0] || path[k][1] !== path[k + 1][1];
  if (!cap || !r || n < 2 || !moves(0) || !moves(n - 2)) return [round];
  const end = (ring: XY[]): Shape => ({ rings: [ring], filled: true, r: 0, what: named });
  if (n === 2) return [end(bar(path[0], path[1], r, past, past))];
  return [
    { ...round, rings: [path.slice(1, -1)] },
    end(bar(path[0], path[1], r, past, 0)),
    end(bar(path[n - 2], path[n - 1], r, 0, past)),
  ];
};

/** A drawn line or area as shapes; a text is not measured. */
export const figureShapes = (figure: Figure, what: string): Shape[] => {
  if ("text" in figure) return [];
  if ("width" in figure) return strokeShapes(figure.points, figure.width, figure.cap, what);
  return [areaShape(figure.points, figure.voids, what)];
};

/** A box of the tree: the steps `lo` to `hi` of its order, or two smaller boxes. */
interface Node {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  lo: number;
  hi: number;
  kids?: [Node, Node];
}

/** Shapes with their steps in a tree of boxes. */
export interface Tree {
  shapes: readonly Shape[];
  /** Each step as x1, y1, x2, y2 and the radius of its shape. */
  seg: Float64Array;
  /** The shape each step belongs to. */
  owner: Int32Array;
  order: Int32Array;
  root?: Node;
}

const LEAF = 8;

/**
 * Reorder `order[lo..hi)` so that the `k`th smallest key sits at `k`, with no larger key
 * before it and no smaller one after: the halves a sort would give, in linear time.
 */
export const split = (
  order: Int32Array,
  key: Float64Array,
  lo: number,
  hi: number,
  k: number
): void => {
  const at = (q: number) => key[order[q]];
  let [l, r] = [lo, hi - 1];
  while (l < r) {
    const pivot = at((l + r) >> 1);
    let [i, j] = [l, r];
    while (i <= j) {
      while (at(i) < pivot) i++;
      while (at(j) > pivot) j--;
      if (i <= j) {
        const t = order[i];
        order[i++] = order[j];
        order[j--] = t;
      }
    }
    if (k <= j) r = j;
    else if (k >= i) l = i;
    else return;
  }
};

export const tree = (shapes: readonly Shape[]): Tree => {
  let count = 0;
  for (const s of shapes) for (const ring of s.rings) count += Math.max(1, ring.length - 1);
  const seg = new Float64Array(count * 5);
  const owner = new Int32Array(count);
  let k = 0;
  shapes.forEach((s, i) => {
    for (const ring of s.rings)
      for (let j = Math.min(1, ring.length - 1); j < ring.length; j++) {
        const [a, b] = [ring[Math.max(0, j - 1)], ring[j]];
        const at = k * 5;
        seg[at] = a[0];
        seg[at + 1] = a[1];
        seg[at + 2] = b[0];
        seg[at + 3] = b[1];
        seg[at + 4] = s.r;
        owner[k++] = i;
      }
  });
  const order = Int32Array.from({ length: count }, (_, i) => i);
  // each step's middle, doubled, on each axis: the sort key of every level
  const mids = [new Float64Array(count), new Float64Array(count)];
  for (let i = 0; i < count; i++) {
    mids[0][i] = seg[i * 5] + seg[i * 5 + 2];
    mids[1][i] = seg[i * 5 + 1] + seg[i * 5 + 3];
  }
  const build = (lo: number, hi: number): Node => {
    const node: Node = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, lo, hi };
    for (let q = lo; q < hi; q++) {
      const i = order[q] * 5;
      const r = seg[i + 4];
      node.x0 = Math.min(node.x0, seg[i] - r, seg[i + 2] - r);
      node.y0 = Math.min(node.y0, seg[i + 1] - r, seg[i + 3] - r);
      node.x1 = Math.max(node.x1, seg[i] + r, seg[i + 2] + r);
      node.y1 = Math.max(node.y1, seg[i + 1] + r, seg[i + 3] + r);
    }
    if (hi - lo > LEAF) {
      // halve along the longer side, by where each step's middle is
      const axis = node.x1 - node.x0 >= node.y1 - node.y0 ? 0 : 1;
      const half = (lo + hi) >> 1;
      split(order, mids[axis], lo, hi, half);
      node.kids = [build(lo, half), build(half, hi)];
    }
    return node;
  };
  return { shapes, seg, owner, order, ...(count ? { root: build(0, count) } : {}) };
};

/** The squared distance from a point to a step, and how far along the step its nearest point is. */
const toStep = (px: number, py: number, s: Float64Array, i: number): [number, number] => {
  const [vx, vy] = [s[i + 2] - s[i], s[i + 3] - s[i + 1]];
  const len = vx * vx + vy * vy;
  const t = len ? Math.max(0, Math.min(1, ((px - s[i]) * vx + (py - s[i + 1]) * vy) / len)) : 0;
  const [ex, ey] = [px - s[i] - t * vx, py - s[i + 1] - t * vy];
  return [ex * ex + ey * ey, t];
};

/** Where two steps that cross do so, as a share of the first; undefined when they do not cross. */
const crossing = (s: Float64Array, i: number, t: Float64Array, j: number): number | undefined => {
  const [cx, cy, dx, dy] = [t[j], t[j + 1], t[j + 2] - t[j], t[j + 3] - t[j + 1]];
  const d1 = dx * (s[i + 1] - cy) - dy * (s[i] - cx);
  const d2 = dx * (s[i + 3] - cy) - dy * (s[i + 2] - cx);
  if (d1 * d2 >= 0) return undefined;
  const [ax, ay, bx, by] = [s[i], s[i + 1], s[i + 2] - s[i], s[i + 3] - s[i + 1]];
  const d3 = bx * (t[j + 1] - ay) - by * (t[j] - ax);
  const d4 = bx * (t[j + 3] - ay) - by * (t[j + 2] - ax);
  return d3 * d4 < 0 ? d1 / (d1 - d2) : undefined;
};

/** The nearest points of two steps, one on each, and the distance between them. */
const stepPair = (s: Float64Array, i: number, t: Float64Array, j: number): [number, XY, XY] => {
  const on = (a: Float64Array, k: number, share: number): XY => [
    a[k] + share * (a[k + 2] - a[k]),
    a[k + 1] + share * (a[k + 3] - a[k + 1]),
  ];
  const cross = crossing(s, i, t, j);
  if (cross !== undefined) return [0, on(s, i, cross), on(s, i, cross)];
  let best: [number, XY, XY] = [Infinity, [0, 0], [0, 0]];
  for (const end of [0, 1]) {
    const p = on(s, i, end);
    const [d2, share] = toStep(p[0], p[1], t, j);
    if (d2 < best[0]) best = [d2, p, on(t, j, share)];
    const q = on(t, j, end);
    const [e2, along] = toStep(q[0], q[1], s, i);
    if (e2 < best[0]) best = [e2, on(s, i, along), q];
  }
  return [Math.sqrt(best[0]), best[1], best[2]];
};

/** The distance between two steps' centre lines. */
const stepGap = (s: Float64Array, i: number, t: Float64Array, j: number): number =>
  crossing(s, i, t, j) !== undefined
    ? 0
    : Math.sqrt(
        Math.min(
          toStep(s[i], s[i + 1], t, j)[0],
          toStep(s[i + 2], s[i + 3], t, j)[0],
          toStep(t[j], t[j + 1], s, i)[0],
          toStep(t[j + 2], t[j + 3], s, i)[0]
        )
      );

const boxGap = (a: Node, b: Node): number =>
  Math.max(0, a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1);

/** Every pair of steps, one of each tree, whose edges are no further apart than `limit()`. */
const pairs = (
  A: Tree,
  B: Tree,
  limit: () => number,
  visit: (i: number, j: number, gap: number) => void
): void => {
  const go = (a: Node, b: Node): void => {
    if (boxGap(a, b) > limit()) return;
    if (!a.kids && !b.kids) {
      for (let q = a.lo; q < a.hi; q++)
        for (let p = b.lo; p < b.hi; p++) {
          const [i, j] = [A.order[q] * 5, B.order[p] * 5];
          const gap = stepGap(A.seg, i, B.seg, j) - A.seg[i + 4] - B.seg[j + 4];
          if (gap <= limit()) visit(i / 5, j / 5, gap);
        }
      return;
    }
    // open the larger box, its nearer half first
    const wide = (n: Node) => Math.max(n.x1 - n.x0, n.y1 - n.y0);
    if (a.kids && (!b.kids || wide(a) >= wide(b))) {
      const [near, far] =
        boxGap(a.kids[0], b) <= boxGap(a.kids[1], b) ? a.kids : [a.kids[1], a.kids[0]];
      go(near, b);
      go(far, b);
    } else {
      const [near, far] =
        boxGap(a, b.kids![0]) <= boxGap(a, b.kids![1]) ? b.kids! : [b.kids![1], b.kids![0]];
      go(a, near);
      go(a, far);
    }
  };
  if (A.root && B.root) go(A.root, B.root);
};

/** The filled shapes of a tree that hold a point: a ray from it crosses their steps an odd number of times. */
const holding = (T: Tree, [px, py]: XY): number[] => {
  const odd = new Set<number>();
  const go = (n: Node): void => {
    if (py < n.y0 || py > n.y1 || px > n.x1) return;
    if (n.kids) {
      go(n.kids[0]);
      go(n.kids[1]);
      return;
    }
    for (let q = n.lo; q < n.hi; q++) {
      const i = T.order[q];
      const [xa, ya, xb, yb] = T.seg.subarray(i * 5, i * 5 + 4);
      if (!T.shapes[T.owner[i]].filled || ya > py === yb > py) continue;
      if (px < ((xb - xa) * (py - ya)) / (yb - ya) + xa)
        if (!odd.delete(T.owner[i])) odd.add(T.owner[i]);
    }
  };
  if (T.root) go(T.root);
  return [...odd];
};

/** Each pair of shapes, one of each tree, where one lies inside the other without their edges meeting. */
const inside = function* (A: Tree, B: Tree): Generator<[number, number, XY]> {
  for (const [i, a] of A.shapes.entries())
    for (const j of holding(B, a.rings[0][0])) yield [i, j, a.rings[0][0]];
  for (const [j, b] of B.shapes.entries())
    for (const i of holding(A, b.rings[0][0])) yield [i, j, b.rings[0][0]];
};

export interface Nearest {
  /** Edge to edge; 0 where the shapes touch or overlap. */
  gap: number;
  /** The nearest point of each shape's edge; one point of the overlap, twice, where they overlap. */
  from: XY;
  to: XY;
  a: Shape;
  b: Shape;
}

/** The smallest gap between a shape of one tree and a shape of the other; undefined when either is empty. */
export const closest = (A: Tree, B: Tree): Nearest | undefined => {
  let [best, bi, bj] = [Infinity, -1, -1];
  pairs(
    A,
    B,
    () => (best <= 0 ? -1 : best),
    (i, j, gap) => {
      if (gap < best) [best, bi, bj] = [gap, i, j];
    }
  );
  if (bi < 0) return undefined;
  if (best > 0)
    for (const [i, j, at] of inside(A, B))
      return { gap: 0, from: at, to: at, a: A.shapes[i], b: B.shapes[j] };
  const [a, b] = [A.shapes[A.owner[bi]], B.shapes[B.owner[bj]]];
  const [d, p, q] = stepPair(A.seg, bi * 5, B.seg, bj * 5);
  const along = (share: number): XY => [p[0] + (q[0] - p[0]) * share, p[1] + (q[1] - p[1]) * share];
  if (best <= 0) {
    // a point both shapes cover: on the line between the centre lines, by their radii
    const at = along(a.r + b.r > 0 ? a.r / (a.r + b.r) : 0);
    return { gap: 0, from: at, to: at, a, b };
  }
  return { gap: best, from: along(a.r / d), to: along(1 - b.r / d), a, b };
};

/** The shapes of a tree that come within `slack` of a shape of another, by their place in the tree. */
export const near = (T: Tree, other: Tree, slack = 0): Set<number> => {
  const out = new Set<number>();
  pairs(
    T,
    other,
    () => slack,
    (i) => out.add(T.owner[i])
  );
  for (const [i] of inside(T, other)) out.add(i);
  return out;
};

/** The shapes of a tree that come within `slack` of a circle of radius `r` around a point, by their place in the tree. */
export const around = (T: Tree, at: XY, r: number, slack = 0): Set<number> => {
  const out = new Set<number>();
  pairs(
    T,
    tree([{ rings: [[at]], filled: false, r, what: "" }]),
    () => slack,
    (i) => out.add(T.owner[i])
  );
  // a shape that holds the point: a shape the circle lies in is found by its edges or here
  for (const i of holding(T, at)) out.add(i);
  return out;
};

/** The one shape every step of a box belongs to, or -1 when the steps of several are in it. */
const soleOwner = (T: Tree, n: Node, kept: Map<Node, number>): number => {
  let own = kept.get(n);
  if (own === undefined) {
    own = T.owner[T.order[n.lo]];
    for (let q = n.lo + 1; q < n.hi && own >= 0; q++) if (T.owner[T.order[q]] !== own) own = -1;
    kept.set(n, own);
  }
  return own;
};

/** Each pair of shapes of one tree, by their place in it, that come within `slack` of each other; each pair once, the lower place first. */
export const touchingPairs = (T: Tree, slack = 0): Array<[number, number]> => {
  const seen = new Set<number>();
  const out: Array<[number, number]> = [];
  const add = (i: number, j: number) => {
    if (i === j) return;
    const [a, b] = i < j ? [i, j] : [j, i];
    const key = a * T.shapes.length + b;
    if (seen.has(key)) return;
    seen.add(key);
    out.push([a, b]);
  };
  const sole = new Map<Node, number>();
  // every pair of boxes once: a box with itself, and its two halves with each other
  const go = (a: Node, b: Node): void => {
    if (boxGap(a, b) > slack) return;
    const [oa, ob] = [soleOwner(T, a, sole), soleOwner(T, b, sole)];
    if (oa >= 0 && oa === ob) return;
    if (!a.kids && !b.kids) {
      for (let q = a.lo; q < a.hi; q++)
        for (let p = a === b ? q + 1 : b.lo; p < b.hi; p++) {
          const [i, j] = [T.order[q], T.order[p]];
          if (T.owner[i] === T.owner[j]) continue;
          if (stepGap(T.seg, i * 5, T.seg, j * 5) - T.seg[i * 5 + 4] - T.seg[j * 5 + 4] <= slack)
            add(T.owner[i], T.owner[j]);
        }
      return;
    }
    if (a === b) {
      const [l, r] = a.kids!;
      go(l, l);
      go(r, r);
      go(l, r);
    } else if (a.kids && (!b.kids || a.hi - a.lo >= b.hi - b.lo)) {
      go(a.kids[0], b);
      go(a.kids[1], b);
    } else {
      go(a, b.kids![0]);
      go(a, b.kids![1]);
    }
  };
  if (T.root) go(T.root, T.root);
  for (const [i, j] of inside(T, T)) add(i, j);
  return out;
};

/** How far a point is outside a shape; negative where the shape covers it. */
export const depth = (shape: Shape, [px, py]: XY): number => {
  let nearest = Infinity;
  let odd = false;
  for (const ring of shape.rings)
    for (let k = Math.min(1, ring.length - 1); k < ring.length; k++) {
      const [[xa, ya], [xb, yb]] = [ring[Math.max(0, k - 1)], ring[k]];
      const [vx, vy] = [xb - xa, yb - ya];
      const len = vx * vx + vy * vy;
      const t = len ? Math.max(0, Math.min(1, ((px - xa) * vx + (py - ya) * vy) / len)) : 0;
      nearest = Math.min(nearest, Math.hypot(px - xa - t * vx, py - ya - t * vy));
      if (ya > py !== yb > py && px < (vx * (py - ya)) / vy + xa) odd = !odd;
    }
  return (shape.filled && odd ? -nearest : nearest) - shape.r;
};

/**
 * Where a path crosses the edge of a shape: each crossing's place and the length of the path
 * up to it. A step with both ends outside is searched for one dip into the shape, which finds
 * every crossing of a convex shape.
 */
export const crossings = (path: readonly XY[], shape: Shape): Array<{ s: number; at: XY }> => {
  const out: Array<{ s: number; at: XY }> = [];
  let s = 0;
  for (let k = 1; k < path.length; k++) {
    const [[ax, ay], [bx, by]] = [path[k - 1], path[k]];
    const len = Math.hypot(bx - ax, by - ay);
    const at = (t: number): XY => [ax + t * (bx - ax), ay + t * (by - ay)];
    const out0 = (t: number) => depth(shape, at(t)) > 0;
    const cross = (lo: number, hi: number) => {
      const from = out0(lo);
      for (let n = 0; n < 40; n++) {
        const mid = (lo + hi) / 2;
        if (out0(mid) === from) lo = mid;
        else hi = mid;
      }
      out.push({ s: s + lo * len, at: at(lo) });
    };
    if (out0(0) !== out0(1)) cross(0, 1);
    else if (out0(0) && depth(shape, at(0)) < len) {
      // both ends outside and the shape within reach: the nearest point of the step
      let [lo, hi] = [0, 1];
      for (let n = 0; n < 40; n++) {
        const [p, q] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
        if (depth(shape, at(p)) < depth(shape, at(q))) hi = q;
        else lo = p;
      }
      if (!out0(lo)) {
        cross(0, lo);
        cross(lo, 1);
      }
    }
    s += len;
  }
  return out;
};

/** The nearest point of a path to a point: how far it is, where, and the length of the path up to it. */
export const project = (path: readonly XY[], [px, py]: XY): { d: number; s: number; at: XY } => {
  let best = { d: Math.hypot(px - path[0][0], py - path[0][1]), s: 0, at: path[0] };
  let s = 0;
  for (let k = 1; k < path.length; k++) {
    const [[ax, ay], [bx, by]] = [path[k - 1], path[k]];
    const len = Math.hypot(bx - ax, by - ay);
    const t = len
      ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / (len * len)))
      : 0;
    const at: XY = [ax + t * (bx - ax), ay + t * (by - ay)];
    const d = Math.hypot(px - at[0], py - at[1]);
    if (d < best.d) best = { d, s: s + t * len, at };
    s += len;
  }
  return best;
};
