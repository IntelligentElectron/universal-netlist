/**
 * The board loader: picks the reader for a board file and returns the board as a
 * Universal Board document. Each board format adds one entry here.
 */

import { createHash } from "node:crypto";
import path from "node:path";
import { listDir, type FileReader } from "../parsers/context.js";
import { at, readBrdInfo } from "./allegro/brd.js";
import { readBrdDocument, type BrdDocument } from "./allegro/document.js";
import type { BrdRulesLeftOut } from "./allegro/rules.js";
import { readPcbDocDocument, type PcbDocDocument, type PcbDocLeftOut } from "./altium/document.js";
import { altiumVersion, openPcbDoc, type PcbDoc } from "./altium/pcbdoc.js";
import { noteFailureCause } from "../telemetry/failure-cause.js";
import { readIpc2581Document, type IpcLeftOut } from "./ipc2581/document.js";
import { readKicadDocument, type KicadLeftOut } from "./kicad/document.js";
import { readOdbDocument } from "./odbpp/document.js";
import {
  isOdbFolder,
  odbArchiveForm,
  openOdbArchive,
  openOdbFolder,
  type OdbJob,
} from "./odbpp/job.js";
import type { KicadRules } from "./kicad/rules.js";
import {
  isUniversalBoardFile,
  UniversalBoardError,
  validateUniversalBoard,
  type UniversalBoard,
  type UniversalBoardMetadata,
  type UniversalBoardOrigin,
} from "./universal-board.js";
import { fileErrorMessage } from "../file-errors.js";
import { isAllegroMagic } from "./discovery.js";

type BoardFormat = "allegro" | "altium" | "ipc2581" | "kicad" | "odbpp" | "universal";

const READERS: Readonly<Record<string, BoardFormat>> = {
  ".brd": "allegro",
  ".kicad_pcb": "kicad",
  ".pcbdoc": "altium",
  ".xml": "ipc2581",
};

const formatOf = (filePath: string): BoardFormat | undefined =>
  isUniversalBoardFile(filePath)
    ? "universal"
    : odbArchiveForm(filePath)
      ? "odbpp"
      : READERS[path.extname(filePath).toLowerCase()];

/** Whether the loader reads this file, by its extension. An ODB++ job may also be a folder. */
export const isBoardFile = (filePath: string): boolean => formatOf(filePath) !== undefined;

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
    const plain = fileErrorMessage(error, filePath);
    if (plain === undefined) throw error;
    return plain;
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
  /** One sentence on what the file holds that its reader does not state yet. */
  readonly note?: string;
}

/** The sentence of a board's note naming the zones saved with no fill, which pour no copper. */
export const UNFILLED_ZONES = /\d+ zones? (?:has|have) no stored fill.*?\.(?= |$)/;

/** The zones a file keeps unfilled, by net, as one sentence that `UNFILLED_ZONES` finds. */
const unfilledNote = (zones: ReadonlyArray<{ net: string; layers: string[] }>): string => {
  const byNet = new Map<string, Set<string>>();
  for (const { net, layers } of zones)
    for (const layer of layers) byNet.set(net, (byNet.get(net) ?? new Set()).add(layer));
  const named = [...byNet].map(
    ([net, layers]) => `${net ? `net ${net}` : "no net"} on ${[...layers].join(", ")}`
  );
  const [has, it, is] =
    zones.length === 1
      ? ["1 zone has", "it pours", "it is"]
      : [`${zones.length} zones have`, "they pour", "they are"];
  return `${has} no stored fill, so ${it} no copper until ${is} filled in KiCad and the board saved: ${named.join("; ")}.`;
};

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

// shortcut: only the last board read is kept in memory; move to the context's CacheStore
// if repeat queries over several boards turn out to matter.
let cachedDocument:
  | {
      /** The file's stamp when the reader gives one, else its bytes, to tell it unchanged. */
      stamp?: string;
      bytes?: Uint8Array;
      path: string;
      /** The files beside the board that the reader also read, each absent or as its bytes. */
      siblings: (Uint8Array | undefined)[];
      result: LoadedDocument;
    }
  | undefined;

/**
 * Read a board file as a Universal Board document, or return an error message. The last
 * board read is kept, so repeat queries of an unchanged file skip the parse.
 */
