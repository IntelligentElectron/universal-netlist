/**
 * The raw `.kicad_sch` reader: a KiCad design's netlist from its schematics
 * alone, with no `.net` export and no KiCad install.
 *
 * The root schematic (or, in a KiCad 10 project that lists several top-level
 * sheets, each of them) and every sheet it reaches are read through the file
 * reader, the project's bus aliases from its `.kicad_pro`, and the connectivity
 * engine resolves wires, junctions, labels, power symbols, buses and sheets
 * the way KiCad's netlister does. The result is written as a `kicadsexpr`
 * netlist and read by `parseKicadNetlist`, so it maps fields exactly as a saved
 * export does.
 */

import path from "node:path";
import { readText, type FileReader } from "../../context.js";
import { errorMessage } from "../../../file-errors.js";
import type { ParsedNetlist } from "../../../types.js";
import { parseKicadNetlist } from "../netlist-parser.js";
import {
  analyzeSchematic,
  resolveSchematic,
  type SchematicOptions,
  type SchematicSource,
} from "./connectivity.js";
import { buildKicadPageViews, orderedPages } from "./page-views.js";
import { PIN_SYMBOL_SIZE, renderKicadSheet } from "./page-render.js";
import type { DesignPages } from "../../../pages/page-view.js";
import { writeKicadNetlist, type ResolvedSchematic } from "./netlist-writer.js";
import { readKicadProjectSchematic } from "../discovery.js";

/**
 * The files a schematic's sheets name, from their `Sheetfile` property
 * (`Sheet file` in KiCad 6). Found by scanning the text, not parsing it: the
 * connectivity engine parses every sheet once, and this only needs the names.
 */
const sheetFiles = (content: string): string[] => {
  const files = new Set<string>();
  for (const match of content.matchAll(/\(property\s+"Sheet ?file"\s+"((?:[^"\\]|\\.)*)"/g)) {
    const file = match[1].replace(/\\(.)/g, "$1").trim();
    if (file) files.add(file);
  }
  return [...files];
};

/**
 * The root schematics and every sheet they reach, each named as the sheets
 * that use it name it, roots first. A design has one root, or one per
 * top-level sheet of a KiCad 10 project that lists several, named as the
 * project names it. A sheet's file is looked for beside the sheet that uses
 * it, as the KiCad handler's other readers look for it, then beside the root.
 * A sheet that cannot be read fails the read: a netlist without it would be
 * missing that sheet's parts and nets while looking complete, so the KiCad
 * handler falls back to kicad-cli, or reports the missing sheet.
 */
const readSources = async (
  roots: readonly { name: string; path: string }[],
  files: FileReader
): Promise<SchematicSource[]> => {
  const rootDir = path.dirname(roots[0].path);
  const sources: (SchematicSource & { dir: string })[] = [];
  for (const root of roots) {
    sources.push({
      name: root.name,
      content: await readText(files, root.path),
      dir: path.dirname(root.path),
    });
  }
  const seen = new Set(sources.map((source) => source.name));
  for (let i = 0; i < sources.length; i++) {
    for (const sheetFile of sheetFiles(sources[i].content)) {
      if (seen.has(sheetFile)) continue;
      seen.add(sheetFile);
      const candidates = [...new Set([sources[i].dir, rootDir])].map((dir) =>
        path.resolve(dir, sheetFile)
      );
      let found: { content: string; dir: string } | undefined;
      let failure: unknown;
      for (const candidate of candidates) {
        try {
          found = { content: await readText(files, candidate), dir: path.dirname(candidate) };
          break;
        } catch (error) {
          failure ??= error;
        }
      }
      if (!found) {
        throw new Error(
          `Sheet "${sheetFile}", used by ${sources[i].name}, cannot be read. ${errorMessage(failure, candidates[0])}`
        );
      }
      sources.push({ name: sheetFile, ...found });
    }
  }
  return sources.map(({ name, content }) => ({ name, content }));
};

/** The sheets a KiCad design's connectivity is read from, with the project's options. */
const readDesignSources = async (
  rootSchematic: string,
  files: FileReader,
  projectPath: string
): Promise<[SchematicSource[], SchematicOptions, number | undefined]> => {
  // The project file's bus aliases, where KiCad 10 keeps them, and its
  // top-level sheets when it lists several. None without a readable project
  // file. A design given as its root .kicad_sch reads the project beside it.
  const { busAliases, topLevelSheets, pinSymbolSize } = await readKicadProjectSchematic(
    projectPath,
    files
  );
  const roots = topLevelSheets.length
    ? topLevelSheets.map((sheet) => ({
        name: sheet.filename,
        path: path.resolve(path.dirname(rootSchematic), sheet.filename),
      }))
    : [{ name: path.basename(rootSchematic), path: rootSchematic }];
  return [
    await readSources(roots, files),
    {
      busAliases,
      topLevelSheets: topLevelSheets.map((sheet) => ({
        uuid: sheet.uuid,
        name: sheet.name,
        file: sheet.filename,
      })),
    },
    pinSymbolSize,
  ];
};

/** A KiCad design's resolved schematic: its parts, their pins, and its nets. */
export const readKicadSchematic = async (
  rootSchematic: string,
  files: FileReader,
  projectPath: string
): Promise<ResolvedSchematic> => {
  const [sources, options] = await readDesignSources(rootSchematic, files, projectPath);
  return resolveSchematic(sources, options);
};

/**
 * A KiCad design's sheet instances as drawn, for the page tools, and, when
 * `draw` is set, one SVG per page in the same order ("" for one that fails).
 */
export const readKicadPages = async (
  rootSchematic: string,
  files: FileReader,
  projectPath: string,
  draw = false
): Promise<DesignPages> => {
  const [sources, options, pinSymbolSize] = await readDesignSources(
    rootSchematic,
    files,
    projectPath
  );
  const design = analyzeSchematic(sources, options);
  const pinSize = pinSymbolSize === undefined ? PIN_SYMBOL_SIZE : pinSymbolSize * 0.0254;
  const content = new Map(sources.map((s) => [s.name, s.content]));
  return {
    pages: buildKicadPageViews(design),
    svgs: draw
      ? orderedPages(design).map((page) => {
          try {
            return renderKicadSheet(
              content.get(page.file) ?? "",
              page.uuidPath,
              page.paper,
              pinSize
            );
          } catch {
            // Drawing is best-effort: a failure costs that drawing, never the page views.
            return "";
          }
        })
      : [],
  };
};

/**
 * Flag the pins the schematic's symbols do not draw `hidden`. KiCad's netlist
 * export does not record the flag, so it comes from the schematic whichever
 * source the netlist was read from, and the raw reader's netlist, like KiCad's,
 * goes without it. A pin the netlist does not have is skipped.
 */
export const markHiddenPins = (netlist: ParsedNetlist, design: ResolvedSchematic): void => {
  for (const { reference, hiddenPins = [] } of design.components) {
    if (!Object.hasOwn(netlist.components, reference)) continue;
    const pins = netlist.components[reference].pins;
    for (const key of hiddenPins) {
      if (!Object.hasOwn(pins, key)) continue;
      const entry = pins[key];
      pins[key] =
        typeof entry === "string" ? { net: entry, hidden: true } : { ...entry, hidden: true };
    }
  }
};

/** A KiCad design's netlist from its schematics, read through `files`. */
export const readKicadSchematicNetlist = async (
  rootSchematic: string,
  files: FileReader,
  projectPath: string
): Promise<ParsedNetlist> => {
  return parseKicadNetlist(
    writeKicadNetlist(await readKicadSchematic(rootSchematic, files, projectPath))
  );
};
