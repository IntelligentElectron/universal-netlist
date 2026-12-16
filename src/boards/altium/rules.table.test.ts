/**
 * Replays the golden decision table in docs/decision-tables/altium-rules against
 * `readRules`, one test per cell, so the table and the code cannot drift.
 */
import path from "path";
import { describe, expect, it } from "vitest";
import { cellName, readTable } from "../../../test/helpers/decision-table.js";
import { readLayers } from "./document.js";
import { readRules } from "./rules.js";

const TABLES = path.resolve(__dirname, "../../../docs/decision-tables/altium-rules");

// a two-layer board with one net class, one pair and the nets they name
const LAYERS = readLayers({
  LAYER1NAME: "Top Layer",
  LAYER1NEXT: "32",
  LAYER32NAME: "Bottom Layer",
  LAYER32NEXT: "0",
});
const NETS = new Set(["A", "B", "D_P", "D_N"]);
const CLASSES = [{ NAME: "BUS", KIND: "0", SUPERCLASS: "FALSE", M0: "A", M1: "B" }];
const PAIRS = [{ NAME: "D", POSITIVENETNAME: "D_P", NEGATIVENETNAME: "D_N" }];
const SCOPES: Record<string, string> = {
  all: "All",
  names: "InNetClass('BUS') or InNet('D_P') Or (InDifferentialPair ('D'))",
  "names-absent": "InNetClass('GONE') or InNet('GONE')",
  query: "InNetClass('BUS') and OnTopLayer",
};
const VALUES: Record<string, Record<string, string>> = {
  Width: { MINLIMIT: "4mil", MAXLIMIT: "20mil", PREFEREDWIDTH: "10mil" },
  Clearance: { GAP: "6mil" },
  DiffPairsRouting: {
    MOSTFREQGAP: "5mil",
    TOPLAYER_PREFWIDTH: "4mil",
    BOTTOMLAYER_PREFWIDTH: "6mil",
  },
  Length: { MINLIMIT: "100mil", MAXLIMIT: "2000mil" },
  MatchedLengths: { TOLERANCE: "20mil" },
};

describe("golden table: rules", () => {
  const dims = ["kind", "scope", "other", "value"];
  for (const row of readTable(TABLES, "rules").filter((r) => r.outcome !== "n/a")) {
    it(cellName(row, dims), () => {
      const read = readRules(
        [
          {
            RULEKIND: row.kind,
            NAME: "Rule",
            ENABLED: "TRUE",
            PRIORITY: "1",
            SCOPE1EXPRESSION: SCOPES[row.scope],
            SCOPE2EXPRESSION: row.other === "all" ? "All" : "IsVia",
            ...VALUES[row.kind],
            ...(row.value === "delay" ? { USEDELAYUNITS: "TRUE" } : {}),
          },
        ],
        CLASSES,
        PAIRS,
        NETS,
        LAYERS
      );
      const rules = read.rules!;
      const named =
        rules.nets !== undefined &&
        Object.keys(rules.netClasses!.BUS).length > 1 &&
        Object.keys(rules.diffPairs!.D).length > 2;
      const outcome = read.unstated.length
        ? "not stated"
        : read.dangling.length
          ? "governs nothing"
          : rules.matchGroups
            ? "match group"
            : rules.defaults
              ? "defaults"
              : named
                ? "named"
                : "nothing";
      expect(outcome).toBe(row.outcome);
      // the class and the pair are stated whatever the rules say
      expect(rules.netClasses!.BUS.nets).toEqual(["A", "B"]);
      expect(rules.diffPairs!.D).toMatchObject({ positive: "D_P", negative: "D_N" });
      if (outcome === "match group")
        expect(rules.matchGroups).toEqual({
          Rule: { nets: ["A", "B", "D_P", "D_N"], tolerance: 508 },
        });
    });
  }

  it("gives a value to a target from the rule with the lowest priority number", () => {
    const rule = (PRIORITY: string, PREFEREDWIDTH: string) => ({
      RULEKIND: "Width",
      ENABLED: "TRUE",
      SCOPE1EXPRESSION: "All",
      PRIORITY,
      PREFEREDWIDTH,
    });
    const read = readRules([rule("2", "10mil"), rule("1", "8mil")], [], [], NETS, LAYERS);
    expect(read.rules?.defaults).toEqual({ trackWidth: 203.2 });
  });

  it("states a value by layer where the layers differ", () => {
    const read = readRules(
      [{ RULEKIND: "DiffPairsRouting", SCOPE1EXPRESSION: "All", ...VALUES.DiffPairsRouting }],
      [],
      [],
      NETS,
      LAYERS
    );
    expect(read.rules?.defaults).toEqual({
      diffPairGap: 127,
      diffPairWidth: { "Top Layer": 101.6, "Bottom Layer": 152.4 },
    });
  });
});