export const loadBoard = async (
  filePath: string,
  files: FileReader
): Promise<LoadedDocument | string> => {
  const format = formatOf(filePath);
  // A hit is told by the file's stamp, without reading it: reading a large board
  // on every call to compare it left a board's size of garbage behind each time.
  const stamp =
    format && files.stamp ? await files.stamp(filePath).catch(() => undefined) : undefined;
  const siblingsOf = () =>
    format === "kicad"
      ? Promise.all(
          [".kicad_pro", ".kicad_dru"].map((ext) =>
            sibling(files, filePath.replace(/\.kicad_pcb$/i, ext))
          )
        )
      : Promise.resolve([]);
  // taken before any await: a concurrent call clears the cache while it parses another board
  const cached = cachedDocument;
  const sameSiblings = (siblings: (Uint8Array | undefined)[]) =>
    cached!.siblings.every((kept, i) =>
      kept && siblings[i] ? sameBytes(kept, siblings[i]) : kept === siblings[i]
    );
  if (stamp !== undefined && cached?.path === filePath && cached.stamp === stamp) {
    const siblings = await siblingsOf();
    if (sameSiblings(siblings)) return cached.result;
  }
  const bytes = format ? await readBoardBytes(files, filePath) : undefined;
  if (bytes === undefined || typeof bytes === "string") {
    // a path that is no board file may be the folder of an ODB++ job
    if (await isOdbFolder(files, filePath)) return documentOfOdbFolder(files, filePath);
    if (await isFolder(files, filePath))
      return `'${filePath}' is a folder that holds no ODB++ job: a job's folder is the one that holds 'matrix/matrix'. Pass that folder, or a board file.`;
    return (
      bytes ??
      `'${filePath}' is not a board file: a board is an Allegro .brd, an IPC-2581 .xml, an Altium .PcbDoc, a KiCad .kicad_pcb, a Universal Board .board.json, or an ODB++ job as a folder or a .zip, .tgz or .tar archive.`
    );
  }
  // a KiCad board is read with its project file and its custom rules file
  const siblings = await siblingsOf();
  if (
    stamp === undefined &&
    cached?.path === filePath &&
    cached.bytes &&
    sameBytes(cached.bytes, bytes) &&
    sameSiblings(siblings)
  )
    return cached.result;
  // The board kept so far is let go before the next is parsed, so memory holds
  // one board's document, not two.
  cachedDocument = undefined;
  const parsed =
    format === "odbpp"
      ? await documentOfOdbArchive(bytes, filePath)
      : format === "altium"
        ? documentOfPcbDoc(bytes, filePath)
        : format === "ipc2581"
          ? documentOfIpc2581(bytes, filePath)
          : format === "kicad"
            ? documentOfKicad(bytes, filePath, siblings[0], siblings[1])
            : format === "universal"
              ? documentOfUniversal(bytes, filePath)
              : documentOfBrd(bytes, filePath);
  // A parse leaves gigabytes of garbage on a large board; Bun collects it lazily,
  // and a session over several boards grew by hundreds of megabytes a round.
  collectGarbage();
  if (typeof parsed === "string") return parsed;
  const result = withEmptyNote(parsed);
  // the bytes are kept only when no stamp can tell the file unchanged
  cachedDocument =
    stamp === undefined
      ? { bytes, path: filePath, siblings, result }
      : { stamp, path: filePath, siblings, result };
  return result;
};

/** What an answer says of a board file that states nothing: no components, nets, copper or drawings. */
const EMPTY_NOTE =
  "This board states no content: no components, no nets, no copper and no drawings.";

/** The document, with a note first that says so when the file states no board content. */
const withEmptyNote = (loaded: LoadedDocument): LoadedDocument => {
  const { board } = loaded;
  const empty =
    !Object.keys(board.components).length &&
    !Object.keys(board.nets ?? {}).length &&
    !Object.keys(board.copper ?? {}).length &&
    !Object.keys(board.drawings ?? {}).length;
  return empty ? { ...loaded, note: [EMPTY_NOTE, loaded.note].filter(Boolean).join(" ") } : loaded;
};

/**
 * A full garbage collection once the call has returned, where the runtime offers one
 * (Bun does; Node only with --expose-gc). It runs on a clean stack: Bun's collector
 * scans the stack conservatively, so one run inside the parse's callers keeps the
 * parse's garbage alive.
 */
