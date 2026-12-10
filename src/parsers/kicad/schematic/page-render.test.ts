import { describe, expect, it } from "vitest";
import { renderKicadSheet } from "./page-render.js";

const sheet = (body: string) =>
  renderKicadSheet(`(kicad_sch (version 20231120) (uuid "r") ${body})`, {
    uuidPath: "/r",
    paper: { width: 297, height: 210 },
  });

describe("renderKicadSheet", () => {
  it("runs a label turned 90 up from its anchor and one turned 270 down", () => {
    const up = sheet(`(label "UP" (at 50 50 90) (effects (font (size 1.27 1.27))))`);
    const down = sheet(`(label "DOWN" (at 50 50 270) (effects (font (size 1.27 1.27))))`);
    expect(up).toMatch(/text-anchor="start" transform="rotate\(-90 50 50\)"/);
    expect(down).toMatch(/text-anchor="end" transform="rotate\(-90 50 50\)"/);
  });

  it("draws ~{} with an overbar and _{} as plain text", () => {
    const svg = sheet(`(text "~{CS} and V_{DDA}" (at 10 10 0))`);
    expect(svg).toContain(`<tspan text-decoration="overline">CS</tspan> and VDDA`);
  });

  it("states its size in mils and draws in millimetres", () => {
    expect(sheet("")).toMatch(/viewBox="0 0 11693 8268".*scale\(39\.37/);
  });

  it("leaves out text sized to hide it, as KiCad does", () => {
    const svg = sheet(`(text "TINY" (at 10 10 0) (effects (font (size 0.0254 0.0254))))`);
    expect(svg).not.toContain("TINY");
  });

  it("sweeps an arc through its mid point, as kicad-cli draws it", () => {
    // kicad-cli draws this arc over the top, from (170, 50) back to (150, 50) with sweep 0.
    const svg = sheet(`(arc (start 150 50) (mid 160 40) (end 170 50) (stroke (width 0.3)))`);
    expect(svg).toContain(`d="M150 50A10 10 0 0 1 170 50"`);
  });

  // kicad-cli 10 draws these flags' fields as below: a shown name as "Net Class: ", a field
  // turned 180 read the right way up, ending at its point.
  it("draws a flag's fields as kicad-cli does", () => {
    const field = (value: string, angle: number, show: string) =>
      `(property "Netclass" "${value}" (at 152 36 ${angle}) (show_name ${show})` +
      ` (effects (font (size 1.27 1.27) (italic yes)) (justify left)))`;
    const flag = (fields: string) =>
      sheet(
        `(netclass_flag "" (length 2.54) (shape round) (at 150 40 0)` +
          ` (effects (font (size 1.27 1.27)) (justify left bottom)) ${fields})`
      );
    expect(flag(field("named", 0, "yes"))).toContain(
      `text-anchor="start" font-style="italic"><tspan x="152" y="36.635">Net Class: named</tspan>`
    );
    expect(flag(field("down", 180, "no"))).toContain(
      `text-anchor="end" font-style="italic"><tspan x="152" y="36.635">down</tspan>`
    );
  });

  /** One symbol at (100, 100) with one pin of `shape` on its left, its root at x 94.92. */
  const pinned = (shape: string, units = `(symbol "S_1_1" ${pin(shape)})`) =>
    sheet(
      `(lib_symbols (symbol "T:S" (property "Reference" "U" (at 0 0 0)) ${units}))` +
        `(symbol (lib_id "T:S") (at 100 100 0) (unit 1) (uuid "u")` +
        ` (instances (project "p" (path "/r" (reference "U1") (unit 1)))))`
    );
  const pin = (shape: string) =>
    `(pin input ${shape} (at -10.16 0 0) (length 5.08)` +
    ` (name "IN" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))`;

  it("draws a body that comes after its unit's pins under their names", () => {
    const svg = pinned(
      "line",
      `(symbol "S_1_1" ${pin("line")}) (symbol "S_1_0" (rectangle (start -5.08 5) (end 5 -5) (fill (type background))))`
    );
    expect(svg.indexOf(`fill="#ffffc2"`)).toBeGreaterThan(-1);
    expect(svg.indexOf(`fill="#ffffc2"`)).toBeLessThan(svg.indexOf(">IN<"));
  });

  // Each pin graphic as kicad-cli 10 exports it for a pin whose root is (94.92, 100), at 25 mil.
  it.each([
    [
      "inverted",
      [`<circle cx="94.285" cy="100" r="0.635"`, `x1="89.84" y1="100" x2="93.65" y2="100"`],
    ],
    ["clock", [`d="M94.92 99.365L96.19 100L94.92 100.635"`]],
    [
      "inverted_clock",
      [`<circle cx="94.285" cy="100" r="0.635"`, `d="M94.92 99.365L96.19 100L94.92 100.635"`],
    ],
    ["input_low", [`d="M93.65 100L93.65 98.73L94.92 100"`]],
    [
      "clock_low",
      [`d="M94.92 99.365L96.19 100L94.92 100.635"`, `d="M93.65 100L93.65 98.73L94.92 100"`],
    ],
    ["output_low", [`d="M94.92 98.73L93.65 100"`]],
    ["edge_clock_high", [`d="M94.92 99.365L93.65 100L94.92 100.635"`, `x2="93.65" y2="100"`]],
    ["non_logic", [`d="M94.285 100.635L95.555 99.365"`, `d="M94.285 99.365L95.555 100.635"`]],
  ])("draws a %s pin as KiCad does", (shape, parts) => {
    const svg = pinned(shape);
    for (const part of parts) expect(svg).toContain(part);
  });
});
