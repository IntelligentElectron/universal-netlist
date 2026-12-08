/**
 * Allegro boards drawn from their Universal Board document, checked against the Gerber
 * films the same designs ship with.
 *
 * A Gerber film is the vendor tool's own plot of the board, so it is an independent
 * reference for where copper, mask openings and drawings are. Each film is drawn twice on
 * one grid of 25 µm pixels, from the document and from the Gerber file, and the pixels one
 * picture fills with no filled pixel of the other within one pixel are counted.
 *
 * Every film is listed: 68 films of five boards. 44 agree with no differing pixel either
 * way. No film has a pixel the document draws and the Gerber does not. The other 24 hold
 * something the document does not state, each named below with the count of pixels it
 * accounts for. Two pictures that agree do so to within 25 to 50 µm.
 *
 * Text is the one thing left out of the comparison: the document states a text's string,
 * place and size, not its strokes, so a box around each text is ignored in both pictures.
 * `texts` is how many texts a board's document holds. The boxes cover at most 0.8% of what a
 * copper, mask or paste film draws, and up to 82% of a silkscreen or assembly film, where the
 * comparison is of the lines and shapes between the texts.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { loadBoard } from "../../src/boards/load.js";
import { nodeFileReader } from "../../src/parsers/context.js";
import { boundsOf, joinBounds, type Bounds } from "../../src/boards/measure.js";
import { placedPads, netsByPin } from "../../src/boards/view.js";
import type { UniversalBoard } from "../../src/boards/universal-board.js";
import { Raster, compare, drawFilm, drawGerber } from "../helpers/board-render.js";

const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/cadence");
const PIXEL = 25;
const REACH = 1;

/** What a film holds that the document does not state. */
type Gap =
  /** Pads whose shape is a drawn outline or a rounded rectangle; a 16.x board's padstacks state circles, rectangles and ovals only. */
  | "pad shapes"
  /** Mask and paste openings; a 16.x board's padstacks state copper pads only. */
  | "mask and paste pads"
  /** Drill symbols and the drill chart; the document states each hole, not the symbol drawn for it. */
  | "drill drawing";

interface BoardCase {
  name: string;
  board: string;
  /** The folders of the design that hold films. */
  gerbers: string[];
  /** The `Layout Name` every film of the set states. */
  layout: string;
  /** Texts in the document's drawings. */
  texts: number;
  /** The drill files, and how many round holes they and the document state. */
  drills: string[];
  holes: { drillFiles: number; document: number };
  /**
   * Films plotted with unconnected pads left out: a setting of the film, which the document
   * does not carry. The film leaves out a pad on an inner layer of its padstack when no
   * track of its net ends on it and no pour of its net touches it.
   */
  suppressed?: string[];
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
    texts: 5510,
    drills: ["BeagleBone-Black/MFG/BeagleBone Black_PCB_RevC_no_logo_210401-1-6.drl"],
    holes: { drillFiles: 991, document: 991 },
    suppressed: ["lyr2.art", "lyr5.art"],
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
    texts: 3560,
    drills: ["CutiePi/CutiePi_V2_3_TapeOut/CutiePi_V2_3_CAM/cutiepi_v2_3-1-6.drl"],
    // the ten more are 0.6 and 0.65 mm holes of slotted pads, which the rout file cuts
    holes: { drillFiles: 1162, document: 1172 },
    gaps: {
      "top.art": ["pad shapes", 1022],
      "solder_top.art": ["mask and paste pads", 1701345],
      "solder_bot.art": ["mask and paste pads", 514690],
      "CutiePi_V2_3_SMT/paste_top.art": ["mask and paste pads", 798268],
      "drill-1-6.art": ["drill drawing", 30881],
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
    texts: 635,
    drills: ["NCdrill-1-4.drl", "NCdrill-1-4-np.drl"].map(
      (n) => `LAUNCHXL-CC1310/doc/hardware/cc1310/cc1310emk/swrc315_design_files/drill/${n}`
    ),
    holes: { drillFiles: 262, document: 262 },
    gaps: {
      "Top.art": ["pad shapes", 22316],
      "soldmask_top.art": ["mask and paste pads", 164878],
      "soldmask_bottom.art": ["mask and paste pads", 139642],
      "assembly/paste_top.art": ["mask and paste pads", 112910],
      "assembly/paste_bottom.art": ["mask and paste pads", 79500],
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
    texts: 2385,
    drills: ["LAUNCHXL-CC1310-1-4.drl", "LAUNCHXL-CC1310-1-4-np.drl"].map(
      (n) => `LAUNCHXL-CC1310/doc/hardware/cc1310/launchpad/design_files/PCB/Drill/${n}`
    ),
    // the two more are 0.6 mm holes
    holes: { drillFiles: 613, document: 615 },
    gaps: {
      "LAUNCHXL-CC1310_Top.art": ["pad shapes", 105591],
      "LAUNCHXL-CC1310_soldmask_top.art": ["mask and paste pads", 952802],
      "LAUNCHXL-CC1310_soldmask_bottom.art": ["mask and paste pads", 457598],
      "LAUNCHXL-CC1310_paste_top.art": ["mask and paste pads", 372819],
      "LAUNCHXL-CC1310_paste_bottom.art": ["mask and paste pads", 14128],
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
    texts: 9126,
    drills: ["1-2", "1-3", "1-6"].map(
      (span) => `BeagleBoard-xM/PCB/GERBER/DRILL/BeagleBoard_xM_RevC1_NCDRILL_${span}.tap`
    ),
    // the six more are three 0.711 mm and three 1.016 mm holes
    holes: { drillFiles: 1646, document: 1652 },
    suppressed: ["lyr2", "lyr3", "lyr4", "lyr5"].map((l) => `xM_RevC1_${l}.art`),
    gaps: {
      "xM_RevC1_lyr6.art": ["pad shapes", 494],
      "xM_RevC1_smc.art": ["mask and paste pads", 2143613],
      "xM_RevC1_sms.art": ["mask and paste pads", 1902821],
      "xM_RevC1_spc.art": ["mask and paste pads", 1018549],
      "xM_RevC1_sps.art": ["mask and paste pads", 519390],
      "xM_RevC1_fab1.art": ["drill drawing", 359021],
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
  it("lists 68 films, 44 of them with no gap", () => {
    expect(CASES.reduce((n, c) => n + c.films, 0)).toBe(68);
    expect(CASES.reduce((n, c) => n + c.films - Object.keys(c.gaps ?? {}).length, 0)).toBe(44);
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
            suppressUnconnectedPads: c.suppressed?.includes(name),
            texts,
          });
          for (const layer of drawn.undrawn) undrawn.add(layer);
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
      },
      180_000
    );
  }
});
