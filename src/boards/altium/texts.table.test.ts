/**
 * Replays the golden decision table in docs/decision-tables/altium-texts against
 * `textStated`, one test per cell, so the table and the code cannot drift.
 */
import path from "path";
import { describe, expect, it } from "vitest";
import { cellName, readTable } from "../../../test/helpers/decision-table.js";
import { textStated } from "./document.js";

const TABLES = path.resolve(__dirname, "../../../docs/decision-tables/altium-texts");
const STRINGS: Record<string, string> = {
  empty: "  ",
  literal: "R12",
  "designator-name": ".Designator",
  "other-name": ".Layer_Name",
};

describe("golden table: texts", () => {
  const dims = ["string", "flag", "switch", "drawn", "frame", "inverted", "designator"];
  for (const row of readTable(TABLES, "texts")) {
    it(cellName(row, dims), () => {
      const stated = textStated(
        {
          text: STRINGS[row.string],
          height: 600000,
          designator: row.flag === "designator",
          comment: row.flag === "comment",
          kind: row.drawn === "truetype" ? 1 : 0,
          strokeFont: row.drawn === "other-stroke" ? 2 : 1,
          framed: row.frame === "framed",
          inverted: row.inverted === "yes",
        },
        row.switch === "on",
        row.designator === "known" ? "U7" : undefined
      );
      const lines = stated?.strokes ? "with lines" : "without lines";
      const outcome = !stated
        ? "nothing"
        : stated.leftOut
          ? "the name as stored, without lines, counted as a special string"
          : `the ${stated.text === "U7" ? "designator" : "string"}, ${lines}`;
      expect(outcome).toBe(row.outcome);
    });
  }
});
