import path from "path";
import { describe, expect, it } from "vitest";
import { distanceBoard } from "../../../test/helpers/board-distance-sample.js";
import { copperItems, netGraph, pinNode, shortestPath } from "../../boards/connectivity.js";
import { loadBoard } from "../../boards/load.js";
import { pathLength } from "../../boards/measure.js";
import type { UniversalBoard } from "../../boards/universal-board.js";
import { nodeFileReader } from "../../parsers/context.js";
import { measureDistance, type BoardDistanceResult } from "./board-distance.js";

const measure = (
  board: UniversalBoard,
  from: string,
  to: string,
  copperLayer?: string,
  bodyLayer?: string
): BoardDistanceResult => {
  const result = measureDistance(board, from, to, { copperLayer, bodyLayer });
  if ("error" in result) throw new Error(result.error);
  return result;
};

describe("measureDistance on the sample board", () => {
  const board = distanceBoard();

  it("gives centre to centre with its two parts", () => {
    expect(measure(board, "J1", "R1").center).toEqual({ distance: 10000, dx: 10000, dy: 0 });
    expect(measure(board, "5000,5000", "8000,9000").center).toEqual({
      distance: 5000,
      dx: 3000,
      dy: 4000,
    });
  });

  it("gives the copper gap with its layer, its two points and what each end is", () => {
    // a round pad 1600 wide at x 11270, and a pad 1000 wide at x 19000
    expect(measure(board, "J1.2", "R1.1").copper).toEqual({
      gap: 6430,
      layer: "TOP",
      fromPoint: [12070, 10000],
      toPoint: [18500, 10000],
      fromWhat: "pad J1.2, circle 1600",
      toWhat: "pad R1.1, rectangle 1000 x 800",
    });
  });

  it("marks copper that touches as an overlap with gap 0", () => {
    expect(measure(board, "J1.1", "at 8730,11500").copper).toMatchObject({ gap: 0, overlap: true });
  });

  it("lists each layer both have copper on, nearest first", () => {
    // net A's track passes the through-hole pin of net B nearer on the top than on the bottom
    const { copper, copperByLayer } = measure(board, "J1.2", "A");
    expect(copperByLayer!.map((g) => g.layer)).toEqual(["TOP", "BOTTOM"]);
    expect(copper!.gap).toBe(copperByLayer![0].gap);
    expect(measure(board, "J1.2", "A", "BOTTOM").copper!.layer).toBe("BOTTOM");
  });

  it("measures things on opposite sides as projected, with no copper gap", () => {
    const result = measure(board, "R1.2", "at 14000,16000");
    expect(result.to).toMatchObject({ kind: "track", layer: "BOTTOM" });
    expect(result.copper).toBeUndefined();
    // from the pad corner at 20500,10400 to the round end of the track about 14000,13000
    expect(result.projected!.gap).toBe(6900.7);
  });

  it("measures hole wall to hole wall, and a hole to the other's copper", () => {
    // holes 800 wide, 2540 apart
    expect(measure(board, "J1.1", "J1.2").hole!.gap).toBe(1740);
    // the hole of J1.2 to the pad of J1.1, on net A: 2540 less 400 and 800
    expect(measure(board, "J1.2", "A").holeToCopper).toMatchObject({
      gap: 1340,
      fromWhat: "hole of J1.2, circle 800",
      toWhat: "pad J1.1, circle 1600",
    });
  });

  it("brings the one hole of a via found at a point", () => {
    const result = measure(board, "at 14000,13000", "J1.1");
    expect(result.from).toMatchObject({ kind: "via", net: "A" });
    expect(result.hole).toMatchObject({ fromWhat: expect.stringMatching(/^via hole/) });
  });

  it("measures bodies on the layer body_layer names", () => {
    // courtyards 5000 and 4000 wide about parts 10000 apart
    expect(measure(board, "J1", "R1", undefined, "COURT").body).toMatchObject({
      gap: 5500,
      layer: "COURT",
    });
  });

  it("measures to the board outline", () => {
    // the pad of J1.1 reaches x 7930; the edge is at x 0
    expect(measure(board, "J1", "outline").copper!.gap).toBe(7930);
    expect(measure(board, "5000,5000", "outline").copper!.gap).toBe(5000);
  });

  it("gives the routed length between two pins of a net, along track centre lines", () => {
    expect(measure(board, "J1.1", "R1.1").routed).toEqual({
      length: 16270,
      byLayer: [{ layer: "TOP", length: 16270 }],
      viaCount: 0,
    });
    // from the via, 5000 along the top and 3000 down to the pin
    expect(measure(board, "at 14000,13000", "R1.1").routed).toMatchObject({ length: 8000 });
  });

  it("says a net's pins are not connected where no copper joins them", () => {
    const open = distanceBoard();
    delete open.copper;
    expect(measure(open, "J1.1", "R1.1").routed).toEqual({ connected: false });
  });

  it("answers throughPour where only a pour joins two pins", () => {
    const poured = distanceBoard();
    poured.copper = {
      A: {
        pours: [
          {
            layer: "TOP",
            points: [
              [8000, 9000],
              [19500, 9000],
              [19500, 9700],
              [8000, 9700],
            ],
          },
        ],
      },
    };
    expect(measure(poured, "J1.1", "R1.1").routed).toEqual({ throughPour: true });
  });

  it("reads a name as a pin, then a component, then a net", () => {
    const named = distanceBoard();
    named.nets.J1 = { R1: ["2"] };
    delete named.nets.C;
    expect(measure(named, "J1", "R1").from.kind).toBe("component");
    expect(measure(named, "J1.1", "R1").from).toMatchObject({ kind: "pin", net: "A" });
    expect(measure(named, "A", "R1").from.kind).toBe("net");
  });

  it("refuses in one sentence", () => {
    const refusal = (from: string, to: string, copperLayer?: string, bodyLayer?: string) =>
      measureDistance(board, from, to, { copperLayer, bodyLayer });
    expect(refusal("X9", "J1")).toEqual({
      error: "'X9' is not a pin, a component or a net of this board.",
    });
    expect(refusal("J1", "R1", "COURT")).toEqual({
      error: "'COURT' is not a copper layer of this board; its copper layers are 'TOP', 'BOTTOM'.",
    });
    expect(refusal("at 1000,1000", "J1")).toEqual({ error: "No copper is at 1000,1000." });
    expect(refusal("at 14000,16000", "J1", "TOP")).toEqual({
      error: "No copper is at 14000,16000 on layer 'TOP'.",
    });
    expect(refusal("J1", "R1", undefined, "TOP")).toEqual({
      error: "Neither thing has anything drawn on layer 'TOP'; they have figures on 'COURT'.",
    });
    const bare = distanceBoard();
    delete bare.drawings;
    expect(measureDistance(bare, "J1", "outline")).toEqual({ error: "This board has no outline." });
  });
});

