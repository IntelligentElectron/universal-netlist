/**
 * An Altium .PcbDoc as a Universal Board document: the layers, the outline, the placed
 * components with their footprints and padstacks, the nets with their pins, the copper and
 * the drawings. Lengths are micrometres, exact to the file's units, relative to the board
 * origin. docs/altium-pcbdoc-format.md is the authority for every key and offset read.
 */

import {
  componentName,
  footprintName,
  keepoutLayerName,
  mirroredPadstackName,
  OUTLINE_LAYER,
  uniqueName,
  dielectricName,
  unnamedPadstackName,
} from "../naming.js";
import { clean } from "../placement.js";
import { planeCopper } from "../plane.js";
import type { OutlineContour } from "../types.js";
import type {
  BoardDrawings,
  BoardFootprint,
  BoardLayer,
  BoardNetCopper,
  BoardPad,
  BoardPadstack,
  BoardPoint,
  UniversalBoard,
} from "../universal-board.js";
import {
  readArcs,
  readFills,
  readPads,
  readRegions,
  laterMechanical,
  readTexts,
  readTracks,
  readVias,
  type Arc,
  type Fill,
  type Head,
  type Pad,
  type PlaneConnection,
  type PadFigure,
  type Region,
  type RegionVertex,
  type Text,
  type Track,
} from "./primitives.js";
import { strokeText } from "./glyphs.js";
import { readRules } from "./rules.js";
import { readStream, readTextRecords, type PcbDoc, type TextRecord } from "./pcbdoc.js";

/** A number as a text record writes it; the decimal separator can be a comma. */
export const textNumber = (text: string | undefined): number =>
  text === undefined ? NaN : Number.parseFloat(text.replace(",", "."));

/** A length written in mils (`3236.2205mil`), in microns. NaN when absent. */
export const milText = (text: string | undefined): number => textNumber(text) * 25.4;

/** The layer numbers of the copper stack and around it. */
export const LAYER = {
  top: 1,
  bottom: 32,
  topOverlay: 33,
  bottomOverlay: 34,
  topPaste: 35,
  bottomPaste: 36,
  topSolder: 37,
  bottomSolder: 38,
  firstPlane: 39,
  lastPlane: 54,
  drillGuide: 55,
  firstMechanical: 57,
  lastMechanical: 72,
  drillDrawing: 73,
  multiLayer: 74,
} as const;

export const isPlaneLayer = (n: number): boolean => n >= LAYER.firstPlane && n <= LAYER.lastPlane;
const isMechanical = (n: number): boolean =>
  (n >= LAYER.firstMechanical && n <= LAYER.lastMechanical) ||
  (n > laterMechanical(16) && !isDielectric(n));

/** Altium's own English name of a layer number, for a layer the board record does not name. */
const standardLayerName = (n: number): string | undefined => {
  if (n === LAYER.top) return "Top Layer";
  if (n === LAYER.bottom) return "Bottom Layer";
  if (n > LAYER.top && n < LAYER.bottom) return `Mid-Layer ${n - 1}`;
  if (isPlaneLayer(n)) return `Internal Plane ${n - LAYER.firstPlane + 1}`;
  if (isDielectric(n)) return undefined;
  if (n > laterMechanical(16)) return `Mechanical ${n - laterMechanical(0)}`;
  if (isMechanical(n)) return `Mechanical ${n - LAYER.firstMechanical + 1}`;
  return (
    {
      33: "Top Overlay",
      34: "Bottom Overlay",
      35: "Top Paste",
      36: "Bottom Paste",
      37: "Top Solder",
      38: "Bottom Solder",
      55: "Drill Guide",
      56: "Keep-Out Layer",
      73: "Drill Drawing",
      74: "Multi-Layer",
    } as Record<number, string>
  )[n];
};

/**
 * The board's layers: the copper stack from top to bottom, and the display name
 * of every layer number. A board that gives two layers one name gets `(2)` after the
 * later one, so each name is one layer.
 */
export interface PcbDocLayers {
  /** Layer numbers of the copper stack, top to bottom. */
  readonly stack: readonly number[];
  readonly name: (layer: number) => string;
  /** The layers in use, stack first: number and display name. */
  readonly named: ReadonlyArray<readonly [number, string]>;
  /** The name of every layer the board record names, in use or not. */
  readonly names: readonly string[];
  /** Thickness, material and dielectric values of the layers the board states them for. */
  readonly physical: ReadonlyMap<number, Physical>;
  /** The mechanical layers the board pairs, each with its counterpart on the other side. */
  readonly pairs: ReadonlyMap<number, number>;
}

type Physical = Pick<
  BoardLayer,
  "thickness" | "material" | "dielectricConstant" | "lossTangent" | "dielectricType"
>;

/** `DIELTYPE`: 1 a core, 2 a prepreg. 0 states no type, and 3 is a mask. */
const DIELECTRIC_TYPES: Record<string, Physical["dielectricType"]> = { 1: "core", 2: "prepreg" };

/** The number this reader gives the k-th dielectric of the stack, which has no layer number. */
const dielectricLayer = (k: number): number => 2000 + k;
const isDielectric = (n: number): boolean => n >= dielectricLayer(0);

/**
 * The layer a stack entry's id names: `0x0100` a signal layer (`0xFFFF` the bottom), `0x0101`
 * an internal plane, `0x0103` an overlay (6, 7), paste (8, 9) or solder layer (10, 11).
 */
const layerOfId = (id: number): number | undefined => {
  const [kind, n] = [id >>> 16, id & 0xffff];
  if (kind === 0x0100) return n === 0xffff ? LAYER.bottom : n;
  if (kind === 0x0101) return LAYER.firstPlane + n - 1;
  if (kind === 0x0103 && n >= 6 && n <= 11) return LAYER.topOverlay + n - 6;
  return undefined;
};

/** The thickness of a copper layer under a key prefix. */
const copperOf = (board: TextRecord, prefix: string): Physical => {
  const thickness = clean(milText(board[`${prefix}COPTHICK`]));
  return thickness >= 0 ? { thickness } : {};
};

/** The values of a dielectric or a mask under a key prefix. */
const dielectricOf = (board: TextRecord, prefix: string, word = "DIEL"): Physical => {
  const thickness = clean(milText(board[`${prefix}${word}HEIGHT`]));
  const [constant, loss] = [
    textNumber(board[`${prefix}${word}CONST`]),
    textNumber(board[`${prefix}DIELLOSSTANGENT`]),
  ];
  const material = board[`${prefix}${word}MATERIAL`]?.trim();
  const type = DIELECTRIC_TYPES[board[`${prefix}${word}TYPE`] ?? ""];
  return {
    ...(thickness >= 0 ? { thickness } : {}),
    ...(material ? { material } : {}),
    ...(constant > 0 ? { dielectricConstant: constant } : {}),
    ...(loss >= 0 ? { lossTangent: loss } : {}),
    ...(type ? { dielectricType: type } : {}),
  };
};

/**
 * The layer a text record names by a token (`TOP`, `MID3`, `MECHANICAL13`), as a
 * layer number. Undefined for a token the specification does not list.
 */
export const layerOfToken = (token: string | undefined): number | undefined => {
  // a value that ends a line of the board record keeps the line break
  const [, word, digits] = /^([A-Z]+?)(\d*)$/.exec(token?.trim() ?? "") ?? [];
  const n = Number(digits);
  if (word === "MID" && n >= 1 && n <= 30) return LAYER.top + n;
  if (word === "PLANE" && n >= 1 && n <= 16) return LAYER.firstPlane + n - 1;
  if (word === "MECHANICAL" && n >= 1 && n <= 16) return LAYER.firstMechanical + n - 1;
  if (word === "MECHANICAL" && n > 16) return laterMechanical(n);
  if (digits) return undefined;
  return (
    {
      TOP: LAYER.top,
      BOTTOM: LAYER.bottom,
      TOPOVERLAY: LAYER.topOverlay,
      BOTTOMOVERLAY: LAYER.bottomOverlay,
      TOPPASTE: LAYER.topPaste,
      BOTTOMPASTE: LAYER.bottomPaste,
      TOPSOLDER: LAYER.topSolder,
      BOTTOMSOLDER: LAYER.bottomSolder,
      DRILLGUIDE: LAYER.drillGuide,
      DRILLDRAWING: LAYER.drillDrawing,
      MULTILAYER: LAYER.multiLayer,
    } as Record<string, number>
  )[word];
};

