import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { nodeFileReader } from "../../parsers/context.js";
import { alignedBuffer, loadBoard } from "../load.js";
import { placePoints, placer } from "../placement.js";
import {
  toUniversalBoardDocument,
  type BoardPad,
  type UniversalBoard,
} from "../universal-board.js";
import { readBrdInfo, type BrdInfo } from "./brd.js";
import { readBrdBoard } from "./document.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures");
const CADENCE = path.join(FIXTURES, "cadence");
const BBB = path.join(
  CADENCE,
  "BeagleBone-Black/ALLEGRO/BeagleBone Black_PCB_RevC_No Logo_210401.brd"
);
const BBB_IPC = path.join(FIXTURES, "ipc2581/BeagleBone Black_PCB_RevC_No Logo_210401.xml");
const XM = path.join(CADENCE, "BeagleBoard-xM/PCB/ALLEGRO/BeagleBoard-xM.brd");
const LAUNCHXL = path.join(
  CADENCE,
  "LAUNCHXL-CC1310/doc/hardware/cc1310/launchpad/design_files/Cadence/Allegro/LAUNCHXL-CC1310.brd"
);
const DUNE = path.join(CADENCE, "dune-gps-interface-board/gps_interface_boardv49dc_downrev.brd");
const PARALLELLA = path.join(CADENCE, "parallella-board/parallella_layout.brd");
const PARALLELLA_IPC = path.join(FIXTURES, "ipc2581/parallella-RevB.xml");
const META = path.join(FIXTURES, "odbpp/allegro-parallella-meta-carrier/meta_carrier_lay_rev1.brd");

const boardFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return boardFiles(full);
    return /\.brd$/i.test(entry) ? [full] : [];
  });

const read = (file: string): UniversalBoard => {
  const buf = alignedBuffer(readFileSync(file));
  const board = readBrdBoard(buf, readBrdInfo(buf) as BrdInfo);
  if (typeof board === "string") throw new Error(board);
  return board;
};

const copperNames = (board: UniversalBoard) =>
  board.layers.filter((l) => l.type === "copper").map((l) => l.name);

