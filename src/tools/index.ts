/**
 * Tool registry.
 *
 * One entry per tool: its name, title, description, annotations, input schema
 * and the function that runs it. The MCP server and the command line are both
 * built from this list, so a tool's name, arguments, defaults and behavior are
 * the same everywhere it is offered. An argument's default lives in its schema:
 * `run` receives the arguments after the schema has parsed them, defaults
 * applied. (The positional functions in `./service` still carry their own
 * copies of these defaults for their direct callers.) `callTool` is the entry point for raw arguments: it
 * parses them first, so an unknown or mistyped argument is refused instead of
 * being dropped or passed on.
 *
 * This module imports neither the MCP SDK nor OpenTelemetry, so a library that
 * embeds the tools does not load either.
 */

import { z } from "zod";
import type { ErrorResult } from "../types.js";
import { errorMessage, pathArgumentError, shown } from "../file-errors.js";
import { resolvePath } from "../paths.js";
import {
  LIST_COMPONENTS_DESCRIPTION,
  LIST_DESIGNS_DESCRIPTION,
  LIST_PAGES_DESCRIPTION,
  GET_PAGE_DESCRIPTION,
  SEARCH_NOTES_DESCRIPTION,
  RENDER_PAGE_DESCRIPTION,
  LIST_NETS_DESCRIPTION,
  QUERY_COMPONENT_DESCRIPTION,
  QUERY_XNET_BY_NET_NAME_DESCRIPTION,
  QUERY_XNET_BY_PIN_NAME_DESCRIPTION,
  RUN_ERC_DESCRIPTION,
  SEARCH_COMPONENTS_BY_DESCRIPTION_DESCRIPTION,
  SEARCH_COMPONENTS_BY_MPN_DESCRIPTION,
  SEARCH_COMPONENTS_BY_REFDES_DESCRIPTION,
  SEARCH_NETS_DESCRIPTION,
  GET_BOARD_OVERVIEW_DESCRIPTION,
  QUERY_BOARD_COMPONENT_DESCRIPTION,
  QUERY_BOARD_NET_DESCRIPTION,
  QUERY_BOARD_LAYER_DESCRIPTION,
  LIST_BOARD_COMPONENTS_DESCRIPTION,
  QUERY_BOARD_FOOTPRINT_DESCRIPTION,
  GET_BOARD_RULES_DESCRIPTION,
  LIST_BOARDS_DESCRIPTION,
  GET_BOARD_STACKUP_DESCRIPTION,
  RENDER_BOARD_DESCRIPTION,
  QUERY_BOARD_DISTANCE_DESCRIPTION,
  RUN_DRC_DESCRIPTION,
} from "../descriptions.js";
import { getDesignOverview } from "../service/tools/board-overview.js";
import { queryComponent as queryBoardComponent } from "../service/tools/board-component.js";
import { queryNet as queryBoardNet } from "../service/tools/board-net.js";
import { queryLayer } from "../service/tools/board-layer.js";
import { listComponents as listBoardComponents } from "../service/tools/board-components.js";
import { queryFootprint } from "../service/tools/board-footprint.js";
import { queryRules } from "../service/tools/board-rules.js";
import { listBoards } from "../service/tools/list-boards.js";
import { queryStackup } from "../service/tools/board-stackup.js";
import { listComponents } from "../service/tools/list-components.js";
import { listDesigns } from "../service/tools/list-designs.js";
import { listNets } from "../service/tools/list-nets.js";
import { getPage, listPages, searchNotes } from "../service/tools/pages.js";
import { renderPage } from "../service/tools/render-page.js";
import { renderBoard } from "../service/tools/render-board.js";
import { queryDistance } from "../service/tools/board-distance.js";
import { DRC_CHECKS, runDrc } from "../service/tools/board-drc.js";
import { queryComponent } from "../service/tools/query-component.js";
import { queryXnetByNetName, queryXnetByPinName } from "../service/tools/query-xnet.js";
import { runErc } from "../service/tools/run-erc.js";
import {
  searchComponentsByDescription,
  searchComponentsByMpn,
  searchComponentsByRefdes,
} from "../service/tools/search-components.js";
import { searchNets } from "../service/tools/search-nets.js";
import { pageField, pageLists, pagePins, pageResults } from "../service/pagination.js";
import { serviceContextFromEnvironment, type ServiceContext } from "../service/context.js";

// =============================================================================
// Types
// =============================================================================

/**
 * Hints a client reads to decide which tools need the user's confirmation.
 * The fields are MCP's tool annotations, declared here so this module does not
 * depend on the MCP SDK.
 */
export interface ToolAnnotations {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
  readonly openWorldHint: boolean;
}

