import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import { queryDrc as queryDrcIn, type DrcQueryResult } from "./board-drc.js";
import { getDesignOverview as getDesignOverviewIn } from "./board-overview.js";
import type { DesignOverview } from "../../boards/types.js";
import { serviceContextFromEnvironment } from "../context.js";
import type { Detail } from "../../boards/detail.js";

const context = serviceContextFromEnvironment();
const queryDrc = (file: string, check?: string, detail: Detail = "summary") =>
  queryDrcIn(file, check, detail, context);
const getDesignOverview = (file: string) => getDesignOverviewIn(file, context);

const CADENCE = path.resolve(import.meta.dirname, "../../../test/fixtures/cadence");
const BBB = path.join(
  CADENCE,
  "BeagleBone-Black/ALLEGRO/BeagleBone Black_PCB_RevC_No Logo_210401.brd"
);
const J401 = path.join(
  CADENCE,
  "OSHW-Jetson-Series/reComputer Jetson carrier board/reComputer J401/Layout/reComputer J401_V1.0.brd"
);

describe.skipIf(!existsSync(J401))("get_board_drc on an Allegro .brd", () => {
  it("counts the markers by check and the checks by state", async () => {
    const r = (await queryDrc(J401)) as DrcQueryResult;
    expect(r).toMatchObject({
      markerCount: 367,
      byCheck: [{ check: "PACKAGE_PACKAGE", count: 367 }],
      checkStates: { on: 75, off: 975, batch: 0 },
    });
  });

  it("names the objects in conflict, where the two place bounds meet", async () => {
    const r = (await queryDrc(J401, "PACKAGE", "full")) as DrcQueryResult;
    // Q7's place bound ends at x = -236519, inside J11's
    expect(r.markers).toContainEqual(
      expect.objectContaining({
        check: "PACKAGE_PACKAGE",
        x: -236492,
        y: 273379,
        objects: [
          "rectangle of Q7 (PACKAGE_GEOMETRY/PLACE_BOUND_TOP)",
          "shape of J11 (PACKAGE_GEOMETRY/PLACE_BOUND_TOP)",
        ],
      })
    );
    expect(r.checksOn).toContain("PACKAGE_KEEPIN"); // the filter applies to the checks too
  });
});

describe.skipIf(!existsSync(BBB))("films and raw objects of an Allegro .brd", () => {
  it("lists the artwork films and their layers", async () => {
    const r = (await getDesignOverview(BBB)) as DesignOverview;
    expect(r.films).toContainEqual({
      name: "lyr3",
      layers: [
        "BOARD_GEOMETRY/SC_DNREV_1",
        "BOARD_GEOMETRY/TOOLING_CORNERS",
        "VIA_CLASS/LYR3",
        "PIN/LYR3",
        "ETCH/LYR3",
        "DRAWING_FORMAT/TITLE_BLOCK",
      ],
    });
  });
});
