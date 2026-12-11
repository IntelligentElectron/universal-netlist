/**
 * The in-memory board model every board reader fills: copper layers, placed
 * components with their pads, nets with their tracks, vias and shapes, drawn
 * items, footprint and padstack definitions, and DRC markers. The board tools
 * read only this model, so a new format needs only a reader that produces it.
 * Lengths are in microns, rounded; angles in degrees counterclockwise.
 */

import type { BoardOutline, OutlineContour, RoutingArc } from "./types.js";

export interface BoardPad {
  pin: string;
  x: number;
  y: number;
  shape: "rect" | "circle" | "oval" | "polygon";
  width: number;
  height: number;
  drill: number; // 0 for a surface-mount pad
  net: string;
  padstack?: string;
  pinName?: string; // the logical pin's name, e.g. VDD or PA3
  gate?: string; // the gate (slot) the pin belongs to
}

/** One pad figure of a padstack, in the padstack's own frame. Lengths in microns. */
export interface BoardPadFigure {
  shape: string; // circle, square, rectangle, oblong, octagon, rounded-rectangle, chamfered-rectangle, donut, custom, flash
  width: number;
  height: number;
  offsetX?: number;
  offsetY?: number;
  radius?: number; // corner radius, chamfer, or a donut's inner diameter
  corners?: number; // rounded or chamfered corners: bit 0 lower left, 1 lower right, 2 upper right, 3 upper left
  outline?: OutlineContour[]; // custom and flash figures
}

export interface BoardPadstack {
  name: string;
  drill: number; // 0 for no hole; a slot's smaller side
  slot?: { width: number; height: number };
  plated?: boolean;
  type: "smd" | "through" | "blind/buried" | "mechanical";
  layers: Array<{
    layer: string;
    pad?: BoardPadFigure;
    antipad?: BoardPadFigure;
    thermal?: BoardPadFigure;
  }>;
  soldermaskTop?: BoardPadFigure;
  soldermaskBottom?: BoardPadFigure;
  pastemaskTop?: BoardPadFigure;
  pastemaskBottom?: BoardPadFigure;
  /** The figure on Allegro's FILMMASKTOP layer, which some boards plot as their paste film. */
  filmmaskTop?: BoardPadFigure;
  drillSymbol?: { figure: number; width: number; height: number; text?: string };
  properties?: Record<string, string>;
  /** Its pads are kept on a layer that leaves out unconnected pads. */
  unconnectedPads?: true;
}

export interface BoardFootprint {
  name: string;
  kind: number; // 1 package, 2 mechanical, 3 format, 4 shape, 7 flash (2 to 7 unconfirmed)
  refdes: string[]; // placed components using it
  placements: number; // placed instances, with or without a refdes
  pins: Array<{ number: string; x: number; y: number; rotation: number; padstack?: string }>;
  extent?: { minX: number; minY: number; maxX: number; maxY: number };
  items: BoardItem[]; // its template drawing, in its own frame
  properties?: Record<string, string>;
}

export interface BoardComponent {
  refdes: string;
  packageRef: string;
  deviceType?: string;
  value?: string;
  properties?: Record<string, string>; // the part's, the component's and the placed symbol's
  x: number;
  y: number;
  rotation: number; // degrees counterclockwise, as seen from the component's side
  layer: string; // top or bottom copper layer name
  mirrored?: true; // placed face down: its footprint is mirrored left to right before it is turned
  pads: BoardPad[];
}

export interface BoardTrack {
  id: number; // key of the 0x05 track block; one block can yield several contiguous runs
  layer: string;
  width: number;
  points: [number, number][];
  arcs: RoutingArc[];
  length: number; // straight spans only, like the IPC-2581 reader
}

export interface BoardVia {
  x: number;
  y: number;
  drill: number;
  span: string; // DRILL_<first>-<last>, 1-based copper layers, as IPC-2581 exports name them
  padstack?: string; // its padstack's name; query_board_footprint gives the pads
}

export interface BoardNet {
  name: string;
  pins: Array<{ refdes: string; pin: string }>;
  tracks: BoardTrack[];
  vias: BoardVia[];
  shapes: BoardItem[]; // copper shapes and filled rectangles (pours, planes, fills, teardrops)
  properties?: Record<string, string>;
  unrouted?: Array<[string, string]>; // pin pairs (REFDES.PIN) the routing does not connect yet
}

export interface BoardDrcMarker {
  check: string; // the DRC check's Constraint Manager name, or its code
  layer?: string;
  x: number;
  y: number;
  x2?: number; // a second point, when it differs
  y2?: number;
  constraintSet?: string;
  objects: string[]; // the objects in conflict, e.g. "U5.A3", "via on GND", "track on CLK (TOP)"
}

/** A drawn item on a layer: a line, a rectangle, a shape or a text. Lengths in microns. */
export interface BoardItem {
  kind: "line" | "rectangle" | "shape" | "text";
  layer: string; // CLASS/SUBCLASS, e.g. BOARD GEOMETRY/SILKSCREEN_TOP or ETCH/TOP
  refdes?: string; // the component that draws it
  net?: string; // copper only
  filled?: boolean;
  width?: number; // stroke width of a line or unfilled outline
  contours?: OutlineContour[]; // outline first, then the voids of a shape
  area?: number; // square millimetres, voids excluded; filled items only
  text?: string;
  x?: number; // text anchor
  y?: number;
  rotation?: number; // degrees counterclockwise
  height?: number; // character height
  charWidth?: number; // character width
  spacing?: number; // gap between characters
  lineWidth?: number; // stroke width when plotted
  hatch?: Array<OutlineContour & { width: number }>; // the hatch lines of a shape that is not solid
  mirrored?: boolean;
  justify?: "left" | "center" | "right";
}

export interface BoardLayout {
  /** `unconnectedPads: false` on a layer that leaves out the pads nothing connects. */
  copperLayers: Array<{
    name: string;
    plane: boolean;
    unconnectedPads?: false;
    /** Drawn in the negative: its figures are copper removed. */
    negative?: true;
  }>;
  /** Allegro: the whole conductor list, which on some boards also names the dielectrics between. */
  etchList?: Array<{ name: string; plane: boolean; copper: boolean }>;
  /** Every layer class with its subclasses, user ones first, as CLASS/SUBCLASS names. */
  layers: Array<{ class: string; subclasses: string[] }>;
  components: BoardComponent[];
  /** Allegro: the pads of placed symbols that have no reference designator, in board coordinates. */
  loosePads?: Array<{
    x: number;
    y: number;
    rotation: number;
    net: string;
    mirrored: boolean;
    padstack?: string;
  }>;
  nets: BoardNet[];
  /** Board-level and component graphics, text and non-copper shapes, in file order. */
  items: BoardItem[];
  footprints: BoardFootprint[];
  padstacks: BoardPadstack[];
  /** DRC markers left in the board by Allegro's last DRC run, and each check's on/off state */
  drc: { markers: BoardDrcMarker[]; checks: Record<string, "on" | "off" | "batch"> };
  /** Artwork films and the CLASS/SUBCLASS layers each plots */
  films: Array<{ name: string; layers: string[]; keepsUnconnectedPads: boolean }>;
  /** Design-level properties */
  properties?: Record<string, string>;
  outline?: BoardOutline;
}
