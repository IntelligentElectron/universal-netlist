import { describe, it, expect, vi, afterEach } from "vitest";
import { existsSync } from "node:fs";
import type { ParsedNetlist, PinType } from "../../types.js";
import { isErrorResult } from "../../types.js";
import * as parsersModule from "../../parsers/index.js";
import { runErc, type ErcResult } from "../index.js";
import { fixturePath, hasFixtures } from "../../../test/utils.js";

const DESIGN = "/mock/design.dsn";

const mockNetlist = (netlist: ParsedNetlist): void => {
  vi.spyOn(parsersModule, "findHandler").mockReturnValue({
    name: "mock",
    extensions: [".dsn"],
    canHandle: () => true,
    discoverDesigns: vi.fn(),
    parse: vi.fn(),
  });
  vi.spyOn(parsersModule, "parseDesign").mockResolvedValue(netlist);
};

const erc = async (netlist: ParsedNetlist, opts?: Parameters<typeof runErc>[1]) => {
  mockNetlist(netlist);
  const result = await runErc(DESIGN, opts);
  expect(isErrorResult(result)).toBe(false);
  return result as ErcResult;
};

afterEach(() => vi.restoreAllMocks());

describe("runErc rules", () => {
  it("flags net.single_pin (R=1, T=0) with the endpoint as a length-1 array", async () => {
    const r = await erc({
      nets: { SIG: { R1: ["1"] }, VCC: { R1: ["2"], U1: ["1"] } },
      components: { R1: { pins: { "1": "SIG", "2": "VCC" } }, U1: { pins: { "1": "VCC" } } },
    });
    expect(r.errors?.["net.single_pin"]).toEqual({ SIG: ["R1.1"] });
  });

  it("flags net.testpoint_orphan (R=0, T>=1)", async () => {
    const r = await erc({
      nets: { TPNET: { TP1: ["1"], TP2: ["1"] }, OK: { U1: ["1"], U2: ["1"] } },
      components: {
        TP1: { pins: { "1": "TPNET" } },
        TP2: { pins: { "1": "TPNET" } },
        U1: { pins: { "1": "OK" } },
        U2: { pins: { "1": "OK" } },
      },
    });
    const orphan = r.errors?.["net.testpoint_orphan"] as Record<string, string[]>;
    expect([...orphan.TPNET].sort()).toEqual(["TP1.1", "TP2.1"]);
  });

  it("flags net.testpoint_stub (R=1, T>=1) and not single_pin", async () => {
    const r = await erc({
      nets: { STUB: { U1: ["5"], TP1: ["1"] } },
      components: { U1: { pins: { "5": "STUB" } }, TP1: { pins: { "1": "STUB" } } },
    });
    const stub = r.warnings?.["net.testpoint_stub"] as Record<string, string[]>;
    expect([...stub.STUB].sort()).toEqual(["TP1.1", "U1.5"]);
    expect(r.errors).toBeUndefined(); // mutual exclusion: a stub is never also single_pin
  });

  it("flags net.unnamed (auto-named, R>=2) as a bare net array", async () => {
    const r = await erc({
      nets: {
        "Net-(D1-A)": { U1: ["1"], U2: ["1"] },
        "unconnected-(J1-X)": { U3: ["1"], U4: ["1"] },
        NetR9_2: { R9: ["2"], U7: ["1"] }, // Altium's own pin-derived name
        NAMED: { U5: ["1"], U6: ["1"] },
      },
      components: Object.fromEntries(
        ["U1", "U2", "U3", "U4", "U5", "U6", "U7", "R9"].map((r) => [r, { pins: {} }])
      ),
    });
    const unnamed = r.warnings?.["net.unnamed"] as string[];
    expect([...unnamed].sort()).toEqual(["Net-(D1-A)", "NetR9_2", "unconnected-(J1-X)"]);
  });

  it("reports an auto-named single-pin net only under single_pin, not net.unnamed", async () => {
    const r = await erc({
      nets: { "Net-(R5-Pad2)": { R5: ["2"] } },
      components: { R5: { pins: { "2": "Net-(R5-Pad2)" } } },
    });
    expect(r.errors?.["net.single_pin"]).toEqual({ "Net-(R5-Pad2)": ["R5.2"] });
    expect(r.warnings).toBeUndefined();
  });

  it("skips the normalized NC net", async () => {
    const r = await erc({
      nets: { NC: { U1: ["1"], U2: ["1"] } },
      components: { U1: { pins: { "1": "NC" } }, U2: { pins: { "1": "NC" } } },
    });
    expect(r.errors).toBeUndefined();
    expect(r.warnings).toBeUndefined();
  });
});

