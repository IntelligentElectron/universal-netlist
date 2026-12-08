import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { queryObject as queryObjectIn } from "../../service/tools/board-object.js";
import { serviceContextFromEnvironment } from "../../service/context.js";
import {
  altiumVersion,
  headerCount,
  openPcbDoc,
  PRIMITIVE_STREAMS,
  readPrimitives,
  readStream,
  readTextRecords,
  type PcbDoc,
} from "./pcbdoc.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures");

/** Every binary .PcbDoc in the fixtures, with the Altium release its FileVersionInfo names last. */
const BOARDS: ReadonlyArray<readonly [string, string]> = [
  ["altium/Altium-STM32-PCB/STM32_PCB_Design.PcbDoc", "Release 23.6"],
  ["altium/LimeSDR-USB/hardware/plug/1v2/PCB/LimeSDR_1v2.PcbDoc", "Release 16.0"],
  ["altium/LimeSDR-USB/hardware/plug/1v4/PCB/LimeSDR-USB_1v4.PcbDoc", "Release 16.0"],
  ["altium/LimeSDR-USB/hardware/socket/1v2/PCB/LimeSDR_1v2s.PcbDoc", "Release 16.0"],
  ["altium/LimeSDR-USB/hardware/socket/1v4/PCB/LimeSDR-USB_1v4s.PcbDoc", "Release 16.0"],
  ["altium/aberrant-sound-module/PCB/main_board.PcbDoc", "Release 19.0"],
  ["altium/aberrant-sound-module/main_board.PcbDoc", "Release 17.1"],
  ["altium/cube-sat-eps/pcb/EPS.PcbDoc", "Release 23.6"],
  ["altium/easyinverter/MainBoard_PCB.PcbDoc", "Release 17.1"],
  ["altium/fmc-dio-32chlvdsa/PCB-Layout/FMC_DIO_32ch_lvds_a.PcbDoc", "Altium Designer update 19"],
  ["altium/misko3/Misko 3.PcbDoc", "Release 20.0"],
  ["altium/mixr-power/Layout/MIXR - Power.PcbDoc", "Release 20.0"],
  [
    "altium/nRF52840-Development-Kit/PCA10056-nRF52840 Development Board 3_0_3/Altium Designer files/400236.PcbDoc",
    "Release 23.6",
  ],
  [
    "altium/nRF52840-Development-Kit/PCA64110-NFC antenna flexprint 1_0_1/Altium Designer files/400148.PcbDoc",
    "Release 20.0",
  ],
  ["altium/solarcar-bms/bms_mainboard-1_1.PcbDoc", "Release 24.4"],
  [
    "cadence/LAUNCHXL-CC1310/hardware/devices/temperatureSensor/temperatureSensor/PCB/temperatureSensor.PcbDoc",
    "Release 16.0",
  ],
  ["odbpp/altium-amds-daisy-chain/pcb-daisy-chain.PcbDoc", "Release 24.4"],
  ["odbpp/altium-infinity-esc/ESC.PcbDoc", "Release 16.0"],
];

const STM32 = path.join(FIXTURES, BOARDS[0][0]);
const ASCII = path.join(
  FIXTURES,
  "altium/LimeSDR-USB/hardware/plug/1v4/Project Outputs for LimeSDR-USB_1v4_LMS031pad/ASCII/PCB/ASCII_LimeSDR-USB_1v4.PcbDoc"
);
const SCHDOC = path.join(FIXTURES, "altium/easyinverter/Halfbridge.SchDoc");

const open = (file: string): PcbDoc => {
  const doc = openPcbDoc(readFileSync(file), path.basename(file));
  if (typeof doc === "string") throw new Error(doc);
  return doc;
};

