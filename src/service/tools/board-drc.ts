/**
 * get_board_drc: the DRC markers a board holds and the state of each check.
 */

import path from "node:path";
import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { isBoardFile, loadBoardLayout, pcbDocNotYetRead } from "../../boards/load.js";
import type { BoardDrcMarker } from "../../boards/model.js";
import {
  capRowsStratified,
  MAX_COORD_ROWS,
  validatePattern,
  type Detail,
} from "../../boards/detail.js";
import type { ServiceContext } from "../context.js";

export interface DrcQueryResult {
  fileName: string;
  units: "MICRON";
  markerCount: number;
  /** marker count by check, most first */
  byCheck: Array<{ check: string; count: number }>;
  /** how many DRC checks the board has on, off and in batch mode */
  checkStates: { on: number; off: number; batch: number };
  markers?: BoardDrcMarker[]; // detail="full", capped
  checksOn?: string[]; // detail="full"
  truncated?: boolean;
}

export const queryDrc = async (
  board: string,
  check: string | undefined,
  detail: Detail,
  context: ServiceContext
): Promise<DrcQueryResult | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  const pending = pcbDocNotYetRead(filePath, "DRC violations");
  if (pending) return pending;
  if (!isBoardFile(filePath)) return { error: "get_board_drc reads Allegro .brd files" };
  let regex: RegExp | undefined;
  if (check) {
    const v = validatePattern(check);
    if ("error" in v) return v;
    regex = v.regex;
  }
  const brd = await loadBoardLayout(filePath, readOnce(context.parser.files));
  if (typeof brd === "string") return { error: brd };
  const { markers, checks } = brd.layout.drc;
  const matched = regex ? markers.filter((m) => regex.test(m.check)) : markers;
  const counts = new Map<string, number>();
  for (const m of matched) counts.set(m.check, (counts.get(m.check) ?? 0) + 1);
  const states = { on: 0, off: 0, batch: 0 };
  for (const s of Object.values(checks)) states[s]++;
  const result: DrcQueryResult = {
    fileName: path.basename(filePath),
    units: "MICRON",
    markerCount: matched.length,
    byCheck: [...counts]
      .map(([c, count]) => ({ check: c, count }))
      .sort((a, b) => b.count - a.count),
    checkStates: states,
  };
  if (detail === "full") {
    const capped = capRowsStratified(matched, MAX_COORD_ROWS, (m) => m.check);
    result.markers = capped.rows;
    if (capped.truncated) result.truncated = true;
    result.checksOn = Object.entries(checks)
      .filter(([c, s]) => s !== "off" && (!regex || regex.test(c)))
      .map(([c]) => c)
      .sort();
  }
  return result;
};
