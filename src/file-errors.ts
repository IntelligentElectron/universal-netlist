/**
 * File-system failures in plain words.
 *
 * Node reports a missing file, a folder, or a denied permission as an error
 * whose message is its own system text (`ENOENT: no such file or directory,
 * open '…'`). A tool result carries one sentence instead, naming the path and
 * saying what it is. A failure that is no file-system one passes through as it is.
 */

import { readPrefix, type FileReader } from "./parsers/context.js";
import { noteFailureCause } from "./telemetry/failure-cause.js";

/** A Node system error: its code and, when the call named one, its path. */
interface SystemError {
  code: string;
  path?: string;
  syscall?: string;
}

const isSystemError = (error: unknown): error is SystemError =>
  typeof error === "object" &&
  error !== null &&
  typeof (error as { code?: unknown }).code === "string" &&
  /^(E[A-Z]+|ERR_INVALID_ARG_VALUE)$/.test((error as { code: string }).code);

/** What the call did with the path: read a file, write one, or search a folder. */
export type Role = "read" | "write" | "search";

/** A path shown in a message: the whole of it when it is short, its ends when it is long. */
export const shown = (text: string, max = 200): string =>
  text.length <= max ? text : `${text.slice(0, max / 2)}…${text.slice(-max / 2)}`;

/**
 * The sentence for a file-system failure on `fallbackPath` (or on the path the
 * error names), read or written; undefined when the error is no file-system one.
 */
export const fileErrorMessage = (
  error: unknown,
  fallbackPath: string,
  role: Role = "read"
): string | undefined => {
  if (!isSystemError(error)) return undefined;
  const p = `'${shown(error.path ?? fallbackPath)}'`;
  switch (error.code) {
    case "ENOENT":
      return role === "write"
        ? `The folder of ${p} does not exist.`
        : role === "search"
          ? `Folder not found: ${p}.`
          : `File not found: ${p}.`;
    case "EISDIR":
      return role === "write"
        ? `${p} is a folder; the output is the path of a file.`
        : `${p} is a folder, not a file.`;
    case "ENOTDIR":
      return error.syscall === "scandir" || error.syscall === "opendir"
        ? `${p} is a file, not a folder.`
        : `${p} does not exist: a part of it before the end is a file, not a folder.`;
    case "EACCES":
    case "EPERM":
      return `Permission to ${role === "write" ? "write" : "read"} ${p} is denied.`;
    case "ELOOP":
      return `${p} is a loop of symbolic links.`;
    case "ENAMETOOLONG":
      return `The path ${p} is longer than the file system allows.`;
    case "ENOTREG":
      return `${p} is not a regular file: it is a pipe, a socket or a device.`;
    case "ERR_INVALID_ARG_VALUE":
      // Node raises this code for any bad argument; only a NUL makes it the path's fault
      return fallbackPath.includes("\0")
        ? `'${shown(fallbackPath.replace(/\0/g, "\\0"))}' is not a path: it holds a NUL character.`
        : undefined;
    case "EROFS":
      return `${p} is on a read-only file system.`;
    case "ENOSPC":
      return `The disk holding ${p} is full.`;
    default:
      return undefined;
  }
};

/**
 * Why a design path cannot be opened as a file, or undefined when it can: it
 * is missing, a folder, unreadable, or a pipe or device. Read before the
 * format is guessed from the name, so a missing path is not reported as a
 * project with no schematic.
 */
export const openError = async (files: FileReader, path: string): Promise<string | undefined> => {
  try {
    await readPrefix(files, path, 1);
    return undefined;
  } catch (error) {
    return fileErrorMessage(error, path);
  }
};

/** Why a search of the folder `path` failed: the plain sentence for a file-system failure. */
export const searchFailure = (error: unknown, path: string): string => {
  const message = errorMessage(error, path, "search");
  return fileErrorMessage(error, path) ? message : `Failed to search '${path}': ${message}`;
};

/** The message for any failure on `path`: the plain sentence for a file-system one, else its own. */
export const errorMessage = (error: unknown, path: string, role: Role = "read"): string => {
  const plain = fileErrorMessage(error, path, role);
  if (plain === undefined) return error instanceof Error ? error.message : String(error);
  // the system error stays the failure telemetry records
  noteFailureCause(new Error(plain, { cause: error }));
  return plain;
};

/**
 * Why a path argument is refused before anything is read, or undefined when
 * it is not: a URL, which would resolve as a relative path named `file:`, or a
 * file named with a trailing slash, which names a folder. `resolved` is the
 * path the argument resolves to.
 */
export const pathArgumentError = async (
  name: string,
  given: string,
  resolved: string,
  files: FileReader
): Promise<string | undefined> => {
  if (/^[a-z][a-z0-9+.-]+:\/\//i.test(given)) {
    const local = /^file:\/\//i.test(given) ? ` Pass the path itself, without "file://".` : "";
    return `'${shown(given)}' is a URL, and "${name}" takes a path.${local}`;
  }
  if (!/[\\/]$/.test(given) || given.replace(/[\\/]+$/, "") === "") return undefined;
  try {
    await readPrefix(files, resolved, 1);
  } catch {
    return undefined; // no file: a folder, or a failure the tool reports itself
  }
  return `'${shown(given)}' ends with a slash, which names a folder, but it is a file. Pass it without the slash.`;
};
