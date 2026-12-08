/**
 * DSN Parser - Top-level orchestrator for OrCAD .DSN files
 *
 * Opens a .DSN CFBF container, parses Page, Package, Cache, Library,
 * and Hierarchy streams, then assembles a ParsedNetlist.
 */

import { readFileSync } from "node:fs";
import { DsnReader, isEncryptedStream, ROOT_LIBRARY } from "./dsn-reader.js";
import type { OleReader } from "../../ole-reader/ole-reader.js";
import type { DsnPasswords } from "../../context.js";
import type {
  ComponentDetails,
  NetConnections,
  ParsedNetlist,
  ParseDesignOptions,
} from "../../../types.js";
import type { OleDirectoryPath } from "../../ole-reader/types.js";
import type { CachedLibraryPart, PinMapData } from "./structure-types.js";
import { parsePage, parsePackageStream } from "./page-parser.js";
import {
  parseHierarchyStream,
  walkPartOccurrences,
  type HierarchyStream,
} from "./hierarchy-parser.js";
import { expandHierarchy } from "./hierarchy-expander.js";
import type { PageData } from "./page-parser.js";
import { parseCacheStream, indexLibraryPart, listDeviceUnits } from "./cache-parser.js";
import {
  assertReadableLibraryVersion,
  describeParseFailure,
  parseLibraryStream,
  readLibraryFonts,
  readLibraryVersion,
  type LibraryVersion,
} from "./library-parser.js";
import { buildDeviceIndexMap, isMultiSection, packShortGroups } from "./pin-resolver.js";
import { buildNetConnectivity } from "./net-builder.js";
import type { PageCoordMap } from "./page-groups.js";
import type { PinInfo } from "./net-pins.js";
import type { DesignPages } from "../../../pages/page-view.js";
import { buildPageViews } from "./page-views.js";
import { renderPageSvg } from "./page-render.js";
import { CONNECTOR_SYMBOL_TYPES, connectionPoint, readCacheSymbols } from "./symbol-graphics.js";
import { buildComponents, findCachedPart } from "./component-builder.js";
import { mergeRepeatedSections, separateDuplicateRefdes } from "./duplicate-refdes.js";
import { readVariantStuffing, type VariantStuffing } from "./variant-store.js";

/** The root Library stream, as DsnReader decrypts it: not a page that is also named "Library". */
const findRootLibrary = (entries: OleDirectoryPath[]): OleDirectoryPath | undefined =>
  entries.find((e) => e.path === ROOT_LIBRARY && e.entry.type === 2);

/**
 * Refuse, from the container alone, a design parseDsnFile would refuse for its Library
 * version, so a listing can mark it before a query does. A protected design keeps that
 * version encrypted until a password opens it, so it is judged only when parsed.
 */
export function assertListableDsn(ole: OleReader, entries: OleDirectoryPath[]): void {
  if (!findRootLibrary(entries)) return;
  const library = ole.readStreamByPath(ROOT_LIBRARY);
  if (isEncryptedStream(ROOT_LIBRARY, library)) return;
  assertReadableLibraryVersion(readLibraryVersion(library));
}

/**
 * Open a design and read it. A failure is reported as describeParseFailure states it,
 * whether the container, the Library or a page is where the bytes stop making sense.
 */
function readDsn<T>(
  source: Uint8Array | string,
  passwords: DsnPasswords | undefined,
  read: (ole: DsnReader, entries: OleDirectoryPath[], library: Buffer | undefined) => T
): T {
  // A path is read here, so a file that is not there is reported as the disk reports it.
  const bytes = typeof source === "string" ? readFileSync(source) : source;
  let version: LibraryVersion | undefined;
  try {
    const ole = new DsnReader(bytes, passwords);
    const entries = ole.listAllEntries();
    const libEntry = findRootLibrary(entries);
    // The Library version says which page encoding the design was written in,
    // so an older design is refused before its pages are misread.
    const library = libEntry ? ole.readStreamByPath(libEntry.path) : undefined;
    version = library ? readLibraryVersion(library) : undefined;
    assertReadableLibraryVersion(version);
    return read(ole, entries, library);
  } catch (error) {
    throw describeParseFailure(version, error);
  }
}

/**
 * Parse a .DSN into a ParsedNetlist, from its bytes or, for scripts and tests,
 * its path on disk.
 */
