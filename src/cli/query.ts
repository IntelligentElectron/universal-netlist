/**
 * The query command line: every registry tool as a subcommand under its MCP
 * name, with flags named as its schema's arguments, plus the tools only the
 * command line offers (`CLI_ONLY_TOOLS`), which take flags the same way.
 *
 *   universal-netlist search_nets board.DSN --pattern '^V'
 *   universal-netlist query_xnet_by_net --schematic board.DSN --net=-12V --skip_prefixes C --skip_prefixes L
 *
 * The flags are built from each tool's schema, so the command line takes the
 * same arguments as the MCP tool and applies the same defaults. A string or
 * number flag takes the next token or `=value`; a value starting with a dash
 * needs `=`. A boolean flag alone means true, and takes `true` or `false` after
 * it or after `=`. An array flag repeats. `schematic` (or a board tool's `board`) may also come first, as a
 * positional argument.
 *
 * The result is the tool's JSON on stdout, indented on a terminal and compact
 * otherwise. A result with an `error` field exits 1; a usage error prints to
 * stderr with the tool's usage line and exits 2.
 */

import { renderBoardCliTool } from "./render-board.js";
import { renderPageCliTool } from "./render-page.js";
import { z } from "zod";
import { BINARY_NAME } from "../version.js";
import {
  TOOLS,
  agentArguments,
  findTool,
  runTool,
  type AnyToolDefinition,
} from "../tools/index.js";
import { exportBoardTool } from "./export-board.js";
import { exportDesignTool } from "./export-design.js";
import type { ServiceContext } from "../service/context.js";
import { isErrorResult } from "../types.js";
import { shown } from "../file-errors.js";

// =============================================================================
// Flags from a schema
// =============================================================================

export type FlagKind = "string" | "number" | "boolean" | "array";

export interface FlagSpec {
  readonly name: string;
  readonly kind: FlagKind;
  readonly required: boolean;
  readonly description?: string;
  readonly default?: unknown;
}

interface JsonSchemaProperty {
  type?: string;
  description?: string;
  default?: unknown;
}

/** 1.x flags, each with the flag that replaces it in 2.0, named when the tool has it. */
const RENAMED_FLAGS: Readonly<Record<string, string>> = {
  design: "schematic",
  net_name: "net",
  pin_name: "pin",
  skip_types: "skip_prefixes",
  type: "prefix",
  file: "board",
};

/** A tool's flags, in its schema's order, from the schema's input JSON Schema. */
export const flagsOf = (tool: AnyToolDefinition): FlagSpec[] => {
  const schema = z.toJSONSchema(tool.inputSchema, { io: "input" }) as {
    properties?: Record<string, JsonSchemaProperty>;
    required?: string[];
  };
  const required = new Set(schema.required ?? []);
  return Object.entries(schema.properties ?? {}).map(([name, property]) => ({
    name,
    kind:
      property.type === "array"
        ? "array"
        : property.type === "boolean"
          ? "boolean"
          : property.type === "integer" || property.type === "number"
            ? "number"
            : "string",
    required: required.has(name),
    ...(property.description !== undefined ? { description: property.description } : {}),
    ...(property.default !== undefined ? { default: property.default } : {}),
  }));
};

/** Flags the command line itself takes, beside a tool's own. */
export const GLOBAL_FLAGS = new Set(["cache"]);

/** Whether a tool reads through the disk cache `--cache` turns on: the tools that read a schematic. */
const takesCache = (tool: AnyToolDefinition): boolean => positionalOf(tool) === "schematic";

// =============================================================================
// Parsing
// =============================================================================

/** What a tool's command line asks for. */
export type ParsedQuery =
  | { readonly kind: "help" }
  | {
      readonly kind: "run";
      readonly args: Record<string, unknown>;
      /** `--cache`: use the disk cache for this call. */
      readonly cache: boolean;
    }
  | { readonly kind: "usage"; readonly message: string };

const BOOLEAN_WORDS: Record<string, boolean> = { true: true, false: false };

/** A number in the form a person types: an optional sign, digits, an optional fraction. */
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** The argument a tool takes without its flag, first: a schematic's design or a board file. */
const positionalOf = (tool: AnyToolDefinition): "schematic" | "board" | undefined =>
  flagsOf(tool).some((flag) => flag.name === "schematic")
    ? "schematic"
    : flagsOf(tool).some((flag) => flag.name === "board")
      ? "board"
      : undefined;

/**
 * Parse the tokens after a tool's name. Errors name the flag and say how to
 * write it; they are usage errors, and nothing runs.
 */
