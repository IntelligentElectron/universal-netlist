/**
 * get_board_overview: a board's file metadata, layers, outline, and component
 * and net counts.
 */

import path from "node:path";
import { readOnce, type FileReader } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import type { DesignOverview, LayerInfo, OutlineContour, SectionInfo } from "../../boards/types.js";
import { attr, streamAllLines } from "../../boards/ipc2581/xml-utils.js";
import { isBoardFile, loadBoard, type LoadedDocument } from "../../boards/load.js";
import { joinBounds, type Bounds } from "../../boards/measure.js";
import { clean } from "../../boards/placement.js";
import type {
  BoardLayer,
  UniversalBoard,
  UniversalBoardOrigin,
} from "../../boards/universal-board.js";
import { figureBounds, isBottom, pointCount, type Figure } from "../../boards/view.js";
import { boardOutline } from "../../boards/geometry.js";
import { extractMicronFactor, validateFile } from "../../boards/ipc2581/shared.js";
import type { ServiceContext } from "../context.js";

// <Profile>: a <Polygon> board edge and <Cutout>s, each a <PolyBegin> then <PolyStepSegment> and
// <PolyStepCurve> steps. Tags are matched anywhere in a line, as some exporters write the whole
// file on one line.
const PROFILE_TAG =
  /<(\/?)(Profile|Polygon|Cutout|PolyBegin|PolyStepSegment|PolyStepCurve)\b([^>]*)>/g;
const num = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? Number(m[1]) : undefined;
};

/** Feed lines to read the first <Profile>; `contours` holds its outlines once it closes. */
const profileReader = () => {
  const contours: OutlineContour[] = [];
  let state: "before" | "in" | "done" = "before";
  let current: OutlineContour | undefined;
  const feed = (line: string, factor: number) => {
    if (state === "done" || (state === "before" && !line.includes("<Profile"))) return;
    for (const [, close, tag, rest] of line.matchAll(PROFILE_TAG)) {
      if (tag === "Profile") {
        if (close) state = state === "in" ? "done" : state;
        else if (!rest.trim().endsWith("/")) state = "in";
        if (state === "done") return;
        continue;
      }
      if (state !== "in") continue;
      if (close && (tag === "Polygon" || tag === "Cutout")) {
        if (current && current.points.length) {
          const [a, b] = [current.points[0], current.points[current.points.length - 1]];
          if (a[0] !== b[0] || a[1] !== b[1]) current.closed = false;
          contours.push(current);
        }
        current = undefined;
        continue;
      }
      const x = num(rest, "x");
      const y = num(rest, "y");
      if (x === undefined || y === undefined) continue;
      const pt: [number, number] = [Math.round(x * factor), Math.round(y * factor)];
      if (tag === "PolyBegin") current = { points: [pt], arcs: [] };
      else if (current) {
        current.points.push(pt);
        const cx = num(rest, "centerX");
        const cy = num(rest, "centerY");
        if (tag === "PolyStepCurve" && cx !== undefined && cy !== undefined)
          current.arcs!.push({
            index: current.points.length - 1,
            centerX: Math.round(cx * factor),
            centerY: Math.round(cy * factor),
            clockwise: /\sclockwise="true"/.test(rest),
          });
      }
    }
  };
  return { feed, contours };
};

/** What get_board_overview returns for a board read as a Universal Board document. */
export interface BoardOverview {
  /** Where the board came from: the document's `metadata.origin`. */
  origin: UniversalBoardOrigin;
  /** The box around the board outline; absent when the board draws none. */
  size?: Bounds & { width: number; height: number };
  componentCount: number;
  netCount: number;
  /** The document's layer list, each with the number of figures on it: tracks, pours and drawings. */
  layers: Array<BoardLayer & { items?: number }>;
  /** The lines and areas on the layers of type `outline`, each with its layer. */
  outline: Array<Figure & { layer: string }>;
  /** How many figures the outline layers hold; `outline` lists the first of them when cut. */
  outlineCount: number;
  truncated?: true;
  /** What the answer leaves out, when the file is read in part. */
  notes?: string[];
}

const PARTIAL_NOTE =
  "Only the layer list, the outline and the component and net counts are read from this file; what the layers hold is not read yet.";

const MAX_OUTLINE_ITEMS = 50;
const MAX_OUTLINE_POINTS = 1000;

/** The number of figures on each layer: copper, board drawings, and each component's footprint drawings. */
export const itemsByLayer = (board: UniversalBoard): Map<string, number> => {
  const counts = new Map<string, number>();
  const add = (layer: string, n = 1) => counts.set(layer, (counts.get(layer) ?? 0) + n);
  for (const copper of Object.values(board.copper ?? {})) {
    for (const track of copper.tracks ?? []) add(track.layer);
    for (const pour of copper.pours ?? []) add(pour.layer);
  }
  for (const [layer, figures] of Object.entries(board.drawings ?? {})) add(layer, figures.length);
  const opposite = new Map(board.layers.map((l) => [l.name, l.opposite]));
  for (const component of Object.values(board.components)) {
    const drawn = board.footprints?.[component.footprint]?.drawings ?? {};
    const mirrored = isBottom(board, component.layer);
    for (const [layer, figures] of Object.entries(drawn))
      add(mirrored ? (opposite.get(layer) ?? layer) : layer, figures.length);
  }
  return counts;
};

