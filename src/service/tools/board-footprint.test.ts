import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  queryFootprint as queryFootprintIn,
  type FootprintQueryResult,
} from "./board-footprint.js";
import {
  queryComponent as queryComponentIn,
  type BoardComponentResult,
} from "./board-component.js";
import { queryNet as queryNetIn, type BoardNetsResult } from "./board-net.js";
import { serviceContextFromEnvironment } from "../context.js";
import type { Detail } from "../../boards/detail.js";

const context = serviceContextFromEnvironment();
const queryFootprint = (file: string, pattern: string, detail: Detail = "summary") =>
  queryFootprintIn(file, pattern, detail, context);
const queryComponent = (file: string, refdes: string, detail: Detail = "summary") =>
  queryComponentIn(file, refdes, detail, context);
const queryNet = (file: string, pattern: string, detail: Detail = "summary") =>
  queryNetIn(file, pattern, detail, context);

const BBB = path.resolve(
  import.meta.dirname,
  "../../../test/fixtures/cadence/BeagleBone-Black/ALLEGRO/BeagleBone Black_PCB_RevC_No Logo_210401.brd"
);

// Every padstack's drill, plating and its pad on each layer equal the PadStackDefs of the board's
// IPC-2581 export. The document states the padstacks the board uses: 63 of the file's 336.
describe.skipIf(!existsSync(BBB))("query_board_footprint on an Allegro .brd", () => {
  it("describes a through-hole padstack layer by layer", async () => {
    const r = (await queryFootprint(BBB, "^60S32D$")) as FootprintQueryResult;
    const square = { shape: "rectangle", width: 1524, height: 1524 };
    const mask = { shape: "rectangle", width: 1676.4, height: 1676.4 };
    expect(r).toEqual({
      pattern: "^60S32D$",
      footprints: [],
      footprintCount: 0,
      padstacks: [
        {
          name: "60S32D",
          drill: 889,
          pads: {
            TOP: square,
            LYR2_GND: square,
            LYR3: square,
            LYR4: square,
            LYR5_PWR: square,
            BOTTOM: square,
            "PIN/SOLDERMASK_TOP": mask,
            "PIN/SOLDERMASK_BOTTOM": mask,
          },
          footprints: ["HEADER23X2"],
          viaCount: 0,
        },
      ],
      padstackCount: 1,
    });
  });

  it("reads slots, unplated holes and the vias that use a padstack", async () => {
    const r = (await queryFootprint(
      BBB,
      "^(65X100OB_26X60SLOT|RD128-160|18RD8-1)$"
    )) as FootprintQueryResult;
    const byName = Object.fromEntries(r.padstacks.map((p) => [p.name, p]));
    expect(byName["65X100OB_26X60SLOT"].slot).toEqual({ width: 381, height: 1270 });
    expect(byName["65X100OB_26X60SLOT"]).not.toHaveProperty("drill");
    expect(byName["RD128-160"]).toMatchObject({ drill: 3251.2, plated: false });
    expect(byName["18RD8-1"]).toMatchObject({ drill: 203.2, footprints: [] });
    expect(byName["18RD8-1"].viaCount).toBe(543);
  });

  it("describes a footprint, its pads and the parts placed with it", async () => {
    const r = (await queryFootprint(BBB, "^MICRO_SD", "full")) as FootprintQueryResult;
    const [fp] = r.footprints;
    expect(fp).toMatchObject({
      name: "MICRO_SD_15X14_3X1_8MM",
      padCount: 14,
      components: ["P10"],
      componentCount: 1,
    });
    // in the footprint's own frame
    expect(fp.pads).toContainEqual({
      pin: "10",
      x: -849.884,
      y: 8979.916,
      padstack: "1_3X1_4MM_REC",
    });
    expect(fp.drawings!["PACKAGE_GEOMETRY/SILKSCREEN_TOP"].length).toBeGreaterThan(0);
    expect(fp.drawingCount).toBe(Object.values(fp.drawings!).reduce((n, f) => n + f.length, 0));
  });

  it("cuts a long answer and states the true counts", async () => {
    const r = (await queryFootprint(BBB, ".")) as FootprintQueryResult;
    expect(r).toMatchObject({ footprintCount: 41, padstackCount: 63, truncated: true });
    expect([r.footprints.length, r.padstacks.length]).toEqual([25, 25]);
  });

  it("gives a component's properties and padstacks", async () => {
    const c = (await queryComponent(BBB, "P10")) as BoardComponentResult;
    expect(c.properties!.DEVICE_CLASS).toBe("MicroSD Card_10+4P");
    expect(c.padstacks).toContain("1_88X0_6MM_REC");
  });

  it("gives net properties", async () => {
    const n = (await queryNet(BBB, "^DDR_CKE$")) as BoardNetsResult;
    expect(n.matches[0].properties).toEqual({ TOTAL_ETCH_LENGTH: "978MIL:988MIL" });
  });
});

describe("query_board_footprint errors", () => {
  it("reads .brd files only and names a pattern with no match", async () => {
    expect(await queryFootprint("board.xml", "X")).toHaveProperty("error");
    if (existsSync(BBB))
      expect(await queryFootprint(BBB, "NO_SUCH_FOOTPRINT")).toHaveProperty("error");
  });
});