export const parseQueryArgs = (tool: AnyToolDefinition, tokens: readonly string[]): ParsedQuery => {
  if (tokens.some((token) => token === "--help" || token === "-h")) return { kind: "help" };

  const flags = new Map(flagsOf(tool).map((flag) => [flag.name, flag]));
  const first = positionalOf(tool);
  const args: Record<string, unknown> = {};
  let cache = false;
  const usage = (message: string): ParsedQuery => ({ kind: "usage", message });

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];

    if (!token.startsWith("-") || token === "-") {
      // The one positional argument is the design or board, and only in first place.
      if (i === 0 && first) {
        // a blank design or board path is no path: refused as an empty one is
        if (token.trim() === "") return usage(`The ${first} takes a value, not an empty one.`);
        args[first] = token;
        continue;
      }
      return usage(
        first
          ? `Unexpected argument '${shown(token)}'. Only the ${first} may be given without a flag, and only first.`
          : `Unexpected argument '${shown(token)}'. ${tool.name} takes only flags.`
      );
    }

    if (!token.startsWith("--")) {
      return usage(
        `Unknown flag '${shown(token)}'. Flags are spelled --name, as the tool's arguments are.`
      );
    }

    const equals = token.indexOf("=");
    const name = token.slice(2, equals === -1 ? undefined : equals);
    const inline = equals === -1 ? undefined : token.slice(equals + 1);

    if (GLOBAL_FLAGS.has(name) && takesCache(tool)) {
      if (inline !== undefined) return usage(`--${name} takes no value.`);
      if (cache) return usage(`--${name} is given twice.`);
      cache = true;
      continue;
    }

    const flag = flags.get(name);
    if (!flag) {
      const renamed = RENAMED_FLAGS[name];
      const suggestion = flags.has(name.replace(/-/g, "_"))
        ? ` Did you mean --${name.replace(/-/g, "_")}?`
        : renamed && flags.has(renamed)
          ? ` It is --${renamed} since 2.0.0.`
          : "";
      return usage(`Unknown flag '--${shown(name)}'.${suggestion}`);
    }
    if (flag.kind !== "array" && name in args) {
      return usage(
        name === first
          ? `The ${first} is given twice. Give it first or as --${first}, once.`
          : `--${name} is given twice. Only an array flag repeats.`
      );
    }

    // The flag's text: after `=`, or the next token when the kind takes one.
    let text = inline;
    if (text === undefined) {
      const next = tokens[i + 1];
      if (flag.kind === "boolean") {
        if (next !== undefined && next in BOOLEAN_WORDS) {
          args[name] = BOOLEAN_WORDS[next];
          i++;
        } else {
          args[name] = true;
        }
        continue;
      }
      if (next === undefined) return usage(`--${name} needs a value.`);
      if (next.startsWith("-")) {
        return usage(
          `--${name} needs a value, and '${shown(next)}' starts with a dash. Write --${name}=${shown(next)} for a value that does.`
        );
      }
      text = next;
      i++;
    }

    switch (flag.kind) {
      case "boolean":
        if (!(text in BOOLEAN_WORDS))
          return usage(`--${name} takes true or false, not '${shown(text)}'.`);
        args[name] = BOOLEAN_WORDS[text];
        break;
      case "number":
        if (!NUMBER.test(text)) return usage(`--${name} takes a number, not '${shown(text)}'.`);
        args[name] = Number(text);
        break;
      case "array":
        args[name] = [...((args[name] as string[] | undefined) ?? []), text];
        break;
      default:
        // an empty value of a required flag is no value: refused as a missing one is
        if ((text === "" || (name === first && text.trim() === "")) && flag.required)
          return usage(`--${name} takes a value, not an empty one.`);
        args[name] = text;
    }
  }

  return { kind: "run", args, cache };
};

// =============================================================================
// Help
// =============================================================================

const placeholder = (flag: FlagSpec): string =>
  flag.kind === "boolean" ? "" : flag.kind === "number" ? " <number>" : " <text>";

/** One line naming the tool and its flags, required ones bare and the rest in brackets. */
export const usageLine = (tool: AnyToolDefinition): string => {
  const flags = flagsOf(tool);
  const parts = [`${BINARY_NAME} ${tool.name}`];
  const first = positionalOf(tool);
  if (first) parts.push(`<${first}>`);
  for (const flag of flags) {
    if (flag.name === first) continue;
    const text = `--${flag.name}${placeholder(flag)}${flag.kind === "array" ? " ..." : ""}`;
    parts.push(flag.required ? text : `[${text}]`);
  }
  if (takesCache(tool)) parts.push("[--cache]");
  return parts.join(" ");
};

