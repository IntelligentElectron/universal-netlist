/**
 * An Altium project: every document instance parsed, and the instances merged into one
 * netlist across harnesses, ports, sheet entries, buses and power ports.
 */

import { nodeFileReader, readText, type FileReader } from "../context.js";
import type { ParsedNetlist, ParseDesignOptions } from "../../types.js";
import { RECORD_TYPES, type NetNameSource } from "./types.js";
import { fieldText, flattenHierarchy } from "./records.js";
import { identifierKey } from "./notation.js";
import { findAltiumSchDocs } from "./discovery.js";
import { hiddenPinNetName } from "./components.js";
import {
  netLabelsAreGlobal,
  parseProjectOptions,
  powerPortsAreGlobal,
  resolveNetIdentifierScope,
  type NetIdentifierScope,
} from "./project-options.js";
import { applyAltiumVariant, parseAltiumProjectVariants } from "./project-variants.js";
import { nameRanks, type NetNamingOptions } from "./net-naming.js";
import { collectNestedHarnessTypes, parseHarnessDefinitions } from "./harness.js";
import {
  parseDocument,
  readDocument,
  renameDocumentNets,
  type ParsedDocument,
  type ReadDocument,
} from "./document.js";
import {
  documentInstances,
  findSheetPlacements,
  type DocumentInstance,
  type SheetPlacement,
} from "./sheet-hierarchy.js";
import { channelDocument, channelNetScope, sharedEntryNames } from "./channels.js";
import { linkedNetGroups, type InstanceLinks } from "./links.js";
import { resolveBundles } from "./bundles.js";
import { planLocalNetRenames } from "./net-scoping.js";
import {
  LOCAL,
  PROVISIONAL,
  restoreLocalNames,
  applyNetRenames,
  canonicalNetName,
  mergeNetGroups,
  mergeNetlistInto,
  pairDifferentialNets,
  reconcileNetlist,
  settleProvisionalNames,
} from "./netlist.js";

type Ranks = Readonly<Record<NetNameSource, number>>;

/** A sheet's `.Harness` file beside it, or no definitions. */
const readHarnessDefinitions = async (files: FileReader, schdocPath: string) => {
  try {
    return parseHarnessDefinitions(
      await readText(files, schdocPath.replace(/\.SchDoc$/i, ".Harness"))
    );
  } catch {
    return new Map<string, string[]>();
  }
};

/**
 * Parse each document once per instance. The channels of one symbol under a parent with
 * one instance share the signals the symbol's plain entries carry; no other instances
 * share anything by name.
 */
const parseInstances = async (
  files: FileReader,
  documents: readonly ReadDocument[],
  placements: ReadonlyMap<string, readonly SheetPlacement[]>,
  instances: ReadonlyMap<string, readonly DocumentInstance[]>,
  naming: NetNamingOptions,
  channelFormat: string,
  scope: NetIdentifierScope
): Promise<ParsedDocument[]> => {
  const parsed: ParsedDocument[] = [];
  for (const read of documents) {
    const channels = instances.get(read.name) ?? [];
    if (channels.length <= 1) {
      parsed.push(parseDocument(read, naming, channels[0]?.key));
      continue;
    }
    const base = parseDocument(read, naming);
    const placed = placements.get(read.name) ?? [];
    const [{ parent, symbol }] = placed;
    const sharedNames =
      placed.length === 1 && (instances.get(parent.name) ?? []).length <= 1
        ? sharedEntryNames(
            symbol,
            await readHarnessDefinitions(files, parent.path),
            collectNestedHarnessTypes(flattenHierarchy(parent.hierarchical))
          )
        : new Set<string>();
    const netScope = channelNetScope(base.nets, sharedNames, powerPortsAreGlobal(scope));
    for (const channel of channels) {
      parsed.push(channelDocument(base, channel, channelFormat, netScope));
    }
  }
  return parsed;
};

/** Give names that differ only in case the one spelling the merged net would keep. */
const unifySpellings = (
  documents: readonly ParsedDocument[],
  ranks: Ranks,
  unranked: number
): void => {
  const rank = new Map<string, number>();
  for (const document of documents) {
    for (const [name, source] of document.nameSources) {
      if (source !== "pin") rank.set(name, Math.min(rank.get(name) ?? unranked, ranks[source]));
    }
  }
  const spellings = new Map<string, string[]>();
  for (const name of rank.keys()) {
    const key = identifierKey(name);
    (spellings.get(key) ?? spellings.set(key, []).get(key)!).push(name);
  }
  const respell = new Map<string, string>();
  for (const names of spellings.values()) {
    const canonical = canonicalNetName(names, (name) => rank.get(name)!);
    for (const name of names) if (name !== canonical) respell.set(name, canonical);
  }
  for (const document of documents) renameDocumentNets(document, respell, ranks);
};

/** An Altium project's documents read once, with its options and where each document is placed. */
export interface LoadedAltiumProject {
  files: FileReader;
  projectText: string;
  options: ReturnType<typeof parseProjectOptions>;
  naming: NetNamingOptions;
  ranks: Ranks;
  unranked: number;
  documents: ReadDocument[];
  scope: NetIdentifierScope;
  supplies: Set<string>;
  placements: ReturnType<typeof findSheetPlacements>;
  instances: ReturnType<typeof documentInstances>;
}

