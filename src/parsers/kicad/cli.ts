/**
 * Locate and invoke `kicad-cli` to export a resolved netlist.
 *
 * This is the impure shell around KiCad. The preferred path is to parse a
 * committed `.net` export (see index.ts); this module is the runtime fallback
 * used when only raw `.kicad_sch` files are available and KiCad is installed.
 *
 * Resolution order for the binary:
 *   1. The configured path (`KICAD_CLI_PATH`, or the `kicadCli.path` option)
 *   2. Known per-platform install locations
 *   3. `kicad-cli` on the system PATH
 */

import { execFile } from "node:child_process";
import { childEnvironment } from "../../child-environment.js";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isExecutable } from "./fs-utils.js";
import { kicadCliFromEnvironment, type KicadCliOptions } from "../context.js";

const execFileAsync = promisify(execFile);

/** Default timeout (ms) for a kicad-cli export; override with KICAD_CLI_TIMEOUT. */
const DEFAULT_EXPORT_TIMEOUT_MS = 120_000;

/** Resolve the export timeout, falling back to the default for unset/invalid values. */
const exportTimeoutMs = (options: KicadCliOptions): number => {
  const configured = options.timeoutMs;
  return configured !== undefined && Number.isFinite(configured) && configured > 0
    ? configured
    : DEFAULT_EXPORT_TIMEOUT_MS;
};

/** Per-platform default install locations for the kicad-cli binary. */
const PLATFORM_DEFAULTS: Record<string, string[]> = {
  darwin: ["/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli"],
  win32: [
    "C:/Program Files/KiCad/10.0/bin/kicad-cli.exe",
    "C:/Program Files/KiCad/9.0/bin/kicad-cli.exe",
    "C:/Program Files/KiCad/8.0/bin/kicad-cli.exe",
  ],
  linux: ["/usr/bin/kicad-cli", "/usr/local/bin/kicad-cli"],
};

/**
 * Resolve a usable `kicad-cli` command. Returns the first candidate that exists,
 * falling back to the bare name `kicad-cli` (resolved against PATH at exec time).
 * Returns null only when an explicit path is configured but missing.
 */
export const resolveKicadCli = async (
  options: KicadCliOptions = kicadCliFromEnvironment()
): Promise<string | null> => {
  const override = options.path;
  if (override) {
    return (await isExecutable(override)) ? override : null;
  }

  for (const candidate of PLATFORM_DEFAULTS[process.platform] ?? []) {
    if (await isExecutable(candidate)) return candidate;
  }

  // Fall back to PATH lookup; execFile will error if it is not installed.
  return "kicad-cli";
};

/** True when a kicad-cli binary appears to be available. */
export const isKicadCliAvailable = async (
  options: KicadCliOptions = kicadCliFromEnvironment()
): Promise<boolean> => {
  const cli = await resolveKicadCli(options);
  if (cli === null) return false;
  if (cli === "kicad-cli") {
    try {
      await execFileAsync(cli, ["version"], { env: childEnvironment() });
      return true;
    } catch {
      return false;
    }
  }
  return true;
};

/**
 * Generate a kicadsexpr netlist for a root `.kicad_sch` and return its contents.
 * Writes to a temporary file (kicad-cli requires an output path), reads it back,
 * and cleans up. Throws if kicad-cli is unavailable or the export fails.
 */
export const exportNetlist = async (
  rootSchematicPath: string,
  options: KicadCliOptions = kicadCliFromEnvironment()
): Promise<string> => {
  const cli = await resolveKicadCli(options);
  if (cli === null) {
    throw new Error(
      `kicad-cli not found at KICAD_CLI_PATH="${options.path}". ` +
        `Unset it or point it at a valid kicad-cli binary.`
    );
  }

  const timeout = exportTimeoutMs(options);
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "kicad-netlist-"));
  const outPath = path.join(tmpDir, "netlist.net");
  try {
    await execFileAsync(
      cli,
      ["sch", "export", "netlist", "--format", "kicadsexpr", "-o", outPath, rootSchematicPath],
      { timeout, env: childEnvironment() }
    );
    return await readFile(outPath, "utf-8");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // execFile sets `killed` when it terminates the process on timeout, and
    // attaches the child's `stderr` (its own diagnostics) on any failure.
    const isObj = typeof error === "object" && error !== null;
    const timedOut = isObj && "killed" in error && Boolean((error as { killed?: boolean }).killed);
    const stderr =
      isObj && "stderr" in error ? String((error as { stderr?: unknown }).stderr).trim() : "";
    const suffix = timedOut
      ? ` (timed out after ${timeout}ms; raise KICAD_CLI_TIMEOUT for very large designs)`
      : stderr
        ? `\nkicad-cli stderr: ${stderr}`
        : "";
    // The command line, its temp folder and the install path stay in the cause,
    // which telemetry records; the message names the file alone.
    const name = path.basename(rootSchematicPath);
    throw new Error(
      timedOut
        ? `kicad-cli ran past ${timeout} ms on ${name}; raise KICAD_CLI_TIMEOUT for very large designs`
        : `kicad-cli could not export a netlist from ${name}`,
      {
        cause: new Error(
          `kicad-cli netlist export failed for ${rootSchematicPath}: ${message}${suffix}`
        ),
      }
    );
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
};
