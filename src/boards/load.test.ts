import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { nodeFileReader } from "../parsers/context.js";
import { brdRulesNote, loadBoard } from "./load.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../test/fixtures/cadence");
const SMALL = path.join(
  FIXTURES,
  "LAUNCHXL-CC1310/doc/hardware/cc1310/cc1310emk/swrc315_design_files/Cadence/CC13xxEM_5XD_7793_4L.brd"
);
const OTHER = path.join(
  FIXTURES,
  "LAUNCHXL-CC1310/doc/hardware/cc1310/launchpad/design_files/Cadence/Allegro/LAUNCHXL-CC1310.brd"
);

describe("loadBoard", () => {
  it("parses a board again once its bytes change at the same path", async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "board-")), "board.brd");
    writeFileSync(file, readFileSync(SMALL));
    const first = await loadBoard(file, nodeFileReader);
    expect(await loadBoard(file, nodeFileReader)).toBe(first);

    writeFileSync(file, readFileSync(OTHER));
    const second = await loadBoard(file, nodeFileReader);
    if (typeof first === "string" || typeof second === "string") throw new Error("not loaded");
    expect(second).not.toBe(first);
    expect(Object.keys(second.board.components).length).not.toBe(
      Object.keys(first.board.components).length
    );
  });

  it("reads a KiCad board again once a file beside it changes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "board-"));
    const file = path.join(dir, "b.kicad_pcb");
    writeFileSync(file, `(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal)) (net 1 "A"))`);
    const project = (width: number) =>
      writeFileSync(
        path.join(dir, "b.kicad_pro"),
        JSON.stringify({ net_settings: { classes: [{ name: "Default", track_width: width }] } })
      );
    const width = async () => {
      const loaded = await loadBoard(file, nodeFileReader);
      if (typeof loaded === "string") throw new Error(loaded);
      return loaded.board.rules?.defaults?.trackWidth;
    };
    expect(await width()).toBeUndefined();
    project(0.2);
    expect(await width()).toBe(200);
    expect(await loadBoard(file, nodeFileReader)).toBe(await loadBoard(file, nodeFileReader));
    project(0.3);
    expect(await width()).toBe(300);
    writeFileSync(path.join(dir, "b.kicad_dru"), `(rule w (constraint track_width (opt 0.5mm)))`);
    expect(await width()).toBe(500);
  });

  it("names a missing file and a directory", async () => {
    expect(await loadBoard("/no/such/board.brd", nodeFileReader)).toMatch(/File not found/);
    const dir = path.join(mkdtempSync(path.join(tmpdir(), "board-")), "dir.brd");
    mkdirSync(dir);
    // a folder is no file: the loader says what kind of folder a board may be
    expect(await loadBoard(dir, nodeFileReader)).toMatch(/is a folder that holds no ODB\+\+ job/);
  });
});

describe("the note on an Allegro board's rules", () => {
  it("says nothing when the rules are read and nothing is left out", () => {
    expect(brdRulesNote({ rulesLeftOut: {} as never }, false)).toBeUndefined();
    expect(brdRulesNote({}, false)).toBeUndefined();
  });

  it("names what the constraint database holds that the rules cannot state", () => {
    expect(brdRulesNote({ rulesLeftOut: { areaRules: 2 } as never }, false)).toContain(
      "2 area rules"
    );
  });

  it("gives a board of an older release the sentence about its release", () => {
    expect(brdRulesNote({ rulesNotRead: "not decoded" }, true)).toMatch(/saved by a release/);
  });

  it("gives a failed read on a board of a read release its own sentence", () => {
    const note = brdRulesNote({ rulesNotRead: "block walk failed" }, false);
    expect(note).toBe("The design rules of this board could not be read from the file.");
    expect(note).not.toMatch(/release/);
  });
});