const fixture = (...parts: string[]) => path.resolve(__dirname, "../../../test/fixtures", ...parts);
const load = async (file: string): Promise<UniversalBoard> => {
  const loaded = await loadBoard(file, nodeFileReader);
  if (typeof loaded === "string") throw new Error(loaded);
  return loaded.board;
};

/** Gaps KiCad's own rule check reports for these boards, as its "actual" value. */
describe("measureDistance against KiCad's rule check", () => {
  it("equals KiCad's clearance between vias, pads and tracks", async () => {
    const board = await load(fixture("kicad-boards/leaf-rv1126-custom-rules/leaf.kicad_pcb"));
    expect(measure(board, "at 165293.15,-81670", "at 165233.15,-82130").copper!.gap).toBe(113.9);
    expect(measure(board, "RN6.2", "RN6.1", "B.Cu").copper!.gap).toBe(180);
    // a via with no pad on the bottom: KiCad measures the track to its hole there
    expect(measure(board, "at 152710,-90010", "/DDR/DDR4_DQS3N").holeToCopper).toMatchObject({
      gap: 95,
      layer: "B.Cu",
      fromWhat: "via hole, circle 200",
    });
  });

  it("equals KiCad's edge clearance and hole clearance", async () => {
    const board = await load(fixture("kicad/ingame-hid-kicad5/board.kicad_pcb"));
    expect(measure(board, "outline", "at 137614.9,-101404.9", "F.Cu").copper!.gap).toBe(440.2);
    expect(measure(board, "at 157554.1,-87253.95", "J1", "B.Cu").holeToCopper!.gap).toBe(200.9);
  });

  it("finds a net at its clearance from its neighbour", async () => {
    const board = await load(fixture("kicad/easyduino-rp2040/Easyduino_RP2040.kicad_pcb"));
    expect(measure(board, "/SWCLK", "/SWD").copper!.gap).toBe(150);
  });
});

describe("measureDistance on a negative layer", () => {
  it("measures a hole to the copper the plane leaves around it", async () => {
    const board = await load(fixture("odbpp/altium-infinity-esc/ESC.PcbDoc"));
    const result = measure(board, "LED_G", "GND", "Ground Plane");
    expect(result.copper).toBeUndefined();
    expect(result.holeToCopper).toMatchObject({ gap: 202.3, layer: "Ground Plane" });
  });
});

describe("routed length on real boards", () => {
  it("is the track length of a two-pin net routed pad centre to pad centre", async () => {
    const board = await load(fixture("kicad/easyduino-rp2040/Easyduino_RP2040.kicad_pcb"));
    let checked = 0;
    for (const [net, members] of Object.entries(board.nets)) {
      const pins = Object.entries(members).flatMap(([r, ps]) => ps.map((p) => pinNode(r, p)));
      const copper = board.copper?.[net];
      if (pins.length !== 2 || !copper?.tracks?.length || copper.vias?.length) continue;
      const total = copper.tracks.reduce((sum, t) => sum + pathLength(t.points), 0);
      const routed = shortestPath(netGraph(copperItems(board, { net })), pins[0], pins[1]);
      if (!routed) continue;
      // never longer than the tracks; shorter by a stub, a second branch or a step inside a pad
      expect(routed.length, net).toBeLessThanOrEqual(total + 0.5);
      if (Math.abs(routed.length - total) <= 1) checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(20);
  });
});
