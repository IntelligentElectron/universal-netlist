import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { serviceContextFromEnvironment } from "../context.js";
import { getDesignOverview, type BoardOverview } from "./board-overview.js";
import { queryStackup, type BoardStackup } from "./board-stackup.js";

const context = serviceContextFromEnvironment();
const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures");
const CADENCE = path.join(FIXTURES, "cadence");
const IPC = path.join(FIXTURES, "ipc2581");
const J401 = path.join(
  CADENCE,
  "OSHW-Jetson-Series/reComputer Jetson carrier board/reComputer J401/Layout/reComputer J401_V1.0.brd"
);
const BBB = path.join(
  CADENCE,
  "BeagleBone-Black/ALLEGRO/BeagleBone Black_PCB_RevC_No Logo_210401.brd"
);
const CC13 = path.join(
  CADENCE,
  "LAUNCHXL-CC1310/doc/hardware/cc1310/cc1310emk/swrc315_design_files/Cadence/CC13xxEM_5XD_7793_4L.brd"
);
const DUNE = path.join(CADENCE, "dune-gps-interface-board/gps_interface_boardv49dc_downrev.brd");
const boardStackup = async (file: string) => (await queryStackup(file, context)) as BoardStackup;

/** Every board file under a directory, for the tools-agree check. */
const boardsUnder = (dir: string, ext: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, encoding: "utf8" })
        .filter((f) => f.toLowerCase().endsWith(ext))
        .map((f) => path.join(dir, f))
    : [];

describe("get_board_stackup on Allegro boards", () => {
  it("reads the 17.4 cross-section, naming copper rows after the copper layers", async () => {
    const result = await boardStackup(J401);
    expect(result.totalThickness).toBe(1612.4);
    expect(result.layers.map((l) => l.name)).toEqual([
      "TOP",
      "dielectric 1",
      "GND02",
      "dielectric 2",
      "LAY3",
      "dielectric 3",
      "LAY4",
      "dielectric 4",
      "PWR05",
      "dielectric 5",
      "BOTTOM",
    ]);
    expect(result.layers[0]).toEqual({
      name: "TOP",
      type: "copper",
      opposite: "BOTTOM",
      thickness: 30.48,
      material: "COPPER",
    });
    expect(result.layers[5]).toEqual({
      name: "dielectric 3",
      type: "dielectric",
      thickness: 889,
      material: "FR-4",
      dielectricConstant: 4.5,
      lossTangent: 0.035,
    });
  });

  it("reads the 17.2 cross-section with its planes", async () => {
    const result = await boardStackup(BBB);
    expect(result.totalThickness).toBe(1574.8);
    expect(
      result.layers
        .filter((l) => l.type === "copper")
        .map((l) => [l.name, l.plane ?? false, l.thickness])
    ).toEqual([
      ["TOP", false, 60.96],
      ["LYR2_GND", true, 30.48],
      ["LYR3", false, 30.48],
      ["LYR4", false, 30.48],
      ["LYR5_PWR", true, 30.48],
      ["BOTTOM", false, 60.96],
    ]);
    // the two plane layers are drawn without their unconnected pads
    expect(result.layers.filter((l) => l.unconnectedPads === false).map((l) => l.name)).toEqual([
      "LYR2_GND",
      "LYR5_PWR",
    ]);
  });

  it("lists only the copper layers of a board whose cross-section is not decoded", async () => {
    expect(await boardStackup(CC13)).toEqual({
      layers: [
        { name: "TOP", type: "copper", opposite: "BOTTOM" },
        { name: "L2", type: "copper", opposite: "L3" },
        { name: "L3", type: "copper", opposite: "L2" },
        { name: "BOTTOM", type: "copper", opposite: "TOP" },
      ],
    });
  });

  it("counts only copper on a board that lists its dielectrics among the copper subclasses", async () => {
    // 23 entries in the board's copper subclass list: 8 conductors and planes, 15 dielectrics.
    const { layers } = await boardStackup(DUNE);
    // the cross-section adds a soldermask row on each side
    expect(
      layers.filter((l) => l.type === "dielectric" && l.material !== "SOLDERMASK")
    ).toHaveLength(15);
    expect(
      layers.filter((l) => l.type === "copper").map((l) => [l.name, l.plane ?? false])
    ).toEqual([
      ["TOP", false],
      ["GND1", true],
      ["SIG", false],
      ["GND2", true],
      ["PWR1", true],
      ["PWR2", true],
      ["GND3", true],
      ["BOTTOM", false],
    ]);
  });

  it("gives the first layers of get_board_overview on every fixture board", async () => {
    const boards = boardsUnder(CADENCE, ".brd");
    expect(boards.length).toBeGreaterThanOrEqual(11);
    for (const board of boards) {
      const overview = (await getDesignOverview(board, context)) as BoardOverview;
      const { layers } = await boardStackup(board);
      expect(
        overview.layers.slice(0, layers.length).map(({ items: _, ...layer }) => layer),
        board
      ).toEqual(layers);
      // no layer after the stack is copper or dielectric
      expect(
        overview.layers.slice(layers.length).filter((l) => /copper|dielectric/.test(l.type)),
        board
      ).toEqual([]);
    }
  }, 120_000); // reads every fixture board through two tools
});