const overviewOf = ({ board, origin, partial }: LoadedDocument): BoardOverview => {
  const items = itemsByLayer(board);
  const outlineLayers = board.layers.filter((l) => l.type === "outline").map((l) => l.name);
  const all = outlineLayers.flatMap((layer) =>
    (board.drawings?.[layer] ?? []).map((figure) => ({ ...figure, layer }))
  );
  const box = all.map(figureBounds).reduce(joinBounds, undefined);
  // the cut is in document order: whole figures, up to the item and point budgets
  const outline: BoardOverview["outline"] = [];
  let points = 0;
  for (const figure of all) {
    if (outline.length >= MAX_OUTLINE_ITEMS || points + pointCount(figure) > MAX_OUTLINE_POINTS)
      break;
    points += pointCount(figure);
    outline.push(figure);
  }
  return {
    origin,
    ...(box
      ? { size: { width: clean(box.maxX - box.minX), height: clean(box.maxY - box.minY), ...box } }
      : {}),
    componentCount: partial?.componentCount ?? Object.keys(board.components).length,
    netCount: Object.keys(board.nets).length,
    // a layer whose contents were not read states no count: a zero would say it is empty
    layers: board.layers.map((layer) =>
      partial ? layer : { ...layer, items: items.get(layer.name) ?? 0 }
    ),
    outline,
    outlineCount: all.length,
    ...(outline.length < all.length ? { truncated: true as const } : {}),
    ...(partial ? { notes: [PARTIAL_NOTE] } : {}),
  };
};

const getBrdOverview = async (
  filePath: string,
  files: FileReader
): Promise<BoardOverview | ErrorResult> => {
  const loaded = await loadBoard(filePath, files);
  return typeof loaded === "string" ? { error: loaded } : overviewOf(loaded);
};

export const getDesignOverview = async (
  board: string,
  context: ServiceContext
): Promise<BoardOverview | DesignOverview | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  const files = readOnce(context.parser.files);
  if (isBoardFile(filePath)) return getBrdOverview(filePath, files);
  const err = await validateFile(files, filePath);
  if (err) return err;

  const fileSize = (await files.readFile(filePath)).byteLength;

  let ipc2581Revision: string | undefined;
  let stepName: string | undefined;
  const layers: LayerInfo[] = [];
  const seenLayers = new Set<string>();
  let componentCount = 0;
  const netNames = new Set<string>();

  const topLevelTags = [
    "Content",
    "LogicalNet",
    "LogisticHeader",
    "Bom",
    "Ecad",
    "PhyNet",
    "LayerFeature",
  ];
  const tagPatterns = topLevelTags.map((tag) => [tag, new RegExp(`^\\s*<${tag}[\\s>]`)] as const);
  const sectionMap = new Map<string, number>();
  let currentSection: string | null = null;
  let currentSectionStart = 0;
  let totalLineCount = 0;
  const factor = await extractMicronFactor(files, filePath);
  const profile = profileReader();

  await streamAllLines(files, filePath, (line, lineNumber) => {
    totalLineCount = lineNumber;
    profile.feed(line, factor);

    if (ipc2581Revision === undefined && line.includes("<IPC-2581")) {
      ipc2581Revision = attr(line, "revision");
    }

    if (stepName === undefined && line.includes("<Step ")) {
      stepName = attr(line, "name");
    }

    if (line.includes("<LayerRef ") || line.includes("<Layer ")) {
      const name = attr(line, "layerOrGroupRef") ?? attr(line, "name");
      if (name && !seenLayers.has(name)) {
        seenLayers.add(name);
        const side = attr(line, "side");
        const layerFunction = attr(line, "layerFunction");
        const layerInfo: LayerInfo = { name };
        if (side) layerInfo.side = side;
        if (layerFunction) layerInfo.layerFunction = layerFunction;
        layers.push(layerInfo);
      }
    }

    if (line.includes("<Component ") && line.includes("refDes=")) {
      componentCount++;
    }

    if (line.includes("<PhyNet ")) {
      const netName = attr(line, "name");
      if (netName) netNames.add(netName);
    }

    for (const [tag, pattern] of tagPatterns) {
      if (pattern.test(line)) {
        if (currentSection && currentSectionStart > 0) {
          sectionMap.set(
            currentSection,
            (sectionMap.get(currentSection) ?? 0) + (lineNumber - currentSectionStart)
          );
        }
        currentSection = tag;
        currentSectionStart = lineNumber;
        break;
      }
    }
  });

  if (currentSection && currentSectionStart > 0) {
    sectionMap.set(
      currentSection,
      (sectionMap.get(currentSection) ?? 0) + (totalLineCount - currentSectionStart + 1)
    );
  }

  const sections: SectionInfo[] = [...sectionMap.entries()].map(([name, lineCount]) => ({
    name,
    lineCount,
  }));

  const outline = boardOutline(profile.contours);
  return {
    fileName: path.basename(filePath),
    fileSizeBytes: fileSize,
    totalLines: totalLineCount,
    units: "MICRON",
    ipc2581Revision,
    stepName,
    layers,
    componentCount,
    netCount: netNames.size,
    ...(outline ? { outline } : {}),
    sections: sections.sort((a, b) => b.lineCount - a.lineCount),
  };
};
