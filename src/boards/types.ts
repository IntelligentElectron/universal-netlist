/**
 * Types the board readers and the board listing share.
 */

import type { BoardFileFormat } from "./discovery.js";

/**
 * A curved vertex within a routing trace (IPC-2581 <PolyStepCurve>). `index` is
 * the position in the trace's `points` array that this arc terminates at; the
 * arc sweeps from the previous vertex to `points[index]` around (centerX,
 * centerY). `index` is always >= 1: a trace always opens with a straight
 * starting vertex, so a curve can never be the first point. All coordinates are
 * microns.
 */
export interface RoutingArc {
  index: number;
  centerX: number;
  centerY: number;
  clockwise: boolean;
}

/**
 * An outline contour: vertices in microns, the first repeated last when it is closed. `arcs`
 * (same form as a routing trace's) mark the vertices reached along an arc.
 */
export interface OutlineContour {
  points: [number, number][];
  arcs?: RoutingArc[];
  /** false when the drawing leaves a gap, e.g. where a footprint draws part of the edge */
  closed?: false;
}

/**
 * Board outline: the board edge's extent in microns, arcs included, and its contours: the board
 * edge first, then any other closed shapes on the outline layer (cutouts, panel rails).
 */
export interface BoardOutline {
  width: number;
  height: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  contours: OutlineContour[];
}

/**
 * Stackup cross-section layer (nested inside Design section objects).
 */
export interface CrossSectionLayer {
  type: string; // Conductor, Dielectric, Mask, Surface
  attributes: Record<string, string>;
}

/**
 * Cross-section data from a Design section object.
 */
export interface CrossSection {
  primaryStackup?: string;
  topIndex?: number;
  bottomIndex?: number;
  layers: CrossSectionLayer[];
}

/**
 * Generic constraint object. Attribute names (MIN_LINE_WIDTH, LINE_TO_LINE,
 * etc.) carry domain semantics that the LLM interprets directly.
 */
export interface ConstraintObject {
  name: string;
  attributes: Record<string, { value: string; generic?: string }>;
  references: Array<{ kind: string; name: string }>;
  members: Array<{ kind: string; name: string }>;
  /** The stackup of a Design object, as parsed. The board's stack is read from it. */
  crossSection?: CrossSection;
  /** Object kind of a nested child (Constraint Manager XML `<c K>` containers) */
  kind?: string;
  /** Nested objects, e.g. the match groups and pin pairs inside an ElectricalCSet */
  children?: ConstraintObject[];
}

/**
 * One board file list_boards found. `design` names the project file that lists
 * the board (an Altium .PrjPcb or a KiCad .kicad_pro), when one does.
 */
export interface BoardEntry {
  name: string;
  path: string;
  format: BoardFileFormat;
  design?: string;
}

/** Result of list_boards: the directory searched and the boards in it. */
export interface ListBoardsResult {
  root: string;
  boards: BoardEntry[];
  /** Which entries this page shows, when the list is cut. */
  notes?: string[];
  /** The offset of the next page, when there is one. */
  nextOffset?: number;
}

/**
 * One layer of a board's stackup. Lengths are in microns. Each optional field
 * is present only where the file states it.
 */
export interface StackupLayer {
  name: string;
  /** conductor, plane, dielectric, mask, paste, silkscreen, surface, surface finish, or the file's own word */
  type: string;
  thickness?: number;
  material?: string;
  dielectricConstant?: number;
  lossTangent?: number;
  /** Copper weight as the file states it, e.g. "1 oz" */
  copperWeight?: string;
  /** Anything else the file gives for the layer, named as the file names it */
  attributes?: Record<string, string>;
}
