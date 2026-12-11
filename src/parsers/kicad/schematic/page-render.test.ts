import { describe, expect, it } from "vitest";
import {
  type SheetContext,
  expand,
  newOverbar,
  renderKicadSheet,
  subReference,
  wrapText,
} from "./page-render.js";

const sheet = (body: string, context: Partial<SheetContext> = {}, version = 20231120) =>
  renderKicadSheet(`(kicad_sch (version ${version}) (uuid "r") ${body})`, {
    uuidPath: "/r",
    paper: { width: 297, height: 210 },
    ...context,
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

  it("reads a flag field's bold and a bare italic, as KiCad 6 writes it", () => {
    const svg = sheet(
      `(netclass_flag "" (length 2.54) (shape round) (at 150 40 0) (effects (font (size 1.27 1.27)))` +
        ` (property "Netclass" "x" (at 152 36 0) (effects (font (size 1.27 1.27) bold italic))))`
    );
    expect(svg).toContain(
      `font-weight="bold" font-style="italic"><tspan x="152" y="36.635">x</tspan>`
    );
  });

  // kicad-cli 10 draws a drawing-sheet text's `\\` as one backslash, and a `~` as written
  // even in a schematic older than KiCad 6's overbar markup.
  it("draws drawing-sheet text with KiCad's escapes and no old overbars", () => {
    const svg = (version: number) =>
      renderKicadSheet(`(kicad_sch (version ${version}))`, {
        uuidPath: "/r",
        paper: { width: 297, height: 210 },
        variable: (token) => (token === "TITLE" ? "~RST~ x \\\\ y" : undefined),
      });
    for (const version of [20200828, 20250114])
      expect(svg(version)).toContain(">Title: ~RST~ x \\ y</tspan>");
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

  it("draws free text turned 180 or 270 as KiCad does, as if turned 0 or 90", () => {
    expect(sheet(`(text "A" (at 10 10 180))`)).not.toContain("rotate");
    expect(sheet(`(text "A" (at 10 10 270))`)).toContain(`rotate(-90 10 10)`);
  });

  it("draws no pin name or number sized 0", () => {
    const svg = pinned(
      "line",
      `(symbol "S_1_1" (pin input line (at -10.16 0 0) (length 5.08) (name "ZERO" (effects (font (size 0 0)))) (number "99" (effects (font (size 0 0))))))`
    );
    expect(svg).not.toContain("ZERO");
    expect(svg).not.toContain(">99<");
  });

  it("resolves text variables: a symbol's fields, then the sheet's", () => {
    const vars: Record<string, string> = { TITLE: "Board", REVISION: "${VERSION}", VERSION: "3" };
    const variable = (t: string) => vars[t];
    expect(expand("${TITLE} rev ${REVISION}", variable)).toBe("Board rev 3");
    expect(expand("${UNKNOWN}", variable)).toBe("${UNKNOWN}");
    expect(expand("${ERC_WARNING check}note", variable)).toBe("note");
    const svg = sheet(
      `(lib_symbols (symbol "T:S" (property "Reference" "U" (at 0 0 0)) (symbol "S_1_1" (text "\${MPN} \${TITLE}" (at 0 0 0)))))` +
        `(symbol (lib_id "T:S") (at 100 100 0) (unit 1) (uuid "u") (property "Reference" "U1" (at 0 0 0) (effects (hide yes)))` +
        ` (property "MPN" "X-1" (at 0 0 0) (effects (hide yes))) (property "Value" "\${MPN}" (at 50 50 0))` +
        ` (instances (project "p" (path "/r" (reference "U1") (unit 1)))))`,
      { variable }
    );
    expect(svg).toContain(">X-1 Board<");
    expect(svg).toContain(">X-1<");
  });

  it("takes a KiCad 6 instance's value and reference from the design", () => {
    const svg = sheet(
      `(lib_symbols (symbol "T:S" (property "Reference" "U" (at 0 0 0)) (symbol "S_1_1")))` +
        `(symbol (lib_id "T:S") (at 100 100 0) (unit 1) (uuid "u") (property "Reference" "U?" (at 50 40 0)) (property "Value" "stale" (at 50 50 0)))`,
      { symbols: new Map([["u", { reference: "U7", unit: 1, value: "10k", footprint: "" }]]) }
    );
    expect(svg).toContain(">U7<");
    expect(svg).toContain(">10k<");
    expect(svg).not.toContain("stale");
  });

  it("reads a field of a tilde as empty before format 20250318 and as a tilde from it", () => {
    const body = (v: number) =>
      sheet(
        `(lib_symbols (symbol "T:S" (property "Reference" "U" (at 0 0 0)) (symbol "S_1_1")))` +
          `(symbol (lib_id "T:S") (at 100 100 0) (unit 1) (uuid "u") (property "Value" "~" (at 50 50 0)))`,
        {},
        v
      );
    expect(body(20250317)).not.toContain(">~<");
    expect(body(20250318)).toContain(">~<");
  });

  it("converts the overbar markup of files before format 20210606", () => {
    expect(newOverbar("~RESET~")).toBe("~{RESET}");
    expect(newOverbar("~CS/RD")).toBe("~{CS/RD}");
    expect(newOverbar("A~~B")).toBe("A~B");
    expect(newOverbar("~")).toBe("~");
  });

  it("marks units as the project says", () => {
    expect(subReference(1)).toBe("A");
    expect(subReference(27)).toBe("AA");
    expect(subReference(7, { separator: "-", firstId: 49 })).toBe("-7");
  });

  it("draws a table's cells and rules", () => {
    const svg = sheet(
      `(table (column_count 2) (border (external yes) (header yes) (stroke (width 0))) (separators (rows yes) (cols yes) (stroke (width 0)))` +
        ` (column_widths 10 10) (row_heights 5 5) (cells` +
        ` (table_cell "H" (at 0 0 0) (size 20 5) (margins 1 1 1 1) (span 2 1) (effects (font (size 1.27 1.27)) (justify top)))` +
        ` (table_cell "" (at 10 0 0) (size 10 5) (margins 1 1 1 1) (span 0 0))` +
        ` (table_cell "a" (at 0 5 0) (size 10 5) (margins 1 1 1 1) (span 1 1) (effects (font (size 1.27 1.27)) (justify left top)))` +
        ` (table_cell "b" (at 10 5 0) (size 10 5) (margins 1 1 1 1) (span 1 1) (effects (font (size 1.27 1.27)) (justify left top)))))`
    );
    for (const text of [">H<", ">a<", ">b<"]) expect(svg).toContain(text);
    expect(svg).toContain(`<line x1="0" y1="5" x2="20" y2="5"`);
    expect(svg).toContain(`<line x1="10" y1="5" x2="10" y2="10"`);
  });

  // Column widths at which kicad-cli 10 first keeps a line whole (1.27 mm text).
  it.each([
    ["H HHHHHHHHHH", 15.77, 15.75, {}],
    ["H HHHHHHHHHH", 14.79, 14.75, { face: "Arial" }],
    ["H iiiiiiiiiiiiiiiiiiii", 9.84, 9.82, { face: "Arial" }],
    ["H iiiiiiiiiiiiiiiiiiii", 11.92, 11.9, { face: "Arial", bold: true }],
    ["H HHHHHHHHHH", 15.86, 15.84, { bold: true }],
  ])("breaks %s as KiCad does (%s)", (text, fits, breaks, style) => {
    expect(wrapText(text, fits, 1.27, style)).toBe(text);
    expect(wrapText(text, breaks, 1.27, style)).toContain("\n");
  });

  it("shows a global label's other pages, under either name KiCad gives the field", () => {
    for (const name of ["Intersheetrefs", "Intersheet References"]) {
      const svg = sheet(
        `(global_label "CLK" (shape input) (at 50 50 0) (effects (font (size 1.27 1.27)))` +
          ` (property "${name}" "\${INTERSHEET_REFS}" (at 60 50 0) (effects (font (size 1.27 1.27)) hide)))`,
        { intersheetRefs: (label) => (label === "CLK" ? "[2,4]" : "") }
      );
      expect(svg).toContain(">[2,4]<");
      expect(svg).not.toContain("INTERSHEET_REFS");
    }
  });

  it("resolves a symbol's DNP and exclusion variables as kicad-cli prints them", () => {
    const svg = sheet(
      `(lib_symbols (symbol "T:S" (property "Reference" "U" (at 0 0 0)) (symbol "S_1_1")))` +
        `(symbol (lib_id "T:S") (at 100 100 0) (unit 1) (exclude_from_sim yes) (in_bom no) (on_board no) (dnp yes) (uuid "u")` +
        ` (property "Value" "[\${DNP}|\${EXCLUDE_FROM_BOM}|\${EXCLUDE_FROM_BOARD}|\${EXCLUDE_FROM_SIM}]" (at 50 50 0)))`
    );
    expect(svg).toContain(">[DNP|Excluded from BOM|Excluded from board|Excluded from simulation]<");
  });
});
