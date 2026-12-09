import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { toUniversalBoardDocument } from "../universal-board.js";
import { readKicadDocument } from "./document.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures/kicad");
const boards = existsSync(FIXTURES)
  ? readdirSync(FIXTURES, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".kicad_pcb"))
      .sort()
  : [];
const read = (file: string) => {
  const doc = readKicadDocument(readFileSync(path.join(FIXTURES, file), "utf8"), file);
  if (typeof doc === "string") throw new Error(doc);
  return doc;
};
const SYNTH = "modular-synth-vco/main_VCO_board.kicad_pcb";
const TESTER = "rdimm-ddr4-tester/data-center-rdimm-ddr4-tester.kicad_pcb";
const KICAD4 = "sensact-inpext-kicad4/sensactInpExt.kicad_pcb";
const MAKE = "kicad-make-test-project/test_project.kicad_pcb";

describe.skipIf(!boards.length)("a KiCad board as a Universal Board", () => {
  it("reads the 14 fixture boards, each a valid document", () => {
    expect(boards).toHaveLength(14);
    for (const file of boards) {
      const { board } = read(file);
      const origin = {
        type: "vendor" as const,
        source: { vendor: "kicad", fileType: ".kicad_pcb" },
      };
      expect(() => toUniversalBoardDocument(board, { origin }), file).not.toThrow();
    }
  });

  it("states the stackup top to bottom, with the dielectrics between the copper layers", () => {
    const stack = read(TESTER)
      .board.layers.filter((l) => l.type === "copper" || l.type === "dielectric")
      .map((l) => [l.name, l.type, l.thickness]);
    expect(stack.filter(([, type]) => type === "copper").map(([name]) => name)).toEqual([
      "F.Cu",
      ...Array.from({ length: 10 }, (_, i) => `In${i + 1}.Cu`),
      "B.Cu",
    ]);
    // a dielectric between each two copper layers
    expect(stack.map(([, type]) => type).join(" ")).toBe(
      Array(11).fill("copper dielectric").join(" ") + " copper"
    );
    expect(stack.every(([, , thickness]) => (thickness as number) > 0)).toBe(true);
  });

  it("lists the copper layers top to bottom where the file has no stackup", () => {
    const { layers } = read(KICAD4).board;
    expect(layers.filter((l) => l.type === "copper").map((l) => l.name)).toEqual(["F.Cu", "B.Cu"]);
    expect(layers.some((l) => l.type === "dielectric")).toBe(false);
  });

  it("names a layer as the designer named it, and pairs the two sides", () => {
    const { layers } = read(SYNTH).board;
    expect(layers.find((l) => l.name === "F.Silkscreen")).toEqual({
      name: "F.Silkscreen",
      type: "silkscreen",
      opposite: "B.Silkscreen",
    });
    expect(layers.find((l) => l.name === "F.SilkS")).toBeUndefined();
  });

  it("states the outline as one area per closed shape, a shape inside another as its void", () => {
    for (const file of boards) {
      const { board, leftOut } = read(file);
      const edge = board.layers.find((l) => l.type === "outline")!.name;
      const items = board.drawings?.[edge] ?? [];
      const areas = items.filter((d) => !("width" in d) && !("text" in d));
      // every line and arc of every fixture outline closes a shape
      expect(leftOut.openOutlines, file).toBe(0);
      expect(items.length, file).toBe(areas.length);
    }
    const edge = (file: string) =>
      read(file).board.drawings!["Edge.Cuts"] as { voids?: unknown[] }[];
    // the slot a connector footprint draws on the outline layer is a cutout of this board
    expect(edge(TESTER).map((a) => a.voids?.length)).toEqual([1]);
    // the board with a round cutout; its five curves are counted
    expect(edge(MAKE).map((a) => a.voids?.length)).toEqual([1]);
    expect(read(MAKE).leftOut.outlineCurves).toBe(5);
  });

  it("says in plain words why a file is not a board", () => {
    expect(readKicadDocument("", "a.kicad_pcb")).toBe("'a.kicad_pcb' is empty.");
    expect(
      readKicadDocument("version https://git-lfs.github.com/spec/v1\n", "a.kicad_pcb")
    ).toMatch(/Git LFS pointer/);
    expect(readKicadDocument("<<<<<<< HEAD\n(kicad_pcb (version 4))", "a.kicad_pcb")).toMatch(
      /unfinished Git merge/
    );
    expect(readKicadDocument("PCBNEW-BOARD Version 1", "a.kicad_pcb")).toMatch(/not a KiCad board/);
    expect(
      readKicadDocument("(kicad_pcb (version 4) (layers (0 F.Cu signal)", "a.kicad_pcb")
    ).toMatch(/cut short or damaged/);
  });
});
