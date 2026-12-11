import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fixturePath, hasFixtures } from "../../test/utils.js";
import type { DirEntry, FileReader } from "../parsers/context.js";
import { DSN_PASSWORD, KICAD_CLI_PATH, nodeFileReader } from "../parsers/context.js";
import { createNetlistService, serviceContextFromEnvironment } from "./index.js";

/** A directory where nothing exists on disk, so every read has to come through the reader. */
const MEMORY_ROOT = path.resolve("/in-memory-designs");

/** Load a directory from disk into memory under MEMORY_ROOT/<name>. */
const snapshot = (directory: string, name: string, files = new Map<string, Uint8Array>()) => {
  const walk = (from: string, to: string): void => {
    for (const entry of readdirSync(from)) {
      const source = path.join(from, entry);
      const target = path.join(to, entry);
      if (statSync(source).isDirectory()) walk(source, target);
      else files.set(target, readFileSync(source));
    }
  };
  walk(directory, path.join(MEMORY_ROOT, name));
  return files;
};

const missing = (p: string) => Object.assign(new Error(`ENOENT: ${p}`), { code: "ENOENT" });

/** A reader over a map of files; `listDir` is derived from the paths. */
const memoryReader = (files: Map<string, Uint8Array>, withListDir = true): FileReader => {
  const reads: string[] = [];
  const reader: FileReader = {
    readFile: async (p) => {
      reads.push(p);
      const data = files.get(p);
      if (!data) throw missing(p);
      return data;
    },
    exists: async (p) => files.has(p),
  };
  if (withListDir) {
    reader.listDir = async (dir) => {
      const prefix = dir.endsWith(path.sep) ? dir : dir + path.sep;
      const children = new Map<string, boolean>();
      for (const file of files.keys()) {
        if (!file.startsWith(prefix)) continue;
        const [head, ...rest] = file.slice(prefix.length).split(path.sep);
        children.set(head, rest.length > 0 || children.get(head) === true);
      }
      if (children.size === 0) throw missing(dir);
      return [...children].map(([name, isDir]): DirEntry => ({
        name,
        isFile: () => !isDir,
        isDirectory: () => isDir,
      }));
    };
  }
  return Object.assign(reader, { reads });
};

const DESIGNS = [
  { name: "kicad", dir: ["kicad", "openmd-motordriver"], file: "OpenMD.kicad_pro" },
  { name: "altium", dir: ["altium", "misko3"], file: "MISKO3.PrjPcb" },
  { name: "cadence", dir: ["cadence", "multio"], file: "MULTIO.DSN" },
];

describe.skipIf(!hasFixtures)("createNetlistService with a file reader", () => {
  const files = new Map<string, Uint8Array>();
  for (const design of DESIGNS) snapshot(fixturePath(...design.dir), design.name, files);
  snapshot(path.resolve(__dirname, "../../test/universal"), "universal", files);

  it.each(DESIGNS)("reads a $name design from memory exactly as from disk", async (design) => {
    const memory = createNetlistService({ files: memoryReader(files) });
    const disk = createNetlistService();
    const inMemory = path.join(MEMORY_ROOT, design.name, design.file);
    const onDisk = fixturePath(...design.dir, design.file);

    const variants = await memory.listSchematics({ path: path.join(MEMORY_ROOT, design.name) });
    expect(variants).toMatchObject({ schematics: [{ path: inMemory }] });
    const variant = (variants as { schematics: { design_variants: { name: string }[] }[] })
      .schematics[0].design_variants[0].name;

    const fromMemory = await memory.listNets({ schematic: inMemory, design_variant: variant });
    expect(fromMemory).not.toHaveProperty("error");
    expect(fromMemory).toEqual(await disk.listNets({ schematic: onDisk, design_variant: variant }));
    expect(
      await memory.listComponents({ schematic: inMemory, prefix: "U", design_variant: variant })
    ).toEqual(
      await disk.listComponents({ schematic: onDisk, prefix: "U", design_variant: variant })
    );
  });

  it("reads each file once per query, and every sheet of a project", async () => {
    const reader = memoryReader(files) as FileReader & { reads: string[] };
    const memory = createNetlistService({ files: reader });
    await memory.listNets({ schematic: path.join(MEMORY_ROOT, "cadence", "MULTIO.DSN") });
    expect(reader.reads).toEqual([path.join(MEMORY_ROOT, "cadence", "MULTIO.DSN")]);

    reader.reads.length = 0;
    await memory.listNets({ schematic: path.join(MEMORY_ROOT, "altium", "MISKO3.PrjPcb") });
    const sheets = [...files.keys()].filter(
      (p) => p.startsWith(path.join(MEMORY_ROOT, "altium")) && p.endsWith(".SchDoc")
    );
    expect(new Set(reader.reads).size).toBe(reader.reads.length);
    expect(reader.reads).toEqual(expect.arrayContaining(sheets));
  });

  it("reads a Universal Netlist from memory", async () => {
    const memory = createNetlistService({ files: memoryReader(files) });
    const result = await memory.listNets({
      schematic: path.join(MEMORY_ROOT, "universal", "demo-board.netlist.json"),
    });
    expect(result).toMatchObject({ design_variant: "<Default>" });
  });

  it("resolves a relative design path against root", async () => {
    const memory = createNetlistService({ files: memoryReader(files), root: MEMORY_ROOT });
    const result = await memory.searchNets({
      schematic: path.join("cadence", "MULTIO.DSN"),
      pattern: "^GND",
    });
    expect(result).not.toHaveProperty("error");
    expect(await memory.listSchematics({ path: "kicad" })).toMatchObject({
      root: path.join(MEMORY_ROOT, "kicad"),
    });
  });

  it("answers every tool but list_schematics with a reader that cannot list directories", async () => {
    const memory = createNetlistService({ files: memoryReader(files, false) });
    expect(
      await memory.listNets({ schematic: path.join(MEMORY_ROOT, "cadence", "MULTIO.DSN") })
    ).not.toHaveProperty("error");
    expect(await memory.listSchematics({ path: MEMORY_ROOT })).toEqual({
      error: expect.stringContaining("cannot list directories"),
    });
  });

  it("reads a KiCad design with no saved .net from its schematics alone, without kicad-cli", async () => {
    const only = new Map([...files].filter(([p]) => !p.endsWith(".net")));
    const memory = createNetlistService({ files: memoryReader(only) });
    const fromSchematics = await memory.listNets({
      schematic: path.join(MEMORY_ROOT, "kicad", "OpenMD.kicad_pro"),
    });
    expect(fromSchematics).not.toHaveProperty("error");
    expect(fromSchematics).toEqual(
      await createNetlistService().listNets({
        schematic: fixturePath("kicad", "openmd-motordriver", "OpenMD.kicad_pro"),
      })
    );
  });

  it("finds a sheet beside the sheet that uses it, in a subdirectory", async () => {
    // Drivers.kicad_sch and the PhaseDriver.kicad_sch it uses move into drivers/,
    // and the root names drivers/Drivers.kicad_sch; Drivers keeps naming its
    // child by its bare file name, which is found beside it.
    const kicad = path.join(MEMORY_ROOT, "kicad");
    const moved = new Map<string, Uint8Array>();
    for (const [p, data] of files) {
      if (!p.startsWith(kicad + path.sep) || p.endsWith(".net")) continue;
      const name = path.basename(p);
      if (name === "Drivers.kicad_sch" || name === "PhaseDriver.kicad_sch") {
        moved.set(path.join(kicad, "drivers", name), data);
      } else if (name === "OpenMD.kicad_sch") {
        const text = Buffer.from(data).toString("utf-8");
        moved.set(
          p,
          new TextEncoder().encode(
            text.replace(
              '"Sheetfile" "Drivers.kicad_sch"',
              '"Sheetfile" "drivers/Drivers.kicad_sch"'
            )
          )
        );
      } else moved.set(p, data);
    }
    const memory = createNetlistService({ files: memoryReader(moved) });
    expect(await memory.listNets({ schematic: path.join(kicad, "OpenMD.kicad_pro") })).toEqual(
      await createNetlistService().listNets({
        schematic: fixturePath("kicad", "openmd-motordriver", "OpenMD.kicad_pro"),
      })
    );
  });

  it("names the schematic reader's failure when kicad-cli is off and no .net is saved", async () => {
    const only = new Map(
      [...files].filter(([p]) => !p.endsWith(".net") && !p.endsWith("Drivers.kicad_sch"))
    );
    const memory = createNetlistService({ files: memoryReader(only) });
    expect(
      await memory.listNets({ schematic: path.join(MEMORY_ROOT, "kicad", "OpenMD.kicad_pro") })
    ).toEqual({
      error: expect.stringMatching(/Drivers\.kicad_sch.*cannot be read.*kicad-cli is turned off/s),
    });
  });
});