export const readLayers = (board: TextRecord): PcbDocLayers => {
  // The stack is a chain from the top layer through each LAYERnNEXT to the bottom layer.
  // A signal or plane layer outside the chain holds nothing and is left out.
  const stack: number[] = [];
  for (
    let n: number = LAYER.top;
    n > 0 && !stack.includes(n) && board[`LAYER${n}NAME`] !== undefined;
    n = Number(board[`LAYER${n}NEXT`])
  )
    stack.push(n);

  // Multi-Layer is every copper layer at once and is no layer of its own.
  // A mechanical layer past 16 is described by a `LAYERV7_k` group: its id, name and switch.
  const later = new Map<number, number>();
  for (let k = 0; board[`LAYERV7_${k}LAYERID`] !== undefined; k++) {
    const id = Number(board[`LAYERV7_${k}LAYERID`]);
    if (id >>> 16 === 0x0102 && (id & 0xffff) > 16) later.set(laterMechanical(id & 0xffff), k);
  }
  const key = (n: number, word: string) =>
    later.has(n) ? `LAYERV7_${later.get(n)}${word}` : `LAYER${n}${word}`;
  const others: number[] = [];
  for (let n = LAYER.bottom + 1; n < LAYER.multiLayer; n++) {
    // the later mechanical layers follow mechanical 16
    if (n === LAYER.drillDrawing) others.push(...[...later.keys()].sort((x, y) => x - y));
    if (!isPlaneLayer(n)) others.push(n);
  }
  const enabled = (n: number) => !isMechanical(n) || board[key(n, "MECHENABLED")] === "TRUE";
  // The board's stackup, top to bottom, with the values of each layer.
  const physical = new Map<number, Physical>();
  const dielectrics = new Map<number, string>();
  const placed: number[] = [];
  if (board.V9_STACK_LAYER0_LAYERID !== undefined) {
    // `V9_STACK_LAYERk` lists every layer of the stack in order: masks, copper and dielectrics.
    for (let k = 0; board[`V9_STACK_LAYER${k}_LAYERID`] !== undefined; k++) {
      const prefix = `V9_STACK_LAYER${k}_`;
      const id = Number(board[`${prefix}LAYERID`]);
      const n = id >>> 16 === 0x0104 ? dielectricLayer(dielectrics.size + 1) : layerOfId(id);
      if (
        n === undefined ||
        placed.includes(n) ||
        (layerType(n) === "copper" && !stack.includes(n))
      )
        continue;
      if (isDielectric(n)) dielectrics.set(n, board[`${prefix}NAME`] ?? "");
      placed.push(n);
      physical.set(n, { ...copperOf(board, prefix), ...dielectricOf(board, prefix) });
    }
  } else {
    // An older board states, with each copper layer, the dielectric under it, and the two masks.
    stack.forEach((n, i) => {
      placed.push(n);
      physical.set(n, copperOf(board, `LAYER${n}`));
      if (i === stack.length - 1) return;
      const under = dielectricLayer(i + 1);
      dielectrics.set(under, "");
      placed.push(under);
      physical.set(under, dielectricOf(board, `LAYER${n}`));
    });
    // a mask the board states (type 3) lies outside the copper of its side
    if (board.TOPTYPE === "3") {
      placed.unshift(LAYER.topSolder);
      physical.set(LAYER.topSolder, dielectricOf(board, "TOP", ""));
    }
    if (board.BOTTOMTYPE === "3") {
      placed.push(LAYER.bottomSolder);
      physical.set(LAYER.bottomSolder, dielectricOf(board, "BOTTOM", ""));
    }
  }
  // every copper layer of the chain is in the stackup, whatever the list says
  const stacked = stack.every((n) => placed.includes(n)) ? placed : stack;
  const rest = others.filter((n) => !stacked.includes(n));
  // A mechanical layer that is switched off is named last, so a name it shares stays with the layer in use.
  const order = [...stacked, ...rest.filter(enabled), ...rest.filter((n) => !enabled(n))];
  const names = new Map<number, string>();
  const taken = new Set<string>();
  for (const n of order) {
    const stated = isDielectric(n)
      ? dielectrics.get(n) || dielectricName(n - dielectricLayer(0))
      : board[key(n, "NAME")];
    const name = uniqueName(stated || standardLayerName(n) || `Layer ${n}`, taken);
    names.set(n, name);
    taken.add(name);
  }
  // `MECHPAIRnL1` and `MECHPAIRnL2` name the two mechanical layers of a pair.
  const pairs = new Map<number, number>();
  for (let k = 0; board[`MECHPAIR${k}L1`] !== undefined; k++) {
    const [one, two] = [
      layerOfToken(board[`MECHPAIR${k}L1`]),
      layerOfToken(board[`MECHPAIR${k}L2`]),
    ];
    if (one === undefined || two === undefined || one === two) continue;
    pairs.set(one, two).set(two, one);
  }
  return {
    stack,
    pairs,
    physical,
    name: (layer) => names.get(layer) ?? standardLayerName(layer) ?? `Layer ${layer}`,
    named: order.filter(enabled).map((n) => [n, names.get(n)!] as const),
    names: [...names.values()],
  };
};

const layerType = (n: number): BoardLayer["type"] => {
  if (n <= LAYER.bottom || isPlaneLayer(n)) return "copper";
  if (n === LAYER.topOverlay || n === LAYER.bottomOverlay) return "silkscreen";
  if (n === LAYER.topPaste || n === LAYER.bottomPaste) return "paste";
  if (n === LAYER.topSolder || n === LAYER.bottomSolder) return "soldermask";
  if (isDielectric(n)) return "dielectric";
  return "drawing";
};

/**
 * The layer a mirrored footprint lands on: the copper layer as far from the other side,
 * and the other side's overlay, paste and mask. Undefined for a layer with no counterpart.
 */
const oppositeLayer = (layers: PcbDocLayers, n: number): number | undefined => {
  const k = layers.stack.indexOf(n);
  if (k >= 0) return layers.stack[layers.stack.length - 1 - k];
  if (n >= LAYER.topOverlay && n <= LAYER.bottomSolder) return ((n - 1) ^ 1) + 1;
  return layers.pairs.get(n);
};

/**
 * The layers of the document: the copper stack top to bottom, then the other layers in
 * use, then the layers that are switched off and still hold something (`held`).
 */
const documentLayers = (layers: PcbDocLayers, held: ReadonlySet<number>): BoardLayer[] => {
  const listed = new Set(layers.named.map(([n]) => n));
  const extra = [...held].filter((n) => !listed.has(n)).sort((x, y) => x - y);
  return [...layers.named.map(([n]) => n), ...extra].map((n) => {
    const other = oppositeLayer(layers, n);
    return {
      name: layers.name(n),
      type: layerType(n),
      ...layers.physical.get(n),
      // a plane is drawn in the negative: what is drawn on it is copper removed
      ...(isPlaneLayer(n) ? { plane: true as const, negative: true as const } : {}),
      ...(other !== undefined && other !== n ? { opposite: layers.name(other) } : {}),
    };
  });
};

/**
 * A vertex list as Board6 and Polygons6 write it: `KINDn`, `VXn`, `VYn`, and for
 * an arc vertex (`KINDn=1`) the centre `CXn`, `CYn` and the angles `SAn`, `EAn`
 * that bound the arc counterclockwise. The arc runs from vertex n to vertex n+1.
 */
export const readVertices = (
  record: TextRecord,
  point: (x: number, y: number) => [number, number]
): OutlineContour | undefined => {
  const points: [number, number][] = [];
  const arcs: NonNullable<OutlineContour["arcs"]> = [];
  const raw: Array<[number, number]> = [];
  for (let n = 0; record[`VX${n}`] !== undefined; n++)
    raw.push([milText(record[`VX${n}`]), milText(record[`VY${n}`])]);
  if (raw.length < 2) return undefined;
  for (let n = 0; n < raw.length; n++) {
    points.push(point(...raw[n]));
    if (record[`KIND${n}`] !== "1" || n === raw.length - 1) continue;
    const cx = milText(record[`CX${n}`]);
    const cy = milText(record[`CY${n}`]);
    const r = milText(record[`R${n}`]);
    const on = (angle: number, p: [number, number]) => {
      const a = (angle * Math.PI) / 180;
      return Math.hypot(cx + r * Math.cos(a) - p[0], cy + r * Math.sin(a) - p[1]);
    };
    const sa = textNumber(record[`SA${n}`]);
    const ea = textNumber(record[`EA${n}`]);
    // The arc travels the way that starts at this vertex: from SA to EA is counterclockwise.
    const ccw = on(sa, raw[n]) + on(ea, raw[n + 1]);
    const cw = on(ea, raw[n]) + on(sa, raw[n + 1]);
    // An arc whose ends are not on these two vertices, or that lacks a key, is drawn as the
    // straight span between them.
    if (!(Math.min(ccw, cw) <= Math.max(2.54, r * 0.004))) continue;
    const [centerX, centerY] = point(cx, cy);
    arcs.push({ index: n + 1, centerX, centerY, clockwise: cw < ccw });
  }
  const [first, last] = [points[0], points[points.length - 1]];
  const closed = first[0] === last[0] && first[1] === last[1];
  return {
    points,
    ...(arcs.length ? { arcs } : {}),
    ...(closed ? {} : { closed: false as const }),
  };
};

