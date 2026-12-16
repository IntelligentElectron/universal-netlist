/**
 * Replays the golden decision table in docs/decision-tables/dangling-track against
 * `joinedEnds`, one test per cell, so the table and the code cannot drift.
 */
import path from "path";
import { describe, expect, it } from "vitest";
import { cellName, readTable } from "../../../test/helpers/decision-table.js";
import { joinedEnds } from "./board-drc.js";

const TABLES = path.resolve(__dirname, "../../../docs/decision-tables/dangling-track");
const OUTCOME = new Map([
  ["true,true", "joins both"],
  ["true,false", "joins start"],
  ["false,true", "joins end"],
  ["false,false", "joins neither"],
]);

describe("golden table: dangling-track ends", () => {
  for (const row of readTable(TABLES, "ends")) {
    it(cellName(row, ["copper", "reaches", "board", "nearer"]), () => {
      const joined = joinedEnds(
        row.copper === "track",
        row.reaches === "start" || row.reaches === "both",
        row.reaches === "end" || row.reaches === "both",
        row.board === "kicad",
        row.nearer === "start"
      );
      expect(OUTCOME.get(String(joined))).toBe(row.outcome);
    });
  }
});
