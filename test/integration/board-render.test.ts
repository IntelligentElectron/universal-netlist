/**
 * Boards drawn from their Universal Board document, checked against the Gerber films the
 * same designs ship with: Allegro boards first, Altium boards at the end of the file.
 *
 * Allegro boards drawn from their Universal Board document, checked against the Gerber
 * films the same designs ship with.
 *
 * A Gerber film is the vendor tool's own plot of the board, so it is an independent
 * reference for where copper, mask openings and drawings are. Each film is drawn twice on
 * one grid of 25 µm pixels, from the document and from the Gerber file, and the pixels one
 * picture fills with no filled pixel of the other within one pixel are counted.
 *
 * Every film is listed: 68 films of five boards. 63 agree with no differing pixel either
 * way. No film has a pixel the document draws and the Gerber does not. The other five are
 * drill drawings, which hold symbols and a chart the document does not state, each named
 * below with the count of pixels it accounts for. Two pictures that agree do so to within
 * 25 to 50 µm.
 *
 * A copper layer the document states `unconnectedPads: false` for is drawn without the pads
 * nothing of their net touches: six films of two boards, which agree with no differing pixel.
 *
 * A text is drawn from the strokes the document states for it (`shapes`) and compared like
 * any line. A text with no strokes, one holding a character the reader has no strokes for, is
 * the one thing left out: a box around it is ignored in both pictures. `texts` is how many
 * texts a board's document holds.
 *
 * The picture ends 1 mm outside the board's outline, and most text of a board is further out:
 * notes, tables, a title block. So each line of each text is also looked up among the lines
 * the film's file draws, wherever it is: 206,921 lines on 42 films, 141,011 of them with an
 * end off the picture. Every one is a draw of its film, both ends within 2 µm and of the same
 * width. `strokes` is how many lines a board's films hold.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { loadBoard } from "../../src/boards/load.js";
import { nodeFileReader } from "../../src/parsers/context.js";
import { boundsOf, joinBounds, type Bounds } from "../../src/boards/measure.js";
import { placedPads, netsByPin } from "../../src/boards/view.js";
import type { BoardPoint, UniversalBoard } from "../../src/boards/universal-board.js";
import {
  Raster,
  compare,
  drawFilm,
  drawGerber,
  missingDraws,
  type Draw,
} from "../helpers/board-render.js";

const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/cadence");
const PIXEL = 25;
const REACH = 1;
/** How far a line of a text may be from the film's draw of it, in micrometres. */
const STROKE_REACH = 2;

/** What a film holds that the document does not state. */
type Gap =
  /** Drill symbols and the drill chart; the document states each hole, not the symbol drawn for it. */
  "drill drawing";

interface BoardCase {
  name: string;
  board: string;
  /** The folders of the design that hold films. */
  gerbers: string[];
  /** The `Layout Name` every film of the set states. */
  layout: string;
  /** Texts in the document's drawings. */
  texts: number;
  /** The lines of the texts on the films of the set. */
  strokes: number;
  /** The drill files, and how many round holes they and the document state. */
  drills: string[];
  holes: { drillFiles: number; document: number };
  /** Films with a gap: how many pixels the Gerber alone fills. */
  gaps?: Record<string, [Gap, number]>;
  /** Layers the films list that the document has no layer for. */
  undrawn?: string[];
  /** Films plotted mirror-imaged: the file's coordinates are the board's, with an instruction to mirror the image. */
  mirrored?: string[];
  films: number;
}

