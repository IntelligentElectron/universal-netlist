import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { nodeFileReader } from "../parsers/context.js";
import { brdRulesNote, loadBoard } from "./load.js";
import { readAttachments, readBrdInfo } from "./allegro/brd.js";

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

  it("answers a repeat query of an unchanged file from its stamp, without reading the file", async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "board-")), "board.brd");
    writeFileSync(file, readFileSync(SMALL));
    const reads: string[] = [];
    const counting = {
      ...nodeFileReader,
      readFile: (p: string) => (reads.push(p), nodeFileReader.readFile(p)),
    };
    const first = await loadBoard(file, counting);
    expect(reads).toEqual([file]);
    expect(await loadBoard(file, counting)).toBe(first);
    expect(reads).toEqual([file]);

    // a reader without stamps compares the bytes, and so reads the file again
    const { stamp: _stamp, ...stampless } = counting;
    expect(await loadBoard(file, stampless)).not.toBe(first);
    expect(await loadBoard(file, stampless)).toBeDefined();
    expect(reads.length).toBe(3);
  });

  it("names an Eagle board, a file that is no Allegro board, and a damaged one, in plain words", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "board-"));
    const write = (name: string, bytes: Buffer | string) => {
      writeFileSync(path.join(dir, name), bytes);
      return path.join(dir, name);
    };
    const eagleXml = write(
      "x.brd",
      `<?xml version="1.0"?>\n<!DOCTYPE eagle SYSTEM "eagle.dtd">\n<eagle version="9.6.2"><drawing><board>${" ".repeat(9000)}</board></drawing></eagle>`
    );
    const eagleBinary = write(
      "b.brd",
      Buffer.concat([Buffer.from([0x10, 0x80, 0x6a, 0]), Buffer.alloc(9000)])
    );
    const other = write("o.brd", "PCB layout from another tool\n".repeat(400));
    const damaged = write("d.brd", readFileSync(SMALL).subarray(0, 100_000));
    for (const [file, name] of [
      [eagleXml, "x.brd"],
      [eagleBinary, "b.brd"],
    ])
      expect(await loadBoard(file, nodeFileReader)).toBe(
        `'${name}' is an Eagle board, not a Cadence Allegro board. Universal Netlist reads Allegro .brd files; export the Eagle board to KiCad or IPC-2581 to read it here.`
      );
    expect(await loadBoard(other, nodeFileReader)).toBe(
      "'o.brd' is not a Cadence Allegro board: it does not begin as an Allegro database does."
    );
    expect(await loadBoard(damaged, nodeFileReader)).toBe(
      "'d.brd' could not be read as a Cadence Allegro board: it is incomplete or damaged, or written in a way this reader does not know. Open it in Allegro and save it again, or get a fresh copy of the file."
    );
  });

  it("reads a board cut short inside its attachments, and says so", async () => {
    const source = readFileSync(SMALL);
    const file = path.join(mkdtempSync(path.join(tmpdir(), "board-")), "cut.brd");
    // the attachments of this board take its last 2,916 bytes; cut inside them
    writeFileSync(file, source.subarray(0, source.length - 1000));
    const cut = await loadBoard(file, nodeFileReader);
    const whole = await loadBoard(SMALL, nodeFileReader);
    if (typeof cut === "string" || typeof whole === "string") throw new Error("not loaded");
    expect(cut.note).toMatch(
      /^'cut\.brd' is cut short: it is 1000 bytes shorter than its header says, and ends inside the attachments after its board records\./
    );
    expect(whole.note).toBeUndefined();
    expect(Object.keys(cut.board.components)).toEqual(Object.keys(whole.board.components));

    // the count is what is missing however far into the attachments the cut lands, and a cut
    // on the boundary between two attachments, which leaves the chain closed, is seen too
    const info = readBrdInfo(source);
    if (typeof info === "string") throw new Error(info);
    const before = readAttachments(source, info.streamEnd, info.layout).at(-2)!;
    const boundary = before.payload + ((before.bytes + 3) & ~3);
    for (const length of [source.length - 2500, boundary]) {
      writeFileSync(file, source.subarray(0, length));
      const short = await loadBoard(file, nodeFileReader);
      if (typeof short === "string") throw new Error(short);
      expect(short.note, String(length)).toContain(
        `is ${source.length - length} bytes shorter than its header says`
      );
    }
  });

  it("answers a cached board while a concurrent call parses another", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "board-"));
    const kicad = path.join(dir, "a.kicad_pcb");
    writeFileSync(kicad, `(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal)) (net 1 "A"))`);
    writeFileSync(path.join(dir, "a.kicad_pro"), "{}");
    const first = await loadBoard(kicad, nodeFileReader);
    // the cached board's sibling read waits while the other board is parsed
    const slow = {
      ...nodeFileReader,
      readFile: async (p: string) => {
        if (p.endsWith(".kicad_pro")) await new Promise((r) => setTimeout(r, 300));
        return nodeFileReader.readFile(p);
      },
    };
    const [again] = await Promise.all([loadBoard(kicad, slow), loadBoard(SMALL, nodeFileReader)]);
    expect(again).toBe(first);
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
