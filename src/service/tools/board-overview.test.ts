import { describe, it, expect } from "vitest";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ipc2581Sample } from "../../../test/helpers/ipc2581-sample.js";
import { getDesignOverview as getDesignOverviewIn, type BoardOverview } from "./board-overview.js";
import { boardOutline } from "../../boards/geometry.js";
import { serviceContextFromEnvironment } from "../context.js";

const context = serviceContextFromEnvironment();

const getDesignOverview = (file: string) =>
  getDesignOverviewIn(file, context) as Promise<BoardOverview>;

const FIXTURE_DIR = path.resolve(import.meta.dirname, "../../../test/fixtures/ipc2581");
const BEAGLEBONE_REVC = path.join(FIXTURE_DIR, "BeagleBone Black_PCB_RevC_No Logo_210401.xml");
const dir = mkdtempSync(path.join(tmpdir(), "overview-"));
const write = (name: string, text: string) => {
  writeFileSync(path.join(dir, name), text);
  return path.join(dir, name);
};

describe("file validation", () => {
  it("returns error for non-existent file", async () => {
    expect(await getDesignOverview("/nonexistent/file.xml")).toEqual({
      error: "File not found: '/nonexistent/file.xml'.",
    });
  });

  it("refuses a file that is no board", async () => {
    const file = path.resolve(import.meta.dirname, "../../../package.json");
    expect(await getDesignOverview(file)).toEqual({
      error: `'${file}' is not a board file: a board is an Allegro .brd, an IPC-2581 .xml, an Altium .PcbDoc, a KiCad .kicad_pcb, a Universal Board .board.json, or an ODB++ job as a folder or a .zip, .tgz or .tar archive.`,
    });
  });

  it("refuses an IPC-2581 file that is cut short", async () => {
    const whole = ipc2581Sample();
    expect(await getDesignOverview(write("cut.xml", whole.slice(0, whole.length / 2)))).toEqual({
      error: "'cut.xml' ends before its closing tag: the file is cut short",
    });
  });

  it("refuses an XML file that is not IPC-2581, and reads one named in capitals", async () => {
    expect(await getDesignOverview(write("other.xml", "<eagle/>"))).toEqual({
      error: "'other.xml' is not an IPC-2581 file",
    });
    // an extension is read in any case, as board discovery lists it
    expect(await getDesignOverview(write("BOARD.XML", ipc2581Sample()))).toMatchObject({
      componentCount: 2,
    });
    expect(await getDesignOverview(write("OTHER.XML", "<eagle/>"))).toEqual({
      error: "'OTHER.XML' is not an IPC-2581 file",
    });
  });
});

describe("get_board_overview on an IPC-2581 file", () => {
  it("answers from the board document", async () => {
    expect(await getDesignOverview(write("sample.xml", ipc2581Sample()))).toEqual({
      origin: {
        type: "vendor",
        source: { vendor: "ipc-2581", fileType: ".xml", formatVersion: "C" },
      },
      size: { width: 20000, height: 10000, minX: 0, minY: 0, maxX: 20000, maxY: 10000 },
      componentCount: 2,
      netCount: 2,
      layers: [
        { name: "TOP", type: "copper", opposite: "BOTTOM", items: 1 },
        { name: "BOTTOM", type: "copper", opposite: "TOP", items: 1 },
        { name: "SM_TOP", type: "soldermask", opposite: "SM_BOTTOM", items: 0 },
        { name: "SM_BOTTOM", type: "soldermask", opposite: "SM_TOP", items: 0 },
        { name: "DRILL", type: "drawing", items: 0 },
        { name: "outline", type: "outline", items: 1 },
      ],
      outline: [
        {
          layer: "outline",
          points: [
            [0, 0],
            [20000, 0],
            [20000, 10000],
            [0, 10000],
          ],
        },
      ],
      outlineCount: 1,
    });
  });

  it.skipIf(!existsSync(BEAGLEBONE_REVC))("counts the BeagleBone RevC export", async () => {
    const result = await getDesignOverview(BEAGLEBONE_REVC);
    expect(result).toMatchObject({ componentCount: 419, netCount: 505, outlineCount: 1 });
    expect(result.layers.filter((l) => l.type === "copper").map((l) => l.name)).toEqual([
      "TOP",
      "BOTTOM",
    ]);
  });
});

describe("board outline", () => {
  it("reads the <Profile> edge and cutouts, written on one line, in microns", async () => {
    const file = write(
      "board.xml",
      '<IPC-2581><CadHeader units="MILLIMETER"/><Step name="s"><Profile><Polygon>' +
        '<PolyBegin x="0" y="0"/><PolyStepSegment x="10" y="0"/>' +
        '<PolyStepCurve x="10" y="20" centerX="10" centerY="10" clockwise="false"/>' +
        '<PolyStepSegment x="0" y="20"/><PolyStepSegment x="0" y="0"/></Polygon>' +
        '<Cutout><PolyBegin x="2" y="2"/><PolyStepSegment x="4" y="2"/><PolyStepSegment x="4" y="4"/>' +
        '<PolyStepSegment x="2" y="2"/></Cutout></Profile></Step></IPC-2581>'
    );
    const r = await getDesignOverview(file);
    // the half circle bulges to x = 20 mm between its end points
    expect(r.size).toMatchObject({ width: 20000, height: 20000, minX: 0, maxX: 20000 });
    expect(r.outline).toEqual([
      {
        layer: "outline",
        points: [
          [0, 0],
          [10000, 0],
          [10000, 20000, 10000, 10000, "ccw"],
          [0, 20000],
        ],
        voids: [
          [
            [2000, 2000],
            [4000, 2000],
            [4000, 4000],
          ],
        ],
      },
    ]);
  });

  it("measures arcs, keeps the largest contour as the edge and drops stray lines and duplicates", () => {
    const circle = {
      points: [
        [5, 0],
        [5, 0],
      ] as [number, number][],
      arcs: [{ index: 1, centerX: 0, centerY: 0, clockwise: true }],
    };
    const square = (o: number): [number, number][] => [
      [o, o],
      [o + 100, o],
      [o + 100, o + 100],
      [o, o + 100],
      [o, o],
    ];
    const o = boardOutline([
      {
        points: [
          [1, 1],
          [2, 2],
        ],
        closed: false,
      }, // stray, too short to count
      {
        points: [
          [0, 0],
          [50, 0],
          [50, 3],
        ],
        closed: false,
      }, // stray open fragment
      circle,
      { points: square(-50) },
      { points: [...square(-50).slice(1), square(-50)[1]] }, // the same square from another vertex
    ])!;
    expect(o).toMatchObject({ width: 100, height: 100, minX: -50, maxY: 50 });
    expect(o.contours).toHaveLength(2);
    expect(boardOutline([circle])).toMatchObject({ width: 10, height: 10, minX: -5, minY: -5 });
  });
});
