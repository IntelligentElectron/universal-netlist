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
  type KicadPage,
  type SchematicComponent,
  type SchematicSource,
} from "./connectivity.js";
import { buildKicadPageViews, orderedPages } from "./page-views.js";
import { expand, PIN_SYMBOL_SIZE, renderKicadSheet, subReference } from "./page-render.js";
import { parseDrawingSheet, type DrawingSheet } from "./drawing-sheet.js";
import { zstdDecompressSync } from "node:zlib";
import type { DesignPages } from "../../../pages/page-view.js";
import { writeKicadNetlist, type ResolvedSchematic } from "./netlist-writer.js";
import { readKicadProjectSchematic, type KicadProjectSchematic } from "../discovery.js";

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
): Promise<[SchematicSource[], SchematicOptions, KicadProjectSchematic]> => {
  // The project file's bus aliases, where KiCad 10 keeps them, and its
  // top-level sheets when it lists several. None without a readable project
  // file. A design given as its root .kicad_sch reads the project beside it.
  const project = await readKicadProjectSchematic(projectPath, files);
  const { busAliases, topLevelSheets } = project;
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
    project,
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
 * The text a global label shows for its other pages, as KiCad writes it: their
 * numbers in order, comma-joined (or `first..last` in the short form), between
 * the project's prefix and suffix; nothing when no other page has it.
 */
export const intersheetRefs =
  (
    labelPages: ReadonlyMap<string, ReadonlySet<string>>,
    own: string,
    style: { ownPage: boolean; short: boolean; prefix: string; suffix: string }
  ) =>
  (label: string): string => {
    const pages = [...(labelPages.get(label) ?? [])]
      .filter((p) => style.ownPage || p !== own)
      .sort((a, b) => (Number(a) || 0) - (Number(b) || 0) || a.localeCompare(b));
    if (!pages.length) return "";
    const list = style.short && pages.length > 1 ? `${pages[0]}..${pages.at(-1)}` : pages.join(",");
    return `${style.prefix}${list}${style.suffix}`;
  };

/** Today's date on this machine, as KiCad writes `${CURRENT_DATE}`: YYYY-MM-DD. */
const localDate = (now = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/** The title block fields KiCad's variables name, by the names the sheet file gives them. */
const TITLE_BLOCK: Record<string, string> = {
  TITLE: "title",
  ISSUE_DATE: "date",
  REVISION: "rev",
  COMPANY: "company",
};

/**
 * A text variable as KiCad resolves it on one sheet instance, outside any
 * symbol: the sheet symbol's fields, the page's own variables, the sheet's
 * title block, then the project's text variables. Undefined for one KiCad
 * leaves as written.
 */
export const sheetVariable =
  (
    page: Pick<KicadPage, "path" | "name" | "file" | "titleBlock" | "sheetFields" | "paper">,
    design: {
      pageNumber: string;
      pageCount: number;
      filePath: string;
      projectName: string;
      textVariables: Readonly<Record<string, string>>;
      /** Each symbol uuid's unit mark (`B` of `U1B`), for `${<uuid>:REFERENCE}`. */
      unitMarks?: ReadonlyMap<string, string>;
      /** The design's parts by reference and by each symbol uuid, for `${R1:VALUE}` and `${<uuid>:VALUE}`. */
      parts?: ReadonlyMap<string, SchematicComponent>;
    }
  ) =>
  (token: string): string | undefined => {
    const cross = /^([^:]+):(.+)$/.exec(token);
    const part = cross && design.parts?.get(cross[1]!);
    if (part) {
      const field = cross[2]!;
      // KiCad gives another part's reference with its unit's mark, as the part shows it.
      if (field === "REFERENCE") return part.reference + (design.unitMarks?.get(cross[1]!) ?? "");
      if (field === "VALUE") return part.value;
      if (field === "FOOTPRINT") return part.footprint;
      return part.properties.find((p) => p.name === field || p.name.toUpperCase() === field)?.value;
    }
    for (const { name, value } of page.sheetFields)
      if (name === token || name.toUpperCase() === token) return value;
    const own: Record<string, string> = {
      "#": design.pageNumber,
      "##": String(design.pageCount),
      SHEETPATH: page.path.replace(/\{slash\}/g, "/"),
      // A sheet's own name, as its sheet symbol gives it; the root sheet's is "Root".
      SHEETNAME:
        page.sheetFields.find((f) => /^Sheet ?name$/i.test(f.name))?.value ??
        (page.path === "/" ? "Root" : page.name),
      FILENAME: path.basename(page.file),
      FILEPATH: design.filePath,
      PAPER: page.paper.name,
      PROJECTNAME: design.projectName,
      CURRENT_DATE: localDate(),
      // The drawing as saved is no variant's.
      VARIANT: "",
      VARIANTNAME: "",
    };
    if (Object.hasOwn(own, token)) return own[token];
    const titleField =
      TITLE_BLOCK[token] ?? (/^COMMENT[1-9]$/.test(token) ? `Comment${token.slice(7)}` : "");
    // A title block field resolves its own variables from the project's, as KiCad does,
    // so a revision written `${REVISION}` reads the project's REVISION.
    if (titleField)
      return expand(page.titleBlock.find((f) => f.name === titleField)?.value ?? "", (t) =>
        Object.hasOwn(design.textVariables, t) ? design.textVariables[t] : undefined
      );
    return Object.hasOwn(design.textVariables, token) ? design.textVariables[token] : undefined;
  };

/**
 * The drawing sheet a project names: a file beside the project, its path
 * through `${KIPRJMOD}` (the project's folder) and the project's text
 * variables, or one embedded in the root schematic (`kicad-embed://`).
 * Undefined, which draws KiCad's default as kicad-cli does, when it names
 * none, or one that cannot be found or read, such as a path through an
 * environment variable of the machine that made it.
 */
export const readDrawingSheet = async (
  file: string | undefined,
  projectPath: string,
  rootContent: string,
  files: FileReader,
  textVariables: Readonly<Record<string, string>> = {}
): Promise<DrawingSheet | undefined> => {
  if (!file) return undefined;
  try {
    const embedded = /^kicad-embed:\/\/(.+)$/.exec(file);
    if (embedded) {
      for (const match of rootContent.matchAll(
        /\(file\s+\(name "((?:[^"\\]|\\.)*)"\)\s+\(type worksheet\)\s+\(data\s+\|([^|]*)\|/g
      )) {
        if (match[1] !== embedded[1]) continue;
        // KiCad keeps an embedded file zstd-compressed, in base64.
        const data = zstdDecompressSync(Buffer.from(match[2].replace(/\s+/g, ""), "base64"));
        return parseDrawingSheet(data.toString("utf8"));
      }
      return undefined;
    }
    const projectDir = path.dirname(projectPath);
    const resolved = expand(
      file.replace(/\$\(KIPRJMOD\)/g, () => projectDir),
      (token) =>
        token === "KIPRJMOD"
          ? projectDir
          : Object.hasOwn(textVariables, token)
            ? textVariables[token]
            : undefined
    );
    if (resolved.includes("${")) return undefined;
    return parseDrawingSheet(await readText(files, path.resolve(projectDir, resolved)));
  } catch {
    return undefined;
  }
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
  const [sources, options, project] = await readDesignSources(rootSchematic, files, projectPath);
  const design = analyzeSchematic(sources, options);
  const pinSymbolSize =
    project.pinSymbolSize === undefined ? PIN_SYMBOL_SIZE : project.pinSymbolSize * 0.0254;
  const content = new Map(sources.map((s) => [s.name, s.content]));
  const ordered = orderedPages(design);
  // Each global label's pages, by page number, for intersheet references.
  const labelPages = new Map<string, Set<string>>();
  ordered.forEach((page, i) => {
    for (const label of page.labels)
      if (label.kind === "global") {
        const pages = labelPages.get(label.name) ?? new Set<string>();
        pages.add(page.page ?? String(i + 1));
        labelPages.set(label.name, pages);
      }
  });
  const parts = new Map<string, SchematicComponent>();
  for (const part of design.components) {
    parts.set(part.reference, part);
    for (const uuid of part.uuids) parts.set(uuid, part);
  }
  const drawingSheet = draw
    ? await readDrawingSheet(
        project.drawingSheetFile,
        projectPath,
        sources[0].content,
        files,
        project.textVariables
      )
    : undefined;
  // shortcut: a part counts as multi-unit when it places several units or a unit past the first;
  // a part of several units that places only its first shows no mark here.
  const subpart = project.subpart && {
    separator: project.subpart.separator ? String.fromCharCode(project.subpart.separator) : "",
    firstId: project.subpart.firstId,
  };
  const unitMarks = new Map<string, string>();
  for (const page of ordered)
    for (const [uuid, { reference, unit }] of page.symbols) {
      const part = parts.get(reference);
      if (part && (part.uuids.length > 1 || unit > 1)) {
        unitMarks.set(uuid, subReference(unit, subpart));
      }
    }
  return {
    pages: buildKicadPageViews(design),
    svgs: draw
      ? ordered.map((page, i) => {
          try {
            return renderKicadSheet(content.get(page.file) ?? "", {
              uuidPath: page.uuidPath,
              paper: page.paper,
              pinSymbolSize,
              symbols: page.symbols,
              ...(project.intersheetRefs && {
                intersheetRefs: intersheetRefs(
                  labelPages,
                  page.page ?? String(i + 1),
                  project.intersheetRefs
                ),
              }),
              ...(project.subpart && {
                subpart: {
                  separator: project.subpart.separator
                    ? String.fromCharCode(project.subpart.separator)
                    : "",
                  firstId: project.subpart.firstId,
                },
              }),
              drawingSheet,
              firstPage: i === 0,
              variable: sheetVariable(page, {
                pageNumber: page.page ?? String(i + 1),
                pageCount: ordered.length,
                filePath: path.resolve(path.dirname(rootSchematic), page.file),
                projectName: path.basename(projectPath).replace(/\.kicad_(pro|sch)$/i, ""),
                textVariables: project.textVariables ?? {},
                parts,
                unitMarks,
              }),
            });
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
