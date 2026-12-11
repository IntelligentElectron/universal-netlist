/**
 * A small board for the query_board_distance tests: two copper layers, an outline, a
 * through-hole connector and a surface-mount resistor on the top, a net routed between
 * them with a via and a branch on the bottom, and a courtyard for each part.
 */
import type { UniversalBoard } from "../../src/boards/universal-board.js";
import { measureDistance } from "../../src/service/tools/board-distance.js";

export const distanceBoard = (): UniversalBoard => ({
  layers: [
    { name: "TOP", type: "copper", opposite: "BOTTOM" },
    { name: "BOTTOM", type: "copper", opposite: "TOP" },
    { name: "COURT", type: "drawing" },
    { name: "outline", type: "outline" },
  ],
  nets: { A: { J1: ["1"], R1: ["1"] }, B: { J1: ["2"] }, C: { R1: ["2"] } },
  components: {
    J1: { footprint: "HDR", layer: "TOP", x: 10000, y: 10000, rotation: 0 },
    R1: { footprint: "RES", layer: "TOP", x: 20000, y: 10000, rotation: 0 },
  },
  footprints: {
    HDR: {
      pads: [
        { pin: "1", x: -1270, y: 0, padstack: "TH" },
        { pin: "2", x: 1270, y: 0, padstack: "TH" },
      ],
      drawings: {
        COURT: [
          {
            points: [
              [-2500, -1500],
              [2500, -1500],
              [2500, 1500],
              [-2500, 1500],
            ],
          },
        ],
      },
    },
    RES: {
      pads: [
        { pin: "1", x: -1000, y: 0, padstack: "SMD" },
        { pin: "2", x: 1000, y: 0, padstack: "SMD" },
      ],
      drawings: {
        COURT: [
          {
            points: [
              [-2000, -1000],
              [2000, -1000],
              [2000, 1000],
              [-2000, 1000],
            ],
          },
        ],
      },
    },
  },
  padstacks: {
    TH: {
      drill: 800,
      pads: {
        TOP: { shape: "circle", width: 1600 },
        BOTTOM: { shape: "circle", width: 1600 },
      },
    },
    SMD: { pads: { TOP: { shape: "rectangle", width: 1000, height: 800 } } },
    VIA: {
      drill: 300,
      pads: { TOP: { shape: "circle", width: 600 }, BOTTOM: { shape: "circle", width: 600 } },
    },
  },
  copper: {
    A: {
      tracks: [
        {
          layer: "TOP",
          width: 200,
          points: [
            [8730, 10000],
            [8730, 13000],
            [19000, 13000],
            [19000, 10000],
          ],
        },
        {
          layer: "BOTTOM",
          width: 200,
          points: [
            [14000, 13000],
            [14000, 20000],
          ],
        },
      ],
      vias: [{ x: 14000, y: 13000, padstack: "VIA" }],
    },
  },
  drawings: {
    outline: [
      {
        points: [
          [0, 0],
          [30000, 0],
          [30000, 25000],
          [0, 25000],
        ],
      },
    ],
  },
});

/** What each form names on the sample board, as `from` and as `to`. */
export const FORMS: Record<string, [string, string]> = {
  point: ["5000,5000", "25000,20000"],
  pin: ["J1.1", "R1.1"],
  component: ["J1", "R1"],
  net: ["A", "B"],
  at: ["at 14000,13000", "at 8730,11500"],
  outline: ["outline", "outline"],
  unknown: ["NOPE", "NOPE"],
};
export const LAYERS: Record<string, string | undefined> = {
  omitted: undefined,
  named: "TOP",
  "not-copper": "COURT",
};

/** A cell's outcome: the distances the answer holds, or what was refused. */
export const outcomeOf = (from: string, to: string, copperLayer: string): string => {
  const result = measureDistance(distanceBoard(), FORMS[from][0], FORMS[to][1], {
    copperLayer: LAYERS[copperLayer],
  });
  if ("error" in result)
    return result.error.includes("copper layer")
      ? "refused: copper_layer"
      : `refused: ${from === "unknown" ? "from" : "to"}`;
  const routed = result.routed;
  return [
    ...(["center", "copper", "copperByLayer", "projected", "hole", "holeToCopper"] as const).filter(
      (key) => result[key] !== undefined
    ),
    ...(routed ? ["length" in routed ? "routed" : "routed without length"] : []),
  ].join(" ");
};
