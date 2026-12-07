/**
 * TypeScript type definitions for netlist parsing and circuit analysis
 */

import type { DuplicatePart, RepeatedSection } from "./duplicate-refdes.js";
import type { ParserContext } from "./parsers/context.js";

// Import format-specific discovered design types from their parsers
import type { CadenceDiscoveredDesign } from "./parsers/cadence/discovery.js";
import type { AltiumDiscoveredDesign } from "./parsers/altium/discovery.js";
import type { KicadDiscoveredDesign } from "./parsers/kicad/discovery.js";
import type { UniversalDiscoveredDesign } from "./parsers/universal/discovery.js";

/**
 * Net connections from netlist
 * Format: { netName: { refdes: pinNumbers } }
 */
export interface NetConnections {
  [netName: string]: {
    [refdes: string]: string[];
  };
}

/**
 * A pin's electrical type, as its library symbol declares it.
 *
 * The first eight are the types Cadence Capture and Altium declare, `power`
 * being a supply pin of either direction. `power_in`, `power_out`,
 * `unspecified`, `free` and `no_connect` are the further types of KiCad, which
 * also declares the first seven.
 */
export const PIN_TYPES = [
  "input",
  "output",
  "bidirectional",
  "tristate",
  "open_collector",
  "open_emitter",
  "passive",
  "power",
  "power_in",
  "power_out",
  "unspecified",
  "free",
  "no_connect",
] as const;
export type PinType = (typeof PIN_TYPES)[number];

/**
 * Pin types by the code Capture (`pin_type`, docs/cadence-dsn-format.md §5.2.5)
 * and Altium (a pin record's `Electrical`, absent for 0) both write.
 */
export const PIN_TYPE_BY_CODE: readonly PinType[] = [
  "input",
  "bidirectional",
  "output",
  "open_collector",
  "passive",
  "tristate",
  "open_emitter",
  "power",
];

/** What a pin entry says about a pin beyond its net. */
export interface PinDetails {
  /** The pin's function name, set only when it differs from the pin number. */
  name?: string;
  /** The electrical type the pin's library symbol declares. */
  type?: PinType;
  /** Set on a power pin the symbol hides, which joins its net by name. */
  hidden?: true;
}

/**
 * Pin entry for component pin mappings.
 * Uses a string net name for a pin with nothing else to say, or an object with
 * the net and whichever of name, type and hidden the pin carries.
 */
export type PinEntry = string | (PinDetails & { net: string });

/**
 * Create a pin entry: a plain net name, or an object when the pin has a name
 * that differs from its number, a type, or is hidden.
 */
export const createPinEntry = (
  pinNumber: string,
  pinName: string | undefined,
  netName: string,
  details: Omit<PinDetails, "name"> = {}
): PinEntry => {
  const normalizedName = pinName?.trim();
  const name = normalizedName && normalizedName !== pinNumber ? normalizedName : undefined;
  if (name === undefined && details.type === undefined && !details.hidden) return netName;
  return {
    ...(name !== undefined && { name }),
    net: netName,
    ...(details.type !== undefined && { type: details.type }),
    ...(details.hidden && { hidden: true as const }),
  };
};

/**
 * Extract the net name from a pin entry.
 */
export const getPinNet = (entry: PinEntry): string =>
  typeof entry === "string" ? entry : entry.net;

/**
 * Component details from netlist
 */
export interface ComponentDetails {
  [refdes: string]: {
    /**
     * The manufacturer's part number, and nothing else.
     *
     * Omitted when the design records none. It is never filled from an internal
     * part number or a library symbol name: a field named for the manufacturer
     * that sometimes holds something else cannot be read without guessing which
     * it got this time, which is the whole reason `internal_pn` exists.
     *
     * An MPN is unique only within a manufacturer, so `manufacturer` is what
     * makes this a key rather than a string.
     */
    mpn?: string;
    /**
     * The part number the design's own organization identifies the part by.
     *
     * A different namespace from `mpn`, not a synonym for it. One MPN commonly
     * maps to several internal numbers, so the two cannot be collapsed and
     * neither can be derived from the other.
     */
    internal_pn?: string;
    /** The manufacturer's name, when the design records one. */
    manufacturer?: string;
    description?: string;
    comment?: string;
    value?: string;
    dns?: boolean;
    /** Set when the selected design variant substitutes another part for the base one. */
    alternate_part?: boolean;
    pins: Record<string, PinEntry>;
  };
}

/**
 * A design's parsed netlist.
 *
 * Built by `loadNetlist` for the tool call that asked for it and discarded when
 * that call returns: nothing here is held between calls, so every tool call
 * reads and parses the design again. This said "cached in memory", which it has
 * never been, and reading a design is the cost of every query as a result.
 */