/** One tool: what a client is told about it, and the function that runs it. */
export interface ToolDefinition<S extends z.ZodObject = z.ZodObject, R = unknown> {
  /** The tool's name, in snake_case, as MCP clients and the CLI call it. */
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly annotations: ToolAnnotations;
  /** A strict object schema: an argument it does not define is refused. */
  readonly inputSchema: S;
  /**
   * Run the tool on arguments already parsed by `inputSchema`, against a
   * context that says what to read designs through. Raw arguments go through
   * `callTool`, which parses them first.
   */
  readonly run: (args: z.output<S>, context: ServiceContext) => Promise<R>;
}

/** A tool whose argument types have been erased, as the registry lists them. */
// oxlint-disable-next-line typescript/no-explicit-any
export type AnyToolDefinition = ToolDefinition<z.ZodObject<any>, unknown>;

/** The raw arguments a tool accepts, before its schema applies defaults. */
export type ToolArgs<T> = T extends ToolDefinition<infer S, unknown> ? z.input<S> : never;

/** What a tool's `run` resolves to. */
export type ToolResult<T> = T extends ToolDefinition<z.ZodObject, infer R> ? R : never;

/** Keep a tool's argument and result types, and freeze it. */
export const defineTool = <S extends z.ZodObject, R>(
  tool: ToolDefinition<S, R>
): ToolDefinition<S, R> => Object.freeze(tool);

// =============================================================================
// Shared annotations and arguments
// =============================================================================

/**
 * Every tool declares whether it can write, so a client can decide what needs
 * the user's confirmation. Read-only tools may run without one; a tool that
 * touches the disk always prompts.
 *
 * `openWorldHint` is false throughout: every tool operates on the design files
 * already on this machine, not on an open-ended set of external entities.
 */
