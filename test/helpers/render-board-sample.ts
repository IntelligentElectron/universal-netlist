/**
 * A small board for the render_board tests: three copper layers (the inner one negative),
 * an outline, two parts on the top, one on the bottom, and a net with a track.
 */
import type { UniversalBoard } from "../../src/boards/universal-board.js";

export const sampleBoard = (): UniversalBoard => ({
  layers: [
    { name: "TOP", type: "copper", opposite: "BOTTOM" },
    { name: "PLANE", type: "copper", negative: true },
    { name: "BOTTOM", type: "copper", opposite: "TOP" },
    { name: "outline", type: "outline" },
  ],
  nets: { N1: { T1: ["1"], B1: ["1"] }, N2: { T2: ["1"] } },
  components: {
    T1: { footprint: "R", layer: "TOP", x: 10000, y: 10000, rotation: 0 },
    T2: { footprint: "R", layer: "TOP", x: 20000, y: 10000, rotation: 0 },
    B1: { footprint: "R", layer: "BOTTOM", x: 30000, y: 20000, rotation: 90 },
  },
  footprints: {
    R: {
      pads: [
        { pin: "1", x: -1000, y: 0, padstack: "SMD" },
        { pin: "2", x: 1000, y: 0, padstack: "SMD" },
      ],
    },
  },
  padstacks: { SMD: { pads: { TOP: { shape: "rectangle", width: 1000, height: 800 } } } },
  copper: {
    N1: {
      tracks: [
        {
          layer: "TOP",
          width: 250,
          points: [
            [9000, 10000],
            [9000, 25000],
          ],
        },
      ],
    },
  },
  drawings: {
    outline: [
      {
        points: [
          [0, 0],
          [40000, 0],
          [40000, 30000],
          [0, 30000],
        ],
      },
    ],
  },
});
