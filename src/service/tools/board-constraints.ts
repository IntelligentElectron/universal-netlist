/**
 * get_board_constraints: design rules, net classes, differential pairs and
 * stackup from a Cadence .tcfx, a Constraint Manager .dcf, or an Allegro .brd.
 */

import path from "node:path";
import { readOnce, type FileReader } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { attr, numAttr, streamAllLines } from "../../boards/ipc2581/xml-utils.js";
import { groupCmArchives, parseCmObjects, scanZipMembers } from "../../boards/cadence-cm.js";
import { readBrdConstraints, readBrdInfo } from "../../boards/allegro/brd.js";
import { alignedBuffer, readBoardBytes } from "../../boards/load.js";
import type {
  ConstraintObject,
  ConstraintsOverviewResult,
  ConstraintsSectionResult,
  CrossSection,
  CrossSectionLayer,
} from "../../boards/types.js";
import type { ServiceContext } from "../context.js";

// =============================================================================
// File validation
// =============================================================================

const EXTENSIONS = [".tcfx", ".dcf", ".brd"];

const validateConstraintFile = async (
  files: FileReader,
  filePath: string
): Promise<ErrorResult | null> => {
  const bytes = await readBoardBytes(files, filePath);
  if (typeof bytes === "string") return { error: bytes };
  if (!EXTENSIONS.includes(path.extname(filePath).toLowerCase())) {
    return { error: `Expected a .tcfx, .dcf or .brd file, got: '${path.basename(filePath)}'` };
  }
  return null;
};

// =============================================================================
// Overview mode (no section specified)
// =============================================================================

const getOverview = async (
  files: FileReader,
  filePath: string
): Promise<ConstraintsOverviewResult | ErrorResult> => {
  const sections: Array<{ name: string; objectCount: number }> = [];
  let currentSection: string | undefined;
  let objectCount = 0;
  let objectDepth = 0;

  await streamAllLines(files, filePath, (line) => {
    if (line.includes("<cft:xml-objects ")) {
      const name = attr(line, "Name");
      if (name) {
        currentSection = name;
        objectCount = 0;
        objectDepth = 0;
      }
    } else if (line.includes("</cft:xml-objects>")) {
      if (currentSection) {
        sections.push({ name: currentSection, objectCount });
        currentSection = undefined;
      }
    } else if (currentSection) {
      if (line.includes("<object ")) {
        objectDepth++;
        if (objectDepth === 1) objectCount++;
      } else if (line.includes("</object>")) {
        objectDepth--;
      }
    }
  });

  const fileSizeBytes = (await files.readFile(filePath)).byteLength;

  return {
    fileName: path.basename(filePath),
    fileSizeBytes,
    sections,
  };
};

// =============================================================================
// Section query mode
// =============================================================================