export function parseDsnFile(
  source: Uint8Array | string,
  options?: ParseDesignOptions,
  passwords?: DsnPasswords
): ParsedNetlist {
  return readDsn(
    source,
    passwords,
    (ole, entries, library) => parseDsnStreams(ole, entries, library, options).netlist
  );
}

/**
 * Parse a design's schematic pages as drawn, with every net named as the
 * netlist names it. Pages do not depend on a design variant.
 */
export function parseDsnPages(
  source: Uint8Array | string,
  passwords?: DsnPasswords,
  draw = false
): DesignPages {
  return readDsn(source, passwords, (ole, entries, library) => {
    const { netlist, pages, coordMaps, pins, strLst, refdesRenames } = parseDsnStreams(
      ole,
      entries,
      library
    );
    const views = buildPageViews(pages, coordMaps, pins, netlist.components, strLst, refdesRenames);
    if (!draw) return { pages: views, svgs: [] };
    const cache = entries.find((e) => e.path === "Cache" && e.entry.type === 2);
    // Drawing is best-effort: a failure costs that drawing, never the page views.
    const attempt = <T>(fn: () => T, fallback: T): T => {
      try {
        return fn();
      } catch {
        return fallback;
      }
    };
    const context = {
      symbols: cache
        ? attempt(() => readCacheSymbols(ole.readStreamByPath(cache.path)), new Map())
        : new Map(),
      strLst,
      fonts: attempt(() => readLibraryFonts(library!), { heights: [], defaultSlots: [] }),
    };
    const svgs = pages.map((page, i) => attempt(() => renderPageSvg(page, views[i], context), ""));
    return { pages: views, svgs };
  });
}

/**
 * Read the design's part definitions: each package's pin maps and each
 * symbol's pin names, from the `Packages/` streams and the Cache (§5).
 */
export function readPartDefinitions(
  ole: DsnReader,
  entries: OleDirectoryPath[]
): { pmd: PinMapData; cachedParts: Map<string, CachedLibraryPart> } {
  // Parse Package streams for pin mapping data.
  // Each Package stream contains Device entries with pinMap arrays that map
  // T0x10 index -> physical pin number/name. We index by sourcePackage
  // for lookup during pin resolution.
  const pmd: PinMapData = {
    pinMaps: new Map(),
    cachePinMaps: new Map(),
    deviceUnitRefs: new Map(),
    pinIgnores: new Map(),
    cachePinIgnores: new Map(),
  };
  const cachedParts = new Map<string, CachedLibraryPart>();
  // Keys a part claimed under its own name, which an alias must not displace.
  const exactPartNames = new Set<string>();
  const pkgStreamEntries = entries.filter(
    (e) =>
      /^Packages\//.test(e.path) && e.entry.type === 2 && !e.path.includes("_pDboPackage_Copy_")
  );

  for (const pkgEntry of pkgStreamEntries) {
    try {
      const pkgBuffer = ole.readStreamByPath(pkgEntry.path);
      const { pkg, libraryParts } = parsePackageStream(pkgBuffer);
      const streamName = pkgEntry.path.replace("Packages/", "");

      // Index pin maps by sourcePackage for pin number resolution.
      // For single-device packages, the sourcePackage key is the stream
      // name stripped of the trailing _N suffix. For multi-device (multi-unit)
      // packages, each device gets its own entry keyed by streamName + unitRef.
      const baseName = streamName.replace(/_\d+$/, "");
      if (pkg.devices.length === 1) {
        if (!pmd.pinMaps.has(baseName)) {
          pmd.pinMaps.set(baseName, pkg.devices[0].pinMap);
          pmd.pinIgnores.set(baseName, pkg.devices[0].pinIgnore);
        }
        // Also store by exact stream name for direct matches
        pmd.pinMaps.set(streamName, pkg.devices[0].pinMap);
        pmd.pinIgnores.set(streamName, pkg.devices[0].pinIgnore);
      } else {
        // Multi-unit: store per unit keyed by both baseName and streamName
        // so findPinMap can match either sourcePackage form.
        listDeviceUnits(pmd, [baseName, streamName], pkg.devices);
        for (const device of pkg.devices) {
          const baseKey = baseName + device.unitRef;
          if (!pmd.pinMaps.has(baseKey)) {
            pmd.pinMaps.set(baseKey, device.pinMap);
            pmd.pinIgnores.set(baseKey, device.pinIgnore);
          }
          if (streamName !== baseName) {
            const streamKey = streamName + device.unitRef;
            if (!pmd.pinMaps.has(streamKey)) {
              pmd.pinMaps.set(streamKey, device.pinMap);
              pmd.pinIgnores.set(streamKey, device.pinIgnore);
            }
          }
        }
      }

      // Index LibraryPart pin names and default values.
      // Key by both the original LP name and the suffix-stripped form,
      // since LP names include a Package stream suffix (e.g., "RES_0.Normal")
      // but PlacedInstance.pkgName uses the base name (e.g., "RES.Normal").
      for (const lp of libraryParts) {
        indexLibraryPart(lp, cachedParts, exactPartNames);
      }
    } catch {
      // Package parsing is best-effort; skip malformed streams
    }
  }

  // Parse Cache stream as fallback for pin maps and library parts.
  // The Cache contains Package/Device structures (for pin number mapping) and
  // LibraryPart structures (for pin names) for all components in the design.
  const cacheEntry = entries.find((e) => e.path === "Cache" && e.entry.type === 2);
  if (cacheEntry) {
    try {
      const cacheBuf = ole.readStreamByPath(cacheEntry.path);
      parseCacheStream(cacheBuf, pmd, cachedParts, exactPartNames);
    } catch {
      // Cache parsing is best-effort
    }
  }

  return { pmd, cachedParts };
}