describe("runErc DNS handling", () => {
  const dnsNetlist: ParsedNetlist = {
    nets: { SIG: { U1: ["1"], R1: ["1"] } },
    components: { U1: { pins: { "1": "SIG" } }, R1: { dns: true, pins: { "1": "SIG" } } },
  };

  it("excludes DNS pins from counts and reports skipped.dns", async () => {
    const r = await erc(structuredClone(dnsNetlist));
    expect(r.skipped).toEqual({ dns: 1 });
    expect(r.errors?.["net.single_pin"]).toEqual({ SIG: ["U1.1"] }); // single after R1 dropped
  });

  it("counts DNS pins when include_dns is true and reports skipped.dns as 0", async () => {
    const r = await erc(structuredClone(dnsNetlist), { includeDns: true });
    expect(r.skipped).toEqual({ dns: 0 });
    expect(r.errors).toBeUndefined(); // SIG now has two functional pins
  });
});

describe("runErc rule selection", () => {
  const netlist: ParsedNetlist = {
    nets: { SIG: { R1: ["1"] } },
    components: { R1: { pins: { "1": "SIG" } } },
  };

  it("include_rules limits checked to the requested rules", async () => {
    const r = await erc(structuredClone(netlist), { includeRules: ["net.unnamed"] });
    expect(r.checked).toEqual(["net.unnamed"]);
    expect(r.errors).toBeUndefined(); // single_pin was not run
  });

  it("exclude_rules removes a rule from checked and output", async () => {
    const r = await erc(structuredClone(netlist), { excludeRules: ["net.single_pin"] });
    expect(r.checked).not.toContain("net.single_pin");
    expect(r.errors).toBeUndefined();
  });

  it("returns an error for an unknown rule id in include_rules or exclude_rules", async () => {
    mockNetlist(structuredClone(netlist));
    const inc = await runErc(DESIGN, { includeRules: ["net.singel_pin"] });
    expect(isErrorResult(inc)).toBe(true);
    expect((inc as { error: string }).error).toContain("net.singel_pin");

    const exc = await runErc(DESIGN, { excludeRules: ["net.bogus"] });
    expect(isErrorResult(exc)).toBe(true);
    expect((exc as { error: string }).error).toContain("net.bogus");
  });

  it("returns an error for an empty include_rules rather than silently checking nothing", async () => {
    mockNetlist(structuredClone(netlist));
    const r = await runErc(DESIGN, { includeRules: [] });
    expect(isErrorResult(r)).toBe(true);
    expect((r as { error: string }).error).toContain("empty");
  });

  it("flags refdes.duplicate with the part count and the pages it appears on", async () => {
    const r = await erc({
      nets: { SIG: { "Q1~1": ["1"], "Q1~2": ["1"] } },
      components: {
        "Q1~1": { pins: { "1": "SIG" }, mpn: "NFET-1" },
        "Q1~2": { pins: { "1": "SIG" }, mpn: "PFET-1" },
      },
      duplicateRefdes: {
        Q1: [
          { key: "Q1~1", pages: ["11_BUTTONS"] },
          { key: "Q1~2", pages: ["07_CLOCKS"] },
        ],
      },
    });
    expect(r.errors?.["refdes.duplicate"]).toEqual({
      Q1: { part_count: 2, pages: ["07_CLOCKS", "11_BUTTONS"] },
    });
  });

  it("lists a page once when the parts of a duplicated refdes share it", async () => {
    const r = await erc({
      nets: {},
      components: { "R4~1": { pins: {} }, "R4~2": { pins: {} } },
      duplicateRefdes: {
        R4: [
          { key: "R4~1", pages: ["25_LDO"] },
          { key: "R4~2", pages: ["25_LDO"] },
        ],
      },
    });
    expect(r.errors?.["refdes.duplicate"]).toEqual({ R4: { part_count: 2, pages: ["25_LDO"] } });
  });

  it("names the block placement of a page reused by several blocks", async () => {
    const r = await erc({
      nets: {},
      components: { "U7~1": { pins: {} }, "U7~2": { pins: {} } },
      duplicateRefdes: {
        U7: [
          { key: "U7~1", pages: ["TILE (block U_TILE/CLOCK0)"] },
          { key: "U7~2", pages: ["TILE (block U_TILE/CLOCK1)"] },
        ],
      },
    });
    expect(r.errors?.["refdes.duplicate"]).toEqual({
      U7: {
        part_count: 2,
        pages: ["TILE (block U_TILE/CLOCK0)", "TILE (block U_TILE/CLOCK1)"],
      },
    });
  });

  it("flags refdes.section_repeated with each section's placements and pages", async () => {
    const r = await erc({
      nets: {},
      components: { U13: { pins: {} } },
      repeatedSections: { U13: [{ section: "F", pages: ["15_POWER", "18_DISPLAY"] }] },
    });
    expect(r.errors?.["refdes.section_repeated"]).toEqual({
      U13: [{ section: "F", placements: 2, pages: ["15_POWER", "18_DISPLAY"] }],
    });
  });

  it("keeps the repeated sections of every part of a duplicated refdes", async () => {
    const r = await erc({
      nets: {},
      components: { "C4~1": { pins: {} }, "C4~2": { pins: {} } },
      repeatedSections: {
        "C4~1": [{ pages: ["P1", "P2"] }],
        "C4~2": [{ pages: ["P3", "P4"] }],
      },
    });
    expect(r.errors?.["refdes.section_repeated"]).toEqual({
      C4: [
        { placements: 2, pages: ["P1", "P2"] },
        { placements: 2, pages: ["P3", "P4"] },
      ],
    });
  });

  it("an empty design still lists all rules in checked with no findings", async () => {
    const r = await erc({ nets: {}, components: {} });
    expect(r.checked).toEqual([
      "net.single_pin",
      "net.testpoint_orphan",
      "net.testpoint_stub",
      "net.whitespace_in_name",
      "net.whitespace_name_collision",
      "refdes.duplicate",
      "refdes.section_repeated",
      "pin.output_conflict",
      "pin.output_contention",
      "pin.input_undriven",
      "pin.power_unconnected",
      "pin.power_undirected_unconnected",
      "capture.erc_error",
      "capture.erc_warning",
      "net.unnamed",
    ]);
    expect(r.errors).toBeUndefined();
    expect(r.warnings).toBeUndefined();
    expect(r.skipped).toEqual({ dns: 0 });
  });
});

