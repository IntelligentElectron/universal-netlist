/**
 * list_board_components: the components a board places, narrowed by name, side and area.
 */

import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { loadBoard } from "../../boards/load.js";
import { validatePattern, type Detail } from "../../boards/detail.js";
import { boundsOf, joinBounds, type Bounds } from "../../boards/measure.js";
import { placePoints } from "../../boards/placement.js";
import type {
  BoardComponent,
  BoardPad,
  BoardPoint,
  UniversalBoard,
} from "../../boards/universal-board.js";
import { isBottom, netsByPin, overlaps, parseWithin, placedPads } from "../../boards/view.js";
import type { ServiceContext } from "../context.js";

export interface ListedComponent extends Pick<
  BoardComponent,
  "footprint" | "layer" | "x" | "y" | "rotation" | "properties"
> {
  refdes: string;
  padCount: number;
  /** The box around the component's pads on the board, pad shapes included. */
  bounds?: Bounds;
}

export interface BoardComponentsResult {
  /** How many components the board places, before any filter. */
  componentCount: number;
  /** How many pass the filters; `components` is one page of them. */
  matchCount: number;
  /** Layer name to the number of matches mounted on it, over every match. */
  layers: Record<string, number>;
  components: ListedComponent[];
  nextOffset?: number;
  notes?: string[];
}

// what one page holds of property values, with detail "full"
const MAX_PROPERTIES = 300;

const byRefdes = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** A full circle of radius r around (x, y): an arc from a point back to itself. */
const circle = (x: number, y: number, r: number): BoardPoint[] => [
  [x + r, y],
  [x + r, y, x, y, "ccw"],
];

/** A pad shape's outline in its padstack's frame, as paths whose box is the shape's box at any turn. */
const outline = (pad: BoardPad): BoardPoint[][] => {
  const local = (paths: BoardPoint[][]) =>
    paths.map((path) =>
      placePoints(path, { x: pad.x ?? 0, y: pad.y ?? 0, rotation: pad.rotation ?? 0 }, false)
    );
  if (pad.shape === "circle") return local([circle(0, 0, pad.width / 2)]);
  if (pad.shape === "polygon") return local([pad.points]);
  const [w, h] = [pad.width / 2, pad.height / 2];
  // a rounded shape is the circles at its corners, so its box stays exact when turned
  const r = pad.shape === "oval" ? Math.min(w, h) : pad.shape === "roundrect" ? pad.radius : 0;
  const [cx, cy] = [w - r, h - r];
  return local(
    [
      [cx, cy],
      [-cx, cy],
      [-cx, -cy],
      [cx, -cy],
    ].map(([x, y]) => (r ? circle(x, y, r) : [[x, y] as BoardPoint]))
  );
};

/** The box around a component's pads where it sits on the board, each pad's copper shapes and its hole included. */
const padBounds = (
  board: UniversalBoard,
  refdes: string,
  pads: ReturnType<typeof placedPads>,
  copper: ReadonlySet<string>
): Bounds | undefined => {
  const mirrored = isBottom(board, board.components[refdes].layer);
  let box: Bounds | undefined;
  for (const pad of pads) {
    const stack = board.padstacks?.[pad.padstack];
    // the copper of the pad: a mask or paste opening is no part of it
    const shapes = Object.entries(stack?.pads ?? {})
      .filter(([layer]) => copper.has(layer))
      .flatMap(([, shape]) => outline(shape));
    if (stack?.drill) shapes.push(circle(0, 0, stack.drill / 2));
    if (stack?.slot) shapes.push(...outline({ shape: "oval", ...stack.slot }));
    const at = { x: pad.x, y: pad.y, rotation: pad.rotation ?? 0 };
    const placed = shapes.length
      ? boundsOf(shapes.map((path) => placePoints(path, at, mirrored)))
      : // a pad whose padstack states no shape is its point
        { minX: pad.x, minY: pad.y, maxX: pad.x, maxY: pad.y };
    box = joinBounds(box, placed);
  }
  return box;
};

export const listComponents = async (
  board: string,
  opts: {
    pattern?: string;
    side?: "top" | "bottom";
    within?: string;
    detail?: Detail;
    maxResults?: number;
    offset?: number;
  },
  context: ServiceContext
): Promise<BoardComponentsResult | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  let regex: RegExp | undefined;
  if (opts.pattern !== undefined) {
    const v = validatePattern(opts.pattern);
    if ("error" in v) return v;
    regex = v.regex;
  }
  let box: Bounds | undefined;
  if (opts.within !== undefined) {
    const parsed = parseWithin(opts.within);
    if ("error" in parsed) return parsed;
    box = parsed;
  }
  const loaded = await loadBoard(filePath, readOnce(context.parser.files));
  if (typeof loaded === "string") return { error: loaded };
  const { board: document } = loaded;

  const names = Object.keys(document.components);
  if (!names.length)
    return {
      componentCount: 0,
      matchCount: 0,
      layers: {},
      components: [],
      notes: ["The board places no component."],
    };

  const nets = netsByPin(document);
  const copper = new Set(document.layers.filter((l) => l.type === "copper").map((l) => l.name));
  const matches: ListedComponent[] = [];
  for (const refdes of names.sort(byRefdes)) {
    if (regex && !regex.test(refdes)) continue;
    const component = document.components[refdes];
    if (opts.side && isBottom(document, component.layer) !== (opts.side === "bottom")) continue;
    const pads = placedPads(document, refdes, nets);
    const bounds = padBounds(document, refdes, pads, copper);
    if (box) {
      // a part with no pad is where it is placed
      const at = bounds ?? {
        minX: component.x,
        minY: component.y,
        maxX: component.x,
        maxY: component.y,
      };
      if (!overlaps(at, box)) continue;
    }
    const { footprint, layer, x, y, rotation, properties } = component;
    matches.push({
      refdes,
      footprint,
      layer,
      x,
      y,
      rotation,
      padCount: pads.length,
      ...(bounds ? { bounds } : {}),
      ...(opts.detail === "full" && properties ? { properties } : {}),
    });
  }

  // a Map, since a layer may be named like an object's own key
  const perLayer = new Map<string, number>();
  for (const { layer } of matches) perLayer.set(layer, (perLayer.get(layer) ?? 0) + 1);

  // a page is whole components: as many as asked for, and with "full" as many as the property budget holds
  const { maxResults = 50, offset = 0 } = opts;
  const page: ListedComponent[] = [];
  let values = 0;
  for (const match of matches.slice(offset, offset + maxResults)) {
    const size = Object.keys(match.properties ?? {}).length;
    // a component over the whole budget still comes alone on its page
    if (page.length && values + size > MAX_PROPERTIES) break;
    values += size;
    page.push(match);
  }
  const end = offset + page.length;
  return {
    componentCount: names.length,
    matchCount: matches.length,
    layers: Object.fromEntries(perLayer),
    components: page,
    ...(end < matches.length ? { nextOffset: end } : {}),
  };
};
