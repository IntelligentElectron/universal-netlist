/**
 * An ODB++ job as its files: a folder, or a `.zip`, `.tgz` or `.tar` archive of one
 * (docs/odbpp-format.md §2). The job's root is the folder that holds `matrix/matrix`.
 * A file is named by its path under the root, in lower case, and a file stored
 * compressed (`.Z`) is read under its own name.
 */

import path from "node:path";
import { listDir, type FileReader } from "../../parsers/context.js";
import {
  gunzip,
  isGzip,
  isZip,
  tarEntries,
  zipEntries,
  zipNames,
  type ArchiveEntry,
} from "./archive.js";
import { isLzw, unlzw } from "./lzw.js";

export interface OdbJob {
  /** How the job is stored: a folder, or the extension of its archive. */
  readonly form: "folder" | ".zip" | ".tgz" | ".tar";
  /** Every file of the job, as its path under the root in lower case, without `.z`. */
  readonly names: readonly string[];
  /** A file's text, undefined where the job has no such file. Throws `OdbJobError` on a damaged file. */
  text(name: string): Promise<string | undefined>;
}

/** A job whose file cannot be read. The message is a plain sentence. */
export class OdbJobError extends Error {}

/** The extensions an archived job is published under, in any letter case. */
export const odbArchiveForm = (filePath: string): ".zip" | ".tgz" | ".tar" | undefined => {
  const name = filePath.toLowerCase();
  return name.endsWith(".zip")
    ? ".zip"
    : name.endsWith(".tgz") || name.endsWith(".tar.gz")
      ? ".tgz"
      : name.endsWith(".tar")
        ? ".tar"
        : undefined;
};

const MATRIX = /(^|\/)matrix\/matrix(\.z)?$/i;

/**
 * The folders a job has at its root.
 * shortcut: a tar stream whose first fifty files are under none of them is taken for no job,
 * so a job packed after fifty other files is not listed, though it is read when passed. Read
 * such streams whole if a real archive turns up that way; none of the 32 seen does.
 */
const JOB_FOLDERS = /(^|\/)(matrix|steps|misc|fonts|symbols)\//i;
const ENTRIES_BEFORE_GIVING_UP = 50;

/**
 * Whether an archive holds an ODB++ job, from its bytes or only its first ones: `true`,
 * `false`, or `undefined` where the bytes given do not settle it and more are needed.
 * A zip is judged whole, since its list of files is at its end.
 */
export const isOdbArchive = (
  form: ".zip" | ".tgz" | ".tar",
  bytes: Uint8Array,
  whole: boolean
): boolean | undefined => {
  if (form === ".zip") {
    if (!isZip(bytes)) return false;
    if (!whole) return undefined;
    const entries = zipEntries(bytes);
    return typeof entries !== "string" && entries.some((e) => MATRIX.test(e.name));
  }
  let tar = bytes;
  if (form === ".tgz") {
    if (!isGzip(bytes)) return false;
    const unpacked = gunzip(bytes, !whole);
    if (typeof unpacked === "string") return false;
    tar = unpacked;
  }
  const { entries, ended } = tarEntries(tar);
  if (entries.some((e) => MATRIX.test(e.name))) return true;
  if (
    entries.length >= ENTRIES_BEFORE_GIVING_UP &&
    !entries.slice(0, ENTRIES_BEFORE_GIVING_UP).some((e) => JOB_FOLDERS.test(e.name))
  )
    return false;
  return ended || whole ? false : undefined;
};

/**
 * Whether a zip archive holds an ODB++ job, from its last bytes alone. A number is the
 * count of last bytes that settles it, where the bytes given do not.
 */
export const isOdbZipTail = (tail: Uint8Array): boolean | number => {
  const names = zipNames(tail);
  if (typeof names === "number") return names;
  return typeof names !== "string" && names.some((name) => MATRIX.test(name));
};

/**
 * A file's own bytes. A file stored compressed is one of two things under the same `.Z`
 * name: the output of `compress`, or a zip archive of the one file (§2.3).
 */
const decode = (bytes: Uint8Array, name: string): string => {
  let plain: Uint8Array | string = bytes;
  if (isLzw(bytes)) plain = unlzw(bytes);
  else if (isZip(bytes)) {
    const entries = zipEntries(bytes);
    if (typeof entries === "string" || entries.length !== 1)
      plain = "its archive does not hold one file";
    else
      try {
        plain = entries[0].read();
      } catch {
        plain = "it is damaged";
      }
  }
  if (typeof plain === "string")
    throw new OdbJobError(`its file '${name}' is stored compressed and ${plain}`);
  return Buffer.from(plain.buffer, plain.byteOffset, plain.byteLength).toString("utf8");
};