describe("the PcbDoc container on every fixture board", () => {
  for (const [relative, version] of BOARDS) {
    const file = path.join(FIXTURES, relative);
    it.skipIf(!existsSync(file))(`walks ${path.basename(file)}, written by ${version}`, () => {
      const doc = open(file);
      expect(altiumVersion(doc)).toBe(version);
      for (const [storage, layout] of Object.entries(PRIMITIVE_STREAMS)) {
        const data = readStream(doc, `${storage}/Data`);
        if (!data) continue;
        const records = readPrimitives(data, layout);
        expect(typeof records, `${storage}: ${String(records).slice(0, 80)}`).toBe("object");
        expect(records.length, storage).toBe(headerCount(doc, storage));
      }
      for (const storage of ["Board6", "Nets6", "Components6", "Classes6", "Rules6", "Polygons6"]) {
        const records = readTextRecords(readStream(doc, `${storage}/Data`)!, storage === "Rules6");
        expect(typeof records, storage).toBe("object");
        expect(records.length, storage).toBe(headerCount(doc, storage));
      }
    });
  }
});

describe("PcbDoc file-kind checks", () => {
  it.skipIf(!existsSync(ASCII))("rejects an ASCII PcbDoc by its first bytes", () => {
    // only the first bytes decide, so the 39 MB export is not read whole
    const prefix = readFileSync(ASCII).subarray(0, 64);
    expect(openPcbDoc(prefix, "ASCII_LimeSDR-USB_1v4.PcbDoc")).toBe(
      "'ASCII_LimeSDR-USB_1v4.PcbDoc' is an ASCII PcbDoc. Universal Netlist reads the binary PCB format; save the board as a binary PcbDoc in Altium."
    );
  });

  it("rejects a file that is not a compound file", () => {
    expect(openPcbDoc(Buffer.from("(kicad_pcb (version 20221018))"), "board.PcbDoc")).toBe(
      "'board.PcbDoc' is not an Altium PcbDoc compound file"
    );
    expect(openPcbDoc(new Uint8Array(0), "empty.PcbDoc")).toBe(
      "'empty.PcbDoc' is not an Altium PcbDoc compound file"
    );
  });

  it.skipIf(!existsSync(SCHDOC))("rejects a compound file with no Board6 stream", () => {
    // an Altium schematic document is a compound file too
    expect(openPcbDoc(readFileSync(SCHDOC), "sheet.PcbDoc")).toBe(
      "'sheet.PcbDoc' holds no Board6 stream, so it is not a PCB document"
    );
  });
});

describe("record framing errors", () => {
  it("reports a primitive record with another type byte, and one cut short", () => {
    const track = Buffer.concat([Buffer.from([4, 2, 0, 0, 0]), Buffer.from([1, 2])]);
    expect(readPrimitives(track, { type: 4, blocks: 1 })).toHaveLength(1);
    expect(readPrimitives(track, { type: 1, blocks: 1 })).toBe(
      "record 0 at byte 0 has type 4, expected 1"
    );
    expect(readPrimitives(track.subarray(0, 6), { type: 4, blocks: 1 })).toBe(
      "record 0 runs past the stream"
    );
    expect(readPrimitives(track, { type: 4, blocks: 2 })).toBe("record 0 is cut short");
  });

  it("reads text records, with and without a kind number", () => {
    const body = Buffer.from("|NAME=GND|LAYER=TOP\0", "latin1");
    const length = Buffer.alloc(4);
    length.writeUInt32LE(body.length);
    expect(readTextRecords(Buffer.concat([length, body]))).toEqual([
      { fields: { NAME: "GND", LAYER: "TOP" } },
    ]);
    expect(readTextRecords(Buffer.concat([Buffer.from([62, 0]), length, body]), true)).toEqual([
      { fields: { NAME: "GND", LAYER: "TOP" }, kind: 62 },
    ]);
    expect(readTextRecords(Buffer.concat([length, body.subarray(0, 5)]))).toBe(
      "text record at byte 4 runs past the stream"
    );
  });
});

