/**
 * The raw records of an Altium .PcbDoc, for developers: its streams, the records of one
 * stream, one record, or one embedded file.
 */

import { inflateSync } from "node:zlib";
import {
  altiumVersion,
  headerCount,
  PRIMITIVE_STREAMS,
  readPrimitives,
  readStream,
  readTextRecords,
  type PcbDoc,
  type TextRecord,
} from "../../src/boards/altium/pcbdoc.js";

const MAX_LIST = 300;
const MAX_BLOCK_BYTES = 512;
const MAX_TEXT = 20000;

/** Text-record streams whose records open with a u16 kind number. */
const KIND_PREFIXED = new Set(["Rules6", "Dimensions6"]);

/**
 * Text-record streams, beside the violation streams. PrimitiveParameters is
 * one too; its Header counts parameter groups, not records.
 */
const TEXT_STREAMS = new Set([
  "Advanced Placer Options6",
  "Board6",
  "Classes6",
  "Components6",
  "ConstraintManager",
  "CustomMaskShapes",
  "CustomShapes",
  "Design Rule Checker Options6",
  "DifferentialPairs6",
  "Dimensions6",
  "EmbeddedBoards6",
  "ExtendedPrimitiveInformation",
  "FileVersionInfo",
  "FromTos6",
  "Models",
  "Nets6",
  "PadViaLibraryLinks",
  "Pin Swap Options6",
  "Polygons6",
  "PrimitiveParameters",
  "Rules6",
  "SignalClasses",
  "SmartUnions",
  "UniqueIDPrimitiveInformation",
  "ViaStructureManager",
  "ViaStructures",
  "WaivedViolations",
]);

/** A violation stream: one storage per violation type, its name cut to 31 characters. */
export const isViolationStream = (storage: string): boolean => /^T.*Viol/.test(storage);

const isTextStream = (storage: string): boolean =>
  TEXT_STREAMS.has(storage) || isViolationStream(storage);

/** The block that opens with the common primitive header, by stream. */
const mainBlock = (storage: string): number => (storage === "Pads6" ? 4 : 0);

export interface PcbDocAttachment {
  name: string;
  bytes: number;
  /** The embedded file's own name, for a 3D model. */
  file?: string;
}

type Base = { fileName: string; format: "Altium PcbDoc"; altiumVersion?: string };

export type PcbDocObjectResult = Base &
  (
    | {
        streams: Array<{ name: string; bytes: number; records?: number }>;
        attachments: PcbDocAttachment[];
      }
    | { type: string; count: number; names?: string[]; truncated?: boolean }
    | { key: string; properties: TextRecord; kind?: number }
    | {
        key: string;
        layer: number;
        net?: string;
        component?: string;
        polygon?: number;
        blocks: Array<{ bytes: number; hex: string }>;
        truncated?: boolean;
      }
    | (PcbDocAttachment & {
        encoding: "text" | "zlib" | "binary";
        text?: string;
        truncated?: boolean;
      })
  );

/** The records of a text stream, or undefined when the stream is absent or does not walk. */
const textRecords = (doc: PcbDoc, storage: string) => {
  const data = readStream(doc, `${storage}/Data`);
  if (!data) return undefined;
  const records = readTextRecords(data, KIND_PREFIXED.has(storage));
  return typeof records === "string" ? undefined : records;
};

/** How many records a stream holds: decoded where its framing is known, else its Header's count. */
const recordCount = (doc: PcbDoc, storage: string): number | undefined => {
  const data = readStream(doc, `${storage}/Data`);
  if (!data) return undefined;
  const layout = PRIMITIVE_STREAMS[storage];
  if (layout) {
    const records = readPrimitives(data, layout);
    return typeof records === "string" ? undefined : records.length;
  }
  if (isTextStream(storage)) return textRecords(doc, storage)?.length;
  return headerCount(doc, storage);
};

