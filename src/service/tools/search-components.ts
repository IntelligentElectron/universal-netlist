import type { ServiceContext } from "../context.js";
import { getDesignName } from "../../paths.js";
import { loadNetlist } from "../load-netlist.js";
import { componentNotes, groupComponentsByMpn } from "../component-grouping.js";
import { matchesEveryItem, parseRegexPattern } from "../regex-helpers.js";
import { getRefdesPrefix } from "../../circuit-traversal.js";
import { componentError, displayRefdes } from "../../duplicate-refdes.js";
import { isErrorResult, type SearchComponentsResult, type ErrorResult } from "../../types.js";

/**
 * Search components by refdes pattern.
 *
 * @param pattern - Regex pattern
 * @param design - Path to design file
 * @param includeDns - Include DNS components
 * @param designVariant - Native design variant, or `<Default>` for the base build
 */
/** Where every component is listed: list_components, by the prefixes the design has. */
const byPrefix = (netlist: { components: Record<string, unknown> }): string => {
  const prefixes = new Set(
    Object.keys(netlist.components)
      .map((refdes) => getRefdesPrefix(displayRefdes(refdes)))
      .filter((prefix) => /^[A-Z]+$/.test(prefix))
  );
  return prefixes.size > 0
    ? `list_components lists them by prefix: ${[...prefixes].sort().join(", ")}`
    : "list_components lists them by prefix";
};

export const searchComponentsByRefdes = async (
  pattern: string,
  design: string,
  includeDns: boolean,
  designVariant: string | undefined,
  context: ServiceContext
): Promise<SearchComponentsResult | ErrorResult> => {
  const parsed = parseRegexPattern(pattern, "i");
  if ("error" in parsed) return parsed;
  const regex = parsed.regex;

  const netlist = await loadNetlist(design, designVariant, context);
  if (isErrorResult(netlist)) {
    return netlist;
  }

  const designName = getDesignName(design, context.root);
  const allEntries = Object.entries(netlist.components);
  const entries = allEntries.filter(([refdes]) => regex.test(displayRefdes(refdes)));

  const everyPart = matchesEveryItem(
    pattern,
    entries.length,
    allEntries.length,
    "components",
    byPrefix(netlist)
  );
  if (everyPart) return everyPart;

  const grouped = groupComponentsByMpn(entries, includeDns, (key) => componentError(netlist, key));

  if (grouped.length === 0) {
    return {
      design_variant: netlist.design_variant,
      results: { [designName]: [] },
      notes: [`No components matched refdes pattern '${pattern}'`],
    };
  }

  return {
    design_variant: netlist.design_variant,
    results: { [designName]: grouped },
    ...componentNotes(grouped),
  };
};

/**
 * Search components by MPN pattern.
 *
 * Both part numbers are searched, the manufacturer's and the design's own.
 * They are different namespaces and a caller holding one of them has no way to
 * know which, so matching only `mpn` would answer "no such part" to a correct
 * internal part number.
 *
 * @param pattern - Regex pattern
 * @param design - Path to design file
 * @param includeDns - Include DNS components
 * @param designVariant - Native design variant, or `<Default>` for the base build
 */
export const searchComponentsByMpn = async (
  pattern: string,
  design: string,
  includeDns: boolean,
  designVariant: string | undefined,
  context: ServiceContext
): Promise<SearchComponentsResult | ErrorResult> => {
  const parsed = parseRegexPattern(pattern, "i");
  if ("error" in parsed) return parsed;
  const regex = parsed.regex;

  const netlist = await loadNetlist(design, designVariant, context);
  if (isErrorResult(netlist)) {
    return netlist;
  }

  const designName = getDesignName(design, context.root);
  const allComponents = Object.entries(netlist.components);
  const componentsWithMpn = allComponents.filter(([, c]) => c.mpn?.trim() || c.internal_pn?.trim());
  const entries = componentsWithMpn.filter(
    ([, component]) =>
      (component.mpn ? regex.test(component.mpn) : false) ||
      (component.internal_pn ? regex.test(component.internal_pn) : false)
  );

  // Case 1: No MPN data exists at all
  if (componentsWithMpn.length === 0) {
    return {
      design_variant: netlist.design_variant,
      results: { [designName]: [] },
      notes: ["This netlist has no MPN data. Ask user for BOM or schematic PDF"],
    };
  }

  const everyPart = matchesEveryItem(
    pattern,
    entries.length,
    componentsWithMpn.length,
    "components",
    byPrefix(netlist)
  );
  if (everyPart) return everyPart;

  const grouped = groupComponentsByMpn(entries, includeDns, (key) => componentError(netlist, key));

  // Case 2: MPN data exists but pattern didn't match
  if (grouped.length === 0) {
    return {
      design_variant: netlist.design_variant,
      results: { [designName]: [] },
      notes: [
        `No components matched pattern '${pattern}'. Try a broader pattern or use search_components_by_refdes instead`,
      ],
    };
  }

  return {
    design_variant: netlist.design_variant,
    results: { [designName]: grouped },
    ...componentNotes(grouped),
  };
};

/**
 * Search components by description pattern.
 *
 * @param pattern - Regex pattern
 * @param design - Path to design file
 * @param includeDns - Include DNS components
 * @param designVariant - Native design variant, or `<Default>` for the base build
 */
export const searchComponentsByDescription = async (
  pattern: string,
  design: string,
  includeDns: boolean,
  designVariant: string | undefined,
  context: ServiceContext
): Promise<SearchComponentsResult | ErrorResult> => {
  const parsed = parseRegexPattern(pattern, "i");
  if ("error" in parsed) return parsed;
  const regex = parsed.regex;

  const netlist = await loadNetlist(design, designVariant, context);
  if (isErrorResult(netlist)) {
    return netlist;
  }

  const designName = getDesignName(design, context.root);
  const allComponents = Object.entries(netlist.components);
  const componentsWithDescription = allComponents.filter(([, c]) => c.description?.trim());
  const entries = componentsWithDescription.filter(([, component]) =>
    regex.test(component.description!)
  );

  // Case 1: No description data exists at all
  if (componentsWithDescription.length === 0) {
    return {
      design_variant: netlist.design_variant,
      results: { [designName]: [] },
      notes: ["This netlist has no description data. Ask user for BOM or schematic PDF"],
    };
  }

  const everyPart = matchesEveryItem(
    pattern,
    entries.length,
    componentsWithDescription.length,
    "components",
    byPrefix(netlist)
  );
  if (everyPart) return everyPart;

  const grouped = groupComponentsByMpn(entries, includeDns, (key) => componentError(netlist, key));

  // Case 2: Description data exists but pattern didn't match
  if (grouped.length === 0) {
    return {
      design_variant: netlist.design_variant,
      results: { [designName]: [] },
      notes: [
        `No components matched pattern '${pattern}'. Try a broader pattern or use search_components_by_refdes instead`,
      ],
    };
  }

  return {
    design_variant: netlist.design_variant,
    results: { [designName]: grouped },
    ...componentNotes(grouped),
  };
};
