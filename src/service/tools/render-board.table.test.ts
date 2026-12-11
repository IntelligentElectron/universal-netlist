/**
 * Replays the golden decision table in docs/decision-tables/render-board against
 * `planBoard`, one test per cell, so the table and the code cannot drift.
 */
import path from "path";
import { describe, expect, it } from "vitest";
import { cellName, readTable } from "../../../test/helpers/decision-table.js";
import { sampleBoard } from "../../../test/helpers/render-board-sample.js";
import { planBoard } from "./render-board.js";

const TABLES = path.resolve(__dirname, "../../../docs/decision-tables/render-board");

const FOCUS: Record<string, string[] | undefined> = {
  none: undefined,
  "top-parts": ["T1", "T2"],
  "bottom-parts": ["B1"],
  "tied-parts": ["T1", "B1"],
  nets: ["N1"],
  "parts-and-nets": ["T2", "N1"],
  unknown: ["T1", "NOPE"],
};
const LAYERS: Record<string, string[] | undefined> = {
  omitted: undefined,
  named: ["TOP", "BOTTOM"],
  unknown: ["TOP", "L9"],
  negative: ["PLANE"],
};

describe("golden table: render-board view", () => {
  const board = sampleBoard();
  for (const row of readTable(TABLES, "view")) {
    it(cellName(row, ["focus", "side", "layers"]), () => {
      const plan = planBoard(board, {
        focus: FOCUS[row.focus],
        side: row.side === "omitted" ? undefined : (row.side as "top" | "bottom"),
        layers: LAYERS[row.layers],
      });
      let outcome: string;
      if ("error" in plan)
        outcome =
          /focus|component/.test(plan.error) && plan.error.includes("NOPE")
            ? "refused: focus"
            : "refused: layers";
      else {
        const named = LAYERS[row.layers];
        const layers = named
          ? plan.layers.join() === named.join() && !plan.faded && "as named"
          : plan.layers.join() === "TOP,BOTTOM" &&
            plan.faded === (plan.side === "top" ? "BOTTOM" : "TOP") &&
            "far outer faded";
        const whole = plan.area.minX === -1000 && plan.area.maxX === 41000;
        outcome = `${plan.side}; ${layers}; ${whole ? "whole board" : "focus"}; ${plan.otherSide.length ? "otherSide" : "no otherSide"}`;
      }
      expect(outcome).toBe(row.outcome);
    });
  }
});
