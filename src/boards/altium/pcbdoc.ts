/**
 * The container layer of an Altium .PcbDoc: the compound file, its storages,
 * the text-record and binary primitive streams, and the release that wrote it.
 * docs/altium-pcbdoc-format.md is the authority for every layout read here.
 */

import { OleReader } from "../../parsers/ole-reader/ole-reader.js";
import { parseSegment } from "../../parsers/altium/records.js";

/** The first bytes of a compound file. */
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

export interface PcbDoc {
  readonly ole: OleReader;
  /** Every stream by its path, such as `Tracks6/Data`. */
  readonly streams: ReadonlyMap<string, { readonly size: number }>;
}

/** One text record's keys and values, keys as written (upper case). */
export type TextRecord = Readonly<Record<string, string>>;

/** One binary primitive record: its type byte and its blocks. */
export interface PrimitiveRecord {
  readonly type: number;
  readonly blocks: readonly Buffer[];
}

/**
 * The binary primitive streams: the type byte every record opens with and the
 * number of length-prefixed blocks that follow it.
 */
export const PRIMITIVE_STREAMS: Readonly<Record<string, { type: number; blocks: number }>> = {
  Arcs6: { type: 1, blocks: 1 },
  Pads6: { type: 2, blocks: 6 },
  Vias6: { type: 3, blocks: 1 },
  Tracks6: { type: 4, blocks: 1 },
  Texts6: { type: 5, blocks: 2 },
  Fills6: { type: 6, blocks: 1 },
  Regions6: { type: 11, blocks: 1 },
  ShapeBasedRegions6: { type: 11, blocks: 1 },
  BoardRegions: { type: 11, blocks: 1 },
  ComponentBodies6: { type: 12, blocks: 1 },
  ShapeBasedComponentBodies6: { type: 12, blocks: 1 },
};

/**
 * The first eight bytes decide what the file is: a compound file, an ASCII
 * PcbDoc, or neither. The error message for the latter two.
 */
export const pcbDocKindError = (prefix: Uint8Array, name: string): string | undefined => {
  if (OLE_MAGIC.every((b, i) => prefix[i] === b)) return undefined;
  if (Buffer.from(prefix.subarray(0, 64)).toString("latin1").includes("|RECORD=Board"))
    return `'${name}' is an ASCII PcbDoc. Universal Netlist reads the binary PCB format; save the board as a binary PcbDoc in Altium.`;
  return `'${name}' is not an Altium PcbDoc compound file`;
};

/** Open a .PcbDoc, or return the error message for a file that is not a binary PCB document. */
export const openPcbDoc = (bytes: Uint8Array, name: string): PcbDoc | string => {
  const kind = pcbDocKindError(bytes, name);
  if (kind) return kind;
  let ole: OleReader;
  try {
    ole = new OleReader(bytes);
  } catch (error) {
    return `'${name}' is not a readable compound file: ${(error as Error).message}`;
  }
  const streams = new Map<string, { size: number }>();
  for (const { path, entry } of ole.listAllEntries())
    if (entry.type === 2) streams.set(path, { size: entry.size });
  if (!streams.has("Board6/Data"))
    return `'${name}' holds no Board6 stream, so it is not a PCB document`;
  return { ole, streams };
};

/** A stream's bytes, or undefined when the board has no such stream. */
export const readStream = (doc: PcbDoc, path: string): Buffer | undefined =>
  doc.streams.has(path) ? doc.ole.readStreamByPath(path) : undefined;

/** The record count a storage's Header stream states. */
export const headerCount = (doc: PcbDoc, storage: string): number | undefined => {
  const header = readStream(doc, `${storage}/Header`);
  return header && header.length >= 4 ? header.readUInt32LE(0) : undefined;
};

/**
 * Split a text-record stream into its records: each a u32 length and that many
 * bytes of `|KEY=VALUE` text ending in a zero byte. With `kindPrefix`, each
 * record is preceded by a u16, as in Rules6; it is returned beside the record.
 * A stream that does not walk to its last byte returns an error message.
 */
