/**
 * export_schematic through the command line's own parser and runner, as
 * `universal-netlist export_schematic ...` runs it.
 */
import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { exportDesignTool, exportRefusal, pinsOnSeveralNets } from "./export-design.js";
import { CLI_ONLY_TOOLS, runQuery, toolHelp, toolNamed } from "./query.js";
import { callTool, findTool, TOOLS, type AnyToolDefinition } from "../tools/index.js";
import { serviceContextFromEnvironment } from "../service/context.js";
import { parseUniversalNetlist, serializeUniversalNetlist } from "../parsers/universal/reader.js";
import { MemoryCacheStore } from "../service/cache.js";
import { UNIVERSAL_NETLIST_SCHEMA_VERSION } from "../universal-format.js";
import { fixturePath, hasFixtures } from "../../test/utils.js";

const TEST_DIR = path.dirname(new URL(import.meta.url).pathname);
const DEMO = path.resolve(TEST_DIR, "../../test/universal/demo-board.netlist.json");
const tool = exportDesignTool as unknown as AnyToolDefinition;

const exportDesign = (...tokens: string[]) =>
  runQuery(tool, tokens, {
    isTTY: false,
    context: async () => serviceContextFromEnvironment(),
  });

const readDocument = async (file: string) => JSON.parse(await readFile(file, "utf-8"));

