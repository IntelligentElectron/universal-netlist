/**
 * export_board through the command line's own parser and runner, as
 * `universal-netlist export_board ...` runs it.
 */
import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { exportBoardTool } from "./export-board.js";
import { CLI_ONLY_TOOLS, runQuery, toolHelp, toolNamed } from "./query.js";
import { callTool, findTool, TOOLS, type AnyToolDefinition } from "../tools/index.js";
import { serviceContextFromEnvironment } from "../service/context.js";
import { ipc2581Sample } from "../../test/helpers/ipc2581-sample.js";

const DEMO = path.resolve(import.meta.dirname, "../../test/universal/demo-board.board.json");
const tool = exportBoardTool as unknown as AnyToolDefinition;

const exportBoard = (...tokens: string[]) =>
  runQuery(tool, tokens, {
    isTTY: false,
    context: async () => serviceContextFromEnvironment(),
  });

const readDocument = async (file: string) => JSON.parse(await readFile(file, "utf-8"));

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "export-board-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("export_board", () => {
  it("is a command-line tool, never offered over MCP", () => {
    expect(toolNamed("export_board")).toBe(tool);
    expect(CLI_ONLY_TOOLS).toContain(tool);
    expect(findTool("export_board")).toBeUndefined();
    expect(TOOLS.map((t) => t.name)).not.toContain("export_board");
  });

  it("prints its own help, steering questions to the board tools", async () => {
    const outcome = await exportBoard("--help");
    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toBe(toolHelp(tool));
    expect(outcome.stdout).toContain(
      "Usage: universal-netlist export_board <board> [--output <text>]"
    );
    expect(outcome.stdout).toContain("use the board tools instead");
  });

  it("writes a vendor board to --output with its origin and notes, and reports it", async () => {
    const source = path.join(dir, "sample.xml");
    await writeFile(source, ipc2581Sample());
    const out = path.join(dir, "out.board.json");

    const outcome = await exportBoard(source, "--output", out);

    expect(outcome.exitCode).toBe(0);
    expect(JSON.parse(outcome.stdout!)).toEqual({ board: source, output: out });
    const document = await readDocument(out);
    expect(document.universalBoardSchemaVersion).toBe(1);
    expect(document.metadata.boardHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(document.metadata.origin).toMatchObject({
      type: "vendor",
      source: { fileType: ".xml" },
    });
    // the rules tool's note on the source travels with the file
    const rules = (await callTool("get_board_rules", { board: source })) as { notes?: string[] };
    expect(rules.notes?.length).toBeGreaterThan(0);
    expect(document.metadata.notes.rules).toBe(rules.notes![0]);
    expect(await callTool("get_board_rules", { board: out })).toEqual(rules);
  });

  it("defaults the output to <board>.board.json in the working directory", async () => {
    const previous = process.cwd();
    process.chdir(dir);
    let outcome: Awaited<ReturnType<typeof exportBoard>>;
    try {
      outcome = await exportBoard(DEMO);
    } finally {
      process.chdir(previous);
    }
    const expected = path.join(await realpath(dir), "demo-board.board.json");
    expect(JSON.parse(outcome.stdout!).output).toBe(expected);
    expect((await readDocument(expected)).metadata.origin).toEqual(
      (await readDocument(DEMO)).metadata.origin
    );
  });

  it("preserves origin and notes when re-exporting a Universal Board, and overwrites", async () => {
    const source = path.join(dir, "source.board.json");
    const out = path.join(dir, "copy.board.json");
    const document = await readDocument(DEMO);
    document.metadata.origin = {
      type: "vendor",
      source: { vendor: "altium", fileType: ".pcbdoc", formatVersion: "6.0" },
    };
    document.metadata.notes = { board: "One text is left out.", rules: "Two rules are left out." };
    await writeFile(source, JSON.stringify(document));
    await writeFile(out, "old");

    expect((await exportBoard(source, "--output", out)).exitCode).toBe(0);
    const copy = await readDocument(out);
    expect(copy.metadata.origin).toEqual(document.metadata.origin);
    expect(copy.metadata.notes).toEqual(document.metadata.notes);
    expect(copy.metadata.boardHash).toBe(document.metadata.boardHash);
  });

  it("refuses, as usage errors writing nothing, a missing board, a bad output path, a second path and an unknown flag", async () => {
    const out = path.join(dir, "x.board.json");
    const cases: Array<[string[], string]> = [
      [[], "--board is required."],
      [[DEMO, "--output", path.join(dir, "x.json")], "must end in .board.json"],
      [[DEMO, out], `Unexpected argument '${out}'`],
      [[DEMO, "--output", out, "--bogus-flag"], "Unknown flag '--bogus-flag'"],
    ];
    for (const [tokens, message] of cases) {
      const outcome = await exportBoard(...tokens);
      expect(outcome.exitCode, tokens.join(" ")).toBe(2);
      expect(outcome.stderr).toContain(message);
      expect(outcome.stderr).toContain("usage: universal-netlist export_board");
    }
    expect(existsSync(out)).toBe(false);
  });

  it("exits 1 and writes nothing for a board that does not load", async () => {
    const out = path.join(dir, "x.board.json");
    const outcome = await exportBoard(path.join(dir, "absent.brd"), "--output", out);
    expect(outcome.exitCode).toBe(1);
    expect(JSON.parse(outcome.stdout!).error).toContain("File not found");
    expect(existsSync(out)).toBe(false);
  });
});

/** The keys of a document these tests change. */
interface Doc {
  universalBoardSchemaVersion?: number;
  metadata: { boardHash: string };
  extra?: number;
}

describe("a .board.json that fails validation", () => {
  const refusalOf = async (change: (document: Doc) => void | string) => {
    const file = path.join(dir, "bad.board.json");
    const document = await readDocument(DEMO);
    const text = change(document);
    await writeFile(file, typeof text === "string" ? text : JSON.stringify(document));
    const result = (await callTool("get_board_overview", { board: file })) as { error?: string };
    return result.error?.replace(file, "FILE");
  };

  it.each<[string, (document: Doc) => void | string, string]>([
    ["text that is not JSON", () => "{ not json", "it is not valid JSON"],
    [
      "no schema version",
      (d) => void delete d.universalBoardSchemaVersion,
      "not a Universal Board: missing `universalBoardSchemaVersion`",
    ],
    [
      "a schema version this build does not read",
      (d) => void (d.universalBoardSchemaVersion = 99),
      "unsupported Universal Board schema version 99; supported: 1",
    ],
    [
      "a hash that does not match the content",
      (d) => void (d.metadata.boardHash = `sha256:${"0".repeat(64)}`),
      "`metadata.boardHash` does not match the board's content",
    ],
    ["a key the schema does not define", (d) => void (d.extra = 1), "Unrecognized key"],
  ])("refuses %s in plain words", async (_, change, message) => {
    const error = await refusalOf(change);
    expect(error).toMatch(/^'FILE' is not a Universal Board this build reads: /);
    expect(error).toContain(message);
    expect(error).not.toMatch(/Zod|\[\s*\{|stack/);
  });
});
