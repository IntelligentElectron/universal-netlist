/**
 * The builds `list_schematics` offers for each design.
 *
 * The list is what a caller may pass as `design_variant`, so it never names a
 * build the design does not have: a design that declares variants has only
 * those, and a design that declares none has its base build.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import * as parsers from "../../parsers/index.js";
import { listDesigns } from "../index.js";
import { loadNetlist } from "../load-netlist.js";
import { UnsupportedDesignError } from "../../parsers/errors.js";
import { fixturePath, hasFixtures } from "../../../test/utils.js";
import type { EDAProjectFormatHandler, ListDesignsResult } from "../../types.js";

const JETSON = ["cadence", "OSHW-Jetson-Series"];

const mockHandler = (
  overrides: Partial<EDAProjectFormatHandler> = {}
): EDAProjectFormatHandler => ({
  name: "mock",
  extensions: [".prjpcb"],
  canHandle: () => true,
  discoverDesigns: vi.fn(),
  listVariants: vi.fn().mockResolvedValue([{ name: "Production" }, { name: "Debug" }]),
  parse: vi.fn(),
  ...overrides,
});

const variantsOf = async (searchPath: string, endsWith: string) => {
  const result = (await listDesigns({ searchPath })) as ListDesignsResult;
  const design = result.schematics.find((entry) => entry.path.endsWith(endsWith));
  return design?.design_variants;
};

describe("design_variants", () => {
  afterEach(() => vi.restoreAllMocks());

  it("lists only the declared variants of a design that declares any", async () => {
    vi.spyOn(parsers, "findHandler").mockReturnValue(mockHandler());
    vi.spyOn(parsers, "discoverDesigns").mockResolvedValue([
      { name: "board", format: "universal", sourcePath: "/mock/board.PrjPcb" },
    ]);

    expect(await variantsOf("/mock", "board.PrjPcb")).toEqual([
      { name: "Production" },
      { name: "Debug" },
    ]);
  });

  it("lists the base build of a design that declares none", async () => {
    vi.spyOn(parsers, "findHandler").mockReturnValue(
      mockHandler({ listVariants: vi.fn().mockResolvedValue([]) })
    );
    vi.spyOn(parsers, "discoverDesigns").mockResolvedValue([
      { name: "board", format: "universal", sourcePath: "/mock/board.DSN" },
    ]);

    expect(await variantsOf("/mock", "board.DSN")).toEqual([
      { name: "<Default>", is_default: true },
    ]);
  });

  it("lists the base build of a format that records no variants at all", async () => {
    vi.spyOn(parsers, "findHandler").mockReturnValue(mockHandler({ listVariants: undefined }));
    vi.spyOn(parsers, "discoverDesigns").mockResolvedValue([
      { name: "demo", format: "universal", sourcePath: "/mock/demo.netlist.json" },
    ]);

    expect(await variantsOf("/mock", "demo.netlist.json")).toEqual([
      { name: "<Default>", is_default: true },
    ]);
  });
});

describe("unsupported designs", () => {
  afterEach(() => vi.restoreAllMocks());

  const REASON = "OrCAD design saved in an older Capture format (Library stream version 2.0)";

  it("marks a design its handler rules out, with the handler's reason as its error", async () => {
    vi.spyOn(parsers, "findHandler").mockReturnValue(
      mockHandler({ listVariants: vi.fn().mockRejectedValue(new UnsupportedDesignError(REASON)) })
    );
    vi.spyOn(parsers, "discoverDesigns").mockResolvedValue([
      { name: "old", format: "universal", sourcePath: "/mock/old.DSN" },
    ]);

    const result = (await listDesigns({ searchPath: "/mock" })) as ListDesignsResult;
    expect(result.schematics[0]).toEqual({
      name: "old",
      path: "/mock/old.DSN",
      design_variants: [{ name: "<Default>", is_default: true }],
      unsupported: true,
      error: REASON,
    });
  });

  it("keeps the reason ahead of a discovery error, since every query returns it", async () => {
    vi.spyOn(parsers, "findHandler").mockReturnValue(
      mockHandler({ listVariants: vi.fn().mockRejectedValue(new UnsupportedDesignError(REASON)) })
    );
    vi.spyOn(parsers, "discoverDesigns").mockResolvedValue([
      {
        name: "old",
        format: "universal",
        sourcePath: "/mock/old.DSN",
        error: "A netlist in /mock/allegro could belong to this design or to another one nearby",
      },
    ]);

    const result = (await listDesigns({ searchPath: "/mock" })) as ListDesignsResult;
    expect(result.schematics[0]).toMatchObject({ unsupported: true, error: REASON });
  });

  it("marks no design whose variants fail to read for another reason", async () => {
    vi.spyOn(parsers, "findHandler").mockReturnValue(
      mockHandler({ listVariants: vi.fn().mockRejectedValue(new Error("disk read failed")) })
    );
    vi.spyOn(parsers, "discoverDesigns").mockResolvedValue([
      { name: "board", format: "universal", sourcePath: "/mock/board.DSN" },
    ]);

    const result = (await listDesigns({ searchPath: "/mock" })) as ListDesignsResult;
    expect(result.schematics[0].unsupported).toBeUndefined();
    expect(result.schematics[0].error).toBe("Could not read design variants: disk read failed");
  });
});

describe.skipIf(!hasFixtures)("design_variants on real designs", () => {
  it("lists a Cadence CIS design's BOM variant as its one build", async () => {
    const dir = fixturePath(...JETSON, "reServer Jetson carrier board", "reServer J2032");
    expect(await variantsOf(dir, "reServer J2032_V1.DSN")).toEqual([
      { name: "Main", fabrication: true },
    ]);
  });

  it("lists the base build for a CIS design whose variant store is empty", async () => {
    const dir = fixturePath(...JETSON, "reComputer Jetson carrier board", "reComputer J401");
    expect(await variantsOf(dir, "reComputer J401_V1.0.DSN")).toEqual([
      { name: "<Default>", is_default: true },
    ]);
  });

  it("lists an Altium project's variant as its one build, with the vendor's fabrication flag", async () => {
    const dir = fixturePath("altium", "qfsae-bspd-variant");
    expect(await variantsOf(dir, "BSPD_002.PrjPcb")).toEqual([
      { name: "BSPD-DNP", fabrication: false },
    ]);
  });

  it("lists a Cadence design saved at Library stream version 2.0 as unsupported", async () => {
    const dir = fixturePath("cadence", "gprino-lf");
    const result = (await listDesigns({ searchPath: dir })) as ListDesignsResult;
    const design = result.schematics.find((entry) => entry.path.endsWith("GPR_LF.DSN"))!;
    expect(design).toMatchObject({
      name: "GPR_LF",
      design_variants: [{ name: "<Default>", is_default: true }],
      unsupported: true,
    });
    expect(design.error).toContain("older Capture format (Library stream version 2.0)");
    // Every query on it returns the error the listing gave it.
    expect(await loadNetlist(design.path)).toEqual({ error: design.error });
  });

  it("lists a KiCad project's variants as its builds, with no fabrication flag", async () => {
    const dir = fixturePath("kicad", "kicad-qa-variants");
    expect(await variantsOf(dir, "variants.kicad_pro")).toEqual([
      { name: "Variant 1" },
      { name: "Variant2" },
    ]);
  });
});