const records = (doc: PcbDoc, storage: string): TextRecord[] | string => {
  const data = readStream(doc, `${storage}/Data`);
  if (!data) return [];
  const read = readTextRecords(data);
  return typeof read === "string" ? `${storage}: ${read}` : read.map((r) => r.fields);
};

/** A vertex list as the points of the document. */
const ring = (contour: OutlineContour): BoardPoint[] => {
  const arcs = new Map((contour.arcs ?? []).map((arc) => [arc.index, arc]));
  const points = contour.points.map(([x, y], k): BoardPoint => {
    const arc = arcs.get(k);
    return arc ? [x, y, arc.centerX, arc.centerY, arc.clockwise ? "cw" : "ccw"] : [x, y];
  });
  // an area's last point joins its first without repeating it; an open line that ends
  // where it starts keeps its last point: that segment is drawn
  const [first, last] = [points[0], points.at(-1)!];
  const repeats = points.length > 2 && first[0] === last[0] && first[1] === last[1];
  return repeats && last.length === 2 && contour.closed !== false ? points.slice(0, -1) : points;
};

/** What the file holds that the document does not state yet, as counts. */
export interface PcbDocLeftOut {
  /** Figures on every layer at once, and keepouts on a plane layer: what they do to a plane is not stated. */
  planeFigures: number;
  /** Holes through a plane that are not round, or whose record is too short to hold its plane values: no antipad is stated for them. */
  planeHoles: number;
  /** Holes on a net whose way of meeting a plane the document cannot state: not connected, or a relief the reader has no figure for. */
  planeConnections: number;
  /** Regions that cut a pour: the pours already have them as voids. */
  cutouts: number;
  /** Regions whose outline is fewer than three vertices: they enclose nothing. */
  emptyRegions: number;
  /** Regions of a kind other than a filled figure or a cutout. */
  otherRegions: number;
  /** Pad figures of a shape the reader does not know. */
  unknownPadShapes: number;
  /** Pads on a net that carry no pin name. */
  unnamedPins: number;
  /**
   * Mask or paste openings a figure asks for that the document cannot state: sized by a rule
   * among several, smaller than the figure, or on a figure off the outer copper layers.
   */
  maskOpenings: number;
  /** Texts stated without the lines that draw them: a font, a character or a setting this reader has no strokes for. Special strings are counted apart. */
  textsWithoutShapes: number;
  /** Areas of a plane whose pour is the area as the file states it, the copper its layer removes not taken out: the subtraction failed. */
  wholePlaneAreas: number;
  /** Texts whose string names a value the board fills in, stated as stored. */
  specialStrings: number;
  /** Enabled width, clearance, differential pair, length and matched length rules the document cannot state. */
  rules: string[];
  /** Enabled rules of those kinds that name only classes, nets or pairs the board does not have. */
  danglingRules: string[];
}

export interface PcbDocDocument {
  readonly board: UniversalBoard;
  readonly leftOut: PcbDocLeftOut;
}

/** Micrometres in one file unit, 1/10,000 mil. */
const UNIT = 0.00254;
const um = (units: number): number => clean(units * UNIT) || 0; // never -0

/** A point in file units; one reached along an arc carries the centre and the direction. */
type UnitPoint =
  readonly [number, number] | readonly [number, number, number, number, "cw" | "ccw"];

/** A figure in file units: a stroked path when it has a width, a filled area otherwise. */
interface Shape {
  readonly points: readonly UnitPoint[];
  readonly width?: number;
  readonly voids?: ReadonlyArray<readonly UnitPoint[]>;
}

/** Where file coordinates land: on the board, or in a footprint's own frame. */
interface Frame {
  readonly map: (x: number, y: number) => [number, number];
  readonly mirrored: boolean;
}

const framed = (points: readonly UnitPoint[], frame: Frame): BoardPoint[] =>
  points.map((p): BoardPoint => {
    const [x, y] = frame.map(p[0], p[1]);
    if (p.length === 2) return [x, y];
    const [cx, cy] = frame.map(p[2], p[3]);
    return [x, y, cx, cy, frame.mirrored === (p[4] === "cw") ? "ccw" : "cw"];
  });

/** Cosine and sine of an angle in degrees; a quarter turn is exact. */
const turn = (degrees: number): readonly [number, number] => {
  const quarter = degrees / 90;
  if (Number.isInteger(quarter))
    return (
      [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ] as const
    )[((quarter % 4) + 4) % 4];
  const radians = (degrees * Math.PI) / 180;
  return [Math.cos(radians), Math.sin(radians)];
};

const onCircle = (cx: number, cy: number, radius: number, degrees: number): [number, number] => {
  const [cos, sin] = turn(degrees);
  return [cx + radius * cos, cy + radius * sin];
};

const trackShape = (t: Track): Shape => ({
  points: [
    [t.x1, t.y1],
    [t.x2, t.y2],
  ],
  width: Math.max(0, t.width),
});

/** An arc runs counterclockwise from its start angle to its end angle; equal angles are a circle. */
const arcShape = (a: Arc): Shape => {
  const start = onCircle(a.cx, a.cy, a.radius, a.start);
  const width = Math.max(0, a.width);
  if ((a.end - a.start) % 360 === 0)
    return {
      points: [
        start,
        [...onCircle(a.cx, a.cy, a.radius, a.start + 180), a.cx, a.cy, "ccw"],
        [...start, a.cx, a.cy, "ccw"],
      ],
      width,
    };
  return {
    points: [start, [...onCircle(a.cx, a.cy, a.radius, a.end), a.cx, a.cy, "ccw"]],
    width,
  };
};

/** A fill is a rectangle between two corners, turned about its centre. */
const fillShape = (f: Fill): Shape => {
  const [cx, cy] = [(f.x1 + f.x2) / 2, (f.y1 + f.y2) / 2];
  const [cos, sin] = turn(f.rotation);
  const corner = (x: number, y: number): UnitPoint => [
    cx + (x - cx) * cos - (y - cy) * sin,
    cy + (x - cx) * sin + (y - cy) * cos,
  ];
  return {
    points: [corner(f.x1, f.y1), corner(f.x2, f.y1), corner(f.x2, f.y2), corner(f.x1, f.y2)],
  };
};

const regionShape = (r: Region): Shape => {
  const points: UnitPoint[] = [];
  r.outline.forEach((v, k) => {
    const previous = r.outline[(k + r.outline.length - 1) % r.outline.length];
    points.push(arcTo(previous, v) ?? [v.x, v.y]);
  });
  // the first point is reached along the last vertex's arc: say so with a closing point
  const closing = arcTo(r.outline.at(-1)!, r.outline[0]);
  const first = points[0];
  points[0] = [first[0], first[1]];
  if (closing && r.outline.length > 1) points.push(closing);
  return {
    points,
    ...(r.holes.length ? { voids: r.holes.filter((h) => h.length > 1) } : {}),
  };
};

/**
 * The point `to` as reached along the arc that starts at `from`, when `from` starts one.
 * The two angles bound the arc counterclockwise, so it travels the way that starts at
 * `from`. An arc whose ends are on neither vertex is the straight span between them.
 */
const arcTo = (from: RegionVertex, to: RegionVertex): UnitPoint | undefined => {
  const arc = from.arc;
  if (!arc) return undefined;
  const off = (degrees: number, v: RegionVertex) => {
    const [x, y] = onCircle(arc.cx, arc.cy, arc.radius, degrees);
    return Math.hypot(x - v.x, y - v.y);
  };
  const ccw = off(arc.start, from) + off(arc.end, to);
  const cw = off(arc.end, from) + off(arc.start, to);
  if (!(Math.min(ccw, cw) <= Math.max(100, arc.radius * 0.004))) return undefined;
  return [to.x, to.y, arc.cx, arc.cy, cw < ccw ? "cw" : "ccw"];
};

