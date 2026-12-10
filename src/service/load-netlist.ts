import { noteFailureCause } from "../telemetry/failure-cause.js";
import path from "path";
import { findHandler, parseDesign } from "../parsers/index.js";
import { resolvePath } from "../paths.js";
import type {
  DesignVariant,
  EDAProjectFormatHandler,
  ErrorResult,
  ParsedNetlist,
} from "../types.js";
import type { ServiceContext } from "./context.js";
import { parserContextFromEnvironment, readOnce, type ParserContext } from "../parsers/context.js";
import { cached, type CacheStore } from "./cache.js";
import {
  DEFAULT_VARIANT,
  describeDefaultVariantRefusal,
  describeVariantChoices,
  quoteVariantNames,
  resolveVariantSelector,
  type VariantSelection,
} from "../parsers/variants.js";
import { errorMessage, openError } from "../file-errors.js";

/**
 * Put every unconnected pin on the net "NC", in place: the pin's own net and
 * the net's membership, so every tool that names the net finds it in
 * `list_nets`. Capture's netlist export lists unconnected pins under `NC`, and
 * the Cadence reader does too; a KiCad or Altium pin connected to nothing comes
 * with an empty net, and joins `NC` here. A design's own net named `NC` is the
 * same net. It runs on a fresh parse before the parse is cached, so a cached
 * parse is never changed.
 */
const normalizeUnconnectedPins = (netlist: ParsedNetlist): ParsedNetlist => {
  for (const [refdes, component] of Object.entries(netlist.components)) {
    for (const [pin, entry] of Object.entries(component.pins)) {
      if (typeof entry === "string" ? entry !== "" : entry?.net !== "") continue;
      if (typeof entry === "string") component.pins[pin] = "NC";
      else entry.net = "NC";
      const nc = (netlist.nets.NC ??= {});
      const pins = Object.hasOwn(nc, refdes) ? (nc[refdes] as string[]) : (nc[refdes] = []);
      if (!pins.includes(pin)) pins.push(pin);
    }
  }
  return netlist;
};

/**
 * The variants a design records, from the cache when its files have not
 * changed. Listing and parsing share one cache, so a query costs one listing.
 */
const listVariantsCached = async (
  handler: EDAProjectFormatHandler,
  designPath: string,
  parser: ParserContext,
  cache?: CacheStore
): Promise<DesignVariant[]> =>
  handler.listVariants
    ? cached(cache, { kind: "variants", path: designPath }, parser, (recording) =>
        handler.listVariants!(designPath, recording)
      )
    : [];

/**
 * The build a caller's `design_variant` selects, by the rule every query
 * applies: a design that declares variants has only those to build, so it needs
 * one of their names, and `<Default>` is refused on it. A design that declares
 * none has its base build, which an absent selector also selects. The refusal
 * is an error result naming the choices.
 */
const selectDesignVariant = (
  variants: readonly DesignVariant[],
  requested: string | undefined,
  designName: string
): VariantSelection | ErrorResult => {
  const trimmed = requested?.trim();
  if (!trimmed && variants.length > 0) {
    return {
      error:
        `Design '${designName}' defines design variants ${quoteVariantNames(variants)}. ` +
        `Pass design_variant as one of those names; they are the only builds it records. ` +
        `list_schematics reports them under design_variants.`,
    };
  }
  const selection = trimmed
    ? resolveVariantSelector(variants, trimmed)
    : { selected: DEFAULT_VARIANT };
  if (!selection) {
    return {
      error:
        `Design variant '${trimmed}' not found for design '${designName}'. ` +
        `Available: ${describeVariantChoices(variants)}.`,
    };
  }
  if (selection.selected === DEFAULT_VARIANT && variants.length > 0) {
    return { error: describeDefaultVariantRefusal(variants, designName) };
  }
  return selection;
};

/** A parsed design plus the design variant it was resolved for. */
export interface LoadedNetlist extends ParsedNetlist {
  design_variant: string;
  /** The handler that parsed the design, such as `cadence` or `kicad`. */
  format: string;
}

/**
 * Load netlist from a design file path.
 * Delegates to the appropriate handler based on file extension.
 *
 * Every result describes one build of the design. A design that declares
 * variants has only those to build, so it is refused without an explicit
 * `design_variant` naming one of them, and `<Default>` is refused on it too.
 * A design that declares none has its base build, and `design_variant` is
 * optional for it.
 *
 * The design is read through the context's file reader, and a relative path
 * resolves against its root. Without a context, the local disk and the
 * environment's settings are used and nothing is cached, so the caller gets a
 * parse of its own. Through a context's cache, the parse is shared with later
 * queries and deep-frozen.
 */
export const loadNetlist = async (
  designPath: string,
  designVariant?: string,
  context: ServiceContext = { parser: parserContextFromEnvironment() }
): Promise<LoadedNetlist | ErrorResult> => {
  const normalizedPath = resolvePath(designPath, context.root);
  // Listing variants and parsing read the same files; each is read once.
  const parser = { ...context.parser, files: readOnce(context.parser.files) };
  const handler = findHandler(normalizedPath);
  if (!handler) {
    return {
      error:
        (await openError(parser.files, normalizedPath)) ??
        `'${path.basename(normalizedPath)}' is not a schematic file. A schematic is a Cadence .DSN, an Altium .PrjPcb, a KiCad .kicad_pro or root .kicad_sch, or a Universal Netlist .netlist.json; list_schematics finds them in a folder.`,
    };
  }

  try {
    const variants = await listVariantsCached(handler, normalizedPath, parser, context.cache);
    // The parser is handed a canonical selector: a declared name in its own
    // spelling, or the literal `<Default>`. Passing that explicitly matters for
    // Cadence, whose parser keeps a "union of groups" mode for developer
    // coverage when given no selector at all; public queries always describe
    // one build.
    const selection = selectDesignVariant(variants, designVariant, path.basename(normalizedPath));
    if ("error" in selection) return selection;

    const parsed = await cached(
      context.cache,
      { kind: "netlist", path: normalizedPath, variant: selection.selected },
      parser,
      (recording) =>
        parseDesign(normalizedPath, { variant: selection.selected, context: recording }),
      normalizeUnconnectedPins
    );
    return { ...parsed, design_variant: selection.selected, format: handler.name };
  } catch (error) {
    noteFailureCause(error);
    // a missing or unopenable path is named as such, whatever the reader made of it
    return {
      error: (await openError(parser.files, normalizedPath)) ?? errorMessage(error, normalizedPath),
    };
  }
};
