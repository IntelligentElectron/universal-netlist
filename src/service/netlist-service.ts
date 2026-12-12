/**
 * The library entry point: every tool as a method, run against the files,
 * root and settings the host chooses.
 *
 * Methods take one object whose fields are named as the tool's arguments
 * (`schematic`, `include_dns`, `design_variant`), are parsed by the tool's schema
 * so its defaults apply, and resolve to the tool's result. A failure is an
 * `{ error }` result, never a rejection.
 */

import {
  TOOLS,
  callTool,
  type AnyToolDefinition,
  type ToolArgs,
  type ToolResult,
  type listComponentsTool,
  type listDesignsTool,
  type listNetsTool,
  type listPagesTool,
  type getPageTool,
  type searchNotesTool,
  type renderPageTool,
  type listBoardsTool,
  type getBoardOverviewTool,
  type listBoardComponentsTool,
  type queryBoardComponentTool,
  type queryBoardNetTool,
  type queryBoardLayerTool,
  type queryBoardFootprintTool,
  type getBoardStackupTool,
  type getBoardRulesTool,
  type renderBoardTool,
  type queryBoardDistanceTool,
  type runDrcTool,
  type queryComponentTool,
  type queryXnetByNetNameTool,
  type queryXnetByPinNameTool,
  type runErcTool,
  type searchComponentsByDescriptionTool,
  type searchComponentsByMpnTool,
  type searchComponentsByRefdesTool,
  type searchNetsTool,
} from "../tools/index.js";
import {
  nodeFileReader,
  passwordList,
  type FileReader,
  type KicadCliOptions,
} from "../parsers/context.js";
import type { ErrorResult } from "../types.js";
import type { ServiceContext } from "./context.js";
import { DEFAULT_MAX_ENTRIES, MemoryCacheStore, TieredCacheStore } from "./cache.js";
import { DiskCacheStore } from "./disk-cache.js";

/** Secrets a design may need to open. */
export interface NetlistServiceSecrets {
  /** Passwords to try, in order, on a password-protected OrCAD `.DSN`. */
  readonly dsnPasswords?: readonly string[];
}

/** How a service keeps parses between queries. */
export interface NetlistServiceCache {
  /** Parses kept in memory, least recently used dropped first. Default 8; 0 keeps none. */
  readonly maxEntries?: number;
  /**
   * A directory to keep parses in across processes too. The directory is
   * created if needed; one that cannot be written is skipped, never failing a
   * query.
   */
  readonly dir?: string;
  /** Cap on the directory's size in bytes. Default 256 MiB. */
  readonly maxBytes?: number;
}

/** How a service reads designs. Every field is optional. */
export interface NetlistServiceOptions {
  /** Where design files are read from. Default: the local disk. */
  readonly files?: FileReader;
  /** The directory relative paths resolve against. Default: the working directory. */
  readonly root?: string;
  readonly secrets?: NetlistServiceSecrets;
  /**
   * How to run `kicad-cli` for a KiCad design with no saved `.net`, or `false`
   * to never run it. Default: on with the local disk, found at the platform's
   * install locations or on PATH; off with any other `files` reader, since
   * `kicad-cli` reads the local disk itself.
   */
  readonly kicadCli?: KicadCliOptions | false;
  /**
   * The parse cache: a design is parsed once and reused until a file it reads
   * changes. Default: 8 parses in memory. `false` parses on every query.
   */
  readonly cache?: NetlistServiceCache | false;
}

/** The store a cache option describes. */
export const cacheStoreFor = (option: NetlistServiceCache | false | undefined) => {
  if (option === false) return undefined;
  const memory = new MemoryCacheStore(option?.maxEntries ?? DEFAULT_MAX_ENTRIES);
  if (!option?.dir) return memory.maxEntries > 0 ? memory : undefined;
  const disk = new DiskCacheStore(option.dir, option.maxBytes);
  return new TieredCacheStore(memory, disk);
};

type Method<T> = (args: ToolArgs<T>) => Promise<ToolResult<T> | ErrorResult>;

