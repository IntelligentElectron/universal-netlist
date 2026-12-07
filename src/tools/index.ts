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
import { CADENCE_EXPORT_ENABLED } from "../features.js";
import type { ErrorResult } from "../types.js";
import {
  EXPORT_CADENCE_NETLIST_DESCRIPTION,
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
  GET_BOARD_LAYER_DESCRIPTION,
  QUERY_BOARD_FOOTPRINT_DESCRIPTION,
  GET_BOARD_DRC_DESCRIPTION,
  GET_BOARD_OBJECT_DESCRIPTION,
  GET_BOARD_CONSTRAINTS_DESCRIPTION,
  LIST_BOARDS_DESCRIPTION,
} from "../descriptions.js";
import { getDesignOverview } from "../service/tools/board-overview.js";
import { queryComponent as queryBoardComponent } from "../service/tools/board-component.js";
import { queryNet as queryBoardNet } from "../service/tools/board-net.js";
import { queryLayer } from "../service/tools/board-layer.js";
import { queryFootprint } from "../service/tools/board-footprint.js";
import { queryDrc } from "../service/tools/board-drc.js";
import { queryObject } from "../service/tools/board-object.js";
import { queryConstraints } from "../service/tools/board-constraints.js";
import { listBoards } from "../service/tools/list-boards.js";
import { exportCadenceNetlist } from "../service/tools/cadence-export.js";
import { listComponents } from "../service/tools/list-components.js";
import { listDesigns } from "../service/tools/list-designs.js";
import { listNets } from "../service/tools/list-nets.js";
import { getPage, listPages, searchNotes } from "../service/tools/pages.js";
import { renderPage } from "../service/tools/render-page.js";
import { queryComponent } from "../service/tools/query-component.js";
import { queryXnetByNetName, queryXnetByPinName } from "../service/tools/query-xnet.js";
import { runErc } from "../service/tools/run-erc.js";
import {
  searchComponentsByDescription,
  searchComponentsByMpn,
  searchComponentsByRefdes,
} from "../service/tools/search-components.js";
import { searchNets } from "../service/tools/search-nets.js";
import { pageField, pagePins, pageResults } from "../service/pagination.js";
import { serviceContextFromEnvironment, type ServiceContext } from "../service/context.js";
import { resolvePath } from "../paths.js";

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
 * `export_cadence_netlist` runs Cadence's own exporter, which writes a netlist
 * directory beside the schematic and overwrites an earlier export in place.
 */
export const WRITES_TO_DISK: ToolAnnotations = Object.freeze({
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
});

