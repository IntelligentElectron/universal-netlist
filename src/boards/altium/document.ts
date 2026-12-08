/**
 * An Altium .PcbDoc as a Universal Board document. So far: the layers, the outline, the
 * placed components and the net names. Lengths are micrometres, exact to the file's units,
 * relative to the board origin. docs/altium-pcbdoc-format.md is the authority for every
 * key and offset read.
 */

import { componentName, footprintName, OUTLINE_LAYER, uniqueName } from "../naming.js";
import { clean } from "../placement.js";
import type { OutlineContour } from "../types.js";
import type { BoardLayer, BoardPoint, UniversalBoard } from "../universal-board.js";
import {
  PRIMITIVE_STREAMS,
  readPrimitives,
  readStream,
  readTextRecords,
  type PcbDoc,
  type TextRecord,
} from "./pcbdoc.js";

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

/** Altium's own English name of a layer number, for a layer the board record does not name. */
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
 * of every layer number. A board that gives two layers one name gets `(2)` after the
 * later one, so each name is one layer.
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

  // Multi-Layer is every copper layer at once and is no layer of its own.
  const others: number[] = [];
  for (let n = LAYER.bottom + 1; n < LAYER.multiLayer; n++) if (!isPlaneLayer(n)) others.push(n);
  const enabled = (n: number) => !isMechanical(n) || board[`LAYER${n}MECHENABLED`] === "TRUE";
  // A mechanical layer that is switched off is named last, so a name it shares stays with the layer in use.
  const order = [...stack, ...others.filter(enabled), ...others.filter((n) => !enabled(n))];
  const names = new Map<number, string>();
  const taken = new Set<string>();
  for (const n of order) {
    const name = uniqueName(board[`LAYER${n}NAME`] || standardLayerName(n) || `Layer ${n}`, taken);
    names.set(n, name);
    taken.add(name);
  }
  return {
    stack,
    name: (layer) => names.get(layer) ?? standardLayerName(layer) ?? `Layer ${layer}`,
    named: order.filter(enabled).map((n) => [n, names.get(n)!] as const),
  };
};

/** The layers of the document: the copper stack top to bottom, then the other layers in use. */
const documentLayers = (layers: PcbDocLayers): BoardLayer[] => {
  const type = (n: number): BoardLayer["type"] => {
    if (n <= LAYER.bottom || isPlaneLayer(n)) return "copper";
    if (n === LAYER.topOverlay || n === LAYER.bottomOverlay) return "silkscreen";
    if (n === LAYER.topPaste || n === LAYER.bottomPaste) return "paste";
    if (n === LAYER.topSolder || n === LAYER.bottomSolder) return "soldermask";
    return "drawing";
  };
  // a mirrored footprint lands on the copper layer as far from the other side, and on the
  // other side's overlay, paste and mask
  const opposite = (n: number): number | undefined => {
    const k = layers.stack.indexOf(n);
    if (k >= 0) return layers.stack[layers.stack.length - 1 - k];
    return n >= LAYER.topOverlay && n <= LAYER.bottomSolder ? ((n - 1) ^ 1) + 1 : undefined;
  };
  return layers.named.map(([n, name]) => {
    const other = opposite(n);
    return {
      name,
      type: type(n),
      ...(isPlaneLayer(n) ? { plane: true as const } : {}),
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

/**
 * The designator each component shows on the board: the string of its designator text,
 * by component index. Texts6 block 0 holds the component at +7 and the designator flag
 * at +41; block 1 is the string, a length byte and that many characters.
 */
const shownDesignators = (doc: PcbDoc): Map<number, string> | string => {
  const shown = new Map<number, string>();
  const data = readStream(doc, "Texts6/Data");
  if (!data) return shown;
  const texts = readPrimitives(data, PRIMITIVE_STREAMS.Texts6);
  if (typeof texts === "string") return `Texts6: ${texts}`;
  for (const { blocks } of texts) {
    const [head, string] = blocks;
    if (head.length <= 41 || !head[41] || string.length < 1) continue;
    const component = head.readUInt16LE(7);
    if (!shown.has(component))
      shown.set(component, string.subarray(1, 1 + string[0]).toString("latin1"));
  }
  return shown;
};

export interface PcbDocDocument {
  readonly board: UniversalBoard;
  /** The components the file holds. */
  readonly componentCount: number;
}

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
  const shown = shownDesignators(doc);
  if (typeof shown === "string") return shown;

  // Positions are relative to the board origin, the frame Altium shows and its outputs use.
  const originX = milText(board.ORIGINX) || 0;
  const originY = milText(board.ORIGINY) || 0;
  const point = (x: number, y: number): [number, number] => [
    clean(x - originX) || 0, // never -0
    clean(y - originY) || 0,
  ];

  const layers = readLayers(board);
  if (!layers.stack.length) return "Board6 names no copper layer";
  const outline = readVertices(board, point);
  const [top, bottom] = [layers.stack[0], layers.stack.at(-1)!];
  // A component's layer is a copper layer: its own, or the outer copper layer of the side
  // whose overlay, paste or mask it names. A layer with no side is the top: the file places
  // such a component unmirrored.
  const componentLayer = (token: string | undefined): number => {
    const n = layerOfToken(token) ?? top;
    if (layers.stack.includes(n)) return n;
    const bottomSide = [LAYER.bottomOverlay, LAYER.bottomPaste, LAYER.bottomSolder] as number[];
    return bottomSide.includes(n) ? bottom : top;
  };

  const outlineLayer = uniqueName(OUTLINE_LAYER, new Set(layers.named.map(([, name]) => name)));
  const components: UniversalBoard["components"] = {};
  const footprints: NonNullable<UniversalBoard["footprints"]> = {};
  const taken = new Set<string>();
  let unnamed = 0;
  let unnamedFootprints = 0;
  componentRecords.forEach((c, index) => {
    // the designator shown on the board; where that text is empty, the schematic's
    const refdes = uniqueName(
      shown.get(index) || c.SOURCEDESIGNATOR || componentName(++unnamed),
      taken
    );
    taken.add(refdes);
    const footprint = c.PATTERN || footprintName(++unnamedFootprints);
    const [x, y] = point(milText(c.X), milText(c.Y));
    components[refdes] = {
      footprint,
      layer: layers.name(componentLayer(c.LAYER)),
      x,
      y,
      rotation: textNumber(c.ROTATION) || 0,
    };
    footprints[footprint] = { pads: [] };
  });

  return {
    componentCount: componentRecords.length,
    board: {
      layers: [
        ...documentLayers(layers),
        ...(outline ? [{ name: outlineLayer, type: "outline" as const }] : []),
      ],
      nets: Object.fromEntries(netRecords.filter((n) => n.NAME).map((n) => [n.NAME, {}])),
      components,
      ...(componentRecords.length ? { footprints } : {}),
      ...(outline
        ? {
            drawings: {
              [outlineLayer]: [
                outline.closed === false
                  ? { points: ring(outline), width: 0 }
                  : { points: ring(outline) },
              ],
            },
          }
        : {}),
    },
  };
};
