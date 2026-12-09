/**
 * The files of a `.zip`, `.tar` or `.tgz` archive, as an ODB++ job is published
 * (docs/odbpp-format.md §2). Each entry is read when asked for.
 */

import { constants, gunzipSync, inflateRawSync } from "node:zlib";

export interface ArchiveEntry {
  /** The path inside the archive, with `/` between its parts. */
  readonly name: string;
  /** The entry's bytes; throws when the archive is damaged there. */
  read(): Uint8Array;
}

const MAX_ENTRY_BYTES = 512 * 2 ** 20;
const view = (bytes: Uint8Array): Buffer =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Whether the bytes begin as a zip archive. */
export const isZip = (bytes: Uint8Array): boolean =>
  bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05);

/** Whether the bytes begin as a gzip stream. */
export const isGzip = (bytes: Uint8Array): boolean => bytes[0] === 0x1f && bytes[1] === 0x8b;

/**
 * The files of a zip archive, from its central directory, or an error message.
 * shortcut: a zip64 archive (over 4 GB or 65,535 entries) is refused, read its extra
 * records if a job ever comes that large.
 */
export const zipEntries = (bytes: Uint8Array): ArchiveEntry[] | string => {
  const buf = view(bytes);
  // the end record is the last 22 bytes, or sits before a comment of up to 65,535
  let end = -1;
  for (let p = buf.length - 22; p >= 0 && p >= buf.length - 22 - 0xffff; p--)
    if (buf.readUInt32LE(p) === 0x06054b50) {
      end = p;
      break;
    }
  if (end < 0) return "its list of files is missing: the archive is cut short";
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  if (count === 0xffff || p === 0xffffffff) return "it is larger than this reader reads";
  const entries: ArchiveEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50)
      return "its list of files is damaged";
    const method = buf.readUInt16LE(p + 10);
    const packed = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLength = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLength).replaceAll("\\", "/");
    p += 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    if (name.endsWith("/")) continue;
    entries.push({
      name,
      read: () => {
        if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50)
          throw new Error("damaged");
        const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
        const raw = buf.subarray(start, start + packed);
        if (raw.length !== packed || size > MAX_ENTRY_BYTES) throw new Error("damaged");
        if (method === 0) return raw;
        if (method !== 8) throw new Error("compressed in a way this reader does not read");
        return inflateRawSync(raw, { maxOutputLength: Math.max(1, size) });
      },
    });
  }
  return entries;
};

/**
 * The names of a zip archive's files, read from its last bytes alone: the end record and
 * the list of files before it. A number is the count of last bytes the list needs, where
 * the bytes given hold only part of it.
 */
export const zipNames = (tail: Uint8Array): string[] | number | string => {
  const buf = view(tail);
  let end = -1;
  for (let p = buf.length - 22; p >= 0 && p >= buf.length - 22 - 0xffff; p--)
    if (buf.readUInt32LE(p) === 0x06054b50) {
      end = p;
      break;
    }
  if (end < 0) return "its list of files is missing: the archive is cut short";
  const count = buf.readUInt16LE(end + 10);
  const size = buf.readUInt32LE(end + 12);
  if (count === 0xffff || size === 0xffffffff) return "it is larger than this reader reads";
  // the list ends where the end record begins, whatever comes before the archive
  let p = end - size;
  if (p < 0) return buf.length - p;
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > end || buf.readUInt32LE(p) !== 0x02014b50) return "its list of files is damaged";
    const nameLength = buf.readUInt16LE(p + 28);
    names.push(buf.toString("utf8", p + 46, p + 46 + nameLength).replaceAll("\\", "/"));
    p += 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return names;
};

const octal = (buf: Buffer, from: number, length: number): number =>
  parseInt(
    buf
      .toString("latin1", from, from + length)
      .replace(/\0.*$/, "")
      .trim() || "0",
    8
  );
const text = (buf: Buffer, from: number, length: number): string =>
  buf.toString("utf8", from, from + length).replace(/\0.*$/, "");

/**
 * The files of a tar stream. `ended` says the stream's end blocks were reached, and `cut`
 * that the bytes stop inside a file or a header: a listing reads only the start of a
 * stream, and a stream read whole that is `cut` is damaged.
 */
export const tarEntries = (
  bytes: Uint8Array
): { entries: ArchiveEntry[]; ended: boolean; cut: boolean } => {
  const buf = view(bytes);
  const entries: ArchiveEntry[] = [];
  let longName: string | undefined;
  let p = 0;
  for (; p + 512 <= buf.length;) {
    if (buf[p] === 0) return { entries, ended: true, cut: false }; // the end blocks
    const type = String.fromCharCode(buf[p + 156] || 0x30);
    // a link, a device or a folder has no bytes after its header, whatever size it states:
    // one real archive states a size on each folder
    const size = type >= "1" && type <= "6" ? 0 : octal(buf, p + 124, 12);
    const start = p + 512;
    const within = start + size <= buf.length;
    if (type === "L" || type === "x") {
      // a GNU long name, or a pax record `<length> path=<name>\n`, for the entry that follows
      if (!within) return { entries, ended: false, cut: true };
      const body = text(buf, start, size);
      longName = type === "L" ? body : (/^\d+ path=(.*)$/m.exec(body)?.[1] ?? longName);
    } else {
      const prefix =
        buf.toString("latin1", p + 257, p + 262) === "ustar" ? text(buf, p + 345, 155) : "";
      const name = longName ?? (prefix ? `${prefix}/` : "") + text(buf, p, 100);
      longName = undefined;
      if (type === "0" || type === "7")
        entries.push({
          name: name.replace(/^\.\//, ""),
          read: () => {
            if (!within) throw new Error("cut short");
            return buf.subarray(start, start + size);
          },
        });
      if (!within) return { entries, ended: false, cut: true };
    }
    p = start + Math.ceil(size / 512) * 512;
  }
  return { entries, ended: false, cut: p < buf.length };
};

/**
 * The bytes of a gzip stream, or an error message. `partial` takes what the given bytes
 * hold of a stream that goes on after them, up to 256 MiB: a listing reads the first
 * megabyte of a stream at most, which no real archive unpacks further than that.
 */
export const gunzip = (bytes: Uint8Array, partial = false): Uint8Array | string => {
  try {
    return gunzipSync(bytes, {
      ...(partial ? { finishFlush: constants.Z_SYNC_FLUSH } : {}),
      maxOutputLength: partial ? 256 * 2 ** 20 : 2 ** 31 - 1,
    });
  } catch {
    return "it is cut short or damaged";
  }
};