/** One native design variant, or the explicit base build. */
export const DESIGN_VARIANT_ARGUMENT = z
  .string()
  .min(1)
  .optional()
  .describe(
    "Design variant name from list_designs' design_variants. Required when the design records named variants, which are its only builds. <Default> (alias: default) is the one build of a design that records none"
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

const maxResults = (field: string) =>
  z
    .number()
    .int()
    .min(1)
    .optional()
    .default(50)
    .describe(`Max ${field} entries to return. Default: 50.`);

const offset = (field: string) =>
  z
    .number()
    .int()
    .min(0)
    .optional()
    .default(0)
    .describe(`Index of the first ${field} entry to return, from next_offset. Default: 0.`);

// =============================================================================
// Tools
// =============================================================================

export const listDesignsTool = defineTool({
  name: "list_designs",
  title: "List designs",
  description: LIST_DESIGNS_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    path: z.string().optional().describe("Path to directory to search for designs"),
    pattern: z.string().optional().describe("Regex pattern to filter design names"),
    max_depth: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("Max directory recursion depth (0 = no recursion). Omit for unlimited."),
    max_results: maxResults("designs"),
    offset: offset("designs"),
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
  inputSchema: z.strictObject({
    design: z.string().describe("Path to design file, as returned by list_designs"),
    type: z.string().describe("Component prefix: U, C, R, L, etc."),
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
  run: async ({ design, type, include_dns, design_variant, max_results, offset }, context) =>
    pageField(
      await listComponents(design, type, include_dns, design_variant, context),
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
  inputSchema: z.strictObject({
    design: z.string().describe("Path to design file"),
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("nets"),
    offset: offset("nets"),
  }),
  run: async ({ design, design_variant, max_results, offset }, context) =>
    pageField(await listNets(design, design_variant, context), "nets", max_results, offset),
});

export const searchNetsTool = defineTool({
  name: "search_nets",
  title: "Search nets",
  description: SEARCH_NETS_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    pattern: z.string().describe("Regex pattern"),
    design: z.string().describe("Path to design file"),
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("results"),
    offset: offset("results"),
  }),
  run: async ({ pattern, design, design_variant, max_results, offset }, context) =>
    pageResults(await searchNets(pattern, design, design_variant, context), max_results, offset),
});

export const searchComponentsByRefdesTool = defineTool({
  name: "search_components_by_refdes",
  title: "Search components by refdes",
  description: SEARCH_COMPONENTS_BY_REFDES_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    pattern: z.string().describe("Regex pattern for refdes"),
    design: z.string().describe("Path to design file"),
    include_dns: INCLUDE_DNS_IN_SEARCH,
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("results"),
    offset: offset("results"),
  }),
  run: async ({ pattern, design, include_dns, design_variant, max_results, offset }, context) =>
    pageResults(
      await searchComponentsByRefdes(pattern, design, include_dns, design_variant, context),
      max_results,
      offset
    ),
});

export const searchComponentsByMpnTool = defineTool({
  name: "search_components_by_mpn",
  title: "Search components by MPN",
  description: SEARCH_COMPONENTS_BY_MPN_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    pattern: z.string().describe("Regex pattern for MPN"),
    design: z.string().describe("Path to design file"),
    include_dns: INCLUDE_DNS_IN_SEARCH,
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("results"),
    offset: offset("results"),
  }),
  run: async ({ pattern, design, include_dns, design_variant, max_results, offset }, context) =>
    pageResults(
      await searchComponentsByMpn(pattern, design, include_dns, design_variant, context),
      max_results,
      offset
    ),
});

export const searchComponentsByDescriptionTool = defineTool({
  name: "search_components_by_description",
  title: "Search components by description",
  description: SEARCH_COMPONENTS_BY_DESCRIPTION_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    pattern: z.string().describe("Regex pattern for description"),
    design: z.string().describe("Path to design file"),
    include_dns: INCLUDE_DNS_IN_SEARCH,
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("results"),
    offset: offset("results"),
  }),
  run: async ({ pattern, design, include_dns, design_variant, max_results, offset }, context) =>
    pageResults(
      await searchComponentsByDescription(pattern, design, include_dns, design_variant, context),
      max_results,
      offset
    ),
});

export const queryXnetByNetNameTool = defineTool({
  name: "query_xnet_by_net_name",
  title: "Trace XNET from a net",
  description: QUERY_XNET_BY_NET_NAME_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    design: z.string().describe("Path to design file"),
    net_name: z
      .string()
      .describe(
        "Net name. An exact match wins; otherwise it is matched ignoring leading and trailing whitespace, and for Cadence as a 31-character PSTWRITER 16.6 name"
      ),
    skip_types: z
      .array(z.string())
      .optional()
      .describe("Component prefixes to exclude (e.g., ['C', 'L'])"),
    include_dns: INCLUDE_DNS_IN_TRAVERSAL,
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("components_by_mpn"),
    offset: offset("components_by_mpn"),
  }),
  run: async (
    { design, net_name, skip_types, include_dns, design_variant, max_results, offset },
    context
  ) =>
    pageField(
      await queryXnetByNetName(design, net_name, skip_types, include_dns, design_variant, context),
      "components_by_mpn",
      max_results,
      offset
    ),
});