/** Every storage that holds a Data stream and every stream at the top level, in name order. */
const storages = (doc: PcbDoc): Array<{ name: string; bytes: number }> =>
  [...doc.streams]
    .filter(([p]) => !p.includes("/") || /^[^/]+\/Data$/.test(p))
    .map(([p, { size }]) => ({ name: p.replace(/\/Data$/, ""), bytes: size }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

const attachments = (doc: PcbDoc): PcbDocAttachment[] => {
  const models = textRecords(doc, "Models") ?? [];
  const list: PcbDocAttachment[] = [];
  for (const [p, { size }] of doc.streams) {
    const model = p.match(/^Models\/(\d+)$/);
    if (!model) continue;
    const file = models[Number(model[1])]?.fields.NAME;
    list.push({ name: p, bytes: size, ...(file ? { file } : {}) });
  }
  list.sort((a, b) => Number(a.name.slice(7)) - Number(b.name.slice(7)));
  const fonts = doc.streams.get("EmbeddedFonts6/Data");
  if (fonts?.size) list.push({ name: "EmbeddedFonts6/Data", bytes: fonts.size });
  return list;
};

export const queryPcbDocObject = (
  doc: PcbDoc,
  fileName: string,
  opts: { key?: string; type?: string; attachment?: string }
): PcbDocObjectResult | { error: string } => {
  const version = altiumVersion(doc);
  const base: Base = {
    fileName,
    format: "Altium PcbDoc",
    ...(version ? { altiumVersion: version } : {}),
  };

  if (opts.attachment !== undefined) {
    const meta = attachments(doc).find((a) => a.name === opts.attachment);
    if (!meta)
      return {
        error: `No attachment named '${opts.attachment}'; run without arguments to list them`,
      };
    let data = readStream(doc, meta.name) ?? Buffer.alloc(0);
    let encoding: "text" | "zlib" | "binary" = "binary";
    if (data[0] === 0x78) {
      try {
        data = inflateSync(data);
        encoding = "zlib";
      } catch {
        // not zlib after all
      }
    }
    const text = data.toString("latin1").replace(/\0+$/, "");
    const printable = /^[\t\n\r\x20-\x7e\x80-\xff]*$/.test(text);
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
    const match = opts.key.match(/^(.+)#(\d+)$/);
    if (!match)
      return { error: `'key' is a stream and a record index such as Pads6#167, not '${opts.key}'` };
    const [, storage, at] = match;
    const index = Number(at);
    const data = readStream(doc, `${storage}/Data`);
    if (!data)
      return {
        error: `No stream named '${storage}'; run without arguments to list them`,
      };
    const none = (count: number) => ({
      error: `${storage} holds ${count} record${count === 1 ? "" : "s"}, numbered from 0; there is no record ${index}`,
    });
    const layout = PRIMITIVE_STREAMS[storage];
    if (layout) {
      const records = readPrimitives(data, layout);
      if (typeof records === "string") return { error: `${storage}: ${records}` };
      const record = records[index];
      if (!record) return none(records.length);
      const head = record.blocks[mainBlock(storage)];
      const u16 = (offset: number) =>
        head.length >= offset + 2 ? head.readUInt16LE(offset) : 0xffff;
      const net = u16(3);
      const polygon = u16(5);
      const component = u16(7);
      const netName = net === 0xffff ? undefined : textRecords(doc, "Nets6")?.[net]?.fields.NAME;
      const refdes =
        component === 0xffff
          ? undefined
          : textRecords(doc, "Components6")?.[component]?.fields.SOURCEDESIGNATOR;
      return {
        ...base,
        key: opts.key,
        layer: head[0] ?? 0,
        ...(netName !== undefined ? { net: netName } : {}),
        ...(refdes !== undefined ? { component: refdes } : {}),
        ...(polygon !== 0xffff ? { polygon } : {}),
        blocks: record.blocks.map((b) => ({
          bytes: b.length,
          hex: b.subarray(0, MAX_BLOCK_BYTES).toString("hex"),
        })),
        ...(record.blocks.some((b) => b.length > MAX_BLOCK_BYTES) ? { truncated: true } : {}),
      };
    }
    if (!isTextStream(storage))
      return {
        error: `${storage} is not a stream whose records are decoded; 'key' reads the text-record streams and ${Object.keys(PRIMITIVE_STREAMS).join(", ")}`,
      };
    const records = textRecords(doc, storage);
    if (!records) return { error: `${storage} does not read as text records` };
    const record = records[index];
    if (!record) return none(records.length);
    return {
      ...base,
      key: opts.key,
      properties: record.fields,
      ...(record.kind !== undefined ? { kind: record.kind } : {}),
    };
  }

  if (opts.type !== undefined) {
    if (!doc.streams.has(`${opts.type}/Data`))
      return {
        error: `No stream named '${opts.type}'; run without arguments to list them`,
      };
    const count = recordCount(doc, opts.type);
    if (count === undefined) return { error: `${opts.type} does not read as records` };
    const records = isTextStream(opts.type) ? textRecords(doc, opts.type) : undefined;
    const names = records?.some((r) => r.fields.NAME !== undefined)
      ? records.map((r) => r.fields.NAME ?? "")
      : undefined;
    return {
      ...base,
      type: opts.type,
      count,
      ...(names ? { names: names.slice(0, MAX_LIST) } : {}),
      ...(names && names.length > MAX_LIST ? { truncated: true } : {}),
    };
  }

  return {
    ...base,
    streams: storages(doc).map((stream) => {
      const records = recordCount(doc, stream.name);
      return { ...stream, ...(records !== undefined ? { records } : {}) };
    }),
    attachments: attachments(doc),
  };
};
