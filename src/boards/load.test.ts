import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { nodeFileReader } from "../parsers/context.js";
import { loadBoardLayout } from "./load.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../test/fixtures/cadence");
const SMALL = path.join(
  FIXTURES,
  "LAUNCHXL-CC1310/doc/hardware/cc1310/cc1310emk/swrc315_design_files/Cadence/CC13xxEM_5XD_7793_4L.brd"
);
const OTHER = path.join(
  FIXTURES,
  "LAUNCHXL-CC1310/doc/hardware/cc1310/launchpad/design_files/Cadence/Allegro/LAUNCHXL-CC1310.brd"
);

describe("loadBoardLayout", () => {
  it("parses a board again once its bytes change at the same path", async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "board-")), "board.brd");
    writeFileSync(file, readFileSync(SMALL));
    const first = await loadBoardLayout(file, nodeFileReader);
    expect(await loadBoardLayout(file, nodeFileReader)).toBe(first);

    writeFileSync(file, readFileSync(OTHER));
    const second = await loadBoardLayout(file, nodeFileReader);
    if (typeof first === "string" || typeof second === "string") throw new Error("not loaded");
    expect(second).not.toBe(first);
    expect(second.size).not.toBe(first.size);
    expect(second.layout.components.length).not.toBe(first.layout.components.length);
  });

  it("names a missing file and a directory", async () => {
    expect(await loadBoardLayout("/no/such/board.brd", nodeFileReader)).toMatch(/File not found/);
    const dir = path.join(mkdtempSync(path.join(tmpdir(), "board-")), "dir.brd");
    mkdirSync(dir);
    expect(await loadBoardLayout(dir, nodeFileReader)).toMatch(/is not a file/);
  });
});
