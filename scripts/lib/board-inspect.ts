/**
 * The raw records of a board file, for developers working on a board reader.
 * No tool offers these: see scripts/board-inspect.ts.
 */

import path from "node:path";
import { inflateSync } from "node:zlib";
import type { FileReader } from "../../src/parsers/context.js";
import { resolvePath } from "../../src/paths.js";
import type { ErrorResult } from "../../src/types.js";
import {
  readAttachments,
  readBrdInfo,
  type BrdAttachment,
  type BrdInfo,
} from "../../src/boards/allegro/brd.js";
import { walkBrdBlocks, type BrdBlocks } from "../../src/boards/allegro/blocks.js";
import { TYPE_NAMES } from "../../src/boards/allegro/names.js";
import { alignedBuffer, isBoardFile, readBoardBytes, sameBytes } from "../../src/boards/load.js";
import { queryPcbDocObject, type PcbDocObjectResult } from "./pcbdoc-inspect.js";
import { openPcbDoc, type PcbDoc } from "../../src/boards/altium/pcbdoc.js";
import type { ServiceContext } from "../../src/service/context.js";

const MAX_WORDS = 128;
const MAX_REFS = 50;
const MAX_LIST = 300;
const MAX_TEXT = 20000;

export type Attachment = Omit<BrdAttachment, "payload">;

export type ObjectQueryResult = { fileName: string; layout: string; allegroVersion: string } & (
  | {
      blockCount: number;
      types: Array<{ type: string; name?: string; count: number }>;
      attachments: Attachment[];
    }
  | { type: string; name?: string; count: number; keys: number[]; truncated?: boolean }
  | {
      key: number;
      type: string;
      name?: string;
      byteOffset: number;
      sizeWords: number;
      words: Array<[number, string, string?]>; // [word index, hex value, what it names]
      referencedBy: Array<{ key: number; type: string; word: number }>;
      truncated?: boolean;
    }
  | (Attachment & {
      encoding: "text" | "zip" | "zlib" | "binary";
      text?: string;
      truncated?: boolean;
    })
);

const hex = (n: number, pad = 2) => `0x${n.toString(16).padStart(pad, "0")}`;

// shortcut: only the last board read is kept in memory; move to the context's
// CacheStore if repeat queries over several boards turn out to matter.
let cached: { bytes: Uint8Array; buf: Buffer; info: BrdInfo; blocks: BrdBlocks } | undefined;

/** The board's bytes, header and block index; the last board read is kept for repeat calls. */
const load = async (filePath: string, files: FileReader) => {
  const bytes = await readBoardBytes(files, filePath);
  if (typeof bytes === "string") return bytes;
  if (cached && sameBytes(cached.bytes, bytes)) return cached;
  const buf = alignedBuffer(bytes);
  const info = readBrdInfo(buf);
  if (typeof info === "string") return info;
  const blocks = walkBrdBlocks(new Uint32Array(buf.buffer, buf.byteOffset, buf.length >>> 2), info);
  if (typeof blocks === "string") return blocks;
  cached = { bytes, buf, info, blocks };
  return cached;
};

// shortcut: the last PcbDoc opened is kept, like the last .brd above.
let cachedPcbDoc: { bytes: Uint8Array; doc: PcbDoc } | undefined;

const queryPcbDoc = async (
  filePath: string,
  opts: { key?: string; type?: string; attachment?: string },
  files: FileReader
): Promise<PcbDocObjectResult | ErrorResult> => {
  const bytes = await readBoardBytes(files, filePath);
  if (typeof bytes === "string") return { error: bytes };
  const fileName = path.basename(filePath);
  if (!cachedPcbDoc || !sameBytes(cachedPcbDoc.bytes, bytes)) {
    const doc = openPcbDoc(bytes, fileName);
    if (typeof doc === "string") return { error: doc };
    cachedPcbDoc = { bytes, doc };
  }
  return queryPcbDocObject(cachedPcbDoc.doc, fileName, opts);
};