const collectGarbage = (): void => {
  const runtime = globalThis as { Bun?: { gc(force: boolean): void }; gc?: () => void };
  const collect = runtime.Bun ? () => runtime.Bun!.gc(true) : runtime.gc;
  if (collect) setTimeout(collect, 0).unref?.();
};

const isFolder = async (files: FileReader, filePath: string): Promise<boolean> => {
  try {
    await listDir(files, filePath);
    return true;
  } catch {
    return false;
  }
};

const ODB_RULES_NOTE =
  "An ODB++ job describes the board as it is made and holds no design rules; the board's own design file has its spacing, width and net class rules.";

const micrometres = (value: number): string => String(Math.round(value));

const documentOfOdb = async (job: OdbJob, filePath: string): Promise<LoadedDocument | string> => {
  const read = await readOdbDocument(job, path.basename(filePath));
  if (typeof read === "string") return read;
  const panels = read.panels.map((step) => `'${step}'`);
  const leftOut = Object.entries(read.leftOut).map(([cause, count]) => `${count} ${cause}`);
  const note = [
    "A text of the job is stated by its place, sizes and font, without the lines that draw it. A layer's thickness is stated where the job's attributes give it in a form this reader reads: in a job with dielectric layers, and for copper in a job in millimetres. A part's attributes other than its properties are not read.",
    !read.netData &&
      "The job holds no net data: the document states no net and no component, all copper is under no net, and each pad and each hole is a padstack placed on its own.",
    ...read.cutEdges.map(
      ({ layer, width, height, outside }) =>
        `The outline is the job's profile, and the profile is not the edge the board is cut along: the path of rout layer '${layer}' closes around ${micrometres(width)} by ${micrometres(height)} µm, and the profile lies ${outside.map(micrometres).join(", ")} µm outside it on the left, the bottom, the right and the top.`
    ),
    ...read.splitPlanes.map(
      ({ layer, areas, unnamed }) =>
        `A job does not name the net of a plane: a piece of a plane's copper is under the net of the holes that reach it. Holes of several nets reach plane '${layer}', and ${unnamed} of its ${areas} ${areas > 1 ? "pieces of copper are" : "piece of copper is"} under no net, since holes of several nets reach ${unnamed > 1 ? "them" : "it"} or none does.`
    ),
    read.wholePlanes.length &&
      `The copper of ${read.wholePlanes.map((layer) => `'${layer}'`).join(", ")} could not be worked out from what the layer removes: the pour is the outline, with the removed copper drawn on the layer.`,
    leftOut.length && `Left out: ${leftOut.join("; ")}.`,
    panels.length &&
      `The document is the job's step '${read.step}'. Its ${panels.length > 1 ? "steps" : "step"} ${panels.join(", ")} ${panels.length > 1 ? "are panels that repeat" : "is a panel that repeats"} a step and ${panels.length > 1 ? "are" : "is"} not read.`,
  ]
    .filter(Boolean)
    .join(" ");
  return {
    board: read.board,
    origin: {
      type: "vendor",
      source: {
        vendor: "odbpp",
        ...(job.form === "folder" ? {} : { fileType: job.form }),
        ...(read.version ? { formatVersion: read.version } : {}),
        ...(read.producer ? { producer: read.producer } : {}),
      },
    },
    note,
    rulesNote: ODB_RULES_NOTE,
  };
};

const documentOfOdbArchive = (
  bytes: Uint8Array,
  filePath: string
): Promise<LoadedDocument | string> | string => {
  const job = openOdbArchive(odbArchiveForm(filePath)!, bytes, filePath);
  return typeof job === "string" ? job : documentOfOdb(job, filePath);
};

/** The last job read from a folder: its files' names, and a digest of each file the read took. */
let cachedFolder:
  { path: string; names: string; reads: Map<string, string>; result: LoadedDocument } | undefined;

const digest = (bytes: Uint8Array): string => createHash("sha1").update(bytes).digest("hex");

/**
 * A job in a folder has no one file to compare, so the last one read is kept with the files
 * the read took: a repeat query lists the folder and reads those files again, and skips the
 * parse when the names and the bytes are the same.
 */
