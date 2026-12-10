/**
 * export_board: write a board as Universal Board JSON (docs/schemas/universal-board.md).
 *
 *   universal-netlist export_board board.brd
 *   universal-netlist export_board MyBoard.kicad_pcb --output out/board.board.json
 *
 * A tool of the command line only, as export_schematic is: it has a tool's shape, so the
 * command line parses its flags, prints its help and its JSON result and sets its exit
 * code as for a registry tool, and the MCP server never offers it.
 *
 * The board is loaded as every board tool loads it, by `loadBoard`, and the file records
 * where it came from and what its source holds that the document does not state.
 */

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { boardName } from "../boards/discovery.js";
import { loadBoard } from "../boards/load.js";
import { isUniversalBoardFile, serializeUniversalBoard } from "../boards/universal-board.js";
import { resolvePath } from "../paths.js";
import { BOARD, WRITES_TO_DISK, defineTool, toolArguments } from "../tools/index.js";
import type { ErrorResult } from "../types.js";
import { errorMessage } from "../file-errors.js";

export const EXPORT_BOARD_DESCRIPTION =
  "Write a board as a Universal Board JSON file (.board.json), for a program that " +
  "post-processes the whole board outside universal-netlist. To answer a question about a " +
  "board, use the board tools instead: they read the board directly and return only what was " +
  "asked. The file holds the layers, nets, components, footprints, padstacks, copper, drawings " +
  "and rules, with lengths in micrometres. The written file is itself a board every board tool " +
  "reads. Command line only; the MCP server does not offer it.";

/** What export_board returns: the board it read and where it wrote. */
export interface ExportBoardResult {
  board: string;
  /** The absolute path of the written `.board.json` file. */
  output: string;
}

export const exportBoardTool = defineTool({
  name: "export_board",
  title: "Export board as Universal Board JSON",
  description: EXPORT_BOARD_DESCRIPTION,
  annotations: WRITES_TO_DISK,
  inputSchema: toolArguments({
    board: BOARD,
    output: z
      .string()
      .refine(isUniversalBoardFile, "Universal Board output paths must end in .board.json")
      .optional()
      .describe(
        "Output path, ending in .board.json. Default: <board name>.board.json in the working directory"
      ),
  }),
  run: async (args, context): Promise<ExportBoardResult | ErrorResult> => {
    const boardPath = resolvePath(args.board, context.root);
    const loaded = await loadBoard(boardPath, context.parser.files);
    if (typeof loaded === "string") return { error: loaded };
    const output = resolve(args.output ?? `${boardName(boardPath)}.board.json`);
    const notes = {
      ...(loaded.note ? { board: loaded.note } : {}),
      ...(loaded.rulesNote ? { rules: loaded.rulesNote } : {}),
    };
    let text: string;
    try {
      // shortcut: the document is one string, which a JavaScript engine caps near 500 MB
      // (the largest fixture board is 77 MB); write it key by key if a board reaches that.
      text = serializeUniversalBoard(loaded.board, {
        origin: loaded.origin,
        ...(Object.keys(notes).length ? { notes } : {}),
      });
    } catch (error) {
      // a document the schema refuses, or one too large to write, is not written
      const why = error instanceof Error ? error.message : String(error);
      return { error: `'${boardPath}' cannot be written as a Universal Board: ${why}` };
    }
    try {
      writeFileSync(output, text);
    } catch (error) {
      return { error: errorMessage(error, output, "write") };
    }
    return { board: boardPath, output };
  },
});
