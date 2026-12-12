/**
 * CLI command handlers for --version, --help, --update, --uninstall, and the tool commands.
 *
 * A handler that fails sets `process.exitCode` and reports why, rather than calling
 * `process.exit`: telemetry records and flushes the command once it returns.
 */

import { existsSync, readdirSync, rmdirSync, unlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { VERSION, GITHUB_REPO, BINARY_NAME, NPM_PACKAGE } from "../version.js";
import { SELF_UPDATE_ENABLED } from "../build-flags.js";
import type { CommandReport } from "../telemetry/index.js";
import { checkForUpdate, performUpdate } from "./updater.js";
import { confirm } from "./prompts.js";
import { removeFromPath } from "./shell.js";
import { getCurrentExecutablePath, isCompiledBinary } from "./executable.js";
import { cliOnlyToolList, runQuery, toolList } from "./query.js";
import { shown } from "../file-errors.js";
import type { AnyToolDefinition } from "../tools/index.js";
import { serviceContextFromEnvironment, type ServiceContext } from "../service/context.js";
import { TieredCacheStore } from "../service/cache.js";
import {
  DiskCacheStore,
  diskCacheEnabled,
  diskCacheMaxBytes,
  resolveDiskCacheDir,
} from "../service/disk-cache.js";

/** Print why a command failed, exit 1 once it returns, and report it to telemetry. */
const failCommand = (message: string): CommandReport => {
  console.error(message);
  process.exitCode = 1;
  return { errorMessage: message };
};

/**
 * Print version information.
 */
export const printVersion = (): void => {
  console.log(`${BINARY_NAME} v${VERSION}`);
};

/**
 * Print help message.
 */
export const printHelp = (): void => {
  // A packaged build was installed by a package manager, so the install line
  // that applies to it is that manager's, not this repo's install.sh.
  const installation = SELF_UPDATE_ENABLED
    ? `  curl -fsSL https://raw.githubusercontent.com/${GITHUB_REPO}/main/install.sh | bash`
    : `  Installed and updated by your package manager.`;

  console.log(
    `
${BINARY_NAME} v${VERSION}

Usage: ${BINARY_NAME} [options] [command]

Universal Netlist, a plugin for AI agents that reads schematics and PCB layouts from all
major EDA vendors: schematics from Cadence, Altium Designer, KiCad and Universal Netlist JSON,
and PCB layouts from Cadence Allegro .brd, IPC-2581 .xml, Altium .PcbDoc, KiCad .kicad_pcb,
ODB++ jobs and Universal Board JSON.
The plugin connects through MCP: an MCP client runs the binary with no command and speaks
to it over stdio. Every MCP tool is also a command, for a shell or an agent without MCP.
export_schematic writes a whole design as Universal Netlist JSON and export_board a whole
board as Universal Board JSON, for post-processing:

  ${BINARY_NAME} <tool> [schematic or board] --flag value ...
  ${BINARY_NAME} <tool> --help        that tool's description and flags

Tools:
${toolList()}

Command-line tools (not offered over MCP):
${cliOnlyToolList()}

Options:
  -v, --version        Output the version number
  -h, --help           Display help for command

Commands:
  update|upgrade       Check for updates and install if available
  uninstall            Remove the binary and its PATH entries

A tool prints its result as JSON on stdout and exits 1 when the result has an error
field, 2 on a usage error. --cache, UNIVERSAL_NETLIST_CACHE=1 or UNIVERSAL_NETLIST_CACHE_DIR
keep parses on disk between calls.

Installation:
${installation}

More info:
  https://github.com/${GITHUB_REPO}
`.trim()
  );
};

/**
 * Handle --update command.
 * Checks for updates and installs if available.
 * For npm installs, directs users to use npm update instead.
 */
export const handleUpdateCommand = async (): Promise<CommandReport | void> => {
  // A packaged build's file belongs to the package manager that installed it,
  // so the update belongs there too.
  if (!SELF_UPDATE_ENABLED) {
    console.log(`${BINARY_NAME} v${VERSION} was installed by a package manager.`);
    console.log("Update it the way you installed it.");
    return;
  }

  // Under Node.js or Bun the files belong to npm or a checkout, so only the
  // standalone binary replaces itself.
  if (!isCompiledBinary()) {
    console.log(`Checking for updates...`);

    const check = await checkForUpdate();

    if (check.error) {
      return failCommand(`Error checking for updates: ${check.error}`);
    }

    if (!check.updateAvailable) {
      console.log(`Already at latest version (${VERSION})`);
      return;
    }

    console.log(`Update available: ${VERSION} -> ${check.latestVersion}`);
    console.log("");
    console.log("To update, run:");
    console.log(`  npm update -g ${NPM_PACKAGE}`);
    return;
  }

  console.log(`Checking for updates...`);

  const check = await checkForUpdate();

  if (check.error) {
    return failCommand(`Error checking for updates: ${check.error}`);
  }

  if (!check.updateAvailable) {
    console.log(`Already at latest version (${VERSION})`);
    return;
  }

  console.log(`Update available: ${VERSION} -> ${check.latestVersion}`);

  if (!check.downloadUrl) {
    return failCommand("No download URL available for your platform");
  }

  console.log("Downloading update...");
  const result = await performUpdate(check.downloadUrl, check.latestVersion!);

  if (!result.success) {
    return failCommand(`Update failed: ${result.error}`);
  }

  console.log(`Updated from ${result.previousVersion} to ${result.newVersion}`);
  console.log("Please restart to use the new version.");
};

/**
 * Handle --uninstall command.
 * Removes the binary and PATH entries from shell rc files.
 */
export const handleUninstallCommand = async (): Promise<void> => {
  // Deleting a packaged install directory would leave the package manager
  // believing it is still installed, so leave the files where they are.
  if (!SELF_UPDATE_ENABLED) {
    console.log(`${BINARY_NAME} v${VERSION} was installed by a package manager.`);
    console.log("Remove it the way you installed it.");
    return;
  }

  // Under Node.js or Bun the files belong to npm or a checkout, so only the
  // standalone binary removes itself.
  if (!isCompiledBinary()) {
    console.log(
      `${BINARY_NAME} v${VERSION} runs under ${basename(process.execPath)}, not as the standalone binary.`
    );
    console.log(`Remove an npm install with: npm uninstall -g ${NPM_PACKAGE}`);
    return;
  }

  const confirmed = await confirm(`This will remove ${BINARY_NAME} from your system. Continue?`);
  if (!confirmed) {
    console.log("Uninstall cancelled");
    return;
  }

  const binaryPath = getCurrentExecutablePath();
  const binDir = dirname(binaryPath);
  const installDir = dirname(binDir);

  // Remove PATH entries from shell rc files
  console.log("Removing PATH entries...");
  const modifiedFiles = removeFromPath(binDir);
  if (modifiedFiles.length > 0) {
    console.log(`Modified: ${modifiedFiles.join(", ")}`);
  }

  // The binary and its update backups go wherever they are. The files and directories
  // around them go only in the installer's `universal-netlist/bin/` layout, a directory
  // only once empty: anywhere else they may belong to something else.
  const installerLayout = basename(binDir) === "bin" && basename(installDir) === BINARY_NAME;
  const backups = listDirectory(binDir)
    .filter((file) => file.startsWith(`${basename(binaryPath)}.backup.`))
    .map((file) => join(binDir, file));
  const files = [
    binaryPath,
    ...backups,
    ...(installerLayout ? INSTALL_FILES.map((file) => join(installDir, file)) : []),
  ];
  const remaining: string[] = [];
  const remove = (path: string, run: () => void): void => {
    try {
      run();
      console.log(`Removed ${path}`);
    } catch (error) {
      remaining.push(`${path} (${error instanceof Error ? error.message : error})`);
    }
  };
  for (const file of files.filter((path) => existsSync(path))) {
    remove(file, () => unlinkSync(file));
  }
  for (const directory of installerLayout ? [binDir, installDir] : []) {
    if (existsSync(directory) && listDirectory(directory).length === 0) {
      remove(directory, () => rmdirSync(directory));
    }
  }

  const telemetryLog = join(installDir, "telemetry.jsonl");
  if (!installerLayout && existsSync(telemetryLog)) {
    console.log(`Left in place, outside the installer's layout: ${telemetryLog}`);
  }

  console.log("");
  if (remaining.length > 0) {
    console.log("Could not remove, so remove by hand:");
    for (const file of remaining) console.log(`  ${file}`);
    return;
  }
  console.log(`${BINARY_NAME} has been uninstalled.`);
};

/** What the installer's directory can hold beside `bin/`: the usage log earlier versions wrote, and the `.mcpb` extension package. */
const INSTALL_FILES = ["telemetry.jsonl", `${BINARY_NAME}.mcpb`];

const listDirectory = (directory: string): string[] => {
  try {
    return readdirSync(directory);
  } catch {
    return [];
  }
};

/**
 * The service context a query call runs with: the environment's, plus the
 * disk cache when `--cache` or the environment turns it on and a directory for
 * it can be written. Without one, the call answers without a disk cache.
 */
export const queryContext = async (
  cacheFlag: boolean,
  env: NodeJS.ProcessEnv = process.env
): Promise<ServiceContext> => {
  const base = serviceContextFromEnvironment(env);
  if (!diskCacheEnabled(cacheFlag, env)) return base;
  const location = await resolveDiskCacheDir(env);
  if (!location) return base;
  const disk = new DiskCacheStore(location.dir, diskCacheMaxBytes(env), location.isPrivate);
  return { ...base, cache: base.cache ? new TieredCacheStore(base.cache, disk) : disk };
};

/**
 * Run a tool from the command line: `universal-netlist <tool> [schematic] --flag value`.
 * Prints the result and sets the exit code; see `cli/query.ts`.
 */
export const handleQueryCommand = async (
  tool: AnyToolDefinition,
  tokens: readonly string[]
): Promise<CommandReport> => {
  const outcome = await runQuery(tool, tokens, {
    isTTY: Boolean(process.stdout.isTTY),
    context: (cache) => queryContext(cache),
  });
  // A reader that has seen enough closes the pipe (`| head`); the rest of the
  // output has nowhere to go, which is not a failure of the query.
  process.stdout.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code !== "EPIPE") throw error;
  });
  if (outcome.stdout !== undefined) process.stdout.write(`${outcome.stdout}\n`);
  if (outcome.stderr !== undefined) process.stderr.write(`${outcome.stderr}\n`);
  process.exitCode = outcome.exitCode;
  return { errorMessage: outcome.errorMessage, design: outcome.design };
};