describe("createNetlistService options", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("offers every registered tool as the method named after it in camelCase", async () => {
    const service = createNetlistService() as unknown as Record<
      string,
      (args: unknown) => Promise<{ error?: string }>
    >;
    for (const { name } of createNetlistService().tools) {
      const method = name.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
      expect(typeof service[method], name).toBe("function");
      // an argument no tool takes is refused by the tool the method calls, before any read
      expect((await service[method]({ no_such_argument: 1 })).error).toContain(
        `Invalid arguments for ${name}:`
      );
    }
  });

  it("reads nothing from the environment", () => {
    vi.stubEnv(DSN_PASSWORD, "from the environment");
    vi.stubEnv(KICAD_CLI_PATH, "/opt/kicad-cli");
    const service = createNetlistService();
    expect(service.context.parser.dsnPasswords.list()).toEqual([]);
    expect(service.context.parser.kicadCli).toEqual({});

    const environment = serviceContextFromEnvironment();
    expect(environment.parser.dsnPasswords.list()).toEqual([
      { source: DSN_PASSWORD, password: "from the environment" },
    ]);
    expect(environment.parser.kicadCli).toEqual({ path: "/opt/kicad-cli" });
  });

  it("passes the passwords and kicad-cli settings it is given", () => {
    const service = createNetlistService({
      secrets: { dsnPasswords: ["one", "two"] },
      kicadCli: { path: "/usr/bin/kicad-cli", timeoutMs: 5000 },
    });
    expect(service.context.parser.dsnPasswords.list().map((p) => p.password)).toEqual([
      "one",
      "two",
    ]);
    expect(service.context.parser.kicadCli).toEqual({
      path: "/usr/bin/kicad-cli",
      timeoutMs: 5000,
    });
  });

  it("turns kicad-cli off for a custom reader unless asked", () => {
    const files: FileReader = { readFile: async () => new Uint8Array(), exists: async () => false };
    expect(createNetlistService({ files }).context.parser.kicadCli).toBe(false);
    expect(createNetlistService({ files, kicadCli: {} }).context.parser.kicadCli).toEqual({});
    expect(createNetlistService({ files: nodeFileReader }).context.parser.kicadCli).toEqual({});
  });

  it("applies a tool's defaults and refuses its unknown arguments", async () => {
    const service = createNetlistService();
    expect(await service.call("list_nets", { desgin: "x.DSN" })).toEqual({
      error: expect.stringContaining('Unrecognized key: "desgin"'),
    });
    expect(service.tools.map((tool) => tool.name)).toContain("run_erc");
  });
});