export const queryXnetByPinNameTool = defineTool({
  name: "query_xnet_by_pin_name",
  title: "Trace XNET from a pin",
  description: QUERY_XNET_BY_PIN_NAME_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    design: z.string().describe("Path to design file"),
    pin_name: z.string().describe("Pin spec: REFDES.PIN (e.g., U2.10, U1.A5)"),
    skip_types: z.array(z.string()).optional().describe("Component prefixes to exclude"),
    include_dns: INCLUDE_DNS_IN_TRAVERSAL,
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("components_by_mpn"),
    offset: offset("components_by_mpn"),
  }),
  run: async (
    { design, pin_name, skip_types, include_dns, design_variant, max_results, offset },
    context
  ) =>
    pageField(
      await queryXnetByPinName(design, pin_name, skip_types, include_dns, design_variant, context),
      "components_by_mpn",
      max_results,
      offset
    ),
});

export const queryComponentTool = defineTool({
  name: "query_component",
  title: "Get component details",
  description: QUERY_COMPONENT_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    design: z.string().describe("Path to design file"),
    refdes: z.string().describe("Component reference designator"),
    design_variant: DESIGN_VARIANT_ARGUMENT,
    max_results: maxResults("pins"),
    offset: offset("pins"),
  }),
  run: async ({ design, refdes, design_variant, max_results, offset }, context) =>
    pagePins(await queryComponent(design, refdes, design_variant, context), max_results, offset),
});

export const runErcTool = defineTool({
  name: "run_erc",
  title: "Run electrical rule checks",
  description: RUN_ERC_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    design: z.string().describe("Path to design file"),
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
    { design, include_dns, include_rules, exclude_rules, design_variant, max_results, offset },
    context
  ) =>
    runErc(
      design,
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

/** Dormant: registered only when `CADENCE_EXPORT_ENABLED` is on. */
export const exportCadenceNetlistTool = defineTool({
  name: "export_cadence_netlist",
  title: "Export Cadence netlist (deprecated)",
  description: EXPORT_CADENCE_NETLIST_DESCRIPTION,
  annotations: WRITES_TO_DISK,
  inputSchema: z.strictObject({
    design: z.string().describe("Path to .DSN schematic file"),
  }),
  run: ({ design }, context) => exportCadenceNetlist(resolvePath(design, context.root)),
});

export const listPagesTool = defineTool({
  name: "list_pages",
  title: "List pages",
  description: LIST_PAGES_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    design: z.string().describe("Path to a .DSN design, as returned by list_designs"),
  }),
  run: ({ design }, context) => listPages(design, context),
});

export const getPageTool = defineTool({
  name: "get_page",
  title: "Get page",
  description: GET_PAGE_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    design: z.string().describe("Path to a .DSN design, as returned by list_designs"),
    page: z
      .string()
      .min(1)
      .describe(
        "Page as list_pages names it; its plain name, or <schematic>/<page>, when only one page has that name"
      ),
  }),
  run: ({ design, page }, context) => getPage(design, page, context),
});

export const searchNotesTool = defineTool({
  name: "search_notes",
  title: "Search notes",
  description: SEARCH_NOTES_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    design: z.string().describe("Path to a .DSN design, as returned by list_designs"),
    pattern: z.string().describe("Regex pattern, matched case-insensitively against each note"),
    max_results: maxResults("text_notes"),
    offset: offset("text_notes"),
  }),
  run: async ({ design, pattern, max_results, offset }, context) =>
    pageField(await searchNotes(design, pattern, context), "text_notes", max_results, offset),
});

/** render_page's arguments; the command line adds --output. */
export const RENDER_PAGE_ARGUMENTS = {
  design: z.string().describe("Path to a .DSN design, as returned by list_designs"),
  page: z.string().min(1).describe("Page as list_pages names it"),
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
  inputSchema: z.strictObject(RENDER_PAGE_ARGUMENTS),
  run: ({ design, page, focus }, context) => renderPage(design, page, focus, context),
});

