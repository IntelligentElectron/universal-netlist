/**
 * The cuts of a rout layer (`docs/odbpp-format.md` §14). A rout layer holds the paths a
 * router's tool runs along, at the tool's centre. The lines and arcs that meet end to end
 * are one path: a path that closes inside the board is a cutout, one line on its own is a
 * slot, and a path that closes around the board is the board's edge as it is cut.
 */

import type { BoardPoint } from "../universal-board.js";
import type { Feature, Features } from "./features.js";
import { circle, type Area } from "./symbols.js";

type Segment = Extract<Feature, { kind: "line" | "arc" }>;

export interface Rout {
  /** The lines that are each a slot, as a features file of the same symbols. */
  slots: Features;
  /** The closed paths inside the outline that the outline does not state as a void. */
  cutouts: BoardPoint[][];
  /**
   * The closed path around the board where its extent is not the outline's: how far the
   * outline lies outside it on the left, the bottom, the right and the top, in micrometres.
   */
  edge?: { width: number; height: number; outside: [number, number, number, number] };
  /** What is left: the features that are no slot, no cutout and no edge the outline states. */
  rest: Features;
}

type Box = [number, number, number, number];
const boxOf = (points: readonly (readonly [number, number, ...unknown[]])[]): Box => {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const near = (a: Box, b: Box, by: number) => a.every((v, k) => Math.abs(v - b[k]) <= by);
const key = (p: readonly [number, number]) => `${Math.round(p[0])},${Math.round(p[1])}`;

/** The points of a closed path, each carrying the arc that reaches it. */
const ringOf = (path: Segment[], ends: Map<string, Segment[]>): BoardPoint[] => {
  const [first] = path;
  if (path.length === 1 && first.kind === "arc") {
    const radius = Math.hypot(first.from[0] - first.centre[0], first.from[1] - first.centre[1]);
    return circle(radius, first.centre[0], first.centre[1]);
  }
  const points: BoardPoint[] = [];
  let [segment, at] = [first, first.from];
  for (let k = 0; k < path.length; k++) {
    const forward = key(segment.from) === key(at);
    const to = forward ? segment.to : segment.from;
    points.push(
      segment.kind === "arc"
        ? [to[0], to[1], ...segment.centre, segment.clockwise === forward ? "cw" : "ccw"]
        : [to[0], to[1]]
    );
    const here = segment;
    segment = ends.get(key(to))!.find((other) => other !== here) ?? here;
    at = to;
  }
  return points;
};

export const readRout = (file: Features, outline: readonly Area[]): Rout => {
  const segments = file.features.filter(
    (f): f is Segment => (f.kind === "line" || f.kind === "arc") && f.positive
  );
  const ends = new Map<string, Segment[]>();
  for (const segment of segments)
    for (const end of new Set([key(segment.from), key(segment.to)]))
      ends.set(end, [...(ends.get(end) ?? []), segment]);

  const placed = new Set<Feature>();
  const slots: Feature[] = [];
  const cutouts: BoardPoint[][] = [];
  let edge: Rout["edge"];
  const board = outline.length ? boxOf(outline[0].points) : undefined;
  const voids = outline.flatMap((area) => (area.voids ?? []).map(boxOf));

  const seen = new Set<Segment>();
  for (const start of segments) {
    if (seen.has(start)) continue;
    const path: Segment[] = [];
    const stack = [start];
    while (stack.length) {
      const segment = stack.pop()!;
      if (seen.has(segment)) continue;
      seen.add(segment);
      path.push(segment);
      for (const end of [segment.from, segment.to]) stack.push(...ends.get(key(end))!);
    }
    const open = key(start.from) !== key(start.to);
    if (path.length === 1 && start.kind === "line" && open) {
      slots.push(start);
      placed.add(start);
      continue;
    }
    // closed: every end is where exactly two of the path's segments meet, or one arc is a circle
    const closed =
      path.length === 1
        ? !open && start.kind === "arc"
        : path.every((s) => [s.from, s.to].every((end) => ends.get(key(end))!.length === 2));
    if (!closed || !board) continue;
    const ring = ringOf(path, ends);
    const box = boxOf(ring);
    const [width, height] = [box[2] - box[0], box[3] - box[1]];
    const around = width * height > 0.5 * (board[2] - board[0]) * (board[3] - board[1]);
    if (around) {
      // the edge as it is cut: the outline states it where the two have one extent
      if (near(box, board, 1)) for (const segment of path) placed.add(segment);
      else
        edge = {
          width,
          height,
          outside: [box[0] - board[0], box[1] - board[1], board[2] - box[2], board[3] - box[3]],
        };
      continue;
    }
    const inside =
      box[0] >= board[0] && box[1] >= board[1] && box[2] <= board[2] && box[3] <= board[3];
    if (!inside) continue;
    if (!voids.some((known) => near(known, box, 2))) cutouts.push(ring);
    for (const segment of path) placed.add(segment);
  }
  return {
    slots: { ...file, features: slots },
    cutouts,
    ...(edge ? { edge } : {}),
    rest: { ...file, features: file.features.filter((feature) => !placed.has(feature)) },
  };
};
