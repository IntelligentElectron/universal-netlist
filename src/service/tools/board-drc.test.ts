import { existsSync } from "node:fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { distanceBoard } from "../../../test/helpers/board-distance-sample.js";
import { loadBoard } from "../../boards/load.js";
import {
  toUniversalBoardDocument,
  validateUniversalBoard,
  type UniversalBoard,
} from "../../boards/universal-board.js";
import { nodeFileReader } from "../../parsers/context.js";
import { callTool } from "../../tools/index.js";
import { runChecks } from "./board-drc.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures");

/** The sample board with something changed. */
const changed = (change: (board: UniversalBoard) => void): UniversalBoard => {
  const board = distanceBoard();
  change(board);
  return board;
};

const square = (x: number, y: number, half: number): Array<[number, number]> => [
  [x - half, y - half],
  [x + half, y - half],
  [x + half, y + half],
  [x - half, y + half],
];

describe("runChecks on the sample board", () => {
  it("finds the one track end the sample leaves joined to nothing", () => {
    const result = runChecks(distanceBoard());
    // net A's branch on the bottom runs from the via down to 14000,20000 and stops there
    expect(result.violations).toEqual([
      { check: "dangling_track", net: "A", layer: "BOTTOM", at: [14000, 20000] },
    ]);
    expect(result.checks).toEqual({
      open: 0,
      short: 0,
      dangling_track: 1,
      dangling_via: 0,
      off_board: 0,
      hole_overlap: 0,
      isolated_pour: 0,
    });
  });

  it("runs only the checks named", () => {
    expect(Object.keys(runChecks(distanceBoard(), ["open", "short"]).checks)).toEqual([
      "open",
      "short",
    ]);
  });

  it("reports a net whose pins the copper does not join, with its groups", () => {
    const board = changed((b) => b.copper!.A.tracks!.shift());
    expect(runChecks(board, ["open"]).violations).toEqual([
      { check: "open", net: "A", groups: [["J1.1"], ["R1.1"]] },
    ]);
  });

  it("reports copper of two nets that touch, with both objects and the point", () => {
    // a track of net B from its pin straight up across net A's track
    const board = changed((b) => {
      b.copper!.B = {
        tracks: [
          {
            layer: "TOP",
            width: 200,
            points: [
              [11270, 10000],
              [11270, 14000],
            ],
          },
        ],
      };
    });
    const [short] = runChecks(board, ["short"]).violations;
    expect(short).toMatchObject({
      check: "short",
      nets: ["A", "B"],
      layer: "TOP",
      objects: [
        { kind: "track", net: "A" },
        { kind: "track", net: "B" },
      ],
      at: [11270, 13000],
    });
  });

  it("lets two nets a net tie joins touch inside its pads", () => {
    // R1 becomes a net tie whose two pads overlap
    const board = changed((b) => {
      b.footprints!.RES.pads[1].x = -200;
      b.footprints!.RES.netTies = [["1", "2"]];
    });
    expect(runChecks(board, ["short"]).checks.short).toBe(0);
    delete board.footprints!.RES.netTies;
    expect(runChecks(board, ["short"]).checks.short).toBe(1);
  });

  it("shorts the nets a piece of copper on no net bridges, and no net it touches alone", () => {
    const strip = (x0: number, x1: number) => ({
      layer: "TOP",
      width: 200,
      points: [
        [x0, 10000],
        [x1, 10000],
      ] as Array<[number, number]>,
    });
    // from J1.2 (net B) to R1.1 (net A), and then from J1.2 to nothing
    expect(
      runChecks(
        changed((b) => (b.copper![""] = { tracks: [strip(11270, 19000)] })),
        ["short"]
      ).violations
    ).toMatchObject([{ nets: ["B", "A"] }]);
    expect(
      runChecks(
        changed((b) => (b.copper![""] = { tracks: [strip(11270, 13000)] })),
        ["short"]
      ).checks.short
    ).toBe(0);
  });

  it("reports a via joined on fewer than two layers, with the layers it joins", () => {
    const board = changed((b) => b.copper!.A.vias!.push({ x: 25000, y: 13000, padstack: "VIA" }));
    expect(runChecks(board, ["dangling_via"]).violations).toEqual([
      { check: "dangling_via", net: "A", at: [25000, 13000], layers: [] },
    ]);
  });

  it("leaves out a via with no hole, a pad placed on its own", () => {
    const board = changed((b) => {
      b.padstacks!.TESTPAD = { pads: { TOP: { shape: "circle", width: 600 } } };
      b.copper!.A.vias!.push({ x: 25000, y: 13000, padstack: "TESTPAD" });
    });
    expect(runChecks(board, ["dangling_via"]).checks.dangling_via).toBe(0);
  });

  it("reports copper off the board, and a via once for all its layers", () => {
    const board = changed((b) => b.copper!.A.vias!.push({ x: 30000, y: 13000, padstack: "VIA" }));
    expect(runChecks(board, ["off_board"]).violations).toEqual([
      {
        check: "off_board",
        object: { kind: "via", net: "A", at: [30000, 13000] },
        layer: "TOP",
        at: [30000, 13000],
      },
    ]);
  });

  it("leaves copper on no net wholly off the board out, as artwork beside it", () => {
    const board = changed((b) => {
      b.copper![""] = { pours: [{ layer: "TOP", points: square(40000, 40000, 1000) }] };
    });
    expect(runChecks(board, ["off_board"]).checks.off_board).toBe(0);
  });

  it("leaves out a track on no net drawn along the edge, and keeps one across it", () => {
    const along = changed((b) => {
      b.copper![""] = {
        tracks: [
          {
            layer: "TOP",
            width: 100,
            points: [
              [0, 0],
              [30000, 0],
            ],
          },
        ],
      };
    });
    expect(runChecks(along, ["off_board"]).checks.off_board).toBe(0);
    const across = changed((b) => {
      b.copper![""] = {
        tracks: [
          {
            layer: "TOP",
            width: 100,
            points: [
              [1000, 1000],
              [1000, -1000],
            ],
          },
        ],
      };
    });
    expect(runChecks(across, ["off_board"]).checks.off_board).toBe(1);
  });

  it("says so where the board has no outline", () => {
    const board = changed((b) => delete b.drawings!.outline);
    expect(runChecks(board, ["off_board"]).notes).toContain(
      "The board has no closed outline, so off_board did not run."
    );
  });

  it("reports two holes that overlap", () => {
    const board = changed((b) => b.copper!.A.vias!.push({ x: 9230, y: 10000, padstack: "VIA" }));
    expect(runChecks(board, ["hole_overlap"]).violations).toMatchObject([
      {
        check: "hole_overlap",
        holes: [
          { kind: "via", net: "A", at: [9230, 10000] },
          { kind: "pad", net: "A", pin: "J1.1", at: [8730, 10000] },
        ],
      },
    ]);
  });

  it("reports pieces of pour that touch only each other", () => {
    const board = changed((b) => {
      b.copper!.A.pours = [
        { layer: "BOTTOM", points: square(25000, 20000, 1000) },
        { layer: "BOTTOM", points: square(26500, 20000, 1000) },
      ];
    });
    expect(runChecks(board, ["isolated_pour"]).checks.isolated_pour).toBe(2);
  });

  it("reports a piece of pour that touches no other copper of its net", () => {
    const board = changed((b) => {
      b.copper!.A.pours = [
        { layer: "BOTTOM", points: square(25000, 20000, 1000) },
        // the second touches the branch track on the bottom
        { layer: "BOTTOM", points: square(14000, 19000, 500) },
      ];
    });
    expect(runChecks(board, ["isolated_pour"]).violations).toEqual([
      {
        check: "isolated_pour",
        net: "A",
        layer: "BOTTOM",
        area: 4000000,
        at: [25000, 20000],
      },
    ]);
  });
});

