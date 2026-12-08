import { describe, it, expect } from "vitest";
import { boundsOf, pathLength, ringArea } from "./measure.js";
import type { BoardPoint } from "./universal-board.js";

// a circle of radius 10 around the origin, as the schema writes one: two half arcs
const circle: BoardPoint[] = [
  [10, 0],
  [-10, 0, 0, 0, "ccw"],
  [10, 0, 0, 0, "ccw"],
];
// a 20 by 10 slot shape: two straight sides and two half-circle ends of radius 5
const oval: BoardPoint[] = [
  [-10, -5],
  [10, -5],
  [10, 5, 10, 0, "ccw"],
  [-10, 5],
  [-10, -5, -10, 0, "ccw"],
];

describe("measuring document geometry", () => {
  it("includes arcs in a length", () => {
    expect(
      pathLength([
        [0, 0],
        [3, 4],
      ])
    ).toBe(5);
    expect(pathLength(circle)).toBeCloseTo(2 * Math.PI * 10, 9);
    // a quarter turn, either way round
    expect(
      pathLength([
        [10, 0],
        [0, 10, 0, 0, "ccw"],
      ])
    ).toBeCloseTo((Math.PI * 10) / 2, 9);
    expect(
      pathLength([
        [10, 0],
        [0, 10, 0, 0, "cw"],
      ])
    ).toBeCloseTo((3 * Math.PI * 10) / 2, 9);
  });

  it("closes a ring to its first point", () => {
    const square: BoardPoint[] = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
    ];
    expect(pathLength(square, true)).toBe(16);
    expect(ringArea(square)).toBe(16);
    expect(ringArea([...square].reverse())).toBe(16);
  });

  it("includes arcs in an area, whichever way the outline runs", () => {
    expect(ringArea(circle.slice(0, 2).concat([[10, 0, 0, 0, "ccw"]]))).toBeCloseTo(
      Math.PI * 100,
      9
    );
    const area = 20 * 10 + Math.PI * 25;
    expect(ringArea(oval)).toBeCloseTo(area, 9);
    // the same outline run clockwise: every arc flips with it
    const clockwise: BoardPoint[] = [
      [-10, -5],
      [-10, 5, -10, 0, "cw"],
      [10, 5],
      [10, -5, 10, 0, "cw"],
    ];
    expect(ringArea(clockwise)).toBeCloseTo(area, 9);
    // an arc that cuts into the outline takes area away
    expect(
      ringArea([
        [0, 0],
        [20, 0],
        [20, 20],
        [15, 20],
        [5, 20, 10, 20, "cw"],
        [0, 20],
      ])
    ).toBeCloseTo(400 - (Math.PI * 25) / 2, 9);
  });

  it("bounds an arc by where it reaches, not by its ends", () => {
    expect(boundsOf([oval], true)).toEqual({ minX: -15, minY: -5, maxX: 15, maxY: 5 });
    expect(boundsOf([circle])).toEqual({ minX: -10, minY: -10, maxX: 10, maxY: 10 });
    expect(boundsOf([])).toBeUndefined();
  });
});
