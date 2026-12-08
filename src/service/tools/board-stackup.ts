/**
 * get_board_stackup: a board's layers from top to bottom, with thickness,
 * material and dielectric properties where the file states them.
 */

import path from "node:path";
import { readOnce, readText } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { readBrdConstraints, readBrdInfo } from "../../boards/allegro/brd.js";
import { extractMicronFactor, validateFile } from "../../boards/ipc2581/shared.js";
import {
  alignedBuffer,
  isBoardFile,
  loadBoardLayout,
  pcbDocNotYetRead,
} from "../../boards/load.js";
import { allegroStackup, ipc2581Stackup } from "../../boards/stackup.js";
import type { BoardStackupResult } from "../../boards/types.js";
import type { ServiceContext } from "../context.js";

export const queryStackup = async (
  board: string,
  context: ServiceContext
): Promise<BoardStackupResult | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  const pending = pcbDocNotYetRead(filePath, "Layer stack properties");
  if (pending) return pending;
  const files = readOnce(context.parser.files);
  const fileName = path.basename(filePath);

  if (isBoardFile(filePath)) {
    const loaded = await loadBoardLayout(filePath, files);
    if (typeof loaded === "string") return { error: loaded };
    const buf = alignedBuffer(await files.readFile(filePath));
    const info = readBrdInfo(buf);
    const constraints = typeof info === "object" ? readBrdConstraints(buf, info) : undefined;
    const crossSection = typeof constraints === "object" ? constraints.BrdStackup?.[0] : undefined;
    const layers = allegroStackup(crossSection, loaded.layout.copperLayers);
    const total = layers.every((l) => l.thickness !== undefined)
      ? Number(layers.reduce((sum, l) => sum + l.thickness!, 0).toFixed(2))
      : undefined;
    return {
      fileName,
      allegroVersion: loaded.version,
      units: "MICRON",
      layers,
      ...(total !== undefined ? { totalThickness: total } : {}),
    };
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
