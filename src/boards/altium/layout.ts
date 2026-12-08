/**
 * The board model of an Altium .PcbDoc: copper layers, outline, components and
 * nets. Lengths are returned in microns, rounded, relative to the board origin.
 * docs/altium-pcbdoc-format.md is the authority for every key and offset read.
 */

import { boardOutline } from "../geometry.js";
import type { BoardComponent, BoardLayout, BoardNet } from "../model.js";
import type { OutlineContour } from "../types.js";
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
  n >= LAYER.firstMechanical && n <= LAYER.lastMechanical;

/** Altium's own English name of a layer number, used when a board names two layers alike. */
const standardLayerName = (n: number): string | undefined => {
  if (n === LAYER.top) return "Top Layer";
  if (n === LAYER.bottom) return "Bottom Layer";
  if (n > LAYER.top && n < LAYER.bottom) return `Mid-Layer ${n - 1}`;
  if (isPlaneLayer(n)) return `Internal Plane ${n - LAYER.firstPlane + 1}`;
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
 * of every layer number. A board that gives two layers one name gets Altium's
 * standard name appended to the later one, so each name is one layer.
 */
export interface PcbDocLayers {
  /** Layer numbers of the copper stack, top to bottom. */
  readonly stack: readonly number[];
  readonly name: (layer: number) => string;
  /** The layers in use, stack first: number and display name. */
  readonly named: ReadonlyArray<readonly [number, string]>;
}

/**
 * The layer a text record names by a token (`TOP`, `MID3`, `MECHANICAL13`), as a
 * layer number. Undefined for a token the specification does not list.
 */
export const layerOfToken = (token: string | undefined): number | undefined => {
  const [, word, digits] = /^([A-Z]+?)(\d*)$/.exec(token ?? "") ?? [];
  const n = Number(digits);
  if (word === "MID" && n >= 1 && n <= 30) return LAYER.top + n;
  if (word === "PLANE" && n >= 1 && n <= 16) return LAYER.firstPlane + n - 1;
  if (word === "MECHANICAL" && n >= 1 && n <= 16) return LAYER.firstMechanical + n - 1;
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

  const others: number[] = [];
  for (let n = LAYER.bottom + 1; n <= LAYER.multiLayer; n++) if (!isPlaneLayer(n)) others.push(n);
  const enabled = (n: number) => !isMechanical(n) || board[`LAYER${n}MECHENABLED`] === "TRUE";
  // A mechanical layer that is switched off is named last, so a name it shares stays with the layer in use.
  const order = [...stack, ...others.filter(enabled), ...others.filter((n) => !enabled(n))];
  const names = new Map<number, string>();
  const taken = new Set<string>();
  for (const n of order) {
    const standard = standardLayerName(n) ?? `Layer ${n}`;
    const own = board[`LAYER${n}NAME`] ?? standard;
    const name = taken.has(own) ? `${own} (${standard})` : own;
    names.set(n, name);
    taken.add(name);
  }
  return {
    stack,
    name: (layer) => names.get(layer) ?? standardLayerName(layer) ?? `Layer ${layer}`,
    named: order.filter(enabled).map((n) => [n, names.get(n)!] as const),
  };
};

/** The layer groups of the model: one per family of layers. */
const layerGroups = (layers: PcbDocLayers): BoardLayout["layers"] => {
  const family = (n: number): string => {
    if (isPlaneLayer(n)) return "PLANE";
    if (n <= LAYER.bottom) return "COPPER";
    if (n === LAYER.topOverlay || n === LAYER.bottomOverlay) return "OVERLAY";
    if (n === LAYER.topPaste || n === LAYER.bottomPaste) return "PASTE";
    if (n === LAYER.topSolder || n === LAYER.bottomSolder) return "SOLDER MASK";
    if (isMechanical(n)) return "MECHANICAL";
    return "OTHER";
  };
  const groups = new Map<string, string[]>();
  for (const [n, name] of layers.named) {
    const f = family(n);
    groups.set(f, [...(groups.get(f) ?? []), name]);
  }
  return [...groups].map(([cls, subclasses]) => ({ class: cls, subclasses }));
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

/** Read a .PcbDoc into the board model, or return an error message. */
export const readPcbDocLayout = (doc: PcbDoc): BoardLayout | string => {
  const boards = records(doc, "Board6");
  if (typeof boards === "string") return boards;
  const board = boards[0];
  if (!board) return "Board6 holds no record";
  const netRecords = records(doc, "Nets6");
  if (typeof netRecords === "string") return netRecords;
  const componentRecords = records(doc, "Components6");
  if (typeof componentRecords === "string") return componentRecords;

  // Positions are relative to the board origin, the frame Altium shows and its outputs use.
  const originX = milText(board.ORIGINX) || 0;
  const originY = milText(board.ORIGINY) || 0;
  const point = (x: number, y: number): [number, number] => [
    Math.round(x - originX) || 0, // never -0
    Math.round(y - originY) || 0,
  ];

  const layers = readLayers(board);
  const copperLayers = layers.stack.map((n) => ({ name: layers.name(n), plane: isPlaneLayer(n) }));
  const outline = readVertices(board, point);

  const components: BoardComponent[] = componentRecords.map((c) => {
    const [x, y] = point(milText(c.X), milText(c.Y));
    return {
      refdes: c.SOURCEDESIGNATOR ?? "",
      packageRef: c.PATTERN ?? "",
      x,
      y,
      rotation: textNumber(c.ROTATION) || 0,
      layer: layers.name(layerOfToken(c.LAYER) ?? LAYER.top),
      pads: [],
    };
  });

  const nets: BoardNet[] = netRecords.map((n) => ({
    name: n.NAME ?? "",
    pins: [],
    tracks: [],
    vias: [],
    shapes: [],
  }));

  return {
    copperLayers,
    layers: layerGroups(layers),
    components,
    nets,
    items: [],
    footprints: [],
    padstacks: [],
    drc: { markers: [], checks: {} },
    films: [],
    ...(outline ? { outline: boardOutline([outline]) } : {}),
  };
};
