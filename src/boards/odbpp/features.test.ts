/**
 * The features of an ODB++ job's layers (docs/odbpp-format.md §9 to §11): the records of a
 * features file, the standard symbols, and what they are in the document.
 */
import { cpSync, mkdtempSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { nodeFileReader, type FileReader } from "../../parsers/context.js";
import { loadBoard } from "../load.js";
import { readFeatures } from "./features.js";
import { figureReader } from "./figures.js";
import { padOutline, standardSymbol } from "./symbols.js";

const ODB = path.resolve(import.meta.dirname, "../../../test/fixtures/odbpp");

const load = async (full: string, files: FileReader = nodeFileReader) => {
  const loaded = await loadBoard(full, files);
  if (typeof loaded === "string") throw new Error(loaded);
  return loaded;
};

const FILE = `UNITS=MM
$0 r100
$1 s200
$2 rect500x300 I
$3 mark
@0 .drill
@1 .smd
&0 text
L 0 0 1 0 0 P 0
L 0 0 0 1 1 P 0
A 1 0 -1 0 0 0 0 P 0 Y
A 1 0 1 0 0 0 0 P 0 N
P 2 3 2 P 0 8 90;1
P 2 3 2 P 0 5
P 4 4 3 P 0 0
P 5 5 -1 0 2 P 0 0
L 0 0 1 1 0 N 0
T 1 1 standard P 0 1.5 2 1 'AB C' 1
S P 0;0=1
OB 0 0 I
OS 2 0
OC 0 2 0 0 N
OS 0 0
OE
OB 0.5 0.5 H
OS 0.5 1
OS 1 0.5
OS 0.5 0.5
OE
SE
`;

describe("a features file", () => {
  const file = readFeatures(FILE);

  it("reads the symbol table with the unit each symbol states", () => {
    expect(file.symbolUnit).toBe(1);
    expect(file.symbols).toEqual([
      { name: "r100" },
      { name: "s200" },
      { name: "rect500x300", unit: 25.4 },
      { name: "mark" },
    ]);
    expect(file.strings).toEqual(["text"]);
    expect(file.unread).toEqual({});
  });

  it("reads lines and arcs in micrometres, an arc with its centre and its direction", () => {
    expect(file.features[0]).toEqual({
      kind: "line",
      from: [0, 0],
      to: [1000, 0],
      symbol: 0,
      positive: true,
    });
    expect(file.features[2]).toMatchObject({
      kind: "arc",
      from: [1000, 0],
      to: [-1000, 0],
      centre: [0, 0],
      clockwise: true,
    });
    expect(file.features[8]).toMatchObject({ kind: "line", positive: false });
  });

  it("reads a pad's turn, clockwise in the file, its mirror, and a resized symbol", () => {
    expect(file.features[4]).toEqual({
      kind: "pad",
      x: 2000,
      y: 3000,
      rotation: -90,
      mirrored: false,
      symbol: 2,
      positive: true,
      attributes: { ".smd": "" },
    });
    // the legacy turns: 5 is a quarter turn, mirrored
    expect(file.features[5]).toMatchObject({ rotation: -90, mirrored: true });
    expect(file.features[7]).toMatchObject({ symbol: 0, resize: 2 });
  });

  it("reads a text with its font, its sizes and its string", () => {
    expect(file.features[9]).toMatchObject({
      kind: "text",
      x: 1000,
      y: 1000,
      font: "standard",
      xSize: 1500,
      ySize: 2000,
      widthFactor: 1,
      text: "AB C",
    });
  });

  it("reads a surface as islands with their holes, and its attributes as written", () => {
    expect(file.features[10]).toEqual({
      kind: "surface",
      positive: true,
      attributes: { ".drill": "1" },
      islands: [
        {
          points: [
            [0, 0],
            [2000, 0],
            [0, 2000, 0, 0, "ccw"],
          ],
          holes: [
            [
              [500, 500],
              [500, 1000],
              [1000, 500],
            ],
          ],
        },
      ],
    });
  });
});

describe("a contour that is one whole circle", () => {
  it("is a hole of two half arcs, as the Allegro jobs write each pad's clearance in a plane", () => {
    // the clearance around TP15 on GND_L2 of the parallella job: one arc from a point back to it
    const surface = readFeatures(
      "U MM\nS P 0\nOB 30 0 I\nOS 40 0\nOS 40 10\nOS 30 10\nOS 30 0\nOE\nOB 36.5503 5.7 H\nOC 36.5503 5.7 35.9 5.7 N\nOE\nSE\n"
    ).features[0];
    expect(surface).toMatchObject({
      kind: "surface",
      islands: [
        {
          holes: [
            [
              [36550.3, 5700, 35900, 5700, "ccw"],
              [35249.7, 5700, 35900, 5700, "ccw"],
            ],
          ],
        },
      ],
    });
  });
});

describe("the standard symbols", () => {
  it("reads each form seen in a job as a pad", () => {
    expect(standardSymbol("r10", 25.4)).toEqual({ shape: "circle", width: 254 });
    expect(standardSymbol("s20", 1)).toEqual({ shape: "rectangle", width: 20, height: 20 });
    expect(standardSymbol("rect30x10.5", 1)).toEqual({
      shape: "rectangle",
      width: 30,
      height: 10.5,
    });
    expect(standardSymbol("rect30x10xr2", 1)).toEqual({
      shape: "roundrect",
      width: 30,
      height: 10,
      radius: 2,
    });
    expect(standardSymbol("rect30x10xr2x1234", 1)).toMatchObject({ shape: "roundrect" });
    expect(standardSymbol("oval30x10", 1)).toEqual({ shape: "oval", width: 30, height: 10 });
    expect(standardSymbol("di20x10", 1)).toMatchObject({
      shape: "polygon",
      points: [
        [10, 0],
        [0, 5],
        [-10, 0],
        [0, -5],
      ],
    });
    expect(standardSymbol("oct20x20x5", 1)).toMatchObject({ shape: "polygon" });
    expect(standardSymbol("donut_r20x10", 1)).toMatchObject({
      shape: "polygon",
      voids: [expect.any(Array)],
    });
    expect(standardSymbol("donut_rc40x20x2xr5", 1)).toMatchObject({ shape: "polygon" });
  });

  it("reads a thermal as the pieces of its ring, and no pad for a name it does not know", () => {
    const thermal = standardSymbol("thr65x45x45x4x8", 25.4);
    expect(Array.isArray(thermal) && thermal.length).toBe(4);
    // some corners rounded and others square: no job has one, so the reader does not guess
    expect(standardSymbol("rect30x10xr2x13", 1)).toBeUndefined();
    expect(standardSymbol("r-5", 1)).toBeUndefined();
    expect(standardSymbol("mark", 1)).toBeUndefined();
  });

  it("draws an oval's outline with round ends", () => {
    expect(padOutline({ shape: "oval", width: 30, height: 10 }).points).toHaveLength(8);
    expect(padOutline({ shape: "circle", width: 10 }).points).toEqual([
      [5, 0, 0, 0, "ccw"],
      [-5, 0, 0, 0, "ccw"],
    ]);
  });
});

describe("a layer's features in the document", () => {
  const mark = readFeatures("UNITS=MM\nS P 0\nOB 0 0 I\nOS 1 0\nOS 0 2\nOS 0 0\nOE\nSE\n");
  const read = (use: Parameters<ReturnType<typeof figureReader>["add"]>[1], text = FILE) => {
    const reader = figureReader((name) => (name === "mark" ? mark : undefined));
    reader.add(readFeatures(text), use, "L");
    // with no net data every figure is under no net
    return { ...reader.figures, ...reader.copperOf("") };
  };

  it("states a copper layer as tracks, pours and pads placed on their own", () => {
    const figures = read("copper");
    expect(figures.tracks.slice(0, 2)).toEqual([
      {
        layer: "L",
        width: 100,
        points: [
          [0, 0],
          [1000, 0],
        ],
      },
      {
        layer: "L",
        width: 200,
        cap: "square",
        points: [
          [0, 0],
          [0, 1000],
        ],
      },
    ]);
    // a half circle, and a full circle as two half circles
    expect(figures.tracks[2].points).toEqual([
      [1000, 0],
      [-1000, 0, 0, 0, "cw"],
    ]);
    expect(figures.tracks[3].points).toEqual([
      [1000, 0],
      [-1000, 0, 0, 0, "ccw"],
      [1000, 0, 0, 0, "ccw"],
    ]);
    expect(figures.pours).toHaveLength(1);
    expect(figures.pours[0].voids).toHaveLength(1);
    // a quarter turn clockwise is three quarters counter-clockwise, and a rectangle at three
    // quarters is the rectangle at one; the symbol is in mils
    expect(figures.vias[0]).toEqual({ x: 2000, y: 3000, rotation: 90, padstack: "padstack 1" });
    expect(figures.padstacks["padstack 1"]).toEqual({
      pads: { L: { shape: "rectangle", width: 12700, height: 7620 } },
    });
    // a user symbol of one area is a pad of that outline
    expect(figures.padstacks[figures.vias[2].padstack].pads.L).toEqual({
      shape: "polygon",
      points: [
        [0, 0],
        [1000, 0],
        [0, 2000],
      ],
    });
    expect(figures.leftOut).toEqual({
      "pads drawn with a resized symbol": 1,
      "features that erase what is drawn before them": 1,
    });
  });

  it("states a layer that is only drawn on as lines and areas, a pad as its outline", () => {
    const drawn = read("drawn").drawings.L;
    expect(drawn).toHaveLength(9);
    // a text as its record states it: the place, the two sizes and the font's name
    expect(drawn.find((drawing) => "text" in drawing)).toEqual({
      text: "AB C",
      x: 1000,
      y: 1000,
      height: 2000,
      charWidth: 1500,
      font: "standard",
    });
    // the user symbol's triangle, moved to the pad's place
    expect(drawn[6]).toEqual({
      points: [
        [4000, 4000],
        [5000, 4000],
        [4000, 6000],
      ],
    });
  });

  it("states a drill layer as holes: round, slotted, and unplated where the file says so", () => {
    const figures = read(
      "drill",
      "UNITS=MM\n$0 r300\n$1 r900\n@0 .drill\nP 1 1 0 P 0 0;0=2\nP 2 2 1 P 0 0;0=1\nL 0 0 0 2 0 P 0;0=0\nP 3 3 0 P 0 0;0=0\n"
    );
    expect(figures.vias).toEqual([
      { x: 1000, y: 1000, padstack: "padstack 1" },
      { x: 2000, y: 2000, padstack: "padstack 2" },
      { x: 0, y: 1000, rotation: 90, padstack: "padstack 3" },
      { x: 3000, y: 3000, padstack: "padstack 1" },
    ]);
    expect(figures.padstacks).toEqual({
      "padstack 1": { drill: 300, pads: {} },
      "padstack 2": { drill: 900, plated: false, pads: {} },
      "padstack 3": { slot: { width: 2300, height: 300 }, pads: {} },
    });
  });
});

describe("a job's copper, holes and drawings", () => {
  it("states the NFC-WISP job's layers with what each draws", async () => {
    const { board, note } = await load(path.join(ODB, "altium-nfc-wisp/odb"));
    const copper = Object.values(board.copper!);
    const tracks = copper.flatMap((c) => c.tracks ?? []);
    const pours = copper.flatMap((c) => c.pours ?? []);
    const vias = copper.flatMap((c) => c.vias ?? []);
    const on = (layer: string) => ({
      tracks: tracks.filter((t) => t.layer === layer).length,
      pours: pours.filter((p) => p.layer === layer).length,
    });
    expect(on("TOP")).toEqual({ tracks: 346, pours: 0 });
    expect(on("BOTTOM")).toEqual({ tracks: 866, pours: 4 });
    // the vias of the net data, each one padstack through the board; one pad is no net's
    expect(vias).toHaveLength(110);
    expect(vias.filter((v) => board.padstacks![v.padstack].drill).length).toBe(109);
    expect(board.copper!.GND.vias).toHaveLength(24);
    expect(board.copper![""].vias).toHaveLength(1);
    // the tool sizes, in micrometres, from symbols sized in mils
    const drills = Object.values(board.padstacks!).flatMap((s) => (s.drill ? [s.drill] : []));
    expect([...new Set(drills)].sort((a, b) => a - b)).toEqual([
      203.2, 254, 406.4, 508, 599.9988, 635, 711.2, 1016, 1499.99954,
    ]);
    // a negative plane is a pour under the net of the holes that reach it; what a hole removes
    // from it is on the hole's padstack, and the rest of its figures are drawn on it
    expect(board.layers.find((l) => l.name === "PLANE1")).toMatchObject({ negative: true });
    expect(board.copper!.GND.pours!.filter((p) => p.layer === "PLANE1")).toHaveLength(1);
    expect(board.drawings!.PLANE1).toHaveLength(50);
    expect(tracks.some((t) => t.layer === "PLANE1")).toBe(false);
    const relief = Object.values(board.padstacks!).find((s) => s.thermals)!;
    expect(relief.drill).toBe(254);
    expect(relief.thermals!.PLANE1).toMatchObject({ shape: "polygon", voids: [expect.any(Array)] });
    expect(Object.values(board.padstacks!).some((s) => s.antipads?.PLANE1)).toBe(true);
    // a rout layer: the cutout is a void of the outline, and the path around the board, which
    // is not the profile, stays drawn on the layer
    expect(board.layers.find((l) => l.name === "rout")).toEqual({ name: "rout", type: "drawing" });
    expect(board.drawings!.rout).toHaveLength(44);
    const outline = board.drawings!.outline[0];
    expect("voids" in outline && outline.voids).toHaveLength(1);
    expect(note).toMatch(/the profile lies 399, 382, 383, 383 µm outside it/);
    expect(note).not.toMatch(/Left out|no net data/);
  });

  it("states the NFC-WISP job's nets, parts and footprints", async () => {
    const { board } = await load(path.join(ODB, "altium-nfc-wisp/odb"));
    expect(Object.keys(board.nets)).toHaveLength(114);
    expect(Object.keys(board.components)).toHaveLength(141);
    // a test point on the bottom has its own footprint: turned over, its pad on the plane
    // layer and its antipad on the signal layer exchange places
    expect(Object.keys(board.footprints!)).toHaveLength(40);
    // a pin named `C7-1` by its part and number is pin `1`
    expect(board.nets.RX_ENABLE).toEqual({ RX_EN: ["0"], U1: ["5"], C7: ["1"], U32: ["2"] });
    // a part on the bottom: the last copper layer, its footprint as seen mounted on the top
    expect(board.components.C23).toEqual({
      footprint: "1206",
      layer: "BOTTOM",
      x: 78674.99886,
      y: 31674.99888,
      rotation: 180,
      properties: { part: "Cap" },
    });
    const pads = board.footprints!["1206"].pads;
    expect(pads.map(({ pin, x, y }) => [pin, x, y])).toEqual([
      ["1", -1450, 0],
      ["2", 1450, 0],
    ]);
    expect(Object.keys(board.padstacks![pads[0].padstack].pads)).toEqual([
      "TOPPASTE",
      "TOPSOLDER",
      "TOP",
    ]);
    // the same package turned a quarter on the top shares one footprint with the unturned
    expect(board.components.Q3).toMatchObject({ footprint: "SOT-323_/_SC-70", rotation: 270 });
  });

  it("turns a bottom part with the mirror flag as its KiCad board does", async () => {
    const { board } = await load(path.join(ODB, "kicad-ir-thermometer/IR_Thermometer-odb.tgz"));
    const source = await load(
      path.resolve(ODB, "../kicad/ir-thermometer-kicad5/IR_Thermometer.kicad_pcb")
    );
    for (const refdes of ["SW1", "SW2", "LCD1", "R4"]) {
      expect(board.components[refdes].rotation).toBe(source.board.components[refdes].rotation);
      // the job writes the layer's name in capitals
      expect(board.components[refdes].layer).toBe(
        source.board.components[refdes].layer.toUpperCase()
      );
    }
  });

  it("keeps a job read from a folder until one of the files it read changes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "odb-"));
    const job = path.join(dir, "odb");
    cpSync(path.join(ODB, "altium-amds-daisy-chain/odb"), job, { recursive: true });
    const first = await load(job);
    expect(await load(job)).toBe(first);
    appendFileSync(path.join(job, "steps/pcb/layers/top_layer/features"), "\n#\n");
    const second = await load(job);
    expect(second).not.toBe(first);
    expect(second.board).toEqual(first.board);
  });
});