export const READ_ONLY: ToolAnnotations = Object.freeze({
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

/**
 * `export_schematic`, a command-line tool, writes a `.netlist.json` file and
 * overwrites an earlier one in place.
 */
export const WRITES_TO_DISK: ToolAnnotations = Object.freeze({
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
});

/** What an argument takes, in words. */
const KINDS: Record<string, string> = {
  int: "a whole number",
  number: "a number",
  string: "a text",
  boolean: "true or false",
  array: "a list",
  object: "an object",
};

/** A value given in the place of another kind, in words; a number or a boolean as it is. */
const given = (value: unknown): string =>
  typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : value === null
      ? "null"
      : Array.isArray(value)
        ? "a list"
        : (KINDS[typeof value] ?? `a ${typeof value}`);

/** A value as a refusal quotes it: a text in quotes, anything else in words. */
const quoted = (value: unknown): string =>
  typeof value === "string" ? `'${shown(value, 100)}'` : given(value);

/** What is wrong with argument `name`, in one sentence; undefined leaves zod's own words. */
const refusalOf = (name: string, issue: z.core.$ZodRawIssue): string | undefined => {
  switch (issue.code) {
    case "invalid_type":
      return issue.input === undefined
        ? `Missing argument "${name}".`
        : `"${name}" takes ${KINDS[issue.expected] ?? issue.expected}, not ${given(issue.input)}.`;
    case "too_small":
      // every numeric argument is a whole number
      return issue.origin === "string"
        ? `"${name}" takes a value, not an empty one.`
        : `"${name}" takes a whole number of ${issue.minimum} or more, not ${given(issue.input)}.`;
    case "invalid_value":
      return `"${name}" takes one of ${issue.values.map(quoted).join(", ")}, not ${quoted(issue.input)}.`;
    default:
      return undefined;
  }
};

/** What is wrong with an item of the list argument `name`. */
const itemRefusalOf = (name: string, issue: z.core.$ZodRawIssue): string | undefined => {
  if (issue.code === "invalid_type")
    return `Each item of "${name}" is ${KINDS[issue.expected] ?? issue.expected}, not ${given(issue.input)}.`;
  if (issue.code === "invalid_value")
    return `Each item of "${name}" is one of ${issue.values.map(quoted).join(", ")}, not ${quoted(issue.input)}.`;
  return undefined;
};

type ErrorMap = (issue: z.core.$ZodRawIssue) => string | undefined;

/**
 * The same argument type, with `error` saying what is wrong with a value of
 * it, and `itemError` what is wrong with an item of a list. The wrappers an
 * optional or defaulted argument adds are relabelled too, since the issue
 * comes from the type inside them; the description stays.
 */
const relabel = (type: z.ZodType, error: ErrorMap, itemError: ErrorMap): z.ZodType => {
  // shortcut: reads zod's internal def and clone(); server.test.ts fails if an upgrade drops the messages or descriptions
  const def = type._zod.def as z.core.$ZodTypeDef & { innerType?: z.ZodType; element?: z.ZodType };
  const innerType = def.innerType ? relabel(def.innerType, error, itemError) : undefined;
  const element = def.element ? relabel(def.element, itemError, itemError) : undefined;
  return type.clone(
    {
      ...def,
      ...(innerType ? { innerType } : {}),
      ...(element ? { element } : {}),
      error: def.error ?? error,
    } as typeof def,
    { parent: true }
  );
};

/** The arguments a tool takes, as a refusal lists them, the required ones marked. */
const argumentList = (shape: z.ZodRawShape): string =>
  Object.entries(shape)
    .map(([name, type]) =>
      (type as z.ZodType).safeParse(undefined).success ? name : `${name} (required)`
    )
    .join(", ");

/**
 * A tool's arguments as a strict object: an argument the tool does not define, a
 * missing one, one of the wrong type and one out of range each fail with one
 * sentence naming it. `argumentRefusal` adds the arguments the tool takes.
 */
export const toolArguments = <S extends z.ZodRawShape>(shape: S) => {
  const labelled = Object.fromEntries(
    Object.entries(shape).map(([name, type]) => [
      name,
      relabel(
        type as z.ZodType,
        (issue) => refusalOf(name, issue),
        (issue) => itemRefusalOf(name, issue)
      ),
    ])
  ) as unknown as S;
  return z.strictObject(labelled, {
    error: (issue) => {
      if (issue.code === "invalid_type")
        return `The arguments are an object of named values, not ${given(issue.input)}.`;
      if (issue.code !== "unrecognized_keys") return undefined;
      const keys = (issue.keys as string[]).map((key) => `"${key}"`);
      return `Unrecognized key${keys.length > 1 ? "s" : ""}: ${keys.join(", ")}.`;
    },
  });
};

/**
 * Why a tool refused its arguments: each issue's sentence once, then the
 * arguments the tool takes. The MCP server and `callTool` answer with it.
 */
export const argumentRefusal = (schema: z.ZodObject, error: z.ZodError): string => {
  const sentences = [...new Set(error.issues.map((issue) => issue.message))];
  return `${sentences.join(" ")} The arguments are: ${argumentList(schema.shape)}.`;
};

/** The schematic a schematic tool reads. */
export const SCHEMATIC = z
  .string()
  .describe(
    "Path to the schematic design: a .DSN, a .PrjPcb, a .kicad_pro or root .kicad_sch, or a .netlist.json"
  );

/** One native design variant, or the explicit base build. */
export const DESIGN_VARIANT_ARGUMENT = z
  .string()
  .min(1)
  .optional()
  .describe(
    "Design variant name, one of the design's design_variants. Required when the design records named variants, which are its only builds. <Default> (alias: default) is the one build of a design that records none"
  );

/** Listing and search tools show DNS parts unless asked not to. */
const INCLUDE_DNS_IN_SEARCH = z
  .boolean()
  .optional()
  .default(true)
  .describe("Include DNS components, flagged dns=true. Pass false for fitted parts only");

/** Traversal leaves DNS parts out unless asked for them. */
const INCLUDE_DNS_IN_TRAVERSAL = z
  .boolean()
  .optional()
  .default(false)
  .describe("Include DNS components");

/** The most entries one answer to an agent holds, so it stays readable; the paging fields reach the rest. */
export const MAX_RESULTS = 100;

/**
 * The arguments an agent's call (MCP or the command line) runs with: `max_results` at most
 * MAX_RESULTS. query_page is left as it is: it bounds its answer by characters. The exported
 * functions in `./service` keep returning whole lists.
 */
export const agentArguments = (
  tool: AnyToolDefinition,
  args: Record<string, unknown>
): Record<string, unknown> =>
  typeof args.max_results === "number" &&
  args.max_results > MAX_RESULTS &&
  tool.name !== "query_page"
    ? { ...args, max_results: MAX_RESULTS }
    : args;

const maxResults = (field: string) =>
  z
    .number()
    .int()
    .min(1)
    .optional()
    .default(50)
    .describe(
      `Max ${field} entries to return. Default: 50; a larger value than ${MAX_RESULTS} counts as ${MAX_RESULTS}.`
    );

/** `key` is the result key that carries the next offset: a board answer spells it as its schema does. */
const offset = (field: string, key: "next_offset" | "nextOffset" = "next_offset") =>
  z
    .number()
    .int()
    .min(0)
    .optional()
    .default(0)
    .describe(`Index of the first ${field} entry to return, from ${key}. Default: 0.`);

// =============================================================================
// Tools
// =============================================================================

export const listDesignsTool = defineTool({
  name: "list_schematics",
  title: "List schematics",
  description: LIST_DESIGNS_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    path: z.string().optional().describe("Path to directory to search for schematic designs"),
    pattern: z.string().optional().describe("Regex pattern to filter schematic names"),
    max_depth: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("Max directory recursion depth (0 = no recursion). Omit for unlimited."),
    max_results: maxResults("schematics"),
    offset: offset("schematics"),
  }),
  run: ({ path, pattern, max_depth, max_results, offset }, context) =>
    listDesigns(
      { searchPath: path, pattern, maxDepth: max_depth, maxResults: max_results, offset },
      context
    ),
});

