/**
 * get_board_stackup: a board's layers from top to bottom, with thickness,
 * material and dielectric properties where the file states them.
 */

import path from "node:path";
import { readOnce, readText } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { extractMicronFactor, validateFile } from "../../boards/ipc2581/shared.js";
import { isBoardFile, loadBoard, pcbDocNotYetRead } from "../../boards/load.js";
import { clean } from "../../boards/placement.js";
import { ipc2581Stackup } from "../../boards/stackup.js";
import type { BoardLayer, UniversalBoard } from "../../boards/universal-board.js";
import type { BoardStackupResult } from "../../boards/types.js";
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
  // the stack comes first in the layer list: it ends at the last layer that is part of it
  const layers = board.layers.slice(0, board.layers.findLastIndex(isPhysical) + 1);
  return {
    layers,
    ...(layers.length && layers.every((l) => l.thickness !== undefined)
      ? { totalThickness: clean(layers.reduce((sum, l) => sum + l.thickness!, 0)) }
      : {}),
  };
};

export const queryStackup = async (
  board: string,
  context: ServiceContext
): Promise<BoardStackup | BoardStackupResult | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  const pending = pcbDocNotYetRead(filePath, "Layer stack properties");
  if (pending) return pending;
  const files = readOnce(context.parser.files);
  const fileName = path.basename(filePath);

  if (isBoardFile(filePath)) {
    const loaded = await loadBoard(filePath, files);
    return typeof loaded === "string" ? { error: loaded } : stackupOf(loaded.board);
  }

  const err = await validateFile(files, filePath);
  if (err) return err;
  const text = await readText(files, filePath);
  const revision = text.match(/<IPC-2581\b[^>]*?\srevision\s*=\s*"([^"]*)"/)?.[1];
  const stackup = ipc2581Stackup(text, await extractMicronFactor(files, filePath));
  return {
    fileName,
    ...(revision !== undefined ? { ipc2581Revision: revision } : {}),
    units: "MICRON",
    layers: stackup?.layers ?? [],
    ...(stackup?.totalThickness !== undefined ? { totalThickness: stackup.totalThickness } : {}),
  };
};
