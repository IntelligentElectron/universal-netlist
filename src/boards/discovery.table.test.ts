/**
 * Replays docs/decision-tables/board-recognition/recognition.csv against
 * `recognizeBoard`, one test per cell.
 */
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
  other: "board.txt",
};

/** First bytes of each kind, as real files begin. */
const CONTENT: Record<string, Buffer> = {
  allegro_magic: Buffer.from([0x03, 0x15, 0x13, 0x00, 0x03, 0x00, 0x00, 0x00]),
  ipc2581_root: Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\r\n<IPC-2581 revision="C">'),
  eagle_xml: Buffer.from(
    '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE eagle SYSTEM "eagle.dtd">'
  ),
  eagle_binary: Buffer.from([0x10, 0x80, 0x6d, 0x00, 0xb0, 0x58, 0x00, 0x00]),
  kicad_legacy_text: Buffer.from("PCBNEW-BOARD Version 1 date 01/01/2010"),
  empty: Buffer.alloc(0),
};

describe("golden table: board recognition", () => {
  for (const row of readTable(TABLES, "recognition")) {
    it(cellName(row, ["extension", "content"]), () => {
      const format = recognizeBoard(NAMES[row.extension], CONTENT[row.content]);
      expect(format ?? "not listed").toBe(row.outcome);
    });
  }
});
