import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { IPC2581_NOTE, queryConstraints as queryConstraintsIn } from "./board-constraints.js";
import { groupCmArchives, parseCmObjects, scanZipMembers } from "../../boards/cadence-cm.js";
import { readBrdConstraints, readBrdInfo, type BrdInfo } from "../../boards/allegro/brd.js";
import { walkBrdBlocks } from "../../boards/allegro/blocks.js";
import { isErrorResult } from "../../types.js";
import type {
  ConstraintObject,
  ConstraintsOverviewResult,
  ConstraintsSectionResult,
} from "../../boards/types.js";
import { serviceContextFromEnvironment } from "../context.js";

const context = serviceContextFromEnvironment();
const queryConstraints = (file: string, section?: string) =>
  queryConstraintsIn(file, section, context);

let tmpDir: string;

beforeAll(async () => {
  tmpDir = path.join(os.tmpdir(), `board-test-${Date.now()}`);
  await mkdir(tmpDir, { recursive: true });
});

afterAll(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe("queryConstraints", () => {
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
      error: "Expected an Allegro .brd board or an IPC-2581 .xml file, got: 'wrong.txt'",
    });
  });

  it("refuses constraint files exported from Allegro and asks for the board", async () => {
    for (const name of ["rules.tcfx", "rules.dcf"]) {
      const file = path.join(tmpDir, name);
      await writeFile(file, "x", "utf-8");
      expect(await queryConstraints(file)).toEqual({
        error: `'${name}' is a constraint file exported from Allegro; exported constraint files are not read. Pass the .brd board the constraints came from.`,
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

describe("queryConstraints on a board's embedded Constraint Manager archive", () => {
  // A board whose header no family frames: the archive is still found, and only
  // the binary blocks go unread.
  let dcfPath: string;
  beforeAll(async () => {
    dcfPath = path.join(tmpDir, "archive-only.brd");
    await writeFile(dcfPath, dcfArchive());
  });

  it("lists Constraint Manager sections and skips component data", async () => {
    const result = (await queryConstraints(dcfPath)) as ConstraintsOverviewResult;
    expect(result.sections.map((s) => s.name).sort()).toEqual([
      "Design",
      "ElectricalCSet",
      "PhysicalCSet",
    ]);
    expect(result.sections[0].units).toBe("mm");
  });

  it("reads per-layer values, generic values and short names", async () => {
    const result = (await queryConstraints(dcfPath, "PhysicalCSet")) as ConstraintsSectionResult;
    const diff = result.objects[0];
    expect(diff.name).toBe("DIFF90");
    expect(diff.attributes.MIN_LINE_WIDTH).toEqual({
      value: "0.1000:0.0600",
      generic: "0.0600:0.1000",
    });
    expect(diff.attributes.DIFFP_PRIMARY_GAP.value).toBe("0.0800:0.0800");
  });

  it("reads nested children, references and the cross-section", async () => {
    const ecs = ((await queryConstraints(dcfPath, "ElectricalCSet")) as ConstraintsSectionResult)
      .objects[0];
    expect(ecs.attributes.DIFFP_PHASE_TOL.value).toBe("5 ps");
    expect(ecs.children?.[0]).toMatchObject({ name: "ECS_A:MG_A", kind: "MatchGroup" });
    expect(ecs.children?.[0].members).toEqual([{ kind: "PinPair", name: "ECS_A:U1.A1:U2.B1" }]);

    const design = ((await queryConstraints(dcfPath, "Design")) as ConstraintsSectionResult)
      .objects[0];
    expect(design.references).toEqual([{ kind: "PhysicalCSet", name: "DEFAULT" }]);
    // the cross-section is get_board_stackup's, so the constraints leave it out
    expect(design).not.toHaveProperty("crossSection");

    // the parser still reads it, for get_board_stackup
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

describe("queryConstraints on Allegro .brd", () => {
  let brdPath: string;
  const section = async (name: string) =>
    ((await queryConstraints(brdPath, name)) as ConstraintsSectionResult).objects;
  beforeAll(async () => {
    brdPath = path.join(tmpDir, "board.brd");
    await writeFile(brdPath, syntheticBrd());
  });

  it("lists embedded archive and binary sections", async () => {
    const result = (await queryConstraints(brdPath)) as ConstraintsOverviewResult;
    expect(result.allegroVersion).toBe("17.2");
    const byName = Object.fromEntries(result.sections.map((s) => [s.name, s]));
    expect(byName.SpacingCSet.source).toContain("Attach");
    expect(byName.BrdPhysicalCSet).toMatchObject({ objectCount: 1, source: "binary", units: "mm" });
    expect(Object.keys(byName)).toEqual(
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

  it("leaves the cross-section to get_board_stackup", async () => {
    const result = (await queryConstraints(brdPath)) as ConstraintsOverviewResult;
    expect(result.sections.map((s) => s.name)).not.toContain("BrdStackup");
    expect(await queryConstraints(brdPath, "BrdStackup")).toEqual({
      error: "Section 'BrdStackup' not found in file",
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

  it("keeps the embedded archives and says why binary sections are missing", async () => {
    for (const [patch, reason] of [
      [(b: Buffer) => b.writeUInt32LE(0x00131500, 0), "16.6"],
      [(b: Buffer) => b.writeUInt8(9, 0x180), "units code 9"],
      [(b: Buffer) => b.writeUInt32LE(0, 0x26c), "zero units divisor"],
    ] as const) {
      const buf = syntheticBrd();
      patch(buf);
      const file = path.join(tmpDir, "patched.brd");
      await writeFile(file, buf);
      const result = (await queryConstraints(file)) as ConstraintsOverviewResult;
      expect(result.note).toContain(reason);
      expect(result.sections.map((s) => s.name)).toEqual(["SpacingCSet"]);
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

describe.skipIf(!existsSync(PUBLIC_BRD))("queryConstraints on a public Allegro 17.4 board", () => {
  it("reads binary and embedded sections", async () => {
    const result = (await queryConstraints(PUBLIC_BRD)) as ConstraintsOverviewResult;
    expect(result.allegroVersion).toBe("17.4");
    const byName = Object.fromEntries(result.sections.map((s) => [s.name, s]));
    expect(byName.BrdPhysicalCSet).toMatchObject({ objectCount: 4, units: "mm" });
    expect(byName.PhysicalCSet).toMatchObject({ objectCount: 4, units: "mils" });
    expect(byName.BrdDiffPair.objectCount).toBe(101);
  });

  it("decodes physical sets per layer, matching the embedded XML", async () => {
    const binary = (
      (await queryConstraints(PUBLIC_BRD, "BrdPhysicalCSet")) as ConstraintsSectionResult
    ).objects;
    const xml = ((await queryConstraints(PUBLIC_BRD, "PhysicalCSet")) as ConstraintsSectionResult)
      .objects;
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
});

// A public Allegro 23.1 board whose bus of 111 nets fills one member container exactly
const FULL_CONTAINER_BRD = path.resolve(
  import.meta.dirname,
  "../../../test/fixtures/cadence/dune-gps-interface-board/gps_interface_boardv49dc_downrev.brd"
);

describe.skipIf(!existsSync(FULL_CONTAINER_BRD))("a group whose member container is full", () => {
  it("lists all 111 nets of the bus", async () => {
    const result = (await queryConstraints(
      FULL_CONTAINER_BRD,
      "BrdBus"
    )) as ConstraintsSectionResult;
    const bus = result.objects.find((o) => o.name === "FMC[0..110]")!;
    expect(bus.members).toHaveLength(111);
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

describe("queryConstraints on IPC-2581 files", () => {
  const IPC = path.resolve(import.meta.dirname, "../../../test/fixtures/ipc2581");
  const RevC = path.join(IPC, "testcase3-RevC.xml");
  const RevB = path.join(IPC, "testcase3-RevB.xml");
  const RevA = path.join(IPC, "testcase3-RevA.xml");

  it.skipIf(!existsSync(RevC))("lists the Spec section with the note", async () => {
    expect(await queryConstraints(RevC)).toEqual({
      fileName: "testcase3-RevC.xml",
      fileSizeBytes: 3025111,
      note: IPC2581_NOTE,
      sections: [{ name: "Spec", objectCount: 11 }],
    });
  });

  it.skipIf(!existsSync(RevC))("reads each Spec with the stackup layer that uses it", async () => {
    const result = (await queryConstraints(RevC, "Spec")) as ConstraintsSectionResult;
    expect(result.objects[1]).toEqual({
      name: "SPEC_LAYER_DIELECTRIC_INDEX_2",
      attributes: {
        "General.MATERIAL": { value: "FR-4" },
        "General.LAYER_TYPE": { value: "DIELECTRIC" },
        "Conductor.CONDUCTIVITY": { value: "0.0 MHO/CM" },
        "Dielectric.DIELECTRIC_CONSTANT": { value: "4.500" },
        "Dielectric.LOSS_TANGENT": { value: "0.035" },
      },
      references: [],
      members: [{ kind: "Layer", name: "DIELECTRIC_INDEX_2" }],
    });
  });

  it.skipIf(!existsSync(RevB))("keeps Spec entries no layer references", async () => {
    const objects = ((await queryConstraints(RevB, "Spec")) as ConstraintsSectionResult).objects;
    expect(objects).toHaveLength(22);
    expect(objects.filter((o) => o.members.length === 0)).toHaveLength(9);
    expect(objects[0]).toEqual({
      name: "PanelRev",
      attributes: { "General.CONFIGURATION": { value: "1.0" } },
      references: [],
      members: [],
    });
  });

  it.skipIf(!existsSync(RevA))(
    "answers a file without Spec entries with empty sections",
    async () => {
      expect(await queryConstraints(RevA)).toMatchObject({ note: IPC2581_NOTE, sections: [] });
      expect(await queryConstraints(RevA, "Spec")).toEqual({
        error: "Section 'Spec' not found in file",
      });
    }
  );

  it("reads the Spec entries and the note of a small IPC-2581 document", async () => {
    // Runs where the downloaded fixtures are absent.
    const file = path.join(tmpDir, "small.xml");
    const doc =
      '<IPC-2581 revision="C"><Spec name="Z50"><Impedance type="IMPEDANCE">' +
      '<Property value="50" unit="OHM"/></Impedance></Spec>' +
      '<Layer name="TOP" layerFunction="CONDUCTOR"><SpecRef id="Z50"/></Layer></IPC-2581>';
    await writeFile(file, doc, "utf-8");
    expect(await queryConstraints(file)).toEqual({
      fileName: "small.xml",
      fileSizeBytes: doc.length,
      note: IPC2581_NOTE,
      sections: [{ name: "Spec", objectCount: 1 }],
    });
    expect(await queryConstraints(file, "Spec")).toEqual({
      fileName: "small.xml",
      section: "Spec",
      objects: [
        {
          name: "Z50",
          attributes: { "Impedance.IMPEDANCE": { value: "50 OHM" } },
          references: [],
          members: [{ kind: "Layer", name: "TOP" }],
        },
      ],
    });
  });

  it("refuses an .xml that is not IPC-2581", async () => {
    const file = path.join(tmpDir, "other.xml");
    await writeFile(file, "<root/>", "utf-8");
    expect(await queryConstraints(file)).toEqual({ error: "'other.xml' is not an IPC-2581 file" });
  });
});