describe("net ties in a board file", () => {
  it("refuses a tie of a pin no pad of the footprint has", () => {
    const board = changed((b) => (b.footprints!.RES.netTies = [["1", "9"]]));
    expect(() => validateUniversalBoard(toUniversalBoardDocument(board))).toThrow(/ties pin '9'/);
  });
});

describe("runChecks on KiCad boards, as KiCad's own rule check reports them", () => {
  const check = async (file: string) => {
    const loaded = await loadBoard(path.join(FIXTURES, file), nodeFileReader);
    if (typeof loaded === "string") throw new Error(loaded);
    return runChecks(loaded.board).checks;
  };

  it("finds the dangling vias, the co-located holes and the isolated fill of CM5 Minima", async () => {
    expect(await check("kicad/cm5-minima/CM5_MINIMA_3.kicad_pcb")).toEqual({
      open: 0,
      short: 0,
      dangling_track: 0,
      dangling_via: 3,
      off_board: 0,
      hole_overlap: 2,
      isolated_pour: 1,
    });
  });

  it("lets the current sense resistors of Cynthion short their net ties", async () => {
    expect((await check("kicad/cynthion-usb-fpga/cynthion.kicad_pcb")).short).toBe(0);
  });

  it("finds the shorts, dangling track and vias of the KiCad test project", async () => {
    expect(await check("kicad/kicad-make-test-project/test_project.kicad_pcb")).toMatchObject({
      short: 9,
      dangling_track: 1,
      dangling_via: 6,
    });
  });
});

