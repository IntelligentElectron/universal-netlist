/**
 * Replays the golden decision table in docs/decision-tables/altium-plane-holes against
 * `holeOnPlane`, one test per cell, so the table and the code cannot drift.
 */
import path from "path";
import { describe, expect, it } from "vitest";
import { cellName, readTable } from "../../../test/helpers/decision-table.js";
import { holeOnPlane } from "./document.js";
import type { PlaneConnection } from "./primitives.js";

const TABLES = path.resolve(__dirname, "../../../docs/decision-tables/altium-plane-holes");

// lengths in the file's units, 10,000 to the mil: a 16 mil hole and the NFC-WISP board's values
const HOLE = 160000;
const VALUES: PlaneConnection = {
  style: 1,
  conductorWidth: 80000,
  entries: 4,
  airGap: 100000,
  expansion: 100000,
  clearance: 120000,
};
const STYLES: Record<string, number> = { "not-connected": 0, relief: 1, direct: 2 };

describe("golden table: plane-holes", () => {
  const dims = ["hole", "record", "style", "relief", "net"];
  for (const row of readTable(TABLES, "plane-holes").filter((r) => r.outcome !== "n/a")) {
    it(cellName(row, dims), () => {
      const plane =
        row.record === "too-short"
          ? undefined
          : {
              ...VALUES,
              style: STYLES[row.style],
              entries: row.relief === "four-spokes" ? 4 : 2,
            };
      const stated = holeOnPlane(
        row.hole === "none" ? 0 : HOLE,
        row.hole !== "slot-or-square",
        plane,
        row.net === "on-a-net"
      );
      const figures = [stated.antipad && "antipad", stated.thermal && "thermal"]
        .filter(Boolean)
        .join(" and ");
      const counted = { planeHoles: "a plane hole", planeConnections: "a plane connection" };
      const outcome =
        (figures || "nothing") + (stated.leftOut ? `, counted as ${counted[stated.leftOut]}` : "");
      expect(outcome).toBe(row.outcome);
      // the antipad is the hole and twice the clearance, in micrometres
      if (stated.antipad) expect(stated.antipad).toEqual({ shape: "circle", width: 1016 });
    });
  }
});