export const listComponentsTool = defineTool({
  name: "list_components",
  title: "List components",
  description: LIST_COMPONENTS_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    schematic: SCHEMATIC,
    prefix: z.string().min(1).describe("Component prefix: U, C, R, L, etc."),
    include_dns: z
      .boolean()
      .optional()
      .default(true)
      .describe(
        "Include DNS (Do Not Stuff) components, flagged dns=true. Pass false to list only fitted parts"
      ),
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("components"),
    offset: offset("components"),
  }),
  run: async ({ schematic, prefix, include_dns, design_variant, max_results, offset }, context) =>
    pageField(
      await listComponents(schematic, prefix, include_dns, design_variant, context),
      "components",
      max_results,
      offset
    ),
});

export const listNetsTool = defineTool({
  name: "list_nets",
  title: "List nets",
  description: LIST_NETS_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    schematic: SCHEMATIC,
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("nets"),
    offset: offset("nets"),
  }),
  run: async ({ schematic, design_variant, max_results, offset }, context) =>
    pageField(await listNets(schematic, design_variant, context), "nets", max_results, offset),
});

export const searchNetsTool = defineTool({
  name: "search_nets",
  title: "Search nets",
  description: SEARCH_NETS_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    pattern: z.string().describe("Regex pattern"),
    schematic: SCHEMATIC,
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("results"),
    offset: offset("results"),
  }),
  run: async ({ pattern, schematic, design_variant, max_results, offset }, context) =>
    pageResults(await searchNets(pattern, schematic, design_variant, context), max_results, offset),
});

export const searchComponentsByRefdesTool = defineTool({
  name: "search_components_by_refdes",
  title: "Search components by refdes",
  description: SEARCH_COMPONENTS_BY_REFDES_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    pattern: z.string().describe("Regex pattern for refdes"),
    schematic: SCHEMATIC,
    include_dns: INCLUDE_DNS_IN_SEARCH,
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("results"),
    offset: offset("results"),
  }),
  run: async ({ pattern, schematic, include_dns, design_variant, max_results, offset }, context) =>
    pageResults(
      await searchComponentsByRefdes(pattern, schematic, include_dns, design_variant, context),
      max_results,
      offset
    ),
});

export const searchComponentsByMpnTool = defineTool({
  name: "search_components_by_mpn",
  title: "Search components by MPN",
  description: SEARCH_COMPONENTS_BY_MPN_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    pattern: z.string().describe("Regex pattern for MPN"),
    schematic: SCHEMATIC,
    include_dns: INCLUDE_DNS_IN_SEARCH,
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("results"),
    offset: offset("results"),
  }),
  run: async ({ pattern, schematic, include_dns, design_variant, max_results, offset }, context) =>
    pageResults(
      await searchComponentsByMpn(pattern, schematic, include_dns, design_variant, context),
      max_results,
      offset
    ),
});

export const searchComponentsByDescriptionTool = defineTool({
  name: "search_components_by_description",
  title: "Search components by description",
  description: SEARCH_COMPONENTS_BY_DESCRIPTION_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    pattern: z.string().describe("Regex pattern for description"),
    schematic: SCHEMATIC,
    include_dns: INCLUDE_DNS_IN_SEARCH,
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("results"),
    offset: offset("results"),
  }),
  run: async ({ pattern, schematic, include_dns, design_variant, max_results, offset }, context) =>
    pageResults(
      await searchComponentsByDescription(pattern, schematic, include_dns, design_variant, context),
      max_results,
      offset
    ),
});

export const queryXnetByNetNameTool = defineTool({
  name: "query_xnet_by_net",
  title: "Trace XNET from a net",
  description: QUERY_XNET_BY_NET_NAME_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    schematic: SCHEMATIC,
    net: z
      .string()
      .describe(
        "Net name. An exact match wins; otherwise it is matched ignoring leading and trailing whitespace, and for Cadence as a 31-character PSTWRITER 16.6 name"
      ),
    skip_prefixes: z
      .array(z.string())
      .optional()
      .describe("Component prefixes to exclude (e.g., ['C', 'L'])"),
    include_dns: INCLUDE_DNS_IN_TRAVERSAL,
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("components_by_mpn"),
    offset: offset("components_by_mpn"),
  }),
  run: async (
    { schematic, net, skip_prefixes, include_dns, design_variant, max_results, offset },
    context
  ) =>
    pageField(
      await queryXnetByNetName(schematic, net, skip_prefixes, include_dns, design_variant, context),
      "components_by_mpn",
      max_results,
      offset
    ),
});

