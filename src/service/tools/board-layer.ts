/**
 * query_board_layer: what is on the layers whose name matches a pattern.
 */

import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { loadBoard } from "../../boards/load.js";
import type { ServiceContext } from "../context.js";
import { pageEntries } from "../pagination.js";
import { validatePattern, type Detail } from "../../boards/detail.js";
import { boundsOf, joinBounds, type Bounds } from "../../boards/measure.js";
import type { BoardLayer, BoardNetCopper, UniversalBoard } from "../../boards/universal-board.js";
import {
  figureBounds,
  kindOf,
  placedDrawings,
  pointCount,
  withoutPoints,
  type WithoutPoints,
  type Figure,
  type FigureKind,
} from "../../boards/view.js";

type Track = NonNullable<BoardNetCopper["tracks"]>[number];
type Pour = NonNullable<BoardNetCopper["pours"]>[number];

/** One thing on a layer, in the document's shape, with where it belongs. */
export type LayerItem =
  | (Figure & { layer: string; kind: FigureKind; refdes?: string })
  | (Omit<Track, "layer"> & { layer: string; net: string; kind: "track" })
  | (Omit<Pour, "layer"> & { layer: string; net: string; kind: "pour" });

export interface LayerSummary {
  name: string;
  type: BoardLayer["type"];
  counts: { tracks: number; pours: number; lines: number; areas: number; texts: number };
  /** The box around everything counted. A text is counted by its anchor point. */
  bounds?: Bounds;
}

export interface LayerQueryResult {
  layers: LayerSummary[];
  /** How many items the query matches; `items` is one page of them. */
  itemCount: number;
  /**
   * `detail: "full"`: one page of the items, in the document's order. An item with more
   * points than one answer holds is stated without them.
   */
  items?: Array<LayerItem | WithoutPoints<Extract<LayerItem, { points: unknown }>>>;
  /** Which items the page shows. */
  notes?: string[];
  /** The `offset` of the next page, when there is one. */
  nextOffset?: number;
}

// what one page holds of points, over all its items
const MAX_POINTS = 1000;

interface Entry {
  item: LayerItem;
  count: keyof LayerSummary["counts"];
  bounds?: Bounds;
  points: number;
}

/** Everything on the board's layers: copper with its net, board drawings, and each component's footprint drawings where it puts them. */
const entries = (board: UniversalBoard, refdes: string | undefined): Entry[] => {
  const out: Entry[] = [];
  const figure = (layer: string, whole: Figure, by?: string) => {
    // a text is stated by its string and setting; its strokes are for a renderer
    let drawn = whole;
    if ("text" in whole) {
      const { shapes: _strokes, ...stated } = whole;
      drawn = stated;
    }
    out.push({
      item: { ...drawn, layer, kind: kindOf(drawn), ...(by ? { refdes: by } : {}) },
      count: `${kindOf(drawn)}s`,
      bounds: figureBounds(drawn),
      points: pointCount(drawn),
    });
  };
  if (!refdes) {
    for (const [net, copper] of Object.entries(board.copper ?? {})) {
      for (const track of copper.tracks ?? [])
        out.push({
          item: { ...track, net, kind: "track" },
          count: "tracks",
          bounds: boundsOf([track.points]),
          points: track.points.length,
        });
      for (const pour of copper.pours ?? [])
        out.push({
          item: { ...pour, net, kind: "pour" },
          count: "pours",
          bounds: boundsOf([pour.points], true),
          points: pour.points.length + (pour.voids ?? []).reduce((n, v) => n + v.length, 0),
        });
    }
    for (const [layer, figures] of Object.entries(board.drawings ?? {}))
      for (const drawn of figures) figure(layer, drawn);
  }
  for (const name of refdes ? [refdes] : Object.keys(board.components))
    for (const placed of placedDrawings(board, name)) figure(placed.layer, placed.figure, name);
  return out;
};