export interface ParsedNetlist {
  nets: NetConnections;
  components: ComponentDetails;
  /**
   * Properties the design attaches to a net, keyed by net name and then by
   * property name, such as `DIFFERENTIAL_PAIR`. Omitted when no net has any.
   */
  netProperties?: Record<string, Record<string, string>>;
  /**
   * The schematic objects that give a net a name with leading or trailing
   * whitespace, keyed by that net. Only the Cadence .DSN parser fills it, and
   * only for such nets; it is omitted when there are none.
   */
  netLabelSources?: Record<string, NetLabelSource[]>;
  /**
   * Reference designators the schematic gives to more than one different part,
   * each with its parts' internal keys (`<refdes>~<n>`) and pages. Only the
   * Cadence .DSN parser fills it, and it is omitted when there are none.
   */
  duplicateRefdes?: Record<string, DuplicatePart[]>;
  /**
   * The sections a part draws more than once, by refdes (or by internal key
   * for a part that also shares its refdes with others). Only the Cadence .DSN
   * parser fills it, and it is omitted when there are none.
   */
  repeatedSections?: Record<string, RepeatedSection[]>;
}

/** A schematic object that names a net, and where it sits. */
export interface NetLabelSource {
  kind: "net_alias" | "off_page_connector" | "global" | "hierarchical_port";
  /** The object's text, whitespace included, uppercased as net names are. */
  text: string;
  /** The page the object is drawn on. */
  page: string;
  /** The object's location in the page's own coordinates, as the design stores them. */
  x: number;
  y: number;
}

/**
 * A net whose name a netlister writes differently, attached to every result
 * that reports the net.
 */
export interface NetNameWarning {
  /** The net's name as the schematic gives it, and as every tool reports it. */
  net: string;
  /**
   * The name the Allegro netlister writes for the net, for a Cadence design.
   * Omitted when the schematic does not decide it, or no export shows it: an
   * all-whitespace name, a name padded with other whitespace than spaces, a
   * name that reads the same as another net's once trimmed, or a padded label
   * inside a hierarchical block.
   */
  netlist_name?: string;
  problem:
    | "leading_whitespace"
    | "trailing_whitespace"
    | "leading_and_trailing_whitespace"
    | "whitespace_only"
    | "whitespace_before_block_suffix"
    /** No whitespace of its own, but reads the same as a net whose label carries it. */
    | "same_name_as_padded_net";
  /** Other nets whose names read the same as this one once label whitespace is removed. */
  same_name_after_trim?: string[];
  /** The objects that give the net its name, where the design records them. */
  sources?: NetLabelSource[];
  message: string;
}

/** A named design variant (assembly configuration) recorded by an EDA design. */
export interface DesignVariant {
  name: string;
  /**
   * Whether the vendor marks this variant as a build assembly. Altium records
   * it per variant as `AllowFabrication`; every Cadence CIS BOM variant is one
   * by definition. Omitted when the format has no such flag.
   */
  fabrication?: boolean;
}

/** One entry of a design's `design_variants` list in list_designs. */
export interface DesignVariantInfo extends DesignVariant {
  is_default?: boolean;
}

/** Options that select which assembly configuration a parser resolves. */
export interface ParseDesignOptions {
  /**
   * A declared variant's name, or the literal `<Default>` for the base build.
   * The plain alias `default` is resolved by the service before it gets here.
   */
  variant?: string;
  /** What to read files through, and the parser settings. Default: the environment's. */
  context?: ParserContext;
}

/**
 * Component in circuit query result
 */
export interface CircuitComponent {
  refdes: string;
  type?: string;
  mpn?: string;
  internal_pn?: string;
  manufacturer?: string;
  description?: string;
  comment?: string;
  value?: string;
  dns?: boolean;
  /** Set when the selected design variant substitutes another part for the base one. */
  alternate_part?: boolean;
  connections: Array<{
    net: string;
    pins: string[];
  }>;
}

/**
 * Result from circuit query methods (by net or pin)
 */
export interface CircuitResult {
  starting_point: string;
  components: CircuitComponent[];
  visited_nets: string[];
}

/**
 * Error result structure
 */
export interface ErrorResult {
  error: string;
}

/**
 * Pin-to-net connection (pins grouped by net)
 */
export interface PinNetConnection {
  net: string;
  pins: string[];
}

/**
 * Orientation variant for 2-pin components (tracks polarity placement)
 */
export interface OrientationVariant {
  count: number;
  refdes: string[];
  connections: PinNetConnection[];
}

/**
 * Aggregated component group (grouped by MPN or description)
 */
