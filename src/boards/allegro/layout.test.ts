import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { BoardLayout } from "../model.js";
import { readBrdInfo } from "./brd.js";
import { readBrdLayout, ringArea } from "./layout.js";
import {
  getDesignOverview as getDesignOverviewIn,
  type BoardOverview,
} from "../../service/tools/board-overview.js";
import {
  queryComponent as queryComponentIn,
  type BoardComponentResult,
} from "../../service/tools/board-component.js";
import { queryNet as queryNetIn, type BoardNetsResult } from "../../service/tools/board-net.js";
import type { DesignOverview } from "../types.js";
import { serviceContextFromEnvironment } from "../../service/context.js";
import type { Detail } from "../detail.js";

const context = serviceContextFromEnvironment();
/** The reader's own model of a board, with its header. */
const loadBrdLayout = async (file: string) => {
  if (!existsSync(file)) return `File not found: '${file}'`;
  const bytes = await readFile(file);
  const info = readBrdInfo(bytes);
  if (typeof info === "string") return info;
  const layout = readBrdLayout(bytes, info);
  return typeof layout === "string" ? layout : { info, layout };
};
const getDesignOverview = (file: string) => getDesignOverviewIn(file, context);
const queryComponent = (file: string, refdes: string, detail: Detail = "summary") =>
  queryComponentIn(file, refdes, detail, context);
const queryNet = (file: string, pattern: string, detail: Detail = "summary") =>
  queryNetIn(file, pattern, detail, { maxResults: 50, offset: 0 }, context);

const CADENCE = path.resolve(import.meta.dirname, "../../../test/fixtures/cadence");
const JETSON = path.join(CADENCE, "OSHW-Jetson-Series");
const BBB = path.join(
  CADENCE,
  "BeagleBone-Black/ALLEGRO/BeagleBone Black_PCB_RevC_No Logo_210401.brd"
);
const TI = path.join(CADENCE, "LAUNCHXL-CC1310/doc/hardware/cc1310");

// Expected counts are KiCad 10's independent reading of each board (its Allegro importer), which
// this reader matches on every component, pad net, track segment and via
const BOARDS = [
  [BBB, "17.2", 413, 1769, 7071, 860, ["TOP", "LYR2_GND", "LYR3", "LYR4", "LYR5_PWR", "BOTTOM"]],
  [
    path.join(
      JETSON,
      "reComputer Jetson carrier board/reComputer Industrial J201/Layout/reComputer Industrial J201_V1.2.brd"
    ),
    "17.4",
    1123,
    3639,
    14620,
    3337,
    ["TOP", "GND02", "LAY3", "LAY4", "PWR05", "BOTTOM"],
  ],
  [
    path.join(TI, "cc1310emk/swrc315_design_files/Cadence/CC13xxEM_5XD_7793_4L.brd"),
    "16.6",
    48,
    165,
    349,
    258,
    ["TOP", "L2", "L3", "BOTTOM"],
  ],
  // islands: nets with several assignment blocks
  [
    path.join(TI, "launchpad/design_files/Cadence/Allegro/LAUNCHXL-CC1310.brd"),
    "16.6",
    143,
    637,
    1452,
    522,
    ["TOP", "L2", "L3", "BOTTOM"],
  ],
  [
    path.join(CADENCE, "BeagleBoard-xM/PCB/ALLEGRO/BeagleBoard-xM.brd"),
    "16.4",
    439,
    2155,
    11208,
    1457,
    ["TOP", "LYR2-GND", "LYR3-SIG", "LYR4-SIG", "LYR5-PWR", "BOTTOM"],
  ],
] as const;

const segments = (l: BoardLayout) =>
  l.nets.reduce((s, n) => s + n.tracks.reduce((t, r) => t + r.points.length - 1, 0), 0);

describe.each(BOARDS)("readBrdLayout on %s", (file, version, comps, pads, segs, vias, layers) => {
  it.skipIf(!existsSync(file))("matches KiCad's reading of the board", async () => {
    const brd = await loadBrdLayout(file);
    if (typeof brd === "string") throw new Error(brd);
    const { layout } = brd;
    expect(brd.info.version).toBe(version);
    expect(layout.copperLayers.map((l) => l.name)).toEqual(layers);
    expect(layout.components).toHaveLength(comps);
    expect(layout.components.reduce((s, c) => s + c.pads.length, 0)).toBe(pads);
    expect(segments(layout)).toBe(segs);
    expect(layout.nets.reduce((s, n) => s + n.vias.length, 0)).toBe(vias);
    // every via names a padstack the board defines, with the via's own drill
    const defs = new Map(layout.padstacks.map((p) => [p.name, p]));
    for (const v of layout.nets.flatMap((n) => n.vias))
      expect(defs.get(v.padstack!)?.drill).toBe(v.drill);
  });
});