export const queryLayer = async (
  board: string,
  pattern: string,
  opts: { refdes?: string; within?: string; detail?: Detail; maxResults?: number; offset?: number },
  context: ServiceContext
): Promise<LayerQueryResult | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  const v = validatePattern(pattern);
  if ("error" in v) return v;
  let box: number[] | undefined;
  if (opts.within) {
    const parts = opts.within.split(",");
    box = parts.map(Number);
    if (
      box.length !== 4 ||
      parts.some((part, k) => !part.trim() || !Number.isFinite(box![k])) ||
      box[0] > box[2] ||
      box[1] > box[3]
    )
      return {
        error: `'within' must be minX,minY,maxX,maxY in micrometres, not '${opts.within}'`,
      };
  }
  const loaded = await loadBoard(filePath, readOnce(context.parser.files));
  if (typeof loaded === "string") return { error: loaded };
  const { board: document } = loaded;
  if (opts.refdes && !Object.hasOwn(document.components, opts.refdes))
    return { error: `Component '${opts.refdes}' not found` };

  const matched = entries(document, opts.refdes).filter(({ item, bounds }) => {
    if (!v.regex.test(item.layer)) return false;
    if (!box) return true;
    return (
      bounds !== undefined &&
      bounds.maxX >= box[0] &&
      bounds.minX <= box[2] &&
      bounds.maxY >= box[1] &&
      bounds.minY <= box[3]
    );
  });
  // A layer the board has answers with its counts, nothing on it included; only a pattern
  // that names no layer, or a part or an area with nothing on the layers, is refused.
  // a board that defines no layer answers that, whatever the pattern
  if (!document.layers.length)
    return {
      layers: [],
      itemCount: 0,
      ...(opts.detail === "full" ? { items: [] } : {}),
      notes: ["The board defines no layer."],
    };
  const named = document.layers.filter((layer) => v.regex.test(layer.name));
  if (!named.length)
    return {
      error: `No layer is named like '${pattern}'. get_board_overview lists the layers and how much each holds.`,
    };
  if (!matched.length && (opts.refdes || box))
    return {
      error: `Nothing on layers matching '${pattern}'${opts.refdes ? ` drawn by ${opts.refdes}` : ""}${box ? " in that area" : ""}. get_board_overview lists the layers and how much each holds.`,
    };

  const byLayer = new Map<string, LayerSummary>();
  for (const layer of document.layers)
    byLayer.set(layer.name, {
      name: layer.name,
      type: layer.type,
      counts: { tracks: 0, pours: 0, lines: 0, areas: 0, texts: 0 },
    });
  for (const { item, count, bounds } of matched) {
    const summary = byLayer.get(item.layer)!;
    summary.counts[count]++;
    const joined = joinBounds(summary.bounds, bounds);
    if (joined) summary.bounds = joined;
  }
  const result: LayerQueryResult = {
    // the board's layer order
    layers: [...byLayer.values()].filter(
      (l) => Object.values(l.counts).some(Boolean) || (!matched.length && v.regex.test(l.name))
    ),
    itemCount: matched.length,
  };
  if (opts.detail === "full") {
    // a page is in document order: whole items, as many as asked for and as the point budget holds
    const { maxResults = 50, offset = 0 } = opts;
    const items: NonNullable<LayerQueryResult["items"]> = [];
    let points = 0;
    for (const { item, points: size } of matched.slice(offset)) {
      if (items.length >= maxResults) break;
      if ("points" in item && size > MAX_POINTS) {
        // more points than any page holds: stated without them, and the list goes on
        items.push(withoutPoints(item, item.kind === "pour" || item.kind === "area"));
        continue;
      }
      if (points + size > MAX_POINTS) break;
      points += size;
      items.push(item);
    }
    const page = pageEntries(matched, "items", Math.max(items.length, 1), offset);
    result.items = items;
    if (page.note) result.notes = [page.note];
    if (page.next_offset !== undefined) result.nextOffset = page.next_offset;
  }
  return result;
};