describe.skipIf(!existsSync(STM32))("get_board_object on an Altium .PcbDoc", () => {
  const context = serviceContextFromEnvironment();
  const query = (opts: { key?: string; type?: string; attachment?: string } = {}) =>
    queryObjectIn(STM32, opts, context);

  it("lists every stream with its size and record count, and the embedded files", async () => {
    const r = (await query()) as {
      streams: Array<{ name: string; bytes: number; records?: number }>;
      attachments: Array<{ name: string; bytes: number; file?: string }>;
    };
    expect(r).toMatchObject({
      fileName: "STM32_PCB_Design.PcbDoc",
      format: "Altium PcbDoc",
      altiumVersion: "Release 23.6",
    });
    const byName = new Map(r.streams.map((s) => [s.name, s]));
    expect(byName.get("Tracks6")).toEqual({ name: "Tracks6", bytes: 49032, records: 908 });
    expect(byName.get("Pads6")?.records).toBe(170);
    expect(byName.get("Vias6")?.records).toBe(63);
    expect(byName.get("Nets6")?.records).toBe(27);
    expect(byName.get("Rules6")?.records).toBe(35);
    expect(byName.get("FileHeaderSix")).toEqual({ name: "FileHeaderSix", bytes: 75 });
    expect(byName.get("TMaxMinPadRndHoleSizeViolation")?.records).toBe(4);
    expect(r.attachments[0]).toEqual({
      name: "Models/0",
      bytes: 6841,
      file: "Cap_Murata_GRM155R71C104KA88D_eec.STEP",
    });
    expect(r.attachments.at(-1)?.name).toBe("EmbeddedFonts6/Data");
  });

  it("lists a text stream's records by name", async () => {
    const r = (await query({ type: "Nets6" })) as { count: number; names: string[] };
    expect(r.count).toBe(27);
    expect(r.names.slice(0, 3)).toEqual(["XTAL IN", "VBUS", "USB_D_P"]);
    expect(await query({ type: "Tracks6" })).toMatchObject({ type: "Tracks6", count: 908 });
  });

  it("reads one text record and one binary record by stream and index", async () => {
    expect(await query({ key: "Rules6#3" })).toMatchObject({
      key: "Rules6#3",
      kind: 55,
      properties: { RULEKIND: "SilkToSilkClearance", SILKTOSILKCLEARANCE: "10mil" },
    });
    const pad = (await query({ key: "Pads6#167" })) as {
      layer: number;
      net?: string;
      blocks: Array<{ bytes: number; hex: string }>;
    };
    expect(pad.layer).toBe(74); // multi-layer
    expect(pad.net).toBeUndefined(); // a free mounting hole
    expect(pad.blocks.map((b) => b.bytes)).toEqual([4, 1, 5, 1, 194, 0]);
    expect(pad.blocks[0].hex).toBe("034d4835"); // the designator "MH5", length first
    const track = (await query({ key: "Tracks6#0" })) as { net?: string; layer: number };
    expect(track.layer).toBeGreaterThan(0);
  });

  it("inflates an embedded 3D model", async () => {
    const r = (await query({ attachment: "Models/0" })) as { encoding: string; text: string };
    expect(r.encoding).toBe("zlib");
    expect(r.text.startsWith("ISO-10303-21;")).toBe(true);
  });

  it("explains a lookup that names nothing", async () => {
    expect(await query({ key: "Pads6#170" })).toEqual({
      error: "Pads6 holds 170 records, numbered from 0; there is no record 170",
    });
    expect(await query({ key: "167" })).toEqual({
      error: "'key' is a stream and a record index such as Pads6#167, not '167'",
    });
    expect(await query({ type: "Nope6" })).toEqual({
      error: "No stream named 'Nope6'; get_board_object without arguments lists them",
    });
    expect(await query({ attachment: "Models/99" })).toEqual({
      error: "No attachment named 'Models/99'; get_board_object without arguments lists them",
    });
  });
});
