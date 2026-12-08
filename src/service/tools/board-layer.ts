/**
 * query_board_layer: what is on the layers whose name matches a pattern.
 */

import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { loadBoard, pcbDocNotYetRead } from "../../boards/load.js";
import type { ServiceContext } from "../context.js";
import { validatePattern, type Detail } from "../../boards/detail.js";
import { boundsOf, joinBounds, type Bounds } from "../../boards/measure.js";
import type { BoardLayer, BoardNetCopper, UniversalBoard } from "../../boards/universal-board.js";
import {
  figureBounds,
  kindOf,
  placedDrawings,
  pointCount,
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
  /** How many items the query matches; `items` lists the first of them when cut. */
  itemCount: number;
  /** `detail: "full"`: the items, in the document's order. */
  items?: LayerItem[];
  truncated?: true;
}

const MAX_ITEMS = 200;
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
  const figure = (layer: string, drawn: Figure, by?: string) =>
    out.push({
      item: { ...drawn, layer, kind: kindOf(drawn), ...(by ? { refdes: by } : {}) },
      count: `${kindOf(drawn)}s`,
      bounds: figureBounds(drawn),
      points: pointCount(drawn),
    });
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
  opts: { refdes?: string; within?: string; detail?: Detail },
  context: ServiceContext
): Promise<LayerQueryResult | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  const pending = pcbDocNotYetRead(filePath, "Layer contents");
  if (pending) return pending;
  if (filePath.toLowerCase().endsWith(".xml"))
    return {
      error:
        "query_board_layer does not read IPC-2581 files yet; get_board_overview lists their layers",
    };
  const v = validatePattern(pattern);
  if ("error" in v) return v;
  let box: number[] | undefined;
  if (opts.within) {
    const parts = opts.within.split(",");
    box = parts.map(Number);
    if (box.length !== 4 || parts.some((part, k) => !part.trim() || !Number.isFinite(box![k])) ||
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
  if (!matched.length)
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
    layers: [...byLayer.values()].filter((l) => Object.values(l.counts).some(Boolean)),
    itemCount: matched.length,
  };
  if (opts.detail === "full") {
    // the cut is in document order: whole items, within the item and point budgets
    const items: LayerItem[] = [];
    let points = 0;
    for (const entry of matched) {
      if (items.length >= MAX_ITEMS || points + entry.points > MAX_POINTS) break;
      points += entry.points;
      items.push(entry.item);
    }
    result.items = items;
    if (items.length < matched.length) result.truncated = true;
  }
  return result;
};
