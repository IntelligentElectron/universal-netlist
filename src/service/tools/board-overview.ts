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
import { isBoardFile, loadBoardLayout } from "../../boards/load.js";
import { boardOutline } from "../../boards/geometry.js";
import { extractMicronFactor, validateFile } from "../../boards/ipc2581/shared.js";
import type { ServiceContext } from "../context.js";
import { allItems } from "./board-layer.js";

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

const getBrdOverview = async (
  filePath: string,
  files: FileReader
): Promise<DesignOverview | ErrorResult> => {
  const brd = await loadBoardLayout(filePath, files);
  if (typeof brd === "string") return { error: brd };
  const { copperLayers, components, nets, outline } = brd.layout;
  const last = copperLayers.length - 1;
  const counts = new Map<string, number>();
  for (const it of allItems(brd.layout)) counts.set(it.layer, (counts.get(it.layer) ?? 0) + 1);
  return {
    fileName: path.basename(filePath),
    fileSizeBytes: brd.size,
    units: "MICRON",
    ...(brd.format === "allegro"
      ? { allegroVersion: brd.version }
      : brd.version
        ? { altiumVersion: brd.version }
        : {}),
    layers: copperLayers.map((l, i) => ({
      name: l.name,
      side: i === 0 ? "TOP" : i === last ? "BOTTOM" : "INTERNAL",
      layerFunction: l.plane ? "PLANE" : "CONDUCTOR",
    })),
    componentCount: components.length,
    netCount: nets.filter((n) => n.name).length,
    ...(brd.layout.properties ? { properties: brd.layout.properties } : {}),
    ...(brd.layout.films.length ? { films: brd.layout.films } : {}),
    // an Altium board's drawn items are not read yet, so it lists no drawing layers
    ...(counts.size || brd.format === "allegro"
      ? {
          drawingLayers: [...counts]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, itemCount]) => ({ name, itemCount })),
        }
      : {}),
    ...(outline ? { outline } : {}),
  };
};

export const getDesignOverview = async (
  board: string,
  context: ServiceContext
): Promise<DesignOverview | ErrorResult> => {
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