describe("runChecks on a board with planes", () => {
  const ESC = path.join(FIXTURES, "odbpp/altium-infinity-esc/ESC.PcbDoc");

  it.skipIf(!existsSync(ESC))(
    "joins the vias and pins of a plane's net through the plane",
    async () => {
      const loaded = await loadBoard(ESC, nodeFileReader);
      if (typeof loaded === "string") throw new Error(loaded);
      const result = runChecks(loaded.board, ["open", "dangling_via"]);
      expect(result.checks.open).toBe(0);
      // a GND via whose only copper is the plane it reaches through its thermal
      expect(result.violations).toContainEqual({
        check: "dangling_via",
        net: "GND",
        at: [13208, 49276],
        layers: ["Ground Plane"],
      });
    }
  );
});

describe("runChecks on the same board read from two files", () => {
  const shorts = async (file: string) => {
    const loaded = await loadBoard(path.join(FIXTURES, file), nodeFileReader);
    if (typeof loaded === "string") throw new Error(loaded);
    return runChecks(loaded.board, ["short", "off_board"]).checks;
  };

  it(
    "finds no short on the ODB++ jobs of two Allegro boards, as on their .brd files",
    { timeout: 120_000 },
    async () => {
      // each plane clearance of these jobs is a hole of one whole circle
      for (const job of [
        "odbpp/allegro-parallella-meta-carrier/meta_carrier_odb_rev1.zip",
        "odbpp/allegro-pc069c/pc069c_toplevel_25.tgz",
      ])
        expect(await shorts(job), job).toEqual({ short: 0, off_board: 0 });
    }
  );

  it(
    "leaves no strip of one split-plane region against the region inside it",
    { timeout: 120_000 },
    async () => {
      // plane G of fmc-dio: LVDS_REF regions inside a P3V3 region. The four shorts left are the
      // shield slots of J41, whose antipad on a plane no file shows (docs/altium-pcbdoc-format.md)
      const loaded = await loadBoard(
        path.join(FIXTURES, "altium/fmc-dio-32chlvdsa/PCB-Layout/FMC_DIO_32ch_lvds_a.PcbDoc"),
        nodeFileReader
      );
      if (typeof loaded === "string") throw new Error(loaded);
      const found = runChecks(loaded.board, ["short", "isolated_pour"]);
      expect(found.checks).toEqual({ short: 4, isolated_pour: 0 });
      expect(
        found.violations.every((v) => v.check === "short" && v.objects[1].pin === "J41.SHIELD")
      ).toBe(true);
    }
  );
});

describe("run_drc", () => {
  it("pages the violations and keeps each check's true count", async () => {
    const result = (await callTool("run_drc", {
      board: path.join(FIXTURES, "kicad/kicad-make-test-project/test_project.kicad_pcb"),
      max_results: 5,
    })) as Record<string, unknown>;
    expect(result.violationCount).toBe(17);
    expect((result.violations as unknown[]).length).toBe(5);
    expect(result.nextOffset).toBe(5);
    expect(result.checks).toMatchObject({ short: 9 });
  });

  it("refuses a check it does not run, naming the argument and the checks", async () => {
    const result = (await callTool("run_drc", {
      board: path.join(FIXTURES, "kicad/kicad-make-test-project/test_project.kicad_pcb"),
      checks: ["clearance"],
    })) as { error: string };
    expect(result.error).toContain(
      `Each item of "checks" is one of 'open', 'short', 'dangling_track', 'dangling_via', 'off_board', 'hole_overlap', 'isolated_pour', not 'clearance'.`
    );
  });
});
