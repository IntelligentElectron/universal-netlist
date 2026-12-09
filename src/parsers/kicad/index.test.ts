import { describe, it, expect } from "vitest";
import { kicadHandler, parseKicadDesign } from "./index.js";
import { discoverKicadDesigns, isKicadFile } from "./discovery.js";
import { fixturePath, hasFixtures } from "../../../test/utils.js";

const KICAD_FIXTURES = fixturePath("kicad");

describe("kicadHandler", () => {
  it("declares the kicad name and project extensions", () => {
    expect(kicadHandler.name).toBe("kicad");
    expect(kicadHandler.extensions).toContain(".kicad_pro");
    expect(kicadHandler.extensions).toContain(".kicad_sch");
  });

  it("recognizes KiCad design files", () => {
    expect(isKicadFile("/x/Board.kicad_pro")).toBe(true);
    expect(isKicadFile("/x/Board.kicad_sch")).toBe(true);
    expect(isKicadFile("/x/Board.kicad_pcb")).toBe(false);
    expect(isKicadFile("/x/Board.dsn")).toBe(false);
  });

  it("throws a clear error when neither a .net export nor a root schematic exists", async () => {
    await expect(parseKicadDesign("/no/such/dir/Phantom.kicad_pro")).rejects.toThrow(/No netlist/);
  });
});

describe.skipIf(!hasFixtures)("kicadHandler against fixtures", () => {
  it("discovers all 19 KiCad fixture projects with their committed exports", async () => {
    const designs = await discoverKicadDesigns(KICAD_FIXTURES);
    expect(designs.length).toBe(19);
    for (const d of designs) {
      expect(d.format).toBe("kicad");
      expect(d.sourcePath.endsWith(".kicad_pro")).toBe(true);
      expect(d.netlistExport).not.toBeNull();
    }
  });

  it("leaves a project with a board and no schematic out of the designs, and says so when asked for it", async () => {
    const boards = `${KICAD_FIXTURES}-boards`;
    expect(await discoverKicadDesigns(boards)).toEqual([]);
    await expect(
      parseKicadDesign(`${boards}/leaf-rv1126-custom-rules/leaf.kicad_pro`)
    ).rejects.toThrow(/the project has no schematic.*read with the board tools/);
  });

  it("parses the flat baseline (DMG-QLA-01) from its committed export", async () => {
    const designs = await discoverKicadDesigns(KICAD_FIXTURES);
    const dmg = designs.find((d) => d.name === "DMG-QLA-01");
    expect(dmg).toBeDefined();
    const netlist = await parseKicadDesign(dmg!.sourcePath);
    expect(Object.keys(netlist.components)).toHaveLength(29);
    // 24 nets in the export, less the 7 one-pin stubs of pins on a no-connect flag.
    expect(Object.keys(netlist.nets)).toHaveLength(17);
    expect(netlist.components["P2"]?.pins["4"]).toEqual({ name: "SD", net: "", type: "passive" });
    // Spot-check a known connection and a stripped pin name.
    expect(netlist.nets["+5V"]?.["U1"]).toContain("15");
    expect(netlist.components["U1"]?.pins["15"]).toEqual({
      name: "PC7",
      net: "+5V",
      type: "bidirectional",
    });
  });

  it("does not false-positive DNP on a user-defined 'DNP' BOM field", async () => {
    const designs = await discoverKicadDesigns(KICAD_FIXTURES);
    const cynthion = designs.find((d) => d.name === "cynthion");
    expect(cynthion).toBeDefined();
    const netlist = await parseKicadDesign(cynthion!.sourcePath);
    const dnp = Object.values(netlist.components).filter((c) => c.dns).length;
    expect(dnp).toBe(0);
  });
});
