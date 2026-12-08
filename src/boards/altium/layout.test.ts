import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { serviceContextFromEnvironment } from "../../service/context.js";
import { callTool } from "../../tools/index.js";
import { loadBoard } from "../load.js";
import type { BoardLayout } from "../model.js";
import type { BoardOverview } from "../../service/tools/board-overview.js";
import { layerOfToken, readLayers, readPcbDocLayout, readVertices } from "./layout.js";
import { openPcbDoc } from "./pcbdoc.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures");
const fixture = (relative: string) => path.join(FIXTURES, relative);

const STM32 = fixture("altium/Altium-STM32-PCB/STM32_PCB_Design.PcbDoc");
const LIME = fixture("altium/LimeSDR-USB/hardware/plug/1v4/PCB/LimeSDR-USB_1v4.PcbDoc");
const LIME_ASCII = fixture(
  "altium/LimeSDR-USB/hardware/plug/1v4/Project Outputs for LimeSDR-USB_1v4_LMS031pad/ASCII/PCB/ASCII_LimeSDR-USB_1v4.PcbDoc"
);
const FMC = fixture("altium/fmc-dio-32chlvdsa/PCB-Layout/FMC_DIO_32ch_lvds_a.PcbDoc");
const MISKO = fixture("altium/misko3/Misko 3.PcbDoc");
const BMS = fixture("altium/solarcar-bms/bms_mainboard-1_1.PcbDoc");
const NRF = fixture(
  "altium/nRF52840-Development-Kit/PCA10056-nRF52840 Development Board 3_0_3/Altium Designer files/400236.PcbDoc"
);
const NFC = fixture(
  "altium/nRF52840-Development-Kit/PCA64110-NFC antenna flexprint 1_0_1/Altium Designer files/400148.PcbDoc"
);
const TEMPERATURE = fixture(
  "cadence/LAUNCHXL-CC1310/hardware/devices/temperatureSensor/temperatureSensor/PCB/temperatureSensor.PcbDoc"
);
const ABERRANT = fixture("altium/aberrant-sound-module/PCB/main_board.PcbDoc");

const layout = (file: string): BoardLayout => {
  const doc = openPcbDoc(readFileSync(file), path.basename(file));
  if (typeof doc === "string") throw new Error(doc);
  const read = readPcbDocLayout(doc);
  if (typeof read === "string") throw new Error(read);
  return read;
};
const copper = (file: string) =>
  layout(file).copperLayers.map((l) => (l.plane ? `${l.name} [plane]` : l.name));
const extent = (file: string) => {
  const o = layout(file).outline!;
  return [o.minX, o.minY, o.maxX, o.maxY];
};

describe.skipIf(!existsSync(STM32))("the copper stack of an Altium board", () => {
  it("lists the layers top to bottom under the board's own names", () => {
    expect(copper(STM32)).toEqual(["Top Layer", "L2 (GND)", "L3 (GND)", "Bottom Layer"]);
    expect(copper(LIME)).toEqual([
      "Top",
      ...["L2", "L3", "L4", "L5", "L6", "L7", "L8", "L9", "L10", "L11"],
      "Bottom",
    ]);
    expect(copper(BMS)).toEqual(["L1", "L2", "L3", "L4", "L5", "L6"]);
    expect(copper(MISKO)).toEqual([
      "Top (LS)",
      "Mid 1 (LS)",
      "Mid 2 (GND)",
      "Mid 3 (P/HS)",
      "Mid 4 (GND)",
      "Bottom (HS)",
    ]);
  });

  it("marks internal planes", () => {
    expect(copper(FMC)).toEqual(["Top Layer", "G [plane]", "SUP [plane]", "Bottom Layer"]);
  });

  it("groups the layers in use by family", () => {
    const groups = new Map(layout(MISKO).layers.map((g) => [g.class, g.subclasses]));
    expect([...groups.keys()]).toEqual([
      "COPPER",
      "OVERLAY",
      "PASTE",
      "SOLDER MASK",
      "OTHER",
      "MECHANICAL",
    ]);
    expect(groups.get("OVERLAY")).toEqual(["Top Overlay", "Bottom Overlay"]);
    // Mechanical 5 is in use and Mechanical 8 is switched off; both are named "Bottom Assembly"
    expect(groups.get("MECHANICAL")).toContain("Bottom Assembly");
    expect(groups.get("MECHANICAL")).not.toContain("Bottom Assembly (Mechanical 8)");
  });
});