describe("get_board_stackup on IPC-2581 files", () => {
  const RevC = path.join(IPC, "testcase3-RevC.xml");
  const RevA = path.join(IPC, "testcase3-RevA.xml");
  const Zuken = path.join(IPC, "testcase4-RevA-Zuken.xml");

  it.skipIf(!existsSync(RevC))("reads RevC layers through their Spec", async () => {
    const result = await boardStackup(RevC);
    // the sum of the sheets; the file states 1193.8 for the whole stack beside them
    expect(result.totalThickness).toBe(1168.4);
    expect(result.layers).toHaveLength(11);
    expect(result.layers.slice(0, 3)).toEqual([
      { name: "TOP", type: "copper", thickness: 25.4, material: "COPPER", opposite: "BOTTOM" },
      {
        name: "DIELECTRIC_INDEX_2",
        type: "dielectric",
        thickness: 203.2,
        material: "FR-4",
        dielectricConstant: 4.5,
        lossTangent: 0.035,
      },
      {
        name: "GND",
        type: "copper",
        thickness: 25.4,
        material: "COPPER",
        plane: true,
        opposite: "VCC",
      },
    ]);
  });

  it.skipIf(!existsSync(RevA))("reads RevA layers through their own attributes", async () => {
    const result = await boardStackup(RevA);
    expect(result.totalThickness).toBe(1168.4);
    // the two rows of air the file puts around the stack are no layers of the board
    expect(result.layers).toHaveLength(11);
    expect(result.layers[1]).toEqual({
      name: "DIELECTRIC1",
      type: "dielectric",
      thickness: 203.2,
      material: "FR-4",
      dielectricConstant: 4.5,
      lossTangent: 0.035,
    });
  });

  it.skipIf(!existsSync(Zuken))(
    "states the copper of a file that gives its dielectrics no thickness, and no total",
    async () => {
      const result = await boardStackup(Zuken);
      expect(result.layers.map((l) => [l.name, l.type, l.thickness])).toEqual(
        Array.from({ length: 8 }, (_, i) => [`Conductive${i + 1}`, "copper", 18])
      );
      expect(result.totalThickness).toBeUndefined();
    }
  );

  it("refuses a file that is no board", async () => {
    expect(await queryStackup(path.join(FIXTURES, "README.md"), context)).toEqual({
      error: `'${path.join(FIXTURES, "README.md")}' is not a board file: a board is an Allegro .brd, an IPC-2581 .xml, an Altium .PcbDoc, a KiCad .kicad_pcb, a Universal Board .board.json, or an ODB++ job as a folder or a .zip, .tgz or .tar archive.`,
    });
  });
});
