import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  queryRules as queryRulesIn,
  type BoardRulesOverview,
  type BoardRulesSection,
} from "./board-rules.js";
import { groupCmArchives, parseCmObjects, scanZipMembers } from "../../boards/cadence-cm.js";
import { readBrdConstraints, readBrdInfo, type BrdInfo } from "../../boards/allegro/brd.js";
import { walkBrdBlocks } from "../../boards/allegro/blocks.js";
import { isErrorResult } from "../../types.js";
import type { ConstraintObject } from "../../boards/types.js";
import { ipc2581Note } from "../../boards/load.js";
import { ipc2581Sample } from "../../../test/helpers/ipc2581-sample.js";
import { serviceContextFromEnvironment } from "../context.js";

const context = serviceContextFromEnvironment();
const queryConstraints = (file: string, section?: string, page = { maxResults: 50, offset: 0 }) =>
  queryRulesIn(file, section, page, context);
/** The binary constraint sections of a board, as its reader returns them. */
const binarySections = (buf: Buffer) =>
  readBrdConstraints(buf, readBrdInfo(buf) as BrdInfo) as Record<string, ConstraintObject[]>;
/** The objects of one section of a board's embedded Constraint Manager archives. */
const archiveSection = (buf: Buffer, name: string) =>
  parseCmObjects(
    groupCmArchives(scanZipMembers(buf))
      .find((a) => a.objects.has(name))!
      .objects.get(name)!
  );

let tmpDir: string;

beforeAll(async () => {
  tmpDir = path.join(os.tmpdir(), `board-test-${Date.now()}`);
  await mkdir(tmpDir, { recursive: true });
});

