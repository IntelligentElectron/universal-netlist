/**
 * get_board_stackup: a board's layers from top to bottom, with thickness,
 * material and dielectric properties where the file states them.
 */

import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { loadBoard } from "../../boards/load.js";
import { clean } from "../../boards/placement.js";
import type { BoardLayer, UniversalBoard } from "../../boards/universal-board.js";
import type { ServiceContext } from "../context.js";

/** What get_board_stackup returns for a board read as a Universal Board document. */
export interface BoardStackup {
  /** The board's physical layers from top to bottom, as the document states them. */
  layers: BoardLayer[];
  /** The sum of the layers' thicknesses, when every one states its thickness. */
  totalThickness?: number;
}

const isPhysical = (layer: BoardLayer): boolean =>
  layer.thickness !== undefined || layer.type === "copper" || layer.type === "dielectric";

const stackupOf = (board: UniversalBoard): BoardStackup => {
  // the stack comes first in the layer list: it runs from the first layer that is part of it
  // to the last, so a paste or overlay layer listed outside the masks is left to the overview
  const first = Math.max(board.layers.findIndex(isPhysical), 0);
  const layers = board.layers.slice(first, board.layers.findLastIndex(isPhysical) + 1);
  return {
    layers,
    // copper sheets with nothing between them are not the whole stack: their sum is no board thickness
    ...(layers.length &&
    layers.every((l) => l.thickness !== undefined) &&
    (layers.length === 1 || layers.some((l) => l.type === "dielectric"))
      ? { totalThickness: clean(layers.reduce((sum, l) => sum + l.thickness!, 0)) }
      : {}),
  };
};

export const queryStackup = async (
  board: string,
  context: ServiceContext
): Promise<BoardStackup | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  const loaded = await loadBoard(filePath, readOnce(context.parser.files));
  return typeof loaded === "string" ? { error: loaded } : stackupOf(loaded.board);
};
