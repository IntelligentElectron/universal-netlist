import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { serviceContextFromEnvironment } from "../../service/context.js";
import { callTool } from "../../tools/index.js";
import { loadBoard, pcbDocNote } from "../load.js";
import { nodeFileReader } from "../../parsers/context.js";
import { ringArea } from "../measure.js";
import { netsByPin, placedPads } from "../view.js";
import { withFailureCause } from "../../telemetry/failure-cause.js";
import type { UniversalBoard } from "../universal-board.js";
import { validateUniversalBoard, toUniversalBoardDocument } from "../universal-board.js";
import type { BoardOverview } from "../../service/tools/board-overview.js";
import {
  componentParameters,
  layerOfToken,
  readLayers,
  readPcbDocDocument,
  readVertices,
  type ParameterCounts,
} from "./document.js";
import { laterMechanical, readArcs, readTracks } from "./primitives.js";
import { openPcbDoc, readStream, readTextRecords, type PcbDoc } from "./pcbdoc.js";
import { readPads, readVias, type Pad, type Via } from "./primitives.js";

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
const ABERRANT_OLDER = fixture("altium/aberrant-sound-module/main_board.PcbDoc");

const read = (file: string) => {
  const doc = openPcbDoc(readFileSync(file), path.basename(file));
  if (typeof doc === "string") throw new Error(doc);
  const document = readPcbDocDocument(doc);
  if (typeof document === "string") throw new Error(document);
  return document;
};
const board = (file: string): UniversalBoard => read(file).board;
const copper = (file: string) =>
  board(file)
    .layers.filter((l) => l.type === "copper")
    .map((l) => (l.plane ? `${l.name} [plane]` : l.name));
const outline = (file: string) => board(file).drawings!.outline;
const extent = (file: string) => {
  const points = outline(file).flatMap((item) => ("points" in item ? item.points : []));
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  // whole micrometres: a Gerber file states the same edge at its own resolution
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(
    (v) => Math.round(v) || 0
  );
};

// the fmc-dio board's split planes take seconds to work out on a loaded runner
describe.skipIf(!existsSync(STM32))(
  "the copper stack of an Altium board",
  { timeout: 60_000 },
  () => {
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

    it("lists the other layers in use after the stack, each with its type and its counterpart", () => {
      const layers = board(MISKO).layers;
      // the board's stack places the paste, overlay and mask of each side around its copper
      expect(layers.slice(0, 3).map((l) => [l.name, l.type, l.opposite])).toEqual([
        ["Top Paste", "paste", "Bottom Paste"],
        ["Top Overlay", "silkscreen", "Bottom Overlay"],
        ["Top Mask", "soldermask", "Bottom Mask"],
      ]);
      expect(layers.slice(14, 18).map((l) => l.name)).toEqual([
        "Bottom Mask",
        "Bottom Overlay",
        "Bottom Paste",
        "Drill Guide",
      ]);
      const copper = layers.filter((l) => l.type === "copper");
      expect(copper[0]).toMatchObject({ name: "Top (LS)", opposite: "Bottom (HS)" });
      expect(copper[1]).toMatchObject({ name: "Mid 1 (LS)", opposite: "Mid 4 (GND)" });
      // Mechanical 5 is in use and Mechanical 8 is switched off; both are named "Bottom Assembly"
      const names = layers.map((l) => l.name);
      expect(names.filter((n) => n.startsWith("Bottom Assembly"))).toEqual(["Bottom Assembly"]);
      expect(names).not.toContain("Multi-Layer");
      expect(layers.at(-1)).toEqual({ name: "outline", type: "outline" });
    });

    it.each([STM32, LIME, FMC, MISKO, BMS])("writes a valid document for %s", (file) => {
      const origin = { type: "vendor", source: { vendor: "altium", fileType: ".pcbdoc" } } as const;
      const document = JSON.parse(
        JSON.stringify(toUniversalBoardDocument(board(file), { origin }))
      );
      expect(() => validateUniversalBoard(document)).not.toThrow();
    });
  }
);

describe("layer names and tokens", () => {
  const record = {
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
    expect(readLayers(record).stack).toEqual([1, 3, 39, 32]);
  });

  it("gives the later of two layers with one name a number after it", () => {
    const layers = readLayers(record);
    expect(layers.stack.map(layers.name)).toEqual(["Top", "Top (2)", "GND", "Bottom"]);
    // the mechanical layer in use keeps the name; the one switched off is told apart
    expect(layers.name(60)).toBe("Outline");
    expect(layers.name(57)).toBe("Outline (2)");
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
    expect(["UNKNOWN", "MID31", "TOP1", undefined].map(layerOfToken)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    // a mechanical layer past 16 has a number of the reader's own, past every layer byte
    expect(layerOfToken("MECHANICAL18")).toBe(laterMechanical(18));
    expect(laterMechanical(18)).toBeGreaterThan(255);
  });
});

