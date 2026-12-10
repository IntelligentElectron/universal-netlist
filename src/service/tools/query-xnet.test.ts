import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { existsSync } from "node:fs";
import type { ParsedNetlist, ErrorResult } from "../../types.js";
import * as parsersModule from "../../parsers/index.js";
import { fixturePath, hasFixtures } from "../../../test/utils.js";

const isErrorResult = (result: unknown): result is ErrorResult =>
  typeof result === "object" && result !== null && "error" in result;

// OpenMD's committed .net declares its ground as the hierarchical "/GND", so it
// parses without kicad-cli and exercises the real classify+reject path in CI.
const OPENMD = fixturePath("kicad", "openmd-motordriver", "OpenMD.kicad_pro");
const hasOpenMd = hasFixtures && existsSync(OPENMD);

describe("queryXnetByNetName - ground net blocking", () => {
  let queryXnetByNetName: typeof import("../index.js").queryXnetByNetName;

  beforeAll(async () => {
    vi.spyOn(parsersModule, "findHandler").mockReturnValue({
      name: "mock",
      extensions: [".dsn"],
      canHandle: () => true,
      discoverDesigns: vi.fn(),
      parse: vi.fn(),
    });

    const mod = await import("../index.js");
    queryXnetByNetName = mod.queryXnetByNetName;
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("should return error for GND net", async () => {
    const mockNetlist: ParsedNetlist = {
      nets: { GND: { R1: ["2"] } },
      components: { R1: { pins: { "1": "SIGNAL", "2": "GND" }, mpn: "10k" } },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByNetName("/mock/design.dsn", "GND");

    expect(isErrorResult(result)).toBe(true);
    expect((result as ErrorResult).error).toContain("ground net");
    expect((result as ErrorResult).error).toContain("cannot be queried");
  });

  it("should trace a small GND_* net and note its ground-like name", async () => {
    const mockNetlist: ParsedNetlist = {
      nets: { GND_SW: { Q1: ["3"], TP1: ["1"] } },
      components: {
        Q1: { pins: { "3": "GND_SW" }, mpn: "NFET-1" },
        TP1: { pins: { "1": "GND_SW" } },
      },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByNetName("/mock/design.dsn", "GND_SW");

    expect(isErrorResult(result)).toBe(false);
    expect(result).toMatchObject({ total_components: 2 });
    expect((result as { notes?: string[] }).notes?.[0]).toContain("named like a ground");
  });

  it("should trace a GND_* net that only its pins call ground, such as a floating return", async () => {
    // easyinverter's Source_HSA: a high-side sensor's GND pin rides the switch node.
    const mockNetlist: ParsedNetlist = {
      nets: { Source_HSA: { U3A: ["3"], HS1A: ["3"] } },
      components: {
        U3A: { pins: { "3": { name: "GND", net: "Source_HSA" } }, mpn: "MCP9700" },
        HS1A: { pins: { "3": { name: "S", net: "Source_HSA" } }, mpn: "MOSFET" },
      },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByNetName("/mock/design.dsn", "Source_HSA");

    expect(isErrorResult(result)).toBe(false);
    expect(result).toMatchObject({ total_components: 2 });
  });

  it("should return error for DGND net", async () => {
    const mockNetlist: ParsedNetlist = {
      nets: { DGND: { U1: ["1"] } },
      components: { U1: { pins: { "1": "DGND" }, mpn: "IC" } },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByNetName("/mock/design.dsn", "DGND");

    expect(isErrorResult(result)).toBe(true);
    expect((result as ErrorResult).error).toContain("ground net");
    expect((result as ErrorResult).error).toContain("cannot be queried");
  });

  it("should return error for GNDREF (KiCad's default global ground)", async () => {
    // Regression: GNDREF previously slipped the guard and the trace flooded the
    // whole ground tree, overflowing the token limit.
    const mockNetlist: ParsedNetlist = {
      nets: { GNDREF: { U1: ["1"] } },
      components: { U1: { pins: { "1": "GNDREF" }, mpn: "IC" } },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByNetName("/mock/design.dsn", "GNDREF");

    expect(isErrorResult(result)).toBe(true);
    expect((result as ErrorResult).error).toContain("ground net");
    expect((result as ErrorResult).error).toContain("cannot be queried");
  });

  it("should return error for a hierarchical (sheet-path-prefixed) ground net", async () => {
    const mockNetlist: ParsedNetlist = {
      nets: { "/GND": { U1: ["1"] } },
      components: { U1: { pins: { "1": "/GND" }, mpn: "IC" } },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByNetName("/mock/design.dsn", "/GND");

    expect(isErrorResult(result)).toBe(true);
    expect((result as ErrorResult).error).toContain("ground net");
    expect((result as ErrorResult).error).toContain("cannot be queried");
  });

  it("should refuse a padded ground matched without its whitespace", async () => {
    const mockNetlist: ParsedNetlist = {
      nets: { "GND ": { R1: ["2"] }, SIGNAL: { R1: ["1"] } },
      components: { R1: { pins: { "1": "SIGNAL", "2": "GND " }, mpn: "10k" } },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByNetName("/mock/design.dsn", "GND");

    expect(isErrorResult(result)).toBe(true);
    expect((result as ErrorResult).error).toContain("ground");
  });

  it("should allow non-ground net queries", async () => {
    const mockNetlist: ParsedNetlist = {
      nets: { SIGNAL: { R1: ["1"] }, GND: { R1: ["2"] } },
      components: { R1: { pins: { "1": "SIGNAL", "2": "GND" }, mpn: "10k" } },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByNetName("/mock/design.dsn", "SIGNAL");

    expect(isErrorResult(result)).toBe(false);
  });
});

describe("queryXnetByPinName - ground net blocking", () => {
  let queryXnetByPinName: typeof import("../index.js").queryXnetByPinName;

  beforeAll(async () => {
    vi.spyOn(parsersModule, "findHandler").mockReturnValue({
      name: "mock",
      extensions: [".dsn"],
      canHandle: () => true,
      discoverDesigns: vi.fn(),
      parse: vi.fn(),
    });

    const mod = await import("../index.js");
    queryXnetByPinName = mod.queryXnetByPinName;
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("should return error when pin is connected to GND", async () => {
    const mockNetlist: ParsedNetlist = {
      nets: { GND: { R1: ["2"] }, SIGNAL: { R1: ["1"] } },
      components: { R1: { pins: { "1": "SIGNAL", "2": "GND" }, mpn: "10k" } },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByPinName("/mock/design.dsn", "R1.2");

    expect(isErrorResult(result)).toBe(true);
    expect((result as ErrorResult).error).toContain("(ground)");
    expect((result as ErrorResult).error).toContain("cannot be queried");
    expect((result as ErrorResult).error).toContain("R1.2");
  });

  it("should trace from a pin on a small GND_* net", async () => {
    const mockNetlist: ParsedNetlist = {
      nets: { GND_SW: { Q1: ["3"], TP1: ["1"] } },
      components: {
        Q1: { pins: { "3": "GND_SW" }, mpn: "NFET-1" },
        TP1: { pins: { "1": "GND_SW" } },
      },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByPinName("/mock/design.dsn", "Q1.3");

    expect(isErrorResult(result)).toBe(false);
    expect(result).toMatchObject({ net: "GND_SW", total_components: 2 });
    expect((result as { notes?: string[] }).notes?.[0]).toContain("named like a ground");
  });

  it("should return error when pin is connected to GNDREF", async () => {
    const mockNetlist: ParsedNetlist = {
      nets: { GNDREF: { R1: ["2"] }, SIGNAL: { R1: ["1"] } },
      components: { R1: { pins: { "1": "SIGNAL", "2": "GNDREF" }, mpn: "10k" } },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByPinName("/mock/design.dsn", "R1.2");

    expect(isErrorResult(result)).toBe(true);
    expect((result as ErrorResult).error).toContain("(ground)");
    expect((result as ErrorResult).error).toContain("cannot be queried");
    // The offending net name must appear, so a future regression can't blame the wrong net.
    expect((result as ErrorResult).error).toContain("GNDREF");
  });

  it("should allow non-ground pin queries", async () => {
    const mockNetlist: ParsedNetlist = {
      nets: { GND: { R1: ["2"] }, SIGNAL: { R1: ["1"] } },
      components: { R1: { pins: { "1": "SIGNAL", "2": "GND" }, mpn: "10k" } },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByPinName("/mock/design.dsn", "R1.1");

    expect(isErrorResult(result)).toBe(false);
  });

  it("should still handle NC pins correctly", async () => {
    const mockNetlist: ParsedNetlist = {
      nets: { NC: {}, SIGNAL: { U1: ["2"] } },
      components: { U1: { pins: { "1": "NC", "2": "SIGNAL" }, mpn: "IC" } },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    const result = await queryXnetByPinName("/mock/design.dsn", "U1.1");

    expect(isErrorResult(result)).toBe(false);
    expect("net" in result && result.net).toBe("NC");
  });

  it("traces a pin whose number holds a dot, and a refdes that holds one", async () => {
    const mockNetlist: ParsedNetlist = {
      nets: { SW: { D8: ["2.1"], "Q1.A": ["DTB.1"], R1: ["1"] } },
      components: {
        D8: { pins: { "2.1": "SW" }, mpn: "DIODE" },
        "Q1.A": { pins: { "DTB.1": "SW" }, mpn: "FET" },
        R1: { pins: { "1": "SW" }, mpn: "10k" },
      },
    };
    vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(mockNetlist);

    for (const pin of ["D8.2.1", "Q1.A.DTB.1"]) {
      const result = await queryXnetByPinName("/mock/design.dsn", pin);
      expect(isErrorResult(result), pin).toBe(false);
      expect(result).toMatchObject({ total_components: 3 });
    }
    const bad = await queryXnetByPinName("/mock/design.dsn", "D8.");
    expect((bad as ErrorResult).error).toBe("Invalid pin name 'D8.'. Expected 'REFDES.PIN'.");
  });
});

// End-to-end against a real committed fixture (no mocks): OpenMD's ground net is
// the hierarchical "/GND", which previously slipped the guard and flooded the
// trace. This drives the real parser + classifier through the public tool.
describe.skipIf(!hasOpenMd)("queryXnetByNetName - real fixture (OpenMD /GND)", () => {
  it("rejects the hierarchical /GND ground net", async () => {
    const { queryXnetByNetName } = await import("../index.js");

    const result = await queryXnetByNetName(OPENMD, "/GND");

    expect(isErrorResult(result)).toBe(true);
    expect((result as ErrorResult).error).toContain("ground net");
    expect((result as ErrorResult).error).toContain("cannot be queried");
  });
});