const documentOfOdbFolder = async (
  files: FileReader,
  filePath: string
): Promise<LoadedDocument | string> => {
  const reads = new Map<string, string>();
  const recording: FileReader = {
    ...files,
    readFile: async (file) => {
      const bytes = await files.readFile(file);
      reads.set(file, digest(bytes));
      return bytes;
    },
  };
  const job = await openOdbFolder(recording, filePath);
  const names = job.names.join("\n");
  if (cachedFolder?.path === filePath && cachedFolder.names === names) {
    const unchanged = await Promise.all(
      [...cachedFolder.reads].map(([file, kept]) =>
        files.readFile(file).then(
          (bytes) => digest(bytes) === kept,
          () => false
        )
      )
    );
    if (unchanged.every(Boolean)) return cachedFolder.result;
  }
  const read = await documentOfOdb(job, filePath);
  if (typeof read === "string") return read;
  const result = withEmptyNote(read);
  cachedFolder = { path: filePath, names, reads, result };
  return result;
};

/** A `.board.json` file: validated, then read with the origin and the notes it records. */
const documentOfUniversal = (bytes: Uint8Array, filePath: string): LoadedDocument | string => {
  const refusal = (why: string) =>
    `'${filePath}' is not a Universal Board this build reads: ${why}`;
  let raw: unknown;
  try {
    raw = JSON.parse(view(bytes).toString("utf8"));
  } catch {
    return refusal("it is not valid JSON");
  }
  try {
    const board = validateUniversalBoard(raw, "it");
    const { origin, notes } = (raw as { metadata: UniversalBoardMetadata }).metadata;
    return {
      board,
      origin,
      ...(notes?.rules ? { rulesNote: notes.rules } : {}),
      ...(notes?.board ? { note: notes.board } : {}),
    };
  } catch (error) {
    if (error instanceof UniversalBoardError) return refusal(error.message.replace(/^it: /, ""));
    throw error;
  }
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

/** What a `.brd` that is no Allegro board is: Eagle shares the extension, as XML and as a binary. */
const notAllegro = (bytes: Uint8Array, name: string): string => {
  const head = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.length, 4096)).toString(
    "latin1"
  );
  const eagle = /<eagle[\s>]/.test(head) || bytes[0] === 0x10;
  return eagle
    ? `'${name}' is an Eagle board, not a Cadence Allegro board. Universal Netlist reads Allegro .brd files; export the Eagle board to KiCad or IPC-2581 to read it here.`
    : `'${name}' is not a Cadence Allegro board: it does not begin as an Allegro database does.`;
};

const documentOfBrd = (bytes: Uint8Array, filePath: string): LoadedDocument | string => {
  const name = path.basename(filePath);
  if (!isAllegroMagic(bytes)) return notAllegro(bytes, name);
  const buf = alignedBuffer(bytes);
  const info = readBrdInfo(buf);
  const read = typeof info === "string" ? info : readBrdDocument(buf, info);
  if (typeof info === "string" || typeof read === "string") {
    // the block, offset and layout the reader names are for telemetry, not for the result
    const error = new Error(
      `'${name}' could not be read as a Cadence Allegro board: it is incomplete or damaged, or ` +
        "written in a way this reader does not know. Open it in Allegro and save it again, or " +
        "get a fresh copy of the file.",
      { cause: new Error(String(read)) }
    );
    noteFailureCause(error);
    return error.message;
  }
  const rulesNote = brdRulesNote(read, at(info.layout) < at("g14.04"));
  return {
    ...(info.cutShort
      ? {
          note: `'${name}' is cut short: it is ${info.cutShort} bytes shorter than its header says, and ends inside the attachments after its board records. The board records are whole and read.${info.versionIsFamily ? " The release that last saved the file is in the part that is missing, so formatVersion is the release of its database format." : ""}`,
        }
      : {}),
    board: read.board,
    origin: {
      type: "vendor",
      source: { vendor: "cadence", fileType: ".brd", formatVersion: info.version },
    },
    ...(rulesNote ? { rulesNote } : {}),
  };
};

const PCBDOC_NOTE =
  "Read from its design rules: track width, clearance, differential pair, length and matched length rules. Its other rules are not read yet.";

