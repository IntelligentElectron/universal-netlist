/**
 * Library Stream Parser - Extracts the strLst string table and the root schematic
 *
 * The Library stream contains fonts, page settings, the string table that all
 * prefix property pairs index into, and, in a design file, the name of the
 * design's root schematic.
 */

import { StatedError, UnsupportedDesignError } from "../../errors.js";
import { BinaryReader } from "./binary-reader.js";

const PAGE_SETTINGS_SIZE = 156;

/** The Library stream's format version, read after its 32-byte introduction. */
export interface LibraryVersion {
  major: number;
  minor: number;
}

/**
 * Where a Library version stands with this parser:
 *
 * - `unknown`: the design has no Library stream, or one too short to hold a version.
 * - `older`: major below 3. Capture wrote these pages in an older record encoding,
 *   with no 4-byte prefix lengths (a page record opens `0A 00 00` and then its name),
 *   which this parser does not read. Every 1.1 and 2.0 design in the corpus fails on
 *   its first page.
 * - `tested`: 3.2 or 3.3, the versions of every design this parser has read whole.
 * - `untested`: any other version from 3 up, read as the tested ones are.
 */
type LibraryVersionSupport = "unknown" | "older" | "tested" | "untested";

const TESTED_VERSIONS = ["3.2", "3.3"];

/** A design whose Library version predates the page encoding this parser reads. */
export class UnsupportedDsnVersionError extends UnsupportedDesignError {}

const formatVersion = ({ major, minor }: LibraryVersion): string => `${major}.${minor}`;

/** Read the Library stream's version, or undefined when the stream is too short to hold one. */
export function readLibraryVersion(buffer: Buffer): LibraryVersion | undefined {
  if (buffer.length < 36) return undefined;
  return { major: buffer.readUInt16LE(32), minor: buffer.readUInt16LE(34) };
}

/** Classify a Library version; see {@link LibraryVersionSupport}. */
function libraryVersionSupport(version: LibraryVersion | undefined): LibraryVersionSupport {
  if (!version) return "unknown";
  if (version.major < 3) return "older";
  return TESTED_VERSIONS.includes(formatVersion(version)) ? "tested" : "untested";
}

/** Refuse a design saved in an older Capture format, naming its version. */
export function assertReadableLibraryVersion(version: LibraryVersion | undefined): void {
  if (libraryVersionSupport(version) !== "older") return;
  throw new UnsupportedDsnVersionError(
    `OrCAD design saved in an older Capture format (Library stream version ` +
      `${formatVersion(version!)}), which universal-netlist cannot read; it reads version 3 ` +
      `and later. Open the design in a newer OrCAD Capture and save it, then read it again.`
  );
}

/** What a reader of the result is told when a design's bytes cannot be followed. */
export const UNREADABLE_DESIGN =
  "The file could not be read as an OrCAD Capture design: it is incomplete or damaged, or " +
  "written in a way this reader does not know. Open it in OrCAD Capture and save it again, " +
  "or get a fresh copy of the file.";

/**
 * The error to report for a read that threw. An error already written for the person who
 * asked is reported as it is. Any other says in plain words that the design could not be
 * read, and at a version no design has been read whole at it names that version, which is
 * where to look. What was thrown, with the offset and record it names, is the `cause`.
 */
export function describeParseFailure(version: LibraryVersion | undefined, error: unknown): unknown {
  if (error instanceof StatedError) return error;
  const untested =
    libraryVersionSupport(version) === "untested"
      ? ` (Library stream version ${formatVersion(version!)}; designs read ` +
        `whole so far are at ${TESTED_VERSIONS.join(" and ")})`
      : "";
  return new Error(UNREADABLE_DESIGN + untested, { cause: error });
}

