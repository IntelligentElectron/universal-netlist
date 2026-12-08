import { describe, expect, it } from "vitest";
import type { UniversalBoard } from "./universal-board.js";
import { netsByPin, placedDrawings } from "./view.js";

const board = (rotation: number, layer: string): UniversalBoard => ({
  layers: [
    { name: "TOP", type: "copper", opposite: "BOTTOM" },
    { name: "BOTTOM", type: "copper", opposite: "TOP" },
    { name: "silkT", type: "silkscreen", opposite: "silkB" },
    { name: "silkB", type: "silkscreen", opposite: "silkT" },
  ],
  nets: { A: { "A.1": ["2"] }, B: { A: ["1.2"] } },
  components: { U1: { footprint: "F", layer, x: 1000, y: 0, rotation } },
  footprints: {
    F: {
      pads: [],
      drawings: {
        silkT: [
          {
            text: "R",
            x: 100,
            y: 0,
            height: 50,
            rotation: 30,
            shapes: [
              {
                points: [
                  [100, 0],
                  [150, 0],
                ],
                width: 5,
              },
            ],
          },
        ],
      },
    },
  },
});

describe("placedDrawings", () => {
  it("turns a footprint's text with its component: anchor, angle and drawn shapes", () => {
    expect(placedDrawings(board(90, "TOP"), "U1")).toEqual([
      {
        layer: "silkT",
        figure: {
          text: "R",
          x: 1000,
          y: 100,
          height: 50,
          rotation: 120,
          shapes: [
            {
              points: [
                [1000, 100],
                [1000, 150],
              ],
              width: 5,
            },
          ],
        },
      },
    ]);
  });

  it("mirrors the text of a component on the bottom", () => {
    expect(placedDrawings(board(90, "BOTTOM"), "U1")).toEqual([
      {
        layer: "silkB",
        figure: {
          text: "R",
          x: 1000,
          y: -100,
          height: 50,
          rotation: 60,
          mirrored: true,
          shapes: [
            {
              points: [
                [1000, -100],
                [1000, -150],
              ],
              width: 5,
            },
          ],
        },
      },
    ]);
  });
});

describe("netsByPin", () => {
  it("keeps apart a dotted refdes and a dotted pin", () => {
    expect(netsByPin(board(0, "TOP")).size).toBe(2);
  });
});
