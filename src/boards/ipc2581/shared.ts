/**
 * Helpers the IPC-2581 branches of the board tools share: file checks, the unit
 * factor, the line-width dictionary and the net accumulator.
 */

import type { FileReader } from "../../parsers/context.js";
import { readBoardBytes } from "../load.js";
import type { ErrorResult } from "../../types.js";
import type { NetPin, RoutingSegment } from "../types.js";
import { attr, numAttr, streamAllLines, scanLines } from "./xml-utils.js";

// =============================================================================
// File Validation
// =============================================================================

/** An error for a path that is missing, is not a file, or is not an XML file. */
export const validateFile = async (
  files: FileReader,
  filePath: string
): Promise<ErrorResult | null> => {
  const bytes = await readBoardBytes(files, filePath);
  if (typeof bytes === "string") return { error: bytes };
  if (!filePath.endsWith(".xml")) {
    return { error: `'${filePath}' is not an XML file` };
  }
  return null;
};

// =============================================================================
// Unit Conversion
//
// All tool responses normalize physical values (coordinates, trace widths) to
// microns, regardless of the source file's native unit (MICRON, MILLIMETER,
// INCH). The conversion factor is extracted from <CadHeader units="...">.
// =============================================================================

const UNIT_TO_MICRON: Record<string, number> = {
  MICRON: 1,
  MILLIMETER: 1_000,
  MM: 1_000,
  INCH: 25_400,
};

export const extractMicronFactor = async (files: FileReader, filePath: string): Promise<number> => {
  let factor = 1;

  await streamAllLines(files, filePath, (line) => {
    if (line.includes("<CadHeader ")) {
      const units = attr(line, "units")?.toUpperCase();
      if (units && units in UNIT_TO_MICRON) {
        factor = UNIT_TO_MICRON[units];
      }
      return false;
    }
  });

  return factor;
};

export const extractMicronFactorFromLines = (lines: string[]): number => {
  let factor = 1;
  scanLines(lines, (line) => {
    if (line.includes("<CadHeader ")) {
      const units = attr(line, "units")?.toUpperCase();
      if (units && units in UNIT_TO_MICRON) {
        factor = UNIT_TO_MICRON[units];
      }
      return false;
    }
  });
  return factor;
};

// =============================================================================
// LineDesc Dictionary
// =============================================================================

export const buildLineDescDict = async (
  files: FileReader,
  filePath: string
): Promise<Map<string, number>> => {
  const dict = new Map<string, number>();
  let currentId: string | undefined;

  await streamAllLines(files, filePath, (line) => {
    if (line.includes("<EntryLineDesc ")) {
      currentId = attr(line, "id");
    }
    if (line.includes("<LineDesc ") && currentId) {
      const width = numAttr(line, "lineWidth");
      if (width !== undefined) {
        dict.set(currentId, width);
      }
      currentId = undefined;
    }
    if (line.includes("</Content>")) {
      return false;
    }
  });

  return dict;
};

// =============================================================================
// Net Accumulator (used by get-pcb-net)
// =============================================================================

export interface RawVia {
  x: number;
  y: number;
  diameter: number;
  layer: string;
}

/**
 * Raw per-trace routing geometry collected during scanning. Same shape as the
 * response `RoutingSegment`; only populated when detail="full" is requested.
 */
export type RawSegment = RoutingSegment;

export interface NetAccumulator {
  pins: NetPin[];
  pinsSeen: Set<string>;
  phyNetLayers: Set<string>;
  routeMap: Map<string, { widths: Set<number>; segments: number; traceLength: number }>;
  vias: RawVia[];
  segments: RawSegment[];
}

export const makeAccumulator = (): NetAccumulator => ({
  pins: [],
  pinsSeen: new Set(),
  phyNetLayers: new Set(),
  routeMap: new Map(),
  vias: [],
  segments: [],
});

export const addPin = (acc: NetAccumulator, refdes: string, pin: string): void => {
  const key = `${refdes}.${pin}`;
  if (!acc.pinsSeen.has(key)) {
    acc.pinsSeen.add(key);
    acc.pins.push({ refdes, pin });
  }
};

export const groupPinsByRefdes = (pins: NetPin[]): Record<string, string[]> => {
  const grouped = new Map<string, string[]>();
  for (const { refdes, pin } of pins) {
    if (!grouped.has(refdes)) {
      grouped.set(refdes, []);
    }
    grouped.get(refdes)!.push(pin);
  }

  const result: Record<string, string[]> = {};
  const sortedRefdes = [...grouped.keys()].sort((a, b) => a.localeCompare(b));
  for (const refdes of sortedRefdes) {
    result[refdes] = grouped.get(refdes)!.sort((a, b) => a.localeCompare(b));
  }

  return result;
};
