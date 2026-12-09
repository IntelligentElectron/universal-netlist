/**
 * The positional functions `./service` has always exported, kept as thin
 * wrappers over the tool registry. Each one builds the tool's arguments and
 * calls it, so its defaults are the schema's, and it reads designs from the
 * local disk with the environment's settings, as it always has.
 *
 * New code calls `createNetlistService` instead, whose methods take the tool's
 * own argument names and whose files and settings come from options.
 */

import { callTool } from "../tools/index.js";
import { serviceContextFromEnvironment } from "./context.js";
import type { ListDesignsOptions } from "./tools/list-designs.js";
import type { ErcOptions, ErcResult } from "./tools/run-erc.js";
import type {
  AggregatedCircuitResult,
  ErrorResult,
  ListComponentsResult,
  ListDesignsResult,
  ListNetsResult,
  QueryComponentResult,
  SearchComponentsResult,
  SearchNetsResult,
} from "../types.js";

/**
 * Run a tool on the environment's context, keeping only the arguments given.
 * An empty design variant is no variant, as these functions have always read
 * it, though the tool's schema refuses one.
 */
const run = <R>(name: string, args: Record<string, unknown>): Promise<R | ErrorResult> =>
  callTool(
    name,
    Object.fromEntries(
      Object.entries(args).filter(
        ([key, value]) => value !== undefined && !(key === "design_variant" && value === "")
      )
    ),
    serviceContextFromEnvironment()
  ) as Promise<R | ErrorResult>;

/** Every entry of a paged list: these functions return whole lists unless asked for a page. */
const ALL = Number.MAX_SAFE_INTEGER;

export const listDesigns = (
  options: ListDesignsOptions = {}
): Promise<ListDesignsResult | ErrorResult> =>
  run("list_schematics", {
    path: options.searchPath,
    pattern: options.pattern,
    max_depth: options.maxDepth,
    max_results: options.maxResults ?? ALL,
    offset: options.offset,
  });

export const listComponents = (
  design: string,
  type: string,
  includeDns?: boolean,
  designVariant?: string
): Promise<ListComponentsResult | ErrorResult> =>
  run("list_components", {
    schematic: design,
    prefix: type,
    include_dns: includeDns,
    design_variant: designVariant,
    max_results: ALL,
  });

export const listNets = (
  design: string,
  designVariant?: string
): Promise<ListNetsResult | ErrorResult> =>
  run("list_nets", { schematic: design, design_variant: designVariant, max_results: ALL });

export const searchNets = (
  pattern: string,
  design: string,
  designVariant?: string
): Promise<SearchNetsResult | ErrorResult> =>
  run("search_nets", {
    pattern,
    schematic: design,
    design_variant: designVariant,
    max_results: ALL,
  });

const searchComponents =
  (name: string) =>
  (
    pattern: string,
    design: string,
    includeDns?: boolean,
    designVariant?: string
  ): Promise<SearchComponentsResult | ErrorResult> =>
    run(name, {
      pattern,
      schematic: design,
      include_dns: includeDns,
      design_variant: designVariant,
      max_results: ALL,
    });

export const searchComponentsByRefdes = searchComponents("search_components_by_refdes");
export const searchComponentsByMpn = searchComponents("search_components_by_mpn");
export const searchComponentsByDescription = searchComponents("search_components_by_description");

export const queryComponent = (
  design: string,
  refdes: string,
  designVariant?: string
): Promise<QueryComponentResult | ErrorResult> =>
  run("query_component", {
    schematic: design,
    refdes,
    design_variant: designVariant,
    max_results: ALL,
  });

const queryXnet =
  (name: string, key: "net" | "pin") =>
  (
    design: string,
    query: string,
    skipTypes?: string[],
    includeDns?: boolean,
    designVariant?: string
  ): Promise<AggregatedCircuitResult | ErrorResult> =>
    run(name, {
      schematic: design,
      [key]: query,
      skip_prefixes: skipTypes,
      include_dns: includeDns,
      design_variant: designVariant,
      max_results: ALL,
    });

export const queryXnetByNetName = queryXnet("query_xnet_by_net", "net");
export const queryXnetByPinName = queryXnet("query_xnet_by_pin", "pin");

export const runErc = (design: string, opts: ErcOptions = {}): Promise<ErcResult | ErrorResult> =>
  run("run_erc", {
    schematic: design,
    include_dns: opts.includeDns,
    include_rules: opts.includeRules,
    exclude_rules: opts.excludeRules,
    design_variant: opts.designVariant,
    max_results: opts.maxResults ?? ALL,
    offset: opts.offset,
  });
