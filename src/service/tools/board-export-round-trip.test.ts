/**
 * The export's round trip, on every fixture board and ODB++ job: the written
 * `.board.json` answers every board tool as its source does. It is a file of its own so
 * that it runs beside `board-results.test.ts`; together they are the longest tests.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { boards, calls, jobs } from "../../../test/helpers/board-tool-calls.js";
import { loadBoard } from "../../boards/load.js";
import { exportBoardTool } from "../../cli/export-board.js";
import { nodeFileReader } from "../../parsers/context.js";
import { callTool } from "../../tools/index.js";
import { serviceContextFromEnvironment } from "../context.js";

describe("a board exported and read back", () => {
  const exports = mkdtempSync(path.join(tmpdir(), "round-trip-"));
  it.each([...boards, ...jobs].map((b, i) => [path.basename(b), b, i] as const))(
    "%s: exported and read back, every tool answers byte for byte the same",
    async (_, board, i) => {
      const output = path.join(exports, `${i}.board.json`);
      const written = await exportBoardTool.run({ board, output }, serviceContextFromEnvironment());
      // a file the loader refuses is not exported
      if ("error" in written) {
        expect(typeof (await loadBoard(board, nodeFileReader))).toBe("string");
        return;
      }
      /** A result as its JSON text, with the board's own path set aside. */
      const answer = async (file: string, tool: string, args: Record<string, unknown>) =>
        JSON.stringify(await callTool(tool, { board: file, ...args }))
          .split(JSON.stringify(file).slice(1, -1))
          .join("<board>");
      for (const [tool, args] of await calls(board)) {
        const fromSource = await answer(board, tool, args);
        const fromExport = await answer(output, tool, args);
        expect(fromExport === fromSource, `${tool} ${JSON.stringify(args)}`).toBe(true);
      }
      rmSync(output);
    },
    300_000
  );
});
