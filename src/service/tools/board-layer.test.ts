import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import { queryLayer as queryLayerIn, type LayerQueryResult } from "./board-layer.js";
import { getDesignOverview as getDesignOverviewIn, type BoardOverview } from "./board-overview.js";
import { serviceContextFromEnvironment } from "../context.js";
import type { Detail } from "../../boards/detail.js";

const context = serviceContextFromEnvironment();
const queryLayer = (
  file: string,
  pattern: string,
  opts: { refdes?: string; within?: string; detail?: Detail } = {}
) => queryLayerIn(file, pattern, opts, context);
const getDesignOverview = (file: string) => getDesignOverviewIn(file, context);

const BBB = path.resolve(
  import.meta.dirname,
  "../../../test/fixtures/cadence/BeagleBone-Black/ALLEGRO/BeagleBone Black_PCB_RevC_No Logo_210401.brd"
);

describe.skipIf(!existsSync(BBB))("query_board_layer on an Allegro .brd", () => {
  it("summarises the items of matching layers", async () => {
    const r = (await queryLayer(BBB, "PACKAGE_KEEPOUT/TOP")) as LayerQueryResult;
    expect(r).toEqual({
      layers: [
        {
          name: "PACKAGE_KEEPOUT/TOP",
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
        layer: "PACKAGE_GEOMETRY/SILKSCREEN_TOP",
        refdes: "U5",
      }),
    ]);
    // the part's reference text is a drawing of the board
    const inBox = (await queryLayer(BBB, "REF_DES/SILKSCREEN_TOP", {
      within: "36000,34000,37000,35000",
      detail: "full",
    })) as LayerQueryResult;
    expect(inBox.items).toEqual([
      expect.objectContaining({ kind: "text", text: "U5", x: 36195, y: 34544 }),
    ]);
    expect(await queryLayer(BBB, "REF_DES", { within: "1,2,3" })).toHaveProperty("error");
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

  it("caps full detail, says so and keeps the true count", async () => {
    const r = (await queryLayer(BBB, "PACKAGE_GEOMETRY", { detail: "full" })) as LayerQueryResult;
    expect(r.itemCount).toBe(7416);
    expect(r.items!.length).toBeGreaterThan(0);
    expect(r.items!.length).toBeLessThanOrEqual(200);
    expect(r.truncated).toBe(true);
    const points = r.items!.reduce((n, i) => n + ("points" in i ? i.points.length : 1), 0);
    expect(points).toBeLessThanOrEqual(1000);
    // a copper layer lists its tracks and pours with their net
    const copper = (await queryLayer(BBB, "^LYR2_GND$", { detail: "full" })) as LayerQueryResult;
    expect(copper.layers[0].counts).toMatchObject({ tracks: 61, pours: 2, texts: 2 });
    expect(copper.items![0]).toMatchObject({ kind: "track", net: "GND_EARTH", width: 889 });
    // the cut stops at the first item past the point budget: a plane's pour
    expect(copper.itemCount).toBe(65);
    expect(copper.items).toHaveLength(62);
    expect(copper.truncated).toBe(true);
  });

  it("counts what get_board_overview counts on each layer", async () => {
    const overview = (await getDesignOverview(BBB)) as BoardOverview;
    expect(overview.layers.find((l) => l.name === "PACKAGE_KEEPOUT/TOP")).toMatchObject({
      type: "drawing",
      items: 4,
    });
    const all = (await queryLayer(BBB, ".")) as LayerQueryResult;
    expect(all.itemCount).toBe(overview.layers.reduce((n, l) => n + l.items!, 0));
  });
});

describe("query_board_layer errors", () => {
  it("reads .brd files only and names a layer pattern with no items", async () => {
    expect(await queryLayer("board.xml", "TOP")).toHaveProperty("error");
    if (existsSync(BBB)) expect(await queryLayer(BBB, "NO_SUCH_LAYER")).toHaveProperty("error");
  });
});