/** Every tool as a method, plus dispatch by tool name. */
export interface NetlistService {
  listSchematics(
    args?: ToolArgs<typeof listDesignsTool>
  ): Promise<ToolResult<typeof listDesignsTool>>;
  listComponents: Method<typeof listComponentsTool>;
  listNets: Method<typeof listNetsTool>;
  searchNets: Method<typeof searchNetsTool>;
  searchComponentsByRefdes: Method<typeof searchComponentsByRefdesTool>;
  searchComponentsByMpn: Method<typeof searchComponentsByMpnTool>;
  searchComponentsByDescription: Method<typeof searchComponentsByDescriptionTool>;
  queryXnetByNet: Method<typeof queryXnetByNetNameTool>;
  queryXnetByPin: Method<typeof queryXnetByPinNameTool>;
  queryComponent: Method<typeof queryComponentTool>;
  runErc: Method<typeof runErcTool>;
  listPages: Method<typeof listPagesTool>;
  queryPage: Method<typeof getPageTool>;
  searchNotes: Method<typeof searchNotesTool>;
  renderPage: Method<typeof renderPageTool>;
  listBoards(args?: ToolArgs<typeof listBoardsTool>): Promise<ToolResult<typeof listBoardsTool>>;
  getBoardOverview: Method<typeof getBoardOverviewTool>;
  listBoardComponents: Method<typeof listBoardComponentsTool>;
  queryBoardComponent: Method<typeof queryBoardComponentTool>;
  queryBoardNet: Method<typeof queryBoardNetTool>;
  queryBoardLayer: Method<typeof queryBoardLayerTool>;
  queryBoardFootprint: Method<typeof queryBoardFootprintTool>;
  getBoardStackup: Method<typeof getBoardStackupTool>;
  getBoardRules: Method<typeof getBoardRulesTool>;
  renderBoard: Method<typeof renderBoardTool>;
  queryBoardDistance: Method<typeof queryBoardDistanceTool>;
  runDrc: Method<typeof runDrcTool>;
  /** Call a tool by its snake_case name, as an MCP client would. */
  call(name: string, args?: unknown): Promise<unknown>;
  /** The tools this service offers. */
  readonly tools: readonly AnyToolDefinition[];
  /** What the service reads through. */
  readonly context: ServiceContext;
}

/** A service over an already built context: the MCP server's and the CLI's. */
export const serviceFor = (context: ServiceContext): NetlistService => {
  const call = (name: string, args: unknown = {}) => callTool(name, args, context);
  // Each method is its tool, named in camelCase; the cast restores the result
  // type the registry erased.
  const method =
    <T>(name: string): Method<T> =>
    (args) =>
      call(name, args) as Promise<ToolResult<T> | ErrorResult>;
  return Object.freeze({
    listSchematics: (args = {}) =>
      call("list_schematics", args) as Promise<ToolResult<typeof listDesignsTool>>,
    listComponents: method<typeof listComponentsTool>("list_components"),
    listNets: method<typeof listNetsTool>("list_nets"),
    searchNets: method<typeof searchNetsTool>("search_nets"),
    searchComponentsByRefdes: method<typeof searchComponentsByRefdesTool>(
      "search_components_by_refdes"
    ),
    searchComponentsByMpn: method<typeof searchComponentsByMpnTool>("search_components_by_mpn"),
    searchComponentsByDescription: method<typeof searchComponentsByDescriptionTool>(
      "search_components_by_description"
    ),
    queryXnetByNet: method<typeof queryXnetByNetNameTool>("query_xnet_by_net"),
    queryXnetByPin: method<typeof queryXnetByPinNameTool>("query_xnet_by_pin"),
    queryComponent: method<typeof queryComponentTool>("query_component"),
    runErc: method<typeof runErcTool>("run_erc"),
    listPages: method<typeof listPagesTool>("list_pages"),
    queryPage: method<typeof getPageTool>("query_page"),
    searchNotes: method<typeof searchNotesTool>("search_notes"),
    renderPage: method<typeof renderPageTool>("render_page"),
    listBoards: (args = {}) =>
      call("list_boards", args) as Promise<ToolResult<typeof listBoardsTool>>,
    getBoardOverview: method<typeof getBoardOverviewTool>("get_board_overview"),
    listBoardComponents: method<typeof listBoardComponentsTool>("list_board_components"),
    queryBoardComponent: method<typeof queryBoardComponentTool>("query_board_component"),
    queryBoardNet: method<typeof queryBoardNetTool>("query_board_net"),
    queryBoardLayer: method<typeof queryBoardLayerTool>("query_board_layer"),
    queryBoardFootprint: method<typeof queryBoardFootprintTool>("query_board_footprint"),
    getBoardStackup: method<typeof getBoardStackupTool>("get_board_stackup"),
    getBoardRules: method<typeof getBoardRulesTool>("get_board_rules"),
    renderBoard: method<typeof renderBoardTool>("render_board"),
    queryBoardDistance: method<typeof queryBoardDistanceTool>("query_board_distance"),
    runDrc: method<typeof runDrcTool>("run_drc"),
    call,
    tools: TOOLS,
    context,
  });
};

/**
 * Create a service that reads designs as the options say. Nothing is taken
 * from the environment: a host passes the reader, root, secrets and
 * `kicad-cli` settings it wants.
 */
export const createNetlistService = (options: NetlistServiceOptions = {}): NetlistService => {
  const files = options.files ?? nodeFileReader;
  const kicadCli = options.kicadCli ?? (files === nodeFileReader ? {} : false);
  const cache = cacheStoreFor(options.cache);
  return serviceFor({
    parser: {
      files,
      kicadCli,
      dsnPasswords: passwordList(options.secrets?.dsnPasswords),
    },
    ...(options.root !== undefined ? { root: options.root } : {}),
    ...(cache ? { cache } : {}),
  });
};