// Integration against a real committed KiCad .net (no kicad-cli, no mocks). This design
// naturally exercises 3 of the 4 rules; net.testpoint_orphan has no fixture (clean designs
// don't leave nets with only test points), so it is covered by the mock tests above.
const RDIMM = fixturePath("kicad", "rdimm-ddr4-tester", "data-center-rdimm-ddr4-tester.kicad_pro");
const hasRdimm = hasFixtures && existsSync(RDIMM);

const nonEmptyMap = (v: unknown): Record<string, string[]> => {
  expect(v).toBeDefined();
  const map = v as Record<string, string[]>;
  expect(Object.keys(map).length).toBeGreaterThan(0);
  for (const endpoints of Object.values(map)) expect(Array.isArray(endpoints)).toBe(true);
  return map;
};

describe.skipIf(!hasRdimm)("runErc integration (rdimm-ddr4-tester)", () => {
  it("evaluates the rules against a real design and emits well-formed findings", async () => {
    const result = await runErc(RDIMM);
    expect(isErrorResult(result)).toBe(false);
    const r = result as ErcResult;

    // a KiCad design saves no Capture markers, so those two rules do not run
    expect(r.checked).toHaveLength(13);
    expect(r.checked.some((id) => id.startsWith("capture."))).toBe(false);
    nonEmptyMap(r.errors?.["net.single_pin"]); // R=1 nets
    nonEmptyMap(r.warnings?.["net.testpoint_stub"]); // real TP-on-single-pin nets
    const unnamed = r.warnings?.["net.unnamed"] as string[];
    expect(Array.isArray(unnamed) && unnamed.length).toBeGreaterThan(0); // bare net[]
    expect(() => JSON.stringify(r)).not.toThrow();
  });
});

describe("runErc paging", () => {
  it("pages findings across rules, errors before warnings", async () => {
    const netlist: ParsedNetlist = {
      nets: { STUB: { U1: ["5"], TP1: ["1"] }, A: { R1: ["1"] }, B: { R2: ["1"] } },
      components: {
        U1: { pins: { "5": "STUB" } },
        TP1: { pins: { "1": "STUB" } },
        R1: { pins: { "1": "A" } },
        R2: { pins: { "1": "B" } },
      },
    };

    const first = await erc(netlist, { maxResults: 2 });
    expect(first.errors).toEqual({ "net.single_pin": { A: ["R1.1"], B: ["R2.1"] } });
    expect(first.warnings).toBeUndefined();
    expect(first.next_offset).toBe(2);
    expect(first.totals).toEqual({ "net.single_pin": 2, "net.testpoint_stub": 1 });

    const last = await erc(netlist, { maxResults: 2, offset: 2 });
    expect(last.errors).toBeUndefined();
    expect(Object.keys(last.warnings ?? {})).toEqual(["net.testpoint_stub"]);
    expect(last.notes).toEqual(["findings shows entries 3-3 of 3."]);
    expect(last.checked).toEqual(first.checked);
  });
});

