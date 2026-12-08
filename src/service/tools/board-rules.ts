/**
 * get_board_rules: a board's design rules (defaults, net classes, per-net rules,
 * differential pairs, match groups) and its net properties, from the board's
 * Universal Board document; or the <Spec> entries of an IPC-2581 file.
 */

import path from "node:path";
import { readOnce, type FileReader } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { loadBoard, pcbDocNotYetRead, readBoardBytes } from "../../boards/load.js";
import { readIpcSpecs } from "../../boards/ipc2581/specs.js";
import type { ConstraintsOverviewResult, ConstraintsSectionResult } from "../../boards/types.js";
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
  const bytes = await readBoardBytes(files, filePath);
  if (typeof bytes === "string") return { error: bytes };
  if (ext !== ".brd" && !filePath.endsWith(".xml")) {
    return {
      error: `'${path.basename(filePath)}' is not a board file this tool reads`,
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
  next_offset?: number;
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
    ...(page.next_offset !== undefined ? { next_offset: page.next_offset } : {}),
  };
};

// =============================================================================
// IPC-2581: the file's <Spec> entries
// =============================================================================

/** The overview's note on an IPC-2581 file. */
export const IPC2581_NOTE =
  "IPC-2581 describes the board as manufactured and carries no design rule sets; read the native board file for spacing, width and net class rules.";

const queryIpc2581 = async (
  files: FileReader,
  filePath: string,
  section?: string
): Promise<ConstraintsOverviewResult | ConstraintsSectionResult | ErrorResult> => {
  const bytes = await files.readFile(filePath);
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf-8");
  if (!text.includes("<IPC-2581")) {
    return { error: `'${path.basename(filePath)}' is not an IPC-2581 file` };
  }
  const specs = readIpcSpecs(text);
  const fileName = path.basename(filePath);
  if (section) {
    if (section !== "Spec" || !specs.length) {
      return { error: `Section '${section}' not found in file` };
    }
    return { fileName, section, objects: specs };
  }
  return {
    fileName,
    fileSizeBytes: bytes.byteLength,
    note: IPC2581_NOTE,
    sections: specs.length ? [{ name: "Spec", objectCount: specs.length }] : [],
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
): Promise<
  | BoardRulesOverview
  | BoardRulesSection
  | ConstraintsOverviewResult
  | ConstraintsSectionResult
  | ErrorResult
> => {
  const filePath = resolvePath(board, context.root);
  const pending = pcbDocNotYetRead(filePath, "Design rules");
  if (pending) return pending;
  const files = readOnce(context.parser.files);
  const refused = await validateBoard(files, filePath);
  if (refused) return refused;
  if (filePath.endsWith(".xml")) return queryIpc2581(files, filePath, section);
  return queryDocument(files, filePath, section, page);
};
