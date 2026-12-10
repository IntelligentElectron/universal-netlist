import { describe, expect, it } from "vitest";
import { analyzeSchematic } from "./connectivity.js";
import { intersheetRefs, sheetVariable } from "./index.js";

// A KiCad 6 design whose root sheet records every instance in `symbol_instances`.
const lib = `(lib_symbols (symbol "T:R" (property "Reference" "R" (at 0 0 0)) (symbol "R_1_1"
  (pin passive line (at 0 2 270) (length 1) (name "~") (number "1"))
  (pin passive line (at 0 -2 90) (length 1) (name "~") (number "2")))))`;
const child = `(kicad_sch (version 20201015) ${lib}
  (symbol (lib_id "T:R") (at 50 50 0) (unit 1) (uuid "sym")
    (property "Reference" "R?" (id 0) (at 50 45 0)) (property "Value" "own" (id 1) (at 50 55 0))))`;
const root = (uuid: string, instances: string) => `(kicad_sch (version 20201015) ${uuid}
  (sheet (at 10 10) (size 20 20) (uuid "s1") (property "Sheet name" "A" (id 0) (at 10 9 0)) (property "Sheet file" "child.kicad_sch" (id 1) (at 10 31 0)))
  (sheet (at 40 10) (size 20 20) (uuid "s2") (property "Sheet name" "B" (id 0) (at 40 9 0)) (property "Sheet file" "child.kicad_sch" (id 1) (at 40 31 0)))
  (symbol_instances ${instances}))`;
const design = (rootSheet: string) =>
  analyzeSchematic([
    { name: "root.kicad_sch", content: rootSheet },
    { name: "child.kicad_sch", content: child },
  ]);

describe("KiCad 6 symbol instances", () => {
  it("gives each placement of a sheet its own reference when the root sheet has no uuid", () => {
    const parts = design(
      root(
        "",
        `(path "/s1/sym" (reference "R1") (unit 1) (value "1k") (footprint ""))
         (path "/s2/sym" (reference "R2") (unit 1) (value "2k") (footprint ""))`
      )
    ).components.map((c) => [c.reference, c.value]);
    expect(parts).toEqual([
      ["R1", "1k"],
      ["R2", "2k"],
    ]);
  });

  it("keeps the symbol's own value where an instance states none", () => {
    const parts = design(
      root(
        `(uuid "root")`,
        `(path "/s1/sym" (reference "R1") (unit 1)) (path "/s2/sym" (reference "R2") (unit 1))`
      )
    ).components.map((c) => [c.reference, c.value]);
    expect(parts).toEqual([
      ["R1", "own"],
      ["R2", "own"],
    ]);
  });
});

describe("page variables", () => {
  const base = {
    titleBlock: [],
    sheetFields: [],
    file: "child.kicad_sch",
    paper: { name: "A4", width: 297, height: 210 },
  };
  const design = {
    pageNumber: "2",
    pageCount: 3,
    filePath: "/p/child.kicad_sch",
    projectName: "p",
    textVariables: {},
  };

  it("names the root sheet Root and a sheet by its own name, its path unescaped (kicad-cli 10)", () => {
    expect(sheetVariable({ ...base, path: "/", name: "Title" }, design)("SHEETNAME")).toBe("Root");
    const child = sheetVariable(
      {
        ...base,
        path: "/A{slash}B/",
        name: "A{slash}B",
        sheetFields: [{ name: "Sheetname", value: "A/B" }],
      },
      design
    );
    expect(child("SHEETNAME")).toBe("A/B");
    expect(child("SHEETPATH")).toBe("/A/B/");
  });

  it("gives intersheet references in page order, without the label's own page", () => {
    const pages = new Map([["CLK", new Set(["4", "1", "2"])]]);
    const style = { ownPage: false, short: false, prefix: "[", suffix: "]" };
    expect(intersheetRefs(pages, "2", style)("CLK")).toBe("[1,4]");
    expect(intersheetRefs(pages, "2", { ...style, short: true, ownPage: true })("CLK")).toBe(
      "[1..4]"
    );
    expect(intersheetRefs(pages, "2", style)("NONE")).toBe("");
  });
});
