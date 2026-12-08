/**
 * query_board_footprint: footprint and padstack definitions by name pattern.
 */

import path from "node:path";
import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { isBoardFile, loadBoardLayout, pcbDocNotYetRead } from "../../boards/load.js";
import type { ServiceContext } from "../context.js";
import type { BoardFootprint, BoardPadstack } from "../../boards/model.js";
import {
  capDetailRows,
  MAX_COORD_ROWS,
  validatePattern,
  type Detail,
} from "../../boards/detail.js";

const MAX_DEFINITIONS = 50;
const MAX_REFDES = 50;

type FootprintRow = Omit<BoardFootprint, "items" | "pins"> & {
  pinCount: number;
  padstacks: string[];
  pins?: BoardFootprint["pins"];
  items?: BoardFootprint["items"];
};
type PadstackRow = Omit<BoardPadstack, "layers"> & {
  // consecutive conductors with the same figures are merged: "LAYER_2..LAYER_13"
  layers: Array<BoardPadstack["layers"][number] & { layer: string }>;
};

export interface FootprintQueryResult {
  fileName: string;
  units: "MICRON";
  footprints: FootprintRow[];
  padstacks: PadstackRow[];
  truncated?: boolean;
}

const mergeLayers = (layers: BoardPadstack["layers"]) => {
  const out: PadstackRow["layers"] = [];
  let key = "";
  for (const l of layers) {
    const { layer, ...figures } = l;
    const k = JSON.stringify(figures);
    const last = out[out.length - 1];
    if (last && k === key) last.layer = `${last.layer.split("..")[0]}..${layer}`;
    else out.push({ ...l });
    key = k;
  }
  return out;
};

export const queryFootprint = async (
  board: string,
  pattern: string,
  detail: Detail,
  context: ServiceContext
): Promise<FootprintQueryResult | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  const pending = pcbDocNotYetRead(filePath, "Footprints and padstacks");
  if (pending) return pending;
  if (!isBoardFile(filePath))
    return {
      error:
        "query_board_footprint reads Allegro .brd files; for IPC-2581 use query_board_component",
    };
  const v = validatePattern(pattern);
  if ("error" in v) return v;
  const brd = await loadBoardLayout(filePath, readOnce(context.parser.files));
  if (typeof brd === "string") return { error: brd };

  const fps = brd.layout.footprints.filter((f) => v.regex.test(f.name));
  const pss = brd.layout.padstacks.filter((p) => v.regex.test(p.name));
  if (!fps.length && !pss.length)
    return {
      error: `No footprint or padstack named like '${pattern}'. query_board_component gives a component's footprint (packageRef).`,
    };
  let truncated = fps.length > MAX_DEFINITIONS || pss.length > MAX_DEFINITIONS;
  const footprints = fps.slice(0, MAX_DEFINITIONS).map(({ items, pins, refdes, ...f }) => {
    const row: FootprintRow = {
      ...f,
      refdes: refdes.slice(0, MAX_REFDES),
      pinCount: pins.length,
      padstacks: [...new Set(pins.flatMap((p) => p.padstack ?? []))].sort(),
    };
    if (refdes.length > MAX_REFDES) truncated = true;
    if (detail === "full") {
      const p = capDetailRows(pins, MAX_COORD_ROWS);
      const i = capDetailRows(items, MAX_COORD_ROWS);
      row.pins = p.rows;
      row.items = i.rows;
      if (p.truncated || i.truncated) truncated = true;
    }
    return row;
  });
  const padstacks = pss
    .slice(0, MAX_DEFINITIONS)
    .map((p) => ({ ...p, layers: mergeLayers(p.layers) }));
  return {
    fileName: path.basename(filePath),
    units: "MICRON",
    footprints,
    padstacks,
    ...(truncated ? { truncated } : {}),
  };
};