const jobOf = (
  form: OdbJob["form"],
  members: ReadonlyMap<string, () => Promise<Uint8Array> | Uint8Array>
): OdbJob => ({
  form,
  names: [...members.keys()],
  text: async (name) => {
    const read = members.get(name.toLowerCase());
    if (!read) return undefined;
    let bytes: Uint8Array;
    try {
      bytes = await read();
    } catch (error) {
      if (error instanceof OdbJobError) throw error;
      throw new OdbJobError(
        `its file '${name}' could not be read: the job is cut short or damaged`
      );
    }
    return decode(bytes, name);
  },
});

/** A member's name under the root: lower case, `/` between parts, a `.z` ending dropped. */
const memberName = (relative: string): string => relative.toLowerCase().replace(/\.z$/, "");

/** The job in an archive's entries, the folders of the jobs where it holds several, or undefined where it holds none. */
const ofEntries = (
  form: ".zip" | ".tgz" | ".tar",
  entries: ArchiveEntry[]
): OdbJob | string[] | undefined => {
  const all = entries
    .filter((e) => MATRIX.test(e.name))
    .map((e) => e.name.replace(/matrix\/matrix(\.z)?$/i, ""));
  // a job's root is not inside another job's
  const roots = [...new Set(all)].filter(
    (root) => !all.some((other) => other !== root && root.startsWith(other))
  );
  if (!roots.length) return undefined;
  if (roots.length > 1) return roots.map((root) => root.replace(/\/$/, ""));
  const [root] = roots;
  const members = new Map<string, () => Uint8Array>();
  for (const entry of entries)
    if (entry.name.startsWith(root))
      members.set(memberName(entry.name.slice(root.length)), entry.read);
  return jobOf(form, members);
};

/** Whether a folder is a job: it holds `matrix/matrix`, plain or compressed, in any letter case. */
export const isOdbFolder = async (files: FileReader, folder: string): Promise<boolean> => {
  try {
    const matrix = (await listDir(files, folder)).find(
      (entry) => entry.isDirectory() && entry.name.toLowerCase() === "matrix"
    );
    return (
      !!matrix &&
      (await listDir(files, path.join(folder, matrix.name))).some(
        (entry) => entry.isFile() && /^matrix(\.z)?$/i.test(entry.name)
      )
    );
  } catch {
    return false; // not a folder, or one that cannot be listed
  }
};

/** Open the job in a folder. */
export const openOdbFolder = async (files: FileReader, folder: string): Promise<OdbJob> => {
  const members = new Map<string, () => Promise<Uint8Array>>();
  const walk = async (dir: string, under: string): Promise<void> => {
    for (const entry of await listDir(files, dir)) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, `${under}${entry.name}/`);
      else if (entry.isFile())
        members.set(memberName(under + entry.name), () => files.readFile(full));
    }
  };
  await walk(folder, "");
  return jobOf("folder", members);
};

/**
 * Open the job in an archive's bytes, or return a plain sentence on why it is not one.
 */
export const openOdbArchive = (
  form: ".zip" | ".tgz" | ".tar",
  bytes: Uint8Array,
  filePath: string
): OdbJob | string => {
  const name = path.basename(filePath);
  let entries: ArchiveEntry[];
  if (form === ".zip") {
    if (!isZip(bytes)) return `'${name}' is not a zip archive`;
    const listed = zipEntries(bytes);
    if (typeof listed === "string")
      return `'${name}' could not be read as a zip archive: ${listed}`;
    entries = listed;
  } else {
    let tar: Uint8Array | string = bytes;
    if (form === ".tgz") {
      if (!isGzip(bytes)) return `'${name}' is not a gzip archive`;
      tar = gunzip(bytes);
      if (typeof tar === "string") return `'${name}' could not be unpacked: ${tar}`;
    }
    const read = tarEntries(tar);
    // a job with some of its files gone would read as a board with part of its copper
    if (read.cut) return `'${name}' is cut short: the archive ends inside one of its files`;
    entries = read.entries;
  }
  const job = ofEntries(form, entries);
  if (!job) return `'${name}' holds no ODB++ job: no file 'matrix/matrix' is in the archive`;
  if (Array.isArray(job))
    return `'${name}' holds ${job.length} ODB++ jobs (${job.map((root) => `'${root}'`).join(", ")}), and a board is one job. Unpack the archive and pass the folder of the job to read.`;
  return job;
};