/** A pad's figure on one layer as the document states it; undefined for one with no size. */
const padFigure = (
  figure: PadFigure,
  flip: "x" | "y" | undefined,
  /** Counts a shape the reader does not know; absent for an opening, whose pad was counted. */
  leftOut: PcbDocLeftOut | undefined,
  /** How far the figure reaches beyond the pad on every side: a mask or paste opening. */
  grow = 0
): BoardPad | undefined => {
  // a round pad of no size is no copper, and still opens the mask by its expansion
  if (figure.shape === 1 && figure.width === 0 && figure.height === 0 && grow > 0)
    return { shape: "circle", width: um(2 * grow) };
  if (figure.width <= 0 || figure.height <= 0) return undefined;
  const grown = { ...figure, width: figure.width + 2 * grow, height: figure.height + 2 * grow };
  if (grown.width <= 0 || grown.height <= 0) return undefined;
  // a rounded corner keeps its centre: its radius grows with the figure
  const corner = (Math.min(figure.width, figure.height) / 2) * (figure.cornerPercent / 100) + grow;
  figure = grown;
  const [width, height] = [um(figure.width), um(figure.height)];
  // every figure is its own mirror image; only where it sits from the hole changes
  const offsetX = um(flip === "x" ? -figure.offsetX : figure.offsetX);
  const offsetY = um(flip === "y" ? -figure.offsetY : figure.offsetY);
  const offset = { ...(offsetX ? { x: offsetX } : {}), ...(offsetY ? { y: offsetY } : {}) };
  const rectangle = { shape: "rectangle" as const, width, height, ...offset };
  switch (figure.shape) {
    case 1:
      return figure.width === figure.height
        ? { shape: "circle", width, ...offset }
        : { shape: "oval", width, height, ...offset };
    case 2:
      return rectangle;
    case 9: {
      const radius = um(Math.max(0, corner));
      return radius > 0 ? { shape: "roundrect", width, height, radius, ...offset } : rectangle;
    }
    case 3: {
      // an octagon: each corner cut back by a quarter of the shorter side
      const [w, h] = [figure.width / 2, figure.height / 2];
      const cut = Math.min(figure.width, figure.height) / 4;
      const corners: Array<[number, number]> = [
        [w - cut, h],
        [-w + cut, h],
        [-w, h - cut],
        [-w, -h + cut],
        [-w + cut, -h],
        [w - cut, -h],
        [w, -h + cut],
        [w, h - cut],
      ];
      return { shape: "polygon", points: corners.map(([x, y]) => [um(x), um(y)]), ...offset };
    }
    default:
      if (leftOut) leftOut.unknownPadShapes++;
      return undefined;
  }
};

/** One pad or figure of a footprint: what it is, and its coordinates. */
interface FootprintItem {
  readonly kind: string;
  readonly coordinates: number[];
  /** A stroke's coordinates stated from its other end, where that is the same kind. */
  readonly reversed?: number[];
}

const footprintItems = (body: BoardFootprint): FootprintItem[] => {
  const items: FootprintItem[] = body.pads.map((pad) => ({
    kind: JSON.stringify([pad.pin, pad.padstack, pad.rotation ?? 0]),
    coordinates: [pad.x, pad.y],
  }));
  const numbers = (points: readonly BoardPoint[]) =>
    points.flatMap((p) => (p.length === 2 ? [p[0], p[1]] : [p[0], p[1], p[2], p[3]]));
  const turns = (points: readonly BoardPoint[]) => points.map((p) => (p.length === 2 ? "" : p[4]));
  for (const [layer, figures] of Object.entries(body.drawings ?? {}))
    for (const figure of figures) {
      if ("text" in figure) continue;
      if (!("width" in figure)) {
        const rings = [figure.points, ...(figure.voids ?? [])];
        items.push({
          kind: JSON.stringify([layer, "area", rings.map(turns)]),
          coordinates: rings.flatMap(numbers),
        });
        continue;
      }
      // A stroke is the same from either end, and a mirrored arc is stated from its other
      // end: the stroke is taken from the end that gives the lesser list of arc turns.
      const path = figure.points;
      const back = path.map((_, k): BoardPoint => {
        const [to, from] = [path[path.length - 1 - k], path[path.length - k]];
        return from === undefined || from.length === 2
          ? [to[0], to[1]]
          : [to[0], to[1], from[2], from[3], from[4] === "cw" ? "ccw" : "cw"];
      });
      const [there, here] = [turns(path).join(), turns(back).join()];
      const [first, second] = here < there ? [back, path] : [path, back];
      items.push({
        kind: JSON.stringify([layer, figure.width, turns(first)]),
        coordinates: numbers(first),
        ...(here === there ? { reversed: numbers(second) } : {}),
      });
    }
  return items;
};

/**
 * How far two instances of one footprint may lie apart along an axis, in file units, and
 * still be one footprint. Altium stores a placed point and the component's own position
 * each rounded to its grid, and the differences between instances fall away over the first
 * four units and stay level from the fifth on (docs/altium-pcbdoc-format.md §12). A
 * footprint turned off the quarter turns spreads that over both axes.
 */
const SAME_FOOTPRINT = 4;
const sameWithin = (quarterTurns: boolean): number =>
  (quarterTurns ? SAME_FOOTPRINT : SAME_FOOTPRINT * Math.SQRT2) * UNIT + 1e-5;

const apart = (a: readonly number[], b: readonly number[]): number =>
  a.reduce((most, value, k) => Math.max(most, Math.abs(value - b[k])), 0);

/** Whether two footprints hold the same pads and figures at the same places, to within the rounding. */
const sameFootprint = (
  a: readonly FootprintItem[],
  b: readonly FootprintItem[],
  within: number
): boolean => {
  if (a.length !== b.length) return false;
  const left = new Map<string, FootprintItem[]>();
  for (const item of b) (left.get(item.kind) ?? left.set(item.kind, []).get(item.kind)!).push(item);
  for (const item of a) {
    const pool = left.get(item.kind);
    if (!pool) return false;
    const at = pool.findIndex(
      (other) =>
        apart(item.coordinates, other.coordinates) <= within ||
        (other.reversed !== undefined && apart(item.coordinates, other.reversed) <= within)
    );
    if (at < 0) return false;
    pool.splice(at, 1);
  }
  return true;
};

const turned = (degrees: number): number => clean(((degrees % 360) + 360) % 360);

/** Whether a point is inside a ring of straight edges. */
const within = (p: BoardPoint, ring: readonly BoardPoint[]): boolean => {
  let inside = false;
  for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
    const [ax, ay] = ring[k];
    const [bx, by] = ring[j];
    if (ay > p[1] !== by > p[1] && p[0] < ((bx - ax) * (p[1] - ay)) / (by - ay) + ax)
      inside = !inside;
  }
  return inside;
};

/**
 * A thermal relief of four spokes, as the film flashes it: the ring a plane removes around
 * a hole of its own net, from `expansion` beyond the hole and `airGap` wide, crossed by
 * spokes of `conductorWidth` at 45 degrees. It is the outer circle with the copper that
 * stays, the inner disc and the spokes, as its void; the void meets the circle at the spoke
 * ends. Undefined for a relief of another count of spokes, which no film on hand shows, or
 * one whose spokes leave no ring.
 */
const thermal = (
  hole: number,
  plane: PlaneConnection
): BoardPadstack["pads"][string] | undefined => {
  const inner = hole / 2 + plane.expansion;
  const outer = inner + plane.airGap;
  const half = plane.conductorWidth / 2;
  if (plane.entries !== 4 || !(half > 0 && half < inner && outer > inner)) return undefined;
  const [alongInner, alongOuter] = [
    Math.sqrt(inner ** 2 - half ** 2),
    Math.sqrt(outer ** 2 - half ** 2),
  ];
  const stays: BoardPoint[] = [];
  const around: BoardPoint[] = [];
  for (let k = 0; k < 4; k++) {
    const [cos, sin] = turn(45 + 90 * k);
    const at = (along: number, side: number): [number, number] => [
      um(along * cos - side * half * sin),
      um(along * sin + side * half * cos),
    ];
    const [start, out, back] = [at(alongInner, -1), at(alongOuter, -1), at(alongOuter, 1)];
    // along the inner circle to this spoke, out one side, across its end, back the other
    stays.push(k ? [...start, 0, 0, "ccw"] : start);
    stays.push(out, [...back, 0, 0, "ccw"], at(alongInner, 1));
    // the outer circle passes the same two corners, so both rings draw one arc across the spoke
    around.push(k ? [...out, 0, 0, "ccw"] : out, [...back, 0, 0, "ccw"]);
  }
  stays.push([...(stays[0] as [number, number]), 0, 0, "ccw"]);
  around.push([...(around[0] as [number, number]), 0, 0, "ccw"]);
  return { shape: "polygon", points: around, voids: [stays] };
};

/**
 * What a hole states for a plane it passes: the antipad, the copper a plane of another net
 * keeps away from it, and the thermal, the ring a plane of its own net removes around it.
 * A hole that meets its plane directly states no thermal. The rules, in order, are those of
 * `docs/decision-tables/altium-plane-holes`.
 */