afterAll(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe("get_board_rules file checks", () => {
  it("returns error for non-existent file", async () => {
    const result = await queryConstraints("/no/such/board.brd");
    expect(isErrorResult(result)).toBe(true);
    if (isErrorResult(result)) {
      expect(result.error).toContain("File not found");
    }
  });

  it("returns error for a file that is not a board", async () => {
    const txtPath = path.join(tmpDir, "wrong.txt");
    await writeFile(txtPath, "x", "utf-8");
    expect(await queryConstraints(txtPath)).toEqual({
      error:
        "'wrong.txt' is not a board file: a board is an Allegro .brd, an IPC-2581 .xml, an Altium .PcbDoc, a KiCad .kicad_pcb, a Universal Board .board.json, or an ODB++ job as a folder or a .zip, .tgz or .tar archive.",
    });
  });

  it("names a folder that holds no ODB++ job as the other board tools do", async () => {
    expect(await queryConstraints(tmpDir)).toEqual({
      error: `'${tmpDir}' is a folder that holds no ODB++ job: a job's folder is the one that holds 'matrix/matrix'. Pass that folder, or a board file.`,
    });
  });

  it("names a folder that holds no ODB++ job as the other board tools do", async () => {
    expect(await queryConstraints(tmpDir)).toEqual({
      error: `'${tmpDir}' is a folder that holds no ODB++ job: a job's folder is the one that holds 'matrix/matrix'. Pass that folder, or a board file.`,
    });
  });

  it("refuses exported rules files and asks for the board", async () => {
    for (const name of ["rules.tcfx", "rules.dcf"]) {
      const file = path.join(tmpDir, name);
      await writeFile(file, "x", "utf-8");
      expect(await queryConstraints(file)).toEqual({
        error: `'${name}' is a rules file exported from a board; exported rules files are not read. Pass the board the rules came from.`,
      });
    }
  });
});

// =============================================================================
// Allegro .brd (synthetic files)
// =============================================================================

/** Zip local-file entries, stored (method 0); the reader does not check CRCs. */
const zipEntries = (entries: Array<[string, string]>): Buffer =>
  Buffer.concat(
    entries.flatMap(([name, text]) => {
      const data = Buffer.from(text, "utf8");
      const h = Buffer.alloc(30);
      h.writeUInt32LE(0x04034b50, 0);
      h.writeUInt16LE(20, 4);
      h.writeUInt32LE(data.length, 18);
      h.writeUInt32LE(data.length, 22);
      h.writeUInt16LE(name.length, 26);
      return [h, Buffer.from(name, "latin1"), data];
    })
  );

const CM_DESIGN = [
  '<root><o N="board"><a N="PHYSICAL_CONSTRAINT_SET"><v V="@lib.lib(view):\\DEFAULT\\"/><o>2</o></a>',
  '<r K="39" N="@lib.lib(view):\\DEFAULT\\"/><xs><g><t>Conductor</t></g><c S="0 " P="PRIMARY" T="0" B="2">',
  '<o T="1"><a N="CDS_LAYER_NAME"><v V="TOP"/><o>1</o></a><a N="CDS_LAYER_FUNCTION"><v V="CONDUCTOR"/></a></o>',
  '<o T="2"><a N="CDS_LAYER_THICKNESS"><v V="0.05"/></a><a N="CDS_LAYER_FUNCTION"><v V="DIELECTRIC"/></a></o>',
  "</c></xs></o></root>",
].join("");
const CM_PHYSICAL =
  '<root><o N="@lib.lib(sch_1):\\DIFF90\\" A="DIFF90"><a N="MIN_LINE_WIDTH"><v V="0.1000:0.0600" G="0.0600:0.1000"/><o>1</o></a>' +
  '<a N="DIFFP_PRIMARY_GAP"><v G="0.0800:0.0800"/></a></o></root>';
const CM_ELECTRICAL =
  '<root><o N="ECS_A" T="T1"><a N="DIFFP_PHASE_TOL"><v V="5 ps"/></a><c K="24"><o N="ECS_A:MG_A">' +
  '<m K="25" N="ECS_A:U1.A1:U2.B1"/></o></c></o></root>';

const dcfArchive = (): Buffer =>
  zipEntries([
    ["FileType.txt", "Design"],
    [
      "Header.xml",
      '<root Name="board" Key="logical"><precision units="mm" numberOfDecimalPlaces="4"/></root>',
    ],
    ["objects/Design.xml", CM_DESIGN],
    ["objects/PhysicalCSet.xml", CM_PHYSICAL],
    ["objects/ElectricalCSet.xml", CM_ELECTRICAL],
    ["objects/Gate.xml", '<root><o N="U1"/></root>'],
  ]);

/** A minimal Allegro 17.2 board: header, string table, object blocks, then an embedded archive. */
const syntheticBrd = (): Buffer => {
  const strings = [
    "DEFAULT",
    "DIFF90",
    "NET_P",
    "NET_N",
    "CLS_A",
    "DP_A",
    "ECS_A",
    "VIA_A",
    "AIR",
    "COPPER",
    "FR-4",
  ];
  const header = Buffer.alloc(0x1200);
  header.writeUInt32LE(0x00140400, 0);
  for (let list = 0; list < 23; list++) header.writeUInt32LE(0x65 + list, 0x3c + 8 * list); // tails
  header.writeUInt32LE(0x100, 0x3c + 8 * 5 + 4); // nets
  header.writeUInt32LE(0x200, 0x3c + 8 * 12 + 4); // constraint sets
  header.writeUInt32LE(0x400, 0x3c + 8 * 15 + 4); // tables
  header.writeUInt8(3, 0x180); // millimeters
  header.writeUInt32LE(strings.length, 0x194);
  header.writeUInt32LE(10000, 0x26c); // units per mm

  const strTable = Buffer.concat(
    strings.map((s, i) => {
      const b = Buffer.alloc(4 + ((s.length + 1 + 3) & ~3));
      b.writeUInt32LE(i + 1, 0);
      b.write(s, 4, "latin1");
      return b;
    })
  );
  const words = (...ws: number[]) => {
    const b = Buffer.alloc(4 * ws.length);
    ws.forEach((v, i) => b.writeUInt32LE(v >>> 0, 4 * i));
    return b;
  };
  const text = (s: string, bytes: number) => {
    const b = Buffer.alloc(bytes);
    b.write(s, 0, "latin1");
    return b;
  };
  const record = (width: number, gap: number, allowed: number) => {
    const r = new Array(14).fill(0);
    r[1] = width;
    r[6] = allowed;
    r[7] = gap;
    return words(...r);
  };
  // 108-byte cross-section record; doubles as two words, high word first
  const layerRecord = (index: number, type: number, thickness: number, dk: number, df: number) => {
    const r = Buffer.alloc(108);
    r.writeUInt32LE(index, 8);
    r.writeUInt32LE(type, 24);
    r.writeUInt32LE([9, 10, 11][type], 40); // material: AIR, COPPER, FR-4
    const dbl = (off: number, v: number) => {
      const d = Buffer.alloc(8);
      d.writeDoubleBE(v, 0);
      r.writeUInt32LE(d.readUInt32BE(0), off);
      r.writeUInt32LE(d.readUInt32BE(4), off + 4);
    };
    dbl(60, thickness);
    dbl(84, dk);
    dbl(92, df);
    return r;
  };
  const LT_NETS = 0x6a,
    LT_SETS = 0x71,
    LT_TABLES = 0x74;
  const blocks = [
    words(0x1b, 0x100, 0x101, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
    words(0x1b, 0x101, LT_NETS, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
    words(0x1d, 0x200, 0x201, 2, 0, 1 | (2 << 16)), // 1 via slot, 2 layers
    record(1000, 1270, 1),
    record(600, 1000, 0),
    words(0),
    text("VIA_A", 252),
    words(0),
    words(0x1e, 0x201, LT_SETS, 7, 0, 0, 0),
    words(0x3 | (0x6f << 16), 0x300, 0x201, 0x201, 0x68 | (8 << 16), 0),
    text("5 ps", 8),
    words(0x3 | (0x7c << 16), 0x301, 0x300, 0x201, 0x66, 0, 60000),
    words(0x3 | (0x1a0 << 16), 0x302, 0x100, 0x100, 0x6a, 0, 2),
    words(0x3 | (0x78 << 16), 0x303, 0x201, 0x201, 0x64, 0, 5), // ratsnest schedule: TEMPLATE
    words(0x3 | (0x78 << 16), 0x304, 0x101, 0x101, 0x64, 0, 3), // a code with no known value
    words(0x3 | (0x268 << 16), 0x305, 0x400, 0x400, 0x66, 0, 500), // MVIA_TO_MVIA_SPACING
    words(0x3 | (0x1cf << 16), 0x306, 0x400, 0x400, 0x66, 0, 500), // unnamed spacing code
    words(0x2c | (0x15 << 16), 0x400, 0x401, LT_TABLES, 0, 0, 5, 0x500, 0, 0, 0),
    words(0x2c | (0x103 << 16), 0x401, LT_TABLES, LT_TABLES, 0, 0, 6, 0, 0, 0, 0),
    words(0x37, 0x500, 0x400, 0, 2, 2, 0, 0x100, 0x101), // member keys from word 7 up to g14.04
    Buffer.alloc(428 - 36),
    words(0x26, 0x600, 0, 0x100, 0x401, 0),
    words(0x26, 0x601, 0, 0x101, 0x401, 0),
    words(0x00100036, 0x700, 0, 0, 4, 3, 3, 0), // 3 layers in 4 slots
    ...[
      [1, 1, 0, 1, 0],
      [2, 2, 50e-6, 3.5, 0.02],
      [0, 0, 0, 1, 0],
    ].map(([index, type, thickness, dk, df]) => layerRecord(index, type, thickness, dk, df)),
    Buffer.alloc(108), // empty slot
  ];
  const archive = zipEntries([
    ["FileType.txt", "Attach"],
    ["Header.xml", "<root/>"],
    [
      "objects/SpacingCSet.xml",
      '<root><o N="DEFAULT"><a N="LINE_TO_LINE_SPACING"><v G="0.0500"/></a></o></root>',
    ],
  ]);
  // the archive rides in a 0x21 block: [21][size in bytes][key], padded to a word
  const padded = Buffer.concat([archive, Buffer.alloc(-archive.length & 3)]);
  const blob = words(0x21, 12 + padded.length, 0x800);
  // the header counts every block (18 here) and string; the blocks run to the end of the file
  header.writeUInt32LE(18 + strings.length, 0x14);
  return Buffer.concat([header, strTable, ...blocks, blob, padded]);
};

describe("a board's embedded Constraint Manager archive", () => {
  it("lists Constraint Manager sections and skips component data", () => {
    const [archive] = groupCmArchives(scanZipMembers(dcfArchive()));
    expect([...archive.objects.keys()].sort()).toEqual([
      "Design",
      "ElectricalCSet",
      "PhysicalCSet",
    ]);
    expect(archive.units).toBe("mm");
  });

  it("reads per-layer values, generic values and short names", () => {
    const diff = archiveSection(dcfArchive(), "PhysicalCSet")[0];
    expect(diff.name).toBe("DIFF90");
    expect(diff.attributes.MIN_LINE_WIDTH).toEqual({
      value: "0.1000:0.0600",
      generic: "0.0600:0.1000",
    });
    expect(diff.attributes.DIFFP_PRIMARY_GAP.value).toBe("0.0800:0.0800");
  });

  it("reads nested children, references and the cross-section", () => {
    const ecs = archiveSection(dcfArchive(), "ElectricalCSet")[0];
    expect(ecs.attributes.DIFFP_PHASE_TOL.value).toBe("5 ps");
    expect(ecs.children?.[0]).toMatchObject({ name: "ECS_A:MG_A", kind: "MatchGroup" });
    expect(ecs.children?.[0].members).toEqual([{ kind: "PinPair", name: "ECS_A:U1.A1:U2.B1" }]);

    const design = archiveSection(dcfArchive(), "Design")[0];
    expect(design.references).toEqual([{ kind: "PhysicalCSet", name: "DEFAULT" }]);

    const archive = groupCmArchives(scanZipMembers(dcfArchive()))[0];
    const parsed = parseCmObjects(archive.objects.get("Design")!)[0];
    expect(parsed.crossSection?.layers).toEqual([
      { type: "CONDUCTOR", attributes: { CDS_LAYER_NAME: "TOP", CDS_LAYER_FUNCTION: "CONDUCTOR" } },
      {
        type: "DIELECTRIC",
        attributes: { CDS_LAYER_THICKNESS: "0.05", CDS_LAYER_FUNCTION: "DIELECTRIC" },
      },
    ]);
    expect(parsed.crossSection?.bottomIndex).toBe(2);
  });
});

describe("the binary constraint sections of an Allegro .brd", () => {
  const section = async (name: string) => binarySections(syntheticBrd())[name];

  it("lists the binary sections beside the embedded archive", () => {
    expect(archiveSection(syntheticBrd(), "SpacingCSet").length).toBeGreaterThan(0);
    const binary = binarySections(syntheticBrd());
    expect(binary.BrdPhysicalCSet).toHaveLength(1);
    expect(Object.keys(binary)).toEqual(
      expect.arrayContaining(["BrdElectricalCSet", "BrdNetClass", "BrdDiffPair", "BrdNet"])
    );
  });

  it("decodes a physical constraint set per layer, with its via list", async () => {
    const [cset] = await section("BrdPhysicalCSet");
    expect(cset.name).toBe("DIFF90");
    expect(cset.attributes.MIN_LINE_WIDTH.value).toBe("0.1000:0.0600");
    expect(cset.attributes.DIFFP_PRIMARY_GAP.value).toBe("0.1270:0.1000");
    expect(cset.attributes.MAX_LINE_WIDTH.value).toBe("0.0000");
    expect(cset.attributes.VIA_LIST.value).toBe("VIA_A");
    expect(cset.attributes.ALLOW_ON_ETCH_SUBCLASS.value).toBe("TRUE:FALSE");
  });

  it("decodes fields of electrical sets and nets", async () => {
    const [ecs] = await section("BrdElectricalCSet");
    expect(ecs.attributes).toEqual({
      DIFFP_PHASE_TOL: { value: "5 ps" },
      DIFFP_UNCOUPLED_LENGTH: { value: "6.0000" },
      RATSNEST_SCHEDULE: { value: "TEMPLATE" },
    });
    const nets = await section("BrdNet");
    expect(nets).toEqual([
      {
        name: "NET_P",
        attributes: { PHYSICAL_CONSTRAINT_SET: { value: "DIFF90" } },
        references: [],
        members: [],
      },
      {
        name: "NET_N",
        attributes: { RATSNEST_SCHEDULE: { value: "3" } },
        references: [],
        members: [],
      },
    ]);
  });

  it("names spacing override codes and keeps unknown codes by number", async () => {
    const [cls] = await section("BrdNetClass");
    expect(cls.attributes).toEqual({
      MVIA_TO_MVIA_SPACING: { value: "0.0500" },
      FIELD_0x1cf: { value: "0.0500" },
    });
  });

  it("decodes the stackup in index order", async () => {
    const buf = syntheticBrd();
    const binary = readBrdConstraints(buf, readBrdInfo(buf) as BrdInfo) as Record<
      string,
      ConstraintObject[]
    >;
    const [stackup] = binary.BrdStackup;
    expect(stackup.crossSection?.layers.map((l) => l.type)).toEqual([
      "SURFACE",
      "CONDUCTOR",
      "DIELECTRIC",
    ]);
    expect(stackup.crossSection?.layers[2].attributes).toMatchObject({
      CDS_LAYER_MATERIAL: "FR-4",
      CDS_LAYER_THICKNESS: "0.05",
      CDS_LAYER_DIELECTRIC_CONSTANT: "3.5",
      CDS_LAYER_LOSS_TANGENT: "0.02",
    });
  });

  it("says why binary sections are missing, and still finds the embedded archive", () => {
    for (const [patch, reason] of [
      [(b: Buffer) => b.writeUInt32LE(0x00131500, 0), "16.6"],
      [(b: Buffer) => b.writeUInt8(9, 0x180), "units code 9"],
      [(b: Buffer) => b.writeUInt32LE(0, 0x26c), "zero units divisor"],
    ] as const) {
      const buf = syntheticBrd();
      patch(buf);
      const info = readBrdInfo(buf);
      const unread = typeof info === "string" ? info : readBrdConstraints(buf, info);
      expect(unread).toContain(reason);
      expect(groupCmArchives(scanZipMembers(buf)).flatMap((a) => [...a.objects.keys()])).toEqual([
        "SpacingCSet",
      ]);
    }
  });

  it("resolves members from member arrays and per-net links", async () => {
    const members = [
      { kind: "Net", name: "NET_P" },
      { kind: "Net", name: "NET_N" },
    ];
    expect((await section("BrdNetClass"))[0]).toMatchObject({ name: "CLS_A", members });
    expect((await section("BrdDiffPair"))[0]).toMatchObject({ name: "DP_A", members });
  });
});

// Public Allegro 17.4 board from the test-fixtures repo (Apache-2.0); skipped when absent
const PUBLIC_BRD = path.resolve(
  import.meta.dirname,
  "../../../test/fixtures/cadence/OSHW-Jetson-Series/reComputer Jetson carrier board/reComputer J401/Layout/reComputer J401_V1.0.brd"
);

describe.skipIf(!existsSync(PUBLIC_BRD))("a public Allegro 17.4 board", () => {
  it("reads binary and embedded sections", async () => {
    const buf = await readFile(PUBLIC_BRD);
    const binary = binarySections(buf);
    expect(binary.BrdPhysicalCSet).toHaveLength(4);
    expect(archiveSection(buf, "PhysicalCSet")).toHaveLength(4);
    expect(binary.BrdDiffPair).toHaveLength(101);
  });

  it("decodes physical sets per layer, matching the embedded XML", async () => {
    const buf = await readFile(PUBLIC_BRD);
    const binary = binarySections(buf).BrdPhysicalCSet;
    const xml = archiveSection(buf, "PhysicalCSet");
    expect(binary.map((o) => o.name).sort()).toEqual(xml.map((o) => o.name).sort());
    const set85 = binary.find((o) => o.name === "85")!;
    expect(set85.attributes.MIN_LINE_WIDTH.value).toBe("0.1041:0.1041:0.0787:0.0787:0.1041:0.1041");
    expect(set85.attributes.DIFFP_PRIMARY_GAP.value).toBe(
      "0.1016:0.1016:0.1067:0.1067:0.1016:0.1016"
    );
    // DEFAULT is 5 mil in the XML: width and min blind-via stagger
    const def = binary.find((o) => o.name === "DEFAULT")!;
    const defXml = xml.find((o) => o.name === "DEFAULT")!;
    expect(defXml.attributes.MIN_LINE_WIDTH.value).toBe("5.00");
    expect(def.attributes.MIN_LINE_WIDTH.value).toBe("0.1270");
    expect(def.attributes.MIN_BVIA_STAGGER.value).toBe("0.1270");
  });

  it("decodes a pair's minimum spacing as the embedded archive states it", async () => {
    const dune = path.resolve(
      import.meta.dirname,
      "../../../test/fixtures/cadence/dune-gps-interface-board/gps_interface_boardv49dc_downrev.brd"
    );
    const buf = await readFile(dune);
    const spacing = (sets: ConstraintObject[]) =>
      sets.map((o) => [o.name, o.attributes.DIFFP_MIN_SPACE.value]).sort();
    // the archive: 6.69 mil for each of its three kinds of layer; the board: the same, in millimetres
    expect(spacing(archiveSection(buf, "PhysicalCSet"))).toEqual([
      ["DEFAULT", "6.69:6.69:6.69"],
      ["PCS1", "6.69:6.69:6.69"],
    ]);
    expect(spacing(binarySections(buf).BrdPhysicalCSet)).toEqual([
      ["DEFAULT", "0.1699"],
      ["PCS1", "0.1699"],
    ]);
    expect((6.69 * 0.0254).toFixed(4)).toBe("0.1699");
  });

  it("decodes the neck values of every physical set as the embedded archive states them", async () => {
    const boards = [
      "BeagleBone-Black/ALLEGRO/BeagleBone Black_PCB_RevC_No Logo_210401.brd",
      "dune-gps-interface-board/gps_interface_boardv49dc_downrev.brd",
      "OSHW-Jetson-Series/reServer Jetson carrier board/reServer J2032/Layout/reServer J2032_V1.brd",
      path.relative(
        path.resolve(import.meta.dirname, "../../../test/fixtures/cadence"),
        PUBLIC_BRD
      ),
    ];
    const KEYS = ["MIN_NECK_WIDTH", "MAXIMUM_NECK_LENGTH", "DIFFP_NECK_GAP"];
    const seen = { sets: 0, values: 0, set: 0 };
    for (const board of boards) {
      const buf = await readFile(
        path.resolve(import.meta.dirname, "../../../test/fixtures/cadence", board)
      );
      const archive = archiveSection(buf, "PhysicalCSet");
      for (const set of binarySections(buf).BrdPhysicalCSet) {
        const stated = archive.find((o) => o.name === set.name)!;
        seen.sets++;
        for (const key of KEYS) {
          // the archive: mils, one value per kind of layer; the board: millimetres, one per layer
          const mils = [...new Set(stated.attributes[key].value.split(":").map(Number))];
          const mm = [...new Set(set.attributes[key].value.split(":").map(Number))];
          expect(mm.length, `${board} ${set.name} ${key}`).toBe(mils.length);
          for (const v of mm)
            expect(
              mils.some((mil) => Math.abs(mil * 0.0254 - v) <= 0.0001),
              `${board} ${set.name} ${key} ${v}`
            ).toBe(true);
          seen.values++;
          if (mm.some((v) => v > 0)) seen.set++;
        }
      }
    }
    expect(seen).toEqual({ sets: 18, values: 54, set: 33 });
  });

  it("get_board_rules counts the sections and says what they leave out", async () => {
    expect(await queryConstraints(PUBLIC_BRD)).toEqual({
      sections: [
        { name: "defaults", count: 4 },
        { name: "netClasses", count: 1 },
        { name: "nets", count: 6 },
        { name: "diffPairs", count: 101 },
        { name: "matchGroups", count: 0 },
        { name: "netProperties", count: 38 },
      ],
      notes: [
        "The file also holds 3 references to spacing rule sets and 2 rule values of kinds this tool does not name, which the sections do not state. A spacing rule set is named in `properties`; its values are not read.",
      ],
    } satisfies BoardRulesOverview);
  });

  it("get_board_rules returns a section as the document states it", async () => {
    const defaults = (await queryConstraints(PUBLIC_BRD, "defaults")) as BoardRulesSection;
    expect(defaults).toMatchObject({
      section: "defaults",
      count: 4,
      entries: { minTrackWidth: 127, minNeckWidth: 127, viaPadstacks: ["VIA16D8"] },
    });
    const classes = (await queryConstraints(PUBLIC_BRD, "netClasses")) as BoardRulesSection;
    expect(classes.entries).toEqual({
      POE: {
        nets: ["POE_VC4", "POE_VC3", "POE_VC2", "POE_VC1"],
        properties: { SPACING_CONSTRAINT_SET: "25MIL" },
      },
    });
    const pairs = (await queryConstraints(PUBLIC_BRD, "diffPairs")) as BoardRulesSection;
    expect(pairs.count).toBe(101);
    expect(pairs.entries.USBSS2_TX_P).toMatchObject({
      positive: "USBSS2_TX_P",
      negative: "USBSS2_TX_N",
      minTrackWidth: { TOP: 106.7, LAY3: 83.8 },
    });
  });

  it("refuses a section name it does not have, listing the ones it has", async () => {
    expect(await queryConstraints(PUBLIC_BRD, "BrdNet")).toEqual({
      error:
        "No section 'BrdNet'. The sections are defaults, netClasses, nets, diffPairs, matchGroups, netProperties.",
    });
  });
});

const OLD_BRD = path.resolve(
  import.meta.dirname,
  "../../../test/fixtures/cadence/LAUNCHXL-CC1310/doc/hardware/cc1310/cc1310emk/swrc315_design_files/Cadence/CC13xxEM_5XD_7793_4L.brd"
);
describe.skipIf(!existsSync(OLD_BRD))("get_board_rules on a 16.6 board", () => {
  it("says the board's rules are not read", async () => {
    const r = (await queryConstraints(OLD_BRD)) as BoardRulesOverview;
    expect(r.sections.every((s) => s.count === 0)).toBe(true);
    expect(r.notes).toEqual([
      expect.stringMatching(/^The design rules of this board are not read/),
    ]);
  });

  it("says so on a section too, where an empty list would read as no rules", async () => {
    const r = (await queryConstraints(OLD_BRD, "netClasses")) as BoardRulesSection;
    expect(r).toMatchObject({ count: 0, entries: {} });
    expect(r.notes).toEqual([
      expect.stringMatching(/^The design rules of this board are not read/),
    ]);
  });
});

// A public Allegro 23.1 board whose bus of 111 nets fills one member container exactly
const FULL_CONTAINER_BRD = path.resolve(
  import.meta.dirname,
  "../../../test/fixtures/cadence/dune-gps-interface-board/gps_interface_boardv49dc_downrev.brd"
);

describe.skipIf(!existsSync(FULL_CONTAINER_BRD))("a group whose member container is full", () => {
  it("lists all 111 nets of the bus", async () => {
    const bus = binarySections(await readFile(FULL_CONTAINER_BRD)).BrdBus.find(
      (o) => o.name === "FMC[0..110]"
    )!;
    expect(bus.members).toHaveLength(111);
  });

  it("pages a long section and states its true count", async () => {
    const nets = (await queryConstraints(FULL_CONTAINER_BRD, "nets")) as BoardRulesSection;
    expect(nets.count).toBe(287);
    expect(Object.keys(nets.entries)).toHaveLength(50);
    expect(nets.notes).toEqual([
      "nets shows entries 1-50 of 287. Pass offset=50 for the next page.",
    ]);
    expect(nets.nextOffset).toBe(50);
    // the pages together are the section, each entry once
    const seen = new Set(Object.keys(nets.entries));
    for (let offset = 50; offset < 287; offset += 100) {
      const page = (await queryConstraints(FULL_CONTAINER_BRD, "nets", {
        maxResults: 100,
        offset,
      })) as BoardRulesSection;
      for (const name of Object.keys(page.entries)) seen.add(name);
      expect(page.nextOffset).toBe(offset + 100 < 287 ? offset + 100 : undefined);
    }
    expect(seen.size).toBe(287);
    const past = (await queryConstraints(FULL_CONTAINER_BRD, "nets", {
      maxResults: 50,
      offset: 300,
    })) as BoardRulesSection;
    expect(past).toMatchObject({ count: 287, entries: {} });
    expect(past.notes).toEqual(["nets has 287 entries, and offset 300 is past the last."]);
  });

  it("reads the member in the container's last slot from the container itself", async () => {
    // Each net member is also tied to its bus by a link record, which hides a missed slot.
    // This removes the link of the last slot's net, so only the container still names it.
    const buf = Buffer.from(await readFile(FULL_CONTAINER_BRD));
    const info = readBrdInfo(buf) as BrdInfo;
    const w = new Uint32Array(buf.buffer, buf.byteOffset, buf.length >>> 2);
    const blocks = walkBrdBlocks(w, info) as Exclude<ReturnType<typeof walkBrdBlocks>, string>;
    const type = (i: number) => w[i] & 0xff;
    const bus = blocks.starts.find(
      (i) =>
        type(i) === 0x2c && w[i] >>> 16 === 0x104 && info.strings.get(w[i + 6]) === "FMC[0..110]"
    )!;
    let full = blocks.byKey.get(w[bus + 7])!;
    while (w[full + 5] !== w[full + 4]) full = blocks.byKey.get(w[full + 3])!;
    const lastMember = w[full + 8 + w[full + 4] - 1];
    const links = blocks.starts.filter(
      (i) => type(i) === 0x26 && w[i + 3] === lastMember && w[i + 4] === w[bus + 1]
    );
    expect(links).toHaveLength(1);
    const members = () =>
      (readBrdConstraints(buf, info) as Record<string, ConstraintObject[]>).BrdBus.find(
        (o) => o.name === "FMC[0..110]"
      )!.members;
    expect(members()).toHaveLength(111);
    w[links[0] + 4] = 0;
    expect(members()).toHaveLength(111);
  });
});

describe("get_board_rules on IPC-2581 files", () => {
  it("states no rules, and says what the file holds in their place", async () => {
    const file = path.join(tmpDir, "sample.xml");
    await writeFile(file, ipc2581Sample(), "utf-8");
    const note =
      "The file describes the board as it is made and holds no design rule sets; the board's own design file has its spacing, width and net class rules. Of its 1 specification entry, the layers state the thickness, material and dielectric properties.";
    expect(await queryConstraints(file)).toEqual({
      sections: ["defaults", "netClasses", "nets", "diffPairs", "matchGroups", "netProperties"].map(
        (name) => ({ name, count: 0 })
      ),
      notes: [note],
    });
    expect(await queryConstraints(file, "netClasses")).toEqual({
      section: "netClasses",
      count: 0,
      entries: {},
      notes: [note],
    });
    expect(await queryConstraints(file, "Spec")).toEqual({
      error:
        "No section 'Spec'. The sections are defaults, netClasses, nets, diffPairs, matchGroups, netProperties.",
    });
  });

  it("says what the document leaves out of the file", () => {
    expect(
      ipc2581Note({
        figures: 2,
        undeclaredLayers: 0,
        negativeSets: 1,
        specs: 0,
        slots: 1,
        wholePlanes: 0,
        unnamedPlaneAreas: 0,
      })
    ).toBe(
      "The file describes the board as it is made and holds no design rule sets; the board's own design file has its spacing, width and net class rules. The file also holds 1 set of features drawn in the negative on a positive layer, 2 pads of a figure this tool does not state and 1 slot that no padstack states, which the document does not state."
    );
  });

  it("says how many pieces of a negative plane are under no net", () => {
    const note = ipc2581Note({
      figures: 0,
      undeclaredLayers: 0,
      negativeSets: 0,
      specs: 0,
      slots: 0,
      wholePlanes: 1,
      unnamedPlaneAreas: 1,
    });
    expect(note).toContain("1 piece is under no net, since holes of several nets reach it");
    expect(note).toContain("The copper of 1 plane could not be worked out");
  });

  it("refuses an XML file that is not IPC-2581", async () => {
    const file = path.join(tmpDir, "other.xml");
    await writeFile(file, "<eagle/>", "utf-8");
    expect(await queryConstraints(file)).toEqual({ error: "'other.xml' is not an IPC-2581 file" });
  });
});

describe("the rules a board holds and the answer leaves out", () => {
  const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures");
  const notes = async (file: string) => {
    const result = await queryConstraints(path.join(FIXTURES, file));
    if (isErrorResult(result)) throw new Error(result.error);
    return (result as BoardRulesOverview).notes!.join(" ");
  };

  it("names each Altium rule left out, and the class it names that the board does not have", async () => {
    const note = await notes("altium/fmc-dio-32chlvdsa/PCB-Layout/FMC_DIO_32ch_lvds_a.PcbDoc");
    expect(note).toContain(
      "2 rules of the kinds read cannot be stated: clearance rule 'Clearance_GNDP' (its scope is a query), clearance rule 'Poly' (its scope is a query)"
    );
    expect(note).toContain(
      "7 rules name only classes, nets or pairs the board does not have, and so govern nothing: matched length rule 'DDR_CLK' (net class DDR_CLK), length rule 'DDR_CLK_L' (net class DDR_CLK)"
    );
  }, 60_000);

  it("names each KiCad net class assigned to nets and defined nowhere", async () => {
    expect(await notes("kicad/kicad-make-test-project/test_project.kicad_pcb")).toContain(
      "1 net class is assigned to nets and defined nowhere, and is stated with members and no values: I2C."
    );
  });
});