describe.skipIf(!existsSync(BBB))("geometry tools on an Allegro .brd", () => {
  it("reports the copper layers in order", async () => {
    const r = (await getDesignOverview(BBB)) as BoardOverview;
    expect(r).toMatchObject({
      origin: { source: { vendor: "cadence", fileType: ".brd", formatVersion: "17.2" } },
      componentCount: 413,
    });
    const copper = r.layers.filter((l) => l.type === "copper");
    expect(copper[1]).toMatchObject({ name: "LYR2_GND", plane: true, opposite: "LYR5_PWR" });
    expect(copper.at(-1)).toMatchObject({ name: "BOTTOM", opposite: "TOP" });
  });

  // footprint, position, pads and values as the board's IPC-2581 export reports them; the export
  // states a bottom component's rotation seen from the bottom (90), the document from the top
  it("places a bottom-side component with its pads and nets", async () => {
    const r = (await queryComponent(BBB, "P10", "full")) as BoardComponentResult;
    expect(r).toMatchObject({
      footprint: "MICRO_SD_15X14_3X1_8MM",
      rotation: 270,
      layer: "BOTTOM",
      properties: { DEVICE_TYPE: "MICROSD CARD_10+4P_MICRO_SD_15X", VALUE: "YL004-030-001" },
      padCount: 14,
    });
    expect([Math.round(r.x), Math.round(r.y)]).toEqual([70610, 31260]);
    expect(r.nets.GND_EARTH).toEqual(["S1", "S3", "S4"]);
    const s1 = r.pads!.find((p) => p.pin === "S1")!;
    expect([Math.round(s1.x), Math.round(s1.y)]).toEqual([70610, 43710]);
    expect(s1).toMatchObject({ padstack: "1_7X1_5MM_REC", net: "GND_EARTH" });
  });

  it("routes a net on every copper layer", async () => {
    const r = (await queryNet(BBB, "^I2C0_SDA$", "full")) as BoardNetsResult;
    const net = r.matches[0];
    expect(net.pins).toEqual({ R4: ["2"], U11: ["51"], U2: ["27"], U5: ["C17"], U7: ["3"] });
    // TOP and BOTTOM equal the IPC-2581 export, which leaves the inner layers out: width
    // 121, 9151 and 7128 long, its teardrop contours 0.2386 and 0.0538 mm2
    const layer = (name: string) => net.copperByLayer.find((l) => l.layer === name)!;
    expect(layer("TOP")).toMatchObject({
      trackWidths: [120.65],
      pourCount: 4,
      pourAreaMm2: 0.2386,
    });
    expect(Math.round(layer("TOP").trackLength)).toBe(9151);
    expect(layer("BOTTOM")).toMatchObject({
      trackWidths: [120.65],
      pourCount: 1,
      pourAreaMm2: 0.0538,
    });
    expect(Math.round(layer("BOTTOM").trackLength)).toBe(7128);
    // layers in the board's order
    expect(net.copperByLayer.map((l) => l.layer)).toEqual(["TOP", "LYR3", "LYR4", "BOTTOM"]);
    expect(net.viasByPadstack).toEqual([{ padstack: "18RD8-1", count: 4 }]);
    expect(net.viaCount).toBe(4);
    expect(net.copper!.vias!.map((v) => [Math.round(v.x), Math.round(v.y)])).toContainEqual([
      66167, 45212,
    ]);
  });

  it("rejects a pattern that matches every net", async () => {
    expect(await queryNet(BBB, ".*")).toHaveProperty("error");
  });
});

const J201 = BOARDS[1][0];
describe.skipIf(!existsSync(J201))("arcs", () => {
  it("returns an arc's centre and direction", async () => {
    const r = (await queryNet(J201, "^RF_S1$", "full")) as BoardNetsResult;
    const arc = r.matches[0]
      .copper!.tracks!.flatMap((t) => ("points" in t ? t.points : []))
      .find((p) => p.length === 5)!;
    expect(arc.slice(0, 4).map((v) => Math.round(v as number))).toEqual([
      -329225, 244004, -327692, 244004,
    ]);
    expect(arc[4]).toBe("cw");
  });
});

