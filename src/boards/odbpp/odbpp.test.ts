/**
 * The ODB++ job container, read on every fixture job (docs/odbpp-format.md §2 to §7).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { nodeFileReader } from "../../parsers/context.js";
import { loadBoard } from "../load.js";
import type { UniversalBoard } from "../universal-board.js";
import { tarEntries, zipEntries } from "./archive.js";
import { readOdbDocument, readProfile, unitsOf } from "./document.js";
import { isOdbArchive, isOdbFolder, openOdbArchive, openOdbFolder, type OdbJob } from "./job.js";
import { unlzw } from "./lzw.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const ODB = path.join(ROOT, "test/fixtures/odbpp");
const DATA = path.join(ROOT, "test/odbpp");

const open = async (relative: string): Promise<OdbJob> => {
  const full = path.join(ODB, relative);
  if (await isOdbFolder(nodeFileReader, full)) return openOdbFolder(nodeFileReader, full);
  const form = relative.endsWith(".zip") ? ".zip" : ".tgz";
  const job = openOdbArchive(form, readFileSync(full), full);
  if (typeof job === "string") throw new Error(job);
  return job;
};

const load = async (full: string) => {
  const loaded = await loadBoard(full, nodeFileReader);
  if (typeof loaded === "string") throw new Error(loaded);
  return loaded;
};

/** The width and height of a board's outline, and its counts of layers by kind. */
const summary = (board: UniversalBoard) => {
  const outline = board.layers.filter((l) => l.type === "outline").map((l) => l.name);
  const points = outline.flatMap((name) =>
    (board.drawings?.[name] ?? []).flatMap((item) => ("points" in item ? item.points : []))
  );
  const span = (axis: 0 | 1) => {
    const values = points.map((p) => p[axis]);
    return Math.round(Math.max(...values) - Math.min(...values));
  };
  const count = (type: string) => board.layers.filter((l) => l.type === type).length;
  return {
    width: span(0),
    height: span(1),
    copper: count("copper"),
    planes: board.layers.filter((l) => l.plane).length,
    negative: board.layers.filter((l) => l.negative).length,
  };
};