const querySection = async (
  files: FileReader,
  filePath: string,
  sectionName: string
): Promise<ConstraintsSectionResult | ErrorResult> => {
  const objects: ConstraintObject[] = [];
  let inTargetSection = false;
  let sectionFound = false;

  // Parser state for building the current object
  let currentObject: ConstraintObject | undefined;
  let currentAttrName: string | undefined;
  // Track nesting for cross-section layers
  let inCrossSection = false;
  let currentCrossSection: CrossSection | undefined;
  let currentLayer: CrossSectionLayer | undefined;
  let currentLayerAttrName: string | undefined;
  // Depth tracking: 0 = section level, 1 = top-level objects, 2 = cross-section child objects
  let depth = 0;

  await streamAllLines(files, filePath, (line) => {
    // Find the target section
    if (!inTargetSection) {
      if (line.includes("<cft:xml-objects ")) {
        const name = attr(line, "Name");
        if (name === sectionName) {
          inTargetSection = true;
          sectionFound = true;
          depth = 0;
        }
      }
      return;
    }

    // End of target section
    if (line.includes("</cft:xml-objects>")) {
      if (currentObject) {
        if (currentCrossSection) {
          currentObject.crossSection = currentCrossSection;
        }
        objects.push(currentObject);
      }
      return false; // stop streaming
    }

    // Cross-section handling
    if (line.includes("<x-section>")) {
      inCrossSection = true;
      return;
    }
    if (line.includes("</x-section>")) {
      inCrossSection = false;
      return;
    }

    if (inCrossSection) {
      if (line.includes("<children ")) {
        currentCrossSection = {
          layers: [],
        };
        const primaryStackup = attr(line, "PrimaryStackup");
        const topIndex = numAttr(line, "TopIndex");
        const bottomIndex = numAttr(line, "BottomIndex");
        if (primaryStackup) currentCrossSection.primaryStackup = primaryStackup;
        if (topIndex !== undefined) currentCrossSection.topIndex = topIndex;
        if (bottomIndex !== undefined) currentCrossSection.bottomIndex = bottomIndex;
        return;
      }
      if (line.includes("</children>")) {
        if (currentLayer) {
          currentCrossSection?.layers.push(currentLayer);
          currentLayer = undefined;
        }
        return;
      }

      // Layer objects inside <children>
      if (line.includes("<object ")) {
        if (currentLayer) {
          currentCrossSection?.layers.push(currentLayer);
        }
        const type = attr(line, "Type") ?? "";
        currentLayer = { type, attributes: {} };
        currentLayerAttrName = undefined;
        return;
      }
      if (line.includes("</object>")) {
        if (currentLayer) {
          currentCrossSection?.layers.push(currentLayer);
          currentLayer = undefined;
        }
        currentLayerAttrName = undefined;
        return;
      }

      // Attributes inside layer objects
      if (currentLayer) {
        // Single-line case: <attribute Name="X"><value Value="Y"/></attribute>
        if (line.includes("<attribute ") && line.includes("<value ")) {
          const attrName = attr(line, "Name");
          const value = attr(line, "Value");
          if (attrName && value !== undefined) {
            currentLayer.attributes[attrName] = value;
          }
          return;
        }
        if (line.includes("<attribute ")) {
          currentLayerAttrName = attr(line, "Name");
          return;
        }
        if (line.includes("<value ") && currentLayerAttrName) {
          const value = attr(line, "Value");
          if (value !== undefined) {
            currentLayer.attributes[currentLayerAttrName] = value;
          }
          currentLayerAttrName = undefined;
          return;
        }
        if (line.includes("</attribute>")) {
          currentLayerAttrName = undefined;
          return;
        }
      }
      return;
    }

    // Top-level object handling
    if (line.includes("<object ") && !inCrossSection) {
      depth++;
      if (depth === 1) {
        // Finalize previous object
        if (currentObject) {
          if (currentCrossSection) {
            currentObject.crossSection = currentCrossSection;
            currentCrossSection = undefined;
          }
          objects.push(currentObject);
        }
        const name = attr(line, "Name") ?? "";
        currentObject = {
          name,
          attributes: {},
          references: [],
          members: [],
        };
        currentAttrName = undefined;
      }
      return;
    }

    if (line.includes("</object>") && !inCrossSection) {
      depth--;
      if (depth < 0) depth = 0;
      return;
    }

    // Only parse attributes/references/members at depth 1
    if (!currentObject || depth !== 1) return;

    // Single-line case: <attribute Name="X"><value Value="Y"/></attribute>
    if (line.includes("<attribute ") && line.includes("<value ")) {
      const attrName = attr(line, "Name");
      const value = attr(line, "Value");
      if (attrName && value !== undefined) {
        const generic = attr(line, "Generic");
        currentObject.attributes[attrName] = {
          value,
          ...(generic ? { generic } : {}),
        };
      }
      return;
    }

    if (line.includes("<attribute ")) {
      currentAttrName = attr(line, "Name");
      return;
    }

    if (line.includes("<value ") && currentAttrName) {
      const value = attr(line, "Value");
      if (value !== undefined) {
        const generic = attr(line, "Generic");
        currentObject.attributes[currentAttrName] = {
          value,
          ...(generic ? { generic } : {}),
        };
      }
      currentAttrName = undefined;
      return;
    }

    if (line.includes("</attribute>")) {
      currentAttrName = undefined;
      return;
    }

    if (line.includes("<reference ")) {
      const kind = attr(line, "Kind") ?? "";
      const name = attr(line, "Name") ?? "";
      currentObject.references.push({ kind, name });
      return;
    }

    if (line.includes("<member ")) {
      const kind = attr(line, "Kind") ?? "";
      const name = attr(line, "Name") ?? "";
      currentObject.members.push({ kind, name });
    }
  });

  if (!sectionFound) {
    return { error: `Section '${sectionName}' not found in file` };
  }

  return {
    fileName: path.basename(filePath),
    section: sectionName,
    objects,
  };
};

// =============================================================================
// Cadence .dcf and Allegro .brd: Constraint Manager XML archives + binary blocks
// =============================================================================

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
  const ext = path.extname(filePath).toLowerCase();
  const info = ext === ".brd" ? readBrdInfo(buf) : undefined;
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
        source: ext === ".dcf" ? "dcf" : source,
        units: a.units ?? board?.units,
        objects: parseCmObjects(xml),
      });
    }
  }
  const binary = board ? readBrdConstraints(buf, board) : undefined;
  if (typeof binary === "object") {
    for (const [name, objects] of Object.entries(binary)) {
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
// Main entry point
// =============================================================================

export const queryConstraints = async (
  board: string,
  section: string | undefined,
  context: ServiceContext
): Promise<ConstraintsOverviewResult | ConstraintsSectionResult | ErrorResult> => {
  const resolvedPath = resolvePath(board, context.root);
  const files = readOnce(context.parser.files);
  const validationError = await validateConstraintFile(files, resolvedPath);
  if (validationError) return validationError;
  if (!resolvedPath.toLowerCase().endsWith(".tcfx"))
    return queryCadence(files, resolvedPath, section);

  if (section) {
    return querySection(files, resolvedPath, section);
  }
  return getOverview(files, resolvedPath);
};