/**
 * Read the Library stream from its start through the strLst string table,
 * leaving the reader just past the table.
 *
 * Layout:
 *   32 bytes intro, 4 bytes version (uint16 major + uint16 minor),
 *   12 bytes (create_date + modify_date + zeros),
 *   uint16 text_font_len, (text_font_len - 1) * 60 bytes LOGFONTA,
 *   uint16 some_len, some_len * 2 bytes,
 *   8 unknown bytes, 8 strings, 156 bytes PageSettings,
 *   uint32 str_lst_len, str_lst_len strings
 */
function readThroughStrLst(reader: BinaryReader): string[] {
  // Header: 32 bytes intro + 4 bytes version + 12 bytes dates/zeros = 48 bytes
  reader.skip(48);

  // Text fonts
  const textFontLen = reader.readUint16();
  if (textFontLen > 0) {
    reader.skip((textFontLen - 1) * 60);
  }

  // some_len array
  const someLen = reader.readUint16();
  reader.skip(someLen * 2);

  // 8 unknown bytes
  reader.skip(8);

  // 8 strings (str_lst_part_field entries)
  for (let i = 0; i < 8; i++) {
    reader.readStringLenZeroTerm();
  }

  // PageSettings
  reader.skip(PAGE_SETTINGS_SIZE);

  // String table
  const strLstLen = reader.readUint32();
  const strLst: string[] = [];
  for (let i = 0; i < strLstLen; i++) {
    strLst.push(reader.readStringLenZeroTerm());
  }

  return strLst;
}

const DESIGN_INTRODUCTION = "OrCAD Windows Design";

/**
 * Parse the Library stream once for its strLst string table and, in a design
 * file, its root schematic: undefined when the stream is a library's or its
 * tail does not read cleanly.
 *
 * A design's stream ends with its alias table and a footer whose last field is
 * the root schematic: the one Capture's Make Root marks, and the one its
 * netlist starts from.
 *
 *   uint16 alias_lst_len, alias_lst_len * (string alias, string package),
 *   4 bytes 0x00000000, 2 unknown, 2 unknown, string schematic_name
 *
 * The name is the stream's last field, so a read that does not end exactly at
 * the end of the stream misread something before it and names nothing.
 */
export function parseLibraryStream(buffer: Buffer): {
  strLst: string[];
  rootSchematic: string | undefined;
} {
  const reader = new BinaryReader(buffer);
  const strLst = readThroughStrLst(reader);
  return { strLst, rootSchematic: readRootSchematic(buffer, reader) };
}

/** The design footer's root schematic, read with `reader` just past the strLst table. */
function readRootSchematic(buffer: Buffer, reader: BinaryReader): string | undefined {
  const introduction = buffer.subarray(0, 32).toString("latin1");
  if (!introduction.startsWith(DESIGN_INTRODUCTION)) return undefined;
  try {
    const aliasLstLen = reader.readUint16();
    for (let i = 0; i < aliasLstLen; i++) {
      reader.readStringLenZeroTerm(); // alias
      reader.readStringLenZeroTerm(); // package
    }
    reader.skip(8);
    const name = reader.readStringLenZeroTerm();
    return name && reader.isEof() ? name : undefined;
  } catch {
    return undefined;
  }
}

/** The Library font table, as far as drawing text needs it (docs/cadence-dsn-format.md §4.5, §4.6). */
export interface LibraryFonts {
  /** `lfHeight` of each font row; a font reference k selects `heights[k - 1]`. */
  heights: number[];
  /** The 24 default-font slots, each a row number (0 for none). */
  defaultSlots: number[];
}

/** Read the font rows' heights and the default-font slots that follow them. */
export function readLibraryFonts(buffer: Buffer): LibraryFonts {
  const reader = new BinaryReader(buffer);
  reader.skip(48);
  const fontCount = reader.readUint16();
  const heights: number[] = [];
  for (let i = 1; i < fontCount; i++) {
    heights.push(reader.readInt32());
    reader.skip(56);
  }
  const slotCount = reader.readUint16();
  const defaultSlots = Array.from({ length: slotCount }, () => reader.readUint16());
  return { heights, defaultSlots };
}