/** For a test that parses a large Cadence fixture. */
const PARSE_TIMEOUT = 30_000;

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "export-design-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("export_schematic", () => {
  it("is a command-line tool, never offered over MCP", () => {
    expect(toolNamed("export_schematic")).toBe(tool);
    expect(CLI_ONLY_TOOLS).toContain(tool);
    expect(findTool("export_schematic")).toBeUndefined();
    expect(TOOLS.map((t) => t.name)).not.toContain("export_schematic");
  });

  it("prints its own help, steering questions to the query tools", async () => {
    const outcome = await exportDesign("--help");
    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toBe(toolHelp(tool));
    expect(outcome.stdout).toContain(
      "Usage: universal-netlist export_schematic <schematic> [--output <text>] [--design_variant <text>]"
    );
    expect(outcome.stdout).toContain("use the query tools instead");
    expect(outcome.stdout).toContain("--output <text>");
    expect(outcome.stdout).toContain("--design_variant <text>");
  });

  it("writes the base build to --output and reports it", async () => {
    const out = path.join(dir, "board.netlist.json");

    const outcome = await exportDesign(DEMO, "--output", out);

    expect(outcome.exitCode).toBe(0);
    expect(JSON.parse(outcome.stdout!)).toEqual({
      design: DEMO,
      design_variant: "<Default>",
      output: out,
    });
    const document = await readDocument(out);
    expect(document.universalNetlistSchemaVersion).toBe(UNIVERSAL_NETLIST_SCHEMA_VERSION);
    expect(document.metadata.netlistHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(document.metadata.origin).toEqual({ type: "native" });
    expect(document.metadata).not.toHaveProperty("designVariant");
    const netlist = parseUniversalNetlist(await readFile(out, "utf-8"), "board.netlist.json");
    expect(netlist.components.U1.mpn).toBe("REG-3V3-SOT23");
    expect(netlist.components.D1.dns).toBe(true);
  });

  it("defaults the output to <schematic>.netlist.json in the working directory", async () => {
    const previous = process.cwd();
    process.chdir(dir);
    let outcome: Awaited<ReturnType<typeof exportDesign>>;
    try {
      outcome = await exportDesign(DEMO);
    } finally {
      process.chdir(previous);
    }

    const expected = path.join(await realpath(dir), "demo-board.netlist.json");
    expect(JSON.parse(outcome.stdout!).output).toBe(expected);
    expect((await readDocument(expected)).components.U1.mpn).toBe("REG-3V3-SOT23");
  });

  it("preserves provenance when re-exporting a Universal Netlist", async () => {
    const source = path.join(dir, "source.netlist.json");
    const out = path.join(dir, "copy.netlist.json");
    const document = await readDocument(DEMO);
    document.metadata.origin = {
      type: "vendor",
      source: { vendor: "Altium", fileType: ".prjpcb", formatVersion: "5.0" },
    };
    await writeFile(source, JSON.stringify(document));

    expect((await exportDesign(source, "--output", out)).exitCode).toBe(0);
    expect((await readDocument(out)).metadata.origin).toEqual(document.metadata.origin);
  });

  it("refuses, as usage errors writing nothing, a missing design, a bad output path, a second path and an unknown flag", async () => {
    const out = path.join(dir, "x.netlist.json");
    const cases: Array<[string[], string]> = [
      [[], "--schematic is required."],
      [[DEMO, "--output", path.join(dir, "x.json")], "must end in .netlist.json"],
      [[DEMO, out], `Unexpected argument '${out}'`],
      [[DEMO, "--output", out, "--bogus-flag"], "Unknown flag '--bogus-flag'"],
      [[DEMO, "--output", out, "--design-variant", "A"], "Did you mean --design_variant?"],
    ];
    for (const [tokens, message] of cases) {
      const outcome = await exportDesign(...tokens);
      expect(outcome.exitCode, tokens.join(" ")).toBe(2);
      expect(outcome.stderr).toContain(message);
      expect(outcome.stderr).toContain("usage: universal-netlist export_schematic");
    }
    expect(existsSync(out)).toBe(false);
  });

  it("writes an unconnected pin on NC, the one net of pins connected to nothing", async () => {
    const source = path.join(dir, "nc.netlist.json");
    const out = path.join(dir, "out.netlist.json");
    await writeFile(
      source,
      serializeUniversalNetlist({
        nets: { NC: { J1: ["1"] } },
        components: { J1: { pins: { "1": "NC", "2": "", "3": { name: "SHLD", net: "" } } } },
      })
    );

    expect((await exportDesign(source, "--output", out)).exitCode).toBe(0);

    const written = await readDocument(out);
    expect(written.components.J1.pins).toEqual({
      "1": "NC",
      "2": "NC",
      "3": { name: "SHLD", net: "NC" },
    });
    expect(written.nets).toEqual({ NC: { J1: ["1", "2", "3"] } });
  });

  it("loads through the context's parse cache, as a query does", async () => {
    const cache = new MemoryCacheStore(10);
    const context = async () => ({ ...serviceContextFromEnvironment(), cache });
    const out = path.join(dir, "cached.netlist.json");

    await runQuery(tool, [DEMO, "--output", out], { isTTY: false, context });
    expect(cache.size).toBeGreaterThan(0);
    const second = await runQuery(tool, [DEMO, "--output", out], { isTTY: false, context });

    expect(second.exitCode).toBe(0);
    expect((await readDocument(out)).components.U1.mpn).toBe("REG-3V3-SOT23");
  });

  it("reports a design that does not load as an error result", async () => {
    const broken = path.resolve(
      TEST_DIR,
      "../../test/universal/broken/pin-on-other-net.netlist.json"
    );
    const out = path.join(dir, "x.netlist.json");

    const outcome = await exportDesign(broken, "--output", out);

    expect(outcome.exitCode).toBe(1);
    expect(JSON.parse(outcome.stdout!)).toEqual({
      error: "pin-on-other-net.netlist.json: net 'VCC' lists C1.1, but C1.1 is on 'GND'",
    });
    expect(existsSync(out)).toBe(false);
  });

  it.skipIf(!hasFixtures)("records vendor provenance for an EDA source", async () => {
    const source = fixturePath("kicad", "openmd-motordriver", "OpenMD.kicad_pro");
    const out = path.join(dir, "OpenMD.netlist.json");

    expect((await exportDesign(source, "--output", out)).exitCode).toBe(0);

    expect((await readDocument(out)).metadata.origin).toEqual({
      type: "vendor",
      source: { vendor: "KiCad", fileType: ".kicad_pro" },
    });
  });
});

