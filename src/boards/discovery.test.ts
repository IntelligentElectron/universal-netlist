import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { nodeFileReader, type FileReader } from "../parsers/context.js";
import { serviceContextFromEnvironment } from "../service/context.js";
import { listBoards } from "../service/tools/list-boards.js";
import { discoverBoards } from "./discovery.js";
import type { ListBoardsResult } from "./types.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../test/fixtures");
const CADENCE = path.join(FIXTURES, "cadence");
const ALTIUM = path.join(FIXTURES, "altium/Altium-STM32-PCB");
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
  copyFileSync(path.join(ALTIUM, "STM32_PCB_Design.PcbDoc"), path.join(dir, "board.PcbDoc"));
  // a compound file that holds no board, and a board saved as text
  copyFileSync(path.join(ALTIUM, "STM32_PCB_Design.SchDoc"), path.join(dir, "sheet.PcbDoc"));
  writeFileSync(path.join(dir, "text.PcbDoc"), "|RECORD=Board|FILENAME=text.PcbDoc\r\n");
  mkdirSync(path.join(dir, "node_modules"));
  writeFileSync(path.join(dir, "node_modules", "dep.brd"), allegro);
  return dir;
};

describe("list_boards", () => {
  it("lists the Allegro, IPC-2581 and Altium boards and skips files no board tool reads", async () => {
    const dir = sample();
    const result = (await list(dir)) as ListBoardsResult;
    expect(result.root).toBe(dir);
    expect(result.boards).toEqual([
      { name: "board", path: path.join(dir, "board.PcbDoc"), format: "Altium Designer" },
      { name: "main", path: path.join(dir, "fab", "main.xml"), format: "IPC-2581" },
      { name: "main", path: path.join(dir, "main.brd"), format: "Cadence Allegro" },
    ]);
  });

  it("lists a board linked into a folder, and skips a link to nothing", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "boards-"));
    // a committed fixture board, so the test runs where the IPC-2581 downloads are absent
    const target = path.join(
      FIXTURES,
      "cadence/LAUNCHXL-CC1310/doc/hardware/cc1310/cc1310emk/swrc315_design_files/Cadence/CC13xxEM_5XD_7793_4L.brd"
    );
    const board = path.join(dir, "linked.brd");
    symlinkSync(target, board);
    symlinkSync(path.join(dir, "nowhere.brd"), path.join(dir, "dangling.brd"));
    const found = await discoverBoards(nodeFileReader, dir);
    expect(found.map((b) => b.path)).toEqual([board]);
  });

  it("stops at max_depth, filters by pattern and pages", async () => {
    const dir = sample();
    expect(((await list(dir, { maxDepth: 0 })) as ListBoardsResult).boards).toHaveLength(2);
    expect(((await list(dir, { pattern: "^nope" })) as ListBoardsResult).boards).toEqual([]);
    const second = (await listBoards(
      { searchPath: dir, maxResults: 1, offset: 2 },
      context
    )) as ListBoardsResult;
    expect(second.boards.map((b) => b.format)).toEqual(["Cadence Allegro"]);
    // a page that leaves boards out says where the next one starts; the last page says nothing
    const all = ((await list(dir)) as ListBoardsResult).boards;
    const first = (await listBoards(
      { searchPath: dir, maxResults: 1 },
      context
    )) as ListBoardsResult;
    expect(first.nextOffset).toBe(1);
    expect(first.notes?.[0]).toContain(`boards shows entries 1-1 of ${all.length}.`);
    const last = (await listBoards(
      { searchPath: dir, maxResults: 1, offset: all.length - 1 },
      context
    )) as ListBoardsResult;
    expect(last.nextOffset).toBeUndefined();
    expect((await list(dir)) as ListBoardsResult).not.toHaveProperty("notes");
  });

  it("finds every Allegro and Altium board among the fixtures", async () => {
    const formats = async (dir: string) => {
      const result = await listBoards({ searchPath: dir, maxResults: 500 }, context);
      return (result as ListBoardsResult).boards.map((b) => b.format);
    };
    // one of the Cadence designs ships an Altium board beside its Allegro one
    const cadence = await formats(CADENCE);
    expect(cadence.filter((f) => f === "Cadence Allegro")).toHaveLength(12);
    expect(cadence.filter((f) => f === "Altium Designer")).toHaveLength(1);
    // every binary PcbDoc of the fixtures; the two saved as text are left out
    const all = await formats(FIXTURES);
    expect(all.filter((f) => f === "Altium Designer")).toHaveLength(19);
  });

  it("finds every KiCad board among the fixtures, and leaves out a file that is not a board", async () => {
    const kicad = path.join(FIXTURES, "kicad");
    const result = (await listBoards(
      { searchPath: kicad, maxResults: 500 },
      context
    )) as ListBoardsResult;
    expect(result.boards.map((b) => b.format)).toEqual(Array(14).fill("KiCad"));

    const dir = mkdtempSync(path.join(tmpdir(), "boards-"));
    writeFileSync(
      path.join(dir, "pointer.kicad_pcb"),
      "version https://git-lfs.github.com/spec/v1\n"
    );
    writeFileSync(path.join(dir, "spaced.kicad_pcb"), "(\r\n  kicad_pcb\r\n  (version 4))");
    expect(((await list(dir)) as ListBoardsResult).boards.map((b) => b.name)).toEqual(["spaced"]);
  });

  it("lists an ODB++ job once per path: its folder, or its archive, and nothing inside a job", async () => {
    const odb = path.join(FIXTURES, "odbpp");
    const result = (await listBoards(
      { searchPath: odb, maxResults: 500 },
      context
    )) as ListBoardsResult;
    const jobs = result.boards.filter((b) => b.format === "ODB++");
    expect(jobs.map((b) => path.relative(odb, b.path)).sort()).toEqual([
      "allegro-parallella-meta-carrier/meta_carrier_odb_rev1.zip",
      "allegro-pc069c/pc069c_toplevel_25.tgz",
      "altium-amds-daisy-chain/odb",
      "altium-infinity-esc/ESC.tgz",
      "altium-infinity-esc/odb",
      "altium-infinity-esc/odb.zip",
      "altium-nfc-wisp/odb",
      "diptrace-drv2667/drv2667",
      "flux-derek-cluster-controller/derek-cluster-controller-v2.zip",
      "fusion-koshiro-esc/esc_v311.zip",
      "kicad-ir-thermometer/IR_Thermometer-odb.tgz",
      "kicad-wafer-space-cob-mezzanine/1x1-mezzanine-odb.zip",
      "xpedition-hw-0004-nixie/HW-0004_B.tgz",
    ]);
    // a folder job takes its folder's name, an archive its file's name without the extension
    expect(jobs.find((b) => b.path.endsWith("drv2667"))?.name).toBe("drv2667");
    expect(jobs.find((b) => b.path.endsWith("ESC.tgz"))?.name).toBe("ESC");
    // the board files beside the jobs are listed as before
    expect(result.boards.filter((b) => b.format !== "ODB++").length).toBe(5);

    // a job passed as the folder to search is that one board
    const one = (await list(path.join(odb, "altium-nfc-wisp/odb"))) as ListBoardsResult;
    expect(one.boards.map((b) => [b.name, b.format])).toEqual([["odb", "ODB++"]]);

    // an archive of something else is not listed
    const zips = (await listBoards(
      { searchPath: path.join(CADENCE, "LAUNCHXL-CC1310"), maxResults: 500 },
      context
    )) as ListBoardsResult;
    expect(zips.boards.filter((b) => b.format === "ODB++")).toEqual([]);
  });

  it("judges a zip archive by its first four bytes and its last ones, never its files", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "zips-"));
    // a 20 MB zip of one stored file that is no part of a job
    const name = Buffer.from("photos/holiday.raw");
    const size = 20 * 1024 * 1024;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(size, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(size, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(46 + name.length, 12);
    end.writeUInt32LE(30 + name.length + size, 16);
    writeFileSync(
      path.join(dir, "photos.zip"),
      Buffer.concat([local, name, Buffer.alloc(size), central, name, end])
    );
    const job = path.join(
      FIXTURES,
      "odbpp",
      "allegro-parallella-meta-carrier",
      "meta_carrier_odb_rev1.zip"
    );
    copyFileSync(job, path.join(dir, "job.zip"));

    const read: Record<string, number> = {};
    const count = (file: string, bytes: Uint8Array) => {
      read[path.basename(file)] = (read[path.basename(file)] ?? 0) + bytes.length;
      return bytes;
    };
    const files: FileReader = {
      ...nodeFileReader,
      readFile: async (file) => count(file, await nodeFileReader.readFile(file)),
      readPrefix: async (file, n) => count(file, await nodeFileReader.readPrefix!(file, n)),
      readSuffix: async (file, n) => count(file, await nodeFileReader.readSuffix!(file, n)),
    };
    const boards = await discoverBoards(files, dir);
    expect(boards.map((b) => [path.basename(b.path), b.format])).toEqual([["job.zip", "ODB++"]]);
    // four bytes from the start and at most 64 KiB from the end, of 20 MB and of 2.8 MB
    expect(read["photos.zip"]).toBe(4 + 64 * 1024);
    expect(read["job.zip"]).toBe(4 + 64 * 1024);
  });

  it("names a directory it cannot search and an invalid pattern", async () => {
    expect(await list("/no/such/dir")).toEqual({
      error: "Folder not found: '/no/such/dir'.",
    });
    expect(await list(CADENCE, { pattern: "(" })).toHaveProperty("error");
  });
});
