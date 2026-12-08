/**
 * The board loader: picks the reader for a board file and returns the board
 * model it fills. Each board format adds one entry here.
 *
 * IPC-2581 files are not loaded here: the tools read their XML directly and
 * build no board model.
 */

import path from "node:path";
import type { FileReader } from "../parsers/context.js";
import { readBrdInfo } from "./allegro/brd.js";
import { readBrdLayout } from "./allegro/layout.js";
import { readPcbDocLayout } from "./altium/layout.js";
import { altiumVersion, openPcbDoc } from "./altium/pcbdoc.js";
import type { BoardLayout } from "./model.js";

/** The board formats the loader reads into a board model. */
export type BoardFormat = "allegro" | "altium";

export interface LoadedBoard {
  readonly format: BoardFormat;
  /** The version of the tool that saved the board, as the file records it; empty when it names none. */
  readonly version: string;
  readonly layout: BoardLayout;
  /** The file's size in bytes. */
  readonly size: number;
}

const READERS: Readonly<Record<string, BoardFormat>> = { ".brd": "allegro", ".pcbdoc": "altium" };

const formatOf = (filePath: string): BoardFormat | undefined =>
  READERS[path.extname(filePath).toLowerCase()];

/** Whether the loader reads this file into a board model, by its extension. */
export const isBoardFile = (filePath: string): boolean => formatOf(filePath) !== undefined;

/**
 * The error for a part of an Altium board the reader does not fill yet, or
 * undefined for any other file. Each part's tool drops its call when the part lands.
 */
export const pcbDocNotYetRead = (filePath: string, part: string): { error: string } | undefined =>
  formatOf(filePath) === "altium"
    ? { error: `${part} are not yet read for Altium PcbDoc` }
    : undefined;

/**
 * A file's bytes, or the error message for a path that is missing or is not a
 * file. Other read failures throw.
 */
export const readBoardBytes = async (
  files: FileReader,
  filePath: string
): Promise<Uint8Array | string> => {
  try {
    return await files.readFile(filePath);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === "ENOENT") return `File not found: '${filePath}'`;
    if (code === "EISDIR") return `'${filePath}' is not a file`;
    throw error;
  }
};

/**
 * The bytes as a Buffer that starts on a 4-byte boundary, copied only when they
 * do not: the Allegro readers view a board as 32-bit words.
 */
export const alignedBuffer = (bytes: Uint8Array): Buffer =>
  bytes.byteOffset % 4 ? Buffer.from(bytes) : view(bytes);

const view = (bytes: Uint8Array): Buffer =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Equal byte for byte. */
export const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.byteLength === b.byteLength && view(a).equals(view(b));

// shortcut: only the last board read is kept in memory, and a hit still reads the file
// to compare it (the FileReader has no stat); move to the context's CacheStore if repeat
// queries over several boards turn out to matter.
let cached: { bytes: Uint8Array; result: LoadedBoard } | undefined;

/**
 * Read a board file into the board model, or return an error message. The last
 * board read is kept, so repeat queries of an unchanged file skip the parse.
 */
export const loadBoardLayout = async (
  filePath: string,
  files: FileReader
): Promise<LoadedBoard | string> => {
  const format = formatOf(filePath);
  if (!format) return `'${filePath}' is not a board file this loader reads`;
  const bytes = await readBoardBytes(files, filePath);
  if (typeof bytes === "string") return bytes;
  if (cached?.result.format === format && sameBytes(cached.bytes, bytes)) return cached.result;
  const read = format === "altium" ? readPcbDoc(bytes, filePath) : readBrd(bytes);
  if (typeof read === "string") return read;
  const result: LoadedBoard = { format, ...read, size: bytes.byteLength };
  cached = { bytes, result };
  return result;
};

type Read = Pick<LoadedBoard, "version" | "layout"> | string;

const readBrd = (bytes: Uint8Array): Read => {
  const buf = alignedBuffer(bytes);
  const info = readBrdInfo(buf);
  if (typeof info === "string") return info;
  const layout = readBrdLayout(buf, info);
  return typeof layout === "string" ? layout : { version: info.version, layout };
};

const readPcbDoc = (bytes: Uint8Array, filePath: string): Read => {
  const doc = openPcbDoc(bytes, path.basename(filePath));
  if (typeof doc === "string") return doc;
  const layout = readPcbDocLayout(doc);
  return typeof layout === "string" ? layout : { version: altiumVersion(doc) ?? "", layout };
};