export const queryXnetByPinNameTool = defineTool({
  name: "query_xnet_by_pin",
  title: "Trace XNET from a pin",
  description: QUERY_XNET_BY_PIN_NAME_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    schematic: SCHEMATIC,
    pin: z.string().describe("Pin spec: REFDES.PIN (e.g., U2.10, U1.A5)"),
    skip_prefixes: z.array(z.string()).optional().describe("Component prefixes to exclude"),
    include_dns: INCLUDE_DNS_IN_TRAVERSAL,
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("components_by_mpn"),
    offset: offset("components_by_mpn"),
  }),
  run: async (
    { schematic, pin, skip_prefixes, include_dns, design_variant, max_results, offset },
    context
  ) =>
    pageField(
      await queryXnetByPinName(schematic, pin, skip_prefixes, include_dns, design_variant, context),
      "components_by_mpn",
      max_results,
      offset
    ),
});

export const queryComponentTool = defineTool({
  name: "query_component",
  title: "Query component",
  description: QUERY_COMPONENT_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    schematic: SCHEMATIC,
    refdes: z.string().describe("Component reference designator"),
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("pins"),
    offset: offset("pins"),
  }),
  run: async ({ schematic, refdes, design_variant, max_results, offset }, context) =>
    pagePins(await queryComponent(schematic, refdes, design_variant, context), max_results, offset),
});

export const runErcTool = defineTool({
  name: "run_erc",
  title: "Run electrical rule checks",
  description: RUN_ERC_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    schematic: SCHEMATIC,
    include_dns: z
      .boolean()
      .optional()
      .default(false)
      .describe("Include DNS (Do Not Stuff) components in the checks"),
    include_rules: z
      .array(z.string())
      .optional()
      .describe("Only run these rule ids (e.g., ['net.single_pin']). Omit for all"),
    exclude_rules: z.array(z.string()).optional().describe("Skip these rule ids"),
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("findings"),
    offset: offset("findings"),
  }),
  run: (
    { schematic, include_dns, include_rules, exclude_rules, design_variant, max_results, offset },
    context
  ) =>
    runErc(
      schematic,
      {
        includeDns: include_dns,
        includeRules: include_rules,
        excludeRules: exclude_rules,
        designVariant: design_variant,
        maxResults: max_results,
        offset,
      },
      context
    ),
});

export const listPagesTool = defineTool({
  name: "list_pages",
  title: "List pages",
  description: LIST_PAGES_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    schematic: SCHEMATIC,
  }),
  run: ({ schematic }, context) => listPages(schematic, context),
});

/** The lists of a page that `query_page` pages, in the order it counts them. */
const PAGE_LISTS = [
  "parts",
  "blocks",
  "wires",
  "net_labels",
  "ports",
  "globals",
  "off_page_connectors",
  "bus_entries",
  "text_notes",
  "erc_markers",
] as const;

/** Items a `query_page` answer holds by default: a typical page whole, a dense one in pages. */
const PAGE_ITEMS = 300;

/**
 * Characters a `query_page` answer holds, printed as indented JSON: what the board
 * tools' fullest answers reach, and twice the median fixture page.
 */
export const PAGE_CHARS = 100_000;

export const getPageTool = defineTool({
  name: "query_page",
  title: "Query page",
  description: GET_PAGE_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    schematic: SCHEMATIC,
    page: z
      .string()
      .min(1)
      .describe(
        "Full page name, block or room suffix included; its plain name, or <schematic>/<page>, when only one page has that name"
      ),
    max_results: z
      .number()
      .int()
      .min(1)
      .optional()
      .default(PAGE_ITEMS)
      .describe(
        `Max items to return, counted across parts, blocks, wires, net labels, ports, globals, off-page connectors, bus entries, text notes and ERC markers in that order. Default: ${PAGE_ITEMS}. An answer also ends before the item that would take it past ${PAGE_CHARS.toLocaleString("en-US")} characters.`
      ),
    offset: offset("item"),
  }),
  run: async ({ schematic, page, max_results, offset }, context) =>
    pageLists(await getPage(schematic, page, context), PAGE_LISTS, max_results, offset, PAGE_CHARS),
});

export const searchNotesTool = defineTool({
  name: "search_notes",
  title: "Search notes",
  description: SEARCH_NOTES_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    schematic: SCHEMATIC,
    pattern: z.string().describe("Regex pattern, matched case-insensitively against each note"),
    max_results: maxResults("text_notes"),
    offset: offset("text_notes"),
  }),
  run: async ({ schematic, pattern, max_results, offset }, context) =>
    pageField(await searchNotes(schematic, pattern, context), "text_notes", max_results, offset),
});

