/**
 * The copper of a negative layer: the board's outline less what the layer draws
 * (`docs/odbpp-format.md` §13). A job states a plane by what is removed from it, and the
 * document states a pour by its outline, so the reader subtracts.
 */

import { difference, type Geom } from "polyclip-ts";
import { clean } from "../placement.js";
import type { BoardDrawings, BoardPoint } from "../universal-board.js";
import type { Area } from "./symbols.js";

/** How far a chord may lie from the arc it stands for, in micrometres. */
const CHORD = 1;

type XY = [number, number];
type Ring = XY[];

/** The points of an arc from `from` to `to`, `to` included, `from` left out. */
const arc = (from: XY, to: BoardPoint): XY[] => {
  const [cx, cy] = [to[2]!, to[3]!];
  const radius = Math.hypot(to[0] - cx, to[1] - cy);
  const a = Math.atan2(from[1] - cy, from[0] - cx);
  const b = Math.atan2(to[1] - cy, to[0] - cx);
  const full = 2 * Math.PI;
  const turn = to[4] === "ccw" ? b - a : a - b;
  const sweep = (((turn % full) + full) % full || full) * (to[4] === "ccw" ? 1 : -1);
  const step = 2 * Math.acos(Math.max(0, 1 - CHORD / Math.max(radius, CHORD)));
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / step));
  const out: XY[] = [];
  for (let k = 1; k < n; k++)
    out.push([
      cx + radius * Math.cos(a + (sweep * k) / n),
      cy + radius * Math.sin(a + (sweep * k) / n),
    ]);
  out.push([to[0], to[1]]);
  return out;
};

/** A path with its arcs as chords. A closed path comes back to its first point. */
const straight = (points: readonly BoardPoint[], closed: boolean): XY[] => {
  const out: XY[] = [[points[0][0], points[0][1]]];
  const all = closed ? [...points.slice(1), points[0]] : points.slice(1);
  for (const to of all)
    if (to.length === 5) out.push(...arc(out.at(-1)!, to));
    else out.push([to[0], to[1]]);
  return out;
};

const ring = (points: readonly BoardPoint[]): Ring => straight(points, true);

/** The area a round pen of a width covers along one straight step. */
const stroke = ([x1, y1]: XY, [x2, y2]: XY, width: number): Ring => {
  const r = width / 2;
  const along = Math.atan2(y2 - y1, x2 - x1);
  const n = Math.max(
    4,
    Math.ceil(Math.PI / (2 * Math.acos(Math.max(0, 1 - CHORD / Math.max(r, CHORD)))))
  );
  const out: XY[] = [];
  for (let k = 0; k <= n; k++) {
    const t = along - Math.PI / 2 + (Math.PI * k) / n;
    out.push([x2 + r * Math.cos(t), y2 + r * Math.sin(t)]);
  }
  for (let k = 0; k <= n; k++) {
    const t = along + Math.PI / 2 + (Math.PI * k) / n;
    out.push([x1 + r * Math.cos(t), y1 + r * Math.sin(t)]);
  }
  out.push(out[0]);
  return out;
};

const open = (closed: Ring): BoardPoint[] =>
  closed.slice(0, -1).map(([x, y]) => [clean(x), clean(y)] as BoardPoint);

/**
 * The areas of copper a negative layer leaves: each outline area less the lines and areas
 * drawn on the layer. One area of the result is one piece of copper, with its holes as voids.
 * An outline with nothing drawn on it comes back as it is, arcs kept.
 */
export const planeCopper = (outline: readonly Area[], drawn: BoardDrawings[string]): Area[] => {
  const removed: Geom[] = [];
  for (const drawing of drawn) {
    if (!("points" in drawing)) continue;
    if ("width" in drawing) {
      if (!(drawing.width > 0)) continue;
      const path = straight(drawing.points, false);
      for (let k = 1; k < path.length; k++)
        removed.push([[stroke(path[k - 1], path[k], drawing.width)]]);
    } else removed.push([[ring(drawing.points), ...(drawing.voids ?? []).map(ring)]]);
  }
  if (!removed.length) return [...outline];
  const board: Geom = outline.map((area) => [ring(area.points), ...(area.voids ?? []).map(ring)]);
  return (difference(board, ...removed) as Ring[][]).map(([outer, ...holes]) => ({
    points: open(outer),
    ...(holes.length ? { voids: holes.map(open) } : {}),
  }));
};

/** Whether a point lies in an area of straight sides, its voids left out. */
export const inArea = (area: Area, x: number, y: number): boolean => {
  const inside = (points: readonly BoardPoint[]) => {
    let odd = false;
    for (let k = 0, j = points.length - 1; k < points.length; j = k++) {
      const [xa, ya] = points[k];
      const [xb, yb] = points[j];
      if (ya > y !== yb > y && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) odd = !odd;
    }
    return odd;
  };
  return inside(area.points) && !(area.voids ?? []).some(inside);
};
