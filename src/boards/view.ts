/**
 * Reading a Universal Board document for the board tools: the pads of a placed
 * component, the kind of a drawn figure, the figures on a layer.
 */

import { boundsOf, ringArea, type Bounds } from "./measure.js";
import { clean, placePoints, placer } from "./placement.js";
import type { BoardDrawings, BoardPoint, UniversalBoard } from "./universal-board.js";

export type Figure = BoardDrawings[string][number];
export type FigureKind = "line" | "area" | "text";

/** A drawn figure's kind: a text has `text`, a line a `width`, an area neither. */
export const kindOf = (figure: Figure): FigureKind =>
  "text" in figure ? "text" : "width" in figure ? "line" : "area";

/** The number of points a figure holds, its voids included. */
export const pointCount = (figure: Figure): number =>
  "text" in figure
    ? 1
    : figure.points.length +
      ("voids" in figure ? (figure.voids ?? []).reduce((n, v) => n + v.length, 0) : 0);

/** The box around a figure. A text is bounded by its anchor alone. */
export const figureBounds = (figure: Figure): Bounds | undefined =>
  "text" in figure
    ? { minX: figure.x, minY: figure.y, maxX: figure.x, maxY: figure.y }
    : boundsOf([figure.points], kindOf(figure) === "area");

/** The copper layers of a board, in stackup order. */
export const copperNames = (board: UniversalBoard): string[] =>
  board.layers.filter((l) => l.type === "copper").map((l) => l.name);

/** Whether a component on this layer is mounted on the bottom: its footprint is mirrored. */
export const isBottom = (board: UniversalBoard, layer: string): boolean => {
  const copper = copperNames(board);
  return copper.length > 1 && copper.at(-1) === layer;
};

const turned = (angle: number): number => clean(((angle % 360) + 360) % 360);

export interface PlacedPad {
  pin?: string;
  x: number;
  y: number;
  rotation?: number;
  padstack: string;
  net?: string;
}

// a NUL cannot be in a name, so two pins never share a key
const pinKey = (refdes: string, pin: string): string => `${refdes}\0${pin}`;

/** The net each pin is on. */
export const netsByPin = (board: UniversalBoard): Map<string, string> => {
  const out = new Map<string, string>();
  for (const [net, members] of Object.entries(board.nets))
    for (const [refdes, pins] of Object.entries(members))
      for (const pin of pins) out.set(pinKey(refdes, pin), net);
  return out;
};

/** A component's pads on the board: its footprint's pads through the placement rule. */
export const placedPads = (
  board: UniversalBoard,
  refdes: string,
  nets: Map<string, string>
): PlacedPad[] => {
  const component = board.components[refdes];
  const footprint = board.footprints?.[component.footprint];
  if (!footprint) return [];
  const mirrored = isBottom(board, component.layer);
  const place = placer(component, mirrored);
  return footprint.pads.map((pad) => {
    const [x, y] = place(pad.x, pad.y);
    // a mirror turns a pad's own angle the other way
    const rotation = turned(component.rotation + (mirrored ? -1 : 1) * (pad.rotation ?? 0));
    const net = pad.pin === undefined ? undefined : nets.get(pinKey(refdes, pad.pin));
    return {
      ...(pad.pin === undefined ? {} : { pin: pad.pin }),
      x,
      y,
      ...(rotation ? { rotation } : {}),
      padstack: pad.padstack,
      ...(net === undefined ? {} : { net }),
    };
  });
};

/** A figure of a footprint where its component puts it, with the layer it lands on. */
export const placedDrawings = (
  board: UniversalBoard,
  refdes: string
): Array<{ layer: string; figure: Figure }> => {
  const component = board.components[refdes];
  const footprint = board.footprints?.[component.footprint];
  if (!footprint?.drawings) return [];
  const mirrored = isBottom(board, component.layer);
  const opposite = new Map(board.layers.map((l) => [l.name, l.opposite]));
  const place = placer(component, mirrored);
  const out: Array<{ layer: string; figure: Figure }> = [];
  for (const [name, figures] of Object.entries(footprint.drawings)) {
    const layer = mirrored ? (opposite.get(name) ?? name) : name;
    for (const figure of figures) {
      const move = (points: readonly BoardPoint[]) => placePoints(points, component, mirrored);
      if ("text" in figure) {
        const [x, y] = place(figure.x, figure.y);
        // a mirror turns the text's own angle the other way and flips how it reads
        const rotation = turned(component.rotation + (mirrored ? -1 : 1) * (figure.rotation ?? 0));
        const { rotation: _own, mirrored: flipped, shapes, ...rest } = figure;
        out.push({
          layer,
          figure: {
            ...rest,
            x,
            y,
            ...(rotation ? { rotation } : {}),
            ...(mirrored !== (flipped === true) ? { mirrored: true as const } : {}),
            ...(shapes
              ? {
                  shapes: shapes.map((shape) => ({
                    ...shape,
                    points: move(shape.points),
                    ...("voids" in shape && shape.voids ? { voids: shape.voids.map(move) } : {}),
                  })) as typeof shapes,
                }
              : {}),
          },
        });
      } else {
        out.push({
          layer,
          figure: {
            ...figure,
            points: move(figure.points),
            ...("voids" in figure && figure.voids ? { voids: figure.voids.map(move) } : {}),
          } as Figure,
        });
      }
    }
  }
  return out;
};

/** A track, pour or figure too large for one answer: stated without its points. */
export type WithoutPoints<T> = Omit<T, "points" | "voids"> & {
  /** How many points the item has, its voids included. */
  pointCount: number;
  bounds?: Bounds;
  /** A closed item's area in square millimetres, voids taken out. */
  areaMm2?: number;
  truncated: true;
};

/** State an item without its points: their count, the box around them and, when closed, the area. */
export const withoutPoints = <
  T extends { points: readonly BoardPoint[]; voids?: ReadonlyArray<readonly BoardPoint[]> },
>(
  item: T,
  closed: boolean
): WithoutPoints<T> => {
  const { points, voids, ...rest } = item;
  const holes = (voids ?? []).reduce((sum, hole) => sum + ringArea(hole), 0);
  const bounds = boundsOf([points], closed);
  return {
    ...rest,
    pointCount: points.length + (voids ?? []).reduce((n, v) => n + v.length, 0),
    ...(bounds ? { bounds } : {}),
    ...(closed ? { areaMm2: Math.round((ringArea(points) - holes) / 100) / 1e4 } : {}),
    truncated: true,
  };
};

/** Cut a list at `cap` entries, in its own order. */
export const cut = <T>(rows: readonly T[], cap: number): { rows: T[]; truncated: boolean } => ({
  rows: rows.slice(0, cap),
  truncated: rows.length > cap,
});

/** A `within` argument as a box, or the one sentence that refuses it. */
export const parseWithin = (within: string): Bounds | { error: string } => {
  const parts = within.split(",");
  const box = parts.map(Number);
  if (
    box.length !== 4 ||
    parts.some((part, k) => !part.trim() || !Number.isFinite(box[k])) ||
    box[0] > box[2] ||
    box[1] > box[3]
  )
    return { error: `'within' must be minX,minY,maxX,maxY in micrometres, not '${within}'` };
  return { minX: box[0], minY: box[1], maxX: box[2], maxY: box[3] };
};

/** Whether two boxes overlap, edges included. */
export const overlaps = (a: Bounds, b: Bounds): boolean =>
  a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
