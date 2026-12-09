/**
 * Cadence Parser
 * Functions to parse Cadence netlist files to unified schema
 */

import path from "path";
import { parsePstxnet } from "./dat/pstxnet-parser.js";
import { parsePstxprt } from "./dat/pstxprt-parser.js";
import { parsePstchip } from "./dat/pstchip-parser.js";
import type { ChipPart } from "./dat/pstchip-parser.js";
import {
  discoverCadenceDesigns,
  findCadenceDatFiles,
  isCadenceFile,
  CADENCE_EXTENSIONS,
} from "./discovery.js";
import { assertListableDsn, parseDsnFile } from "./dsn/dsn-parser.js";
import { describeParseFailure } from "./dsn/library-parser.js";
import { isValidRefdes, stripDnsMarkers } from "../../circuit-traversal.js";
import { readDatVariantDns } from "./variant-dns.js";
import {
  createPinEntry,
  type ParsedNetlist,
  type ComponentDetails,
  type EDAProjectFormatHandler,
  type ParseDesignOptions,
} from "../../types.js";
import { listCadenceVariants } from "./dsn/variant-store.js";
import { OleReader } from "../ole-reader/ole-reader.js";
import { contextOrDefault } from "../context.js";

export { discoverCadenceDesigns, findCadenceDatFiles, isCadenceFile } from "./discovery.js";
export { parseDsnFile } from "./dsn/dsn-parser.js";
export { parsePstxnet, parsePstxnetContent } from "./dat/pstxnet-parser.js";
export { parsePstxprt, parsePstxprtContent } from "./dat/pstxprt-parser.js";
export { parsePstchip, parsePstchipContent, type ChipPart } from "./dat/pstchip-parser.js";

export interface CadenceFilePaths {
  pstxnetPath: string;
  pstxprtPath: string;
  pstchipPath?: string;
}

/**
 * Internal Cadence-specific parsed result before post-processing.
 * Contains chips and partNames for cross-referencing during pin mapping.
 */
export interface CadenceRawNetlist extends ParsedNetlist {
  chips: ChipPart[];
  partNames: Map<string, string>;
}

// =============================================================================
// Pin Mapping (Cadence-specific post-processing)
// =============================================================================

/**
 * Build a lookup of part name -> pin number -> pin name from pstchip data.
 */
const buildPinNameMaps = (chips: ChipPart[]): Map<string, Map<string, string>> => {
  const pinNameMaps = new Map<string, Map<string, string>>();

  for (const chip of chips) {
    const pinMap = new Map<string, string>();
    for (const [pinName, pinNumber] of Object.entries(chip.pins)) {
      if (!pinNumber) {
        continue;
      }
      pinMap.set(String(pinNumber), String(pinName));
    }
    pinNameMaps.set(chip.part_name, pinMap);
  }

  return pinNameMaps;
};

/**
 * Build a lookup of part name -> VALUE from pstchip data.
 */
const buildValueMap = (chips: ChipPart[]): Map<string, string> => {
  const valueMap = new Map<string, string>();

  for (const chip of chips) {
    const value = chip.body_properties?.["VALUE"];
    if (value) {
      valueMap.set(chip.part_name, value);
    }
  }

  return valueMap;
};

/**
 * Enrich components with pin mappings and values from pstchip data.
 * Returns a new ComponentDetails with pins populated from net connections
 * and pin names/values cross-referenced from pstchip.dat.
 */
export const buildCadencePinMap = (
  nets: ParsedNetlist["nets"],
  components: ComponentDetails,
  chips: ChipPart[],
  partNames: Map<string, string>
): ComponentDetails => {
  const pinNameMaps = buildPinNameMaps(chips);
  const valueMap = buildValueMap(chips);

  // Shallow-copy components so we don't mutate the input
  const result: ComponentDetails = {};
  for (const [refdes, comp] of Object.entries(components)) {
    result[refdes] = { ...comp, pins: { ...comp.pins } };
  }

  for (const [netName, netConnections] of Object.entries(nets)) {
    for (const [refdes, pins] of Object.entries(netConnections)) {
      // Skip garbage Cadence instance paths (e.g., @DESIGN.SHEET:INS123@PART)
      if (!isValidRefdes(refdes)) {
        continue;
      }
      if (!result[refdes]) {
        result[refdes] = { pins: {} };
      }

      const component = result[refdes];
      const partName = partNames.get(refdes);

      // Set value from pstchip.dat if not already set
      if (partName && !component.value) {
        const rawValue = valueMap.get(partName);
        if (rawValue) {
          component.value = component.dns ? (stripDnsMarkers(rawValue) ?? rawValue) : rawValue;
        }
      }

      const pinNameMap = partName ? pinNameMaps.get(partName) : undefined;
      for (const pin of pins) {
        const pinName = pinNameMap?.get(pin);
        component.pins[pin] = createPinEntry(pin, pinName, netName);
      }
    }
  }

  return result;
};