/** The note of an Altium board: what is not read yet, and what this board holds that the document cannot state. */
const pcbDocRuleParts = (leftOut: PcbDocLeftOut) => [
  leftOut.rules.length &&
    plural(leftOut.rules.length, "rule", "rules") +
      ` of the kinds read cannot be stated: ${leftOut.rules.join(", ")}`,
  leftOut.danglingRules.length &&
    plural(leftOut.danglingRules.length, "rule names", "rules name") +
      " only classes, nets or pairs the board does not have, and so " +
      (leftOut.danglingRules.length === 1 ? "governs" : "govern") +
      ` nothing: ${leftOut.danglingRules.join(", ")}`,
];

/** What the rules tool says of an Altium board's rules. */
const pcbDocRulesNote = (leftOut: PcbDocLeftOut): string => {
  const parts = pcbDocRuleParts(leftOut).filter(Boolean);
  return parts.length ? `${PCBDOC_NOTE} Left out of this board: ${parts.join("; ")}.` : PCBDOC_NOTE;
};

export const pcbDocNote = (leftOut: PcbDocLeftOut): string => {
  const parts = [
    leftOut.otherRegions &&
      plural(leftOut.otherRegions, "region of a kind", "regions of a kind") +
        " this reader does not know",
    leftOut.unknownPadShapes &&
      plural(leftOut.unknownPadShapes, "pad figure of a shape", "pad figures of a shape") +
        " this reader does not know",
    leftOut.unnamedPins &&
      plural(
        leftOut.unnamedPins,
        "pad on a net has no name and states no pin",
        "pads on a net have no name and state no pin"
      ),
    leftOut.maskOpenings &&
      plural(
        leftOut.maskOpenings,
        "mask or paste opening of a figure",
        "mask or paste openings of figures"
      ) + " whose size this reader cannot state",
    leftOut.textsWithoutShapes &&
      plural(
        leftOut.textsWithoutShapes,
        "text is stated without the lines that draw it",
        "texts are stated without the lines that draw them"
      ) +
        ": a TrueType font, a stroke font or a character this reader has not measured, a text set in a frame, or an inverted text",
    leftOut.wholePlaneAreas &&
      plural(
        leftOut.wholePlaneAreas,
        "area of a plane is stated whole",
        "areas of a plane are stated whole"
      ) +
        ", the copper its layer removes not taken out of the pour, since that could not be worked out",
    leftOut.specialStrings &&
      plural(
        leftOut.specialStrings,
        "text is stated by the name of the value the board fills in",
        "texts are stated by the name of the value the board fills in"
      ),
    ...pcbDocRuleParts(leftOut),
    leftOut.planeFigures &&
      plural(
        leftOut.planeFigures,
        "figure on every layer or keepout on a plane",
        "figures on every layer or keepouts on a plane"
      ) + ", which the planes do not state",
    leftOut.planeHoles &&
      plural(
        leftOut.planeHoles,
        "hole through a plane states no antipad",
        "holes through a plane state no antipad"
      ) + ": a slot or a square hole",
    leftOut.planeConnections &&
      plural(leftOut.planeConnections, "hole", "holes") +
        " on a net whose way of meeting its plane this reader cannot state",
  ].filter(Boolean);
  return parts.length ? `${PCBDOC_NOTE} Left out of this board: ${parts.join("; ")}.` : PCBDOC_NOTE;
};

