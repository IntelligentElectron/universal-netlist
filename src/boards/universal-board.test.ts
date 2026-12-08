import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  parseUniversalBoard,
  serializeUniversalBoard,
  toUniversalBoardDocument,
  universalBoardJsonSchema,
  UniversalBoardError,
  type UniversalBoard,
} from "./universal-board.js";

const read = (file: string): string =>
  readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const demoText = read("test/universal/demo-board.board.json");
const demo = (): UniversalBoard => parseUniversalBoard(demoText, "demo");

/** The error a changed copy of the demo board is refused with. */
const refusal = (change: (board: UniversalBoard) => void): string => {
  const board = demo();
  change(board);
  try {
    toUniversalBoardDocument(board);
  } catch (error) {
    expect(error).toBeInstanceOf(UniversalBoardError);
    return (error as Error).message;
  }
  return "accepted";
};

describe("Universal Board document", () => {
  it("reads the demo board and writes it back unchanged", () => {
    const generatedAt = new Date(JSON.parse(demoText).metadata.generatedAt);
    expect(serializeUniversalBoard(demo(), { generatedAt })).toBe(demoText);
  });

  it("reads a one-pin net member written as a string", () => {
    const raw = JSON.parse(demoText);
    raw.nets.GND.C1 = "2";
    expect(parseUniversalBoard(JSON.stringify(raw)).nets.GND.C1).toEqual(["2"]);
  });

  it("matches the JSON Schema file the docs publish", () => {
    expect(JSON.parse(read("docs/schemas/universal-board.schema.json"))).toEqual(
      universalBoardJsonSchema()
    );
  });

  it("keeps a part that is in the net list and not placed", () => {
    // J1 is on GND in the demo board and has no placement.
    expect(demo().components.J1).toBeUndefined();
    expect(demo().nets.GND.J1).toEqual(["1"]);
  });

  it.each<[string, (board: UniversalBoard) => void, string]>([
    [
      "a layer listed twice",
      (b) => b.layers.push({ ...b.layers[0] }),
      "layer 'F.Mask' is listed twice",
    ],
    ["an unknown opposite", (b) => (b.layers[0].opposite = "X"), "layer 'F.Mask' names layer 'X'"],
    [
      "unconnected pads left out of a layer that is not copper",
      (b) => (b.layers[0].unconnectedPads = false),
      "layer 'F.Mask' states `unconnectedPads` and is not a copper layer",
    ],
    [
      "a component on an unknown layer",
      (b) => (b.components.C1.layer = "X"),
      "component 'C1' names layer 'X'",
    ],
    [
      "a component on a layer that is not copper",
      (b) => (b.components.C1.layer = "F.Mask"),
      "not a copper layer",
    ],
    ["an unknown footprint", (b) => (b.components.C1.footprint = "X"), "names footprint 'X'"],
    [
      "an unknown padstack in a footprint",
      (b) => (b.footprints!.C_0402.pads[0].padstack = "X"),
      "footprint 'C_0402' names padstack 'X'",
    ],
    [
      "a footprint drawing on an unknown layer",
      (b) => (b.footprints!.C_0402.drawings = { X: [] }),
      "footprint 'C_0402' names layer 'X'",
    ],
    [
      "a padstack pad on an unknown layer",
      (b) => (b.padstacks!["via_0.6"].pads.X = { shape: "circle", width: 1 }),
      "padstack 'via_0.6' names layer 'X'",
    ],
    [
      "a net pin the footprint lacks",
      (b) => (b.nets.GND.C1 = ["9"]),
      "net 'GND' lists C1.9, but footprint 'C_0402' has no pad with pin '9'",
    ],
    [
      "a track on an unknown layer",
      (b) => (b.copper!.GND.tracks![0].layer = "X"),
      "copper of net 'GND' names layer 'X'",
    ],
    [
      "a via with an unknown padstack",
      (b) => (b.copper![""].vias![0].padstack = "X"),
      "copper of no net names padstack 'X'",
    ],
    ["a drawing on an unknown layer", (b) => (b.drawings!.X = []), "`drawings` names layer 'X'"],
    [
      "a rule on an unknown layer",
      (b) => (b.rules!.defaults!.clearance = { X: 1 }),
      "`rules.defaults` rule 'clearance' names layer 'X'",
    ],
    [
      "a rule with an unknown via padstack",
      (b) => (b.rules!.nets!.GND.viaPadstacks = ["X"]),
      "`rules.nets` entry 'GND' rule 'viaPadstacks' names padstack 'X'",
    ],
    [
      "a net property of an unknown net",
      (b) => (b.netProperties!.X = { VOLTAGE: "1" }),
      "`netProperties` names net 'X'",
    ],
    [
      "an antipad on an unknown layer",
      (b) => (b.padstacks!["via_0.6"].antipads = { X: { shape: "circle", width: 1 } }),
      "padstack 'via_0.6' names layer 'X'",
    ],
    [
      "a key the schema does not have",
      (b) => Object.assign(b.components.C1, { side: "top" }),
      "`components.C1`",
    ],
  ])("refuses %s", (_case, change, message) => {
    expect(refusal(change)).toContain(message);
  });

  it("writes a line of width 0, and only the keys the schema has", () => {
    const board = demo();
    board.drawings!["Edge.Cuts"].push({
      points: [
        [0, 0],
        [5, 0],
      ],
      width: 0,
    });
    const document = toUniversalBoardDocument(Object.assign(board, { scratch: 1 }));
    expect(document).not.toHaveProperty("scratch");
    expect(document.drawings!["Edge.Cuts"]).toHaveLength(2);
  });

  it("refuses a document whose content does not match its hash", () => {
    const raw = JSON.parse(demoText);
    raw.components.C1.x += 1;
    expect(() => parseUniversalBoard(JSON.stringify(raw), "edited.board.json")).toThrow(
      "edited.board.json: `metadata.boardHash` does not match the board's content"
    );
  });

  it("refuses a version it has no reader for, and a file that is not a board", () => {
    expect(() => parseUniversalBoard('{"universalBoardSchemaVersion":"1"}')).toThrow(
      'unsupported Universal Board schema version "1"; supported: 1'
    );
    expect(() => parseUniversalBoard('{"universalBoardSchemaVersion":2}')).toThrow(
      "unsupported Universal Board schema version 2; supported: 1"
    );
    expect(() => parseUniversalBoard('{"nets":{}}')).toThrow(
      "missing `universalBoardSchemaVersion`"
    );
    expect(() => parseUniversalBoard("null")).toThrow("missing `universalBoardSchemaVersion`");
    expect(() => parseUniversalBoard("{")).toThrow("not valid JSON");
  });
});
