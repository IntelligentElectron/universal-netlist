/**
 * Lengths, areas and bounds of the geometry a Universal Board document holds
 * (docs/schemas/universal-board.md, "Geometry"). An arc point is
 * `[x, y, cx, cy, "cw" | "ccw"]`: the arc from the point before it, around `(cx, cy)`.
 */

import { clean } from "./placement.js";
import type { BoardPoint } from "./universal-board.js";

type Points = readonly BoardPoint[];

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The angle an arc turns through, in radians, always positive. A point reached from itself is a full turn. */
const sweep = (from: BoardPoint, to: BoardPoint): number => {
  const [cx, cy] = [to[2]!, to[3]!];
  const a = Math.atan2(from[1] - cy, from[0] - cx);
  const b = Math.atan2(to[1] - cy, to[0] - cx);
  const turn = to[4] === "ccw" ? b - a : a - b;
  const positive = ((turn % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return positive < 1e-12 ? 2 * Math.PI : positive;
};

/** Each step of a path: the point it leaves, the point it reaches. A closed path steps back to its first point. */
const steps = (points: Points, closed: boolean): Array<[BoardPoint, BoardPoint]> => {
  const out: Array<[BoardPoint, BoardPoint]> = [];
  for (let k = 1; k < points.length; k++) out.push([points[k - 1], points[k]]);
  if (closed && points.length > 1) {
    const [x, y] = points[0];
    // the closing step is straight unless the first point says how it is reached
    out.push([points.at(-1)!, points[0].length === 5 ? points[0] : [x, y]]);
  }
  return out;
};

/** The length of a path, arcs included. */
export const pathLength = (points: Points, closed = false): number =>
  steps(points, closed).reduce(
    (sum, [from, to]) =>
      sum +
      (to.length === 5
        ? Math.hypot(to[0] - to[2], to[1] - to[3]) * sweep(from, to)
        : Math.hypot(to[0] - from[0], to[1] - from[1])),
    0
  );

/** The area a closed outline encloses, arcs included, in the square of the outline's unit. */
export const ringArea = (points: Points): number => {
  let twice = 0;
  for (const [from, to] of steps(points, true)) {
    twice += from[0] * to[1] - to[0] * from[1];
    if (to.length !== 5) continue;
    // the part between the chord and the arc: added when the arc bulges out of a
    // counterclockwise outline, which is a counterclockwise arc
    const angle = sweep(from, to);
    const radius = Math.hypot(to[0] - to[2], to[1] - to[3]);
    twice += (to[4] === "ccw" ? 1 : -1) * radius * radius * (angle - Math.sin(angle));
  }
  return Math.abs(twice) / 2;
};

/** The box around some paths, arcs included; undefined for no points. */
export const boundsOf = (paths: Iterable<Points>, closed = false): Bounds | undefined => {
  let box: Bounds | undefined;
  const add = (x: number, y: number) => {
    box = box
      ? {
          minX: Math.min(box.minX, x),
          minY: Math.min(box.minY, y),
          maxX: Math.max(box.maxX, x),
          maxY: Math.max(box.maxY, y),
        }
      : { minX: x, minY: y, maxX: x, maxY: y };
  };
  for (const points of paths) {
    for (const point of points) add(point[0], point[1]);
    for (const [from, to] of steps(points, closed)) {
      if (to.length !== 5) continue;
      // an arc reaches past its ends wherever it crosses one of the four axis directions
      const [cx, cy] = [to[2], to[3]];
      const radius = Math.hypot(to[0] - cx, to[1] - cy);
      const start = Math.atan2(from[1] - cy, from[0] - cx);
      const angle = sweep(from, to);
      for (let quarter = 0; quarter < 4; quarter++) {
        const at = (quarter * Math.PI) / 2;
        const turned = to[4] === "ccw" ? at - start : start - at;
        const along = ((turned % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        if (along <= angle)
          add(clean(cx + radius * Math.cos(at)), clean(cy + radius * Math.sin(at)));
      }
    }
  }
  return box;
};

/** Two boxes as one. */
export const joinBounds = (a: Bounds | undefined, b: Bounds | undefined): Bounds | undefined =>
  a && b
    ? {
        minX: Math.min(a.minX, b.minX),
        minY: Math.min(a.minY, b.minY),
        maxX: Math.max(a.maxX, b.maxX),
        maxY: Math.max(a.maxY, b.maxY),
      }
    : (a ?? b);
