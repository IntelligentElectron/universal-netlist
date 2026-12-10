import { beforeAll, describe, it, expect } from "vitest";
import { withoutPoints } from "../../boards/view.js";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ipc2581Sample } from "../../../test/helpers/ipc2581-sample.js";
import { queryLayer as queryLayerIn, type LayerQueryResult } from "./board-layer.js";
import { getDesignOverview as getDesignOverviewIn, type BoardOverview } from "./board-overview.js";
import { queryNet as queryNetIn, type BoardNetsResult } from "./board-net.js";
import { serviceContextFromEnvironment } from "../context.js";
import type { Detail } from "../../boards/detail.js";

const context = serviceContextFromEnvironment();
const queryLayer = (
  file: string,
  pattern: string,
  opts: {
    refdes?: string;
    within?: string;
    detail?: Detail;
    maxResults?: number;
    offset?: number;
  } = {}
) => queryLayerIn(file, pattern, opts, context);
const getDesignOverview = (file: string) => getDesignOverviewIn(file, context);

const BBB = path.resolve(
  import.meta.dirname,
  "../../../test/fixtures/cadence/BeagleBone-Black/ALLEGRO/BeagleBone Black_PCB_RevC_No Logo_210401.brd"
);

const LAUNCHXL = path.resolve(
  import.meta.dirname,
  "../../../test/fixtures/cadence/LAUNCHXL-CC1310/doc/hardware/cc1310/launchpad/design_files/Cadence/Allegro/LAUNCHXL-CC1310.brd"
);

