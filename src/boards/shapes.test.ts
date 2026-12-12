import { describe, expect, it } from "vitest";
import {
  areaShape,
  closest,
  crossings,
  depth,
  padShape,
  split,
  strokeShapes,
  tree,
  type Shape,
} from "./shapes.js";

const gap = (a: Shape[], b: Shape[]) => closest(tree(a), tree(b))!.gap;
const at = (x: number, y: number) => ({ x, y, rotation: 0 });
const circle = (x: number, y: number, width: number) =>
  padShape({ shape: "circle", width }, at(x, y), false, "pad");

describe("closest", () => {
  it("measures two circles edge to edge, and gives the two nearest points", () => {
    const nearest = closest(tree([circle(0, 0, 1000)]), tree([circle(3000, 4000, 2000)]))!;
    expect(nearest.gap).toBeCloseTo(5000 - 500 - 1000, 6);
    expect(nearest.from[0]).toBeCloseTo(300, 6);
    expect(nearest.from[1]).toBeCloseTo(400, 6);
    expect(nearest.to[0]).toBeCloseTo(2400, 6);
    expect(nearest.to[1]).toBeCloseTo(3200, 6);
  });

  it("measures a circle to a rectangle's side and to its corner", () => {
    const rectangle = padShape(
      { shape: "rectangle", width: 2000, height: 1000 },
      at(0, 0),
      false,
      "pad"
    );
    expect(gap([circle(3000, 0, 1000)], [rectangle])).toBeCloseTo(3000 - 1000 - 500, 6);
    expect(gap([circle(4000, 4500, 1000)], [rectangle])).toBeCloseTo(5000 - 500, 6);
  });

  it("measures an oval turned a quarter along its long side", () => {
    const oval = padShape(
      { shape: "oval", width: 3000, height: 1000 },
      { x: 0, y: 0, rotation: 90 },
      false,
      "pad"
    );
    // upright, it reaches 500 in x and 1500 in y
    expect(gap([oval], [circle(2000, 1000, 400)])).toBeCloseTo(2000 - 500 - 200, 6);
    expect(gap([oval], [circle(0, 3000, 400)])).toBeCloseTo(3000 - 1500 - 200, 6);
  });

  it("measures a round-ended track and a square-ended one from their ends", () => {
    const dot = [circle(2000, 0, 200)];
    const points = [
      [0, 0],
      [1000, 0],
    ] as [number, number][];
    expect(gap(strokeShapes(points, 200, undefined, "track"), dot)).toBeCloseTo(800, 6);
    expect(gap(strokeShapes(points, 200, "flat", "track"), dot)).toBeCloseTo(900, 6);
    expect(gap(strokeShapes(points, 200, "square", "track"), dot)).toBeCloseTo(800, 6);
    // beside the end, a flat end stops at the end point and a square one reaches past it
    const beside = [circle(1050, 300, 100)];
    expect(gap(strokeShapes(points, 200, "flat", "track"), beside)).toBeCloseTo(
      Math.hypot(50, 200) - 50,
      6
    );
    expect(gap(strokeShapes(points, 200, "square", "track"), beside)).toBeCloseTo(150, 6);
  });

  it("measures to an arc within a tenth of a micrometre", () => {
    // a quarter of a circle of radius 5000 about the origin, drawn 200 wide
    const arc = strokeShapes(
      [
        [5000, 0],
        [0, 5000, 0, 0, "ccw"],
      ],
      200,
      undefined,
      "track"
    );
    const inner = gap(arc, [circle(0, 0, 1000)]);
    expect(inner).toBeGreaterThanOrEqual(5000 - 100 - 500 - 0.1);
    expect(inner).toBeLessThanOrEqual(5000 - 100 - 500);
  });

  it("answers 0 for shapes that cross and for one inside the other", () => {
    const area = areaShape(
      [
        [0, 0],
        [10000, 0],
        [10000, 10000],
        [0, 10000],
      ],
      undefined,
      "pour"
    );
    expect(gap([circle(5000, 5000, 500)], [area])).toBe(0);
    expect(gap([circle(10100, 5000, 500)], [area])).toBe(0);
  });

  it("measures a pad in a pour's cutout to the cutout's edge", () => {
    const area = areaShape(
      [
        [0, 0],
        [10000, 0],
        [10000, 10000],
        [0, 10000],
      ],
      [
        [
          [4000, 4000],
          [6000, 4000],
          [6000, 6000],
          [4000, 6000],
        ],
      ],
      "pour"
    );
    expect(gap([circle(5000, 5000, 500)], [area])).toBeCloseTo(1000 - 250, 6);
    expect(depth(area, [5000, 5000])).toBeCloseTo(1000, 6);
    expect(depth(area, [2000, 5000])).toBeLessThan(0);
  });
});

describe("crossings", () => {
  it("finds where a path enters a pad, by its length along the path", () => {
    const found = crossings(
      [
        [0, 0],
        [3000, 0],
        [3000, 4000],
      ],
      circle(3000, 4000, 2000)
    );
    expect(found).toHaveLength(1);
    expect(found[0].s).toBeCloseTo(3000 + 3000, 3);
    expect(found[0].at[1]).toBeCloseTo(3000, 3);
  });
});

describe("split", () => {
  it("puts the kth smallest key at k, none larger before it and none smaller after", () => {
    let seed = 7;
    const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 10;
    for (const n of [2, 3, 9, 100, 1001]) {
      // few distinct values, so ties around the median are common
      const key = Float64Array.from({ length: n }, () => Math.floor(random()));
      for (const [lo, hi] of [
        [0, n],
        [1, n],
        [0, n - 1],
      ]) {
        if (hi - lo < 2) continue;
        const order = Int32Array.from({ length: n }, (_, i) => i);
        const k = (lo + hi) >> 1;
        split(order, key, lo, hi, k);
        expect([...order].sort((a, b) => a - b)).toEqual([...Array(n).keys()]);
        for (let q = lo; q < k; q++) expect(key[order[q]]).toBeLessThanOrEqual(key[order[k]]);
        for (let q = k; q < hi; q++) expect(key[order[q]]).toBeGreaterThanOrEqual(key[order[k]]);
        // outside [lo, hi) nothing moves
        for (let q = 0; q < lo; q++) expect(order[q]).toBe(q);
        for (let q = hi; q < n; q++) expect(order[q]).toBe(q);
      }
    }
  });
});