const CASES: BoardCase[] = [
  {
    name: "BeagleBone Black (17.2)",
    board: "BeagleBone-Black/ALLEGRO/BeagleBone Black_PCB_RevC_No Logo_210401.brd",
    gerbers: ["BeagleBone-Black/MFG"],
    layout: "BeagleBone Black_PCB_RevC_no_logo_210401.brd",
    texts: 4548,
    strokes: 94099,
    drills: ["BeagleBone-Black/MFG/BeagleBone Black_PCB_RevC_no_logo_210401-1-6.drl"],
    holes: { drillFiles: 991, document: 991 },
    gaps: { "fab.art": ["drill drawing", 231299] },
    undrawn: ["BOARD GEOMETRY/PLATING_BAR"],
    films: 13,
  },
  {
    name: "CutiePi (16.6)",
    board: "CutiePi/CutiePi_V2_3_TapeOut/CutiePi_V2_3_PCB/CutiePi_V2_3.brd",
    gerbers: [
      "CutiePi/CutiePi_V2_3_TapeOut/CutiePi_V2_3_CAM",
      "CutiePi/CutiePi_V2_3_TapeOut/CutiePi_V2_3_SMT",
    ],
    layout: "CutiePi_V2_3.brd",
    texts: 2662,
    strokes: 29808,
    drills: ["CutiePi/CutiePi_V2_3_TapeOut/CutiePi_V2_3_CAM/cutiepi_v2_3-1-6.drl"],
    holes: { drillFiles: 1162, document: 1162 },
    gaps: {
      "drill-1-6.art": ["drill drawing", 35208],
    },
    undrawn: ["BOARD GEOMETRY", "PACKAGE GEOMETRY"].flatMap((cls) => [
      `${cls}/SOLDERMASK_TOP`,
      `${cls}/SOLDERMASK_BOTTOM`,
    ]),
    films: 13,
  },
  {
    name: "CC13xx evaluation module (16.6)",
    board:
      "LAUNCHXL-CC1310/doc/hardware/cc1310/cc1310emk/swrc315_design_files/Cadence/CC13xxEM_5XD_7793_4L.brd",
    gerbers: ["gerber", "assembly"].map(
      (dir) => `LAUNCHXL-CC1310/doc/hardware/cc1310/cc1310emk/swrc315_design_files/${dir}`
    ),
    mirrored: ["assembly/assembly_bot_mir.art"],
    layout: "CC13xxEM_5XD_7793_4L.brd",
    texts: 457,
    strokes: 4966,
    drills: ["NCdrill-1-4.drl", "NCdrill-1-4-np.drl"].map(
      (n) => `LAUNCHXL-CC1310/doc/hardware/cc1310/cc1310emk/swrc315_design_files/drill/${n}`
    ),
    holes: { drillFiles: 262, document: 262 },
    gaps: {
      "drill.art": ["drill drawing", 40259],
    },
    undrawn: ["MANUFACTURING/NCLEGEND-1-2"],
    films: 13,
  },
  {
    name: "LAUNCHXL-CC1310 (16.6)",
    board:
      "LAUNCHXL-CC1310/doc/hardware/cc1310/launchpad/design_files/Cadence/Allegro/LAUNCHXL-CC1310.brd",
    gerbers: ["LAUNCHXL-CC1310/doc/hardware/cc1310/launchpad/design_files/PCB/Gerber"],
    layout: "LAUNCHXL-CC1310.brd",
    texts: 1763,
    strokes: 15034,
    drills: ["LAUNCHXL-CC1310-1-4.drl", "LAUNCHXL-CC1310-1-4-np.drl"].map(
      (n) => `LAUNCHXL-CC1310/doc/hardware/cc1310/launchpad/design_files/PCB/Drill/${n}`
    ),
    holes: { drillFiles: 613, document: 613 },
    gaps: {
      "LAUNCHXL-CC1310_drill.art": ["drill drawing", 262934],
    },
    undrawn: ["DEVICE TYPE/SILKSCREEN_TOP", "DRAWING FORMAT/ANTENNA_GROUND"],
    films: 13,
  },
  {
    name: "BeagleBoard-xM (16.4)",
    board: "BeagleBoard-xM/PCB/ALLEGRO/BeagleBoard-xM.brd",
    gerbers: ["BeagleBoard-xM/PCB/GERBER/CCAM/GERBER"],
    layout: "BeagleBoard_xM_RevC1_nologo.brd",
    texts: 7394,
    strokes: 63014,
    drills: ["1-2", "1-3", "1-6"].map(
      (span) => `BeagleBoard-xM/PCB/GERBER/DRILL/BeagleBoard_xM_RevC1_NCDRILL_${span}.tap`
    ),
    holes: { drillFiles: 1646, document: 1646 },
    gaps: {
      "xM_RevC1_fab1.art": ["drill drawing", 414701],
    },
    undrawn: [
      "BOARD GEOMETRY/PLATING_BAR",
      "DRC ERROR CLASS/LYR2-GND",
      "DRC ERROR CLASS/LYR3-SIG",
      "DRC ERROR CLASS/LYR4-SIG",
    ],
    films: 16,
  },
];

/** The box around the board's outline. */
const outlineBox = (board: UniversalBoard): Bounds => {
  let box: Bounds | undefined;
  for (const layer of board.layers.filter((l) => l.type === "outline"))
    for (const figure of board.drawings?.[layer.name] ?? [])
      if (!("text" in figure))
        box = joinBounds(box, boundsOf([figure.points], !("width" in figure)));
  return box!;
};

/** The round holes a document states: one per drilled pad and via. */
const documentHoles = (board: UniversalBoard): number => {
  const drilled = (padstack: string) => {
    const stack = board.padstacks?.[padstack];
    return stack?.drill && !stack.slot ? 1 : 0;
  };
  const nets = netsByPin(board);
  let holes = 0;
  for (const refdes of Object.keys(board.components))
    for (const pad of placedPads(board, refdes, nets)) holes += drilled(pad.padstack);
  for (const copper of Object.values(board.copper ?? {}))
    for (const via of copper.vias ?? []) holes += drilled(via.padstack);
  return holes;
};

/** The hole quantities a drill file's header states. */
const drillFileHoles = (text: string): number =>
  [...text.matchAll(/Holesize \d+\. = [\d.]+ .*?Quantity = (\d+)/g)].reduce(
    (n, m) => n + Number(m[1]),
    0
  );