/**
 * 1.x and pcb-lens tool names, each with what replaces it in 2.0; an empty
 * string is a tool removed with nothing in its place. docs/migrating-to-2.0.md
 * has the same table.
 */
export const RENAMED_TOOLS: Readonly<Record<string, string>> = {
  list_designs: "list_schematics",
  query_xnet_by_net_name: "query_xnet_by_net",
  query_xnet_by_pin_name: "query_xnet_by_pin",
  get_page: "query_page",
  export_design: "export_schematic",
  export_cadence_netlist: "",
  get_pcb_metadata: "get_board_overview",
  get_pcb_component: "query_board_component",
  get_pcb_net: "query_board_net",
  get_pcb_layer: "query_board_layer",
  get_pcb_footprint: "query_board_footprint",
  get_constraints: "get_board_rules",
  get_pcb_drc: "",
  get_pcb_object: "",
  export_cadence_ipc2581: "",
  export_cadence_constraints: "",
};

/** A first word that is neither a command nor a tool: say what is, and exit 2. */
export const handleUnknownCommand = (word: string): CommandReport => {
  const old = word.replace(/^--?/, "");
  if (Object.hasOwn(RENAMED_TOOLS, old)) {
    const now = RENAMED_TOOLS[old];
    process.stderr.write(
      now
        ? `error: '${old}' is '${now}' since 2.0.0; run '${BINARY_NAME} ${now} --help' for its flags.\n`
        : `error: '${old}' was removed in 2.0.0; run '${BINARY_NAME} help' for the tools.\n`
    );
    process.exitCode = 2;
    return { errorMessage: now ? "Renamed tool" : "Removed tool" };
  }
  process.stderr.write(
    `error: '${shown(word)}' is not a command or a tool.\n` +
      `Tools (run '${BINARY_NAME} <tool> --help' for one's flags):\n${toolList()}\n` +
      `${cliOnlyToolList()}\n` +
      `Run '${BINARY_NAME} help' for the other commands.\n`
  );
  process.exitCode = 2;
  // Free text from the command line stays out of telemetry.
  return { errorMessage: "Not a command or a tool" };
};

/** The command that wrote the usage log, which is gone: say what replaces it, and exit 2. */
export const handleRemovedExportTelemetry = (word: string): CommandReport => {
  process.stderr.write(
    `error: '${word}' was removed along with the local usage log.\n` +
      `To keep telemetry on disk, set UNIVERSAL_NETLIST_OTEL_DIR; see docs/observability.md.\n` +
      `A telemetry.jsonl an earlier version wrote is still there, as a plain file.\n`
  );
  process.exitCode = 2;
  return { errorMessage: `'${word}' was removed` };
};