describe.skipIf(!hasFixtures)("run_erc on an export of a design with Capture markers", () => {
  it(
    "answers every rule the source answers, and says the Capture rules did not run",
    async () => {
      const source = fixturePath("cadence", "parallella-meta-carrier", "meta_carrier_sch_rev1.dsn");
      const out = path.join(dir, "meta.netlist.json");
      expect((await exportDesign(source, "--output", out)).exitCode).toBe(0);
      type Erc = { checked: string[]; totals?: Record<string, number>; notes?: string[] };
      const from = (await callTool("run_erc", { schematic: source, max_results: 1 })) as Erc;
      const copy = (await callTool("run_erc", { schematic: out, max_results: 1 })) as Erc;
      expect(from.totals?.["capture.erc_warning"]).toBeGreaterThan(0);
      const capture = (id: string) => id.startsWith("capture.");
      expect(copy.checked).toEqual(from.checked.filter((id) => !capture(id)));
      const kept = (totals: Erc["totals"]) =>
        Object.fromEntries(Object.entries(totals ?? {}).filter(([id]) => !capture(id)));
      expect(kept(copy.totals)).toEqual(kept(from.totals));

      const asked = (await callTool("run_erc", {
        schematic: out,
        include_rules: ["capture.erc_warning"],
      })) as Erc;
      expect(asked.checked).toEqual([]);
      expect(asked.notes?.[0]).toMatch(/^capture\.erc_warning did not run: /);
    },
    PARSE_TIMEOUT * 2
  );
});

describe("export_schematic refuses a design the file cannot hold", () => {
  // LABCOMM_PROJECTON.DSN: an LM324 whose supply pin 4 is wired to +10V on
  // one section and to another net on the next. The parsed netlist lists the
  // pin under both; exporting it wrote a file the reader then rejected (#327).
  const twoNets = {
    nets: { "+10V": { U10: ["4"], R1: ["1"] }, N5769: { U10: ["4"], R2: ["1"] } },
    components: { U10: { pins: { "4": "N5769" } }, R1: { pins: { "1": "+10V" } } },
  };

  it("finds every pin that more than one net lists", () => {
    expect([...pinsOnSeveralNets(twoNets)]).toEqual([["U10.4", ["+10V", "N5769"]]]);
    expect(
      pinsOnSeveralNets({ nets: { A: { R1: ["1"] }, B: { R1: ["2"] } }, components: {} }).size
    ).toBe(0);
  });

  it("names the pin and its nets, as Capture's own check does", () => {
    expect(exportRefusal(twoNets)).toBe(
      "U10.4 is on 2 nets (+10V, N5769). A Universal Netlist gives each pin one net, so this design cannot be exported until each pin is wired to one net."
    );
  });

  it("says so when a pin is wired on one section and left unconnected on another", () => {
    // SCR-236.dsn: a 74HC14 draws supply pin 14 on three sections and wires one.
    const refusal = exportRefusal({
      nets: { NC: { U9: ["14"] }, IN_VCC: { U9: ["14"] } },
      components: { U9: { pins: { "14": "IN_VCC" } } },
    });

    expect(refusal).toMatch(/^U9\.14 is on IN_VCC and also left unconnected\. /);
  });

  it("names the first ten pins and counts the rest", () => {
    const pins = Array.from({ length: 12 }, (_, i) => String(i + 1));
    const refusal = exportRefusal({ nets: { A: { U1: pins }, B: { U1: pins } }, components: {} });

    expect(refusal).toContain("U1.10 is on 2 nets (A, B); and 2 more.");
    expect(refusal).not.toContain("U1.11 is");
  });

  it("lets a design with one net per pin through", () => {
    expect(
      exportRefusal({ nets: { A: { R1: ["1"] } }, components: { R1: { pins: { "1": "A" } } } })
    ).toBeUndefined();
  });

  // The design is 2.8 MB and takes several seconds to parse, more on a loaded
  // runner: the default 5 s is not enough.
  it.skipIf(!hasFixtures)(
    "still refuses a reused reference designator first",
    async () => {
      const source = fixturePath(
        "cadence",
        "opencellular-sdr-reused-refdes",
        "OC_CONNECT1_SDR_REV_C_REUSED_REFDES.DSN"
      );
      const out = path.join(dir, "reused.netlist.json");

      const outcome = await exportDesign(source, "--output", out);

      expect(outcome.exitCode).toBe(1);
      expect(JSON.parse(outcome.stdout!).error).toMatch(/^R4003 is used by 2 different parts/);
      expect(existsSync(out)).toBe(false);
    },
    PARSE_TIMEOUT
  );

  it.skipIf(!hasFixtures).each([
    [
      "wired to two nets",
      ["cadence", "labcomm-projecton", "LABCOMM_PROJECTON.DSN"],
      "U10.4 is on 2 nets (+10V, N5769); U10.11 is on 2 nets (-10V, N5793). ",
    ],
    [
      "wired on one section and unconnected on another",
      ["cadence", "scr-236", "SCR-236.dsn"],
      "U9.14 is on IN_VCC and also left unconnected; U9.7 is on GND_PT_IN and also left unconnected; U11.14 is on IN_VCC and also left unconnected; U11.7 is on GND_PT_IN and also left unconnected. ",
    ],
  ])(
    "refuses a real design with a pin %s",
    async (_case, fixture, pins) => {
      const out = path.join(dir, "refused.netlist.json");

      const outcome = await exportDesign(fixturePath(...fixture), "--output", out);

      expect(outcome.exitCode).toBe(1);
      expect(JSON.parse(outcome.stdout!).error).toBe(
        pins +
          "A Universal Netlist gives each pin one net, so this design cannot be exported until each pin is wired to one net."
      );
      expect(existsSync(out)).toBe(false);
    },
    PARSE_TIMEOUT
  );
});