export const holeOnPlane = (
  hole: number,
  round: boolean,
  plane: PlaneConnection | undefined,
  onNet: boolean
): {
  antipad?: BoardPadstack["pads"][string];
  thermal?: BoardPadstack["pads"][string];
  leftOut?: "planeHoles" | "planeConnections";
} => {
  if (hole <= 0) return {};
  if (!plane || !round) return { leftOut: "planeHoles" };
  const width = hole + 2 * plane.clearance;
  const antipad = width > 0 ? { antipad: { shape: "circle" as const, width: um(width) } } : {};
  const relief = plane.style === 1 ? thermal(hole, plane) : undefined;
  if (relief) return { ...antipad, thermal: relief };
  // on its own net's plane the hole is neither held directly nor by a relief the document has
  return onNet && plane.style !== 2 ? { ...antipad, leftOut: "planeConnections" } : antipad;
};

/** The names of the stroke fonts, by their number in a text record. */
const STROKE_FONTS = ["Default", "Sans Serif", "Serif"];

/**
 * What a text states: nothing, or its string and whether the reader has strokes for the way
 * it is set. `shown` is the component's switch for a designator or a comment text;
 * `designator` is the designator of the text's component. The rules, in order, are those of
 * `docs/decision-tables/altium-texts`.
 */
export const textStated = (
  t: Pick<
    Text,
    "text" | "height" | "designator" | "comment" | "kind" | "strokeFont" | "framed" | "inverted"
  >,
  shown: boolean,
  designator: string | undefined
): { text: string; strokes: boolean; leftOut?: "specialStrings" } | undefined => {
  if (t.height <= 0 || !t.text.trim()) return undefined;
  // a designator or a comment its component switches off is on no film
  if ((t.designator || t.comment) && !shown) return undefined;
  // an inverted text is drawn some other way than by its strokes alone, and no film shows how
  const strokes = t.kind === 0 && t.strokeFont === 1 && !t.framed && !t.inverted;
  if (/^\.designator\s*$/i.test(t.text) && designator) return { text: designator, strokes };
  // any other name after a dot is a value the board fills in, and no film shows which
  if (/^\.[A-Za-z_]/.test(t.text))
    return { text: t.text, strokes: false, leftOut: "specialStrings" };
  return { text: t.text, strokes };
};

/**
 * A text record's value under `key`, or the string its `UNICODE__<key>` spells as UTF-16
 * code units where the record has one: the code page could not hold every character (§4).
 */
const unicodeText = (record: TextRecord, key: string): string | undefined => {
  const codes = record[`UNICODE__${key}`]?.split(",").map((c) => (c ? Number(c) : NaN));
  return codes?.every((c) => Number.isInteger(c) && c >= 0 && c <= 0xffff)
    ? codes.map((c) => String.fromCharCode(c)).join("")
    : record[key];
};

/** Where each record of `PrimitiveParameters` went (§9); the counts add up to the records. */
export interface ParameterCounts {
  /** Group records: a component's id and how many parameter records follow. */
  groups: number;
  /** Parameters stated as a component's property. */
  stated: number;
  /** Parameters of a component's part group with an empty value. */
  empty: number;
  /** Parameters of a later part group under a name already stated for the component. */
  repeated: number;
  /** Parameters of a `System` or `Footprint` group: the ids of the library item the part came from. */
  library: number;
  /** Parameters of a group whose id names no component, and records in no group. */
  unowned: number;
}

/**
 * Each component's parameters from `PrimitiveParameters` (§9): a group record names the
 * component by its `UNIQUEID` and counts the parameter records that follow. The part's
 * own parameters are the group with no `APPURTENANCE` and an empty `VARIANTGUID`; a
 * `Footprint` group holds none and a `System` group the library item's ids.
 */