/** Parse a design's streams into a ParsedNetlist, with the pages it was built from. */
function parseDsnStreams(
  ole: DsnReader,
  entries: OleDirectoryPath[],
  library: Buffer | undefined,
  options?: ParseDesignOptions
): {
  netlist: ParsedNetlist;
  pages: PageData[];
  coordMaps: PageCoordMap[];
  pins: PinInfo[];
  strLst: string[];
  /** Part keys folded into another by the section merge, to the key they became. */
  refdesRenames: Map<string, string>;
} {
  // Each view's Hierarchy stream is its occurrence tree: the root schematic's
  // nets and parts, and one nested scope per placement of every hierarchical
  // block. Best-effort: a view whose stream will not parse is read flat.
  const roots: HierarchyStream[] = [];
  for (const entry of entries) {
    if (!/^Views\/[^/]+\/Hierarchy\/Hierarchy$/.test(entry.path) || entry.entry.type !== 2)
      continue;
    try {
      roots.push(parseHierarchyStream(ole.readStreamByPath(entry.path)));
    } catch {
      // The pages still parse; they keep their inline references and flat nets.
    }
  }

  // Parse all Page streams, grouped by the schematic folder each sits in.
  const pagesBySchematic = new Map<string, PageData[]>();
  for (const entry of entries) {
    const match = /^Views\/([^/]+)\/Pages\//.exec(entry.path);
    if (!match || entry.entry.type !== 2) continue;
    const schematic = match[1].toLowerCase();
    const list = pagesBySchematic.get(schematic) ?? [];
    list.push({ ...parsePage(ole.readStreamByPath(entry.path)), schematic: match[1] });
    pagesBySchematic.set(schematic, list);
  }

  // Each connector's connection point, from its cached symbol (§7.7, §11.4).
  // Best-effort: without the Cache, pins join connectors by their box instead.
  const connectors = [...pagesBySchematic.values()]
    .flat()
    .flatMap((page) => [...page.globals, ...page.ports, ...page.offPageConnectors]);
  const cacheStream = entries.find((e) => e.path === "Cache" && e.entry.type === 2);
  if (cacheStream && connectors.length > 0) {
    try {
      const symbols = readCacheSymbols(
        ole.readStreamByPath(cacheStream.path),
        new Set(connectors.map((sym) => sym.name)),
        CONNECTOR_SYMBOL_TYPES
      );
      for (const sym of connectors) sym.connection = connectionPoint(sym, symbols);
    } catch {
      // Pins join connectors by their box.
    }
  }

  // Parse Library stream for strLst string table, and the root schematic a
  // design names, which picks one root when the file holds several.
  let strLst: string[] = [];
  let rootSchematic: string | undefined;
  if (library) {
    try {
      ({ strLst, rootSchematic } = parseLibraryStream(library));
    } catch {
      // Library parsing is best-effort
    }
  }

  // Each placed part names the library it came from by string index (§7.4);
  // the Cache keeps one definition per name and library (§5.6).
  for (const schematicPages of pagesBySchematic.values()) {
    for (const page of schematicPages) {
      for (const inst of page.placedInstances) {
        if (inst.libraryIdx !== undefined) inst.library = strLst[inst.libraryIdx];
      }
    }
  }

  // One copy of a child schematic's pages per placement of the block that
  // draws it, carrying that placement's reference designators.
  const { pages, canonicalNetNames, occurrenceRefdes, netProperties } = expandHierarchy(
    roots,
    pagesBySchematic,
    strLst,
    rootSchematic
  );

  const { pmd, cachedParts } = readPartDefinitions(ole, entries);

  // PACK_SHORT ties a single-section part's ignored pins to a placed pin (§5.8).
  for (const page of pages) {
    for (const inst of page.placedInstances) {
      if (isMultiSection(inst, pmd)) continue;
      const groups = packShortGroups(findCachedPart(inst, cachedParts), strLst);
      if (groups) inst.packShort = groups;
    }
  }

  // Build netlist from parsed data
  const separation = separateDuplicateRefdes(pages, strLst);
  const { renamed } = separation;
  // A variant names parts by occurrence, so a renamed part's occurrences must
  // resolve to its key or its stuffing lands on the other part.
  if (renamed.size > 0) {
    for (const root of roots) {
      for (const part of walkPartOccurrences(root.scope)) {
        const key = renamed.get(`${part.dbId}|${occurrenceRefdes.get(part.occurrenceId)}`);
        if (key) occurrenceRefdes.set(part.occurrenceId, key);
      }
    }
  }
  const deviceIndexMap = buildDeviceIndexMap(pages);
  const { nets, componentPins, netLabelSources, coordMaps, pins } = buildNetConnectivity(
    pages,
    canonicalNetNames,
    pmd,
    deviceIndexMap,
    strLst
  );
  const components = buildComponents(
    pages,
    componentPins,
    strLst,
    cachedParts,
    pmd,
    deviceIndexMap
  );

  const refdesRenames = new Map<string, string>();
  const repeatedSections = mergeRepeatedSections(
    separation,
    nets,
    components,
    occurrenceRefdes,
    refdesRenames
  );
  const duplicateRefdes = separation.duplicates;

  // A design's variants carry their own stuffing, which the properties the
  // components were built from say nothing about.
  applyVariantStuffing(
    components,
    readVariantStuffing(ole, entries, occurrenceRefdes, options?.variant)
  );

  const netlist: ParsedNetlist = { nets, components, netLabelSources };
  const properties = resolveNetProperties(netProperties, nets, strLst);
  if (Object.keys(properties).length > 0) netlist.netProperties = properties;
  if (Object.keys(duplicateRefdes).length > 0) netlist.duplicateRefdes = duplicateRefdes;
  if (Object.keys(repeatedSections).length > 0) netlist.repeatedSections = repeatedSections;
  return { netlist, pages, coordMaps, pins, strLst, refdesRenames };
}