describe("a file stored compressed", () => {
  it.each(["matrix", "clear"])("decodes what compress wrote for '%s'", (name) => {
    const plain = unlzw(readFileSync(path.join(DATA, `${name}.Z`)));
    expect(typeof plain).not.toBe("string");
    expect(Buffer.from(plain as Uint8Array).equals(readFileSync(path.join(DATA, name)))).toBe(true);
  });

  it("refuses bytes that are not compress output, and a stream cut inside a code table", () => {
    expect(unlzw(Buffer.from("plain text"))).toBe("it does not begin as a compressed file");
    expect(unlzw(Buffer.from([0x1f, 0x9d, 0x90, 0xff, 0xff, 0xff]))).toBe("it is damaged");
  });

  it("reads a job whose files are each a zip of one file under a .Z name", async () => {
    const job = await open("diptrace-drv2667/drv2667");
    expect(job.names).toContain("steps/pcb/eda/data");
    expect(await job.text("steps/pcb/eda/data")).toMatch(/^#\r\n#DipTrace 3\.0\.0\.2/);
  });
});

describe("a job as a folder, a zip and a tgz", () => {
  it("holds the same files with the same text in all three forms", async () => {
    const [folder, zip, tgz] = await Promise.all(
      ["odb", "odb.zip", "ESC.tgz"].map((name) => open(`altium-infinity-esc/${name}`))
    );
    expect(folder.names.length).toBe(51);
    expect([...zip.names].sort()).toEqual([...folder.names].sort());
    expect([...tgz.names].sort()).toEqual([...folder.names].sort());
    for (const name of folder.names) expect(await tgz.text(name)).toBe(await folder.text(name));
    for (const name of folder.names) expect(await zip.text(name)).toBe(await folder.text(name));
  });

  it("finds the job at the top of an archive and one folder down", async () => {
    const top = await open("kicad-wafer-space-cob-mezzanine/1x1-mezzanine-odb.zip");
    const down = await open("allegro-pc069c/pc069c_toplevel_25.tgz");
    for (const job of [top, down]) expect(job.names).toContain("matrix/matrix");
  });

  it("knows a tgz for a job from its first bytes, and a zip from the whole file", () => {
    const tgz = readFileSync(path.join(ODB, "allegro-pc069c/pc069c_toplevel_25.tgz"));
    expect(tgz.length).toBeGreaterThan(64 * 1024);
    expect(isOdbArchive(".tgz", tgz.subarray(0, 64 * 1024), false)).toBe(true);
    const zip = readFileSync(path.join(ODB, "fusion-koshiro-esc/esc_v311.zip"));
    expect(isOdbArchive(".zip", zip.subarray(0, 64 * 1024), false)).toBeUndefined();
    expect(isOdbArchive(".zip", zip, true)).toBe(true);
  });

  it("says no to an archive of something else once it has seen enough of it", () => {
    const header = (name: string) => {
      const block = Buffer.alloc(512);
      block.write(name);
      block.write("0000000\0", 124);
      block.write("0", 156);
      return block;
    };
    const tar = Buffer.concat(Array.from({ length: 60 }, (_, i) => header(`photos/${i}.jpg`)));
    expect(isOdbArchive(".tar", tar, false)).toBe(false);
    expect(isOdbArchive(".tgz", gzipSync(tar), true)).toBe(false);
    // too little to tell: the caller reads more
    expect(isOdbArchive(".tar", tar.subarray(0, 512 * 3), false)).toBeUndefined();
    expect(isOdbArchive(".tgz", Buffer.from("not gzip"), true)).toBe(false);
  });

  it("takes no bytes after a tar header of a folder, whatever size the header states", () => {
    const tar = readFileSync(path.join(ODB, "altium-infinity-esc/ESC.tgz"));
    const job = openOdbArchive(".tgz", tar, "ESC.tgz");
    expect(typeof job).not.toBe("string");
    expect((job as OdbJob).names.length).toBe(51);
  });

  it("answers in plain words for an archive that is no job or is cut short", async () => {
    const zip = readFileSync(path.join(ODB, "fusion-koshiro-esc/esc_v311.zip"));
    expect(openOdbArchive(".zip", zip.subarray(0, zip.length - 400), "cut.zip")).toBe(
      "'cut.zip' could not be read as a zip archive: its list of files is missing: the archive is cut short"
    );
    expect(openOdbArchive(".zip", Buffer.from("hello"), "x.zip")).toBe(
      "'x.zip' is not a zip archive"
    );
    expect(openOdbArchive(".tgz", Buffer.from("hello"), "x.tgz")).toBe(
      "'x.tgz' is not a gzip archive"
    );
    expect(openOdbArchive(".tar", Buffer.alloc(1024), "x.tar")).toBe(
      "'x.tar' holds no ODB++ job: no file 'matrix/matrix' is in the archive"
    );
    expect(typeof zipEntries(zip)).not.toBe("string");
    expect(tarEntries(Buffer.alloc(1024)).ended).toBe(true);
  });
});

describe("units and the profile", () => {
  it("reads the units a file states, and inches where it states none", () => {
    expect(unitsOf("UNITS=MM\nID=6\n")).toBe(1000);
    expect(unitsOf("#\n#Units\n#\nUNITS=INCH\n")).toBe(25400);
    expect(unitsOf("#\nU MM\n")).toBe(1000);
    expect(unitsOf("#\nU IN\n")).toBe(25400);
    expect(unitsOf("#\n#Layer features\n#\nS P 0\n")).toBe(25400);
  });

  it("states an island as an area, a hole as its void, and a closing arc on the first point", () => {
    const areas = readProfile(
      [
        "UNITS=MM",
        "S P 0;;ID=7",
        "OB 0 0 I",
        "OS 10 0",
        "OS 10 5",
        "OC 0 5 5 5 N",
        "OS 0 0",
        "OE",
        "OB 2 2 H",
        "OS 3 2",
        "OS 3 3",
        "OC 2 2 2.5 2.5 Y",
        "OE",
        "SE",
      ].join("\n")
    );
    expect(areas).toEqual([
      {
        points: [
          [0, 0],
          [10000, 0],
          [10000, 5000],
          [0, 5000, 5000, 5000, "ccw"],
        ],
        voids: [
          [
            [2000, 2000, 2500, 2500, "cw"],
            [3000, 2000],
            [3000, 3000],
          ],
        ],
      },
    ]);
  });
});

/**
 * Each job against the reader of the board file it was written from, where the fixture
 * has one: the outline's size and the copper layers are the same board read two ways.
 */
describe("a job and its source board", () => {
  const pairs: [string, string, object][] = [
    // no units stated anywhere in the job: inches
    [
      "odbpp/altium-infinity-esc/odb",
      "odbpp/altium-infinity-esc/ESC.PcbDoc",
      { width: 36703, height: 51562, copper: 4, planes: 2, negative: 2 },
    ],
    [
      "odbpp/altium-amds-daisy-chain/odb",
      "odbpp/altium-amds-daisy-chain/pcb-daisy-chain.PcbDoc",
      { width: 54991, height: 71120, copper: 4, planes: 0, negative: 0 },
    ],
    [
      "odbpp/allegro-pc069c/pc069c_toplevel_25.tgz",
      "odbpp/allegro-pc069c/pc069c_toplevel_25.brd",
      { width: 76500, height: 69000, copper: 6, planes: 2, negative: 0 },
    ],
    // version 7, `U MM`
    [
      "odbpp/allegro-parallella-meta-carrier/meta_carrier_odb_rev1.zip",
      "odbpp/allegro-parallella-meta-carrier/meta_carrier_lay_rev1.brd",
      { width: 90170, height: 95885, copper: 14, planes: 8, negative: 0 },
    ],
    [
      "odbpp/kicad-wafer-space-cob-mezzanine/1x1-mezzanine-odb.zip",
      "kicad/wafer-space-cob-mezzanine/1x1-mezzanine.kicad_pcb",
      { width: 14000, height: 16000, copper: 4, planes: 0, negative: 0 },
    ],
  ];
  it.each(pairs)("%s", async (job, source, expected) => {
    const [fromJob, fromSource] = await Promise.all(
      [job, source].map((file) => load(path.join(ROOT, "test/fixtures", file)))
    );
    expect(summary(fromJob.board)).toEqual(expected);
    expect(summary(fromSource.board)).toEqual(expected);
  });

  it("reads the same board from a job's folder, zip and tgz", async () => {
    const [folder, zip, tgz] = await Promise.all(
      ["odb", "odb.zip", "ESC.tgz"].map((name) => load(path.join(ODB, "altium-infinity-esc", name)))
    );
    expect(zip.board).toEqual(folder.board);
    expect(tgz.board).toEqual(folder.board);
    expect(folder.origin).toEqual({ type: "vendor", source: { vendor: "odbpp" } });
    expect(zip.origin).toEqual({ type: "vendor", source: { vendor: "odbpp", fileType: ".zip" } });
  });
});

describe("what a job states of itself", () => {
  const origins: [string, object][] = [
    [
      "altium-amds-daisy-chain/odb",
      { formatVersion: "8.1", producer: "Altium Designer 24.9.1.31" },
    ],
    [
      "allegro-parallella-meta-carrier/meta_carrier_odb_rev1.zip",
      // saved by a viewer, which is not the tool that wrote the board
      { fileType: ".zip", formatVersion: "7.0", producer: "Cadence Allegro extract file" },
    ],
    ["diptrace-drv2667/drv2667", { formatVersion: "7.8", producer: "DipTrace 3.0.0.2" }],
    [
      "xpedition-hw-0004-nixie/HW-0004_B.tgz",
      { fileType: ".tgz", formatVersion: "8.0", producer: "Xpedition Layout XENTP2504" },
    ],
    [
      "fusion-koshiro-esc/esc_v311.zip",
      { fileType: ".zip", formatVersion: "8.1", producer: "Autodesk Fusion Electronics" },
    ],
    [
      "flux-derek-cluster-controller/derek-cluster-controller-v2.zip",
      { fileType: ".zip", formatVersion: "8.1", producer: "flux.ai" },
    ],
    [
      "kicad-ir-thermometer/IR_Thermometer-odb.tgz",
      { fileType: ".tgz", formatVersion: "8.1", producer: "KiCad EDA 10.0.8" },
    ],
    ["altium-nfc-wisp/odb", {}],
  ];
  it.each(origins)("%s", async (job, source) => {
    const loaded = await load(path.join(ODB, job));
    expect(loaded.origin).toEqual({ type: "vendor", source: { vendor: "odbpp", ...source } });
    expect(loaded.rulesNote).toMatch(/holds no design rules/);
  });

  it("states the matrix as layers, top to bottom, with planes, polarity and sides", async () => {
    const { board } = await load(path.join(ODB, "altium-nfc-wisp/odb"));
    expect(board.layers.slice(0, 10)).toEqual([
      { name: "TOPOVERLAY", type: "silkscreen", opposite: "BOTTOMOVERLAY" },
      { name: "TOPPASTE", type: "paste", opposite: "BOTTOMPASTE" },
      { name: "TOPSOLDER", type: "soldermask", opposite: "BOTTOMSOLDER" },
      { name: "TOP", type: "copper", opposite: "BOTTOM" },
      { name: "PLANE1", type: "copper", plane: true, negative: true, opposite: "MID1" },
      { name: "MID1", type: "copper", opposite: "PLANE1" },
      { name: "BOTTOM", type: "copper", opposite: "TOP" },
      { name: "BOTTOMSOLDER", type: "soldermask", opposite: "TOPSOLDER" },
      { name: "BOTTOMPASTE", type: "paste", opposite: "TOPPASTE" },
      { name: "BOTTOMOVERLAY", type: "silkscreen", opposite: "TOPOVERLAY" },
    ]);
    expect(board.layers.at(-1)).toEqual({ name: "outline", type: "outline" });
    // the component, drill and rout rows are no layers of the document
    expect(board.layers.map((l) => l.name)).not.toContain("DRILL");
  });

  it("states core and prepreg, and the holes of a profile", async () => {
    const fusion = (await load(path.join(ODB, "fusion-koshiro-esc/esc_v311.zip"))).board;
    expect(
      fusion.layers.filter((l) => l.type === "dielectric").map((l) => l.dielectricType)
    ).toEqual(["prepreg", "prepreg", "prepreg", "core", "prepreg"]);
    const outline = fusion.drawings!.outline;
    expect(outline.length).toBe(1);
    expect("voids" in outline[0] && outline[0].voids?.length).toBe(4);
  });

  it("reads inches where the files say inches", async () => {
    // 0.6 inch square, and 3.937 by 1.378 inches
    expect(summary((await load(path.join(ODB, "diptrace-drv2667/drv2667"))).board)).toMatchObject({
      width: 15240,
      height: 15240,
    });
    expect(
      summary((await load(path.join(ODB, "xpedition-hw-0004-nixie/HW-0004_B.tgz"))).board)
    ).toMatchObject({ width: 100000, height: 35000 });
  });
});

/** A tar archive of text files, as `tar` writes one. */
const tarOf = (files: Record<string, string>): Buffer =>
  Buffer.concat([
    ...Object.entries(files).flatMap(([name, text]) => {
      const header = Buffer.alloc(512);
      header.write(name);
      header.write(Buffer.byteLength(text).toString(8).padStart(11, "0"), 124);
      header.write("0", 156);
      const body = Buffer.alloc(Math.ceil(Buffer.byteLength(text) / 512) * 512);
      body.write(text);
      return [header, body];
    }),
    Buffer.alloc(1024),
  ]);

const matrixOf = (...steps: string[]) =>
  steps.map((name, i) => `STEP {\n   COL=${i + 1}\n   NAME=${name}\n}\n`).join("") +
  "LAYER {\n   ROW=1\n   CONTEXT=BOARD\n   TYPE=SIGNAL\n   NAME=TOP\n   POLARITY=POSITIVE\n}\n";

const REPEAT = "X_DATUM=0\nSTEP-REPEAT {\n   NAME=PCB\n   X=0\n   Y=0\n   NX=2\n   NY=2\n}\n";

describe("a job with several steps, and an archive with several jobs", () => {
  const read = async (files: Record<string, string>) => {
    const job = openOdbArchive(".tar", tarOf(files), "job.tar");
    return typeof job === "string" ? job : readOdbDocument(job, "job.tar");
  };

  it("reads the board step and names the panel that repeats it", async () => {
    const document = await read({
      "job/matrix/matrix": matrixOf("PCB", "PANEL"),
      "job/steps/pcb/stephdr": "X_DATUM=0\n",
      "job/steps/pcb/profile": "UNITS=MM\nS P 0\nOB 0 0 I\nOS 10 0\nOS 10 10\nOS 0 0\nOE\nSE\n",
      "job/steps/panel/stephdr": REPEAT,
    });
    expect(document).toMatchObject({ step: "PCB", panels: ["PANEL"] });
  });

  it("refuses a job whose steps do not single out the board, and names them", async () => {
    expect(
      await read({
        "job/matrix/matrix": matrixOf("EDIT", "NET", "ORIG", "SET"),
        "job/steps/set/stephdr": REPEAT,
      })
    ).toBe(
      "'job.tar' is an ODB++ job with 3 steps that could each be the board (EDIT, NET, ORIG), and it does not say which one is. This tool reads a job that has one board step."
    );
    expect(await read({ "job/matrix/matrix": "LAYER {\n   ROW=1\n   NAME=TOP\n}\n" })).toBe(
      "'job.tar' is an ODB++ job with no step: it describes no board"
    );
  });

  it("refuses an archive that holds two jobs, and names their folders", async () => {
    expect(
      await read({
        "package/board/matrix/matrix": matrixOf("PCB"),
        "package/panel/matrix/matrix": matrixOf("PCB1", "PANEL"),
      })
    ).toBe(
      "'job.tar' holds 2 ODB++ jobs ('package/board', 'package/panel'), and a board is one job. Unpack the archive and pass the folder of the job to read."
    );
  });

  it("refuses an archive cut short, which would read as a board with files missing", () => {
    const tgz = readFileSync(path.join(ODB, "allegro-pc069c/pc069c_toplevel_25.tgz"));
    expect(openOdbArchive(".tgz", tgz.subarray(0, 64 * 1024), "cut.tgz")).toBe(
      "'cut.tgz' could not be unpacked: it is cut short or damaged"
    );
    const tar = gunzipSync(tgz);
    expect(openOdbArchive(".tar", tar.subarray(0, 64 * 1024 + 100), "cut.tar")).toBe(
      "'cut.tar' is cut short: the archive ends inside one of its files"
    );
    expect(typeof openOdbArchive(".tar", tar, "whole.tar")).not.toBe("string");
  });
});

describe("what is passed as a board", () => {
  it("refuses a folder that is no job, and says which folder a job's is", async () => {
    expect(await loadBoard(path.join(ODB, "altium-nfc-wisp"), nodeFileReader)).toMatch(
      /is a folder that holds no ODB\+\+ job: a job's folder is the one that holds 'matrix\/matrix'/
    );
    expect(await loadBoard(path.join(ODB, "altium-nfc-wisp/odb/steps"), nodeFileReader)).toMatch(
      /is a folder that holds no ODB\+\+ job/
    );
  });

  it("refuses a missing path as before", async () => {
    expect(await loadBoard(path.join(ODB, "nowhere.zip"), nodeFileReader)).toMatch(
      /^File not found/
    );
    expect(await loadBoard(path.join(ODB, "nowhere"), nodeFileReader)).toMatch(
      /is not a board file this loader reads/
    );
  });
});
