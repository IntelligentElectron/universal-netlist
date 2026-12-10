/**
 * What a parser reads through, and the settings it would otherwise take from
 * the environment.
 *
 * Every parser reads design files through a `FileReader`, so a host can serve
 * them from somewhere other than the local disk (cloud storage, an archive, an
 * in-memory upload). The default reader is Node's `fs`, which keeps the MCP
 * server and the CLI reading the disk as before.
 *
 * `KICAD_CLI_PATH`, `KICAD_CLI_TIMEOUT`, `UNIVERSAL_NETLIST_DSN_PASSWORD` and
 * `UNIVERSAL_NETLIST_DSN_PASSWORD_FILE` are read in one place,
 * `parserContextFromEnvironment`. A library host passes the same settings as
 * options instead.
 */

import { constants, readFileSync } from "node:fs";
import { access, open, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

// =============================================================================
// File reader
// =============================================================================

/** One name in a directory listing. */
export interface DirEntry {
  readonly name: string;
  isFile(): boolean;
  isDirectory(): boolean;
}

/**
 * Where a parser reads design files from. Paths are absolute, in the host's
 * own form. A path that does not exist should fail with an error whose `code`
 * is `ENOENT`, and one the reader may not open with `EACCES`, as Node's do.
 */
export interface FileReader {
  /** A file's whole content. */
  readFile(path: string): Promise<Uint8Array>;
  /** Whether a readable file exists at the path. */
  exists(path: string): Promise<boolean>;
  /**
   * A directory's entries, without `.` and `..`. Only `list_schematics` walks
   * directories, so a reader without it can answer every other tool.
   */
  listDir?(path: string): Promise<DirEntry[]>;
  /**
   * The first `length` bytes of a file, or fewer when it is shorter. Discovery
   * reads a document's magic number with it; without it the whole file is read.
   */
  readPrefix?(path: string, length: number): Promise<Uint8Array>;
  /**
   * The last `length` bytes of a file, or the whole file when it is shorter. A zip
   * archive lists its files at its end, and board discovery reads that list with it;
   * without it the whole file is read.
   */
  readSuffix?(path: string, length: number): Promise<Uint8Array>;
  /**
   * A stamp that changes whenever the file does (its size, modification time and
   * inode on the local disk). A cache compares it instead of reading the whole
   * file again; without it the cache compares the bytes.
   */
  stamp?(path: string): Promise<string>;
}

/**
 * Refuse a path that is no regular file before opening it: a folder fails with
 * `EISDIR`, and a pipe or a device, which would block the open or never end,
 * with `ENOTREG`. Both errors carry the path.
 */
const regularFile = async (path: string): Promise<void> => {
  const info = await stat(path);
  if (info.isFile()) return;
  const code = info.isDirectory() ? "EISDIR" : "ENOTREG";
  throw Object.assign(new Error(`${code}: not a regular file, open '${path}'`), {
    code,
    path,
    syscall: "open",
  });
};

/** The local disk, through Node's `fs`. */
export const nodeFileReader: FileReader = Object.freeze({
  readFile: async (path: string) => {
    await regularFile(path);
    return readFile(path);
  },
  exists: async (path: string) => {
    try {
      await access(path, constants.R_OK);
      return true;
    } catch {
      return false;
    }
  },
  // A link to a file lists as that file, so a search finds a design or board linked
  // into a folder. A link to a folder is not followed: with no depth limit a link back
  // up the tree would never end.
  listDir: async (path: string) =>
    Promise.all(
      (await readdir(path, { withFileTypes: true })).map(async (entry): Promise<DirEntry> => {
        if (!entry.isSymbolicLink?.()) return entry;
        const target = await stat(join(path, entry.name)).catch(() => undefined);
        return target?.isFile()
          ? { name: entry.name, isFile: () => true, isDirectory: () => false }
          : entry;
      })
    ),
  // shortcut: a same-size rewrite in place within one modification-time tick keeps the
  // stamp; compare a content hash instead if a tool that rewrites boards that fast appears.
  stamp: async (path: string) => {
    const info = await stat(path);
    return `${info.size}:${info.mtimeMs}:${info.ctimeMs}:${info.ino}`;
  },
  readPrefix: async (path: string, length: number) => {
    await regularFile(path);
    const handle = await open(path, "r");
    try {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  },
  readSuffix: async (path: string, length: number) => {
    await regularFile(path);
    const handle = await open(path, "r");
    try {
      const { size } = await handle.stat();
      const buffer = Buffer.alloc(Math.min(length, size));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, size - buffer.length);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  },
});

/** A file's text, decoded as UTF-8 the way `readFile(path, "utf-8")` does. */
export const readText = async (files: FileReader, path: string): Promise<string> => {
  const bytes = await files.readFile(path);
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf-8");
};

/** A file's first bytes, through `readPrefix` when the reader has it. */
export const readPrefix = async (
  files: FileReader,
  path: string,
  length: number
): Promise<Uint8Array> =>
  files.readPrefix
    ? files.readPrefix(path, length)
    : (await files.readFile(path)).subarray(0, length);

/** A file's last bytes, through `readSuffix` when the reader has it. */
export const readSuffix = async (
  files: FileReader,
  path: string,
  length: number
): Promise<Uint8Array> => {
  if (files.readSuffix) return files.readSuffix(path, length);
  const bytes = await files.readFile(path);
  return bytes.subarray(Math.max(0, bytes.length - length));
};

/**
 * A reader that reads each file once: a repeated `readFile` of the same path
 * shares the first read, and `readPrefix` is answered from a whole read when the
 * reader has no `readPrefix` of its own. One design load reads its main file to
 * list variants and again to parse, and Altium discovery sniffs each `.SchDoc`
 * before the parse reads it, so a load wraps its reader in this.
 */
export const readOnce = (files: FileReader): FileReader => {
  const reads = new Map<string, Promise<Uint8Array>>();
  /** Paths whose read has succeeded. */
  const done = new Set<string>();
  const readFile = (path: string): Promise<Uint8Array> => {
    let read = reads.get(path);
    if (!read) {
      read = files.readFile(path);
      reads.set(path, read);
      // A failed read is not kept, so a retry reads again.
      read.then(
        () => done.add(path),
        () => reads.delete(path)
      );
    }
    return read;
  };
  return {
    readFile,
    exists: (path) => (done.has(path) ? Promise.resolve(true) : files.exists(path)),
    ...(files.listDir ? { listDir: (path: string) => files.listDir!(path) } : {}),
    readPrefix: async (path, length) =>
      files.readPrefix && !reads.has(path)
        ? files.readPrefix(path, length)
        : (await readFile(path)).subarray(0, length),
    ...(files.readSuffix
      ? { readSuffix: (path: string, length: number) => files.readSuffix!(path, length) }
      : {}),
    ...(files.stamp ? { stamp: (path: string) => files.stamp!(path) } : {}),
  };
};

/**
 * Whether a design or board search skips a subfolder that failed to list, for
 * any reason: one it may not read, one that vanished mid-walk, a link loop, or
 * a system folder that refuses listing. The folder the search starts at is
 * never skipped, so its failure reaches the caller.
 */
export const skipsFolder = (_error: unknown, depth: number): boolean => depth > 0;

/** How long a design or board search walks folders before it answers with what it found. */
export const SEARCH_SECONDS = 30;

/**
 * `files`, with a `listDir` that lists every folder as empty once `seconds`
 * have passed, so a search of a whole disk ends with what it found by then.
 * `cut()` says whether a folder went unlisted.
 */
export const searchBoundedReader = (
  files: FileReader,
  seconds = SEARCH_SECONDS,
  now: () => number = Date.now
): { files: FileReader; cut: () => boolean } => {
  const deadline = now() + seconds * 1000;
  let cut = false;
  const listDir = files.listDir;
  return {
    files: {
      ...files,
      ...(listDir && {
        listDir: async (path: string) => {
          if (now() < deadline) return listDir(path);
          cut = true;
          return [];
        },
      }),
    },
    cut: () => cut,
  };
};

/** The note a search cut by `searchBoundedReader` carries. */
export const searchCutNote = (found: string): string =>
  `The search stopped after ${SEARCH_SECONDS} seconds, with folders left unread, and lists the ${found} found by then; one whose files sit in an unread folder may show as incomplete. Name a narrower folder to search all of it.`;

/** A directory's entries, or an error saying this reader cannot list one. */
export const listDir = (files: FileReader, path: string): Promise<DirEntry[]> => {
  if (!files.listDir) {
    return Promise.reject(
      new Error("This file reader cannot list directories, so it cannot search for designs")
    );
  }
  return files.listDir(path);
};

// =============================================================================
// Parser context
// =============================================================================

/** One password to try on a protected OrCAD design, and where it came from. */
export interface DsnPassword {
  /** Where the password came from, named in messages instead of the password. */
  readonly source: string;
  readonly password: string;
}

/** The passwords a protected OrCAD design is opened with. */
export interface DsnPasswords {
  /**
   * The passwords to try, in order. Called only when a design is protected, so
   * a password file that cannot be read fails that design and nothing else.
   */
  list(): readonly DsnPassword[];
  /** Where a user configures them, as messages name it ("set …"). */
  readonly configuredBy: string;
}

/** How to find and run `kicad-cli` for a KiCad design with no saved `.net`. */
export interface KicadCliOptions {
  /** The binary to run. Omitted, the platform's install locations, then PATH. */
  readonly path?: string;
  /** Milliseconds an export may take. Default 120000. */
  readonly timeoutMs?: number;
}

/** Everything a parser reads through or is configured by. */
export interface ParserContext {
  readonly files: FileReader;
  /** `false` when `kicad-cli` must not run, as for files it cannot see. */
  readonly kicadCli: KicadCliOptions | false;
  readonly dsnPasswords: DsnPasswords;
}

export const KICAD_CLI_PATH = "KICAD_CLI_PATH";
export const KICAD_CLI_TIMEOUT = "KICAD_CLI_TIMEOUT";
export const DSN_PASSWORD = "UNIVERSAL_NETLIST_DSN_PASSWORD";
/** A file of passwords, one per line. */
export const DSN_PASSWORD_FILE = "UNIVERSAL_NETLIST_DSN_PASSWORD_FILE";

/** No passwords; a protected design names the option that supplies them. */
export const passwordList = (
  passwords: readonly string[] = [],
  configuredBy = "secrets.dsnPasswords"
): DsnPasswords => ({
  list: () =>
    passwords.map((password, index) => ({ source: `${configuredBy}[${index}]`, password })),
  configuredBy,
});

/**
 * The passwords the environment configures: the variable's, then each line of
 * the file's. Read each time a protected design opens, so a changed file
 * applies without a restart.
 */
export const dsnPasswordsFromEnvironment = (
  env: NodeJS.ProcessEnv = process.env
): DsnPasswords => ({
  list: () => {
    const passwords: DsnPassword[] = [];
    const password = env[DSN_PASSWORD];
    if (password) passwords.push({ source: DSN_PASSWORD, password });
    const file = env[DSN_PASSWORD_FILE];
    if (file) {
      let text: string;
      try {
        text = readFileSync(file, "utf-8").replace(/^\uFEFF/, "");
      } catch (error) {
        throw new Error(`Cannot read ${DSN_PASSWORD_FILE}: ${(error as Error).message}`);
      }
      text.split(/\r?\n/).forEach((line, index) => {
        if (line)
          passwords.push({ source: `${DSN_PASSWORD_FILE} line ${index + 1}`, password: line });
      });
    }
    return passwords;
  },
  configuredBy: `${DSN_PASSWORD} or ${DSN_PASSWORD_FILE}`,
});

/** The `kicad-cli` settings the environment configures. */
export const kicadCliFromEnvironment = (env: NodeJS.ProcessEnv = process.env): KicadCliOptions => {
  const timeout = Number(env[KICAD_CLI_TIMEOUT]);
  return {
    ...(env[KICAD_CLI_PATH] ? { path: env[KICAD_CLI_PATH] } : {}),
    ...(Number.isFinite(timeout) && timeout > 0 ? { timeoutMs: timeout } : {}),
  };
};

/**
 * The local disk and every setting the environment configures: what the MCP
 * server and the CLI run with, and what a parser uses when its caller passes
 * no context.
 */
export const parserContextFromEnvironment = (
  env: NodeJS.ProcessEnv = process.env
): ParserContext => ({
  files: nodeFileReader,
  kicadCli: kicadCliFromEnvironment(env),
  dsnPasswords: dsnPasswordsFromEnvironment(env),
});

/** The context a caller passed, or the environment's. */
export const contextOrDefault = (context?: ParserContext): ParserContext =>
  context ?? parserContextFromEnvironment();