describe.skipIf(!existsSync(BBB))("query_board_layer on an Allegro .brd", () => {
  // the board is read once here, outside any one test's time
  beforeAll(async () => void (await getDesignOverview(BBB)));

  it("summarises the items of matching layers", async () => {
    const r = (await queryLayer(BBB, "PACKAGE KEEPOUT/TOP")) as LayerQueryResult;
    expect(r).toEqual({
      layers: [
        {
          name: "PACKAGE KEEPOUT/TOP",
          type: "drawing",
          counts: { tracks: 0, pours: 0, lines: 0, areas: 4, texts: 0 },
          bounds: { minX: 10795, minY: -634.972027, maxX: 84455.000001, maxY: 55245 },
        },
      ],
      itemCount: 4,
    });
  });

  it("returns the drawings of one component, and only the items in an area", async () => {
    const r = (await queryLayer(BBB, "SILKSCREEN_TOP", {
      refdes: "U5",
      detail: "full",
    })) as LayerQueryResult;
    expect(r.items).toEqual([
      expect.objectContaining({
        kind: "line",
        layer: "PACKAGE GEOMETRY/SILKSCREEN_TOP",
        refdes: "U5",
      }),
    ]);
    // the part's reference text is a drawing of the board
    const inBox = (await queryLayer(BBB, "REF DES/SILKSCREEN_TOP", {
      within: "36000,34000,37000,35000",
      detail: "full",
    })) as LayerQueryResult;
    expect(inBox.items).toEqual([
      expect.objectContaining({ kind: "text", text: "U5", x: 36195, y: 34544 }),
    ]);
    expect(await queryLayer(BBB, "REF DES", { within: "1,2,3" })).toHaveProperty("error");
    expect(await queryLayer(BBB, "SILKSCREEN_TOP", { refdes: "NOPE" })).toEqual({
      error: "Component 'NOPE' not found",
    });
  });

  it("refuses a box with a missing number", async () => {
    for (const within of ["36000,34000,37000,", "37000,34000,36000,35000"])
      expect(await queryLayer(BBB, ".", { within })).toMatchObject({
        error: expect.stringContaining("'within' must be minX,minY,maxX,maxY"),
      });
  });

  it("pages full detail and keeps the true count", async () => {
    const r = (await queryLayer(BBB, "PACKAGE GEOMETRY", { detail: "full" })) as LayerQueryResult;
    expect(r.itemCount).toBe(6454);
    expect(r.items!.length).toBeGreaterThan(0);
    expect(r.items!.length).toBeLessThanOrEqual(50);
    expect(r.nextOffset).toBe(r.items!.length);
    expect(r.notes).toEqual([
      `items shows entries 1-${r.items!.length} of 6454. Pass offset=${r.items!.length} for the next page.`,
    ]);
    const points = r.items!.reduce((n, i) => n + ("points" in i ? i.points.length : 1), 0);
    expect(points).toBeLessThanOrEqual(1000);
    // a copper layer lists its tracks and pours with their net
    const copper = (await queryLayer(BBB, "^LYR2_GND$", {
      detail: "full",
      maxResults: 100,
    })) as LayerQueryResult;
    expect(copper.layers[0].counts).toMatchObject({ tracks: 61, pours: 2, texts: 2 });
    expect(copper.items![0]).toMatchObject({ kind: "track", net: "GND_EARTH", width: 889 });
    // all 65 items in one page: a pour with more points than a page holds comes without them
    expect(copper.itemCount).toBe(65);
    expect(copper.items).toHaveLength(65);
    expect(copper.nextOffset).toBeUndefined();
    const plane = copper.items!.find((i) => i.kind === "pour" && "pointCount" in i)!;
    expect(plane).toMatchObject({ kind: "pour", truncated: true });
    expect(plane).not.toHaveProperty("points");
    expect(plane).not.toHaveProperty("voids");
  });

  it("states a text by its string and setting, without its strokes", async () => {
    const r = (await queryLayer(BBB, "PIN_NUMBER", { detail: "full" })) as LayerQueryResult;
    const texts = r.items!.filter((i) => i.kind === "text");
    expect(texts).toHaveLength(50);
    expect(texts[0]).toMatchObject({ text: expect.any(String), height: expect.any(Number) });
    expect(texts.some((t) => "shapes" in t)).toBe(false);
  });

  it("counts what get_board_overview counts on each layer", async () => {
    const overview = (await getDesignOverview(BBB)) as BoardOverview;
    expect(overview.layers.find((l) => l.name === "PACKAGE KEEPOUT/TOP")).toMatchObject({
      type: "drawing",
      items: 4,
    });
    const all = (await queryLayer(BBB, ".")) as LayerQueryResult;
    expect(all.itemCount).toBe(overview.layers.reduce((n, l) => n + l.items!, 0));
  });
});

describe.skipIf(!existsSync(BBB))("copper with more points than an answer holds", () => {
  it("states a plane's pour without its points and goes on with the list", async () => {
    const r = (await queryNetIn(
      BBB,
      "^VDD_3V3B$",
      "full",
      { maxResults: 50, offset: 0 },
      context
    )) as BoardNetsResult;
    const pours = r.matches[0].copper!.pours!;
    const k = pours.findIndex((p) => "pointCount" in p);
    const large = pours[k];
    if (!("pointCount" in large)) throw new Error("no pour without points");
    expect(large.pointCount).toBeGreaterThan(1000);
    expect(large).toMatchObject({ layer: "LYR5_PWR", truncated: true });
    expect(large.areaMm2).toBeGreaterThan(1000);
    expect(large.bounds!.maxX - large.bounds!.minX).toBeGreaterThan(50000);
    expect(large).not.toHaveProperty("points");
    expect(large).not.toHaveProperty("voids");
    // the list goes on after it
    expect(pours.length).toBeGreaterThan(k + 1);
    // the areas of the pours, with or without points, are the layer's total
    const onPlane = r.matches[0].copperByLayer.find((l) => l.layer === "LYR5_PWR")!;
    expect(onPlane.pourAreaMm2).toBeGreaterThanOrEqual(large.areaMm2!);
  });
});