describe.skipIf(!hasFixtures)("export_schematic on a design with named variants", () => {
  const source = fixturePath("kicad", "kicad-qa-variants", "variants.kicad_pro");

  it("requires one of the variants, as every query does", async () => {
    const out = path.join(dir, "x.netlist.json");
    const cases: Array<[string[], string]> = [
      [[], "defines design variants ['Variant 1', 'Variant2']"],
      [["--design_variant", "NoSuch"], "Design variant 'NoSuch' not found"],
      [["--design_variant", "<Default>"], "'<Default>' is not a build of design"],
    ];
    for (const [flags, message] of cases) {
      const outcome = await exportDesign(source, "--output", out, ...flags);
      expect(outcome.exitCode, flags.join(" ")).toBe(1);
      expect(JSON.parse(outcome.stdout!).error).toContain(message);
    }
    expect(existsSync(out)).toBe(false);
  });

  it("writes each variant's own build and records which it is", async () => {
    const one = path.join(dir, "one.netlist.json");
    const two = path.join(dir, "two.netlist.json");

    // Flags come in any order with --design; the name matches without regard to case.
    const first = await exportDesign(
      "--design_variant",
      "variant 1",
      "--schematic",
      source,
      "--output",
      one
    );
    const second = await exportDesign(source, "--output=" + two, "--design_variant=Variant2");

    expect(JSON.parse(first.stdout!).design_variant).toBe("Variant 1");
    expect(JSON.parse(second.stdout!).design_variant).toBe("Variant2");
    const [a, b] = [await readDocument(one), await readDocument(two)];
    expect(a.metadata.designVariant).toBe("Variant 1");
    expect(b.metadata.designVariant).toBe("Variant2");
    expect(a.metadata.netlistHash).not.toBe(b.metadata.netlistHash);
  });

  it("reloads as that one build, which queries and re-exports name", async () => {
    const one = path.join(dir, "one.netlist.json");
    await exportDesign(source, "--output", one, "--design_variant", "Variant 1");

    const listed = (await callTool("list_schematics", { path: dir })) as {
      schematics: Array<{ design_variants: unknown }>;
    };
    expect(listed.schematics[0].design_variants).toEqual([{ name: "Variant 1" }]);
    expect(await callTool("list_nets", { schematic: one })).toHaveProperty("error");
    expect(
      await callTool("list_nets", { schematic: one, design_variant: "Variant 1" })
    ).toMatchObject({ design_variant: "Variant 1" });

    const copy = path.join(dir, "copy.netlist.json");
    expect((await exportDesign(one, "--output", copy)).exitCode).toBe(1);
    await exportDesign(one, "--output", copy, "--design_variant", "Variant 1");
    expect((await readDocument(copy)).metadata.designVariant).toBe("Variant 1");
  });
});
