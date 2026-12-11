/**
 * Replays the golden decision table in docs/decision-tables/board-distance against
 * `measureDistance`, one test per cell, so the table and the code cannot drift.
 */
import path from "path";
import { describe, expect, it } from "vitest";
import { outcomeOf } from "../../../test/helpers/board-distance-sample.js";
import { cellName, readTable } from "../../../test/helpers/decision-table.js";

const TABLES = path.resolve(__dirname, "../../../docs/decision-tables/board-distance");

describe("golden table: board-distance forms", () => {
  for (const row of readTable(TABLES, "forms")) {
    it(cellName(row, ["from", "to", "copper_layer"]), () => {
      expect(outcomeOf(row.from, row.to, row.copper_layer)).toBe(row.outcome);
    });
  }
});