/** render_page's arguments; the command line adds --output. */
export const RENDER_PAGE_ARGUMENTS = {
  schematic: SCHEMATIC,
  page: z.string().min(1).describe("Full page name, block or room suffix included"),
  focus: z
    .string()
    .min(1)
    .optional()
    .describe(
      "A refdes or net name on the page: crop to that part, or to everything on that net. Omit for the whole page"
    ),
};

export const renderPageTool = defineTool({
  name: "render_page",
  title: "Render page",
  description: RENDER_PAGE_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments(RENDER_PAGE_ARGUMENTS),
  run: ({ schematic, page, focus }, context) => renderPage(schematic, page, focus, context),
});

// =============================================================================
// Board tools
// =============================================================================

export const BOARD = z
  .string()
  .refine(
    (path) => path.trim() !== "",
    '"board" takes the path of a board file or an ODB++ job folder, not a blank text.'
  )
  .describe(
    "Path to the board: an Allegro .brd, an IPC-2581 .xml, an Altium .PcbDoc, a KiCad .kicad_pcb, a Universal Board .board.json, or an ODB++ job folder or archive"
  );

export const listBoardsTool = defineTool({
  name: "list_boards",
  title: "List boards",
  description: LIST_BOARDS_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    path: z.string().optional().describe("Path to directory to search for boards"),
    pattern: z.string().optional().describe("Regex pattern to filter board names"),
    max_depth: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("Max directory recursion depth (0 = no recursion). Omit for unlimited."),
    max_results: maxResults("boards"),
    offset: offset("boards", "nextOffset"),
  }),
  run: ({ path, pattern, max_depth, max_results, offset }, context) =>
    listBoards(
      { searchPath: path, pattern, maxDepth: max_depth, maxResults: max_results, offset },
      context
    ),
});

export const getBoardOverviewTool = defineTool({
  name: "get_board_overview",
  title: "Get board overview",
  description: GET_BOARD_OVERVIEW_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    board: BOARD,
  }),
  run: ({ board }, context) => getDesignOverview(board, context),
});

export const listBoardComponentsTool = defineTool({
  name: "list_board_components",
  title: "List board components",
  description: LIST_BOARD_COMPONENTS_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    board: BOARD,
    pattern: z
      .string()
      .optional()
      .describe(
        "Case-insensitive regex on reference designators (e.g. '^C', '^U13$'). Omit for every component"
      ),
    side: z
      .enum(["top", "bottom"])
      .optional()
      .describe("Only components mounted on this side. Omit for both"),
    within: z
      .string()
      .optional()
      .describe(
        "Only components whose pads overlap this box: 'minX,minY,maxX,maxY' in micrometres"
      ),
    detail: z
      .enum(["summary", "full"])
      .default("summary")
      .describe(
        "'summary' (default) gives each component's placement, pad count and bounds. 'full' adds its properties; a page holds up to 300 property values."
      ),
    max_results: maxResults("components"),
    offset: offset("components", "nextOffset"),
  }),
  run: ({ board, pattern, side, within, detail, max_results, offset }, context) =>
    listBoardComponents(
      board,
      { pattern, side, within, detail, maxResults: max_results, offset },
      context
    ),
});

export const queryBoardComponentTool = defineTool({
  name: "query_board_component",
  title: "Query board component",
  description: QUERY_BOARD_COMPONENT_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    board: BOARD,
    refdes: z.string().describe("Exact component reference designator (e.g., 'U5', 'C10', 'R22')"),
    detail: z
      .enum(["summary", "full"])
      .default("summary")
      .describe(
        "'summary' (default) gives the pad count and the padstacks used. 'full' adds every pad with its position, capped at 300."
      ),
  }),
  run: ({ board, refdes, detail }, context) => queryBoardComponent(board, refdes, detail, context),
});

export const queryBoardNetTool = defineTool({
  name: "query_board_net",
  title: "Query board nets",
  description: QUERY_BOARD_NET_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    board: BOARD,
    pattern: z
      .string()
      .describe(
        "Regex pattern for net name, case-insensitive (e.g., '^DDR_D0$', 'CLK', '^VCC_3V3$')"
      ),
    detail: z
      .enum(["summary", "full"])
      .default("summary")
      .describe(
        "'summary' (default) gives each net's routing per layer and its via counts. 'full' adds the net's copper: every track, via and pour with its points, capped."
      ),
    max_results: maxResults("matches"),
    offset: offset("matches", "nextOffset"),
  }),
  run: ({ board, pattern, detail, max_results, offset }, context) =>
    queryBoardNet(board, pattern, detail, { maxResults: max_results, offset }, context),
});