/** Properties that only set how Capture draws a net. */
const DRAWING_PROPERTIES = new Set(["Color", "Line Width", "Line Style"]);

/**
 * The design's net properties by netlist net (§10.12): `DIFFERENTIAL_PAIR`,
 * `VOLTAGE` and the like, as Capture's netlister exports them. A property with
 * an empty value is not exported, nor is one that only sets drawing. A block
 * net that joins its parent's net through a port has no net of its own name,
 * so its properties are left out.
 */
export function resolveNetProperties(
  properties: { net: string; name: number; value: number }[],
  nets: NetConnections,
  strLst: readonly string[]
): Record<string, Record<string, string>> {
  const byUpper = new Map(Object.keys(nets).map((net) => [net.toUpperCase(), net]));
  const result: Record<string, Record<string, string>> = {};
  for (const property of properties) {
    const net = byUpper.get(property.net);
    const name = strLst[property.name];
    const value = strLst[property.value];
    if (!net || !name || !value || DRAWING_PROPERTIES.has(name)) continue;
    (result[net] ??= {})[name] = value;
  }
  return result;
}

/**
 * Apply a variant's stuffing to the components' own Do Not Stuff state.
 *
 * A part the variant's groups explicitly put on the board is fitted even where
 * one of its properties says otherwise: the group is the instruction for this
 * build, and the property is the base state it overrides. A part the groups
 * leave off the board is off it whatever its properties say.
 */
export function applyVariantStuffing(
  components: ComponentDetails,
  stuffing: VariantStuffing
): void {
  for (const refdes of stuffing.stuffed) {
    const component = components[refdes];
    if (component) delete component.dns;
  }
  for (const refdes of stuffing.unstuffed) {
    const component = components[refdes];
    if (component) component.dns = true;
  }
}
