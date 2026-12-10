/**
 * get_board_rules: a board's design rules (defaults, net classes, per-net rules,
 * differential pairs, match groups) and its net properties, from the board's
 * Universal Board document.
 */

import path from "node:path";
import { readOnce, type FileReader } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { isBoardFile, loadBoard, readBoardBytes } from "../../boards/load.js";
import { isOdbFolder } from "../../boards/odbpp/job.js";
import type { ServiceContext } from "../context.js";
import { pageEntries } from "../pagination.js";

// =============================================================================
// File validation
// =============================================================================

/** Rules files a design tool exports; the board they came from is read instead. */
const EXPORTED = [".tcfx", ".dcf"];

const validateBoard = async (files: FileReader, filePath: string): Promise<ErrorResult | null> => {
  const ext = path.extname(filePath).toLowerCase();
  if (EXPORTED.includes(ext)) {
    return {
      error: `'${path.basename(filePath)}' is a rules file exported from a board; exported rules files are not read. Pass the board the rules came from.`,
    };
  }
  // an ODB++ job may be a folder: the loader says what a folder is
  if (await isOdbFolder(files, filePath)) return null;
  const bytes = await readBoardBytes(files, filePath);
  if (typeof bytes === "string") {
    // a folder that is no job: the loader says which folder a job's is
    const loaded = bytes.endsWith("is a folder, not a file.")
      ? await loadBoard(filePath, files)
      : bytes;
    return { error: typeof loaded === "string" ? loaded : bytes };
  }
  if (!isBoardFile(filePath)) {
    return {
      error: `'${path.basename(filePath)}' is not a board file: a board is an Allegro .brd, an IPC-2581 .xml, an Altium .PcbDoc, a KiCad .kicad_pcb, a Universal Board .board.json, or an ODB++ job as a folder or a .zip, .tgz or .tar archive.`,
    };
  }
  return null;
};

// =============================================================================
// A board read as a Universal Board document: its `rules` and `netProperties`
// =============================================================================

/** The sections of get_board_rules: the five maps of the document's `rules`, and its `netProperties`. */
export const RULE_SECTIONS = [
  "defaults",
  "netClasses",
  "nets",
  "diffPairs",
  "matchGroups",
  "netProperties",
] as const;
export type RuleSection = (typeof RULE_SECTIONS)[number];

/** What get_board_rules returns without a section. */
export interface BoardRulesOverview {
  /** Each section with its number of entries; `defaults` counts its rule values. */
  sections: Array<{ name: RuleSection; count: number }>;
  /** What the file holds that the sections do not state, or why it states no rules. */
  notes?: string[];
}

/** What get_board_rules returns for one section: that part of the document, as it is. */
export interface BoardRulesSection {
  section: RuleSection;
  /** How many entries the section holds; `entries` is one page of them. */
  count: number;
  entries: Record<string, unknown>;
  /** Which entries the page shows, and why the section is empty when the file's rules are not read. */
  notes?: string[];
  /** The `offset` of the next page, when there is one. */
  nextOffset?: number;
}

/** One page of a list: how many entries, and from which one. */
export interface PageOptions {
  maxResults: number;
  offset: number;
}

const NO_RULES_NOTE = "The file holds no design rules.";

const queryDocument = async (
  files: FileReader,
  filePath: string,
  section: string | undefined,
  { maxResults, offset }: PageOptions
): Promise<BoardRulesOverview | BoardRulesSection | ErrorResult> => {
  const loaded = await loadBoard(filePath, files);
  if (typeof loaded === "string") return { error: loaded };
  const { board, rulesNote } = loaded;
  const slice = (name: RuleSection): Record<string, unknown> =>
    (name === "netProperties" ? board.netProperties : board.rules?.[name]) ?? {};
  if (section === undefined) {
    const note = rulesNote ?? (board.rules ? undefined : NO_RULES_NOTE);
    return {
      sections: RULE_SECTIONS.map((name) => ({ name, count: Object.keys(slice(name)).length })),
      ...(note ? { notes: [note] } : {}),
    };
  }
  if (!(RULE_SECTIONS as readonly string[]).includes(section))
    return { error: `No section '${section}'. The sections are ${RULE_SECTIONS.join(", ")}.` };
  const all = Object.entries(slice(section as RuleSection));
  // pages are in document order
  const page = pageEntries(all, section, maxResults, offset);
  const notes = [
    // an unread board's empty section is not a statement that the board has no rules
    ...(!board.rules && section !== "netProperties" ? [rulesNote ?? NO_RULES_NOTE] : []),
    ...(page.note ? [page.note] : []),
  ];
  return {
    section: section as RuleSection,
    count: all.length,
    entries: Object.fromEntries(page.items),
    ...(notes.length ? { notes } : {}),
    ...(page.next_offset !== undefined ? { nextOffset: page.next_offset } : {}),
  };
};

// =============================================================================
// Main entry point
// =============================================================================

export const queryRules = async (
  board: string,
  section: string | undefined,
  page: PageOptions,
  context: ServiceContext
): Promise<BoardRulesOverview | BoardRulesSection | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  const files = readOnce(context.parser.files);
  const refused = await validateBoard(files, filePath);
  if (refused) return refused;
  return queryDocument(files, filePath, section, page);
};