export interface AggregatedComponent {
  mpn?: string;
  internal_pn?: string;
  manufacturer?: string;
  description?: string;
  comment?: string;
  value?: string;
  dns?: boolean;
  /** Set when the selected design variant substitutes another part for the base one. */
  alternate_part?: boolean;
  total_count: number;
  refdes?: string[];
  /** DUPLICATE_REFDES_ERROR when this is one of several parts sharing its refdes. */
  error?: string;
  connections?: PinNetConnection[];
  orientations?: OrientationVariant[];
}

/**
 * A note about some of the components in a result, stated once with every
 * refdes it applies to.
 */
export interface ComponentNote {
  note: string;
  refdes: string[];
}

/**
 * Result from circuit query with MPN aggregation
 */
export interface AggregatedCircuitResult {
  /** The design variant this result describes: a native name or `<Default>`. */
  design_variant: string;
  starting_point: string;
  net?: string;
  total_components: number;
  unique_configurations: number;
  components_by_mpn: AggregatedComponent[];
  /** Notes about some of the components, each with the refdes it applies to. */
  component_notes?: ComponentNote[];
  visited_nets: string[];
  circuit_hash: string;
  skipped?: Record<string, number>;
  /** How the queried name was matched, when it was not the net's exact name. */
  notes?: string[];
  /** Nets in this result whose names a netlister writes differently. */
  net_name_warnings?: NetNameWarning[];
  /** The design's own properties of nets in this result, such as DIFFERENTIAL_PAIR and VOLTAGE. */
  net_properties?: Record<string, Record<string, string>>;
  /** The offset of the next page of `components_by_mpn`, when this page is not the last. */
  next_offset?: number;
}

// Re-export format-specific discovered design types for consumers
export type {
  CadenceDiscoveredDesign,
  AltiumDiscoveredDesign,
  KicadDiscoveredDesign,
  UniversalDiscoveredDesign,
};

/**
 * Discovered design metadata (discriminated union by format).
 */
export type DiscoveredDesign =
  | CadenceDiscoveredDesign
  | AltiumDiscoveredDesign
  | KicadDiscoveredDesign
  | UniversalDiscoveredDesign;

/**
 * Design info returned from list_designs
 */
export interface DesignInfo {
  name: string;
  path: string;
  /**
   * The builds the design has: every native design variant it records, or
   * `<Default>` alone when it records none. A design that lists a native
   * variant requires `design_variant` on every query, as one of those names.
   */
  design_variants: DesignVariantInfo[];
  /**
   * Set when the design's own file shows that this server cannot read it, such as an
   * OrCAD design saved in an older Capture format. `error` then says why; every query
   * on the design is refused with the same message.
   */
  unsupported?: boolean;
  error?: string;
}

/**
 * Result from listDesigns.
 *
 * `root` is the absolute directory the search actually ran in. It is reported on
 * every result because the search root is the one thing a caller cannot check
 * from the designs alone: a mistyped or omitted `path` falls back to the
 * server's working directory and returns a list of real designs from somewhere
 * else entirely, which reads exactly like a correct answer.
 */
export interface ListDesignsResult {
  root: string;
  designs: DesignInfo[];
  notes?: string[];
  /** The offset of the next page, when there are more entries. */
  next_offset?: number;
}

/**
 * Component entry grouped by MPN for list/search results.
 */
export interface ComponentGroup {
  refdes: string[];
  /** DUPLICATE_REFDES_ERROR when this is one of several parts sharing its refdes. */
  error?: string;
  count: number;
  mpn?: string;
  internal_pn?: string;
  manufacturer?: string;
  description?: string;
  comment?: string;
  value?: string;
  dns?: boolean;
  /** Set when the selected design variant substitutes another part for the base one. */
  alternate_part?: boolean;
}

/**
 * List components result.
 */
export interface ListComponentsResult {
  /** The design variant this result describes: a native name or `<Default>`. */
  design_variant: string;
  components: ComponentGroup[];
  /** Notes about some of the components, each with the refdes it applies to. */
  component_notes?: ComponentNote[];
  notes?: string[];
  /** The offset of the next page, when there are more entries. */
  next_offset?: number;
}

/**
 * List nets result.
 */
export interface ListNetsResult {
  /** The design variant this result describes: a native name or `<Default>`. */
  design_variant: string;
  nets: string[];
  /** Nets in this result whose names a netlister writes differently. */
  net_name_warnings?: NetNameWarning[];
  notes?: string[];
  /** The offset of the next page, when there are more entries. */
  next_offset?: number;
}

/**
 * Search components results with optional notes for empty results.
 */
export interface SearchComponentsResult {
  /** The design variant this result describes: a native name or `<Default>`. */
  design_variant: string;
  results: Record<string, ComponentGroup[]>;
  /** Notes about some of the components, each with the refdes it applies to. */
  component_notes?: ComponentNote[];
  notes?: string[];
  /** The offset of the next page, when there are more entries. */
  next_offset?: number;
}

