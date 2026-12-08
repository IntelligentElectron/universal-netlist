/**
 * Where a footprint's geometry sits on the board: the placement rule of
 * docs/schemas/universal-board.md ("Top and bottom"). A footprint is described as seen from
 * above, mounted on the top. On the bottom it is mirrored left to right, then turned;
 * the turn is counterclockwise as seen from the top, on both sides.
 */

import type { BoardPoint } from "./universal-board.js";

/** A length cleared of floating-point noise below a picometre. */
export const clean = (value: number): number => Math.round(value * 1e6) / 1e6;

export interface Placement {
  x: number;
  y: number;
  /** Degrees counterclockwise, seen from the top of the board. */
  rotation: number;
}

/** A function that moves footprint coordinates to board coordinates. */
export const placer = (
  at: Placement,
  mirrored: boolean
): ((x: number, y: number) => [number, number]) => {
  // Quarter turns are exact: the sine and cosine of a multiple of 90 are taken as integers.
  const quarter = at.rotation / 90;
  const [cos, sin] = Number.isInteger(quarter)
    ? [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ][((quarter % 4) + 4) % 4]
    : [Math.cos((at.rotation * Math.PI) / 180), Math.sin((at.rotation * Math.PI) / 180)];
  return (x, y) => {
    const fx = mirrored ? -x : x;
    return [clean(at.x + fx * cos - y * sin), clean(at.y + fx * sin + y * cos)];
  };
};

/** A point list of a footprint, in board coordinates. A mirror reverses every arc's direction. */
export const placePoints = (
  points: readonly BoardPoint[],
  at: Placement,
  mirrored: boolean
): BoardPoint[] => {
  const place = placer(at, mirrored);
  return points.map((point): BoardPoint => {
    const [x, y] = place(point[0], point[1]);
    if (point.length === 2) return [x, y];
    const [cx, cy] = place(point[2], point[3]);
    return [x, y, cx, cy, mirrored === (point[4] === "cw") ? "ccw" : "cw"];
  });
};
