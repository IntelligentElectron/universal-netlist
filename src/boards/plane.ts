/**
 * The copper of a negative layer: the plane's extent less what the layer draws. A file states
 * a plane by what is removed from it, and the document states a pour by its outline, so a
 * reader subtracts: the ODB++ reader from the profile (`docs/odbpp-format.md` §13), the Altium
 * reader from each region of a split plane (`docs/altium-pcbdoc-format.md` §10).
 */

import { difference, union, type Geom } from "polyclip-ts";
import { clean } from "./placement.js";
import type { BoardDrawings, BoardPoint } from "./universal-board.js";

/** An outline and the holes in it. */
interface Area {
  points: BoardPoint[];
  voids?: BoardPoint[][];
}

/** How far a chord may lie from the arc it stands for, in micrometres. */
const CHORD = 1;

type XY = [number, number];
type Ring = XY[];

/** The points of an arc from `from` to `to`, `to` included, `from` left out. */
const arc = (from: XY, to: BoardPoint, chord = CHORD): XY[] => {
  const [cx, cy] = [to[2]!, to[3]!];
  const radius = Math.hypot(to[0] - cx, to[1] - cy);
  const a = Math.atan2(from[1] - cy, from[0] - cx);
  const b = Math.atan2(to[1] - cy, to[0] - cx);
  const full = 2 * Math.PI;
  const turn = to[4] === "ccw" ? b - a : a - b;
  const sweep = (((turn % full) + full) % full || full) * (to[4] === "ccw" ? 1 : -1);
  const step = 2 * Math.acos(Math.max(0, 1 - chord / Math.max(radius, chord)));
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

/**
 * A path with its arcs as chords, each within `chord` micrometres of its arc. A closed path
 * comes back to its first point.
 */
export const straight = (points: readonly BoardPoint[], closed: boolean, chord = CHORD): XY[] => {
  const out: XY[] = [[points[0][0], points[0][1]]];
  const all = closed ? [...points.slice(1), points[0]] : points.slice(1);
  for (const to of all)
    if (to.length === 5) out.push(...arc(out.at(-1)!, to, chord));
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
 * What a layer's lines and areas remove, as one merged area. Kept for the layer's list of
 * drawings, since a split plane asks once for each of its regions and the merge is the cost.
 */
const merged = new WeakMap<object, Ring[][]>();
const removedBy = (drawn: BoardDrawings[string]): Ring[][] => {
  const kept = merged.get(drawn);
  if (kept) return kept;
  const removed: Geom[] = [];
  // a text removes the lines that draw it, where the document states them
  for (const drawing of drawn.flatMap((d) => ("text" in d ? (d.shapes ?? []) : [d]))) {
    if ("width" in drawing) {
      if (!(drawing.width > 0)) continue;
      const half = drawing.width / 2;
      let from: XY = [drawing.points[0][0], drawing.points[0][1]];
      for (const to of drawing.points.slice(1)) {
        const end: XY = [to[0], to[1]];
        if (to.length === 5) {
          // What a round pen covers along an arc is the band between two arcs about the
          // arc's centre, or a slice from the centre where the pen is wider than the arc,
          // and the pen's own round at each end. A step for every chord of the arc instead
          // costs seconds on a board that draws small arcs with a wide pen.
          const [cx, cy] = [to[2]!, to[3]!];
          const radius = Math.hypot(end[0] - cx, end[1] - cy);
          const at = ([x, y]: XY, r: number): XY => {
            const d = Math.hypot(x - cx, y - cy);
            return [cx + ((x - cx) * r) / d, cy + ((y - cy) * r) / d];
          };
          const side = (r: number): XY[] => {
            const first = at(from, r);
            const [x, y] = at(end, r);
            return [first, ...arc(first, [x, y, cx, cy, to[4]!])];
          };
          const outer = side(radius + half);
          const inner = radius > half ? side(radius - half).reverse() : undefined;
          // an arc that comes back to its start is a whole ring, or a whole disc
          if (from[0] === end[0] && from[1] === end[1])
            removed.push([[outer, ...(inner ? [inner] : [])]]);
          else
            removed.push(
              [[[...outer, ...(inner ?? [[cx, cy] as XY]), outer[0]]]],
              [[stroke(from, from, drawing.width)]],
              [[stroke(end, end, drawing.width)]]
            );
        } else removed.push([[stroke(from, end, drawing.width)]]);
        from = end;
      }
    } else removed.push([[ring(drawing.points), ...(drawing.voids ?? []).map(ring)]]);
  }
  const all = removed.length ? (union(removed[0], ...removed.slice(1)) as Ring[][]) : [];
  merged.set(drawn, all);
  return all;
};

/**
 * The areas of copper a negative layer leaves: each outline area less the lines and areas
 * drawn on the layer. One area of the result is one piece of copper, with its holes as voids.
 * An outline with nothing drawn on it comes back as it is, arcs kept.
 */
export const planeCopper = (outline: readonly Area[], drawn: BoardDrawings[string]): Area[] => {
  const removed = removedBy(drawn);
  if (!removed.length) return [...outline];
  const board: Geom = outline.map((area) => [ring(area.points), ...(area.voids ?? []).map(ring)]);
  return (difference(board, removed) as Ring[][]).map(([outer, ...holes]) => ({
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
