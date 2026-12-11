import { parseDsnPages } from "../../parsers/cadence/dsn/dsn-parser.js";
import { parseKicadPages } from "../../parsers/kicad/index.js";
import { parseAltiumPages } from "../../parsers/altium/pages.js";
import type { DesignPages, PageNote, PageView } from "../../pages/page-view.js";
import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { cached } from "../cache.js";
import { noteFailureCause } from "../../telemetry/failure-cause.js";
import type { ServiceContext } from "../context.js";
import { parseRegexPattern } from "../regex-helpers.js";
import type { Paged } from "../pagination.js";
import { errorMessage, openError } from "../../file-errors.js";

/** Coordinates in page results: mils, x to the right, y down from the top-left corner. */
export const PAGE_UNITS = "mil (0.001 in), x right, y down";

export interface PageSummary {
  page: string;
  schematic: string;
  name: string;
  size: PageView["size"];
  title?: string;
  page_number?: number;
  parts: number;
  nets: number;
  ports: number;
  off_page_connectors: number;
}

/** Page names compared as `findPage` compares them: trimmed, any case. */
const norm = (text: string) => text.trim().toLowerCase();

/**
 * Pages with labels `findPage` tells apart: an empty label becomes the page's
 * file name, and labels several pages share each gain their place in the list.
 */
export const uniqueLabels = (pages: PageView[]): PageView[] => {
  const named = pages.map((p) => (norm(p.page) ? p.page : p.schematic));
  const count = new Map<string, number>();
  for (const label of named) count.set(norm(label), (count.get(norm(label)) ?? 0) + 1);
  const taken = new Set(named.filter((l) => count.get(norm(l)) === 1).map(norm));
  return pages.map((p, i) => {
    let label = named[i]!;
    if (count.get(norm(label))! > 1) {
      // A page already named like the result keeps its name; this one takes another mark.
      label = `${named[i]!.trim()} (page ${i + 1})`;
      while (taken.has(norm(label))) label += "*";
      taken.add(norm(label));
    }
    return label === p.page ? p : { ...p, page: label };
  });
};

export const loadPages = async (
  design: string,
  context: ServiceContext,
  draw = false
): Promise<({ designPath: string } & DesignPages) | ErrorResult> => {
  const designPath = resolvePath(design, context.root);
  // A suffix test, not path.extname, which reads a file named `.DSN` as having no extension.
  const lower = designPath.toLowerCase();
  const kicad = lower.endsWith(".kicad_pro") || lower.endsWith(".kicad_sch");
  const altium = lower.endsWith(".prjpcb") || lower.endsWith(".schdoc");
  if (!lower.endsWith(".dsn") && !kicad && !altium) {
    return {
      error:
        "Pages are read from Cadence .DSN, KiCad and Altium (.PrjPcb or .SchDoc) designs only; a Universal Netlist file holds no drawn pages.",
    };
  }
  const parser = { ...context.parser, files: readOnce(context.parser.files) };
  try {
    const design = await cached(
      context.cache,
      { kind: draw ? "drawings" : "pages", path: designPath },
      parser,
      async (p): Promise<DesignPages> =>
        kicad
          ? await parseKicadPages(designPath, { context: p }, draw)
          : altium
            ? await parseAltiumPages(designPath, { context: p }, draw)
            : parseDsnPages(await p.files.readFile(designPath), p.dsnPasswords, draw)
    );
    return { designPath, svgs: design.svgs, pages: uniqueLabels(design.pages) };
  } catch (error) {
    noteFailureCause(error);
    return {
      error: (await openError(parser.files, designPath)) ?? errorMessage(error, designPath),
    };
  }
};

const netsOn = (page: PageView): number =>
  new Set(
    [...page.wires, ...page.parts.flatMap((p) => p.pins)]
      .map((item) => item.net)
      .filter((net): net is string => net !== undefined && net !== "NC")
  ).size;

/** List a design's schematic pages, in the order the netlist reads them. */
export const listPages = async (
  design: string,
  context: ServiceContext
): Promise<{ design: string; pages: PageSummary[] } | ErrorResult> => {
  const loaded = await loadPages(design, context);
  if ("error" in loaded) return loaded;
  return {
    design: loaded.designPath,
    pages: loaded.pages.map((page) => {
      const title = page.title_block?.fields.Title;
      return {
        page: page.page,
        schematic: page.schematic,
        name: page.name,
        size: page.size,
        ...(title ? { title } : {}),
        ...(page.title_block ? { page_number: page.title_block.page_number } : {}),
        parts: page.parts.length,
        nets: netsOn(page),
        ports: page.ports.length,
        off_page_connectors: page.off_page_connectors.length,
      };
    }),
  };
};

/** The page `page` names: its label, or its plain name when only one page has it. */
export const findPage = (pages: PageView[], page: string): PageView | ErrorResult => {
  // Page names may carry spaces at either end, so both sides are compared trimmed.
  const wanted = norm(page);
  const byLabel = pages.filter((p) => norm(p.page) === wanted);
  if (byLabel.length === 1) return byLabel[0];
  const byName = pages.filter(
    (p) =>
      norm(p.name) === wanted ||
      norm(`${p.schematic}/${p.name.trim()}`) === wanted ||
      // A label uniqueLabels told apart still names its pages without its place.
      norm(p.page.replace(/ \(page \d+\)$/, "")) === wanted
  );
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) {
    return {
      error: `Page '${page}' names ${byName.length} pages: ${byName.map((p) => `'${p.page}'`).join(", ")}. Pass one of those.`,
    };
  }
  return { error: `Page '${page}' not found. Use list_pages to see the design's pages.` };
};

/** One page as drawn: its parts, wires, labels and connectors, with their nets. */
export const getPage = async (
  design: string,
  page: string,
  context: ServiceContext
): Promise<(PageView & { design: string; units: string }) | ErrorResult> => {
  const loaded = await loadPages(design, context);
  if ("error" in loaded) return loaded;
  const found = findPage(loaded.pages, page);
  if ("error" in found) return found;
  return { design: loaded.designPath, units: PAGE_UNITS, ...found };
};

/** Every note on a design's pages that matches `pattern`, case-insensitive, page by page. */
export const searchNotes = async (
  design: string,
  pattern: string,
  context: ServiceContext
): Promise<
  | (Paged & { design: string; units: string; text_notes: (PageNote & { page: string })[] })
  | ErrorResult
> => {
  const parsed = parseRegexPattern(pattern, "i");
  if ("error" in parsed) return parsed;
  const loaded = await loadPages(design, context);
  if ("error" in loaded) return loaded;
  return {
    design: loaded.designPath,
    units: PAGE_UNITS,
    text_notes: loaded.pages.flatMap((page) =>
      page.text_notes
        .filter((note) => parsed.regex.test(note.text))
        .map((note) => ({ page: page.page, ...note }))
    ),
  };
};