describe("runErc pin-type rules", () => {
  const pin = (net: string, type?: PinType, name?: string) =>
    type ? { ...(name && { name }), net, type } : net;

  it("reports two outputs as a conflict, naming only the driving pins", async () => {
    const r = await erc({
      nets: { SIG: { U1: ["1"], U2: ["3"], U3: ["2"] }, GND: { U1: ["2"], U2: ["4"] } },
      components: {
        U1: { pins: { "1": pin("SIG", "output"), "2": pin("GND", "power") } },
        U2: { pins: { "3": pin("SIG", "output"), "4": pin("GND", "power") } },
        U3: { pins: { "2": pin("SIG", "input") } },
      },
    });
    expect(r.errors?.["pin.output_conflict"]).toEqual({ SIG: ["U1.1", "U2.3"] });
    expect(r.warnings?.["pin.output_contention"]).toBeUndefined();
  });

  it("warns about a bus pin on a driven net and an open collector on an undirected rail", async () => {
    const r = await erc({
      nets: { BUS: { U1: ["1"], U2: ["1"] }, VCC: { U1: ["2"], U2: ["2"], U3: ["1"] } },
      components: {
        U1: { pins: { "1": pin("BUS", "output"), "2": pin("VCC", "power") } },
        U2: { pins: { "1": pin("BUS", "bidirectional"), "2": pin("VCC", "power") } },
        U3: { pins: { "1": pin("VCC", "open_collector") } },
      },
    });
    expect(r.warnings?.["pin.output_contention"]).toEqual({
      BUS: ["U1.1", "U2.1"],
      VCC: ["U3.1"],
    });
    expect(r.errors?.["pin.output_conflict"]).toBeUndefined();
  });

  it("warns about an output on an undirected power pin and errs on a supply output", async () => {
    const r = await erc({
      nets: { SENS_VDD: { U1: ["1"], U2: ["1"] }, VOUT: { U1: ["2"], U3: ["1"] } },
      components: {
        U1: { pins: { "1": pin("SENS_VDD", "output"), "2": pin("VOUT", "output") } },
        U2: { pins: { "1": pin("SENS_VDD", "power") } },
        U3: { pins: { "1": pin("VOUT", "power_out") } },
      },
    });
    expect(r.warnings?.["pin.output_contention"]).toEqual({ SENS_VDD: ["U1.1"] });
    expect(r.errors?.["pin.output_conflict"]).toEqual({ VOUT: ["U1.2", "U3.1"] });
  });

  it("reports inputs with no driver, and not when an untyped pin or a fitted pull-up may drive", async () => {
    const r = await erc({
      nets: {
        EN: { U1: ["1"], U2: ["1"] },
        RST: { U1: ["2"], J1: ["1"] },
        CS: { U1: ["3"], R1: ["1"] },
      },
      components: {
        U1: {
          pins: { "1": pin("EN", "input"), "2": pin("RST", "input"), "3": pin("CS", "input") },
        },
        U2: { pins: { "1": pin("EN", "input") } },
        J1: { pins: { "1": "RST" } },
        R1: { pins: { "1": pin("CS", "passive") }, dns: true },
      },
    });
    // R1 is DNS, so nothing drives CS in this build.
    expect(r.errors?.["pin.input_undriven"]).toEqual({ CS: ["U1.3"], EN: ["U1.1", "U2.1"] });
  });

  it("reports a supply input alone on its net or drawn unconnected, not a shared or output one", async () => {
    const r = await erc({
      nets: {
        VDDA: { U1: ["1"], TP1: ["1"] },
        VCC: { U1: ["2"], C1: ["1"] },
        VOUT: { U2: ["1"] },
        NC: { U1: ["3", "4"] },
      },
      components: {
        U1: {
          pins: {
            "1": pin("VDDA", "power_in"),
            "2": pin("VCC", "power"),
            "3": pin("NC", "power"),
            "4": pin("NC", "input"),
          },
        },
        U2: { pins: { "1": pin("VOUT", "power_out") } },
        C1: { pins: { "1": pin("VCC", "passive") } },
        TP1: { pins: { "1": "VDDA" } },
      },
    });
    expect(r.errors?.["pin.power_unconnected"]).toEqual({ VDDA: ["U1.1"] });
    // An undirected power pin may be an unused supply output: a warning.
    expect(r.warnings?.["pin.power_undirected_unconnected"]).toEqual({ NC: ["U1.3"] });
  });

  it("finds nothing on a design whose pins carry no type", async () => {
    const r = await erc({
      nets: { A: { U1: ["1"], U2: ["1"] } },
      components: { U1: { pins: { "1": "A" } }, U2: { pins: { "1": "A" } } },
    });
    expect(r.errors).toBeUndefined();
    expect(r.warnings).toBeUndefined();
  });
});
