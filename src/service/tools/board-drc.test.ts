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

  it("names no net for copper on no net, and leaves a track on no net out of dangling_track", () => {
    const board = changed((b) => {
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
    const result = runChecks(board, ["dangling_track", "off_board"]);
    expect(result.checks).toEqual({ dangling_track: 1, off_board: 1 });
    expect(result.violations.find((v) => v.check === "off_board")).toMatchObject({
      object: { kind: "track" },
    });
    expect(JSON.stringify(result.violations)).not.toContain('"net":""');
  });

  it("reports a finding two items state once", () => {
    // a track of net A drawn round to where it starts, joined to nothing: both ends are one point
    const board = changed((b) =>
      b.copper!.A.tracks!.push({
        layer: "TOP",
        width: 200,
        points: [...square(25000, 5000, 1000), [24000, 4000]],
      })
    );
    const found = runChecks(board, ["dangling_track"]).violations;
    expect(found.filter((v) => "at" in v && v.at[0] === 24000)).toEqual([
      { check: "dangling_track", net: "A", layer: "TOP", at: [24000, 4000] },
    ]);
  });

  it("reports a short track lying on one other track on a KiCad board, at the end KiCad names", () => {
    // 50 µm of net A drawn on top of net A's long track: both its ends lie in that track
    const board = changed((b) =>
      b.copper!.A.tracks!.push({
        layer: "TOP",
        width: 200,
        points: [
          [15000, 13000],
          [15050, 13000],
        ],
      })
    );
    const on = (origin?: Parameters<typeof runChecks>[2]) =>
      runChecks(board, ["dangling_track"], origin).violations.filter(
        (v) => "layer" in v && v.layer === "TOP"
      );
    // the long track ends nearer the short one's far end, which it joins
    expect(on({ type: "vendor", source: { vendor: "kicad", fileType: ".kicad_pcb" } })).toEqual([
      { check: "dangling_track", net: "A", layer: "TOP", at: [15000, 13000] },
    ]);
    expect(on({ type: "vendor", source: { vendor: "altium", fileType: ".PcbDoc" } })).toEqual([]);
    expect(on()).toEqual([]);
  });

  it("compares the two ends in whole nanometres on a KiCad board, as KiCad does", () => {
    // four tracks of one corner of a real KiCad board; the third is 1.4 nm long, and the first
    // ends 33941.125 nm from one of its ends and 33941.1255 nm from the other: a tie
    const corner: Array<[[number, number], [number, number]]> = [
      [
        [79150, -152550],
        [80653.53, -152550],
      ],
      [
        [80653.53, -152550],
        [80677.53, -152526],
      ],
      [
        [80677.53, -152526],
        [80677.529, -152525.999],
      ],
      [
        [80677.53, -152526],
        [91672.47, -152526],
      ],
    ];
    const board = changed((b) => {
      b.copper!.C = { tracks: corner.map((points) => ({ layer: "TOP", width: 1500, points })) };
    });
    const found = runChecks(board, ["dangling_track"], {
      type: "vendor",
      source: { vendor: "kicad", fileType: ".kicad_pcb" },
    }).violations.filter((v) => "net" in v && v.net === "C");
    // only the two outer ends are in nothing
    expect(found.map((v) => "at" in v && v.at)).toEqual([
      [79150, -152550],
      [91672.5, -152526],
    ]);
  });

  it("reads a track end on copper of another net as a short, not as an end in nothing", () => {
    const board = changed((b) => {
      b.copper!.A.tracks!.push({
        layer: "TOP",
        width: 200,
        points: [
          [16000, 13000],
          [16000, 16000],
        ],
      });
      b.copper!.B = {
        tracks: [
          {
            layer: "TOP",
            width: 200,
            points: [
              [11270, 10000],
              [11270, 16000],
              [16000, 16000],
            ],
          },
        ],
      };
    });
    const result = runChecks(board, ["short", "dangling_track"]);
    expect(result.violations.filter((v) => v.check === "dangling_track")).toEqual([
      { check: "dangling_track", net: "A", layer: "BOTTOM", at: [14000, 20000] },
    ]);
    expect(result.checks.short).toBeGreaterThan(0);
  });

  it("reads an outline drawn twice as one board, and a figure inside it as a cutout", () => {
    const board = changed((b) => {
      const [outline] = b.drawings!.outline;
      b.drawings!.outline = [outline, outline, { points: square(25000, 13000, 1500) }];
      b.copper!.A.vias!.push({ x: 25000, y: 13000, padstack: "VIA" });
    });
    expect(runChecks(board, ["off_board"]).violations).toEqual([
      {
        check: "off_board",
        object: { kind: "via", net: "A", at: [25000, 13000] },
        layer: "TOP",
        at: [25000, 13000],
      },
    ]);
  });

  it("skips off_board where the outline leaves most components off the board", () => {
    const board = changed((b) => (b.drawings!.outline = [{ points: square(28000, 23000, 500) }]));
    const result = runChecks(board, ["off_board"]);
    expect(result.checks.off_board).toBe(0);
    expect(result.notes?.[0]).toMatch(/^The board outline leaves 2 of 2 components off the board/);
  });

  it("says so where the board has no tracks, vias or pours", () => {
    const board = changed((b) => delete b.copper);
    expect(runChecks(board, ["open"]).notes).toContain(
      "The board has no tracks, vias or pours: nothing joins its pads."
    );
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
    return runChecks(loaded.board, undefined, loaded.origin).checks;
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
    // a 6 MB board: under 2 s alone, several times that on a loaded machine
  }, 60_000);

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
    },
    60_000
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

describe("runChecks on an Allegro board whose inner layers leave unconnected pads out", () => {
  const J2032 = path.join(
    FIXTURES,
    "cadence/OSHW-Jetson-Series/reServer Jetson carrier board/reServer J2032/Layout/reServer J2032_V1.brd"
  );

  it("finds no via or pin of another net in the plane voids cut for their holes", async () => {
    const loaded = await loadBoard(J2032, nodeFileReader);
    if (typeof loaded === "string") throw new Error(loaded);
    // the void around a via is its hole and 102 µm: its pad on the plane is suppressed
    expect(runChecks(loaded.board, ["short", "open"]).checks).toEqual({ short: 0, open: 0 });
    // a padstack that keeps its pads on every layer
    expect(loaded.board.padstacks!.PAD1_1C1_6MM.unconnectedPads).toBe(true);
  }, 120_000);
});

describe("runChecks on an Allegro board with negative planes", () => {
  const PARALLELLA = path.join(FIXTURES, "cadence/parallella-board/parallella_layout.brd");

  it.skipIf(!existsSync(PARALLELLA))(
    "cuts each hole's antipad from the planes, so no via of another net shorts them",
    async () => {
      const loaded = await loadBoard(PARALLELLA, nodeFileReader);
      if (typeof loaded === "string") throw new Error(loaded);
      expect(runChecks(loaded.board, ["short", "open"]).checks).toEqual({ short: 0, open: 0 });
    },
    120_000
  );
});

describe("run_drc", () => {
  it("names the zones saved without their fill", async () => {
    const result = (await callTool("run_drc", {
      board: path.join(FIXTURES, "kicad/usb-switch-hatch-microvia/USB Switch.kicad_pcb"),
      checks: ["open"],
    })) as { notes: string[] };
    expect(result.notes).toContain(
      "2 zones have no stored fill, so they pour no copper until they are filled in KiCad and the board saved: net GND on In1.Cu; net /+5V on In2.Cu."
    );
  });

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
