import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import { queryLayer as queryLayerIn, type LayerQueryResult } from "./board-layer.js";
import { getDesignOverview as getDesignOverviewIn } from "./board-overview.js";
import type { DesignOverview } from "../../boards/types.js";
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

describe.skipIf(!existsSync(BBB))("get_board_layer on an Allegro .brd", () => {
  it("summarises the items of matching layers", async () => {
    const r = (await queryLayer(BBB, "PACKAGE_KEEPOUT/TOP")) as LayerQueryResult;
    expect(r.layers).toEqual([
      {
        layer: "PACKAGE_KEEPOUT/TOP",
        shapes: 4,
        filledArea: 180.3357,
        extent: { minX: 10795, minY: -635, maxX: 84455, maxY: 55245 },
      },
    ]);
    expect(r.items).toBeUndefined();
  });

  it("returns items of one component, and only those in an area", async () => {
    const r = (await queryLayer(BBB, "REF_DES/SILK", {
      refdes: "U5",
      detail: "full",
    })) as LayerQueryResult;
    expect(r.items).toEqual([expect.objectContaining({ kind: "text", text: "U5", refdes: "U5" })]);
    const inBox = (await queryLayer(BBB, "REF_DES/SILKSCREEN_TOP", {
      within: "36000,34000,37000,35000",
    })) as LayerQueryResult;
    expect(inBox.itemCount).toBeLessThan(5);
    expect(await queryLayer(BBB, "REF_DES", { within: "1,2,3" })).toHaveProperty("error");
  });

  it("caps full detail and says so", async () => {
    const r = (await queryLayer(BBB, "PACKAGE_GEOMETRY", { detail: "full" })) as LayerQueryResult;
    expect(r.items).toHaveLength(300);
    expect(r.truncated).toBe(true);
    // copper pours past 200 points give their extent instead of their contours
    const copper = (await queryLayer(BBB, "^ETCH/LYR2_GND$", {
      detail: "full",
    })) as LayerQueryResult;
    const pour = copper.items!.find((i) => i.pointCount);
    expect(pour).toMatchObject({ kind: "shape", extent: expect.any(Object) });
    expect(pour!.contours).toBeUndefined();
    expect(
      copper.items!.every((i) => (i.contours ?? []).reduce((n, c) => n + c.points.length, 0) <= 200)
    ).toBe(true);
  });

  it("lists the layers holding items in get_board_overview", async () => {
    const r = (await getDesignOverview(BBB)) as DesignOverview;
    expect(r.drawingLayers).toContainEqual({ name: "PACKAGE_KEEPOUT/TOP", itemCount: 4 });
  });
});

describe("get_board_layer errors", () => {
  it("reads .brd files only and names a layer pattern with no items", async () => {
    expect(await queryLayer("board.xml", "TOP")).toHaveProperty("error");
    if (existsSync(BBB)) expect(await queryLayer(BBB, "NO_SUCH_LAYER")).toHaveProperty("error");
  });
});