describe("an Allegro board as a Universal Board", () => {
  // the second copy of the BeagleBone Black board is the same file
  const files = boardFiles(CADENCE).filter((f) => !f.includes("beaglebone-black-beagleboard"));

  it.each(files.map((f) => [path.basename(f), f]))(
    "%s is a valid document",
    (_name, file) => {
      const board = read(file);
      // the writer validates what it writes: the schema, then every reference between keys
      const document = toUniversalBoardDocument(board, {
        origin: { type: "vendor", source: { vendor: "cadence", fileType: ".brd" } },
      });
      expect(document.layers[0]).toBeDefined();
      expect(Object.keys(document.components).length).toBeGreaterThan(0);
      // an area is a ring: its outline and each void have at least three points
      const rings = Object.values(board.copper ?? {}).flatMap((c) =>
        (c.pours ?? []).flatMap((pour) => [pour.points, ...(pour.voids ?? [])])
      );
      expect(rings.filter((ring) => ring.length < 3)).toEqual([]);
      // the copper layers that leave the unconnected pads out: six by their films, on two
      // boards, and every inner layer of the Seeed boards by its ETCH entry
      const inner = board.layers.filter((l) => l.type === "copper").slice(1, -1);
      expect(board.layers.filter((l) => l.unconnectedPads === false).map((l) => l.name)).toEqual(
        file === XM
          ? ["LYR2-GND", "LYR3-SIG", "LYR4-SIG", "LYR5-PWR"]
          : file === BBB
            ? ["LYR2_GND", "LYR5_PWR"]
            : file.includes("OSHW-Jetson-Series")
              ? inner.map((l) => l.name)
              : []
      );
    },
    180_000
  );

  it.skipIf(!existsSync(BBB_IPC))(
    "puts every pad where Allegro's IPC-2581 export of the board puts it, on both sides",
    () => {
      const board = read(BBB);
      const layers = new Map(board.layers.map((l) => [l.name, l]));
      const outer = [copperNames(board)[0], copperNames(board).at(-1)!];

      // the export: one <Pad> per pin and layer, with its location and padstack
      const exported = new Map<string, string>();
      const xml = readFileSync(BBB_IPC, "utf8");
      for (const feature of xml.matchAll(
        /<LayerFeature layerRef="([^"]*)">(.*?)<\/LayerFeature>/gs
      )) {
        if (!outer.includes(feature[1])) continue;
        for (const pad of feature[2].matchAll(/<Pad padstackDefRef="([^"]*)">(.*?)<\/Pad>/gs)) {
          const pin = /<PinRef pin="([^"]*)" componentRef="([^"]*)"/.exec(pad[2]);
          const at = /<Location x="([^"]*)" y="([^"]*)"/.exec(pad[2]);
          if (!pin || !at) continue;
          exported.set(`${pin[2]}.${pin[1]}@${feature[1]}`, `${+at[1]},${+at[2]},${pad[1]}`);
        }
      }

      // the document: each footprint pad through the placement rule
      const placed = new Map<string, string>();
      for (const [refdes, component] of Object.entries(board.components)) {
        const mirrored = component.layer === outer[1];
        const place = placer(component, mirrored);
        for (const pad of board.footprints![component.footprint].pads) {
          if (!pad.pin) continue; // the export names no pin for a mechanical hole
          const [x, y] = place(pad.x, pad.y);
          for (const layer of Object.keys(board.padstacks![pad.padstack].pads)) {
            const on = mirrored ? (layers.get(layer)!.opposite ?? layer) : layer;
            if (outer.includes(on))
              placed.set(`${refdes}.${pad.pin}@${on}`, `${x},${y},${pad.padstack}`);
          }
        }
      }

      expect(exported.size).toBe(1903);
      expect([...exported.keys()].filter((k) => k.endsWith(`@${outer[1]}`)).length).toBe(775);
      expect(Object.fromEntries(placed)).toEqual(Object.fromEntries(exported));
    },
    180_000
  );

  it.skipIf(!existsSync(PARALLELLA) || !existsSync(PARALLELLA_IPC))(
    "states the negative planes and their antipads as Allegro's IPC-2581 export of the board does",
    async () => {
      const board = read(PARALLELLA);
      const exported = await loadBoard(PARALLELLA_IPC, nodeFileReader);
      if (typeof exported === "string") throw new Error(exported);
      const negative = (b: UniversalBoard) => b.layers.filter((l) => l.negative).map((l) => l.name);
      expect(negative(board)).toEqual([
        "L2_GND",
        "L4_GND",
        "L6_PWR",
        "L7_PWR",
        "L9_GND",
        "L11_GND",
      ]);
      expect(negative(board)).toEqual(negative(exported.board));
      // the export writes an oval with its long side as width
      const size = (f: BoardPad) => {
        const { width = 0, height = width } = f as { width?: number; height?: number };
        return [f.shape, Math.max(width, height), Math.min(width, height)];
      };
      const pairs = Object.entries(board.padstacks ?? {}).flatMap(([name, stack]) =>
        Object.entries(stack.antipads ?? {}).flatMap(([layer, figure]) => {
          const other = exported.board.padstacks?.[name]?.antipads?.[layer];
          return other ? [[size(figure), size(other)]] : [];
        })
      );
      expect(pairs.length).toBe(102);
      for (const [mine, theirs] of pairs)
        expect(mine.map((v) => (typeof v === "number" ? Math.round(v) : v))).toEqual(
          theirs.map((v) => (typeof v === "number" ? Math.round(v) : v))
        );
      // a board whose planes are drawn positive, as its ODB++ export has them, states none
      expect(negative(read(META))).toEqual([]);
    },
    180_000
  );

  it("draws each component's graphics once: in its footprint, or on the board", () => {
    const board = read(DUNE);
    // U102's footprint states its silkscreen; nothing of it is repeated among the board's drawings
    const footprint = board.footprints![board.components.U102.footprint];
    expect(Object.keys(footprint.drawings ?? {})).toContain("PACKAGE GEOMETRY/SILKSCREEN_TOP");
    // every text is a board drawing at its real position, the reference designators included
    const labels = (board.drawings!["REF DES/SILKSCREEN_TOP"] ?? []).flatMap((d) =>
      "text" in d ? [d.text] : []
    );
    expect(labels).toContain("U102");
    // what the footprint draws for U102 is not drawn again on the board
    const key = (points: readonly (readonly (number | string)[])[]) =>
      points.map((p) => `${Math.round(+p[0])},${Math.round(+p[1])}`).join(" ");
    const layer = "PACKAGE GEOMETRY/SILKSCREEN_TOP";
    const onBoard = new Set(
      (board.drawings![layer] ?? []).flatMap((d) => ("points" in d ? [key(d.points)] : []))
    );
    const placed = footprint.drawings![layer].flatMap((d) =>
      "points" in d ? [key(placePoints(d.points, board.components.U102, false))] : []
    );
    expect(placed.length).toBeGreaterThan(0);
    expect(placed.filter((k) => onBoard.has(k))).toEqual([]);
    for (const fp of Object.values(board.footprints!)) {
      for (const drawn of Object.values(fp.drawings ?? {})) {
        expect(drawn.some((d) => "text" in d)).toBe(false);
      }
    }
  });

  it("names the layers of the stackup, top to bottom, with the dielectrics the board names", () => {
    const stack = read(DUNE).layers.filter((l) => l.type === "copper" || l.type === "dielectric");
    expect(stack.slice(0, 4)).toEqual([
      {
        name: "dielectric 1",
        type: "dielectric",
        thickness: 25.4,
        material: "SOLDERMASK",
        dielectricConstant: 4,
        lossTangent: 0.022,
      },
      { name: "TOP", type: "copper", opposite: "BOTTOM", thickness: 35.56, material: "COPPER" },
      {
        name: "2116 HR PREGPREG 1",
        type: "dielectric",
        thickness: 109.22,
        material: "FR4_4.2",
        dielectricConstant: 4.2,
        lossTangent: 0.023,
      },
      {
        name: "2116 HR PREGPREG 2",
        type: "dielectric",
        thickness: 109.22,
        material: "FR4_4.2",
        dielectricConstant: 4.2,
        lossTangent: 0.023,
      },
    ]);
    expect(stack).toHaveLength(25);
    expect(stack.filter((l) => l.type === "copper")).toHaveLength(8);
  });

  it("reads the solid shapes of a 16.x board as pours", () => {
    const copper = read(XM).copper!;
    const pours = Object.values(copper).flatMap((c) => c.pours ?? []);
    expect(pours.length).toBe(1938);
  });

  it("reads the mask, paste, slot and custom figures of a 16.x padstack", () => {
    const board = read(XM);
    const stacks = board.padstacks!;
    expect(stacks["35X45OV"].pads).toEqual({
      TOP: { shape: "oval", width: 889, height: 1143 },
      "PIN/SOLDERMASK_TOP": { shape: "oval", width: 990.6, height: 1244.6 },
      "PIN/PASTEMASK_TOP": { shape: "oval", width: 889, height: 1143 },
    });
    // an oblong hole is a slot, as the padstack's name says in mils
    expect(stacks["28X86SLOT"]).toMatchObject({ slot: { width: 711.2, height: 2184.4 } });
    expect(stacks["28X86SLOT"].drill).toBeUndefined();
    // a drawn outline, offset from the pin
    expect(stacks["45X130-C"].pads.TOP).toMatchObject({ shape: "polygon", x: 571.5 });
  });

  it("keys a via's mask figure by the via class, and a pin's by the pin class", () => {
    // the films open the two apart: a soldermask film lists PIN, VIA CLASS or both
    for (const [file, vias] of [
      [XM, ["18RD8", "19RD8", "24RD12", "25RD12"]],
      [BBB, ["18RD8", "18RD8-1", "24C12D"]],
    ] as const) {
      const stacks = read(file).padstacks!;
      const masks = (name: string) => Object.keys(stacks[name].pads).filter((k) => k.includes("/"));
      const onVias = Object.keys(stacks).filter((n) =>
        masks(n).some((k) => k.startsWith("VIA CLASS/"))
      );
      expect(onVias.sort()).toEqual([...vias]);
      for (const name of onVias)
        expect(masks(name).every((k) => k.startsWith("VIA CLASS/SOLDERMASK_"))).toBe(true);
    }
  });

  it("reads the film-mask figure of a 16.6 padstack", () => {
    const stacks = read(LAUNCHXL).padstacks!;
    expect(stacks["950RECTX1000"].pads["PIN/FILMMASKTOP"]).toMatchObject({ shape: "polygon" });
    expect(stacks.S1400OBL2100_600M1300.slot).toEqual({ width: 600, height: 1300 });
  });

  it("reads which texts of a 16.x board are mirrored", () => {
    const texts = Object.values(read(XM).drawings!)
      .flat()
      .filter((f) => "text" in f);
    expect(texts.filter((t) => "mirrored" in t && t.mirrored)).toHaveLength(3637);
    expect(texts.find((t) => "text" in t && t.text === "500-5010-001 REV C1")).toMatchObject({
      mirrored: true,
    });
  });

  it("states the texts of placed objects only", () => {
    const texts = (file: string, layer: string) =>
      read(file).drawings![layer].flatMap((f) => ("text" in f ? [f.text] : []));
    // a pin number per pad of a placement, none for the pads of the definitions (964 and 1,266)
    expect(texts(BBB, "PACKAGE GEOMETRY/PIN_NUMBER")).toHaveLength(1779);
    expect(texts(XM, "PACKAGE GEOMETRY/PIN_NUMBER")).toHaveLength(2153);
    // a 16.x drawing format: the placed note, and not the definition's placeholder for it
    const notes = texts(
      path.join(CADENCE, "CutiePi/CutiePi_V2_3_TapeOut/CutiePi_V2_3_PCB/CutiePi_V2_3.brd"),
      "BOARD GEOMETRY/DIMENSION"
    );
    expect(notes).toContain("DESIGN BY Zhanghg");
    expect(notes).not.toContain("DESIGN BY XXX");
  });

  it("states the strokes of a text, and none for a text with a character it cannot draw", () => {
    const cutiepi = read(
      path.join(CADENCE, "CutiePi/CutiePi_V2_3_TapeOut/CutiePi_V2_3_PCB/CutiePi_V2_3.brd")
    );
    const notes = cutiepi.drawings!["BOARD GEOMETRY/DIMENSION"].flatMap((f) =>
      "text" in f ? [f] : []
    );
    // a 16.x text block's stroke width is read too: the drill film draws this note 150.01 wide
    const note = notes.find((t) => t.text === "DESIGN BY Zhanghg")!;
    expect(note.lineWidth).toBe(150.0124);
    expect(note.shapes!.every((s) => "width" in s && s.width === 150.0124)).toBe(true);
    expect(notes.filter((t) => !t.shapes).map((t) => t.text)).toEqual(["[XX]"]);
    // a block of width 0 is stated as the file has it: no film's line width is put in its place
    const unset = Object.values(cutiepi.drawings!)
      .flat()
      .flatMap((f) => ("text" in f && f.lineWidth === 0 ? [f] : []));
    expect(unset).toHaveLength(1365);
    expect(unset.every((t) => t.shapes!.every((s) => "width" in s && s.width === 0))).toBe(true);
    // every text of this 17.2 board is drawn
    const texts = Object.values(read(BBB).drawings!)
      .flat()
      .flatMap((f) => ("text" in f ? [f] : []));
    expect(texts).toHaveLength(4548);
    expect(texts.every((t) => t.shapes)).toBe(true);
  });

  it("keeps lengths to the file's resolution", () => {
    // this board's database unit is 0.01 mil, 0.254 µm
    const { x, y } = read(DUNE).components.U102;
    expect([x, y]).toEqual([97964.752, 90350.086]);
  });

  it("rounds no coordinate: every one is a whole number of the board's database units", () => {
    const buf = alignedBuffer(readFileSync(DUNE));
    const unit = (readBrdInfo(buf) as BrdInfo).mmPerUnit * 1000; // 0.254 µm
    const board = read(DUNE);
    const values: number[] = [];
    for (const c of Object.values(board.components)) values.push(c.x, c.y);
    for (const copper of Object.values(board.copper!)) {
      for (const via of copper.vias ?? []) values.push(via.x, via.y);
      for (const track of copper.tracks ?? [])
        for (const point of track.points) values.push(point[0], point[1]);
    }
    expect(values.length).toBeGreaterThan(10_000);
    const off = values.filter((v) => Math.abs(v / unit - Math.round(v / unit)) > 1e-6);
    expect(off).toEqual([]);
    // and the grid is the file's, finer than a micron
    expect(values.some((v) => !Number.isInteger(v))).toBe(true);
  });

  it("mounts a bottom-side fiducial with no reference designator through a mirrored padstack", () => {
    const board = read(BBB);
    const fiducials = (board.copper![""].vias ?? []).filter((v) =>
      v.padstack.startsWith("FUD_40C118MA")
    );
    expect(fiducials.map((v) => v.padstack).sort()).toEqual([
      "FUD_40C118MA",
      "FUD_40C118MA",
      "FUD_40C118MA",
      "FUD_40C118MA (mirrored)",
      "FUD_40C118MA (mirrored)",
      "FUD_40C118MA (mirrored)",
    ]);
    expect(Object.keys(board.padstacks!["FUD_40C118MA"].pads)).toContain("TOP");
    expect(Object.keys(board.padstacks!["FUD_40C118MA (mirrored)"].pads)).toContain("BOTTOM");
  });
});

describe("the placement rule", () => {
  it("mirrors a bottom-side footprint left to right, then turns it", () => {
    const at = { x: 100, y: 50, rotation: 90 };
    expect(placer(at, false)(10, 2)).toEqual([98, 60]);
    expect(placer(at, true)(10, 2)).toEqual([98, 40]);
    // a mirror reverses the way an arc runs
    expect(
      placePoints(
        [
          [0, 0],
          [2, 0, 1, 0, "cw"],
        ],
        at,
        true
      )
    ).toEqual([
      [100, 50],
      [100, 48, 100, 49, "ccw"],
    ]);
  });
});
