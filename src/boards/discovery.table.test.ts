/**
 * Replays docs/decision-tables/board-recognition/recognition.csv against
 * `recognizeBoard`, one test per cell.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cellName, readTable } from "../../test/helpers/decision-table.js";
import { recognizeBoard } from "./discovery.js";

const TABLES = path.resolve(import.meta.dirname, "../../docs/decision-tables/board-recognition");

const NAMES: Record<string, string> = {
  brd: "board.brd",
  BRD: "BOARD.BRD",
  xml: "board.xml",
  XML: "BOARD.XML",
  pcbdoc: "board.pcbdoc",
  PcbDoc: "board.PcbDoc",
  kicad_pcb: "board.kicad_pcb",
  KICAD_PCB: "BOARD.KICAD_PCB",
  "board.json": "board.board.json",
  "BOARD.JSON": "BOARD.BOARD.JSON",
  other: "board.txt",
};

const ALTIUM = path.resolve(import.meta.dirname, "../../test/fixtures/altium");

/** First bytes of each kind, as real files begin; an Altium file whole, as it is judged. */
const CONTENT: Record<string, Buffer> = {
  allegro_magic: Buffer.from([0x03, 0x15, 0x13, 0x00, 0x03, 0x00, 0x00, 0x00]),
  ipc2581_root: Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\r\n<IPC-2581 revision="C">'),
  eagle_xml: Buffer.from(
    '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE eagle SYSTEM "eagle.dtd">'
  ),
  eagle_binary: Buffer.from([0x10, 0x80, 0x6d, 0x00, 0xb0, 0x58, 0x00, 0x00]),
  kicad_legacy_text: Buffer.from("PCBNEW-BOARD Version 1 date 01/01/2010"),
  empty: Buffer.alloc(0),
  kicad_board: Buffer.from('(kicad_pcb\n\t(version 20241229)\n\t(generator "pcbnew")'),
  git_lfs_pointer: Buffer.from(
    "version https://git-lfs.github.com/spec/v1\noid sha256:0000\nsize 1\n"
  ),
  universal_board: readFileSync(
    path.resolve(import.meta.dirname, "../../test/universal/demo-board.board.json")
  ).subarray(0, 4096),
  altium_board: readFileSync(path.join(ALTIUM, "Altium-STM32-PCB/STM32_PCB_Design.PcbDoc")),
  altium_other_compound: readFileSync(
    path.join(ALTIUM, "Altium-STM32-PCB/STM32_PCB_Design.SchDoc")
  ),
  altium_ascii: readFileSync(
    path.join(
      ALTIUM,
      "LimeSDR-USB/hardware/plug/1v4/Project Outputs for LimeSDR-USB_1v4_LMS031pad/ASCII/PCB/ASCII_LimeSDR-USB_1v4.PcbDoc"
    )
  ).subarray(0, 4096),
};

describe("golden table: board recognition", () => {
  for (const row of readTable(TABLES, "recognition")) {
    it(cellName(row, ["extension", "content"]), () => {
      const format = recognizeBoard(NAMES[row.extension], CONTENT[row.content]);
      expect(format ?? "not listed").toBe(row.outcome);
    });
  }
});