const BBB_XML = path.resolve(
  import.meta.dirname,
  "../../../test/fixtures/ipc2581/BeagleBone Black_PCB_RevC_No Logo_210401.xml"
);
describe.skipIf(!existsSync(BBB) || !existsSync(BBB_XML))("board outline from a .brd", () => {
  it("equals the outline in the board's IPC-2581 export", async () => {
    const brd = (await getDesignOverview(BBB)) as BoardOverview;
    const xml = (await getDesignOverview(BBB_XML)) as DesignOverview;
    expect(brd.size).toEqual({
      width: 86360,
      height: 54610,
      minX: 0,
      minY: 0,
      maxX: 86360,
      maxY: 54610,
    });
    const { contours, ...box } = xml.outline!;
    expect(brd.size).toEqual(box);
    // the board draws its edge on two outline layers, each the export's one contour
    expect(brd.outline.map((f) => f.layer)).toEqual([
      "BOARD_GEOMETRY/DESIGN_OUTLINE",
      "BOARD_GEOMETRY/OUTLINE",
    ]);
    for (const figure of brd.outline) {
      if ("text" in figure) throw new Error("text on an outline layer");
      expect(figure.points.map(([x, y]) => [x, y])).toEqual(contours[0].points);
      expect(figure.points.filter((p) => p.length === 5).map((p) => [p[2], p[3], p[4]])).toEqual(
        contours[0].arcs!.map((a) => [a.centerX, a.centerY, a.clockwise ? "cw" : "ccw"])
      );
    }
  });
});

describe("board outline on other boards", () => {
  // CC13xx: KiCad's Edge.Cuts. J401: the edge drawn twice, and six mounting-hole cutouts
  it.skipIf(!existsSync(BOARDS[2][0]))("reads a 16.x outline shape", async () => {
    const brd = await loadBrdLayout(BOARDS[2][0]);
    if (typeof brd === "string") throw new Error(brd);
    expect(brd.layout.outline).toMatchObject({
      width: 37775,
      height: 44850,
      minX: 107350,
      minY: 94500,
    });
  });
  const J401 = path.join(
    JETSON,
    "reComputer Jetson carrier board/reComputer J401/Layout/reComputer J401_V1.0.brd"
  );
  it.skipIf(!existsSync(J401))("keeps cutouts and drops a repeated edge", async () => {
    const brd = await loadBrdLayout(J401);
    if (typeof brd === "string") throw new Error(brd);
    const o = brd.layout.outline!;
    expect(o).toMatchObject({ width: 100000, height: 79000 });
    expect(o.contours).toHaveLength(7);
    expect(o.contours.slice(1).every((c) => c.points.length === 2 && c.arcs?.length === 1)).toBe(
      true
    );
  });
});

const CC13 = BOARDS[2][0];
describe.skipIf(!existsSync(CC13))("parts on a 16.x board", () => {
  // 16.x instances reach their part through the part's other instances
  it("reads the device type and value of every part", async () => {
    const brd = await loadBrdLayout(CC13);
    if (typeof brd === "string") throw new Error(brd);
    expect(brd.layout.components.every((c) => c.deviceType)).toBe(true);
    const c5 = brd.layout.components.find((c) => c.refdes === "C5")!;
    expect(c5).toMatchObject({ value: "22uF" });
    expect(c5.deviceType).toMatch(/^CAPACITOR_CAPC1608X100A2L_22UF/);
  });
});

describe("ringArea", () => {
  it("measures straight, arc and full-circle contours", () => {
    const square: [number, number][] = [
      [0, 0],
      [1000, 0],
      [1000, 1000],
      [0, 1000],
      [0, 0],
    ];
    expect(ringArea({ points: square })).toBe(1e6);
    // a full circle of radius 1000 drawn as one arc, in either direction
    for (const clockwise of [false, true])
      expect(
        ringArea({
          points: [
            [1000, 0],
            [1000, 0],
          ],
          arcs: [{ index: 1, centerX: 0, centerY: 0, clockwise }],
        })
      ).toBeCloseTo(Math.PI * 1e6, 0);
    // a square whose top edge bulges out as a half circle, its ends rounded a micron apart
    const bulge = ringArea({
      points: [
        [0, 0],
        [1000, 0],
        [1000, 1000],
        [0, 1001],
        [0, 0],
      ],
      arcs: [{ index: 3, centerX: 500, centerY: 1000, clockwise: false }],
    });
    expect(bulge).toBeCloseTo(1e6 + (Math.PI * 500 ** 2) / 2, -3);
  });
});