/** Read an Altium project's documents and work out their placements and instances. */
export const loadAltiumProject = async (
  projectPath: string,
  parseOptions?: ParseDesignOptions
): Promise<LoadedAltiumProject> => {
  const files = parseOptions?.context?.files ?? nodeFileReader;
  // a standalone sheet is a project of that one sheet, with no project options
  const standalone = projectPath.toLowerCase().endsWith(".schdoc");
  const schdocPaths = standalone ? [projectPath] : await findAltiumSchDocs(projectPath, files);
  if (schdocPaths.length === 0) {
    throw new Error(`No schematic documents found for project ${projectPath}`);
  }

  const projectText = standalone ? "" : await readText(files, projectPath);
  const options = parseProjectOptions(projectText);
  const naming: NetNamingOptions = {
    allowPortNetNames: options.allowPortNetNames,
    powerPortNamesTakePriority: options.powerPortNamesTakePriority,
  };
  const ranks = nameRanks(naming);
  const unranked = ranks.pin + 1;

  const documents = await Promise.all(
    schdocPaths.map(async (schdocPath) =>
      readDocument(schdocPath, await files.readFile(schdocPath))
    )
  );
  const shape = { hasSheetEntries: false, hasPorts: false };
  const powerNames = new Set<string>();
  for (const document of documents) {
    for (const record of flattenHierarchy(document.hierarchical)) {
      if (record.RECORD === RECORD_TYPES.SHEET_ENTRY) shape.hasSheetEntries = true;
      else if (record.RECORD === RECORD_TYPES.PORT) shape.hasPorts = true;
      else if (record.RECORD === RECORD_TYPES.POWER_PORT) {
        powerNames.add(identifierKey(fieldText(record, "Text") ?? ""));
      } else if (record.RECORD === RECORD_TYPES.PIN) {
        const hiddenNet = hiddenPinNetName(record);
        if (hiddenNet) powerNames.add(identifierKey(hiddenNet));
      }
    }
  }
  const scope = resolveNetIdentifierScope(options, shape);
  const supplies = powerPortsAreGlobal(scope) ? powerNames : new Set<string>();
  const placements = findSheetPlacements(documents);
  const instances = documentInstances(documents, placements, options.roomNamingStyle);
  return {
    files,
    projectText,
    options,
    naming,
    ranks,
    unranked,
    documents,
    scope,
    supplies,
    placements,
    instances,
  };
};

/** Parse an Altium project into one netlist. */
export const parseAltiumProject = async (
  projectPath: string,
  parseOptions?: ParseDesignOptions,
  loaded?: LoadedAltiumProject
): Promise<ParsedNetlist> => {
  const {
    files,
    projectText,
    options,
    naming,
    ranks,
    unranked,
    documents,
    scope,
    supplies,
    placements,
    instances,
  } = loaded ?? (await loadAltiumProject(projectPath, parseOptions));
  const pending = await parseInstances(
    files,
    documents,
    placements,
    instances,
    naming,
    options.channelFormat,
    scope
  );
  unifySpellings(pending, ranks, unranked);

  // Same-named local nets on different sheets are one net unless the project numbers them.
  const sheetRenames = options.appendSheetNumberToLocalNets
    ? planLocalNetRenames(pending, scope, supplies)
    : pending.map(() => new Map<string, string>());

  // Until links resolve, a name a port or entry gives under Hierarchical scope is its
  // sheet's own, and so is a local net label or supply: nets merge by these names only
  // after links join what they will.
  const namesAreSheetLocal = scope === "hierarchical" || scope === "strict-hierarchical";
  // A label spelled as a global supply names that supply.
  const localName = (name: string, source: NetNameSource): boolean =>
    (source === "label" && !netLabelsAreGlobal(scope) && !supplies.has(identifierKey(name))) ||
    (source === "power" && !powerPortsAreGlobal(scope));
  const netlist: ParsedNetlist = { nets: {}, components: {} };
  const nameRank = new Map<string, number>();
  const rankOf = (name: string): number => nameRank.get(name) ?? unranked;
  const pinNames = new Set<string>();
  pending.forEach((document, index) => {
    const renames = new Map(sheetRenames[index]);
    for (const [name, source] of document.nameSources) {
      const renamed = renames.get(name) ?? name;
      if (namesAreSheetLocal && source === "port") {
        renames.set(name, `${renamed}${PROVISIONAL}${index}`);
      } else if (localName(name, source)) {
        renames.set(name, `${renamed}${LOCAL}${index}`);
      }
    }
    renameDocumentNets(document, renames, ranks);
    mergeNetlistInto(netlist, document.netlist);
    for (const [name, source] of document.nameSources) {
      if (ranks[source] < rankOf(name)) nameRank.set(name, ranks[source]);
      if (source === "pin") pinNames.add(name);
    }
  });

  const symbolChannels = new Map<string, number[]>();
  for (const placed of placements.values()) {
    for (const { parent, symbol, channels } of placed) {
      symbolChannels.set(
        `${parent.name}#${symbol.index}`,
        channels.map((channel) => channel.index)
      );
    }
  }

  const resolveSignal = resolveBundles(pending, scope, symbolChannels);
  const links: InstanceLinks[] = pending.map((document) => ({
    placement: document.placement,
    document: document.name,
    groups: document.links.map((group) => ({
      ...group,
      keys: group.keys.map((key) =>
        key.startsWith("harness|")
          ? `harness|${resolveSignal(document, key.slice("harness|".length))}`
          : key
      ),
    })),
  }));
  mergeNetGroups(
    netlist,
    linkedNetGroups(links, scope, symbolChannels, supplies).values(),
    rankOf,
    (name) => pinNames.has(name)
  );
  applyNetRenames(netlist, restoreLocalNames(netlist.nets));
  applyNetRenames(netlist, settleProvisionalNames(netlist.nets));
  reconcileNetlist(netlist);
  pairDifferentialNets(netlist);

  applyAltiumVariant(
    netlist.components,
    parseAltiumProjectVariants(projectText),
    parseOptions?.variant
  );
  return netlist;
};
