/**
 * render_board on the command line: the MCP tool's arguments plus --output,
 * writing the PNG to a file instead of returning it inline.
 */

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { RENDER_BOARD_DESCRIPTION } from "../descriptions.js";
import { renderBoard } from "../service/tools/render-board.js";
import { defineTool, READ_ONLY, RENDER_BOARD_ARGUMENTS, toolArguments } from "../tools/index.js";
import { resolvePath } from "../paths.js";
import { errorMessage } from "../file-errors.js";
import { fileNameOf } from "./render-page.js";

export const renderBoardCliTool = defineTool({
  name: "render_board",
  title: "Render board",
  description: `${RENDER_BOARD_DESCRIPTION} On the command line the PNG is written to --output.`,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    ...RENDER_BOARD_ARGUMENTS,
    output: z
      .string()
      .optional()
      .describe("PNG path to write. Default: <board name>.png in the working directory"),
  }),
  run: async ({ board, focus, side, layers, output }, context) => {
    const result = await renderBoard(board, { focus, side, layers }, context);
    if ("error" in result) return result;
    const { image, ...rest } = result;
    const file = path.resolve(
      output ? resolvePath(output, context.root) : fileNameOf(path.parse(result.board).name)
    );
    try {
      await writeFile(file, Buffer.from(image.data, "base64"));
    } catch (error) {
      return { error: errorMessage(error, file, "write") };
    }
    return { ...rest, output: file };
  },
});