describe("query_board_layer errors", () => {
  it("names a missing file and a layer pattern with no items", async () => {
    expect(await queryLayer("/no/such/board.xml", "TOP")).toEqual({
      error: "File not found: '/no/such/board.xml'.",
    });
    if (existsSync(BBB)) expect(await queryLayer(BBB, "NO_SUCH_LAYER")).toHaveProperty("error");
  });

  it("answers a layer the board has with zero counts, and refuses a name that is no layer", async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "layer-")), "b.kicad_pcb");
    writeFileSync(
      file,
      `(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal) (39 "F.Mask" user)) (net 1 "A"))`
    );
    expect(await queryLayer(file, "^F\\.Mask$")).toEqual({
      layers: [
        {
          name: "F.Mask",
          type: "soldermask",
          counts: { tracks: 0, pours: 0, lines: 0, areas: 0, texts: 0 },
        },
      ],
      itemCount: 0,
    });
    expect(await queryLayer(file, "^Nope$")).toEqual({
      error:
        "No layer is named like '^Nope$'. get_board_overview lists the layers and how much each holds.",
    });
  });
});

// a small board, after the tests of the large one: every page is a query of the whole board
describe.skipIf(!existsSync(LAUNCHXL))("query_board_layer pages", () => {
  it("reaches every item once through the pages", async () => {
    const seen: unknown[] = [];
    for (let offset: number | undefined = 0; offset !== undefined;) {
      const page = (await queryLayer(LAUNCHXL, "^L2$", {
        detail: "full",
        maxResults: 10,
        offset,
      })) as LayerQueryResult;
      seen.push(...page.items!);
      offset = page.nextOffset;
    }
    const whole = (await queryLayer(LAUNCHXL, "^L2$", {
      detail: "full",
      maxResults: 100,
    })) as LayerQueryResult;
    expect(seen).toHaveLength(30);
    expect(seen).toEqual(whole.items);
    const past = (await queryLayer(LAUNCHXL, "^L2$", {
      detail: "full",
      offset: 99,
    })) as LayerQueryResult;
    expect(past.items).toEqual([]);
    expect(past.notes).toEqual(["items has 30 entries, and offset 99 is past the last."]);
  });
});

describe("query_board_layer on an IPC-2581 file", () => {
  it("lists what a layer holds, each item with its net", async () => {
    const sample = path.join(mkdtempSync(path.join(tmpdir(), "layer-")), "sample.xml");
    writeFileSync(sample, ipc2581Sample());
    expect(await queryLayer(sample, "^TOP$", { detail: "full" })).toEqual({
      layers: [
        {
          name: "TOP",
          type: "copper",
          counts: { tracks: 1, pours: 0, lines: 0, areas: 0, texts: 0 },
          bounds: { minX: 5000, minY: 4200, maxX: 8000, maxY: 4200 },
        },
      ],
      itemCount: 1,
      items: [
        {
          layer: "TOP",
          points: [
            [5000, 4200],
            [8000, 4200],
          ],
          width: 200,
          net: "A",
          kind: "track",
        },
      ],
    });
  });
});

describe("an item stated without its points", () => {
  it("keeps the count, the box and, when closed, the area with voids taken out", () => {
    const square = [
      [0, 0],
      [2000, 0],
      [2000, 2000],
      [0, 2000],
    ] as never;
    const hole = [
      [500, 500],
      [1500, 500],
      [1500, 1500],
      [500, 1500],
    ] as never;
    expect(withoutPoints({ layer: "TOP", points: square, voids: [hole] }, true)).toEqual({
      layer: "TOP",
      pointCount: 8,
      bounds: { minX: 0, minY: 0, maxX: 2000, maxY: 2000 },
      areaMm2: 3,
      truncated: true,
    });
    const open = withoutPoints({ width: 100, points: square }, false);
    expect(open).toMatchObject({ width: 100, pointCount: 4, truncated: true });
    expect(open).not.toHaveProperty("areaMm2");
  });
});
