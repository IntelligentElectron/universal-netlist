import { describe, expect, it } from "vitest";
import { kicadTextLines, type KicadText } from "./glyphs.js";

/**
 * The values here were measured on a specimen board plotted by kicad-cli 10.0.8: a text 10 mm
 * high and wide, 0.1 mm thick, anchored left and bottom at the origin. One lattice unit is 10/21
 * mm; the first pen position is 0.138 units right of the anchor and the baseline 2.581 units
 * above it.
 */
const U = 10000 / 21;
const text = (written: string, more: Partial<KicadText> = {}) =>
  (
    kicadTextLines({
      text: written,
      x: 0,
      y: 0,
      width: 10000,
      height: 10000,
      thickness: 100,
      horizontal: "left",
      vertical: "bottom",
      rotation: 0,
      mirrored: false,
      italic: false,
      ...more,
    }) ?? []
  )
    .map(([a, b]) =>
      [a[0] / U, a[1] / U, b[0] / U, b[1] / U].map((v) => Math.round(v * 1000) / 1000)
    )
    .sort((p, q) => p[0] - q[0] || p[1] - q[1]);

describe("KiCad's stroke font", () => {
  it("draws a bar over `~{...}`, a tenth of the width in from each end", () => {
    expect(text("~{H}")).toEqual([
      [2.238, 29.411, 20.038, 29.411],
      [5.138, 2.581, 5.138, 23.581],
      [5.138, 13.581, 17.138, 13.581],
      [17.138, 2.581, 17.138, 23.581],
    ]);
    // the bar spans what it holds, a subscript included, at the same height
    expect(text("~{A_{2}}B")).toContainEqual([2.238, 29.411, 32.038, 29.411]);
    expect(text("H_{~{H}}H")).toContainEqual([24.238, 29.411, 37.638, 29.411]);
    // nothing inside: no bar
    expect(text("H~{}H")).toHaveLength(6);
  });

  it("sets `_{...}` and `^{...}` at 0.8 of the size, below and above the baseline", () => {
    expect(text("_{H}")).toEqual([
      [4.138, 0.261, 4.138, 17.061],
      [4.138, 9.061, 13.738, 9.061],
      [13.738, 0.261, 13.738, 17.061],
    ]);
    expect(text("^{H}")).toEqual([
      [4.138, 8.661, 4.138, 25.461],
      [4.138, 17.461, 13.738, 17.461],
      [13.738, 8.661, 13.738, 25.461],
    ]);
    // the next character starts after the small ones' own advance
    expect(text("H_{HH}H").at(-1)).toEqual([74.338, 2.581, 74.338, 23.581]);
  });

  it("draws a group the line does not close as it is written", () => {
    // `~`, `{` and `H`, each its own glyph
    expect(text("~{H").length).toBeGreaterThan(text("H").length + 6);
    expect(text("H}")).not.toEqual([]);
  });

  it("leans an italic subscript within its own glyph", () => {
    // on one fixture's film the stem of the subscript B of an italic V_{BATT} leans 2.1 units over
    // its 16.8 of height, and starts 0.1 left of where the upright stem stands
    const upright = text("V_{B}").find((l) => l[0] === l[2] && l[3] - l[1] > 16)!;
    const stems = text("V_{B}", { italic: true }).filter(
      (l) => Math.abs(l[3] - l[1] - 16.8) < 0.01 && Math.abs(l[2] - l[0] - 2.1) < 0.01
    );
    expect(stems).toHaveLength(1);
    expect(stems[0][0]).toBeCloseTo(upright[0] - 0.1, 3);
  });

  it("has the characters past ASCII that the most boards hold", () => {
    // the ohm sign: 19 strokes, the next character 24 units on
    expect(text("Ω")).toHaveLength(19);
    expect(text("ΩH")[19][0] - text("H")[0][0]).toBeCloseTo(24, 3);
    expect(text("µ±°©é")).not.toEqual([]);
    // a character outside the table leaves the whole text without lines
    expect(
      kicadTextLines({
        ...({} as KicadText),
        text: "\u{1F600}",
        width: 1,
        height: 1,
        thickness: 0,
        x: 0,
        y: 0,
        horizontal: "left",
        vertical: "bottom",
        rotation: 0,
        mirrored: false,
        italic: false,
      })
    ).toBeUndefined();
  });
});
