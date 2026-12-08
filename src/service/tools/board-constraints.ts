/**
 * get_board_constraints: design rules, net classes, differential pairs and
 * match groups of an Allegro .brd, from its embedded Constraint Manager archives
 * and its binary constraint blocks, or the <Spec> entries of an IPC-2581 file.
 * The cross-section is left to get_board_stackup.
 */

import path from "node:path";
import { readOnce, type FileReader } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { groupCmArchives, parseCmObjects, scanZipMembers } from "../../boards/cadence-cm.js";
import { readBrdConstraints, readBrdInfo } from "../../boards/allegro/brd.js";
import { alignedBuffer, pcbDocNotYetRead, readBoardBytes } from "../../boards/load.js";
import { readIpcSpecs } from "../../boards/ipc2581/specs.js";
import type {
  ConstraintObject,
  ConstraintsOverviewResult,
  ConstraintsSectionResult,
} from "../../boards/types.js";
import type { ServiceContext } from "../context.js";

// =============================================================================
// File validation
// =============================================================================

/** Constraint files Allegro exports; the board they came from is read instead. */
const EXPORTED = [".tcfx", ".dcf"];

const validateBoard = async (files: FileReader, filePath: string): Promise<ErrorResult | null> => {
  const ext = path.extname(filePath).toLowerCase();
  if (EXPORTED.includes(ext)) {
    return {
      error: `'${path.basename(filePath)}' is a constraint file exported from Allegro; exported constraint files are not read. Pass the .brd board the constraints came from.`,
    };
  }
  const bytes = await readBoardBytes(files, filePath);
  if (typeof bytes === "string") return { error: bytes };
  if (ext !== ".brd" && !filePath.endsWith(".xml")) {
    return {
      error: `Expected an Allegro .brd board or an IPC-2581 .xml file, got: '${path.basename(filePath)}'`,
    };
  }
  return null;
};

// =============================================================================
// Allegro .brd: embedded Constraint Manager XML archives + binary blocks
// =============================================================================

/** The binary section holding the cross-section, which get_board_stackup reports. */
const STACKUP_SECTION = "BrdStackup";

/** An object without its cross-section, which get_board_stackup reports. */
const withoutCrossSection = (obj: ConstraintObject): ConstraintObject => {
  if (!obj.crossSection) return obj;
  const { crossSection: _, ...rest } = obj;
  return rest;
};

interface CadenceSection {
  source: string;
  units?: string;
  objects: ConstraintObject[];
}

const loadCadenceSections = async (
  files: FileReader,
  filePath: string
): Promise<
  { sections: Map<string, CadenceSection>; allegroVersion?: string; note?: string } | ErrorResult
> => {
  const buf = alignedBuffer(await files.readFile(filePath));
  const info = readBrdInfo(buf);
  const board = typeof info === "object" ? info : undefined;

  // The board's own physical archive first, then the technology Attach, then views (prefixed)
  const rank = (a: { fileType: string; prefix: string }) =>
    a.prefix ? 2 : a.fileType === "Design" ? 0 : 1;
  const archives = groupCmArchives(scanZipMembers(buf))
    .map((a, i) => ({ ...a, index: i + 1 }))
    .sort((a, b) => rank(a) - rank(b) || b.objects.size - a.objects.size);

  const sections = new Map<string, CadenceSection>();
  for (const a of archives) {
    const design = a.objects.has("Design")
      ? parseCmObjects(a.objects.get("Design")!)[0]?.name
      : undefined;
    const source = `embedded archive ${a.index}: ${a.prefix}${a.fileType}${a.key ? `/${a.key}` : ""}${design ? `, design "${design}"` : ""}`;
    for (const [name, xml] of a.objects) {
      sections.set(sections.has(name) ? `${name}#${a.index}` : name, {
        source,
        units: a.units ?? board?.units,
        objects: parseCmObjects(xml).map(withoutCrossSection),
      });
    }
  }
  const binary = board ? readBrdConstraints(buf, board) : undefined;
  if (typeof binary === "object") {
    for (const [name, objects] of Object.entries(binary)) {
      if (name === STACKUP_SECTION) continue;
      sections.set(name, { source: "binary", units: "mm", objects });
    }
  }
  const unread = typeof info === "string" ? info : typeof binary === "string" ? binary : undefined;
  if (!sections.size) {
    return {
      error: `No constraint data found in '${path.basename(filePath)}'${unread ? `: ${unread}` : ""}`,
    };
  }
  return {
    sections,
    ...(board ? { allegroVersion: board.version } : {}),
    ...(unread ? { note: `Binary sections not read: ${unread}` } : {}),
  };
};

const queryCadence = async (
  files: FileReader,
  filePath: string,
  section?: string
): Promise<ConstraintsOverviewResult | ConstraintsSectionResult | ErrorResult> => {
  const loaded = await loadCadenceSections(files, filePath);
  if ("error" in loaded) return loaded;
  const fileName = path.basename(filePath);
  if (section) {
    const s = loaded.sections.get(section);
    if (!s) return { error: `Section '${section}' not found in file` };
    return {
      fileName,
      section,
      source: s.source,
      ...(s.units ? { units: s.units } : {}),
      objects: s.objects,
    };
  }
  return {
    fileName,
    fileSizeBytes: (await files.readFile(filePath)).byteLength,
    ...(loaded.allegroVersion ? { allegroVersion: loaded.allegroVersion } : {}),
    ...(loaded.note ? { note: loaded.note } : {}),
    sections: [...loaded.sections].map(([name, s]) => ({
      name,
      objectCount: s.objects.length,
      source: s.source,
      ...(s.units ? { units: s.units } : {}),
    })),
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

export const queryConstraints = async (
  board: string,
  section: string | undefined,
  context: ServiceContext
): Promise<ConstraintsOverviewResult | ConstraintsSectionResult | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  const pending = pcbDocNotYetRead(filePath, "Design rules");
  if (pending) return pending;
  const files = readOnce(context.parser.files);
  const refused = await validateBoard(files, filePath);
  if (refused) return refused;
  if (filePath.endsWith(".xml")) return queryIpc2581(files, filePath, section);
  return queryCadence(files, filePath, section);
};
