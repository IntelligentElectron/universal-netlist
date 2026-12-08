/**
 * The board loader: picks the reader for a board file and returns the board as a
 * Universal Board document. Each board format adds one entry here.
 *
 * IPC-2581 files are not loaded here: the tools read their XML directly.
 */

import path from "node:path";
import type { FileReader } from "../parsers/context.js";
import { at, readBrdInfo } from "./allegro/brd.js";
import { readBrdDocument, type BrdDocument } from "./allegro/document.js";
import type { BrdRulesLeftOut } from "./allegro/rules.js";
import { pcbDocBoard } from "./altium/board.js";
import { readPcbDocLayout } from "./altium/layout.js";
import { altiumVersion, openPcbDoc } from "./altium/pcbdoc.js";
import type { UniversalBoard, UniversalBoardOrigin } from "./universal-board.js";

type BoardFormat = "allegro" | "altium";

const READERS: Readonly<Record<string, BoardFormat>> = { ".brd": "allegro", ".pcbdoc": "altium" };

const formatOf = (filePath: string): BoardFormat | undefined =>
  READERS[path.extname(filePath).toLowerCase()];

/** Whether the loader reads this file, by its extension. */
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

// =============================================================================
// The board as a Universal Board document: what the tools answer from.
// =============================================================================

/** A board file read as a Universal Board document. */
export interface LoadedDocument {
  readonly board: UniversalBoard;
  /** Where the document came from, as `metadata.origin` states it. */
  readonly origin: UniversalBoardOrigin;
  /** One sentence on the rules the file holds and the document does not, when there is something to say. */
  readonly rulesNote?: string;
  /**
   * Set when the reader fills only part of the document: layer contents are not read, and
   * the document leaves out a component it cannot name. Holds the file's own component count.
   */
  readonly partial?: { readonly componentCount: number };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What a board's rules leave out, in words; undefined when they leave nothing out. */
export const rulesLeftOutNote = (leftOut: BrdRulesLeftOut): string | undefined => {
  const parts = [
    leftOut.areaRules && plural(leftOut.areaRules, "area rule", "area rules"),
    leftOut.spacingSetReferences &&
      plural(
        leftOut.spacingSetReferences,
        "reference to a spacing rule set",
        "references to spacing rule sets"
      ),
    leftOut.unnamedValues &&
      plural(leftOut.unnamedValues, "rule value of a kind", "rule values of kinds") +
        " this tool does not name",
  ].filter(Boolean);
  if (!parts.length) return undefined;
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return (
    `The file also holds ${list}, which the sections do not state.` +
    (leftOut.spacingSetReferences
      ? " A spacing rule set is named in `properties`; its values are not read."
      : "")
  );
};

// shortcut: only the last board read is kept in memory, and a hit still reads the file
// to compare it (the FileReader has no stat); move to the context's CacheStore if repeat
// queries over several boards turn out to matter.
let cachedDocument: { bytes: Uint8Array; path: string; result: LoadedDocument } | undefined;

/**
 * Read a board file as a Universal Board document, or return an error message. The last
 * board read is kept, so repeat queries of an unchanged file skip the parse.
 */
export const loadBoard = async (
  filePath: string,
  files: FileReader
): Promise<LoadedDocument | string> => {
  const format = formatOf(filePath);
  if (!format) return `'${filePath}' is not a board file this loader reads`;
  const bytes = await readBoardBytes(files, filePath);
  if (typeof bytes === "string") return bytes;
  if (cachedDocument?.path === filePath && sameBytes(cachedDocument.bytes, bytes))
    return cachedDocument.result;
  const result = format === "altium" ? documentOfPcbDoc(bytes, filePath) : documentOfBrd(bytes);
  if (typeof result === "string") return result;
  cachedDocument = { bytes, path: filePath, result };
  return result;
};

/**
 * One sentence on a board's rules: what its constraint database holds that `rules` cannot
 * state, or why the rules are not read. `olderRelease`: the file is of a release whose
 * rules this reader does not read.
 */
export const brdRulesNote = (
  read: Pick<BrdDocument, "rulesLeftOut" | "rulesNotRead">,
  olderRelease: boolean
): string | undefined => {
  if (read.rulesNotRead === undefined)
    return read.rulesLeftOut ? rulesLeftOutNote(read.rulesLeftOut) : undefined;
  return olderRelease
    ? "The design rules of this board are not read: it was saved by a release of its design tool whose rules this reader does not read."
    : "The design rules of this board could not be read from the file.";
};

const documentOfBrd = (bytes: Uint8Array): LoadedDocument | string => {
  const buf = alignedBuffer(bytes);
  const info = readBrdInfo(buf);
  if (typeof info === "string") return info;
  const read = readBrdDocument(buf, info);
  if (typeof read === "string") return read;
  const rulesNote = brdRulesNote(read, at(info.layout) < at("g14.04"));
  return {
    board: read.board,
    origin: {
      type: "vendor",
      source: { vendor: "cadence", fileType: ".brd", formatVersion: info.version },
    },
    ...(rulesNote ? { rulesNote } : {}),
  };
};

const documentOfPcbDoc = (bytes: Uint8Array, filePath: string): LoadedDocument | string => {
  const doc = openPcbDoc(bytes, path.basename(filePath));
  if (typeof doc === "string") return doc;
  const layout = readPcbDocLayout(doc);
  if (typeof layout === "string") return layout;
  const formatVersion = altiumVersion(doc);
  return {
    board: pcbDocBoard(layout),
    partial: { componentCount: layout.components.length },
    origin: {
      type: "vendor",
      source: {
        vendor: "altium",
        fileType: ".pcbdoc",
        ...(formatVersion ? { formatVersion } : {}),
      },
    },
  };
};