export const queryObject = async (
  board: string,
  opts: { key?: string; type?: string; attachment?: string },
  context: ServiceContext
): Promise<ObjectQueryResult | PcbDocObjectResult | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  if (path.extname(filePath).toLowerCase() === ".pcbdoc")
    return queryPcbDoc(filePath, opts, context.parser.files);
  if (!isBoardFile(filePath))
    return { error: "The inspector reads Allegro .brd and Altium .PcbDoc files" };
  const loaded = await load(filePath, context.parser.files);
  if (typeof loaded === "string") return { error: loaded };
  const { buf, info, blocks } = loaded;
  const w = new Uint32Array(buf.buffer, buf.byteOffset, buf.length >>> 2);
  const { starts } = blocks;
  const base = {
    fileName: path.basename(filePath),
    layout: info.layout,
    allegroVersion: info.version,
  };
  const type = (i: number) => w[i] & 0xff;
  const nameOf = (t: number) => TYPE_NAMES[t];
  const endOf = (k: number) => starts[k + 1] ?? info.streamEnd >>> 2; // block k's end, in words
  const attachments = () => readAttachments(buf, info.streamEnd, info.layout);

  if (opts.attachment !== undefined) {
    const a = attachments().find((x) => x.name === opts.attachment);
    if (!a)
      return {
        error: `No attachment named '${opts.attachment}'; run without arguments to list them`,
      };
    const { payload, ...meta } = a;
    let data = buf.subarray(payload, payload + a.bytes);
    let encoding: "text" | "zip" | "zlib" | "binary" = "binary";
    if (data.length >= 4 && data.readUInt32LE(0) === 0x04034b50) encoding = "zip";
    else if (data[0] === 0x78) {
      try {
        data = inflateSync(data);
        encoding = "zlib";
      } catch {
        // not zlib after all
      }
    }
    const text = data.toString("latin1").replace(/\0+$/, "");
    const printable = encoding !== "zip" && /^[\t\n\r\x20-\x7e\x80-\xff]*$/.test(text);
    if (printable && encoding === "binary") encoding = "text";
    return {
      ...base,
      ...meta,
      encoding,
      ...(printable ? { text: text.slice(0, MAX_TEXT) } : {}),
      ...(printable && text.length > MAX_TEXT ? { truncated: true } : {}),
    };
  }

  if (opts.key !== undefined) {
    const key = Number(opts.key);
    const i = Number.isInteger(key) ? blocks.byKey.get(key) : undefined;
    if (i === undefined) return { error: `No block with key ${opts.key}` };
    // the block's index in file order, by binary search on its start
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (starts[mid] < i) lo = mid + 1;
      else hi = mid;
    }
    const end = endOf(lo);
    const describe = (v: number): string | undefined => {
      const j = blocks.byKey.get(v);
      if (j !== undefined && v > 0xff) return `${hex(type(j))} ${nameOf(type(j)) ?? ""}`.trim();
      const s = info.strings.get(v);
      return s !== undefined && v > 0xff ? JSON.stringify(s) : undefined;
    };
    const words: Array<[number, string, string?]> = [];
    for (let k = 0; k < Math.min(end - i, MAX_WORDS); k++) {
      const d = k ? describe(w[i + k]) : undefined;
      words.push(d ? [k, hex(w[i + k], 8), d] : [k, hex(w[i + k], 8)]);
    }
    // words elsewhere holding this key; coordinates can collide with keys, so this may over-report
    const referencedBy: Array<{ key: number; type: string; word: number }> = [];
    for (let b = 0; b < starts.length; b++) {
      const s = starts[b];
      if (s === i || type(s) === 0x27) continue;
      const e = endOf(b);
      for (let k = 1; k < e - s && referencedBy.length < MAX_REFS; k++)
        if (w[s + k] === key) referencedBy.push({ key: w[s + 1], type: hex(type(s)), word: k });
      if (referencedBy.length >= MAX_REFS) break;
    }
    return {
      ...base,
      key,
      type: hex(type(i)),
      ...(nameOf(type(i)) ? { name: nameOf(type(i)) } : {}),
      byteOffset: i * 4,
      sizeWords: end - i,
      words,
      referencedBy,
      ...(end - i > MAX_WORDS || referencedBy.length >= MAX_REFS ? { truncated: true } : {}),
    };
  }

  if (opts.type !== undefined) {
    const t = Number(opts.type);
    if (!Number.isInteger(t) || t < 0 || t > 0xff)
      return { error: `'type' is a block type number such as 0x1B, not '${opts.type}'` };
    const of = blocks.starts.filter((s) => type(s) === t);
    const keys = [...blocks.byKey].filter(([, s]) => type(s) === t).map(([k]) => k);
    return {
      ...base,
      type: hex(t),
      ...(nameOf(t) ? { name: nameOf(t) } : {}),
      count: of.length,
      keys: keys.slice(0, MAX_LIST),
      ...(keys.length > MAX_LIST ? { truncated: true } : {}),
    };
  }

  const counts = new Map<number, number>();
  for (const s of blocks.starts) counts.set(type(s), (counts.get(type(s)) ?? 0) + 1);
  return {
    ...base,
    blockCount: blocks.starts.length,
    types: [...counts]
      .sort((a, b) => a[0] - b[0])
      .map(([t, count]) => ({ type: hex(t), ...(nameOf(t) ? { name: nameOf(t) } : {}), count })),
    attachments: attachments().map(({ payload: _, ...a }) => a),
  };
};
