import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { toUniversalBoardDocument } from "../universal-board.js";
import { readKicadDocument, type KicadDocument } from "./document.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures/kicad");
const boards = existsSync(FIXTURES)
  ? readdirSync(FIXTURES, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".kicad_pcb"))
      .sort()
  : [];
// each board is read once: the largest is 66 MB
const documents = new Map<string, KicadDocument>();
const read = (file: string): KicadDocument => {
  if (!documents.has(file)) {
    const doc = readKicadDocument(readFileSync(path.join(FIXTURES, file), "utf8"), file);
    if (typeof doc === "string") throw new Error(doc);
    documents.set(file, doc);
  }
  return documents.get(file)!;
};
const SYNTH = "modular-synth-vco/main_VCO_board.kicad_pcb";
const TESTER = "rdimm-ddr4-tester/data-center-rdimm-ddr4-tester.kicad_pcb";
const KICAD4 = "sensact-inpext-kicad4/sensactInpExt.kicad_pcb";
const MAKE = "kicad-make-test-project/test_project.kicad_pcb";

describe.skipIf(!boards.length)("a KiCad board as a Universal Board", () => {
  it("reads the 14 fixture boards, each a valid document", { timeout: 120_000 }, () => {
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

  it("states a dielectric of several sheets as one layer a sheet", () => {
    const sheets = read(MAKE).board.layers.filter((l) => l.name.startsWith("dielectric 3"));
    expect(sheets).toEqual([
      {
        name: "dielectric 3",
        type: "dielectric",
        thickness: 120,
        material: "PR2116",
        dielectricConstant: 4.39,
        lossTangent: 0.02,
        dielectricType: "prepreg",
      },
      {
        name: "dielectric 3 (2)",
        type: "dielectric",
        thickness: 120,
        material: "PR2116",
        dielectricConstant: 4.39,
        lossTangent: 0,
        dielectricType: "prepreg",
      },
    ]);
  });

  it("holds a cutout in a round board", () => {
    const board = (extra: string) =>
      `(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user))
        (gr_circle (center 100 100) (end 110 100) (layer "Edge.Cuts"))
        (gr_rect (start 99 99) (end 101 101) (layer "Edge.Cuts")) ${extra})`;
    const doc = readKicadDocument(board(""), "round.kicad_pcb");
    if (typeof doc === "string") throw new Error(doc);
    const areas = doc.board.drawings!["Edge.Cuts"] as { points: unknown[]; voids?: unknown[] }[];
    expect(areas.map((a) => [a.points.length, a.voids?.length])).toEqual([[3, 1]]);
    // the same board with the markers of a merge further down is no board
    expect(
      readKicadDocument(board("\n<<<<<<< HEAD\n(gr_text a)\n=======\n>>>>>>> b\n"), "m.kicad_pcb")
    ).toMatch(/unfinished Git merge/);
  });

  it("states components, their pins, the nets and the padstacks", () => {
    const { board } = read(MAKE);
    expect(Object.keys(board.components).length).toBe(91);
    // every pin a net lists is a pin of a pad of its component's footprint (schema invariant 4)
    const u1 = Object.entries(board.components).find(
      ([, c]) => Object.keys(c.pins ?? {}).length > 8
    )!;
    const pins = Object.values(u1[1].pins!);
    expect(pins.some((p) => p.name && p.type)).toBe(true);
    expect(
      Object.values(board.components).some((c) =>
        Object.values(c.pins ?? {}).some((p) => p.noConnect)
      )
    ).toBe(true);
    expect(Object.keys(board.nets).length).toBeGreaterThan(50);
    expect(Object.keys(board.padstacks ?? {}).length).toBeGreaterThan(10);
  });

  it("takes the pin number off a pin's name where every pad of the board carries it", () => {
    const pad = (n: string, fn: string) =>
      `(pad "${n}" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (net 1 "A") (pinfunction "${fn}") (pintype "input+no_connect"))`;
    const board = (a: string, b: string) =>
      `(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal) (31 "B.Cu" signal)) (net 1 "A")
        (footprint "L:F" (layer "F.Cu") (at 0 0) (property "Reference" "U1")
          ${pad("1", a)} ${pad("2", b)} ${pad("3", "3")}))`;
    const pins = (text: string) => {
      const doc = readKicadDocument(text, "p.kicad_pcb");
      if (typeof doc === "string") throw new Error(doc);
      return doc.board.components.U1.pins;
    };
    expect(pins(board("VDD_1", "Pin_2").replace('"3")', '"3_3")'))).toEqual({
      "1": { name: "VDD", type: "input", noConnect: true },
      "2": { name: "Pin", type: "input", noConnect: true },
      "3": { type: "input", noConnect: true },
    });
    // one pad without the number: the names are the names as written
    expect(pins(board("VDD", "Pin_2"))?.["2"].name).toBe("Pin_2");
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