export const queryBoardLayerTool = defineTool({
  name: "query_board_layer",
  title: "Query board layer",
  description: QUERY_BOARD_LAYER_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    board: BOARD,
    pattern: z
      .string()
      .describe("Case-insensitive regex on layer names (e.g. '^TOP$', 'silkscreen', 'keepout')"),
    refdes: z.string().optional().describe("Only items drawn by this component (exact refdes)"),
    within: z
      .string()
      .optional()
      .describe("Only items overlapping this box: 'minX,minY,maxX,maxY' in micrometres"),
    detail: z
      .enum(["summary", "full"])
      .default("summary")
      .describe(
        "'summary' (default) gives counts and bounds per layer. 'full' adds one page of the items with their points and text; a page holds up to 1,000 points."
      ),
    max_results: maxResults("items"),
    offset: offset("items", "nextOffset"),
  }),
  run: ({ board, pattern, refdes, within, detail, max_results, offset }, context) =>
    queryLayer(
      board,
      pattern,
      { refdes, within, detail, maxResults: max_results, offset },
      context
    ),
});

export const queryBoardFootprintTool = defineTool({
  name: "query_board_footprint",
  title: "Query board footprints",
  description: QUERY_BOARD_FOOTPRINT_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    board: BOARD,
    pattern: z
      .string()
      .describe(
        "Case-insensitive regex on footprint and padstack names (e.g. '^SOIC', 'QFN48', 'VIA')"
      ),
    detail: z
      .enum(["summary", "full"])
      .default("summary")
      .describe(
        "'summary' (default) describes each definition. 'full' adds each footprint's pads and drawings, capped."
      ),
    max_results: maxResults("definitions"),
    offset: offset("definitions", "nextOffset"),
  }),
  run: ({ board, pattern, detail, max_results, offset }, context) =>
    queryFootprint(board, pattern, detail, { maxResults: max_results, offset }, context),
});

export const getBoardStackupTool = defineTool({
  name: "get_board_stackup",
  title: "Get board stackup",
  description: GET_BOARD_STACKUP_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({ board: BOARD }),
  run: ({ board }, context) => queryStackup(board, context),
});

export const getBoardRulesTool = defineTool({
  name: "get_board_rules",
  title: "Get board rules",
  description: GET_BOARD_RULES_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    board: BOARD,
    section: z
      .string()
      .optional()
      .describe(
        "The section to return: 'defaults', 'netClasses', 'nets', 'diffPairs', 'matchGroups' or 'netProperties'. Omit for the count of each."
      ),
    max_results: maxResults("section"),
    offset: offset("section", "nextOffset"),
  }),
  run: ({ board, section, max_results, offset }, context) =>
    queryRules(board, section, { maxResults: max_results, offset }, context),
});

/** render_board's arguments; the command line adds --output. */
export const RENDER_BOARD_ARGUMENTS = {
  board: BOARD,
  focus: z
    .array(z.string())
    .optional()
    .describe(
      "Reference designators and net names (e.g., ['U5', 'DDR_CLK']): crop to them, with a margin, and highlight them. Omit for the whole board"
    ),
  side: z
    .enum(["top", "bottom"])
    .optional()
    .describe(
      "The side the board is seen from; the bottom is mirrored left to right. Omit for the side most focused parts are on, else the top"
    ),
  layers: z
    .array(z.string())
    .optional()
    .describe(
      "Copper layers to draw, by their stackup names. Omit for the viewed side's outer layer, with the opposite outer layer faded"
    ),
};

export const renderBoardTool = defineTool({
  name: "render_board",
  title: "Render board",
  description: RENDER_BOARD_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments(RENDER_BOARD_ARGUMENTS),
  run: ({ board, focus, side, layers }, context) =>
    renderBoard(board, { focus, side, layers }, context),
});

const THING =
  "a point 'x,y' in micrometres, a pin 'U13.A3', a component 'U13', a net name, 'at x,y' for the copper object at that point, or 'outline' for the board edge";

export const queryBoardDistanceTool = defineTool({
  name: "query_board_distance",
  title: "Query board distance",
  description: QUERY_BOARD_DISTANCE_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    board: BOARD,
    from: z.string().min(1).max(300).describe(`The first thing: ${THING}`),
    to: z.string().min(1).max(300).describe(`The second thing: ${THING}`),
    copper_layer: z
      .string()
      .optional()
      .describe(
        "A copper layer, by its stackup name: copper is measured on this layer only, and 'at x,y' finds the object on it. Omit for every copper layer both things are on"
      ),
    body_layer: z
      .string()
      .optional()
      .describe(
        "A drawing layer that holds component bodies, such as the courtyard layer: adds body, the gap between what each component draws on it. A thing with nothing on it is measured from its copper"
      ),
  }),
  run: ({ board, from, to, copper_layer, body_layer }, context) =>
    queryDistance(board, from, to, { copperLayer: copper_layer, bodyLayer: body_layer }, context),
});