describe("layer names and tokens", () => {
  const board = {
    LAYER1NAME: "Top",
    LAYER1NEXT: "3",
    LAYER2NAME: "Unused",
    LAYER2NEXT: "0",
    LAYER3NAME: "Top", // the same name as layer 1
    LAYER3NEXT: "39",
    LAYER39NAME: "GND",
    LAYER39NEXT: "32",
    LAYER32NAME: "Bottom",
    LAYER32NEXT: "0",
    LAYER57NAME: "Outline",
    LAYER57MECHENABLED: "FALSE",
    LAYER60NAME: "Outline",
    LAYER60MECHENABLED: "TRUE",
  };

  it("follows the chain of next layers and leaves out a layer outside it", () => {
    expect(readLayers(board).stack).toEqual([1, 3, 39, 32]);
  });

  it("gives the later of two layers with one name Altium's standard name too", () => {
    const layers = readLayers(board);
    expect(layers.stack.map(layers.name)).toEqual(["Top", "Top (Mid-Layer 2)", "GND", "Bottom"]);
    // the mechanical layer in use keeps the name; the one switched off is told apart
    expect(layers.name(60)).toBe("Outline");
    expect(layers.name(57)).toBe("Outline (Mechanical 1)");
    expect(layers.name(33)).toBe("Top Overlay");
  });

  it("stops at a chain that loops", () => {
    expect(
      readLayers({ LAYER1NAME: "A", LAYER1NEXT: "2", LAYER2NAME: "B", LAYER2NEXT: "1" })
    ).toMatchObject({ stack: [1, 2] });
  });

  it("maps a layer token to its layer number", () => {
    expect(
      ["TOP", "MID1", "MID30", "BOTTOM", "TOPOVERLAY", "MECHANICAL13", "MULTILAYER"].map(
        layerOfToken
      )
    ).toEqual([1, 2, 31, 32, 33, 69, 74]);
    expect(["UNKNOWN", "MID31", "MECHANICAL17", "TOP1", undefined].map(layerOfToken)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("the board outline", () => {
  it.skipIf(!existsSync(STM32))("reads a rounded rectangle with its four corner arcs", () => {
    const outline = layout(STM32).outline!;
    expect(outline).toMatchObject({ width: 31000, height: 33000, minX: 77000, minY: 60000 });
    expect(outline.contours).toHaveLength(1);
    const [edge] = outline.contours;
    expect(edge.points).toHaveLength(9);
    expect(edge.points[0]).toEqual(edge.points[8]);
    // four 50 mil corners, travelled clockwise
    expect(edge.arcs).toEqual([
      { index: 2, centerX: 78270, centerY: 91730, clockwise: true },
      { index: 4, centerX: 106730, centerY: 91730, clockwise: true },
      { index: 6, centerX: 106730, centerY: 61270, clockwise: true },
      { index: 8, centerX: 78270, centerY: 61270, clockwise: true },
    ]);
  });

  // Each board's outline against the extent of a Gerber file Altium plotted for it, in the
  // frame of the board origin. The Gerber extents are measured from the plotted coordinates.
  it.skipIf(!existsSync(TEMPERATURE))("matches the keep-out Gerber of a two-layer board", () => {
    // temperatureSensor.GKO spans 0.0..80000.1 by 0.0..45999.9 microns; the origin is 984.252 mil
    expect(extent(TEMPERATURE)).toEqual([0, 0, 80000, 46000]);
  });

  it.skipIf(!existsSync(NRF))("matches the Mechanical 1 Gerber of a four-layer board", () => {
    // 400236.GM1 spans 0.0..136525.0 by 0.0..63500.0 microns
    expect(extent(NRF)).toEqual([0, 0, 136525, 63500]);
  });

  it.skipIf(!existsSync(NFC))("matches the Mechanical 1 Gerber of a flex antenna", () => {
    // 400148.GM1 spans -10607.0..10607.0 by 0.0..58846.7 microns
    expect(extent(NFC)).toEqual([-10607, 0, 10607, 58845]);
  });

  it.skipIf(!existsSync(ABERRANT))("matches the Mechanical 15 Gerber around its origin", () => {
    // main_board.GM15 spans -51000.7..51000.7 by 0.0..125001.0 microns; the origin is 50000 mil
    expect(extent(ABERRANT)).toEqual([-51000, 0, 51000, 125000]);
  });

  const point = (x: number, y: number): [number, number] => [Math.round(x), Math.round(y)];
  const arcRecord = (sa: string, ea: string) => ({
    ...{ KIND0: "1", VX0: "100mil", VY0: "0mil", CX0: "0mil", CY0: "0mil", R0: "100mil" },
    ...{ SA0: sa, EA0: ea, KIND1: "0", VX1: "0mil", VY1: "100mil" },
    ...{ KIND2: "0", VX2: "100mil", VY2: "0mil" },
  });

  it("takes an arc's direction from the end that lies on its vertex", () => {
    // from 0 degrees to 90 degrees: the vertex is at the start angle, so the arc runs counterclockwise
    expect(readVertices(arcRecord("0", "90"), point)).toEqual({
      points: [
        [2540, 0],
        [0, 2540],
        [2540, 0],
      ],
      arcs: [{ index: 1, centerX: 0, centerY: 0, clockwise: false }],
    });
    // the same two vertices with the angles 90 to 360: the vertex is at the end angle, clockwise
    expect(readVertices(arcRecord(" 9.00000000000000E+0001", "360"), point)?.arcs).toEqual([
      { index: 1, centerX: 0, centerY: 0, clockwise: true },
    ]);
  });

  it("draws an arc that does not end on its vertices as the straight span", () => {
    expect(readVertices(arcRecord("180", "270"), point)?.arcs).toBeUndefined();
  });

  it("draws an arc vertex that lacks its radius as the straight span", () => {
    const { R0: _, ...record } = arcRecord("0", "90");
    expect(readVertices(record, point)?.arcs).toBeUndefined();
  });

  it("reads lengths written with a decimal comma, and reports an open list", () => {
    expect(
      readVertices(
        { VX0: "1,5mil", VY0: "0mil", VX1: "10mil", VY1: "0mil", VX2: "10mil", VY2: "2,5mil" },
        point
      )
    ).toEqual({
      points: [
        [38, 0],
        [254, 0],
        [254, 64],
      ],
      closed: false,
    });
  });
});

describe.skipIf(!existsSync(LIME) || !existsSync(LIME_ASCII))(
  "component and net counts against Altium's ASCII export of the same board",
  () => {
    it("reads as many components and nets as the export lists", () => {
      const ascii = readFileSync(LIME_ASCII, "latin1");
      const count = (record: string) => ascii.split(`|RECORD=${record}|`).length - 1;
      const board = layout(LIME);
      expect(count("Component")).toBe(858);
      expect(board.components).toHaveLength(858);
      expect(count("Net")).toBe(627);
      expect(board.nets).toHaveLength(627);
    });
  }
);

describe.skipIf(!existsSync(STM32))("board tools on an Altium .PcbDoc", () => {
  const context = serviceContextFromEnvironment();

  it("get_board_overview gives the release, the layers, the counts and the outline", async () => {
    const r = (await callTool("get_board_overview", { board: STM32 }, context)) as BoardOverview;
    expect(r).toMatchObject({
      origin: {
        type: "vendor",
        source: { vendor: "altium", fileType: ".pcbdoc", formatVersion: "Release 23.6" },
      },
      size: { width: 31000, height: 33000 },
      componentCount: 35,
      netCount: 27,
    });
    expect(r.layers.filter((l) => l.type === "copper")).toMatchObject([
      { name: "Top Layer", opposite: "Bottom Layer" },
      { name: "L2 (GND)", opposite: "L3 (GND)" },
      { name: "L3 (GND)", opposite: "L2 (GND)" },
      { name: "Bottom Layer", opposite: "Top Layer" },
    ]);
    expect(r.outlineCount).toBeGreaterThan(0);
    // layer contents are not read, so no layer states a count that would read as empty
    expect(r.layers.every((l) => !("items" in l))).toBe(true);
    expect(r.notes).toEqual([expect.stringContaining("what the layers hold is not read yet")]);
  });

  it("get_board_overview counts every component of the file", async () => {
    // the file holds 558 components; the document names 124 of them by reference designator
    const r = (await callTool("get_board_overview", { board: FMC }, context)) as BoardOverview;
    expect(r).toMatchObject({ componentCount: 558, netCount: 348 });
  });

  it.skipIf(!existsSync(LIME_ASCII))("reports a file that is not a binary PcbDoc", async () => {
    expect(await callTool("get_board_overview", { board: LIME_ASCII }, context)).toEqual({
      error:
        "'ASCII_LimeSDR-USB_1v4.PcbDoc' is an ASCII PcbDoc. Universal Netlist reads the binary PCB format; save the board as a binary PcbDoc in Altium.",
    });
    expect(
      await callTool("get_board_overview", { board: STM32.replace("Design", "Missing") }, context)
    ).toMatchObject({ error: expect.stringContaining("File not found") });
  });

  it("reads the same bytes under another board extension with that format's reader", async () => {
    const files = { ...context.parser.files, readFile: async () => readFileSync(STM32) };
    expect(await loadBoard("/boards/a.PcbDoc", files)).toMatchObject({
      origin: { source: { vendor: "altium" } },
    });
    // the board kept from the last read is not handed to the Allegro reader's callers
    expect(await loadBoard("/boards/a.brd", files)).toBeTypeOf("string");
    expect(await loadBoard("/boards/a.PcbDoc", files)).toMatchObject({
      origin: { source: { vendor: "altium" } },
    });
  });

  // Each of these is read in a later phase of the Altium reader.
  it.each([
    ["query_board_component", { refdes: "U1" }, "Components and pads"],
    ["query_board_net", { pattern: "GND" }, "Nets and routing"],
    ["query_board_layer", { layer: "Top" }, "Layer contents"],
    ["query_board_footprint", { pattern: "." }, "Footprints and padstacks"],
    ["get_board_stackup", {}, "Layer stack properties"],
    ["get_board_rules", {}, "Design rules"],
  ])("%s says its part is not yet read", async (tool, args, part) => {
    expect(await callTool(tool, { board: STM32, ...args }, context)).toEqual({
      error: `${part} are not yet read for Altium PcbDoc`,
    });
  });
});