// =============================================================================
// Board tools
// =============================================================================

const ANY_BOARD = z
  .string()
  .describe("Path to an IPC-2581 XML file or an Allegro .brd file (Allegro 16.0 to 25.1)");
const ALLEGRO_BOARD = z.string().describe("Path to an Allegro .brd file (Allegro 16.0 to 25.1)");

export const listBoardsTool = defineTool({
  name: "list_boards",
  title: "List boards",
  description: LIST_BOARDS_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    path: z.string().optional().describe("Path to directory to search for boards"),
    pattern: z.string().optional().describe("Regex pattern to filter board names"),
    max_depth: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("Max directory recursion depth (0 = no recursion). Omit for unlimited."),
    max_results: maxResults("boards"),
    offset: z
      .number()
      .int()
      .min(0)
      .optional()
      .default(0)
      .describe("Index of the first boards entry to return. Default: 0."),
  }),
  run: ({ path, pattern, max_depth, max_results, offset }, context) =>
    listBoards(
      { searchPath: path, pattern, maxDepth: max_depth, maxResults: max_results, offset },
      context
    ),
});

export const getBoardOverviewTool = defineTool({
  name: "get_board_overview",
  title: "Board overview",
  description: GET_BOARD_OVERVIEW_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({ board: ANY_BOARD }),
  run: ({ board }, context) => getDesignOverview(board, context),
});

export const queryBoardComponentTool = defineTool({
  name: "query_board_component",
  title: "Board component by refdes",
  description: QUERY_BOARD_COMPONENT_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    board: ANY_BOARD,
    refdes: z.string().describe("Exact component reference designator (e.g., 'U5', 'C10', 'R22')"),
    detail: z
      .enum(["summary", "full"])
      .default("summary")
      .describe(
        "How much to return. 'summary' (default) gives the pad count and distinct pad shapes. 'full' additionally returns the exact coordinate of each pad; components with very many pads are sampled. Use 'full' only when you need exact pad positions, since responses are larger."
      ),
  }),
  run: ({ board, refdes, detail }, context) => queryBoardComponent(board, refdes, detail, context),
});

export const queryBoardNetTool = defineTool({
  name: "query_board_net",
  title: "Board nets by pattern",
  description: QUERY_BOARD_NET_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    board: ANY_BOARD,
    pattern: z
      .string()
      .describe("Regex pattern for net name (e.g., '^DDR_D0$', 'CLK', '^VCC_3V3$')"),
    detail: z
      .enum(["summary", "full"])
      .default("summary")
      .describe(
        "How much to return. 'summary' (default) gives the per-layer routing summary and via counts. 'full' additionally returns exact geometry: every via coordinate and the full shape of each routed trace (its vertices, width, and arc data for curved traces); large nets are sampled and the response is marked truncated. Use 'full' only when you need exact coordinates, since responses are larger."
      ),
  }),
  run: ({ board, pattern, detail }, context) => queryBoardNet(board, pattern, detail, context),
});

export const getBoardLayerTool = defineTool({
  name: "get_board_layer",
  title: "Items on a board layer",
  description: GET_BOARD_LAYER_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    board: ALLEGRO_BOARD,
    layer: z
      .string()
      .describe(
        "Case-insensitive regex on CLASS/SUBCLASS layer names (e.g. 'SILKSCREEN_TOP', '^PACKAGE_GEOMETRY/PLACE_BOUND', 'KEEPOUT')"
      ),
    refdes: z.string().optional().describe("Only items drawn by this component (exact refdes)"),
    within: z
      .string()
      .optional()
      .describe("Only items overlapping this box: 'minX,minY,maxX,maxY' in microns"),
    detail: z
      .enum(["summary", "full"])
      .default("summary")
      .describe(
        "'summary' (default) gives counts, filled area and extent per layer. 'full' adds every item's geometry and text, sampled across layers when there are very many."
      ),
  }),
  run: ({ board, layer, refdes, within, detail }, context) =>
    queryLayer(board, layer, { refdes, within, detail }, context),
});