/** A tool's description and every flag, from the registry. */
export const toolHelp = (tool: AnyToolDefinition): string => {
  const lines = [`Usage: ${usageLine(tool)}`, "", tool.description, "", "Flags:"];
  for (const flag of flagsOf(tool)) {
    const notes: string[] = [];
    if (flag.required) notes.push("required");
    if (flag.kind === "array") notes.push("repeat for more than one");
    if (flag.kind === "boolean") notes.push("alone means true");
    if (flag.default !== undefined) notes.push(`default ${JSON.stringify(flag.default)}`);
    if (flag.name === positionalOf(tool)) notes.push("may be given first, without the flag");
    lines.push(`  --${flag.name}${placeholder(flag)}`);
    if (flag.description) lines.push(`      ${flag.description}`);
    if (notes.length > 0) lines.push(`      (${notes.join("; ")})`);
  }
  lines.push(
    "",
    "Prints the result as JSON on stdout. Exits 1 when the result has an error field,",
    `2 on a usage error.${takesCache(tool) ? " --cache keeps parses on disk between calls." : ""}`
  );
  return lines.join("\n");
};

/**
 * Tools only the command line offers. Each has a registry tool's shape and runs
 * the same way here, but the MCP server never registers it.
 */
export const CLI_ONLY_TOOLS: readonly AnyToolDefinition[] = Object.freeze([
  exportDesignTool as unknown as AnyToolDefinition,
  exportBoardTool as unknown as AnyToolDefinition,
]);

const listTools = (tools: readonly AnyToolDefinition[]): string =>
  tools.map((tool) => `  ${tool.name.padEnd(34)}${tool.title}`).join("\n");

/** The MCP tools `--help` prints. */
export const toolList = (): string => listTools(TOOLS);

/** The command-line-only tools `--help` prints. */
export const cliOnlyToolList = (): string => listTools(CLI_ONLY_TOOLS);

// =============================================================================
// Running
// =============================================================================

/** What a call prints and how it exits. */
export interface QueryOutcome {
  readonly exitCode: 0 | 1 | 2;
  readonly stdout?: string;
  readonly stderr?: string;
  /** Why the call failed, for telemetry. */
  readonly errorMessage?: string;
  /** The design the call named. */
  readonly design?: unknown;
}

/**
 * Run a tool's command line. `context` builds the service context, given
 * whether `--cache` asked for the disk cache.
 */
export const runQuery = async (
  tool: AnyToolDefinition,
  tokens: readonly string[],
  options: { isTTY: boolean; context: (cache: boolean) => Promise<ServiceContext> }
): Promise<QueryOutcome> => {
  const parsed = parseQueryArgs(tool, tokens);
  if (parsed.kind === "help") return { exitCode: 0, stdout: toolHelp(tool) };

  const usageError = (message: string): QueryOutcome => ({
    exitCode: 2,
    stderr: `error: ${message}\nusage: ${usageLine(tool)}\nRun '${BINARY_NAME} ${tool.name} --help' for every flag.`,
    errorMessage: message,
  });
  if (parsed.kind === "usage") return usageError(parsed.message);

  const checked = tool.inputSchema.safeParse(parsed.args);
  if (!checked.success) {
    return usageError(
      checked.error.issues
        // the schema's sentences name an argument in quotes; the command line names its flag
        .map((issue) =>
          issue.message
            .replace(/^Missing argument "(\w+)"\.$/, "--$1 is required.")
            .replace(/"(\w+)"/, "--$1")
        )
        .join(" ")
    );
  }

  const result = await runTool(
    tool,
    agentArguments(tool, checked.data),
    await options.context(parsed.cache)
  );
  const json = options.isTTY ? JSON.stringify(result, null, 2) : JSON.stringify(result);
  return {
    exitCode: isErrorResult(result) ? 1 : 0,
    stdout: json,
    design: parsed.args.schematic,
    ...(isErrorResult(result) ? { errorMessage: result.error } : {}),
  };
};

/**
 * Registry tools whose command line differs from their MCP form: render_page
 * and render_board write their PNG to a file, so they take --output.
 */
export const CLI_VARIANTS: Readonly<Record<string, AnyToolDefinition>> = Object.freeze({
  render_page: renderPageCliTool as unknown as AnyToolDefinition,
  render_board: renderBoardCliTool as unknown as AnyToolDefinition,
});

/** The tool a command-line word names, if any: its command-line variant first. */
export const toolNamed = (word: string | undefined): AnyToolDefinition | undefined =>
  word === undefined
    ? undefined
    : (CLI_VARIANTS[word] ?? findTool(word) ?? CLI_ONLY_TOOLS.find((tool) => tool.name === word));