// =============================================================================
// Parsing
// =============================================================================

/**
 * Parse Cadence netlist files into internal CadenceRawNetlist schema.
 * Takes absolute paths to the .dat files.
 * Returns partNames for use in post-processing (pin mapping, value extraction).
 */
export const parseCadence = async (paths: CadenceFilePaths): Promise<CadenceRawNetlist> => {
  const nets = await parsePstxnet(paths.pstxnetPath);
  const { components, partNames } = await parsePstxprt(paths.pstxprtPath);

  let chips: ChipPart[] = [];
  if (paths.pstchipPath) {
    chips = await parsePstchip(paths.pstchipPath);
  }

  return {
    nets,
    components,
    chips,
    partNames,
  };
};

/**
 * Parse a Cadence design file.
 * Reads DSN schematics. The `.dat` netlist reader below is for developer
 * scripts and regression tests only.
 */
const parseCadenceDesign = async (
  designPath: string,
  options?: ParseDesignOptions
): Promise<ParsedNetlist> => {
  const ext = path.extname(designPath).toLowerCase();

  // The schematic itself, which is the path list_schematics hands out.
  if (ext === ".dsn") {
    const context = contextOrDefault(options?.context);
    return parseDsnFile(await context.files.readFile(designPath), options, context.dsnPasswords);
  }

  throw new Error(
    "Unsupported Cadence design format. Query the .DSN schematic returned by list_schematics."
  );
};

/** Internal DAT parsing retained for golden fixtures and regression tests. */
export const parseCadenceDatDesign = async (designPath: string): Promise<ParsedNetlist> => {
  const ext = path.extname(designPath).toLowerCase();
  // An exported netlist, either named directly or as a dat-only design.
  const datFiles = await findCadenceDatFiles(designPath);
  if (datFiles.pstxnet && datFiles.pstxprt) {
    const raw = await parseCadence({
      pstxnetPath: datFiles.pstxnet,
      pstxprtPath: datFiles.pstxprt,
      pstchipPath: datFiles.pstchip ?? undefined,
    });
    const components = buildCadencePinMap(raw.nets, raw.components, raw.chips, raw.partNames);

    // The triad says nothing about a part a variant unstuffs, so the flag comes
    // from the schematic beside it.
    for (const refdes of await readDatVariantDns(datFiles.pstxnet)) {
      const component = components[refdes];
      if (component) component.dns = true;
    }

    return { nets: raw.nets, components };
  }

  // A CIS design is read from its schematic, so reaching here means the caller
  // named an incomplete triad and the schematic is the way out. An HDL design
  // has no schematic to fall back to, and export_cadence_netlist drives pstswp,
  // which needs one, so sending it there is sending it to a refusal.
  throw new Error(
    ext === ".cpm"
      ? `Missing netlist files for ${path.basename(designPath)}. Design Entry HDL writes them from Cadence: Tools → Create Netlist → PCB Editor format.`
      : `Missing netlist files for ${path.basename(designPath)}. Query the .DSN schematic instead, which list_schematics returns as the design's path.`
  );
};

/**
 * Cadence EDA project format handler.
 * Exposes Cadence OrCAD/CIS (.dsn) schematics to MCP tools.
 */
export const cadenceHandler: EDAProjectFormatHandler = {
  name: "cadence",
  extensions: CADENCE_EXTENSIONS,

  canHandle: isCadenceFile,

  discoverDesigns: discoverCadenceDesigns,

  // A CIS BOM variant is, by definition, one assembly the BOM is generated for. A
  // design saved in an older Capture format is refused here, so list_schematics marks it
  // unsupported before a query does.
  listVariants: async (designPath, context) => {
    const bytes = await contextOrDefault(context).files.readFile(designPath);
    try {
      const ole = new OleReader(bytes);
      const entries = ole.listAllEntries();
      assertListableDsn(ole, entries);
      return listCadenceVariants(entries).map((variant) => ({ ...variant, fabrication: true }));
    } catch (error) {
      throw describeParseFailure(undefined, error);
    }
  },

  parse: parseCadenceDesign,
};
