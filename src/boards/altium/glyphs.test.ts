import { describe, expect, it } from "vitest";
import { strokeText } from "./glyphs.js";

const at = { x: 1000, y: 2000, height: 600, lineWidth: 100 };
/** One height as drawn: 0.999677 of the 600 stated. */
const H = 599.8062;

describe("strokeText", () => {
  it("draws a text from its point, a capital one drawn height tall", () => {
    const lines = strokeText({ ...at, text: "L" })!;
    const points = lines.flatMap((l) => l.points);
    expect(Math.min(...points.map((p) => p[0]))).toBe(1000);
    expect(Math.min(...points.map((p) => p[1]))).toBe(2000);
    expect(Math.max(...points.map((p) => p[1]))).toBeCloseTo(2000 + H, 6);
    expect(lines.every((l) => l.width === 100)).toBe(true);
  });

  it("advances one height, or five sixths of it after a narrow character", () => {
    const left = (text: string) =>
      Math.min(...strokeText({ ...at, text })!.flatMap((l) => l.points.map((p) => p[0])));
    expect(left(" L")).toBeCloseTo(1000 + H, 6);
    expect(left("1L") - left("L")).toBe(0);
    const second = (text: string) =>
      Math.max(...strokeText({ ...at, text })!.flatMap((l) => l.points.map((p) => p[0])));
    expect(second("LL") - second("L")).toBeCloseTo(H, 6);
    expect(second("IL") - second("L")).toBeCloseTo((H * 5) / 6, 6);
  });

  it("turns about the point and mirrors along the baseline", () => {
    const xs = (extra: object) =>
      strokeText({ ...at, text: "L", ...extra })!.flatMap((l) => l.points.map((p) => p[0]));
    const ys = (extra: object) =>
      strokeText({ ...at, text: "L", ...extra })!.flatMap((l) => l.points.map((p) => p[1]));
    expect(Math.min(...xs({ rotation: 90 }))).toBeCloseTo(1000 - H, 6);
    expect(Math.max(...xs({ rotation: 90 }))).toBe(1000);
    expect(Math.min(...ys({ rotation: 90 }))).toBe(2000);
    expect(Math.max(...xs({ mirrored: true }))).toBe(1000);
    expect(Math.min(...xs({ mirrored: true }))).toBeLessThan(1000);
  });

  it("states nothing for a character the table lacks", () => {
    expect(strokeText({ ...at, text: "R@" })).toBeUndefined();
    expect(strokeText({ ...at, text: "a\r\nb" })).toBeUndefined();
  });

  it("draws % only where no character follows it", () => {
    expect(strokeText({ ...at, text: "10%" })).toBeDefined();
    expect(strokeText({ ...at, text: "10% " })).toBeUndefined();
  });
});
