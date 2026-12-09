/**
 * Board discovery: the board files under a directory, each recognised by its
 * content as well as its extension. `.brd` is also Eagle's extension (XML and
 * binary) and old KiCad's, and `.xml` is everyone's, so the extension alone
 * would list files no board tool reads.
 *
 * The rule is the table in docs/decision-tables/board-recognition: an Allegro
 * board by its magic word, an IPC-2581 file by its root element, an Altium board by the
 * board stream of its compound file, a KiCad board by its opening word. Directories
 * named `node_modules` or starting with `.` are not walked, as in design
 * discovery.
 */

import path from "node:path";
import {
  listDir,
  readPrefix,
  readSuffix,
  type DirEntry,
  type FileReader,
} from "../parsers/context.js";
import { openPcbDoc, pcbDocKindError } from "./altium/pcbdoc.js";
import { isKicadBoard } from "./kicad/document.js";
import { isGzip, isZip } from "./odbpp/archive.js";
import { isOdbArchive, isOdbFolder, isOdbZipTail, odbArchiveForm } from "./odbpp/job.js";
import { isUniversalBoardFile } from "./universal-board.js";

/** A board format as list_boards names it. */
export type BoardFileFormat =
  "Cadence Allegro" | "IPC-2581" | "Altium Designer" | "KiCad" | "ODB++" | "Universal Board";

export interface DiscoveredBoard {
  readonly name: string;
  readonly path: string;
  readonly format: BoardFileFormat;
}

/** How many leading bytes recognition reads; an IPC-2581 root element sits within them. */
const PREFIX_BYTES = 4096;

const SKIPPED_DIRECTORIES = new Set(["node_modules"]);

/**
 * An Allegro magic word: a u32 whose top byte is 0 and whose generation byte
 * (bits 16 to 23) is 0x01 to 0x16, the generations docs/cadence-brd-format.md
 * §1.1 lists (g≤12 to g16). Every Allegro board read so far has one; Eagle
 * binaries put 0x45 or more in that byte, and text formats put a character there.
 */
const isAllegroMagic = (bytes: Uint8Array): boolean =>
  bytes.length >= 4 && bytes[3] === 0 && bytes[2] >= 0x01 && bytes[2] <= 0x16;

/** An IPC-2581 document: its root element appears in the first bytes. */
const isIpc2581 = (bytes: Uint8Array): boolean =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    .toString("latin1")
    .includes("<IPC-2581");

/** The extensions the board tools read, in any case. */
const candidate = (
  name: string
): "brd" | "xml" | "pcbdoc" | "kicad_pcb" | "board.json" | "archive" | undefined => {
  if (isUniversalBoardFile(name)) return "board.json";
  if (odbArchiveForm(name)) return "archive";
  const ext = path.extname(name).toLowerCase();
  return ext === ".brd" || ext === ".xml" || ext === ".pcbdoc" || ext === ".kicad_pcb"
    ? (ext.slice(1) as "brd" | "xml" | "pcbdoc" | "kicad_pcb")
    : undefined;
};

/** An Altium board: a compound file that holds the board's stream. `bytes` is the whole file. */
const isAltiumBoard = (name: string, bytes: Uint8Array): boolean => {
  try {
    return typeof openPcbDoc(bytes, name) !== "string";
  } catch {
    return false; // a compound file cut short or damaged: no tool could read it either
  }
};

/**
 * The format of a board file from its name and first bytes, or undefined when
 * no board tool reads it. A `.pcbdoc` is judged from the whole file: the list of
 * a compound file's streams is not in its first bytes. An archive is judged from as
 * many of its bytes as show whether it holds an ODB++ job, taken here as all of them.
 */
