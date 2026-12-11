/**
 * The export's round trip, on every fixture board and ODB++ job: the written
 * `.board.json` reads back as the same document, and answers every board tool as its
 * source does. It is a file of its own so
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

/** A value as JSON text with every object's keys in order, so two equal documents give equal text. */
const sorted = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v
  );

describe("a board exported and read back", () => {
  const exports = mkdtempSync(path.join(tmpdir(), "round-trip-"));
  it.each([...boards, ...jobs].map((b, i) => [path.basename(b), b, i] as const))(
    "%s: exported and read back, the document is the same and every tool answers byte for byte the same",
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
      // Every source answer, then every export answer: the loader keeps one board, so
      // taking them in turns parsed both files again for each call. A picture is drawn
      // from the document alone, so the same document stands for the same picture.
      const asked = (await calls(board)).filter(([tool]) => tool !== "render_board");
      const document = async (file: string) => {
        const loaded = await loadBoard(file, nodeFileReader);
        if (typeof loaded === "string") throw new Error(loaded);
        return sorted(loaded.board);
      };
      const sourceDocument = await document(board);
      const fromSource: string[] = [];
      for (const [tool, args] of asked) fromSource.push(await answer(board, tool, args));
      expect((await document(output)) === sourceDocument, "the document").toBe(true);
      for (const [i, [tool, args]] of asked.entries())
        expect(
          (await answer(output, tool, args)) === fromSource[i],
          `${tool} ${JSON.stringify(args)}`
        ).toBe(true);
      rmSync(output);
    },
    300_000
  );
});
