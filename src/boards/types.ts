/**
 * Result types of the board tools, and the IPC-2581 structures they read.
 *
 * IPC-2581 is an industry-standard XML format for PCB layout data. Key sections:
 * - Content: Dictionaries (line descriptors, pad shapes, colors)
 * - LogisticHeader: File metadata
 * - Bom: Bill of materials
 * - Ecad/CadData: Layer definitions, padstack definitions, package/footprint definitions
 * - Component (under Step): Component placement (x/y, rotation, layer)
 * - PhyNet: Physical net connectivity (pin connections)
 * - LayerFeature: Routing data (traces, vias, copper pours)
 */

/**
 * Layer information from IPC-2581 stackup.
 */
export interface LayerInfo {
  name: string;
  side?: string;
  layerFunction?: string;
}

/**
 * Section size info for design overview.
 */
export interface SectionInfo {
  name: string;
  lineCount: number;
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
 * Result from get_design_overview tool.
 */
export interface DesignOverview {
  fileName: string;
  fileSizeBytes: number;
  /** XML line count; absent for an Allegro .brd */
  totalLines?: number;
  units: string;
  ipc2581Revision?: string;
  /** Allegro release that wrote a .brd file, e.g. "17.2" */
  allegroVersion?: string;
  /** Altium release that last saved a .PcbDoc, e.g. "Release 23.6" */
  altiumVersion?: string;
  stepName?: string;
  layers: LayerInfo[];
  componentCount: number;
  netCount: number;
  /** Allegro .brd only: artwork films and the CLASS/SUBCLASS layers each plots */
  films?: Array<{ name: string; layers: string[] }>;
  /** Allegro .brd only: named design-level properties */
  properties?: Record<string, string>;
  /** Allegro .brd only: every CLASS/SUBCLASS layer holding drawn items, with their count */
  drawingLayers?: Array<{ name: string; itemCount: number }>;
  /** Board outline, when the file has one */
  outline?: BoardOutline;
  /** XML top-level sections by size; absent for an Allegro .brd */
  sections?: SectionInfo[];
}

/**
 * Component placement information.
 */
export interface ComponentInfo {
  refdes: string;
  packageRef: string;
  x: number;
  y: number;
  rotation: number;
  layer: string;
  mountType?: string;
}

/**
 * Parsed package/footprint information from Cadence naming conventions.
 */
export interface ParsedPackage {
  packageFamily: string;
  /**
   * Pin/pad count. Optional because the package name alone is not an authoritative
   * source: for chip passives (RES/CAP/IND/INDP) and packages like SOT/CAPAE the
   * trailing digits are an imperial case-size or JEDEC code, not a pin count. When
   * present here it is the authoritative count derived from pad/net geometry, or a
   * trusted name-derived count for families where the name genuinely encodes it.
   */
  pinCount?: number;
  bodySize_mm?: { width: number; height: number };
  pitch_mm?: number;
  ballHeight_mm?: number;
  ubmDiameter_mm?: number;
}

/**
 * Unique pad shape definition, referenced by index from pad rows.
 */
export interface PadShape {
  /** "polygon" pads are reported by their bounding box (width/height). */
  shape: "rect" | "circle" | "oval" | "polygon";
  width: number;
  height: number;
}

/**
 * Columnar pad data: column headers + rows of [pin, x, y, shapeIndex].
 */
export type PadRow = [pin: string, x: number, y: number, shapeIndex: number];

/**
 * Columnar net data: rows of [netName, pins, pinCount].
 */
export type NetRow = [netName: string, pins: string[], pinCount: number];

/**
 * Result from query_board_component tool (single component).
 */
export interface ComponentResult {
  refdes: string;
  units: string;
  packageRef: string;
  parsed?: ParsedPackage;
  x: number;
  y: number;
  rotation: number;
  layer: string;
  mountType?: string;
  description?: string;
  characteristics: Record<string, string>;
  netColumns: ["netName", "pins", "pinCount"];
  netRows: NetRow[];
  /** Total number of pads in the land pattern (present whenever pad geometry resolved). */
  padCount?: number;
  padShapes?: PadShape[];
  /** Per-pin pad coordinates. Only included when detail="full" is requested. */
  padColumns?: ["pin", "x", "y", "shapeIndex"];
  padRows?: PadRow[];
  /** Allegro .brd only: padstack names the pads use (query_board_footprint describes them) */
  padstacks?: string[];
  /** Allegro .brd only: each pin's logical name and gate (slot), sorted by pin */
  pinFunctionColumns?: ["pin", "pinName", "gate"];
  pinFunctions?: Array<[string, string, string]>;
  /** True when a detail array was capped to stay within the response budget. */
  truncated?: boolean;
}

/**
 * Pin connection point on a net.
 */
export interface NetPin {
  refdes: string;
  pin: string;
}

/**
 * Routing segment info for a net.
 */
export interface NetRouteInfo {
  layerName: string;
  // Distinct conductor widths (microns) referenced by the traces on this layer.
  // It reflects every width descriptor the layer's conductors carry; in the rare
  // case a single trace carries both an inline width and a width reference, both
  // appear here even though only one is the trace's effective width (see each
  // trace's exact width in `segments[].width` with detail="full").
  traceWidths: number[];
  // Number of conductor-bearing <Set> elements on the layer (centerline traces
  // and/or poured shapes); a Set with multiple shapes counts once.
  segmentCount: number;
  // Sum of straight-span lengths in microns. Curved (arc) spans are not added,
  // so this undercounts traces that contain arcs; treat it as a lower bound on
  // such nets.
  traceLength: number;
  // Allegro .brd only: copper shapes (pours, planes, fills, teardrops) on the layer and their
  // copper area in square millimetres, voids excluded.
  shapeCount?: number;
  shapeArea?: number;
}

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
 * A single centerline routing trace: one <Polyline> or <Line> conductor
 * primitive. `width` is in microns (0 when no LineDesc resolved); `points` are
 * the trace vertices in microns (>=2). `arcs` is present only when the trace
 * contains curved (<PolyStepCurve>) vertices. Poured copper (<Contour>) has no
 * centerline and is NOT represented here.
 */
export interface RoutingSegment {
  layer: string;
  width: number;
  points: [number, number][];
  arcs?: RoutingArc[];
}

/**
 * Unique via drill type. Internal only: used while deduplicating drill types to
 * build `viaCounts` and the `viaRows` drillIndex; it is not part of any response.
 */
export interface ViaDrill {
  diameter: number;
  layer: string;
}

/**
 * Via rollup by drill type + layer: a compact count returned by default in place
 * of the full per-via coordinate array.
 */
export interface ViaCount {
  diameter: number;
  layer: string;
  padstack?: string; // .brd only: the vias' padstack, whose pads query_board_footprint gives
  count: number;
}

/**
 * Columnar via data: rows of [x, y, drillIndex].
 */
export type ViaRow = [x: number, y: number, drillIndex: number];

/**
 * Per-net result from query_net tool.
 */
export interface QueryNetResult {
  netName: string;
  /** Total number of connected pins on the net (independent of any pins-map cap). */
  pinCount: number;
  pins: Record<string, string[]>;
  routing?: NetRouteInfo[];
  /**
   * Compact via rollup (count per drill type + layer), returned by default. In
   * detail="full" mode, viaRows[].drillIndex references this array by position.
   */
  viaCounts?: ViaCount[];
  /** Per-via coordinates. Only included when detail="full" is requested. */
  viaColumns?: ["x", "y", "drillIndex"];
  viaRows?: ViaRow[];
  /**
   * Per-trace centerline routing geometry, one entry per <Polyline>/<Line>
   * conductor primitive. Only included when detail="full"; capped (and the
   * result flagged `truncated`) to stay within the response budget.
   *
   * NOTE: `segments.length` is per-primitive and intentionally does NOT equal
   * `totalSegments` / `routing[].segmentCount`, which are Set-level (a <Set>
   * with multiple shapes counts once, and poured shapes count too). Poured
   * copper has no centerline and is absent from `segments` entirely; rely on
   * the `routing[]` rollup for poured-net presence.
   */
  segments?: RoutingSegment[];
  totalSegments?: number;
  totalVias?: number;
  totalTraceLength?: number;
  layersUsed: string[];
  /** Allegro .brd only: the net's named properties (voltage, constraint sets, ...) */
  properties?: Record<string, string>;
  /** Allegro .brd only: pin pairs the routing does not connect yet (ratsnest), and their pairs with detail="full" */
  unroutedCount?: number;
  unrouted?: Array<[string, string]>;
  /**
   * True when data was truncated to stay within the response budget: either the
   * detail="full" viaRows array or the connected-pin list (capped before being
   * grouped into `pins`). totalVias / pinCount still report the true totals.
   */
  truncated?: boolean;
}

/**
 * Result from query_net tool (multi-match wrapper).
 */
export interface QueryNetsResult {
  pattern: string;
  units: string;
  matches: QueryNetResult[];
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
  /** The stackup of a Design object, as parsed. get_board_constraints leaves it out; get_board_stackup reports it. */
  crossSection?: CrossSection;
  /** Object kind of a nested child (Constraint Manager XML `<c K>` containers) */
  kind?: string;
  /** Nested objects, e.g. the match groups and pin pairs inside an ElectricalCSet */
  children?: ConstraintObject[];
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
 * Overview result from query_constraints (no section specified).
 */
export interface ConstraintsOverviewResult {
  fileName: string;
  fileSizeBytes: number;
  /** Allegro release that wrote a .brd file, e.g. "17.2" */
  allegroVersion?: string;
  /** Why a .brd's binary (Brd*) sections are missing, e.g. an Allegro version not decoded */
  note?: string;
  /** source: where a .brd section was read; units: of its lengths */
  sections: Array<{ name: string; objectCount: number; source?: string; units?: string }>;
}

/**
 * Section query result from query_constraints.
 */
export interface ConstraintsSectionResult {
  fileName: string;
  section: string;
  source?: string;
  units?: string;
  objects: ConstraintObject[];
}

/**
 * One board file list_boards found. `design` names the project file that lists
 * the board (an Altium .PrjPcb or a KiCad .kicad_pro), when one does.
 */
export interface BoardEntry {
  name: string;
  path: string;
  format: "IPC-2581" | "Cadence Allegro" | "Altium PcbDoc" | "KiCad";
  design?: string;
}

/** Result of list_boards: the directory searched and the boards in it. */
export interface ListBoardsResult {
  root: string;
  boards: BoardEntry[];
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

/** Result of get_board_stackup: the board's layers from top to bottom. */
export interface BoardStackupResult {
  fileName: string;
  /** Allegro release that wrote a .brd */
  allegroVersion?: string;
  /** IPC-2581 revision of an .xml */
  ipc2581Revision?: string;
  units: "MICRON";
  layers: StackupLayer[];
  /** The board's total thickness in microns: stated by the file, or the sum of every layer's */
  totalThickness?: number;
}
