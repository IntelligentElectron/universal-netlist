/**
 * get_board_layer: what is drawn on the layers whose name matches a pattern.
 */

import path from "node:path";
import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { isBoardFile, loadBoardLayout, pcbDocNotYetRead } from "../../boards/load.js";
import type { ServiceContext } from "../context.js";
import type { BoardItem, BoardLayout } from "../../boards/model.js";
import {
  capRowsStratified,
  MAX_COORD_ROWS,
  validatePattern,
  type Detail,
} from "../../boards/detail.js";
import { contourExtent } from "../../boards/geometry.js";

export interface LayerSummary {
  layer: string;
  lines?: number;
  rectangles?: number;
  shapes?: number;
  texts?: number;
  /** Square millimetres of filled shapes and rectangles, voids excluded */
  filledArea?: number;
  extent?: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface LayerQueryResult {
  fileName: string;
  units: "MICRON";
  itemCount: number;
  layers: LayerSummary[];
  // detail="full" only, capped; an item past 200 points gives its extent and point count instead of contours
  items?: Array<BoardItem & { extent?: LayerSummary["extent"]; pointCount?: number }>;
  truncated?: boolean;
}

const MAX_ITEM_POINTS = 200;
const KIND_KEY = {
  line: "lines",
  rectangle: "rectangles",
  shape: "shapes",
  text: "texts",
} as const;

/** Every drawn item of a board: graphics, text and shapes, copper shapes included. */
export const allItems = (layout: BoardLayout): BoardItem[] => [
  ...layout.items,
  ...layout.nets.flatMap((n) => n.shapes),
];

const extentOf = (it: BoardItem) => {
  const boxes = it.contours?.filter((c) => c.points.length).map(contourExtent) ?? [];
  if (it.x !== undefined) boxes.push([it.x, it.y!, it.x, it.y!]);
  if (!boxes.length) return undefined;
  return {
    minX: Math.min(...boxes.map((b) => b[0])),
    minY: Math.min(...boxes.map((b) => b[1])),
    maxX: Math.max(...boxes.map((b) => b[2])),
    maxY: Math.max(...boxes.map((b) => b[3])),
  };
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
  if (!isBoardFile(filePath))
    return {
      error: "get_board_layer reads Allegro .brd files; for IPC-2581 use get_board_overview",
    };
  const v = validatePattern(pattern);
  if ("error" in v) return v;
  let box: number[] | undefined;
  if (opts.within) {
    box = opts.within.split(",").map(Number);
    if (box.length !== 4 || box.some((n) => !Number.isFinite(n)))
      return { error: `'within' must be minX,minY,maxX,maxY in microns, not '${opts.within}'` };
  }
  const brd = await loadBoardLayout(filePath, readOnce(context.parser.files));
  if (typeof brd === "string") return { error: brd };

  const items = allItems(brd.layout).filter((it) => {
    if (!v.regex.test(it.layer) || (opts.refdes && it.refdes !== opts.refdes)) return false;
    if (!box) return true;
    const e = extentOf(it);
    return (
      Boolean(e) && e!.maxX >= box[0] && e!.minX <= box[2] && e!.maxY >= box[1] && e!.minY <= box[3]
    );
  });
  if (!items.length)
    return {
      error: `No items on layers matching '${pattern}'${opts.refdes ? ` drawn by ${opts.refdes}` : ""}${box ? " in that area" : ""}. get_board_overview lists the layers that hold items.`,
    };

  const byLayer = new Map<string, LayerSummary>();
  for (const it of items) {
    const s = byLayer.get(it.layer) ?? byLayer.set(it.layer, { layer: it.layer }).get(it.layer)!;
    s[KIND_KEY[it.kind]] = (s[KIND_KEY[it.kind]] ?? 0) + 1;
    if (it.area) s.filledArea = (s.filledArea ?? 0) + it.area;
    const e = extentOf(it);
    if (e)
      s.extent = s.extent
        ? {
            minX: Math.min(s.extent.minX, e.minX),
            minY: Math.min(s.extent.minY, e.minY),
            maxX: Math.max(s.extent.maxX, e.maxX),
            maxY: Math.max(s.extent.maxY, e.maxY),
          }
        : e;
  }
  const layers = [...byLayer.values()].sort((a, b) => a.layer.localeCompare(b.layer));
  for (const s of layers) if (s.filledArea) s.filledArea = Math.round(s.filledArea * 1e4) / 1e4;

  const result: LayerQueryResult = {
    fileName: path.basename(filePath),
    units: "MICRON",
    itemCount: items.length,
    layers,
  };
  if (opts.detail === "full") {
    const capped = capRowsStratified(items, MAX_COORD_ROWS, (it) => it.layer);
    // a pour can hold thousands of vertices: past the budget an item keeps its extent instead
    result.items = capped.rows.map((it) => {
      const points = it.contours?.reduce((n, c) => n + c.points.length, 0) ?? 0;
      if (points <= MAX_ITEM_POINTS) return it;
      result.truncated = true;
      const { contours: _, ...rest } = it;
      return { ...rest, extent: extentOf(it), pointCount: points };
    });
    if (capped.truncated) result.truncated = true;
  }
  return result;
};