/**
 * Search nets results with optional notes for empty results.
 */
export interface SearchNetsResult {
  /** The design variant this result describes: a native name or `<Default>`. */
  design_variant: string;
  results: Record<string, string[]>;
  notes?: string[];
  /** Nets in this result whose names a netlister writes differently. */
  net_name_warnings?: NetNameWarning[];
  /** The design's own properties of nets in this result, such as DIFFERENTIAL_PAIR and VOLTAGE. */
  net_properties?: Record<string, Record<string, string>>;
  /** The offset of the next page, when there are more entries. */
  next_offset?: number;
}

/**
 * Query component details (pins mapped to nets).
 */
export interface QueryComponentResult extends ComponentDetailsResult {
  /** The design variant this result describes: a native name or `<Default>`. */
  design_variant: string;
  /** The offset of the next page of pins, when there are more. */
  next_offset?: number;
}

/** query_component for a refdes the schematic gives to several different parts. */
export interface DuplicateComponentResult {
  /** The design variant this result describes: a native name or `<Default>`. */
  design_variant: string;
  refdes: string;
  /** Every part with this refdes, each carrying DUPLICATE_REFDES_ERROR. */
  components: ComponentDetailsResult[];
  notes?: string[];
  /** The offset of the next page of pins, counted across the parts, when there are more. */
  next_offset?: number;
}

/** One part's details (pins mapped to nets). */
export interface ComponentDetailsResult {
  refdes: string;
  /** DUPLICATE_REFDES_ERROR when this is one of several parts sharing its refdes. */
  error?: string;
  mpn?: string;
  internal_pn?: string;
  manufacturer?: string;
  description?: string;
  comment?: string;
  value?: string;
  dns?: boolean;
  /** Set when the selected design variant substitutes another part for the base one. */
  alternate_part?: boolean;
  pins: Record<string, PinEntry>;
  notes?: string[];
  /** Nets in this result whose names a netlister writes differently. */
  net_name_warnings?: NetNameWarning[];
}

/**
 * Whether a result is a failure. A record can carry its own `error` (a
 * duplicated refdes) beside its data; a failure carries nothing else.
 */
export const isErrorResult = (result: unknown): result is ErrorResult =>
  typeof result === "object" &&
  result !== null &&
  typeof (result as ErrorResult).error === "string" &&
  Object.keys(result).length === 1;

/**
 * Options for design discovery.
 */
export interface DiscoverDesignsOptions {
  /** Maximum directory recursion depth (0 = no recursion). Omit for unlimited. */
  maxDepth?: number;
  /** What to read files through, and the parser settings. Default: the environment's. */
  context?: ParserContext;
}

/**
 * Handler interface for EDA project format plugins.
 * Each EDA tool (Cadence, Altium, KiCad, etc.) implements this interface.
 */
export interface EDAProjectFormatHandler {
  /** Unique identifier for this format (e.g., 'cadence-cis', 'altium', 'kicad') */
  readonly name: string;

  /** File extensions this handler recognizes (e.g., ['.dsn'], ['.prjpcb']) */
  readonly extensions: readonly string[];

  /** Check if this handler can process a file based on its path */
  canHandle(filePath: string): boolean;

  /** Discover all designs of this format in a directory */
  discoverDesigns(rootDir: string, options?: DiscoverDesignsOptions): Promise<DiscoveredDesign[]>;

  /**
   * List the named assembly variants a design records. Throws `UnsupportedDesignError`
   * when the design's own file shows that it cannot be read.
   */
  listVariants?(designPath: string, context?: ParserContext): Promise<DesignVariant[]>;

  /** Parse a design file into the unified ParsedNetlist format */
  parse(designPath: string, options?: ParseDesignOptions): Promise<ParsedNetlist>;
}

// =============================================================================
// Cadence Export Types
// =============================================================================

/**
 * Detected Cadence SPB installation with paths to required tools.
 */
export interface CadenceInstall {
  /** Cadence version number (e.g., "17.4", "23.1") */
  version: string;
  /** Root installation directory (e.g., "C:/Cadence/SPB_17.4") */
  root: string;
  /** Path to pstswp.exe utility */
  pstswp: string;
  /** Path to allegro.cfg configuration file */
  config: string;
}

/**
 * Result from netlist export operation.
 */
export interface ExportNetlistResult {
  /** Whether the export succeeded */
  success: boolean;
  /** Directory where output files were written */
  outputDir: string;
  /** Combined stdout/stderr from pstswp */
  log?: string;
  /** Cadence version used for export */
  cadenceVersion?: string;
  /** List of generated files in outputDir */
  generatedFiles?: string[];
}

/** Result types of the board tools. */
export type * from "./boards/types.js";