describe.skipIf(!existsSync(BBB))("layers, graphics, text and copper shapes of a .brd", () => {
  it("names every layer class and its subclasses", async () => {
    const { layout } = (await loadBrdLayout(BBB)) as { layout: BoardLayout };
    const board = layout.layers.find((l) => l.class === "BOARD_GEOMETRY")!;
    expect(board.subclasses).toEqual(
      expect.arrayContaining(["SILKSCREEN_TOP", "DESIGN_OUTLINE", "CUTOUT"])
    );
    expect(layout.layers.find((l) => l.class === "ETCH")!.subclasses.slice(0, 6)).toEqual(
      layout.copperLayers.map((l) => l.name)
    );
  });

  it("reads board text as KiCad's importer places it", async () => {
    // KiCad anchors text 0.45 heights higher (its vertical centre); every one of its 694 board
    // texts on this board agrees in string, position, rotation, height and justification
    const { layout } = (await loadBrdLayout(BBB)) as { layout: BoardLayout };
    expect(layout.items).toContainEqual({
      kind: "text",
      layer: "ETCH/BOTTOM",
      text: "PCB RevC",
      x: 2223,
      y: 5398,
      rotation: 270,
      height: 1016,
      charWidth: 838,
      spacing: 178,
      lineWidth: 127,
      mirrored: true,
      justify: "left",
    });
    expect(
      layout.items.filter((i) => i.refdes === "U5" && i.layer === "REF_DES/SILKSCREEN_TOP")
    ).toEqual([expect.objectContaining({ text: "U5", x: 36195, y: 34544, height: 1016 })]);
  });

  it("measures copper area per layer as the IPC-2581 export's contours", async () => {
    // the export's GND_EARTH pours cover 319.68 mm2 on TOP and 320.75 on BOTTOM
    const r = (await queryNet(BBB, "^GND_EARTH$")) as BoardNetsResult;
    const area = Object.fromEntries(
      r.matches[0].copperByLayer.map((l) => [l.layer, l.pourAreaMm2])
    );
    expect(area.TOP).toBeCloseTo(319.68, 2);
    expect(area.BOTTOM).toBeCloseTo(320.75, 2);
  });
});

describe.skipIf(!existsSync(path.join(TI, "cc1310emk")))("text on a 16.6 board", () => {
  it("reads rotation and height from the 16.x text block", async () => {
    const file = path.join(TI, "cc1310emk/swrc315_design_files/Cadence/CC13xxEM_5XD_7793_4L.brd");
    const { layout } = (await loadBrdLayout(file)) as { layout: BoardLayout };
    expect(layout.items).toContainEqual(
      expect.objectContaining({
        text: "2015-01-19",
        x: 123790,
        y: 105030,
        rotation: 180,
        height: 200,
      })
    );
  });
});

describe("loadBrdLayout headers", () => {
  const dir = mkdtemp(path.join(tmpdir(), "brd-"));
  const board = async (name: string, fill: (b: Buffer) => void) => {
    const file = path.join(await dir, name);
    const buf = Buffer.alloc(0x1400);
    fill(buf);
    await writeFile(file, buf);
    return file;
  };

  it("names a missing file and an unknown format", async () => {
    expect(await loadBrdLayout("/no/such/board.brd")).toMatch(/not found/);
    const file = await board("v19.brd", (b) => b.writeUInt32LE(0x00160000, 0));
    expect(await loadBrdLayout(file)).toMatch(/has no known layout/);
    expect(await queryNet(file, "X")).toHaveProperty("error");
  });

  it("reads a g15 header: units at 0x18C, string count at 0x34, lists from 0x60", async () => {
    const file = await board("v18.brd", (b) => {
      b.writeUInt32LE(0x00150000, 0);
      b.writeUInt32LE(1, 0x14); // one object: the string
      b.writeUInt32LE(0x1208 + 1, 0x28); // no blocks: the stream ends after the string table
      b.writeUInt32LE(1, 0x34);
      b.writeUInt8(3, 0x18c);
      b.writeUInt32LE(10000, 0x26c);
      b.writeUInt32LE(0x7d, 0x1200);
      b.write("TOP\0", 0x1204, "latin1");
    });
    const brd = await loadBrdLayout(file);
    if (typeof brd === "string") throw new Error(brd);
    expect(brd.info).toMatchObject({
      version: "23.1",
      layout: "g15.00",
      units: "mm",
      listBase: 0x60,
    });
    expect(brd.info.strings.get(0x7d)).toBe("TOP");
    expect(brd.layout.components).toEqual([]);
  });
});