describe("Allegro boards drawn from the document match their Gerber films", () => {
  it("lists 68 films, 63 of them with no gap", () => {
    expect(CASES.reduce((n, c) => n + c.films, 0)).toBe(68);
    expect(CASES.reduce((n, c) => n + c.films - Object.keys(c.gaps ?? {}).length, 0)).toBe(63);
  });

  for (const c of CASES) {
    const boardPath = path.join(FIXTURES, c.board);
    const gerberDirs = c.gerbers.map((dir) => path.join(FIXTURES, dir));
    it.skipIf(!existsSync(boardPath) || !gerberDirs.every((dir) => existsSync(dir)))(
      c.name,
      async () => {
        const loaded = await loadBoard(boardPath, nodeFileReader);
        if (typeof loaded === "string") throw new Error(loaded);
        const board = loaded.board;

        // the set is this board's: the same holes, and below the same layout name and outline
        expect(documentHoles(board)).toBe(c.holes.document);
        expect(
          c.drills.reduce(
            (n, f) => n + drillFileHoles(readFileSync(path.join(FIXTURES, f), "latin1")),
            0
          )
        ).toBe(c.holes.drillFiles);
        expect(
          Object.values(board.drawings ?? {}).reduce(
            (n, figures) => n + figures.filter((f) => "text" in f).length,
            0
          )
        ).toBe(c.texts);

        const box = outlineBox(board);
        const paths = gerberDirs.flatMap((dir) =>
          readdirSync(dir)
            .filter((n) => /\.art$/i.test(n))
            .sort()
            .map((n) => path.join(dir, n))
        );
        expect(paths).toHaveLength(c.films);
        const undrawn = new Set<string>();
        let strokes = 0;
        for (const file of paths) {
          // a film name two folders share is told apart by its folder
          const name = path.relative(gerberDirs[0], file).replace(/^\.\.\//, "");
          const gerber = new Raster(
            box.minX - 1000,
            box.minY - 1000,
            box.maxX + 1000,
            box.maxY + 1000,
            PIXEL
          );
          const film = drawGerber(readFileSync(file, "latin1"), gerber);
          // some sets state the layout with the folder it was plotted from
          expect(film.layoutName.split("/").pop(), name).toBe(c.layout);
          expect(film.mode, name).toBe("Positive");
          expect(film.unsupported, name).toEqual(c.mirrored?.includes(name) ? ["MIA1B0"] : []);
          const [document, texts] = [gerber.like(), gerber.like()];
          const drawn = drawFilm(board, film.layers, document, {
            undefinedLineWidth: film.undefinedLineWidth,
            texts,
          });
          for (const layer of drawn.undrawn) undrawn.add(layer);
          strokes += drawn.textStrokes.length;
          // each line of each text is a line the film draws, on the picture and off it
          expect
            .soft(
              missingDraws(drawn.textStrokes, film.draws, STROKE_REACH),
              `${name}: text lines the film does not draw`
            )
            .toEqual([]);
          const difference = compare(document, gerber, REACH, texts);
          if (process.env.RENDER_REPORT)
            console.log(`${c.name} | ${name} | ${difference.onlyFirst} | ${difference.onlySecond}`);
          expect(difference.filled, name).toBeGreaterThan(0);
          // nothing the document draws is missing from the vendor's plot
          expect.soft(difference.onlyFirst, `${name}: drawn by the document only`).toBe(0);
          const gap = c.gaps?.[name];
          if (!gap) expect.soft(difference.onlySecond, `${name}: drawn by the Gerber only`).toBe(0);
          else {
            // the count measured, give or take 2% for arithmetic that differs between machines
            expect.soft(difference.onlySecond, `${name}: ${gap[0]}`).toBeGreaterThan(gap[1] * 0.98);
            expect.soft(difference.onlySecond, `${name}: ${gap[0]}`).toBeLessThan(gap[1] * 1.02);
          }
        }
        if (process.env.RENDER_REPORT)
          console.log(`${c.name} | undrawn | ${[...undrawn].sort().join("; ")}`);
        expect([...undrawn].sort()).toEqual([...(c.undrawn ?? [])].sort());
        expect(strokes).toBe(c.strokes);
      },
      180_000
    );
  }
});

/**
 * Altium boards: the copper, plane, solder mask and paste films of every fixture board that
 * ships Gerbers, 104 films of ten boards. A film is named by its extension: `GTL` the top
 * layer, `GBL` the bottom, `Gn` the n-th signal layer between them in stack order, `GPn` the
 * n-th plane in stack order, `GTS` and `GBS` the solder masks, `GTP` and `GBP` the pastes.
 * The three plane films and 36 of the 38 mask and paste films have no differing pixel at all.
 *
 * A plane film draws the copper removed from its plane: what is drawn on the layer, and at
 * each hole the thermal where a pour of the hole's net holds it, the antipad anywhere else.
 *
 * A mechanical film `GMn` is mechanical layer n and `GKO` the keep-out layer, each drawn with
 * the pads a footprint holds on that layer: the 435 flashes of one LimeSDR-USB assembly film
 * are such pads. What a film holds outside the board's outline (notes, tables, a title
 * block) is outside the picture and is not compared.
 *
 * A text the document states without the lines that draw it (a TrueType font, a stroke font
 * or a character not measured, a text set in a frame) is left out of both pictures with a
 * box along its line. A text set in a frame runs on past that box, down the frame, and the
 * document has no place for the frame: what such texts draw outside their box is a gap, with
 * its count of pixels. Inner-layer films are plotted with unconnected pads
 * left out, a setting of the film; a pad the film keeps and this test leaves out is the
 * second gap. The third is one pad of the NFC-WISP board, a square turned 45 degrees on the
 * bottom: the board holds it 0.43 mm wide with a mask opening, and the Gerber films and the
 * ODB++ job beside them draw it 0.52 mm wide with no opening in mask or paste, so those
 * outputs are of another state of that pad. The designator of that part is on the bottom
 * overlay film at another place than the board holds it. These are the only places a film
 * lacks pixels the document draws (`extra`).
 *
 * Each line of each text is also looked up among the lines its film's file draws, as on the
 * Allegro boards: 191,732 lines on 38 films of nine boards (`strokes`). A line is found when a
 * draw has both its ends and its width within one step of the film's coordinates: 0.1 µm on
 * the four LimeSDR-USB sets, 0.254 µm on three boards, 2.54 µm on two. Every line is a draw of
 * its film but the 13 of that one designator (`moved`).
 */
type AltiumGap =
  | "texts set in a frame"
  | "pad the film keeps"
  | "a pad the outputs hold differently"
  | "a designator the outputs place elsewhere";

interface AltiumCase {
  name: string;
  board: string;
  gerbers: string;
  films: number;
  gaps?: Record<string, [AltiumGap, number]>;
  /** Pixels the document draws and a film does not, by film. */
  extra?: Record<string, [AltiumGap, number]>;
  /** Films that draw nothing but texts stated without lines: the board has nothing else there either. */
  empty?: string[];
  /**
   * The layer each mechanical or keep-out film draws, by the name the board gives it: `GMn` is
   * mechanical layer n, `GKO` the keep-out layer.
   */
  drawn?: Record<string, string>;
  /**
   * Where the board's origin is on the films, in micrometres, for films plotted from the
   * absolute origin: a setting of the plot, which the board file does not hold.
   */
  origin?: [number, number];
  /** How many lines the texts on the board's films hold. */
  strokes: number;
  /** Lines of a designator the outputs place elsewhere, by film: the film does not draw them there. */
  moved?: Record<string, number>;
}

const FRAMED = "texts set in a frame";

const ALTIUM_CASES: AltiumCase[] = [
  {
    name: "temperatureSensor",
    board:
      "cadence/LAUNCHXL-CC1310/hardware/devices/temperatureSensor/temperatureSensor/PCB/temperatureSensor.PcbDoc",
    gerbers:
      "cadence/LAUNCHXL-CC1310/hardware/devices/temperatureSensor/temperatureSensor/Project Outputs for temperatureSensor",
    films: 13,
    strokes: 841,
    gaps: { GTO: [FRAMED, 29657], GBO: [FRAMED, 26662] },
    drawn: {
      GKO: "Keep-Out Layer",
      GM1: "Mechanical 1",
      GM10: "Mechanical 10",
      GM13: "Mechanical 13",
      GM15: "Mechanical 15",
    },
    empty: ["GM10"],
  },
  {
    name: "nRF52840 development board",
    board:
      "altium/nRF52840-Development-Kit/PCA10056-nRF52840 Development Board 3_0_3/Altium Designer files/400236.PcbDoc",
    gerbers:
      "altium/nRF52840-Development-Kit/PCA10056-nRF52840 Development Board 3_0_3/Production files/GERBER",
    films: 15,
    strokes: 11676,
    gaps: { GTO: [FRAMED, 3115] },
    drawn: {
      GM1: "Board Outline",
      GM7: "Top Assembly",
      GM8: "Bottom Assembly",
      GM11: "Top Impedance",
      GM16: "Top Via Capping",
    },
    // two TrueType texts and nothing else: the figures two bottom-side footprints hold on
    // mechanical layer 18 are on no film of the set
    empty: ["GM16"],
  },
  {
    name: "nRF52840 NFC antenna",
    board:
      "altium/nRF52840-Development-Kit/PCA64110-NFC antenna flexprint 1_0_1/Altium Designer files/400148.PcbDoc",
    gerbers:
      "altium/nRF52840-Development-Kit/PCA64110-NFC antenna flexprint 1_0_1/Production files/GERBER",
    films: 12,
    strokes: 0,
    empty: ["GBS", "GTP", "GBP", "GBO"],
    gaps: { GM4: [FRAMED, 9] },
    drawn: { GM1: "Mechanical 1", GM4: "Mechanical 4", GM5: "Mechanical 5", GM6: "Mechanical 6" },
  },
  {
    name: "aberrant sound module",
    board: "altium/aberrant-sound-module/PCB/main_board.PcbDoc",
    gerbers:
      "altium/aberrant-sound-module/Project Outputs for aberrant_sound_module/aberrant_sound_module 1.0.0",
    films: 7,
    strokes: 3579,
    drawn: { GM15: "PCB_Contour" },
  },
  {
    name: "Infinity ESC",
    board: "odbpp/altium-infinity-esc/ESC.PcbDoc",
    gerbers: "odbpp/altium-infinity-esc/Gerber",
    films: 11,
    strokes: 2666,
    drawn: { GKO: "Keep-Out Layer" },
    origin: [5271.9912 * 25.4, 2100 * 25.4],
  },
  {
    name: "NFC-WISP",
    board: "odbpp/altium-nfc-wisp/nfc-epd.PcbDoc",
    gerbers: "odbpp/altium-nfc-wisp/Gerber Files",
    films: 11,
    strokes: 3000,
    moved: { GBO: 13 },
    drawn: { GKO: "Keep-Out Layer" },
    gaps: {
      GBO: ["a designator the outputs place elsewhere", 410],
      G1: ["pad the film keeps", 44],
      GBL: ["a pad the outputs hold differently", 8],
    },
    extra: {
      GBO: ["a designator the outputs place elsewhere", 445],
      GBL: ["a pad the outputs hold differently", 45],
      GBP: ["a pad the outputs hold differently", 312],
      GBS: ["a pad the outputs hold differently", 544],
    },
  },
  ...[
    ["plug/1v2", "LimeSDR_1v2", "LimeSDR_1v2", 15576, 2699, 2529, 41414],
    ["plug/1v4", "LimeSDR-USB_1v4", "LimeSDR-USB_1v4_LMS031pad", 9073, 0, 0, 43518],
    ["socket/1v2", "LimeSDR_1v2s", "LimeSDR_1v2s", 15510, 2699, 2529, 41420],
    ["socket/1v4", "LimeSDR-USB_1v4s", "LimeSDR-USB_1v4s_LMS031pad", 8895, 0, 0, 43618],
  ].map(([dir, board, outputs, top, bottom, assembly, strokes]) => ({
    name: `LimeSDR-USB ${dir}`,
    board: `altium/LimeSDR-USB/hardware/${dir}/PCB/${board}.PcbDoc`,
    gerbers: `altium/LimeSDR-USB/hardware/${dir}/Project Outputs for ${outputs}/Gerber`,
    films: 21,
    strokes: strokes as number,
    drawn: { GM1: "Mechanical1", GM14: "ASM BOT", GM15: "ASM TOP" },
    gaps: {
      G4: ["pad the film keeps", 50],
      GTO: [FRAMED, top as number],
      ...(bottom ? { GBO: [FRAMED, bottom as number] } : {}),
      ...(assembly ? { GM15: [FRAMED, assembly as number] } : {}),
    } as AltiumCase["gaps"],
  })),
];

describe("Altium boards drawn from the document match their copper, plane, mask, paste, overlay and mechanical films", () => {
  it("lists 153 films", () => {
    expect(ALTIUM_CASES.reduce((n, c) => n + c.films, 0)).toBe(153);
  });

  for (const c of ALTIUM_CASES) {
    const root = path.resolve(import.meta.dirname, "../fixtures");
    const [boardPath, dir] = [path.join(root, c.board), path.join(root, c.gerbers)];
    it.skipIf(!existsSync(boardPath) || !existsSync(dir))(
      c.name,
      async () => {
        const loaded = await loadBoard(boardPath, nodeFileReader);
        if (typeof loaded === "string") throw new Error(loaded);
        const board = loaded.board;
        const box = outlineBox(board);
        const copper = board.layers.filter((l) => l.type === "copper");
        const signal = copper.filter((l) => !l.plane);
        const planes = copper.filter((l) => l.plane);
        // the mask and the paste of the top come first among the layers of their type
        const sided = (type: string, side: number): string | undefined =>
          board.layers.filter((l) => l.type === type)[side]?.name;
        const layerOf = (film: string): string | undefined =>
          film === "GTL"
            ? copper[0].name
            : film === "GBL"
              ? copper.at(-1)!.name
              : /^G[TB][SPO]$/.test(film)
                ? sided(
                    { S: "soldermask", P: "paste", O: "silkscreen" }[film[2]]!,
                    film[1] === "T" ? 0 : 1
                  )
                : signal[Number(/^G(\d+)$/.exec(film)?.[1])]?.name;

        const [originX, originY] = c.origin ?? [0, 0];
        let films = 0;
        let strokes = 0;
        for (const file of readdirSync(dir).sort()) {
          const name = path.extname(file).slice(1).toUpperCase();
          const plane = planes[Number(/^GP(\d+)$/.exec(name)?.[1]) - 1]?.name;
          const layer = plane ?? c.drawn?.[name] ?? layerOf(name);
          if (!layer) continue;
          films++;
          const document = new Raster(
            box.minX - 1000,
            box.minY - 1000,
            box.maxX + 1000,
            box.maxY + 1000,
            PIXEL
          );
          // the same sheet, where the film has it
          const gerber = new Raster(
            document.minX + originX,
            document.minY + originY,
            document.minX + originX + document.width * PIXEL,
            document.minY + originY + document.height * PIXEL,
            PIXEL
          );
          const film = drawGerber(readFileSync(path.join(dir, file), "latin1"), gerber);
          expect(film.unsupported, name).toEqual([]);
          // a box around each text the document states without its lines, left out of both pictures
          const texts = document.like();
          // the names a film lists for one layer: its tracks and pours, pads and vias, drawings;
          // a plane film is the copper removed from its layer
          const lists = plane
            ? [`PLANE/${plane}`]
            : [`ETCH/${layer}`, `PIN/${layer}`, `VIA CLASS/${layer}`, layer];
          const drawn = drawFilm(board, lists, document, {
            undefinedLineWidth: 0,
            // an Altium board file does not hold this plot setting, so no layer states it
            suppressUnconnectedPads: /^G\d+$/.test(name),
            texts,
          });
          // the lists above name a layer's drawings twice, so each line of a text is taken once,
          // and placed where the film has the sheet
          const lines = [
            ...new Map(
              drawn.textStrokes.map(([a, b, w]): [string, Draw] => [
                `${a} ${b} ${w}`,
                [[a[0] + originX, a[1] + originY], [b[0] + originX, b[1] + originY], w],
              ])
            ).values(),
          ];
          strokes += lines.length;
          // each line of each text is a line the film draws, to one step of the film's file
          const missing = missingDraws(lines, film.draws, film.resolution);
          if (process.env.RENDER_REPORT)
            console.log(`${c.name} | ${name} | lines ${lines.length} | missing ${missing.length}`);
          expect
            .soft(missing.length, `${name}: text lines the film does not draw`)
            .toBe(c.moved?.[name] ?? 0);
          const difference = compare(document, gerber, REACH, texts);
          if (process.env.RENDER_REPORT)
            console.log(`${c.name} | ${name} | ${difference.onlyFirst} | ${difference.onlySecond}`);
          if (c.empty?.includes(name)) expect(difference.filled, name).toBe(0);
          else expect(difference.filled, name).toBeGreaterThan(0);
          const extra = c.extra?.[name];
          if (!extra)
            expect.soft(difference.onlyFirst, `${name}: drawn by the document only`).toBe(0);
          else {
            expect
              .soft(difference.onlyFirst, `${name}: ${extra[0]}`)
              .toBeGreaterThan(extra[1] * 0.98);
            expect.soft(difference.onlyFirst, `${name}: ${extra[0]}`).toBeLessThan(extra[1] * 1.02);
          }
          const gap = c.gaps?.[name];
          if (!gap) expect.soft(difference.onlySecond, `${name}: drawn by the Gerber only`).toBe(0);
          else {
            expect.soft(difference.onlySecond, `${name}: ${gap[0]}`).toBeGreaterThan(gap[1] * 0.98);
            expect.soft(difference.onlySecond, `${name}: ${gap[0]}`).toBeLessThan(gap[1] * 1.02);
          }
        }
        expect(films).toBe(c.films);
        expect(strokes).toBe(c.strokes);
      },
      180_000
    );
  }
});

// =============================================================================
// KiCad boards
// =============================================================================

/**
 * KiCad boards, checked against the films KiCad's own plotter writes for them
 * (`kicad-cli pcb export gerbers`, kept beside each fixture board in `plots/`). A film is
 * named after its layer, with `.` and space as `_`.
 *
 * The outline film draws the line around the board with the width each line has in the file;
 * the document states the board as an area, drawn here as the line around it at `edgeWidth`.
 */
interface KicadCase {
  name: string;
  /** The board, under test/fixtures/kicad. */
  board: string;
  /** The width of the outline's lines on the film, in micrometres. */
  edgeWidth: number;
  /** Films with a gap: what the film holds that the document does not state, and its pixels. */
  gaps?: Record<string, [string, number]>;
  /** Films the document draws more on: why, and the pixels. */
  extra?: Record<string, [string, number]>;
  /** Per layer: text lines the document states that the film does not draw, with the cause. */
  lostStrokes?: Record<string, number>;
  /** The board has no outline: its film is empty and the document states none. */
  noOutline?: true;
}

const DASHED = "a dashed or dotted line, stated as a solid one";

const KICAD_CASES: KicadCase[] = [
  { name: "cm5-minima", board: "cm5-minima/CM5_MINIMA_3.kicad_pcb", edgeWidth: 50 },
  {
    name: "cynthion-usb-fpga",
    board: "cynthion-usb-fpga/cynthion.kicad_pcb",
    edgeWidth: 150,
    // 8 lines and 4 arcs drawn on the copper layers: not read yet
  },
  {
    name: "easyduino-rp2040",
    board: "easyduino-rp2040/Easyduino_RP2040.kicad_pcb",
    edgeWidth: 100,
  },
  {
    name: "ingame-hid-kicad5",
    board: "ingame-hid-kicad5/board.kicad_pcb",
    edgeWidth: 50,
    // three dimensions of KiCad 5: kicad-cli 10 writes their values anew, in inches ("1.9685 in"
    // for the stored "50.000 mm"), so the film has other characters at the same place
    lostStrokes: { "Dwgs.User": 374 },
  },
  {
    name: "ir-thermometer-kicad5",
    board: "ir-thermometer-kicad5/IR_Thermometer.kicad_pcb",
    edgeWidth: 50,
    noOutline: true,
  },
  {
    name: "kicad-make-test-project",
    board: "kicad-make-test-project/test_project.kicad_pcb",
    edgeWidth: 50,
    gaps: {
      "F.Silkscreen": ["two knockout texts and a table", 19314],
      "User.Drawings": [
        "a leader, a radial and a centre dimension, two texts with a variable",
        9075,
      ],
    },
    // the document states a dashed or dotted line as a solid one
    extra: { "F.Mask": [DASHED, 773], "User.Comments": [DASHED, 346] },
  },
  {
    name: "leftymobo-ham-trx",
    board: "leftymobo-ham-trx/trx_mobo_concept_2.kicad_pcb",
    edgeWidth: 50,
  },
  {
    name: "modular-synth-vco",
    board: "modular-synth-vco/main_VCO_board.kicad_pcb",
    edgeWidth: 100,
  },
  {
    name: "openmd-motordriver",
    board: "openmd-motordriver/OpenMD.kicad_pcb",
    edgeWidth: 50,
    // "V_{BATT}" on each side: subscript markup, stated without its lines
  },
  {
    name: "rdimm-ddr4-tester",
    board: "rdimm-ddr4-tester/data-center-rdimm-ddr4-tester.kicad_pcb",
    edgeWidth: 120,
    // six lines of the outline come from a footprint and are 10 µm wide on the film
    extra: { "Edge.Cuts": ["thinner lines on the film", 216] },
  },
  {
    name: "sensact-inpext-kicad4",
    board: "sensact-inpext-kicad4/sensactInpExt.kicad_pcb",
    edgeWidth: 150,
  },
  {
    name: "usb-switch-hatch-microvia",
    board: "usb-switch-hatch-microvia/USB Switch.kicad_pcb",
    edgeWidth: 200,
    // one text with an accented letter
  },
  {
    name: "wafer-space-cob-mezzanine",
    board: "wafer-space-cob-mezzanine/1x1-mezzanine.kicad_pcb",
    edgeWidth: 50,
    // two texts in the font Audiowide, stated by the polygons the board stores for them; the
    // machine that made the films lacks the font and drew them in another
    gaps: { "B.Silkscreen": ["text drawn in a replacement font on the film", 10103] },
    extra: { "B.Silkscreen": ["text in the board's own font", 20127] },
  },
  {
    name: "yddraig-68k",
    board: "yddraig-68k/yddraig.kicad_pcb",
    edgeWidth: 50,
    // a copyright line on the back copper and on the front silkscreen
  },
];

describe("KiCad boards drawn from the document match their films", () => {
  for (const c of KICAD_CASES) {
    const root = path.resolve(import.meta.dirname, "../fixtures/kicad");
    const boardPath = path.join(root, c.board);
    const dir = path.join(path.dirname(boardPath), "plots");
    it.skipIf(!existsSync(boardPath) || !existsSync(dir))(
      c.name,
      async () => {
        const loaded = await loadBoard(boardPath, nodeFileReader);
        if (typeof loaded === "string") throw new Error(loaded);
        const board = loaded.board;
        // a board with no outline is compared on the box around its components, 10 mm wider
        const places = Object.values(board.components).map((p): BoardPoint => [p.x, p.y]);
        const around = boundsOf([places], false)!;
        const box = (outlineBox(board) as Bounds | undefined) ?? {
          minX: around.minX - 10000,
          minY: around.minY - 10000,
          maxX: around.maxX + 10000,
          maxY: around.maxY + 10000,
        };
        const stem = path.basename(boardPath, ".kicad_pcb");
        let films = 0;
        let strokes = 0;
        for (const layer of board.layers.filter((l) => l.type === "outline")) {
          const file = path.join(dir, `${stem}-${layer.name.replace(/[. ]/g, "_")}.gbr`);
          if (!existsSync(file)) continue;
          films++;
          const document = new Raster(
            box.minX - 1000,
            box.minY - 1000,
            box.maxX + 1000,
            box.maxY + 1000,
            PIXEL
          );
          if (c.noOutline) {
            expect(board.drawings?.[layer.name]).toBeUndefined();
            expect(drawGerber(readFileSync(file, "latin1"), document).draws).toEqual([]);
            continue;
          }
          const gerber = document.like();
          const film = drawGerber(readFileSync(file, "latin1"), gerber);
          expect(film.unsupported, layer.name).toEqual([]);
          drawFilm(board, [layer.name], document, { undefinedLineWidth: c.edgeWidth });
          const difference = compare(document, gerber, REACH);
          if (process.env.RENDER_REPORT)
            console.log(
              `${c.name} | ${layer.name} | ${difference.filled} | ${difference.onlyFirst} | ${difference.onlySecond}`
            );
          expect(difference.filled, layer.name).toBeGreaterThan(0);
          expect
            .soft(
              difference.onlyFirst,
              `${layer.name}: ${c.extra?.[layer.name]?.[0] ?? "drawn by the document only"}`
            )
            .toBe(c.extra?.[layer.name]?.[1] ?? 0);
          const gap = c.gaps?.[layer.name];
          if (!gap)
            expect.soft(difference.onlySecond, `${layer.name}: drawn by the film only`).toBe(0);
          else expect.soft(difference.onlySecond, `${layer.name}: ${gap[0]}`).toBe(gap[1]);
        }
        expect(films).toBe(1);

        // Every other layer with a film: the tracks, vias, zone fills, pads, drawings and texts the
        // document states, against the film, both ways.
        for (const layer of board.layers) {
          if (layer.type === "outline") continue;
          const conductive =
            layer.type === "paste" || layer.type === "soldermask" || layer.type === "copper";
          const file = path.join(dir, `${stem}-${layer.name.replace(/[. ]/g, "_")}.gbr`);
          if (!existsSync(file)) continue;
          const document = new Raster(
            box.minX - 1000,
            box.minY - 1000,
            box.maxX + 1000,
            box.maxY + 1000,
            PIXEL
          );
          const gerber = document.like();
          const film = drawGerber(readFileSync(file, "latin1"), gerber);
          expect(film.unsupported, layer.name).toEqual([]);
          const drawn = drawFilm(
            board,
            conductive
              ? [`ETCH/${layer.name}`, `PIN/${layer.name}`, `VIA CLASS/${layer.name}`, layer.name]
              : [`PIN/${layer.name}`, layer.name],
            document,
            { undefinedLineWidth: 0 }
          );
          // each line of each text is a line the film draws, on the picture and off it
          strokes += drawn.textStrokes.length;
          const lost = missingDraws(drawn.textStrokes, film.draws, STROKE_REACH).length;
          if (process.env.RENDER_REPORT && lost)
            console.log(
              `${c.name} ! ${layer.name} ! ${lost} of ${drawn.textStrokes.length} text lines not on the film`
            );
          expect
            .soft(lost, `${layer.name}: text lines the film does not draw`)
            .toBe(c.lostStrokes?.[layer.name] ?? 0);
          const difference = compare(document, gerber, REACH);
          if (process.env.RENDER_REPORT)
            console.log(
              `${c.name} | ${layer.name} | ${difference.filled} | ${difference.onlyFirst} | ${difference.onlySecond}`
            );
          const key = `${layer.name}`;
          expect
            .soft(
              difference.onlyFirst,
              `${key}: ${c.extra?.[key]?.[0] ?? "drawn by the document only"}`
            )
            .toBe(c.extra?.[key]?.[1] ?? 0);
          expect
            .soft(
              difference.onlySecond,
              `${key}: ${c.gaps?.[key]?.[0] ?? "drawn by the film only"}`
            )
            .toBe(c.gaps?.[key]?.[1] ?? 0);
        }
        if (process.env.RENDER_REPORT) console.log(`${c.name} # ${strokes} text lines`);
      },
      180_000
    );
  }
});

// =============================================================================
// ODB++ jobs
// =============================================================================

/**
 * ODB++ jobs, checked against the Gerber films written from the same Altium board: the job
 * and the films are two outputs of one tool for one board, so every figure of a film is
 * one a layer of the job states. A film is matched to the job's layer by the layer's
 * place in the matrix, as the Altium boards above match theirs.
 */
interface OdbCase {
  name: string;
  /** The job, under test/fixtures/odbpp. */
  job: string;
  gerbers: string;
  films: number;
  /** The job's layer each keep-out or mechanical film draws. */
  drawn?: Record<string, string>;
  /** Where the job's origin is on the films, in micrometres. */
  origin?: [number, number];
  gaps?: Record<string, [string, number]>;
  extra?: Record<string, [string, number]>;
}

const ODB_CASES: OdbCase[] = [
  {
    // nine films agree with no differing pixel either way
    name: "NFC-WISP",
    job: "altium-nfc-wisp/odb",
    gerbers: "altium-nfc-wisp/Gerber Files",
    films: 11,
    drawn: { GKO: "KEEPOUT" },
    // the job states every pad of the inner layer, and the film leaves out the unconnected
    // ones: the job's layer and the board's agree with no differing pixel when the board is
    // drawn with all its pads
    extra: { G1: ["pads of an inner layer the film leaves out", 85660] },
    // the film of the plane fills the inside of a slot cut in the board; the job draws the
    // pullback around the slot on the plane and the slot itself on its rout layer
    gaps: { GP1: ["the inside of a board cutout", 57142] },
  },
];

describe("ODB++ jobs drawn from the document match the films of the same board", () => {
  for (const c of ODB_CASES) {
    const root = path.resolve(import.meta.dirname, "../fixtures/odbpp");
    const [jobPath, dir] = [path.join(root, c.job), path.join(root, c.gerbers)];
    it.skipIf(!existsSync(jobPath) || !existsSync(dir))(
      c.name,
      async () => {
        const loaded = await loadBoard(jobPath, nodeFileReader);
        if (typeof loaded === "string") throw new Error(loaded);
        const board = loaded.board;
        const box = outlineBox(board);
        const copper = board.layers.filter((l) => l.type === "copper");
        const signal = copper.filter((l) => !l.plane);
        const planes = copper.filter((l) => l.plane);
        const sided = (type: string, side: number): string | undefined =>
          board.layers.filter((l) => l.type === type)[side]?.name;
        const layerOf = (film: string): string | undefined =>
          film === "GTL"
            ? copper[0].name
            : film === "GBL"
              ? copper.at(-1)!.name
              : /^G[TB][SPO]$/.test(film)
                ? sided(
                    { S: "soldermask", P: "paste", O: "silkscreen" }[film[2]]!,
                    film[1] === "T" ? 0 : 1
                  )
                : signal[Number(/^G(\d+)$/.exec(film)?.[1])]?.name;
        const [originX, originY] = c.origin ?? [0, 0];
        let films = 0;
        for (const file of readdirSync(dir).sort()) {
          const name = path.extname(file).slice(1).toUpperCase();
          const plane = planes[Number(/^GP(\d+)$/.exec(name)?.[1]) - 1]?.name;
          const layer = plane ?? c.drawn?.[name] ?? layerOf(name);
          if (!layer) continue;
          films++;
          const document = new Raster(
            box.minX - 1000,
            box.minY - 1000,
            box.maxX + 1000,
            box.maxY + 1000,
            PIXEL
          );
          const gerber = new Raster(
            document.minX + originX,
            document.minY + originY,
            document.minX + originX + document.width * PIXEL,
            document.minY + originY + document.height * PIXEL,
            PIXEL
          );
          const film = drawGerber(readFileSync(path.join(dir, file), "latin1"), gerber);
          expect(film.unsupported, name).toEqual([]);
          // the film of a plane is the copper removed: the layer's drawings, and each hole's
          // antipad or thermal from its padstack, as a board's own plane is drawn
          const lists = plane
            ? [`PLANE/${layer}`]
            : [`ETCH/${layer}`, `PIN/${layer}`, `VIA CLASS/${layer}`, layer];
          drawFilm(board, lists, document, { undefinedLineWidth: 0 });
          const difference = compare(document, gerber, REACH);
          if (process.env.RENDER_REPORT)
            console.log(
              `${c.name} | ${name} | ${layer} | filled ${difference.filled} | job only ${difference.onlyFirst} | film only ${difference.onlySecond}`
            );
          expect(difference.filled, name).toBeGreaterThan(0);
          const extra = c.extra?.[name];
          if (!extra) expect.soft(difference.onlyFirst, `${name}: drawn by the job only`).toBe(0);
          else {
            expect
              .soft(difference.onlyFirst, `${name}: ${extra[0]}`)
              .toBeGreaterThan(extra[1] * 0.98);
            expect.soft(difference.onlyFirst, `${name}: ${extra[0]}`).toBeLessThan(extra[1] * 1.02);
          }
          const gap = c.gaps?.[name];
          if (!gap) expect.soft(difference.onlySecond, `${name}: drawn by the film only`).toBe(0);
          else {
            expect.soft(difference.onlySecond, `${name}: ${gap[0]}`).toBeGreaterThan(gap[1] * 0.98);
            expect.soft(difference.onlySecond, `${name}: ${gap[0]}`).toBeLessThan(gap[1] * 1.02);
          }
        }
        expect(films).toBe(c.films);
      },
      180_000
    );
  }
});

/**
 * A job drawn beside the board it was written from, each from its own document: the job's
 * layers of a type are the board's layers of that type, in order. This is the proof for a
 * job in millimetres, whose symbols are sized in micrometres: no fixture job in
 * millimetres has films. The job leaves the unconnected pads off its inner layers, so the
 * board's inner layers are drawn without theirs.
 */
describe("An ODB++ job drawn from the document matches the board it was written from", () => {
  const root = path.resolve(import.meta.dirname, "../fixtures/odbpp/altium-amds-daisy-chain");
  it.skipIf(!existsSync(root))(
    "AMDS daisy chain: copper, mask, paste and silkscreen",
    async () => {
      const [job, source] = await Promise.all(
        ["odb", "pcb-daisy-chain.PcbDoc"].map(async (file) => {
          const loaded = await loadBoard(path.join(root, file), nodeFileReader);
          if (typeof loaded === "string") throw new Error(loaded);
          return loaded.board;
        })
      );
      const box = outlineBox(job);
      const lists = (layer: string) => [
        `ETCH/${layer}`,
        `PIN/${layer}`,
        `VIA CLASS/${layer}`,
        layer,
      ];
      let compared = 0;
      for (const type of ["copper", "soldermask", "paste", "silkscreen"] as const) {
        const [mine, theirs] = [job, source].map((b) => b.layers.filter((l) => l.type === type));
        expect(mine.length, type).toBe(theirs.length);
        for (let k = 0; k < mine.length; k++) {
          const a = new Raster(
            box.minX - 1000,
            box.minY - 1000,
            box.maxX + 1000,
            box.maxY + 1000,
            PIXEL
          );
          const b = a.like();
          drawFilm(job, lists(mine[k].name), a, { undefinedLineWidth: 0 });
          drawFilm(source, lists(theirs[k].name), b, {
            undefinedLineWidth: 0,
            suppressUnconnectedPads: type === "copper" && k > 0 && k < mine.length - 1,
          });
          const difference = compare(a, b, REACH);
          if (process.env.RENDER_REPORT)
            console.log(
              `AMDS | ${mine[k].name} | filled ${difference.filled} | job only ${difference.onlyFirst} | board only ${difference.onlySecond}`
            );
          compared++;
          expect(difference.filled, mine[k].name).toBeGreaterThan(0);
          expect.soft(difference.onlySecond, `${mine[k].name}: drawn by the board only`).toBe(0);
          // the job draws three texts of the top silkscreen as areas; the board's document
          // states them without the lines that draw them
          const texts = type === "silkscreen" && k === 0 ? 126839 : 0;
          expect.soft(difference.onlyFirst, `${mine[k].name}: drawn by the job only`).toBe(texts);
        }
      }
      expect(compared).toBe(10);
    },
    180_000
  );
});