const documentOfPcbDoc = (bytes: Uint8Array, filePath: string): LoadedDocument | string => {
  const name = path.basename(filePath);
  let doc: PcbDoc | string;
  let read: PcbDocDocument | string;
  try {
    doc = openPcbDoc(bytes, name);
    if (typeof doc === "string") return doc;
    read = readPcbDocDocument(doc);
    if (typeof read === "string") throw new Error(read);
  } catch (cause) {
    // the stream, record and offset the reader names are for telemetry, not for the result
    const error = new Error(
      `'${name}' could not be read as an Altium PCB document: it is incomplete or damaged, or ` +
        "written in a way this reader does not know. Open it in Altium Designer and save it " +
        "again, or get a fresh copy of the file.",
      { cause }
    );
    noteFailureCause(error);
    return error.message;
  }
  const formatVersion = altiumVersion(doc);
  return {
    board: read.board,
    note: pcbDocNote(read.leftOut),
    rulesNote: pcbDocRulesNote(read.leftOut),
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

/** What an IPC-2581 file holds in place of design rules, and what of it the document leaves out. */
export const ipc2581Note = (leftOut: IpcLeftOut): string => {
  const parts = [
    leftOut.negativeSets &&
      plural(leftOut.negativeSets, "set of features", "sets of features") +
        " drawn in the negative on a positive layer",
    leftOut.figures &&
      plural(leftOut.figures, "pad", "pads") + " of a figure this tool does not state",
    leftOut.undeclaredLayers &&
      plural(leftOut.undeclaredLayers, "pad or figure", "pads and figures") +
        " on a layer the file does not declare",
    leftOut.slots && plural(leftOut.slots, "slot", "slots") + " that no padstack states",
  ].filter(Boolean);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return (
    "The file describes the board as it is made and holds no design rule sets; the board's own design file has its spacing, width and net class rules." +
    (leftOut.specs
      ? ` Of its ${plural(leftOut.specs, "specification entry", "specification entries")}, the layers state the thickness, material and dielectric properties.`
      : "") +
    (list ? ` The file also holds ${list}, which the document does not state.` : "") +
    (leftOut.unnamedPlaneAreas
      ? ` The file does not name the net of a plane drawn in the negative: a piece of its copper is under the net of the holes that reach it, and ${plural(leftOut.unnamedPlaneAreas, "piece is", "pieces are")} under no net, since holes of several nets reach ${leftOut.unnamedPlaneAreas > 1 ? "them" : "it"} or none does.`
      : "") +
    (leftOut.wholePlanes
      ? ` The copper of ${plural(leftOut.wholePlanes, "plane", "planes")} could not be worked out from what the layer removes: the pour is the board's outline.`
      : "")
  );
};

const documentOfIpc2581 = (bytes: Uint8Array, filePath: string): LoadedDocument | string => {
  const text = view(bytes).toString("utf-8");
  if (!text.includes("<IPC-2581")) return `'${path.basename(filePath)}' is not an IPC-2581 file`;
  // a file cut short would read as a board with part of its copper
  if (text.lastIndexOf("</IPC-2581>") < 0)
    return `'${path.basename(filePath)}' ends before its closing tag: the file is cut short`;
  const read = readIpc2581Document(text);
  if (typeof read === "string") return read;
  return {
    board: read.board,
    origin: {
      type: "vendor",
      source: {
        vendor: "ipc-2581",
        fileType: ".xml",
        ...(read.revision ? { formatVersion: read.revision } : {}),
      },
    },
    rulesNote: ipc2581Note(read.leftOut),
  };
};

/** What is read of a KiCad board so far, and what this board holds that the document does not state. */
export const kicadNote = (
  leftOut: KicadLeftOut,
  unfilledZones: ReadonlyArray<{ net: string; layers: string[] }> = []
): string => {
  const parts = [
    leftOut.graphics &&
      plural(leftOut.graphics, "arc, curve or polygon", "arcs, curves or polygons") +
        " with a point missing",
    leftOut.dashedLines &&
      plural(leftOut.dashedLines, "dashed or dotted line", "dashed or dotted lines") +
        ", stated as solid",
    leftOut.otherDrawings &&
      plural(
        leftOut.otherDrawings,
        "text box, dimension, table or barcode",
        "text boxes, dimensions, tables and barcodes"
      ),
    leftOut.vias && plural(leftOut.vias, "via", "vias") + " between layers the board does not have",
    leftOut.fills && plural(leftOut.fills, "zone fill", "zone fills") + " this reader cannot state",
    leftOut.fillSegments &&
      plural(leftOut.fillSegments, "zone", "zones") + " whose fill is stored as lines",
    leftOut.viaDrills &&
      plural(leftOut.viaDrills, "via", "vias") + " whose hole size the file does not state",
    leftOut.outlineCurves &&
      plural(leftOut.outlineCurves, "curve", "curves") + " of the board outline",
    leftOut.customPads &&
      plural(leftOut.customPads, "part of a custom pad", "parts of custom pads") +
        " drawn as an unfilled shape of no line width, or with a point missing",
    leftOut.maskOpenings &&
      plural(
        leftOut.maskOpenings,
        "mask or paste opening of a polygon pad",
        "mask or paste openings of polygon pads"
      ) + " whose size this reader cannot state",
    leftOut.absentLayer &&
      plural(leftOut.absentLayer, "pad figure or drawing", "pad figures or drawings") +
        " of footprints on a layer the board does not have",
    leftOut.padstackPads &&
      plural(
        leftOut.padstackPads,
        "figure a pad states for one layer",
        "figures pads state for one layer"
      ) + " drawn as a trapezoid, chamfered or custom shape, stated by the pad's own figure",
    leftOut.unnamedPins &&
      plural(
        leftOut.unnamedPins,
        "pad on a net has no number and states no pin",
        "pads on a net have no number and state no pin"
      ),
  ].filter(Boolean);
  return (
    "Read from this board: its layers, stackup and outline, its components with their pins, its nets, footprints and padstacks, its tracks, vias and zone fills, its drawings and texts, its rules." +
    (parts.length ? ` Left out of this board: ${parts.join("; ")}.` : "") +
    (leftOut.texts
      ? ` ${plural(leftOut.texts, "text is", "texts are")} stated without the lines that draw ${leftOut.texts === 1 ? "it" : "them"}: markup, a variable, a knockout or a character outside KiCad's stroke font.`
      : "") +
    (unfilledZones.length
      ? ` ${unfilledNote(unfilledZones)}`
      : leftOut.unfilledZones
        ? ` ${plural(leftOut.unfilledZones, "zone was", "zones were")} saved unfilled and ${leftOut.unfilledZones === 1 ? "states" : "state"} no copper: fill the zones in KiCad and save the board to get it.`
        : "") +
    (leftOut.openOutlines
      ? ` ${plural(leftOut.openOutlines, "line of the outline closes", "lines of the outline close")} no shape and ${leftOut.openOutlines === 1 ? "is" : "are"} stated as drawn.`
      : "")
  );
};

/** A file beside a board, or undefined when there is none. */
const sibling = async (files: FileReader, beside: string): Promise<Uint8Array | undefined> => {
  try {
    return (await files.exists(beside)) ? await files.readFile(beside) : undefined;
  } catch {
    return undefined;
  }
};

/** What a KiCad board's rule files hold that `rules` states another way, and which file is absent. */
const kicadRulesNote = (rules: KicadRules, hasCustomRules: boolean): string | undefined => {
  const parts = [
    rules.noProject &&
      "No project file (.kicad_pro) is beside this board, so its net classes and constraints are not read.",
    rules.projectUnreadable &&
      "The project file (.kicad_pro) beside this board could not be read, so its net classes and constraints are not stated.",
    !rules.noProject &&
      !rules.projectUnreadable &&
      "The net class named Default is stated as `defaults`: its values, and the board's constraints.",
    rules.undefinedClasses.length &&
      `${plural(rules.undefinedClasses.length, "net class is", "net classes are")} assigned to nets and defined nowhere, and ${rules.undefinedClasses.length === 1 ? "is" : "are"} stated with members and no values: ${rules.undefinedClasses.join(", ")}.`,
    !hasCustomRules && "No custom rules file (.kicad_dru) is beside this board.",
    rules.customRulesAsText &&
      `${rules.customRulesAsText} of ${plural(rules.customRules, "custom rule", "custom rules")} ${rules.customRulesAsText === 1 ? "is" : "are"} stated whole in \`defaults.properties\` under ${rules.customRulesAsText === 1 ? "its name" : "their names"}: ${rules.customRulesAsText === 1 ? "its" : "their"} condition or constraint has no rule key.`,
    "KiCad pairs nets by their names and stores no differential pairs.",
  ].filter((part): part is string => !!part);
  return parts.join(" ");
};

const documentOfKicad = (
  bytes: Uint8Array,
  filePath: string,
  project?: Uint8Array,
  customRules?: Uint8Array
): LoadedDocument | string => {
  const text = (file: Uint8Array | undefined) => file && view(file).toString("utf-8");
  const read = readKicadDocument(
    view(bytes).toString("utf-8"),
    path.basename(filePath),
    text(project),
    text(customRules)
  );
  if (typeof read === "string") return read;
  return {
    board: read.board,
    note: kicadNote(read.leftOut, read.unfilledZones),
    rulesNote: kicadRulesNote(read.rules, !!customRules),
    origin: {
      type: "vendor",
      source: {
        vendor: "kicad",
        fileType: ".kicad_pcb",
        ...(read.formatVersion ? { formatVersion: read.formatVersion } : {}),
      },
    },
  };
};
