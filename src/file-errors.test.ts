import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { callTool } from "./tools/index.js";
import { exportDesignTool } from "./cli/export-design.js";
import { serviceContextFromEnvironment } from "./service/context.js";
import { fileErrorMessage, shown } from "./file-errors.js";
import { listBoards } from "./service/tools/list-boards.js";
import { listDesigns } from "./service/tools/list-designs.js";
import { searchBoundedReader, nodeFileReader, type FileReader } from "./parsers/context.js";

const scratch = mkdtempSync(path.join(tmpdir(), "file-errors-"));
const MULTIO = path.resolve(__dirname, "../test/fixtures/cadence/multio/MULTIO.DSN");
// root reads and writes past any permission bit
const asRoot = process.getuid?.() === 0;

beforeAll(() => {
  mkdirSync(path.join(scratch, "folder.DSN"));
  writeFileSync(path.join(scratch, "locked.DSN"), "x");
  chmodSync(path.join(scratch, "locked.DSN"), 0o000);
  mkdirSync(path.join(scratch, "readonly"));
  chmodSync(path.join(scratch, "readonly"), 0o555);
  if (process.platform !== "win32") {
    execFileSync("mkfifo", [path.join(scratch, "pipe.DSN")]);
    execFileSync("mkfifo", [path.join(scratch, "pipe.brd")]);
  }
});
afterAll(() => {
  chmodSync(path.join(scratch, "readonly"), 0o755);
  rmSync(scratch, { recursive: true, force: true });
});

const errorOf = async (tool: string, args: Record<string, unknown>) =>
  ((await callTool(tool, args)) as { error?: string }).error;

