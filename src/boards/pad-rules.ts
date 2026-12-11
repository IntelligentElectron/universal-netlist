/**
 * Two rules of docs/schemas/universal-board.md for drawing a copper layer: which pads a layer
 * with `unconnectedPads: false` leaves out, and what a negative layer draws at a hole. The
 * board picture and the film test both draw by them.
 */

import { boundsOf, type Bounds } from "./measure.js";
import { inArea, straight } from "./plane.js";
import type { BoardPad, BoardPoint, UniversalBoard } from "./universal-board.js";
import { placedDrawings, type Figure } from "./view.js";

type XY = [number, number];

/** How far a pad reaches from its centre along its widest side; a polygon reaches 0. */
export const padReach = (shape: BoardPad): number =>
  "width" in shape ? Math.max(shape.width, "height" in shape ? shape.height : 0) / 2 : 0;

const near = (box: Bounds, x: number, y: number, margin: number) =>
  x >= box.minX - margin &&
  x <= box.maxX + margin &&
  y >= box.minY - margin &&
  y <= box.maxY + margin;

/** The distance from a point to a straight step. */
const toStep = ([ax, ay]: XY, [bx, by]: XY, x: number, y: number): number => {
  const [dx, dy] = [bx - ax, by - ay];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};

interface Flat {
  box: Bounds;
  rings: XY[][];
}

const flat = (points: readonly BoardPoint[], voids: ReadonlyArray<readonly BoardPoint[]> = []) => ({
  box: boundsOf([points], true)!,
  rings: [points, ...voids].map((ring) => straight(ring, true)),
});

const inFlat = ({ box, rings }: Flat, x: number, y: number): boolean =>
  near(box, x, y, 0) && inArea({ points: rings[0], voids: rings.slice(1) }, x, y);

/** A test of whether a point is on a line or an area of a figure; a line of no width covers nothing. */
const onFigure = (figure: Figure): Array<(x: number, y: number) => boolean> => {
  if ("text" in figure) return (figure.shapes ?? []).flatMap(onFigure);
  if (!("width" in figure)) {
    const area = flat(figure.points, figure.voids);
    return [(x, y) => inFlat(area, x, y)];
  }
  if (!(figure.width > 0)) return [];
  const half = figure.width / 2;
  const box = boundsOf([figure.points])!;
  const path = straight(figure.points, false);
  return [
    (x, y) =>
      near(box, x, y, half) && path.some((p, k) => k > 0 && toStep(path[k - 1], p, x, y) <= half),
  ];
};

/**
 * The rules for one board. `suppressUnconnectedPads` applies the pad rule to every copper
 * layer, for a board whose file does not hold the setting.
 */
export const padRules = (board: UniversalBoard, suppressUnconnectedPads = false) => {
  const order = board.layers.filter((l) => l.type === "copper").map((l) => l.name);
  const copper = new Set(order);
  const leavesOut = new Set(
    board.layers.filter((l) => l.unconnectedPads === false).map((l) => l.name)
  );
  const ends = new Map<string, string[]>();
  /** The first and last copper layer a padstack has a pad on. */
  const endsOf = (padstack: string): string[] => {
    let out = ends.get(padstack);
    if (!out) {
      const on = order.filter((name) => board.padstacks?.[padstack]?.pads[name]);
      out = [on[0], on.at(-1)!];
      ends.set(padstack, out);
    }
    return out;
  };
  const pours = new Map<string, Flat[]>();
  const poursOf = (net: string, layer: string): Flat[] => {
    const key = `${net}\0${layer}`;
    let out = pours.get(key);
    if (!out) {
      out = (board.copper?.[net]?.pours ?? [])
        .filter((pour) => pour.layer === layer)
        .map((pour) => flat(pour.points, pour.voids));
      pours.set(key, out);
    }
    return out;
  };

  /** Whether a track vertex of the net on the layer is on the pad, or a pour of it touches the pad. */
  const connected = (
    net: string | undefined,
    layer: string,
    x: number,
    y: number,
    reach: number
  ): boolean => {
    const copperOf = net === undefined ? undefined : board.copper?.[net];
    if (!copperOf || net === undefined) return false;
    for (const track of copperOf.tracks ?? [])
      if (track.layer === layer)
        for (const point of track.points)
          if (Math.hypot(point[0] - x, point[1] - y) <= reach) return true;
    // a pour touches a pad when the pad's centre or a point of its rim is in the pour
    const probes: XY[] = [[x, y]];
    for (let k = 0; k < 8; k++)
      probes.push([
        x + reach * Math.cos((k * Math.PI) / 4),
        y + reach * Math.sin((k * Math.PI) / 4),
      ]);
    return poursOf(net, layer).some((pour) => probes.some(([px, py]) => inFlat(pour, px, py)));
  };

  const removed = new Map<string, Array<(x: number, y: number) => boolean>>();
  /** Whether a point is on a figure a negative layer draws: copper removed. */
  const removedAt = (layer: string, x: number, y: number): boolean => {
    let tests = removed.get(layer);
    if (!tests) {
      const figures = [...(board.drawings?.[layer] ?? [])];
      for (const refdes of Object.keys(board.components))
        for (const placed of placedDrawings(board, refdes))
          if (placed.layer === layer) figures.push(placed.figure);
      tests = figures.flatMap(onFigure);
      removed.set(layer, tests);
    }
    return tests.some((test) => test(x, y));
  };

  return {
    /**
     * Whether a layer draws a pad: on a layer that leaves unconnected pads out, a pad is
     * drawn on the first and last copper layer of its padstack, and where its net's copper
     * reaches it. `key` is the layer as the padstack names it: the opposite one for a
     * bottom mount.
     */
    drawn: (
      padstack: string,
      shape: BoardPad,
      net: string | undefined,
      layer: string,
      x: number,
      y: number,
      key = layer
    ): boolean =>
      !(suppressUnconnectedPads || leavesOut.has(layer)) ||
      !copper.has(layer) ||
      board.padstacks?.[padstack]?.unconnectedPads === true ||
      endsOf(padstack).includes(key) ||
      connected(net, layer, x, y, padReach(shape)),

    /**
     * What a negative layer draws at a hole: the thermal where a pour of the hole's net
     * holds it, the antipad anywhere else. A hole whose centre is on a figure the layer
     * draws is in removed copper, so no pour holds it.
     */
    atHole: (
      padstack: string,
      net: string | undefined,
      layer: string,
      x: number,
      y: number,
      key = layer
    ): BoardPad | undefined => {
      const stack = board.padstacks?.[padstack];
      return !removedAt(layer, x, y) && connected(net, layer, x, y, 0)
        ? stack?.thermals?.[key]
        : stack?.antipads?.[key];
    },
  };
};
