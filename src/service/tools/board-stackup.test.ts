import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { BoardStackupResult, DesignOverview } from "../../boards/types.js";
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
const stackup = async (file: string) => (await queryStackup(file, context)) as BoardStackupResult;
const boardStackup = async (file: string) => (await queryStackup(file, context)) as BoardStackup;
const isCopper = (type: string) => type === "conductor" || type === "plane";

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
    const result = await stackup(RevC);
    expect(result).toMatchObject({ ipc2581Revision: "C", units: "MICRON", totalThickness: 1193.8 });
    expect(result.layers).toHaveLength(11);
    expect(result.layers[0]).toEqual({
      name: "TOP",
      type: "conductor",
      thickness: 25.4,
      material: "COPPER",
      dielectricConstant: 1,
      lossTangent: 0,
      attributes: { CONDUCTIVITY: "595900.000 MHO/CM", LAYER_EMBEDDED_STATUS: "NOT_EMBEDDED" },
    });
    expect(result.layers[1]).toMatchObject({
      name: "DIELECTRIC_INDEX_2",
      type: "dielectric",
      thickness: 203.2,
      material: "FR-4",
      dielectricConstant: 4.5,
      lossTangent: 0.035,
    });
    expect(result.layers[2]).toMatchObject({ name: "GND", type: "plane" });
  });

  it.skipIf(!existsSync(RevA))("reads RevA layers through their own attributes", async () => {
    const result = await stackup(RevA);
    expect(result).toMatchObject({ ipc2581Revision: "A", totalThickness: 1168.4 });
    expect(result.layers).toHaveLength(13);
    expect(result.layers[0]).toMatchObject({
      name: "SURFACE1",
      type: "surface",
      thickness: 0,
      material: "AIR",
      dielectricConstant: 1,
    });
    expect(result.layers[2]).toMatchObject({
      name: "DIELECTRIC1",
      type: "dielectric",
      thickness: 203.2,
      material: "FR-4",
      dielectricConstant: 4.5,
      lossTangent: 0.035,
    });
  });

  it.skipIf(!existsSync(Zuken))(
    "gives a row to each conductor group a Zuken file writes",
    async () => {
      const result = await stackup(Zuken);
      expect(result.totalThickness).toBe(1620);
      expect(
        result.layers.filter((l) => isCopper(l.type)).map((l) => [l.name, l.thickness])
      ).toEqual(Array.from({ length: 8 }, (_, i) => [`Conductive${i + 1}`, 18]));
    }
  );

  it("agrees with get_board_overview's layers on every fixture file", async () => {
    // The overview lists layers in the file's own order, without their function, so each
    // stackup conductor must appear there, in the same order.
    for (const file of boardsUnder(IPC, ".xml")) {
      const overview = (await getDesignOverview(file, context)) as DesignOverview;
      const names = overview.layers.map((l) => l.name);
      const copper = (await stackup(file)).layers
        .filter((l) => isCopper(l.type))
        .map((l) => l.name);
      const positions = copper.map((name) => names.indexOf(name));
      // testcase6 lists BOTTOM first; the Zuken file is one line, of which the overview reads one layer
      if (/testcase6|Zuken/.test(file)) continue;
      expect(
        positions.every((p) => p >= 0),
        file
      ).toBe(true);
      expect(
        [...positions].sort((a, b) => a - b),
        file
      ).toEqual(positions);
    }
  }, 120_000); // reads every fixture board through two tools

  it("refuses a file that is neither a board nor IPC-2581", async () => {
    expect(await queryStackup(path.join(FIXTURES, "README.md"), context)).toEqual({
      error: `'${path.join(FIXTURES, "README.md")}' is not an XML file`,
    });
  });
});