describe("file-system failures in plain words", () => {
  it("names a missing file, a folder and a pipe, with no system code", async () => {
    expect(await errorOf("list_nets", { schematic: path.join(scratch, "none.DSN") })).toBe(
      `File not found: '${path.join(scratch, "none.DSN")}'.`
    );
    expect(await errorOf("list_pages", { schematic: path.join(scratch, "folder.DSN") })).toBe(
      `'${path.join(scratch, "folder.DSN")}' is a folder, not a file.`
    );
    expect(await errorOf("list_nets", { schematic: scratch })).toBe(
      `'${scratch}' is a folder, not a file.`
    );
    if (process.platform !== "win32") {
      expect(await errorOf("list_nets", { schematic: path.join(scratch, "pipe.DSN") })).toMatch(
        /is not a regular file: it is a pipe, a socket or a device\.$/
      );
      expect(
        await errorOf("get_board_overview", { board: path.join(scratch, "pipe.brd") })
      ).toMatch(/is not a regular file/);
    }
  });

  it.skipIf(asRoot || process.platform === "win32")(
    "names a file it may not read and a folder it may not write",
    async () => {
      expect(await errorOf("list_nets", { schematic: path.join(scratch, "locked.DSN") })).toBe(
        `Permission to read '${path.join(scratch, "locked.DSN")}' is denied.`
      );
      const context = serviceContextFromEnvironment();
      const out = path.join(scratch, "readonly", "x.netlist.json");
      expect(await exportDesignTool.run({ schematic: MULTIO, output: out }, context)).toEqual({
        error: `Permission to write '${out}' is denied.`,
      });
    }
  );

  it("names an output folder that does not exist, and a search folder that does not", async () => {
    const out = path.join(scratch, "no-folder", "x.netlist.json");
    expect(
      await exportDesignTool.run(
        { schematic: MULTIO, output: out },
        serviceContextFromEnvironment()
      )
    ).toEqual({ error: `The folder of '${out}' does not exist.` });
    expect(await errorOf("list_schematics", { path: path.join(scratch, "none") })).toBe(
      `Folder not found: '${path.join(scratch, "none")}'.`
    );
    expect(await errorOf("list_boards", { path: MULTIO })).toBe(
      `'${MULTIO}' is a file, not a folder.`
    );
  });

  it("refuses a URL, and a file named with a trailing slash, before reading", async () => {
    const MIXER = path.resolve(
      __dirname,
      "../test/fixtures/kicad/multichannel-mixer/multichannel_mixer.kicad_pro"
    );
    expect(await errorOf("list_nets", { schematic: `file://${MIXER}` })).toBe(
      `'file://${MIXER}' is a URL, and "schematic" takes a path. Pass the path itself, without "file://".`
    );
    expect(await errorOf("get_board_overview", { board: "https://example.com/a.brd" })).toBe(
      `'https://example.com/a.brd' is a URL, and "board" takes a path.`
    );
    expect(await errorOf("list_boards", { path: "file:///tmp" })).toMatch(
      /^'file:\/\/\/tmp' is a URL/
    );
    for (const slash of ["/", "\\"])
      expect(await errorOf("list_pages", { schematic: `${MIXER}${slash}` })).toBe(
        `'${MIXER}${slash}' ends with a slash, which names a folder, but it is a file. Pass it without the slash.`
      );
    // a folder with a trailing slash is a folder as before
    expect(await errorOf("list_nets", { schematic: `${scratch}/folder.DSN/` })).toBe(
      `'${path.join(scratch, "folder.DSN")}' is a folder, not a file.`
    );
  });

  it("names a KiCad sheet file that is missing, and a root sheet cut short, in plain words", async () => {
    const variants = path.resolve(
      __dirname,
      "../test/fixtures/kicad/kicad-qa-variants/variants.kicad_pro"
    );
    expect(await errorOf("list_pages", { schematic: variants })).toBe(
      `Sheet "pic_sockets.kicad_sch", used by variants.kicad_sch, cannot be read. File not found: '${path.join(path.dirname(variants), "pic_sockets.kicad_sch")}'.`
    );

    const mixer = path.resolve(__dirname, "../test/fixtures/kicad/multichannel-mixer");
    const cut = path.join(scratch, "cut-mixer");
    mkdirSync(cut);
    copyFileSync(
      path.join(mixer, "multichannel_mixer.kicad_pro"),
      path.join(cut, "multichannel_mixer.kicad_pro")
    );
    const sheet = readFileSync(path.join(mixer, "multichannel_mixer.kicad_sch"));
    writeFileSync(
      path.join(cut, "multichannel_mixer.kicad_sch"),
      sheet.subarray(0, sheet.length / 2)
    );
    const damaged =
      "multichannel_mixer.kicad_sch could not be read as a KiCad schematic: it is cut short or damaged, or it is not a KiCad schematic. Open it in KiCad and save it again, or get a fresh copy.";
    const context = {
      ...serviceContextFromEnvironment(),
      parser: { ...serviceContextFromEnvironment().parser, kicadCli: false as const },
    };
    for (const tool of ["list_nets", "list_pages"])
      expect(
        (
          (await callTool(
            tool,
            { schematic: path.join(cut, "multichannel_mixer.kicad_pro") },
            context
          )) as { error?: string }
        ).error,
        tool
      ).toContain(damaged);
  });

  it("answers a lone backslash as a folder name, as macOS and Linux read it", async () => {
    expect(await errorOf("list_boards", { path: "\\" })).toBe(
      `Folder not found: '${path.resolve("\\")}'.`
    );
  });

  it("skips a subfolder that fails to list for any reason, and bounds the walk in time", async () => {
    const root = path.join(scratch, "walk");
    mkdirSync(path.join(root, "refuses"), { recursive: true });
    mkdirSync(path.join(root, "later"), { recursive: true });
    const failing: FileReader = {
      ...nodeFileReader,
      listDir: async (dir: string) => {
        if (dir.endsWith("refuses"))
          throw Object.assign(new Error(`EINVAL: invalid argument, scandir '${dir}'`), {
            code: "EINVAL",
            path: dir,
            syscall: "scandir",
          });
        return nodeFileReader.listDir!(dir);
      },
    };
    const base = serviceContextFromEnvironment();
    const context = { ...base, parser: { ...base.parser, files: failing } };
    expect(await listBoards({ searchPath: root, maxResults: 50 }, context)).toEqual({
      root,
      boards: [],
    });
    const designs = await listDesigns({ searchPath: root, maxResults: 50 }, context);
    expect(designs).toMatchObject({ schematics: [] });
    expect(JSON.stringify(designs)).not.toMatch(/EINVAL|scandir/);

    // past the deadline every folder lists empty, and the answer says the search was cut
    const cut = await listBoards({ searchPath: root, maxResults: 50, searchSeconds: 0 }, context);
    expect(cut).toMatchObject({
      boards: [],
      notes: [expect.stringMatching(/^The search stopped after 30 seconds/)],
    });
    const cutDesigns = await listDesigns(
      { searchPath: root, maxResults: 50, searchSeconds: 0 },
      context
    );
    expect((cutDesigns as { notes: string[] }).notes).toContainEqual(
      expect.stringMatching(
        /^The search stopped after 30 seconds, .* lists the schematics found by then/
      )
    );
  });

  it("lists folders until the clock passes the bound, then none", async () => {
    let now = 0;
    const listed: string[] = [];
    const reader: FileReader = {
      ...nodeFileReader,
      listDir: async (dir: string) => {
        listed.push(dir);
        now += 400; // each listing takes 0.4 s on this clock
        return [];
      },
    };
    const bounded = searchBoundedReader(reader, 1, () => now);
    for (const dir of ["a", "b", "c", "d"]) await bounded.files.listDir!(dir);
    expect(listed).toEqual(["a", "b", "c"]);
    expect(bounded.cut()).toBe(true);
    expect(searchBoundedReader(reader, 1, () => 0).cut()).toBe(false);
  });

  it("passes on a failure that is no file-system one, and shortens a long path", () => {
    expect(fileErrorMessage(new Error("boom"), "/x")).toBeUndefined();
    expect(fileErrorMessage({ code: "EIO" }, "/x")).toBeUndefined();
    expect(shown("a".repeat(500))).toHaveLength(201);
  });
});