describe("the board outline", () => {
  it.skipIf(!existsSync(STM32))("reads a rounded rectangle with its four corner arcs", () => {
    expect(extent(STM32)).toEqual([77000, 60000, 108000, 93000]);
    const [edge] = outline(STM32);
    // a closed area whose last corner arc ends on its first point; four 50 mil corners, clockwise
    expect(Object.keys(edge)).toEqual(["points"]);
    const whole = (edge as { points: Array<Array<number | string>> }).points.map((p) =>
      p.map((v) => (typeof v === "number" ? Math.round(v) : v))
    );
    expect(whole).toEqual([
      [77000, 61270],
      [77000, 91730],
      [78270, 93000, 78270, 91730, "cw"],
      [106730, 93000],
      [108000, 91730, 106730, 91730, "cw"],
      [108000, 61270],
      [106730, 60000, 106730, 61270, "cw"],
      [78270, 60000],
      [77000, 61270, 78270, 61270, "cw"],
    ]);
    // lengths are exact to the file's unit: 3031.4961 mil is 77000.00094 micrometres
    expect((edge as { points: number[][] }).points[0]).toEqual([77000.00094, 61269.99938]);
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

describe.skipIf(!existsSync(ABERRANT_OLDER))("a region of one vertex", () => {
  it("encloses nothing: it is counted and states no figure", () => {
    // the board's one region has an outline of a single vertex, in both region storages
    const { board, leftOut } = read(ABERRANT_OLDER);
    expect(leftOut.emptyRegions).toBe(1);
    expect(leftOut.cutouts).toBe(0);
    const figures = [
      ...Object.values(board.drawings ?? {}).flat(),
      ...Object.values(board.footprints ?? {}).flatMap((f) =>
        Object.values(f.drawings ?? {}).flat()
      ),
    ];
    expect(figures.every((f) => "text" in f || "width" in f || f.points.length >= 3)).toBe(true);
  });
});

describe.skipIf(!existsSync(LIME) || !existsSync(NRF) || !existsSync(ABERRANT))(
  "mask and paste openings",
  () => {
    const strokes = (figures: readonly object[] = []) =>
      figures.flatMap((f) => ("width" in f ? [f.width as number] : []));

    it("opens the mask over a pad by its expansion, and leaves a tented via covered", () => {
      const lime = read(LIME).board;
      const stacks = Object.values(lime.padstacks!);
      // a 0.25 mm pad with the rule's 0.05 mm on every side
      expect(
        stacks.some((s) => {
          const [top, mask] = [s.pads.Top, s.pads.TopSolder];
          return (
            top?.shape === "circle" &&
            mask?.shape === "circle" &&
            Math.abs(mask.width - top.width - 100) < 0.001
          );
        })
      ).toBe(true);
      // the board's vias are tented on both sides but for a few: most via padstacks state copper alone
      const vias = new Set(
        Object.values(lime.copper!)
          .flatMap((c) => c.vias ?? [])
          .map((v) => v.padstack)
      );
      const covered = [...vias].filter((name) => !("TopSolder" in lime.padstacks![name].pads));
      expect(covered.length).toBeGreaterThan(0);
      expect(covered.length).toBeLessThan(vias.size);
    });

    it("states a figure's own opening as the figure and a line of twice the expansion along its edge", () => {
      // 39 regions of the board ask for an opening, by their own value or by the rule; 7 are keepouts
      const lime = read(LIME);
      const [top, bottom] = [lime.board.drawings!.TopSolder, lime.board.drawings!.BottomSolder];
      expect([top.length, strokes(top).length]).toEqual([20, 10]);
      expect([bottom.length, strokes(bottom).length]).toEqual([28, 14]);
      // 3.937 mil and 1.9685 mil on each side
      expect([...new Set(strokes(bottom))].sort()).toEqual([199.9996, 99.9998]);
      expect(lime.leftOut.maskOpenings).toBe(0);
    });

    it("takes an opening by rule from the rule over every object, past one for vias alone", () => {
      // the board's rules: 4 mil for vias first, then 3 mil for everything; the paste rule is 0
      const footprint = read(NRF).board.footprints!["SOT89-150P409X160-3N"];
      expect(strokes(footprint.drawings!["Top Solder"])).toEqual([152.4]);
      expect(footprint.drawings!["Top Paste"].filter((f) => !("width" in f))).toHaveLength(1);
      expect(strokes(footprint.drawings!["Top Paste"])).toEqual([]);
    });

    it("opens the mask over a pad of no size by its expansion alone", () => {
      const stacks = Object.values(read(ABERRANT).board.padstacks!);
      const holes = stacks.filter((s) => Object.keys(s.pads).join() === "Top Solder,Bottom Solder");
      expect(holes.length).toBeGreaterThan(0);
      for (const hole of holes)
        expect(hole.pads["Top Solder"]).toEqual({ shape: "circle", width: 99.9998 });
    });
  }
);

const ESC = fixture("odbpp/altium-infinity-esc/ESC.PcbDoc");
const WISP = fixture("odbpp/altium-nfc-wisp/nfc-epd.PcbDoc");

describe.skipIf(!existsSync(ESC) || !existsSync(WISP))("internal planes", () => {
  /** Whether a point is inside a ring of straight edges. */
  const within = (
    x: number,
    y: number,
    ring: ReadonlyArray<readonly [number, number, ...unknown[]]>
  ) => {
    let inside = false;
    for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
      const [[ax, ay], [bx, by]] = [ring[k], ring[j]];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  };
  /** Every hole that states something for the plane: its net and where it is. */
  const holesOn = (board: UniversalBoard, plane: string) => {
    // a bottom-mounted part's padstack names each layer by its opposite
    const names = [plane, board.layers.find((l) => l.name === plane)?.opposite ?? plane];
    const through = (padstack: string) =>
      names.some((name) => name in (board.padstacks![padstack].antipads ?? {}));
    const nets = netsByPin(board);
    return [
      ...Object.entries(board.copper!).flatMap(([net, c]) =>
        (c.vias ?? []).filter((v) => through(v.padstack)).map((v) => ({ net, x: v.x, y: v.y }))
      ),
      ...Object.keys(board.components).flatMap((refdes) =>
        placedPads(board, refdes, nets)
          .filter((pad) => through(pad.padstack))
          .map((pad) => ({ net: pad.net ?? "", x: pad.x, y: pad.y }))
      ),
    ];
  };
  const poursOn = (board: UniversalBoard, plane: string) =>
    Object.entries(board.copper!).flatMap(([net, c]) =>
      (c.pours ?? []).filter((p) => p.layer === plane).map((pour) => ({ net, pour }))
    );

  it("states a plane as a negative layer, each net's area as a pour, and what is drawn on it as copper removed", () => {
    const { board, leftOut } = read(ESC);
    const planes = board.layers.filter((l) => l.plane);
    expect(planes.map((l) => [l.name, l.type, l.negative])).toEqual([
      ["Ground Plane", "copper", true],
      ["Power Plane", "copper", true],
    ]);
    expect(poursOn(board, "Ground Plane").map((p) => p.net)).toEqual(["GND"]);
    expect(
      poursOn(board, "Power Plane")
        .map((p) => p.net)
        .sort()
    ).toEqual(["12V", "5V", "NetC43_2", "VCC", "VDD"]);
    // the lines that pull the plane back from the board edge, and the 58 that split it
    expect(board.drawings!["Ground Plane"]).toHaveLength(14);
    expect(board.drawings!["Power Plane"]).toHaveLength(68);
    expect([leftOut.planeFigures, leftOut.planeHoles, leftOut.planeConnections]).toEqual([0, 0, 0]);
  });

  it("has every hole of a split net inside its own net's area, and no other hole of a net there", () => {
    const { board } = read(ESC);
    const pours = poursOn(board, "Power Plane");
    const split = new Set(pours.map((p) => p.net));
    const areaOf = (x: number, y: number) =>
      pours.filter(({ pour }) => within(x, y, pour.points)).map((p) => p.net);
    const holes = holesOn(board, "Power Plane");
    const own = holes.filter((h) => split.has(h.net));
    expect(own).toHaveLength(283);
    for (const hole of own) expect(areaOf(hole.x, hole.y)).toEqual([hole.net]);
    // every other hole is in another net's area or in none: its antipad is the one drawn
    const others = holes.filter((h) => !split.has(h.net));
    expect(others).toHaveLength(366);
    expect(others.filter((h) => areaOf(h.x, h.y).length === 0)).toHaveLength(21);
  });

  it("states the antipad by the plane clearance, and no thermal for a hole that connects directly", () => {
    const { board } = read(ESC);
    const stacks = Object.values(board.padstacks!);
    // the rule keeps 8 mil: a 10 mil via hole clears 26 mil, a 31.5 mil pad hole 47.5 mil
    const cleared = (drill: number) => [
      ...new Set(
        stacks
          .filter((s) => s.drill !== undefined && Math.abs(s.drill - drill) < 0.01)
          .map((s) => JSON.stringify(s.antipads))
      ),
    ];
    expect(cleared(254)).toEqual([
      JSON.stringify({
        "Ground Plane": { shape: "circle", width: 660.4 },
        "Power Plane": { shape: "circle", width: 660.4 },
      }),
    ]);
    expect(cleared(800.00094)).toEqual([
      JSON.stringify({
        "Ground Plane": { shape: "circle", width: 1206.40094 },
        "Power Plane": { shape: "circle", width: 1206.40094 },
      }),
    ]);
    expect(stacks.some((s) => s.thermals)).toBe(false);
    // a pad with no hole is on no plane
    expect(stacks.filter((s) => s.drill === undefined && s.antipads)).toEqual([]);
  });

  it("states a thermal relief as the ring the plane removes, with the spokes it leaves", () => {
    const { board } = read(WISP);
    const plane = board.layers.find((l) => l.plane)!.name;
    // a 16 mil via hole: 12 mil of clearance; a ring from 10 mil out, 10 mil wide, 8 mil spokes
    const via = Object.values(board.padstacks!).find(
      (s) => s.drill !== undefined && Math.abs(s.drill - 406.4) < 0.01 && s.thermals
    )!;
    expect(via.antipads![plane]).toEqual({ shape: "circle", width: 1016 });
    const relief = via.thermals![plane];
    if (relief.shape !== "polygon") throw new Error("the thermal is a polygon");
    const radius = (p: readonly unknown[]) => Math.hypot(p[0] as number, p[1] as number);
    // the outline is on the outer circle, 28 mil from the centre; the void reaches in to 18 mil
    for (const p of relief.points) expect(radius(p)).toBeCloseTo(711.2, 1);
    expect(relief.voids).toHaveLength(1);
    const reach = relief.voids![0].map(radius);
    expect(Math.min(...reach)).toBeCloseTo(457.2, 1);
    expect(Math.max(...reach)).toBeCloseTo(711.2, 1);
    // each spoke end is 8 mil wide, and both rings pass its two corners
    const [a, b] = relief.points;
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(203.2, 1);
    expect(relief.voids![0].filter((p) => radius(p) > 711)).toHaveLength(8);
    // the 30 holes of the plane's net sit in its pour and show the thermal; 123 show the antipad
    const [{ net, pour }] = poursOn(board, plane);
    const holes = holesOn(board, plane);
    expect(holes).toHaveLength(153);
    expect(holes.filter((h) => h.net === net && within(h.x, h.y, pour.points))).toHaveLength(30);
  });

  it("states a plane's pour as its region less the copper the plane layer draws as removed", () => {
    // each board's job, written from the same layout, leaves the same copper on the plane
    // (docs/odbpp-format.md §13): 1,850.6 mm² and 1,791.1 mm²
    const area = (file: string, plane: string) =>
      poursOn(read(file).board, plane).reduce(
        (sum, { pour }) =>
          sum + ringArea(pour.points) - (pour.voids ?? []).reduce((v, w) => v + ringArea(w), 0),
        0
      ) / 1e6;
    expect(area(WISP, "Groud Plane")).toBeCloseTo(1850.3, 1);
    expect(area(ESC, "Ground Plane")).toBeCloseTo(1791.0, 1);
    // the rectangle drawn inside the plane is a void of its one pour
    const [{ pour }] = poursOn(read(WISP).board, "Groud Plane");
    expect(pour.voids!.length).toBeGreaterThan(0);
  });

  it("opens the mask over a via from its hole where the rule over vias says so", () => {
    // the rule gives vias 1 mil from the hole edge: a 10 mil hole in a 20 mil pad opens 12 mil
    const { board } = read(ESC);
    const vias = new Set(
      Object.values(board.copper!)
        .flatMap((c) => c.vias ?? [])
        .map((v) => board.padstacks![v.padstack])
        .filter((s) => s.drill === 254)
        .map((s) => JSON.stringify([s.pads["Component Side"], s.pads["Top Solder"]]))
    );
    expect([...vias]).toEqual([
      JSON.stringify([
        { shape: "circle", width: 508 },
        { shape: "circle", width: 304.8 },
      ]),
    ]);
  });
});

const DAISY = fixture("odbpp/altium-amds-daisy-chain/pcb-daisy-chain.PcbDoc");

/** An attribute of a layer of the ODB++ job Altium exported beside a board. */
const odbAttribute = (boardFile: string, layer: string, attribute: string): number => {
  const file = path.join(path.dirname(boardFile), "odb/steps/pcb/layers", layer, "attrlist");
  return Number(
    new RegExp(`^\\.${attribute} *= *(\\S+)`, "m").exec(readFileSync(file, "utf8"))?.[1]
  );
};

describe.skipIf(!existsSync(DAISY) || !existsSync(ESC) || !existsSync(FMC))(
  "the stackup",
  { timeout: 60_000 },
  () => {
    const physical = (file: string) =>
      board(file).layers.filter((l) => ["copper", "dielectric", "soldermask"].includes(l.type));

    it("states the stack in the order and with the values of the board's ODB++ job", () => {
      const rows = [
        "top_solder",
        "top_layer",
        "dielectric_2",
        "layer_1",
        "dielectric_1",
        "layer_2",
        "dielectric_3",
        "bottom_layer",
        "bottom_solder",
      ];
      const layers = physical(DAISY);
      expect(layers.map((l) => l.name.toLowerCase().replace(/ /g, "_"))).toEqual(rows);
      layers.forEach((layer, k) => {
        // the job states a copper layer's thickness as its weight and any other layer's as its height
        const key = layer.type === "copper" ? "copper_weight" : "layer_dielectric";
        const stated = odbAttribute(DAISY, rows[k], key) * (layer.type === "copper" ? 1 : 1000);
        expect(layer.thickness, layer.name).toBeCloseTo(stated, 2);
        if (layer.type === "copper") return;
        expect(layer.dielectricConstant).toBe(odbAttribute(DAISY, rows[k], "dielectric_constant"));
        expect(layer.lossTangent ?? 0).toBe(odbAttribute(DAISY, rows[k], "loss_tangent"));
      });
      // the job's matrix names the material of each dielectric row
      expect(layers.filter((l) => l.type === "dielectric").map((l) => l.material)).toEqual([
        "PP-006",
        "FR-4",
        "PP-006",
      ]);
      // and its type: the two PP-006 rows are DIELECTRIC_TYPE=PREPREG, the FR-4 row states none
      const matrix = readFileSync(path.join(path.dirname(DAISY), "odb/matrix/matrix"), "utf8");
      expect(matrix.match(/DIELECTRIC_TYPE=PREPREG/g)).toHaveLength(2);
      expect(layers.filter((l) => l.type === "dielectric").map((l) => l.dielectricType)).toEqual([
        "prepreg",
        undefined,
        "prepreg",
      ]);
    });

    it("states a core where the board's own names say core", () => {
      const dielectrics = board(MISKO).layers.filter(
        (l) => l.type === "dielectric" && l.thickness !== undefined
      );
      expect(dielectrics.map((l) => [l.name, l.dielectricType])).toEqual([
        ["Dielectric 1", "prepreg"],
        ["Core 1", "core"],
        ["Dielectric 2", "prepreg"],
        ["Core 2", "core"],
        ["Dielectric 3", "prepreg"],
      ]);
    });

    it("states each dielectric with the height the job gives under the copper above it", () => {
      const layers = physical(ESC);
      // an older job, in inches: the dielectric under a copper layer is that layer's height
      for (const [copper, under] of [
        ["top", "Dielectric 1"],
        ["plane1", "Dielectric 3"],
        ["plane2", "Dielectric 4"],
        ["bottom", "Bottom Solder"],
      ])
        expect(layers.find((l) => l.name === under)?.thickness, under).toBeCloseTo(
          odbAttribute(ESC, copper, "layer_dielectric") * 25400,
          2
        );
    });

    it("reads an older board's stack from its copper layers: the dielectric under each, and its masks", () => {
      expect(
        physical(FMC).map((l) => [l.name, l.type, Math.round(l.thickness!), l.material])
      ).toEqual([
        ["Top Solder", "soldermask", 10, "Solder Resist"],
        ["Top Layer", "copper", 56, undefined],
        ["dielectric 1", "dielectric", 110, "FR-4"],
        ["G", "copper", 18, undefined],
        ["dielectric 2", "dielectric", 1080, "FR-4"],
        ["SUP", "copper", 18, undefined],
        ["dielectric 3", "dielectric", 110, "FR-4"],
        ["Bottom Layer", "copper", 56, undefined],
        ["Bottom Solder", "soldermask", 10, "Solder Resist"],
      ]);
    });

    it("answers get_board_stackup", async () => {
      const context = serviceContextFromEnvironment();
      const result = (await callTool("get_board_stackup", { board: DAISY }, context)) as Record<
        string,
        unknown
      >;
      expect(result).not.toHaveProperty("error");
      expect(JSON.stringify(result)).toContain("PP-006");
      // mask to mask: the paste and overlay the board lists outside them state no thickness
      expect((result.layers as UniversalBoard["layers"]).map((l) => l.type)).toEqual(
        "soldermask copper dielectric copper dielectric copper dielectric copper soldermask".split(
          " "
        )
      );
      expect(result.totalThickness).toBeCloseTo(623.7224, 3);
    });
  }
);

const LIME_BOARDS = [
  ["plug/1v2", "LimeSDR_1v2", "LimeSDR_1v2"],
  ["plug/1v4", "LimeSDR-USB_1v4", "LimeSDR-USB_1v4_LMS031pad"],
  ["socket/1v2", "LimeSDR_1v2s", "LimeSDR_1v2s"],
  ["socket/1v4", "LimeSDR-USB_1v4s", "LimeSDR-USB_1v4s_LMS031pad"],
].map(([dir, name, outputs]) => ({
  name,
  file: fixture(`altium/LimeSDR-USB/hardware/${dir}/PCB/${name}.PcbDoc`),
  report: fixture(
    `altium/LimeSDR-USB/hardware/${dir}/Project Outputs for ${outputs}/DRC/${name}.html`
  ),
}));

describe.skipIf(!LIME_BOARDS.every((b) => existsSync(b.file) && existsSync(b.report)))(
  "rules against the design rule check report Altium wrote for the board",
  () => {
    // the report states each rule in millimetres: "Width Constraint (Min=0.1mm) ... (All)"
    const lines = (report: string) =>
      [
        ...new Set(
          readFileSync(report, "utf8")
            .replace(/<[^>]*>/g, "\n")
            .split("\n")
        ),
      ]
        .map((line) => line.replace(/&#39;/g, "'").trim())
        .filter((line) => /Constraint|Matched Lengths|Differential Pairs/.test(line));
    const mm = (line: string, label: string, nth = 0) =>
      Number([...line.matchAll(new RegExp(`${label}=([\\d.]+)mm`, "g"))][nth]?.[1]) * 1000;

    it.each(LIME_BOARDS)("$name", ({ file, report }) => {
      const rules = board(file).rules!;
      let checked = 0;
      for (const line of lines(report)) {
        // the scope is the last parenthesis of the line, which may hold parentheses of its own
        const scope = (() => {
          let depth = 0;
          for (let at = line.length - 1; at >= 0; at--) {
            depth += line[at] === ")" ? 1 : line[at] === "(" ? -1 : 0;
            if (depth === 0) return line.slice(at + 1, -1);
          }
          return "";
        })();
        const netClass = /^InNetClass\('([^']*)'\)$/.exec(scope)?.[1];
        // what the scope names: every object, or net classes and nets joined by "or"
        const held =
          scope === "All"
            ? [rules.defaults]
            : scope.split(/ or /i).map((term) => {
                const [, word, name] = /^In(NetClass|Net)\('([^']*)'\)$/.exec(term) ?? [];
                return word === "Net" ? rules.nets?.[name] : rules.netClasses?.[name];
              });
        if (line.startsWith("Clearance Constraint") && line.endsWith("(All),(All)")) {
          expect(rules.defaults?.clearance, line).toBeCloseTo(mm(line, "Gap"), 0);
          checked++;
        } else if (line.startsWith("Width Constraint") && scope === "All") {
          // two rules over every object: the board's default is one of them
          expect(rules.defaults?.minTrackWidth, line).toBeCloseTo(mm(line, "Min"), 0);
          expect(rules.defaults?.trackWidth, line).toBeCloseTo(mm(line, "Preferred"), 0);
          checked++;
        } else if (line.startsWith("Differential Pairs")) {
          for (const values of held) {
            expect(values?.diffPairGap, line).toBeCloseTo(mm(line, "Prefered", 0), 0);
            expect(values?.diffPairWidth, line).toBeCloseTo(mm(line, "Prefered", 1), 0);
            expect(values?.minDiffPairGap, line).toBeCloseTo(mm(line, "Min", 0), 0);
            expect(values?.maxDiffPairGap, line).toBeCloseTo(mm(line, "Max", 0), 0);
            expect(values?.minDiffPairWidth, line).toBeCloseTo(mm(line, "Min", 1), 0);
            expect(values?.maxDiffPairWidth, line).toBeCloseTo(mm(line, "Max", 1), 0);
            // named by the file's own key; no report states it
            expect(values?.maxUncoupledLength, line).toBeGreaterThan(0);
          }
          checked++;
        } else if (line.startsWith("Matched Lengths") && netClass) {
          const nets = rules.netClasses?.[netClass]?.nets;
          const group = Object.values(rules.matchGroups ?? {}).find(
            (g) => JSON.stringify(g.nets) === JSON.stringify(nets)
          );
          expect(group?.tolerance, line).toBeCloseTo(mm(line, "Tolerance"), 0);
          checked++;
        }
      }
      expect(checked).toBeGreaterThanOrEqual(6);
    });

    it("answers get_board_rules", async () => {
      const result = await callTool(
        "get_board_rules",
        { board: LIME_BOARDS[1].file },
        serviceContextFromEnvironment()
      );
      expect(result).toMatchObject({
        sections: expect.arrayContaining([{ name: "matchGroups", count: 6 }]),
        notes: [
          expect.stringMatching(
            /^Read from its design rules: .* Its other rules are not read yet\./
          ),
        ],
      });
    });
  }
);

describe.skipIf(!existsSync(NRF))("mechanical layers past 16", () => {
  it("names them from the board record, with the layer each is paired with", () => {
    const layers = board(NRF).layers;
    expect(layers.find((l) => l.name === "Bottom Placement")).toEqual({
      name: "Bottom Placement",
      type: "drawing",
      opposite: "Top Placement",
    });
    expect(layers.find((l) => l.name === "Bottom Via Capping")?.opposite).toBe("Top Via Capping");
    // the later layers follow mechanical 16 and come before the drill drawing
    const names = layers.map((l) => l.name);
    expect(names.indexOf("Bottom Placement")).toBeGreaterThan(names.indexOf("Top Via Capping"));
    expect(names.indexOf("Bottom Placement")).toBeLessThan(names.indexOf("Drill Drawing"));
  });

  it("reads a figure's layer from its layer id where the layer byte says mechanical 16", () => {
    const doc = openPcbDoc(readFileSync(NRF), "400236.PcbDoc");
    if (typeof doc === "string") throw new Error(doc);
    const [tracks, arcs] = [readTracks(doc), readArcs(doc)];
    if (typeof tracks === "string" || typeof arcs === "string") throw new Error("unreadable");
    // eight tracks and one arc of two bottom-side footprints are on mechanical 18
    expect(tracks.filter((t) => t.layer === laterMechanical(18))).toHaveLength(8);
    expect(arcs.filter((a) => a.layer === laterMechanical(18))).toHaveLength(1);
    expect([...tracks, ...arcs].filter((f) => f.layer === 72)).toEqual([]);
  });

  it("leaves mechanical 16 with what its film shows: two texts", () => {
    const document = board(NRF);
    expect(document.drawings!["Top Via Capping"].every((d) => "text" in d)).toBe(true);
    expect(document.drawings!["Top Via Capping"]).toHaveLength(2);
    for (const footprint of Object.values(document.footprints ?? {}))
      expect(footprint.drawings?.["Top Via Capping"]).toBeUndefined();
  });
});

describe.skipIf(!existsSync(LIME) || !existsSync(WISP) || !existsSync(NFC))("texts", () => {
  const texts = (file: string) =>
    Object.entries(board(file).drawings ?? {}).flatMap(([layer, items]) =>
      items.flatMap((item) => ("text" in item ? [{ layer, ...item }] : []))
    );

  it("states a text at its place with the lines that draw it", () => {
    const gnd = texts(WISP).find((t) => t.text === "GND" && t.x === 86233)!;
    expect(gnd).toMatchObject({
      layer: "Mechanical 1",
      height: 762,
      lineWidth: 127,
      font: "Default",
    });
    expect(gnd.shapes).toHaveLength(3);
    expect(gnd.shapes!.every((s) => "width" in s && s.width === 127)).toBe(true);
  });

  it("states a text of another font without lines, mirrored and turned as the file has it", () => {
    const title = texts(WISP).find((t) => t.text === "NFC-WISP_1.0")!;
    expect(title).toMatchObject({
      layer: "Bottom Overlay",
      font: "Sans Serif",
      rotation: 90,
      mirrored: true,
    });
    expect(title.shapes).toBeUndefined();
    expect(texts(WISP).filter((t) => !t.shapes)).toHaveLength(4);
    expect(read(WISP).leftOut.textsWithoutShapes).toBe(4);
  });

  it("leaves out the designator and the comment a component switches off", () => {
    // 455 text records: two designators and 141 comments are switched off
    expect(texts(WISP)).toHaveLength(312);
  });

  it("draws the designator where a text names it, on every assembly drawing", () => {
    const all = texts(LIME);
    expect(all.filter((t) => t.text.startsWith("."))).toEqual([]);
    const refdes = new Set(Object.keys(board(LIME).components));
    for (const layer of ["ASM TOP", "ASM BOT"])
      expect(all.filter((t) => t.layer === layer && refdes.has(t.text)).length).toBeGreaterThan(
        260
      );
    expect(read(LIME).leftOut.specialStrings).toBe(0);
  });

  it("states any other name as the file stores it, and counts it", () => {
    const named = texts(NFC).filter((t) => t.text.startsWith("."));
    expect(named.map((t) => t.text).sort()).toEqual([".PCBNumber", ".PCBRevision"]);
    expect(named.every((t) => !t.shapes)).toBe(true);
    expect(read(NFC).leftOut).toMatchObject({ specialStrings: 2, textsWithoutShapes: 3 });
  });
});

describe("the note of an Altium board", () => {
  const none = {
    planeFigures: 0,
    planeHoles: 0,
    planeConnections: 0,
    cutouts: 0,
    emptyRegions: 0,
    otherRegions: 0,
    unknownPadShapes: 0,
    unnamedPins: 0,
    maskOpenings: 0,
    textsWithoutShapes: 0,
    wholePlaneAreas: 0,
    specialStrings: 0,
    rules: [],
    danglingRules: [],
  };
  it("says what is not read yet, and adds what this board holds that cannot be stated", () => {
    expect(pcbDocNote({ ...none, cutouts: 4 })).toBe(
      "Read from its design rules: track width, clearance, differential pair, length and matched length rules. Its other rules are not read yet."
    );
    expect(pcbDocNote({ ...none, planeHoles: 16, planeConnections: 1 })).toMatch(
      /: 16 holes through a plane state no antipad: a slot or a square hole; 1 hole on a net whose way of meeting its plane this reader cannot state\.$/
    );
    expect(pcbDocNote({ ...none, otherRegions: 52, unnamedPins: 1 })).toMatch(
      /read yet\. Left out of this board: 52 regions of a kind this reader does not know; 1 pad on a net has no name and states no pin\.$/
    );
    expect(pcbDocNote({ ...none, textsWithoutShapes: 1, specialStrings: 2 })).toMatch(
      /: 1 text is stated without the lines that draw it: .* an inverted text; 2 texts are stated by the name of the value the board fills in\.$/
    );
    expect(pcbDocNote({ ...none, maskOpenings: 2 })).toMatch(
      /: 2 mask or paste openings of figures whose size this reader cannot state\.$/
    );
  });
});

describe.skipIf(!existsSync(LIME) || !existsSync(LIME_ASCII))(
  "component and net counts against Altium's ASCII export of the same board",
  () => {
    it("reads as many components and nets as the export lists", () => {
      const ascii = readFileSync(LIME_ASCII, "latin1");
      const count = (record: string) => ascii.split(`|RECORD=${record}|`).length - 1;
      const { board: lime } = read(LIME);
      expect(count("Component")).toBe(858);
      expect(Object.keys(lime.components)).toHaveLength(858);
      expect(count("Net")).toBe(627);
      expect(Object.keys(lime.nets)).toHaveLength(627);
    });

    it("keys each component by the designator the export states for it", () => {
      const ascii = readFileSync(LIME_ASCII, "latin1");
      const exported = new Set(
        ascii
          .split(/\r?\n/)
          .filter((l) => l.startsWith("|RECORD=Text|") && /\|DESIGNATOR=True(\||$)/.test(l))
          .map((l) => /\|TEXT=([^|]*)/.exec(l)![1])
      );
      expect(exported.size).toBe(858);
      expect(new Set(Object.keys(read(LIME).board.components))).toEqual(exported);
    });

    /** The export's records of one kind, each as its keys; lengths stay as written. */
    const exported = (record: string) =>
      readFileSync(LIME_ASCII, "latin1")
        .split(/\r?\n/)
        .filter((l) => l.startsWith(`|RECORD=${record}|`))
        .map((l) => {
          const fields: Record<string, string> = {};
          for (const pair of l.split("|")) {
            const at = pair.indexOf("=");
            if (at > 0) fields[pair.slice(0, at)] ??= pair.slice(at + 1);
          }
          return fields;
        });
    const microns = (mils: string) => Number.parseFloat(mils) * 25.4;

    it("places every pad where the export states it, on its pin and its net", () => {
      const lime = read(LIME).board;
      const [origin] = exported("Board");
      const [ox, oy] = [microns(origin.ORIGINX), microns(origin.ORIGINY)];
      const nets = exported("Net").map((n) => n.NAME);
      const refdes = Object.keys(lime.components); // in the file's order, as the export numbers them
      const placed = new Map(refdes.map((r) => [r, placedPads(lime, r, netsByPin(lime))] as const));
      const bottom = lime.layers.filter((l) => l.type === "copper").at(-1)!.name;
      const pads = exported("Pad");
      expect(pads).toHaveLength(4063);
      const seen = new Map<string, number>();
      let free = 0;
      for (const pad of pads) {
        const [x, y] = [microns(pad.X) - ox, microns(pad.Y) - oy];
        if (pad.COMPONENT === undefined) {
          free++;
          const vias = lime.copper![pad.NET === undefined ? "" : nets[Number(pad.NET)]].vias!;
          expect(vias.some((v) => Math.hypot(v.x - x, v.y - y) < 1e-3)).toBe(true);
          continue;
        }
        const owner = refdes[Number(pad.COMPONENT)];
        seen.set(owner, (seen.get(owner) ?? 0) + 1);
        // On the bottom the document turns a figure mirrored left to right, the file one
        // flipped top to bottom: the two turns are half a turn apart.
        const turn = lime.components[owner].layer === bottom ? 180 : 0;
        const stated = ((Number.parseFloat(pad.ROTATION) % 360) + 360) % 360;
        // a footprint's pads are in the order of the first component that has it, and two
        // pads may share a place: one of those there is this pad
        // components that share a footprint entry are placed from one set of coordinates, so
        // a pad lies within the grid's rounding of where the file states it: 4 units, 10.16 nm,
        // along each axis of the footprint
        const here = placed
          .get(owner)!
          .filter((p) => Math.abs(p.x - x) < 0.0144 && Math.abs(p.y - y) < 0.0144);
        expect(
          here.some(
            (p) =>
              p.pin === (pad.NAME || undefined) &&
              p.net === (pad.NET === undefined ? undefined : nets[Number(pad.NET)]) &&
              Math.abs((((p.rotation ?? 0) + turn) % 360) - stated) < 1e-6
          ),
          `${owner}.${pad.NAME}`
        ).toBe(true);
      }
      expect(free).toBe(18);
      expect([...seen.values()].reduce((n, k) => n + k, 0)).toBe(4045);
    });

    it("reads each pad's and via's mask and paste expansion as the export states it", () => {
      const doc = openPcbDoc(readFileSync(LIME), path.basename(LIME)) as PcbDoc;
      const units = (mils: string) => Math.round(Number.parseFloat(mils) * 10000);
      const [pads, vias] = [readPads(doc) as Pad[], readVias(doc) as Via[]];
      const [padsOut, viasOut] = [exported("Pad"), exported("Via")];
      expect([pads.length, vias.length]).toEqual([padsOut.length, viasOut.length]);
      // CSE and CPE: the solder mask and the paste expansion in force, by rule or by the pad's own value
      for (const [k, pad] of padsOut.entries()) {
        expect(pads[k].solderExpansion, `pad ${k}`).toBe(units(pad.CSE));
        expect(pads[k].pasteExpansion, `pad ${k}`).toBe(units(pad.CPE));
      }
      for (const [k, via] of viasOut.entries())
        expect(vias[k].solderExpansion, `via ${k}`).toBe(units(via.CSE));
      expect(new Set(pads.map((p) => p.solderExpansion)).size).toBeGreaterThan(1);
    });

    it("states every via of the export, and each free pad as one more", () => {
      const lime = read(LIME).board;
      const vias = Object.values(lime.copper!).reduce((n, c) => n + (c.vias?.length ?? 0), 0);
      expect(exported("Via")).toHaveLength(2099);
      expect(vias).toBe(2099 + 18);
    });

    it("leaves a via's pad off the layers the export says it is removed from", () => {
      // |RECORD=Via|...|REMOVEDPADS=...,16777218=1,...: the layer numbered 2, and on
      const [via] = exported("Via").filter((v) => v.REMOVEDPADS);
      const removed = [...via.REMOVEDPADS.matchAll(/(\d{8})=1/g)].map(
        (m) => Number(m[1]) - 16777216
      );
      const lime = read(LIME).board;
      const [origin] = exported("Board");
      const [x, y] = [
        microns(via.X) - microns(origin.ORIGINX),
        microns(via.Y) - microns(origin.ORIGINY),
      ];
      const stated = Object.values(lime.copper!)
        .flatMap((c) => c.vias ?? [])
        .find((v) => Math.hypot(v.x - x, v.y - y) < 1e-3)!;
      // the stack runs layer numbers 1 to 5, 10, 11, 6 to 9, 32 under the names Top, L2 to L11, Bottom
      const numbers = [1, 2, 3, 4, 5, 10, 11, 6, 7, 8, 9, 32];
      const names = lime.layers.filter((l) => l.type === "copper").map((l) => l.name);
      const kept = names.filter((_, k) => !removed.includes(numbers[k]));
      expect(removed.length).toBeGreaterThan(0);
      expect(Object.keys(lime.padstacks![stated.padstack].pads)).toEqual(kept);
    });

    it("gives a bottom component the footprint its top copies have", () => {
      // A footprint is what a component is once its placement is undone. Undone as the
      // file's turn plus half a turn, a bottom component is one of the top ones' entries:
      // 486 of the 489 that have a top copy, 215 placed at 0 or 180 degrees and 271 at 90 or 270.
      const lime = read(LIME).board;
      const copper = lime.layers.filter((l) => l.type === "copper");
      const [top, bottom] = [copper[0].name, copper.at(-1)!.name];
      const placed = Object.values(lime.components);
      const onTop = new Set(placed.filter((c) => c.layer === top).map((c) => c.footprint));
      const shared = placed.filter(
        (c) =>
          c.layer === bottom &&
          onTop.has(c.footprint) &&
          lime.footprints![c.footprint].pads.length > 1
      );
      expect(shared).toHaveLength(486);
      expect(shared.filter((c) => (c.rotation ?? 0) % 180 === 0)).toHaveLength(215);
    });

    it("states the layer and the place the export states for a component", () => {
      // |RECORD=Component|...|LAYER=MID1|...|PATTERN=NetTie_Wide2: a net tie on an inner layer
      expect(read(LIME).board.components.NT1).toMatchObject({
        footprint: "NetTie_Wide2",
        layer: "L2",
      });
    });
  }
);

// No real board reaches the two names given where a file states none (0 of 41,843 components
// measured), so these cases are made up; the layer cases follow 14 real components.
describe("component names and layers a file leaves open", () => {
  const stream = (records: Array<Record<string, string>>) =>
    Buffer.concat(
      records.map((fields) => {
        const text = Buffer.from(
          Object.entries(fields)
            .map(([k, v]) => `|${k}=${v}`)
            .join("") + "\0",
          "latin1"
        );
        const length = Buffer.alloc(4);
        length.writeUInt32LE(text.length);
        return Buffer.concat([length, text]);
      })
    );
  const place = (fields: Record<string, string>) => ({
    ...{ X: "0mil", Y: "0mil", ROTATION: "0", PATTERN: "R0402", LAYER: "TOP" },
    ...fields,
  });
  const streams: Record<string, Buffer> = {
    "Board6/Data": stream([
      { LAYER1NAME: "Top", LAYER1NEXT: "32", LAYER32NAME: "Bottom", LAYER32NEXT: "0" },
    ]),
    "Components6/Data": stream([
      place({ SOURCEDESIGNATOR: "R1" }),
      place({ SOURCEDESIGNATOR: "R1", LAYER: "BOTTOMOVERLAY" }),
      place({ LAYER: "DRILLGUIDE", PATTERN: "" }),
      place({ LAYER: "TOPPASTE" }),
    ]),
  };
  const doc = {
    ole: { readStreamByPath: (p: string) => streams[p] },
    streams: new Map(Object.keys(streams).map((p) => [p, { size: streams[p].length }])),
  } as unknown as PcbDoc;

  it("names them through the shared helpers and puts each on a copper layer", () => {
    const made = readPcbDocDocument(doc);
    if (typeof made === "string") throw new Error(made);
    expect(made.board.components).toEqual({
      R1: { footprint: "R0402", layer: "Top", x: 0, y: 0, rotation: 0 },
      "R1 (2)": { footprint: "R0402", layer: "Bottom", x: 0, y: 0, rotation: 180 },
      "component 1": { footprint: "footprint 1", layer: "Top", x: 0, y: 0, rotation: 0 },
      "component 2": { footprint: "R0402", layer: "Top", x: 0, y: 0, rotation: 0 },
    });
    expect(made.board.drawings).toBeUndefined();
  });
});

// Every binary fixture board: the ASCII exports are refused by the reader.
const PCBDOCS = (readdirSync(FIXTURES, { recursive: true }) as string[])
  .filter((f) => /\.pcbdoc$/i.test(f) && !path.basename(f).startsWith("ASCII_"))
  .map((f) => path.join(FIXTURES, f));

/** The fields of every record of a text stream. */
const textRecords = (doc: PcbDoc, storage: string) => {
  const data = readStream(doc, `${storage}/Data`);
  const read = data ? readTextRecords(data) : [];
  if (typeof read === "string") throw new Error(read);
  return read.map((r) => r.fields);
};

describe.skipIf(!existsSync(STM32))("component parameters (PrimitiveParameters)", () => {
  it("accounts for every parameter record of every fixture board", () => {
    const sum: ParameterCounts = {
      groups: 0,
      stated: 0,
      empty: 0,
      repeated: 0,
      library: 0,
      unowned: 0,
    };
    let records = 0;
    for (const file of PCBDOCS) {
      const doc = openPcbDoc(readFileSync(file), path.basename(file));
      if (typeof doc === "string") throw new Error(doc);
      const parameters = textRecords(doc, "PrimitiveParameters");
      const { counts } = componentParameters(parameters, textRecords(doc, "Components6"));
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      expect(total, file).toBe(parameters.length);
      records += parameters.length;
      for (const key of Object.keys(sum) as Array<keyof ParameterCounts>) sum[key] += counts[key];
    }
    expect(records).toBe(31073);
    // every group names a component by its UNIQUEID; no part repeats a parameter name
    expect(sum).toEqual({
      groups: 4988,
      stated: 25221,
      empty: 438,
      repeated: 0,
      library: 426,
      unowned: 0,
    });
  });

  it("states a part's parameters as its properties, under the names and values Altium shows", () => {
    expect(board(STM32).components.U1.properties).toEqual({
      Automotive: "No",
      Category: "IC",
      ComponentLink2Description: "Datasheet",
      ComponentLink2URL: "http://www.advanced-monolithic.com/pdf/ds1117.pdf",
      "Device Class L1": "Integrated Circuits (ICs)",
      "Device Class L2": "Power Management ICs",
      "Device Class L3": "Voltage Regulators - Linear",
      "Dropout Voltage": "1.1V",
      Height: "1.8mm",
      "Ipc Land Pattern Name": "SOT229P700X180-4",
      "Lead Free": "Yes",
      Manufacturer: "Advanced Monolithic Systems",
      "Manufacturer Part Number": "AMS1117-3.3",
      "Max Junction Temp": "+125°C",
      "Max Power Dissipation": "1.2W",
      "Max Supply Voltage": "15V",
      "Nominal Supply Current": "5mA",
      "Number Of Outputs": "1",
      Octopart: "https://octopart.com/ams1117-3.3-advanced+monolithic+systems-25899300",
      "Output Current": "1A",
      "Output Type": "Fixed",
      "Output Voltage": "3.3V",
      Package: "AMS1117",
      RoHS: "TRUE",
      "Standoff Height": "0.64mm",
      Temperature: "-40°C to +125°C",
      "Temperature Range High": "+125°C",
      "Temperature Range Low": "-40°C",
    });
    // UNICODE__VALUE holds the Greek mu the code page wrote as the micro sign
    expect(board(STM32).components.C1.properties).toMatchObject({
      Capacitance: "0.10\u03bcF",
      Value: "0.10\u03bcF",
    });
  });

  it("gives a part with no parameter group, or an empty one, no properties", () => {
    const groups: Array<Record<string, string>> = [
      { PRIMITIVEID: "A", VARIANTGUID: "", COUNT: "2" },
      { NAME: "Value", VALUE: "" },
      { NAME: "PN", VALUE: "1", UNICODE__VALUE: "49,8482" },
      { PRIMITIVEID: "A", APPURTENANCE: "System", VARIANTGUID: "System", COUNT: "1" },
      { NAME: "Component.VaultGUID", VALUE: "X" },
      { PRIMITIVEID: "Z", VARIANTGUID: "", COUNT: "1" },
      { NAME: "Value", VALUE: "1k" },
      { NAME: "stray" },
      { PRIMITIVEID: "A", VARIANTGUID: "", COUNT: "-1" },
      { PRIMITIVEID: "A", VARIANTGUID: "", COUNT: "1.5" },
      { PRIMITIVEID: "A", VARIANTGUID: "", COUNT: "3" },
      { NAME: "constructor", VALUE: "c" },
      { NAME: "__proto__", VALUE: "p" },
      { NAME: "Empty", VALUE: "v", UNICODE__VALUE: "" },
    ];
    const { properties, counts } = componentParameters(groups, [
      { UNIQUEID: "B" },
      { UNIQUEID: "A" },
    ]);
    // a COUNT that is not a positive whole number heads a group of none
    expect(Object.entries(properties.get(1)!)).toEqual([
      ["PN", "1\u2122"],
      ["constructor", "c"],
      ["__proto__", "p"],
      ["Empty", "v"],
    ]);
    expect(counts).toEqual({ groups: 6, stated: 4, empty: 1, repeated: 0, library: 1, unowned: 2 });
    // an id two components share names neither
    expect(
      componentParameters(groups, [{ UNIQUEID: "A" }, { UNIQUEID: "A" }]).properties.size
    ).toBe(0);
  });
});

describe.skipIf(!existsSync(STM32))("board tools on an Altium .PcbDoc", () => {
  const context = serviceContextFromEnvironment();

  it("get_board_overview gives the release, the layers, the counts and the outline", async () => {
    const r = (await callTool("get_board_overview", { board: STM32 }, context)) as BoardOverview;
    expect(r).toMatchObject({
      origin: {
        type: "vendor",
        source: { vendor: "altium", fileType: ".pcbdoc", formatVersion: "Release 23.6" },
      },
      componentCount: 35,
      netCount: 27,
    });
    expect(r.layers.filter((l) => l.type === "copper")).toMatchObject([
      { name: "Top Layer", opposite: "Bottom Layer" },
      { name: "L2 (GND)", opposite: "L3 (GND)" },
      { name: "L3 (GND)", opposite: "L2 (GND)" },
      { name: "Bottom Layer", opposite: "Top Layer" },
    ]);
    expect([Math.round(r.size!.width), Math.round(r.size!.height)]).toEqual([31000, 33000]);
    expect(r.outlineCount).toBeGreaterThan(0);
    expect(r.layers.find((l) => l.name === "Top Layer")!.items).toBeGreaterThan(0);
    expect(r.notes).toEqual([expect.stringContaining("Its other rules are not read yet")]);
  });

  it("get_board_overview counts every component of the file", async () => {
    const r = (await callTool("get_board_overview", { board: FMC }, context)) as BoardOverview;
    expect(r).toMatchObject({ componentCount: 558, netCount: 348 });
    expect(Object.keys(board(FMC).components)).toHaveLength(558);
    // the tool reads the board with its planes worked out, on a runner busy with other files
  }, 60_000);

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

  it("answers the component, footprint, net and layer tools from the document", async () => {
    const component = await callTool(
      "query_board_component",
      { board: STM32, refdes: "U1" },
      context
    );
    expect(component).not.toHaveProperty("error");
    expect(JSON.stringify(component)).toContain('"layer":"Top Layer"');
    expect(component).toMatchObject({
      properties: { "Manufacturer Part Number": "AMS1117-3.3" },
    });
    const listed = await callTool(
      "list_board_components",
      { board: STM32, pattern: "^U1$", detail: "full" },
      context
    );
    expect(listed).toMatchObject({
      components: [{ refdes: "U1", properties: { Manufacturer: "Advanced Monolithic Systems" } }],
    });
    for (const [tool, args] of [
      ["query_board_net", { pattern: "^GND$" }],
      ["query_board_layer", { pattern: "Top Layer" }],
      ["query_board_footprint", { pattern: "." }],
    ] as const)
      expect(await callTool(tool, { board: STM32, ...args }, context), tool).not.toHaveProperty(
        "error"
      );
  });
});

describe("a board file the reader cannot follow", () => {
  it.skipIf(!existsSync(STM32))("answers in plain words and keeps what was thrown", async () => {
    const whole = readFileSync(STM32);
    const files = { readFile: async () => whole.subarray(0, whole.length / 2) };
    const { result, cause } = await withFailureCause(() => loadBoard("cut.PcbDoc", files as never));
    expect(result).toMatch(/^'cut.PcbDoc' could not be read as an Altium PCB document: /);
    expect(result).not.toMatch(/buffer|stream|record|byte|Board6/i);
    expect(cause).toBeInstanceOf(Error);
  });
});

const EPS = fixture("altium/cube-sat-eps/pcb/EPS.PcbDoc");

describe.skipIf(!existsSync(EPS))("net ties", () => {
  it("states a component of the Net Tie kind as a footprint that ties all its pins", async () => {
    const loaded = await loadBoard(EPS, nodeFileReader);
    if (typeof loaded === "string") throw new Error(loaded);
    const { components, footprints } = loaded.board;
    // COMPONENTKIND=4 on the six parts of NT300 to NT302, 0 on the rest
    const tied = Object.keys(components).filter(
      (refdes) => footprints![components[refdes].footprint].netTies
    );
    expect(tied.sort()).toEqual(["NT300A", "NT300B", "NT301A", "NT301B", "NT302A", "NT302B"]);
    expect(footprints![components.NT300A.footprint].netTies).toEqual([["2", "1"]]);
  });
});
