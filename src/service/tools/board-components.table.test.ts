/**
 * Replays the golden table in docs/decision-tables/list-board-components against
 * listComponents, one test per cell, on a two-part Universal Board.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cellName, readTable } from "../../../test/helpers/decision-table.js";
import { serializeUniversalBoard, type UniversalBoard } from "../../boards/universal-board.js";
import { serviceContextFromEnvironment } from "../context.js";
import { listComponents } from "./board-components.js";

const TABLES = path.resolve(__dirname, "../../../docs/decision-tables/list-board-components");
const context = serviceContextFromEnvironment();
const dir = mkdtempSync(path.join(tmpdir(), "list-board-components-"));

const write = (name: string, board: UniversalBoard): string => {
  const file = path.join(dir, `${name}.board.json`);
  writeFileSync(file, serializeUniversalBoard(board, { generatedAt: new Date(0) }));
  return file;
};

const layers: UniversalBoard["layers"] = [
  { name: "TOP", type: "copper", opposite: "BOTTOM" },
  { name: "BOTTOM", type: "copper", opposite: "TOP" },
];
const BOARDS = {
  placed: write("placed", {
    layers,
    nets: {},
    components: {
      C1: { footprint: "C", layer: "TOP", x: 1000, y: 1000, rotation: 0, properties: { V: "1" } },
      C2: { footprint: "C", layer: "BOTTOM", x: 3000, y: 1000, rotation: 0 },
    },
    footprints: { C: { pads: [{ pin: "1", x: 0, y: 0, padstack: "P" }] } },
    padstacks: { P: { pads: { TOP: { shape: "circle", width: 500 } } } },
  }),
  no_component: write("empty", { layers, nets: {}, components: {} }),
};
const PATTERNS = { none: undefined, matches: "^C", matches_nothing: "^Q", invalid: "(" };
const WITHIN = {
  none: undefined,
  overlaps: "0,0,4000,2000",
  empty_area: "10000,10000,20000,20000",
  malformed: "1,2,3",
};

describe("golden table: list-board-components filters", () => {
  for (const row of readTable(TABLES, "filters")) {
    it(cellName(row, ["board", "pattern", "side", "within", "detail"]), async () => {
      const result = await listComponents(
        BOARDS[row.board as keyof typeof BOARDS],
        {
          pattern: PATTERNS[row.pattern as keyof typeof PATTERNS],
          side: row.side === "none" ? undefined : (row.side as "top" | "bottom"),
          within: WITHIN[row.within as keyof typeof WITHIN],
          detail: row.detail as "summary" | "full",
        },
        context
      );
      // the parts the cell's filters admit
      const expected = ["C1", "C2"].filter((r) =>
        row.side === "top" ? r === "C1" : row.side === "bottom" ? r === "C2" : true
      );
      switch (row.outcome) {
        case "refused: invalid pattern":
          expect(result).toEqual({ error: "Invalid regex pattern: '('" });
          break;
        case "refused: malformed within":
          expect(result).toEqual({
            error: "'within' must be minX,minY,maxX,maxY in micrometres, not '1,2,3'",
          });
          break;
        case "empty list with a note":
          expect(result).toEqual({
            componentCount: 0,
            matchCount: 0,
            layers: {},
            components: [],
            notes: ["The board places no component."],
          });
          break;
        case "no match, matchCount 0":
          expect(result).toEqual({ componentCount: 2, matchCount: 0, layers: {}, components: [] });
          break;
        case "lists matches":
        case "lists matches with properties": {
          if ("error" in result) throw new Error(result.error);
          expect(result.matchCount).toBe(expected.length);
          expect(result.components.map((c) => c.refdes)).toEqual(expected);
          const full = row.outcome === "lists matches with properties";
          expect(result.components.find((c) => c.refdes === "C1")?.properties).toEqual(
            full && expected.includes("C1") ? { V: "1" } : undefined
          );
          break;
        }
        default:
          throw new Error(`no test for outcome '${row.outcome}'`);
      }
    });
  }
});