export const componentParameters = (
  parameters: readonly TextRecord[],
  components: readonly TextRecord[]
): { properties: Map<number, Record<string, string>>; counts: ParameterCounts } => {
  const byId = new Map<string, number>();
  // an id two components share names neither: its groups are counted as unowned
  components.forEach((c, index) => {
    if (c.UNIQUEID) byId.set(c.UNIQUEID, byId.has(c.UNIQUEID) ? -1 : index);
  });
  const properties = new Map<number, Record<string, string>>();
  const counts: ParameterCounts = {
    groups: 0,
    stated: 0,
    empty: 0,
    repeated: 0,
    library: 0,
    unowned: 0,
  };
  for (let at = 0; at < parameters.length;) {
    const group = parameters[at++];
    if (group.PRIMITIVEID === undefined) {
      counts.unowned++;
      continue;
    }
    counts.groups++;
    const stated = Number(group.COUNT);
    const count =
      Number.isInteger(stated) && stated > 0 ? Math.min(stated, parameters.length - at) : 0;
    const owner = byId.get(group.PRIMITIVEID) ?? -1;
    const part = group.APPURTENANCE === undefined && group.VARIANTGUID === "";
    for (const p of parameters.slice(at, at + count)) {
      const [name, value] = [unicodeText(p, "NAME"), unicodeText(p, "VALUE")];
      if (owner < 0 || name === undefined) counts.unowned++;
      else if (!part) counts.library++;
      else if (!value) counts.empty++;
      else {
        const named = properties.get(owner) ?? properties.set(owner, {}).get(owner)!;
        if (Object.hasOwn(named, name)) counts.repeated++;
        else {
          // defined, not assigned: a parameter may be named `__proto__`
          Object.defineProperty(named, name, {
            value,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          counts.stated++;
        }
      }
    }
    at += count;
  }
  return { properties, counts };
};

/** Read a .PcbDoc as a Universal Board document, or return an error message. */
export const readPcbDocDocument = (doc: PcbDoc): PcbDocDocument | string => {
  const boards = records(doc, "Board6");
  if (typeof boards === "string") return boards;
  const board = boards[0];
  if (!board) return "Board6 holds no record";
  const netRecords = records(doc, "Nets6");
  if (typeof netRecords === "string") return netRecords;
  const componentRecords = records(doc, "Components6");
  if (typeof componentRecords === "string") return componentRecords;
  const polygonRecords = records(doc, "Polygons6");
  if (typeof polygonRecords === "string") return polygonRecords;
  // a parameter stream that does not walk to its end gives no properties, not a failed board
  const parameterRecords = records(doc, "PrimitiveParameters");
  const parameters = componentParameters(
    typeof parameterRecords === "string" ? [] : parameterRecords,
    componentRecords
  ).properties;
  // The designator each component shows on the board: the string of its designator text.
  const texts = readTexts(doc);
  if (typeof texts === "string") return texts;
  const shown = new Map<number, string>();
  for (const t of texts)
    if (t.designator && t.component !== undefined && !shown.has(t.component))
      shown.set(t.component, t.text);
  const tracks = readTracks(doc);
  if (typeof tracks === "string") return tracks;
  const arcs = readArcs(doc);
  if (typeof arcs === "string") return arcs;
  const fills = readFills(doc);
  if (typeof fills === "string") return fills;
  const regions = readRegions(doc);
  if (typeof regions === "string") return regions;
  const pads = readPads(doc);
  if (typeof pads === "string") return pads;
  const vias = readVias(doc);
  if (typeof vias === "string") return vias;

  // Positions are relative to the board origin, the frame Altium shows and its outputs use.
  const originX = milText(board.ORIGINX) || 0;
  const originY = milText(board.ORIGINY) || 0;
  const point = (x: number, y: number): [number, number] => [
    clean(x - originX) || 0, // never -0
    clean(y - originY) || 0,
  ];
  const units = (mils: string | undefined): number => Math.round(textNumber(mils) * 10000) || 0;
  const [originXUnits, originYUnits] = [units(board.ORIGINX), units(board.ORIGINY)];
  const onBoard: Frame = {
    map: (x, y) => [um(x - originXUnits), um(y - originYUnits)],
    mirrored: false,
  };

  const layers = readLayers(board);
  if (!layers.stack.length) return "Board6 names no copper layer";
  const outline = readVertices(board, point);
  const [top, bottom] = [layers.stack[0], layers.stack.at(-1)!];
  const isCopper = (n: number) => layers.stack.includes(n) && !isPlaneLayer(n);
  // A component's layer is a copper layer: its own, or the outer copper layer of the side
  // whose overlay, paste or mask it names. A layer with no side is the top: the file places
  // such a component unmirrored.
  const componentLayer = (token: string | undefined): number => {
    const n = layerOfToken(token) ?? top;
    if (layers.stack.includes(n)) return n;
    const bottomSide = [LAYER.bottomOverlay, LAYER.bottomPaste, LAYER.bottomSolder] as number[];
    return bottomSide.includes(n) ? bottom : top;
  };

  const leftOut: PcbDocLeftOut = {
    planeFigures: 0,
    planeHoles: 0,
    planeConnections: 0,
    cutouts: 0,
    emptyRegions: 0,
    otherRegions: 0,
    unknownPadShapes: 0,
    unnamedPins: 0,
    maskOpenings: 0,
    textsWithoutShapes: 0,
    wholePlaneAreas: 0,
    specialStrings: 0,
    rules: [],
    danglingRules: [],
  };

  // Layer names: every layer number's, the outline's, and a keepout layer's per copper layer.
  const layerNames = new Set<string>();
  for (let n = LAYER.top; n <= LAYER.multiLayer; n++) layerNames.add(layers.name(n));
  for (const name of layers.names) layerNames.add(name);
  const outlineLayer = uniqueName(OUTLINE_LAYER, layerNames);
  layerNames.add(outlineLayer);
  const held = new Set<number>();
  const keepouts = new Map<number, string>();
  const keepoutLayer = (n: number): string => {
    let name = keepouts.get(n);
    if (name === undefined) {
      name = uniqueName(keepoutLayerName(layers.name(n)), layerNames);
      layerNames.add(name);
      keepouts.set(n, name);
    }
    return name;
  };
  /** The name of the layer a figure is stated on. */
  const layerKey = (n: number, keepout: boolean, mirrored: boolean): string => {
    const m = mirrored ? (oppositeLayer(layers, n) ?? n) : n;
    if (keepout && isCopper(m)) {
      // the layer a mirrored footprint would name exists with it
      const other = oppositeLayer(layers, m);
      if (other !== undefined) keepoutLayer(other);
      return keepoutLayer(m);
    }
    held.add(m);
    return layers.name(m);
  };

  // Components, each with the frame of its footprint.
  interface Part {
    readonly refdes: string;
    readonly name: string;
    readonly rotation: number;
    readonly frame: Frame;
    readonly pads: BoardFootprint["pads"];
    readonly drawings: BoardDrawings;
    /** A net tie: Altium's component kinds 3 and 4, Net Tie in the BOM and Net Tie. */
    readonly netTie: boolean;
  }
  const components: UniversalBoard["components"] = {};
  const taken = new Set<string>();
  let unnamed = 0;
  let unnamedFootprints = 0;
  const parts = componentRecords.map((c, index): Part => {
    // the designator shown on the board; where that text is empty, the schematic's
    const refdes = uniqueName(
      shown.get(index) || c.SOURCEDESIGNATOR || componentName(++unnamed),
      taken
    );
    taken.add(refdes);
    const layer = componentLayer(c.LAYER);
    const mirrored = layers.stack.length > 1 && layer === bottom;
    // Altium flips a footprint top to bottom onto the bottom side and then turns it; the
    // document mirrors left to right, which is that flip turned half way round.
    const stated = textNumber(c.ROTATION) || 0;
    const rotation = mirrored ? turned(stated + 180) : stated;
    const [x, y] = point(milText(c.X), milText(c.Y));
    const properties = parameters.get(index);
    components[refdes] = {
      footprint: "",
      layer: layers.name(layer),
      x,
      y,
      rotation,
      ...(properties ? { properties } : {}),
    };
    // the placement rule undone: turned back, then mirrored left to right on the bottom
    const [cos, sin] = turn(-rotation);
    const [atX, atY] = [units(c.X), units(c.Y)];
    return {
      refdes,
      name: c.PATTERN || footprintName(++unnamedFootprints),
      rotation,
      frame: {
        mirrored,
        map: (px, py) => {
          const [dx, dy] = [px - atX, py - atY];
          const fx = dx * cos - dy * sin;
          return [um(mirrored ? -fx : fx), um(dx * sin + dy * cos)];
        },
      },
      pads: [],
      drawings: {},
      netTie: c.COMPONENTKIND === "3" || c.COMPONENTKIND === "4",
    };
  });

  const netName = (index: number | undefined): string | undefined =>
    index === undefined ? undefined : netRecords[index]?.NAME || undefined;
  const polygonNet = (index: number | undefined): string | undefined => {
    const net = index === undefined ? undefined : polygonRecords[index]?.NET;
    return net === undefined ? undefined : netName(Number(net));
  };

  const copper: NonNullable<UniversalBoard["copper"]> = {};
  const copperOf = (net: string): BoardNetCopper => (copper[net] ??= {});
  const drawings: BoardDrawings = {};
  const drawn = (shape: Shape, frame: Frame): BoardDrawings[string][number] =>
    shape.width !== undefined
      ? { points: framed(shape.points, frame), width: um(shape.width) }
      : {
          points: framed(shape.points, frame),
          ...(shape.voids ? { voids: shape.voids.map((v) => framed(v, frame)) } : {}),
        };

  /**
   * State a figure. Copper on a net is the net's, whoever owns it; a component's other
   * figures are its footprint's drawings; a figure that keeps copper out of a copper layer
   * is drawn on that layer's keepout layer.
   */
  const state = (h: Head, shape: Shape): void => {
    const owner = h.component === undefined ? undefined : parts[h.component];
    const net = netName(h.net) ?? polygonNet(h.polygon);
    for (const n of h.layer === LAYER.multiLayer ? layers.stack : [h.layer]) {
      // A figure on a plane layer is copper removed from the plane, a drawing of that layer.
      // What one on every layer or a keepout does to a plane no board shows.
      if (isPlaneLayer(n) && (h.layer === LAYER.multiLayer || h.keepout)) {
        leftOut.planeFigures++;
        continue;
      }
      if (!h.keepout && isCopper(n) && (!owner || net !== undefined)) {
        const layer = layerKey(n, false, false);
        const points = framed(shape.points, onBoard);
        if (shape.width !== undefined)
          (copperOf(net ?? "").tracks ??= []).push({ layer, width: um(shape.width), points });
        else
          (copperOf(net ?? "").pours ??= []).push({
            layer,
            points,
            ...(shape.voids ? { voids: shape.voids.map((v) => framed(v, onBoard)) } : {}),
          });
        continue;
      }
      const frame = owner?.frame ?? onBoard;
      const layer = layerKey(n, h.keepout, frame.mirrored);
      ((owner?.drawings ?? drawings)[layer] ??= []).push(drawn(shape, frame));
    }
  };

  // A figure's own openings in the solder mask and the paste, by the stream and index of the figure.
  const extended = records(doc, "ExtendedPrimitiveInformation");
  if (typeof extended === "string") return extended;
  const openings = new Map(
    extended
      .filter((f) => f.TYPE === "Mask")
      .map((f) => [`${f.PRIMITIVEOBJECTID}#${f.PRIMITIVEINDEX}`, f])
  );
  const rulesData = readStream(doc, "Rules6/Data");
  const rules = rulesData ? readTextRecords(rulesData, true) : [];
  if (typeof rules === "string") return `Rules6: ${rules}`;
  /**
   * The expansion the rules give a track, arc, fill or region: that of the first enabled rule,
   * in priority order, that is not one for pads or vias alone. It is stated when that rule
   * is over every object; a rule with another query needs the query language.
   */
  const enabledRules = (kind: string) =>
    rules
      .map((r) => r.fields)
      .filter((f) => f.RULEKIND === kind && f.ENABLED !== "FALSE")
      .sort((a, b) => (Number(a.PRIORITY) || 0) - (Number(b.PRIORITY) || 0));
  const ruleExpansion = (kind: string): number | undefined => {
    const rule = enabledRules(kind).find((f) => !/^is(via|pad)$/i.test(f.SCOPE1EXPRESSION ?? ""));
    return rule?.SCOPE1EXPRESSION === "All" ? units(rule.EXPANSION) : undefined;
  };
  /**
   * Whether a via's mask opening is measured from its hole: the rule that governs vias says
   * so, and the via's expansion is that rule's. The rule is the first enabled one, in priority
   * order, over vias or over every object; one with another query in front of it is not known.
   */
  const viaMask = enabledRules("SolderMaskExpansion").find(
    (f) => !/^ispad$/i.test(f.SCOPE1EXPRESSION ?? "")
  );
  const viaMaskFromHole =
    viaMask &&
    /^(isvia|all)$/i.test(viaMask.SCOPE1EXPRESSION ?? "") &&
    viaMask.SOLDERMASKFROMHOLE === "TRUE"
      ? units(viaMask.EXPANSION)
      : undefined;
  const openFromHole = (expansion: number): boolean => expansion === viaMaskFromHole;

  /**
   * State the openings a figure on an outer copper layer asks for: the figure grown by the
   * expansion, which for an area is the area and a line of twice the expansion along its edges.
   */
  const open = (kind: string, index: number, h: Head, shape: Shape): void => {
    const f = openings.get(`${kind}#${index}`);
    // a keepout is drawn on no film, and neither is the opening its record asks for
    if (!f || h.keepout) return;
    for (const [mode, manual, rule, onTop, onBottom] of [
      [
        f.SOLDERMASKEXPANSIONMODE,
        f.SOLDERMASKEXPANSION_MANUAL,
        "SolderMaskExpansion",
        LAYER.topSolder,
        LAYER.bottomSolder,
      ],
      [
        f.PASTEMASKEXPANSIONMODE,
        f.PASTEMASKEXPANSION_MANUAL,
        "PasteMaskExpansion",
        LAYER.topPaste,
        LAYER.bottomPaste,
      ],
    ] as const) {
      if (mode !== "Rule" && mode !== "Manual") continue;
      const grow = mode === "Manual" ? units(manual) : ruleExpansion(rule);
      const layer = h.layer === top ? onTop : h.layer === bottom ? onBottom : undefined;
      if (grow === undefined || layer === undefined || (grow < 0 && shape.width === undefined)) {
        leftOut.maskOpenings++;
        continue;
      }
      const on: Head = { ...h, layer, net: undefined, polygon: undefined, keepout: false };
      if (shape.width !== undefined) {
        if (shape.width + 2 * grow > 0) state(on, { ...shape, width: shape.width + 2 * grow });
        continue;
      }
      state(on, shape);
      if (grow > 0)
        for (const ring of [shape.points, ...(shape.voids ?? [])]) {
          const [first, last] = [ring[0], ring.at(-1)!];
          const closed = first[0] === last[0] && first[1] === last[1];
          state(on, {
            points: closed ? ring : [...ring, [first[0], first[1]]],
            width: 2 * grow,
          });
        }
    }
  };

  /** State a figure and the openings it asks for. */
  const figure = (kind: string, index: number, h: Head, shape: Shape): void => {
    state(h, shape);
    open(kind, index, h, shape);
  };
  for (const [k, t] of tracks.entries()) figure("Track", k, t, trackShape(t));
  for (const [k, a] of arcs.entries()) figure("Arc", k, a, arcShape(a));
  for (const [k, f] of fills.entries()) figure("Fill", k, f, fillShape(f));
  const cutouts: Shape[] = [];
  for (const [k, r] of regions.entries()) {
    // an outline of fewer than three vertices encloses nothing; the files hold some of one
    if (r.outline.length < 3) {
      leftOut.emptyRegions++;
      continue;
    }
    if (r.boardCutout) {
      cutouts.push(regionShape(r));
      // a hole in the board is a hole in each plane: its film draws the cutout as copper removed
      for (const n of layers.stack.filter(isPlaneLayer))
        (drawings[layerKey(n, false, false)] ??= []).push(drawn(regionShape(r), onBoard));
    } else if (r.kind === 0) figure("Region", k, r, regionShape(r));
    // a cutout of a plane is copper removed from it, as any figure on the layer is
    else if (r.kind === 1 && isPlaneLayer(r.layer)) state(r, regionShape(r));
    else if (r.kind === 1) leftOut.cutouts++;
    else leftOut.otherRegions++;
  }

  // Texts, each at its real place on the board, a component's too.
  for (const t of texts) {
    const c = t.component === undefined ? undefined : componentRecords[t.component];
    const shownOn = t.designator ? c?.NAMEON !== "FALSE" : c?.COMMENTON !== "FALSE";
    const stated = textStated(
      t,
      shownOn,
      t.component === undefined ? undefined : shown.get(t.component)
    );
    if (!stated) continue;
    if (stated.leftOut) leftOut[stated.leftOut]++;
    const [x, y] = onBoard.map(t.x, t.y);
    const set = {
      text: stated.text,
      x,
      y,
      height: um(t.height),
      ...(turned(t.rotation) ? { rotation: turned(t.rotation) } : {}),
      ...(t.kind === 0 && t.strokeWidth >= 0 ? { lineWidth: um(t.strokeWidth) } : {}),
      ...(t.mirrored ? { mirrored: true as const } : {}),
    };
    const font = t.kind === 0 ? STROKE_FONTS[t.strokeFont - 1] : t.fontName;
    const shapes =
      stated.strokes && set.lineWidth !== undefined
        ? strokeText({ ...set, lineWidth: set.lineWidth })
        : undefined;
    if (!shapes && !stated.leftOut) leftOut.textsWithoutShapes++;
    (drawings[layerKey(t.layer, t.keepout, false)] ??= []).push({
      ...set,
      ...(font ? { font } : {}),
      ...(shapes ? { shapes } : {}),
    });
  }

  // A plane: each area of one net is a polygon of its own, bounded by the lines that split
  // the plane and pull it back from the board edge. An area inside another is a void of it.
  const areas = polygonRecords.flatMap((p) => {
    const n = /^split plane$/i.test(p.POLYGONTYPE ?? "") ? layerOfToken(p.LAYER) : undefined;
    const contour = readVertices(p, point);
    if (n === undefined || !isPlaneLayer(n) || !layers.stack.includes(n) || !contour) return [];
    const points = ring(contour);
    return points.length < 3 ? [] : [{ n, points, net: netName(Number(p.NET)) ?? "" }];
  });
  for (const area of areas) {
    const inside = (other: (typeof areas)[number]) =>
      other !== area && other.n === area.n && within(other.points[0], area.points);
    const voids = areas
      .filter(
        (a) =>
          inside(a) && !areas.some((b) => inside(b) && b !== a && within(a.points[0], b.points))
      )
      .map((a) => a.points);
    // The file's area is the plane's region. What the plane layer draws inside it is copper
    // removed, so the pour is the region less those lines and areas: the copper that is there.
    // Where the subtraction fails the pour is the region as the file states it.
    const layer = layerKey(area.n, false, false);
    const region = { points: area.points, ...(voids.length ? { voids } : {}) };
    // A region inside another is bounded by a split line, and its stored edge lies within a
    // couple of micrometres of that line's edge; the line along the edge is drawn here too, as
    // wide as the plane's narrowest line (its split lines; the pullback from the edge is
    // wider), so no strip of the outer region is left against it.
    const drawn = drawings[layer] ?? [];
    const widths = drawn.flatMap((f) => ("width" in f && f.width > 0 ? [f.width] : []));
    const width = widths.length ? widths.reduce((a, b) => Math.min(a, b)) : 0;
    const splits = width ? voids.map((points) => ({ points: [...points, points[0]], width })) : [];
    let copper = [region];
    try {
      // the layer's own figures first: their union is kept for the layer's other areas
      copper = planeCopper([region], drawn);
      if (splits.length) copper = planeCopper(copper, splits);
    } catch {
      leftOut.wholePlaneAreas++;
    }
    for (const piece of copper) (copperOf(area.net).pours ??= []).push({ layer, ...piece });
  }

  /** What a hole states for the planes it passes, under each plane's name. */
  const onPlanes = (
    holeSize: number,
    round: boolean,
    plane: PlaneConnection | undefined,
    passed: readonly number[],
    net: string | undefined,
    mirrored: boolean
  ): Pick<BoardPadstack, "antipads" | "thermals"> => {
    const planes = passed.filter(isPlaneLayer);
    if (!planes.length) return {};
    const stated = holeOnPlane(holeSize, round, plane, net !== undefined);
    if (stated.leftOut) leftOut[stated.leftOut]++;
    const names = planes.map((n) => layerKey(n, false, mirrored));
    const each = (figure: BoardPadstack["pads"][string]) =>
      Object.fromEntries(names.map((name) => [name, figure]));
    return {
      ...(stated.antipad ? { antipads: each(stated.antipad) } : {}),
      ...(stated.thermal ? { thermals: each(stated.thermal) } : {}),
    };
  };

  // Padstacks, named in the order their pads are first met.
  const padstacks: NonNullable<UniversalBoard["padstacks"]> = {};
  const padstackNames = new Map<string, string>();
  const padstackName = (stack: BoardPadstack): string => {
    const key = JSON.stringify(stack);
    let name = padstackNames.get(key);
    if (name === undefined) {
      name = unnamedPadstackName(padstackNames.size + 1);
      padstackNames.set(key, name);
      padstacks[name] = stack;
    }
    return name;
  };
  const hole = (pad: Pad, flip: "x" | "y" | undefined): Partial<BoardPadstack> => {
    if (pad.hole <= 0) return {};
    const plated = pad.plated ? {} : { plated: false as const };
    if (pad.holeShape === 2 && pad.slotLength > pad.hole) {
      const rotation = turned(flip ? -pad.slotRotation : pad.slotRotation);
      return {
        slot: {
          width: um(pad.slotLength),
          height: um(pad.hole),
          ...(rotation ? { rotation } : {}),
        },
        ...plated,
      };
    }
    return {
      drill: um(pad.hole),
      ...(pad.holeShape === 1 ? { square: true as const } : {}),
      ...plated,
    };
  };
  /**
   * A pad's padstack. `flip` states one that is on the bottom as it looks mounted on the
   * top: its layers are the opposite ones and its figures are mirrored, left to right
   * (`x`) or top to bottom (`y`).
   */
  const padstackOf = (pad: Pad, flip?: "x" | "y"): BoardPadstack => {
    const figures: BoardPadstack["pads"] = {};
    const passed = pad.layer === LAYER.multiLayer ? layers.stack : [pad.layer];
    for (const n of passed) {
      if (isPlaneLayer(n)) continue;
      const figure = padFigure(pad.figure(n), flip, leftOut);
      if (figure) figures[layerKey(n, false, flip !== undefined)] = figure;
    }
    // The openings over the pad: in the solder mask on a side the pad has copper on and is
    // not tented, and in the paste for a pad of one side.
    for (const [side, solder, paste, tented] of [
      [top, LAYER.topSolder, LAYER.topPaste, pad.tentedTop],
      [bottom, LAYER.bottomSolder, LAYER.bottomPaste, pad.tentedBottom],
    ] as const) {
      if (pad.layer !== LAYER.multiLayer && pad.layer !== side) continue;
      const mirrored = flip !== undefined;
      const opening = tented
        ? undefined
        : padFigure(pad.figure(side), flip, undefined, pad.solderExpansion);
      if (opening) figures[layerKey(solder, false, mirrored)] = opening;
      const pasted =
        pad.layer === side
          ? padFigure(pad.figure(side), flip, undefined, pad.pasteExpansion)
          : undefined;
      if (pasted) figures[layerKey(paste, false, mirrored)] = pasted;
    }
    return {
      ...hole(pad, flip),
      pads: figures,
      ...onPlanes(
        pad.hole,
        pad.holeShape === 0,
        pad.plane,
        passed,
        netName(pad.net),
        flip !== undefined
      ),
    };
  };

  const pins = new Map<string, Map<string, string[]>>();
  for (const pad of pads) {
    const owner = pad.component === undefined ? undefined : parts[pad.component];
    const net = netName(pad.net);
    if (owner) {
      const [x, y] = owner.frame.map(pad.x, pad.y);
      // On the bottom the file states a pad's turn for its figure flipped top to bottom,
      // which is the document's left-to-right mirror turned half way round.
      const rotation = turned(
        owner.frame.mirrored ? owner.rotation - pad.rotation + 180 : pad.rotation - owner.rotation
      );
      owner.pads.push({
        ...(pad.name ? { pin: pad.name } : {}),
        x,
        y,
        ...(rotation ? { rotation } : {}),
        padstack: padstackName(padstackOf(pad, owner.frame.mirrored ? "y" : undefined)),
      });
      if (net === undefined) continue;
      if (!pad.name) leftOut.unnamedPins++;
      else {
        const members = pins.get(net) ?? pins.set(net, new Map()).get(net)!;
        const list = members.get(owner.refdes) ?? members.set(owner.refdes, []).get(owner.refdes)!;
        if (!list.includes(pad.name)) list.push(pad.name);
      }
      continue;
    }
    // A pad of no component is a padstack placed on its own. On the bottom it is the
    // mirrored entry of the padstack it would be on the top.
    const [x, y] = onBoard.map(pad.x, pad.y);
    const rotation = turned(pad.rotation);
    const onBottom = layers.stack.length > 1 && pad.layer === bottom;
    let name = padstackName(padstackOf(pad, onBottom ? "x" : undefined));
    if (onBottom) {
      name = mirroredPadstackName(name);
      padstacks[name] = padstackOf(pad);
    }
    (copperOf(net ?? "").vias ??= []).push({
      x,
      y,
      ...(rotation ? { rotation } : {}),
      padstack: name,
    });
  }

  for (const via of vias) {
    const [from, to] = [layers.stack.indexOf(via.from), layers.stack.indexOf(via.to)];
    // a span that names a layer outside the stack runs through the whole board
    const span =
      from < 0 || to < 0
        ? layers.stack
        : layers.stack.slice(Math.min(from, to), Math.max(from, to) + 1);
    const figures: BoardPadstack["pads"] = {};
    for (const n of span) {
      if (isPlaneLayer(n) || via.diameter(n) <= 0) continue;
      figures[layerKey(n, false, false)] = { shape: "circle", width: um(via.diameter(n)) };
    }
    // the solder mask opens over each end of the via that is on an outer layer and not tented
    for (const [side, solder, tented] of [
      [top, LAYER.topSolder, via.tentedTop],
      [bottom, LAYER.bottomSolder, via.tentedBottom],
    ] as const) {
      const from = openFromHole(via.solderExpansion) ? via.hole : via.diameter(side);
      const width = from + 2 * via.solderExpansion;
      if (span.includes(side) && !tented && via.diameter(side) > 0 && width > 0)
        figures[layerKey(solder, false, false)] = { shape: "circle", width: um(width) };
    }
    const [x, y] = onBoard.map(via.x, via.y);
    (copperOf(netName(via.net) ?? "").vias ??= []).push({
      x,
      y,
      padstack: padstackName({
        ...(via.hole > 0 ? { drill: um(via.hole) } : {}),
        pads: figures,
        ...onPlanes(via.hole, true, via.plane, span, netName(via.net), false),
      }),
    });
  }

  // Footprints, built from their instances: components whose pads and drawings are the
  // same to within the grid's rounding share one entry; a component that differs gets its
  // own, under the next free name. An unrotated component on the top states its footprint
  // with no arithmetic, so those found the entries; the others follow in file order.
  const footprints: NonNullable<UniversalBoard["footprints"]> = {};
  const entries = new Map<
    string,
    Array<{ name: string; items: FootprintItem[]; quarterTurn: boolean; netTie: boolean }>
  >();
  const plain = (part: Part) => !part.frame.mirrored && part.rotation === 0;
  for (const part of [...parts.filter(plain), ...parts.filter((part) => !plain(part))]) {
    // a net tie joins the nets on all its pins on purpose
    const pins = [...new Set(part.pads.flatMap((pad) => (pad.pin ? [pad.pin] : [])))];
    const body: BoardFootprint = {
      pads: part.pads,
      ...(Object.keys(part.drawings).length ? { drawings: part.drawings } : {}),
      ...(part.netTie && pins.length > 1 ? { netTies: [pins] } : {}),
    };
    const items = footprintItems(body);
    const known = entries.get(part.name) ?? entries.set(part.name, []).get(part.name)!;
    const quarterTurn = part.rotation % 90 === 0;
    let entry = known.find(
      (one) =>
        one.netTie === part.netTie &&
        sameFootprint(items, one.items, sameWithin(quarterTurn && one.quarterTurn))
    );
    if (!entry) {
      const name = uniqueName(part.name, new Set(Object.keys(footprints)));
      entry = { name, items, quarterTurn, netTie: part.netTie };
      known.push(entry);
      footprints[entry.name] = body;
    }
    components[part.refdes].footprint = entry.name;
  }

  if (outline || cutouts.length) {
    const voids = cutouts.map((c) => framed(c.points, onBoard));
    const items = (drawings[outlineLayer] ??= []);
    if (outline && outline.closed !== false)
      items.unshift({ points: ring(outline), ...(voids.length ? { voids } : {}) });
    else {
      if (outline) items.unshift({ points: ring(outline), width: 0 });
      for (const points of voids) items.push({ points });
    }
  }

  const keepoutLayers = [...keepouts]
    .sort(([x], [y]) => layers.stack.indexOf(x) - layers.stack.indexOf(y))
    .map(([n, name]): BoardLayer => {
      const other = oppositeLayer(layers, n);
      const opposite = other === undefined || other === n ? undefined : keepouts.get(other);
      return { name, type: "drawing", ...(opposite ? { opposite } : {}) };
    });
  const nets: UniversalBoard["nets"] = {};
  for (const { NAME } of netRecords) {
    if (!NAME) continue;
    nets[NAME] = Object.fromEntries(pins.get(NAME) ?? []);
  }

  const classRecords = records(doc, "Classes6");
  if (typeof classRecords === "string") return classRecords;
  const pairRecords = records(doc, "DifferentialPairs6");
  if (typeof pairRecords === "string") return pairRecords;
  const stated = readRules(
    rules.map((r) => r.fields),
    classRecords,
    pairRecords,
    new Set(Object.keys(nets)),
    layers
  );
  leftOut.rules = stated.unstated;
  leftOut.danglingRules = stated.dangling;

  return {
    leftOut,
    board: {
      layers: [
        ...documentLayers(layers, held),
        ...keepoutLayers,
        ...(drawings[outlineLayer] ? [{ name: outlineLayer, type: "outline" as const }] : []),
      ],
      nets,
      components,
      ...(componentRecords.length ? { footprints } : {}),
      ...(Object.keys(padstacks).length ? { padstacks } : {}),
      ...(Object.keys(copper).length ? { copper } : {}),
      ...(Object.keys(drawings).length ? { drawings } : {}),
      ...(stated.rules ? { rules: stated.rules } : {}),
    },
  };
};
