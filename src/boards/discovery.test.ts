import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { serviceContextFromEnvironment } from "../service/context.js";
import { listBoards } from "../service/tools/list-boards.js";
import type { ListBoardsResult } from "./types.js";

const CADENCE = path.resolve(import.meta.dirname, "../../test/fixtures/cadence");
const context = serviceContextFromEnvironment();
const list = (searchPath: string, extra: { pattern?: string; maxDepth?: number } = {}) =>
  listBoards({ searchPath, maxResults: 50, ...extra }, context);

/** A directory holding one board of each kind and the look-alikes list_boards skips. */
const sample = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "boards-"));
  const allegro = Buffer.alloc(0x1400);
  allegro.writeUInt32LE(0x00131503, 0);
  writeFileSync(path.join(dir, "main.brd"), allegro);
  writeFileSync(
    path.join(dir, "eagle.brd"),
    '<?xml version="1.0"?>\n<!DOCTYPE eagle SYSTEM "eagle.dtd">'
  );
  writeFileSync(path.join(dir, "old.brd"), "PCBNEW-BOARD Version 1");
  writeFileSync(path.join(dir, "notes.xml"), '<?xml version="1.0"?>\n<notes/>');
  mkdirSync(path.join(dir, "fab"));
  writeFileSync(
    path.join(dir, "fab", "main.xml"),
    '<?xml version="1.0"?>\n<IPC-2581 revision="C">'
  );
  mkdirSync(path.join(dir, "node_modules"));
  writeFileSync(path.join(dir, "node_modules", "dep.brd"), allegro);
  return dir;
};

describe("list_boards", () => {
  it("lists the Allegro and IPC-2581 boards and skips files no board tool reads", async () => {
    const dir = sample();
    const result = (await list(dir)) as ListBoardsResult;
    expect(result.root).toBe(dir);
    expect(result.boards).toEqual([
      { name: "main", path: path.join(dir, "fab", "main.xml"), format: "IPC-2581" },
      { name: "main", path: path.join(dir, "main.brd"), format: "Cadence Allegro" },
    ]);
  });

  it("stops at max_depth, filters by pattern and pages", async () => {
    const dir = sample();
    expect(((await list(dir, { maxDepth: 0 })) as ListBoardsResult).boards).toHaveLength(1);
    expect(((await list(dir, { pattern: "^nope" })) as ListBoardsResult).boards).toEqual([]);
    const second = (await listBoards(
      { searchPath: dir, maxResults: 1, offset: 1 },
      context
    )) as ListBoardsResult;
    expect(second.boards.map((b) => b.format)).toEqual(["Cadence Allegro"]);
  });

  it("finds every Allegro board among the fixtures", async () => {
    const result = (await list(CADENCE)) as ListBoardsResult;
    expect(result.boards).toHaveLength(12);
    expect(new Set(result.boards.map((b) => b.format))).toEqual(new Set(["Cadence Allegro"]));
  });

  it("names a directory it cannot search and an invalid pattern", async () => {
    expect(await list("/no/such/dir")).toEqual({
      error: expect.stringMatching(/^Failed to search '\/no\/such\/dir'/),
    });
    expect(await list(CADENCE, { pattern: "(" })).toHaveProperty("error");
  });
});
