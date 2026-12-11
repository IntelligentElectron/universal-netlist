import { describe, it, expect } from "vitest";
import { textStrokes, type SetText } from "./glyphs.js";

const set = (over: Partial<SetText>): SetText => ({
  text: "L",
  x: 1000,
  y: 2000,
  height: 600,
  charWidth: 300,
  spacing: 60,
  lineWidth: 50,
  ...over,
});
const box = (lines: ReturnType<typeof textStrokes>) => {
  const points = lines!.flatMap((l) => l.points);
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

describe("the strokes of an Allegro text", () => {
  it("draws a character in its cell, from the anchor, at the block's stroke width", () => {
    // L: the foot along the baseline and the stem, joined into one line
    expect(textStrokes(set({}))).toEqual([
      {
        points: [
          [1250, 2000],
          [1050, 2000],
          [1050, 2600],
        ],
        width: 50,
      },
    ]);
  });

  it("steps one width and one spacing a character, and draws nothing for a space", () => {
    const lines = textStrokes(set({ text: "L L" }))!;
    expect(lines).toHaveLength(2);
    expect(lines[1].points[0]).toEqual([1970, 2000]);
  });

  it("ends or centres the string, n widths and n - 1 spacings long, at the anchor", () => {
    // "LL" is 660 long; an L leaves 50 of its cell free on either side
    expect(box(textStrokes(set({ text: "LL", justify: "right" })))).toEqual([390, 2000, 950, 2600]);
    expect(box(textStrokes(set({ text: "LL", justify: "center" })))).toEqual([
      720, 2000, 1280, 2600,
    ]);
  });

  it("runs a mirrored text the other way, and turns it about the anchor", () => {
    expect(box(textStrokes(set({ mirrored: true })))).toEqual([750, 2000, 950, 2600]);
    expect(box(textStrokes(set({ rotation: 90 })))).toEqual([400, 2050, 1000, 2250]);
  });

  it("states no stroke for a text holding a character it has no strokes for", () => {
    for (const text of ["[XX]", "A@B", "é", "j"])
      expect(textStrokes(set({ text }))).toBeUndefined();
    expect(textStrokes(set({ text: " " }))).toEqual([]);
  });
});
