import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { callTool } from "./tools/index.js";
import { exportDesignTool } from "./cli/export-design.js";
import { serviceContextFromEnvironment } from "./service/context.js";
import { fileErrorMessage, shown } from "./file-errors.js";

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

  it("passes on a failure that is no file-system one, and shortens a long path", () => {
    expect(fileErrorMessage(new Error("boom"), "/x")).toBeUndefined();
    expect(fileErrorMessage({ code: "EIO" }, "/x")).toBeUndefined();
    expect(shown("a".repeat(500))).toHaveLength(201);
  });
});