export const readTextRecords = (
  data: Buffer,
  kindPrefix = false
): Array<{ fields: TextRecord; kind?: number }> | string => {
  const records: Array<{ fields: TextRecord; kind?: number }> = [];
  let at = 0;
  while (at < data.length) {
    let kind: number | undefined;
    if (kindPrefix) {
      if (at + 2 > data.length) return `text record at byte ${at} is cut short`;
      kind = data.readUInt16LE(at);
      at += 2;
    }
    if (at + 4 > data.length) return `text record at byte ${at} is cut short`;
    const length = data.readUInt32LE(at);
    at += 4;
    if (at + length > data.length) return `text record at byte ${at} runs past the stream`;
    let end = at + length;
    while (end > at && data[end - 1] === 0) end--;
    const { index: _, ...fields } = parseSegment(data.subarray(at, end), records.length);
    records.push({ fields: fields as TextRecord, ...(kind !== undefined ? { kind } : {}) });
    at += length;
  }
  return records;
};

/**
 * Walk a binary primitive stream into its records: each a type byte and a fixed
 * number of blocks, each block a u32 length and that many bytes. A stream that
 * does not walk to its last byte, or a record with another type byte, returns
 * an error message.
 */
export const readPrimitives = (
  data: Buffer,
  layout: { type: number; blocks: number }
): PrimitiveRecord[] | string => {
  const records: PrimitiveRecord[] = [];
  let at = 0;
  while (at < data.length) {
    const type = data[at];
    if (type !== layout.type)
      return `record ${records.length} at byte ${at} has type ${type}, expected ${layout.type}`;
    at += 1;
    const blocks: Buffer[] = [];
    for (let b = 0; b < layout.blocks; b++) {
      if (at + 4 > data.length) return `record ${records.length} is cut short`;
      const length = data.readUInt32LE(at);
      at += 4;
      if (at + length > data.length) return `record ${records.length} runs past the stream`;
      blocks.push(data.subarray(at, at + length));
      at += length;
    }
    records.push({ type, blocks });
  }
  return records;
};

const spelled = (codes: string | undefined): string | undefined => {
  if (!codes) return undefined;
  const values = codes.split(",").map(Number);
  if (values.some((c) => !Number.isInteger(c) || c < 0 || c > 0xffff)) return undefined;
  return String.fromCharCode(...values).trim();
};

/** `Release 20.0` as a number that orders releases; undefined for the older names. */
const releaseNumber = (name: string): number | undefined => {
  const match = name.match(/^Release (\d+)(?:\.(\d+))?/);
  return match ? Number(match[1]) * 1000 + Number(match[2] ?? 0) : undefined;
};

/**
 * The newest Altium release named in FileVersionInfo, whose values spell each
 * release name as comma-separated character codes. The names run oldest to
 * newest, except that the entries carrying a GUID follow their own order, so
 * the newest is the highest-numbered `Release` when the last name is one.
 */
export const altiumVersion = (doc: PcbDoc): string | undefined => {
  const data = readStream(doc, "FileVersionInfo/Data");
  if (!data) return undefined;
  const records = readTextRecords(data);
  if (typeof records === "string" || records.length === 0) return undefined;
  const fields = records[0].fields;
  const count = Number(fields.COUNT);
  if (!Number.isInteger(count) || count < 1) return undefined;
  let newest = spelled(fields[`VER${count - 1}`]);
  let number = newest ? releaseNumber(newest) : undefined;
  if (number === undefined) return newest; // an older name: the list is in order
  for (let i = 0; i < count; i++) {
    const name = spelled(fields[`VER${i}`]);
    const n = name ? releaseNumber(name) : undefined;
    if (n !== undefined && n > number) [newest, number] = [name, n];
  }
  return newest;
};