export const recognizeBoard = (name: string, prefix: Uint8Array): BoardFileFormat | undefined => {
  const kind = candidate(name);
  if (kind === "archive")
    return isOdbArchive(odbArchiveForm(name)!, prefix, true) ? "ODB++" : undefined;
  // a gzip stream begins 1F 8B 08 00, which has the shape of an Allegro magic
  if (kind === "brd")
    return isAllegroMagic(prefix) && !isGzip(prefix) ? "Cadence Allegro" : undefined;
  if (kind === "xml") return isIpc2581(prefix) ? "IPC-2581" : undefined;
  if (kind === "pcbdoc") return isAltiumBoard(name, prefix) ? "Altium Designer" : undefined;
  if (kind === "kicad_pcb")
    return isKicadBoard(Buffer.from(prefix.subarray(0, 400)).toString("utf-8"))
      ? "KiCad"
      : undefined;
  // the schema version is the first key of a Universal Board, as every writer puts it
  if (kind === "board.json")
    return /^\s*\{\s*"universalBoardSchemaVersion"\s*:/.test(
      Buffer.from(prefix.subarray(0, 400)).toString("utf-8")
    )
      ? "Universal Board"
      : undefined;
  return undefined;
};

/** A board file's name without its extension, `.board.json` and `.tar.gz` each being one extension. */
export const boardName = (filePath: string): string => {
  const base = path.basename(filePath);
  const double = [".board.json", ".tar.gz"].find((ext) => base.toLowerCase().endsWith(ext));
  return double ? base.slice(0, -double.length) : path.basename(base, path.extname(base));
};

/** The first bytes of a tar stream that a listing reads before it reads more. */
const ARCHIVE_PREFIX_BYTES = [64 * 1024, 1024 * 1024];
/** The last bytes of a zip that a listing reads: its end record and, most often, its list of files. */
const ZIP_TAIL_BYTES = 64 * 1024;
/** A zip's list of files past this size is no job's: the largest of 863 real zips is 148 KiB. */
const ZIP_LIST_LIMIT = 16 * 1024 * 1024;

/**
 * Whether an archive holds an ODB++ job, reading as little of it as settles that. A zip
 * lists its files at its end, so its first bytes say it is a zip and its last bytes name
 * its files; the files themselves are never read. A tar stream names its files in order,
 * so its first bytes usually show the job's matrix, or fifty files of something else.
 */
const holdsOdbJob = async (files: FileReader, full: string): Promise<boolean> => {
  const form = odbArchiveForm(full)!;
  if (form === ".zip") {
    if (!isZip(await readPrefix(files, full, 4))) return false;
    let found = isOdbZipTail(await readSuffix(files, full, ZIP_TAIL_BYTES));
    if (typeof found === "number")
      found = found <= ZIP_LIST_LIMIT && isOdbZipTail(await readSuffix(files, full, found));
    return found === true;
  }
  for (const length of ARCHIVE_PREFIX_BYTES) {
    const prefix = await readPrefix(files, full, length);
    const whole = prefix.length < length;
    const found = isOdbArchive(form, prefix, whole);
    if (found !== undefined) return found;
    if (whole) break;
  }
  return isOdbArchive(form, await files.readFile(full), true) === true;
};

/** Every board file under `rootDir`, sorted by name, then path. */
export const discoverBoards = async (
  files: FileReader,
  rootDir: string,
  maxDepth?: number
): Promise<DiscoveredBoard[]> => {
  const boards: DiscoveredBoard[] = [];

  const walk = async (dir: string, depth: number): Promise<void> => {
    let entries: DirEntry[];
    try {
      entries = await listDir(files, dir);
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      // The root's own failure is the caller's to report; a subdirectory that
      // vanished or is unreadable is skipped, as design discovery skips it.
      if (depth > 0 && (code === "EACCES" || code === "ENOENT" || code === "ENOTDIR")) return;
      throw error;
    }
    // A folder that holds `matrix/matrix` is an ODB++ job: it is one board, and the folders
    // inside it are the job's own.
    if (
      entries.some((e) => e.isDirectory() && e.name.toLowerCase() === "matrix") &&
      (await isOdbFolder(files, dir))
    ) {
      boards.push({ name: path.basename(dir), path: dir, format: "ODB++" });
      return;
    }
    for (const entry of entries) {
      // macOS AppleDouble sidecars (`._name`) are metadata, never boards.
      if (entry.name.startsWith("._")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || SKIPPED_DIRECTORIES.has(entry.name)) continue;
        if (maxDepth === undefined || depth < maxDepth) await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile() || !candidate(entry.name)) continue;
      let prefix: Uint8Array;
      try {
        if (candidate(entry.name) === "archive") {
          if (await holdsOdbJob(files, full))
            boards.push({ name: boardName(entry.name), path: full, format: "ODB++" });
          continue;
        }
        prefix = await readPrefix(files, full, PREFIX_BYTES);
        // shortcut: a compound file named .pcbdoc is read whole to list its streams; read
        // only its directory sectors if listing a tree of large boards turns out slow.
        if (candidate(entry.name) === "pcbdoc" && !pcbDocKindError(prefix, entry.name))
          prefix = await files.readFile(full);
      } catch {
        continue; // unreadable: no tool could read it either
      }
      const format = recognizeBoard(entry.name, prefix);
      if (format) {
        boards.push({
          name: boardName(entry.name),
          path: full,
          format,
        });
      }
    }
  };

  await walk(rootDir, 0);
  return boards.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
};