export const runDrcTool = defineTool({
  name: "run_drc",
  title: "Run board rule checks",
  description: RUN_DRC_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: toolArguments({
    board: BOARD,
    checks: z
      .array(z.enum(DRC_CHECKS))
      .optional()
      .describe(`Only run these checks (${DRC_CHECKS.join(", ")}). Omit for every one`),
    max_results: maxResults("violations"),
    offset: offset("violations", "nextOffset"),
  }),
  run: ({ board, checks, max_results, offset }, context) =>
    runDrc(board, { checks, maxResults: max_results, offset }, context),
});

// =============================================================================
// Registry
// =============================================================================

/** Every tool this build offers, in the order clients list them. */
export const TOOLS: readonly AnyToolDefinition[] = Object.freeze([
  listDesignsTool,
  listComponentsTool,
  listNetsTool,
  searchNetsTool,
  searchComponentsByRefdesTool,
  searchComponentsByMpnTool,
  searchComponentsByDescriptionTool,
  queryXnetByNetNameTool,
  queryXnetByPinNameTool,
  queryComponentTool,
  runErcTool,
  listPagesTool,
  getPageTool,
  searchNotesTool,
  renderPageTool,
  listBoardsTool,
  getBoardOverviewTool,
  listBoardComponentsTool,
  queryBoardComponentTool,
  queryBoardNetTool,
  queryBoardLayerTool,
  queryBoardFootprintTool,
  getBoardRulesTool,
  getBoardStackupTool,
  renderBoardTool,
  queryBoardDistanceTool,
  runDrcTool,
] as AnyToolDefinition[]);

/** The tool with this exact name, or undefined when this build offers none. */
export const findTool = (name: string): AnyToolDefinition | undefined =>
  TOOLS.find((tool) => tool.name === name);

/**
 * Call a tool by name on raw arguments. The arguments are parsed by the tool's
 * schema first, so defaults apply and anything the schema refuses comes back
 * as an `{ error }` result naming the argument, the same way a tool reports
 * its own failures. A name this build does not offer, and an exception the
 * tool throws, are reported the same way, so the promise never rejects.
 *
 * Without a context, designs are read from the local disk with the
 * environment's settings, as the MCP server reads them.
 */
export const callTool = async (
  name: string,
  args: unknown = {},
  context: ServiceContext = serviceContextFromEnvironment()
): Promise<unknown | ErrorResult> => {
  const tool = findTool(name);
  if (!tool) {
    return { error: `Unknown tool '${name}'. Available: ${TOOLS.map((t) => t.name).join(", ")}.` };
  }
  const parsed = tool.inputSchema.safeParse(args);
  if (!parsed.success) {
    return {
      error: `Invalid arguments for ${name}: ${argumentRefusal(tool.inputSchema, parsed.error)}`,
    };
  }
  return runTool(tool, parsed.data, context);
};

/**
 * Run a tool on arguments its schema has parsed. An exception it throws comes
 * back as an `{ error }` result, a file-system failure in plain words naming
 * the path, so the MCP server and the command line report it alike.
 */
export const runTool = async (
  tool: AnyToolDefinition,
  args: Record<string, unknown>,
  context: ServiceContext
): Promise<unknown> => {
  let result: unknown;
  try {
    const refused = await refusedPath(args, context);
    result = refused ? { error: refused } : await tool.run(args, context);
  } catch (error) {
    const named = [args.schematic, args.board, args.path].find((p) => typeof p === "string");
    result = { error: errorMessage(error, (named as string | undefined) ?? "") };
  }
  return withShortEchoes(result, args);
};

/** Why the path a tool names in `schematic`, `board` or `path` is refused, if it is. */
const refusedPath = async (
  args: Record<string, unknown>,
  context: ServiceContext
): Promise<string | undefined> => {
  for (const name of ["schematic", "board", "path"]) {
    const given = args[name];
    if (typeof given !== "string") continue;
    const refused = await pathArgumentError(
      name,
      given,
      resolvePath(given, context.root),
      context.parser.files
    );
    if (refused) return refused;
  }
  return undefined;
};

/** The text with every long argument value in it shortened to its ends. */
const shortEchoes = (text: string, long: string[]): string =>
  long.reduce((out, value) => out.split(value).join(shown(value)), text);

/** The result with every long argument its error or notes echo shortened to its ends. */
const withShortEchoes = (result: unknown, args: Record<string, unknown>): unknown => {
  if (typeof result !== "object" || result === null) return result;
  const long = Object.values(args)
    .flat()
    .filter((value): value is string => typeof value === "string" && value.length > 200);
  if (long.length === 0) return result;
  const { error, notes } = result as { error?: unknown; notes?: unknown };
  if (typeof error !== "string" && !Array.isArray(notes)) return result;
  return {
    ...result,
    ...(typeof error === "string" ? { error: shortEchoes(error, long) } : {}),
    ...(Array.isArray(notes)
      ? { notes: notes.map((note) => (typeof note === "string" ? shortEchoes(note, long) : note)) }
      : {}),
  };
};