export const queryBoardFootprintTool = defineTool({
  name: "query_board_footprint",
  title: "Board footprint and padstack definitions",
  description: QUERY_BOARD_FOOTPRINT_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    board: ALLEGRO_BOARD,
    pattern: z
      .string()
      .describe(
        "Case-insensitive regex on footprint and padstack names (e.g. '^SOIC', 'QFN48', 'VIA')"
      ),
    detail: z
      .enum(["summary", "full"])
      .default("summary")
      .describe(
        "'summary' (default) describes each definition. 'full' adds footprint pins and template drawing, capped."
      ),
  }),
  run: ({ board, pattern, detail }, context) => queryFootprint(board, pattern, detail, context),
});

export const getBoardDrcTool = defineTool({
  name: "get_board_drc",
  title: "Board DRC markers and checks",
  description: GET_BOARD_DRC_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    board: z.string().describe("Path to an Allegro .brd file (Allegro 17.2 to 25.1)"),
    check: z
      .string()
      .optional()
      .describe(
        "Only checks whose name matches this case-insensitive regex (e.g. 'SPACING', 'PACKAGE')"
      ),
    detail: z
      .enum(["summary", "full"])
      .default("summary")
      .describe(
        "'summary' (default) gives counts. 'full' adds each marker (sampled across checks) and the checks that are on."
      ),
  }),
  run: ({ board, check, detail }, context) => queryDrc(board, check, detail, context),
});

export const getBoardObjectTool = defineTool({
  name: "get_board_object",
  title: "Raw board database objects",
  description: GET_BOARD_OBJECT_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    board: ALLEGRO_BOARD,
    key: z.string().optional().describe("A block key, decimal or hex (e.g. '81234' or '0x13d52')"),
    type: z.string().optional().describe("A block type number, e.g. '0x1B' (nets) or '0x21'"),
    attachment: z
      .string()
      .optional()
      .describe("An attachment name, e.g. 'ALLEGRO_DESIGN_WAS_LAST_SAVED'"),
  }),
  run: ({ board, key, type, attachment }, context) =>
    queryObject(board, { key, type, attachment }, context),
});

export const getBoardConstraintsTool = defineTool({
  name: "get_board_constraints",
  title: "Board layout constraints",
  description: GET_BOARD_CONSTRAINTS_DESCRIPTION,
  annotations: READ_ONLY,
  inputSchema: z.strictObject({
    board: z.string().describe("Path to a .tcfx, .dcf or .brd file"),
    section: z
      .string()
      .optional()
      .describe("Section name to query (e.g., 'PhysicalCSet', 'SpacingCSet'). Omit for overview."),
  }),
  run: ({ board, section }, context) => queryConstraints(board, section, context),
});

// =============================================================================
// Registry
// =============================================================================

/**
 * Tools kept in the code but offered only when their feature flag is on
 * (src/features.ts). A tool not named here is always offered.
 */
const FEATURE_FLAGS: Readonly<Record<string, boolean>> = {
  export_cadence_netlist: CADENCE_EXPORT_ENABLED,
};

/** Every tool this build offers, in the order clients list them. */
export const TOOLS: readonly AnyToolDefinition[] = Object.freeze(
  (
    [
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
      queryBoardComponentTool,
      queryBoardNetTool,
      getBoardLayerTool,
      queryBoardFootprintTool,
      getBoardDrcTool,
      getBoardObjectTool,
      getBoardConstraintsTool,
      exportCadenceNetlistTool,
    ] as AnyToolDefinition[]
  ).filter((tool) => FEATURE_FLAGS[tool.name] ?? true)
);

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
    return { error: `Invalid arguments for ${name}: ${z.prettifyError(parsed.error)}` };
  }
  try {
    return await tool.run(parsed.data, context);
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
};
