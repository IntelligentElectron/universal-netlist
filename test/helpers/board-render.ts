/**
 * A small renderer for the board render test: it draws one film of a board twice, from the
 * board's Universal Board document and from the Gerber file the design ships with, on the
 * same pixel grid, and counts where the two pictures differ.
 *
 * Test code only. It draws filled pixels, sampled at pixel centres; a text is drawn from the
 * strokes its document states, and one that states none is not drawn.
 */

import { placer } from "../../src/boards/placement.js";
import type { BoardPad, BoardPoint, UniversalBoard } from "../../src/boards/universal-board.js";
import {
  isBottom,
  netsByPin,
  placedDrawings,
  placedPads,
  type Figure,
} from "../../src/boards/view.js";

type XY = readonly [number, number];

// =============================================================================
// The pixel grid
// =============================================================================

/** A picture of a rectangle of the board, in micrometres, one byte per pixel. */
export class Raster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;

  constructor(
    readonly minX: number,
    readonly minY: number,
    maxX: number,
    maxY: number,
    /** The side of a pixel, in micrometres. */
    readonly pixel: number
  ) {
    this.width = Math.ceil((maxX - minX) / pixel);
    this.height = Math.ceil((maxY - minY) / pixel);
    this.data = new Uint8Array(this.width * this.height);
  }

  like(): Raster {
    return new Raster(
      this.minX,
      this.minY,
      this.minX + this.width * this.pixel,
      this.minY + this.height * this.pixel,
      this.pixel
    );
  }

  private col = (x: number) => (x - this.minX) / this.pixel - 0.5;
  private row = (y: number) => (y - this.minY) / this.pixel - 0.5;

  /** A line of `width` with round ends; a point when the two ends meet. */
  stroke(a: XY, b: XY, width: number, value: number): void {
    // a line thinner than a pixel's diagonal is drawn that wide, so no line falls between pixel centres
    const r = Math.max(width, this.pixel * Math.SQRT2) / 2;
    const [c0, c1] = [this.col(Math.min(a[0], b[0]) - r), this.col(Math.max(a[0], b[0]) + r)];
    const [r0, r1] = [this.row(Math.min(a[1], b[1]) - r), this.row(Math.max(a[1], b[1]) + r)];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const len2 = dx * dx + dy * dy;
    for (let j = Math.max(0, Math.ceil(r0)); j <= Math.min(this.height - 1, Math.floor(r1)); j++) {
      const y = this.minY + (j + 0.5) * this.pixel;
      for (let i = Math.max(0, Math.ceil(c0)); i <= Math.min(this.width - 1, Math.floor(c1)); i++) {
        const x = this.minX + (i + 0.5) * this.pixel;
        const t = len2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2)) : 0;
        const [ex, ey] = [x - a[0] - t * dx, y - a[1] - t * dy];
        if (ex * ex + ey * ey <= r * r) this.data[j * this.width + i] = value;
      }
    }
  }

  /** Fill the rings by the even-odd rule: a ring inside another is a hole. */
  fill(rings: ReadonlyArray<readonly XY[]>, value: number): void {
    let [lo, hi] = [Infinity, -Infinity];
    for (const ring of rings)
      for (const [, y] of ring) {
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
    const crossings: number[] = [];
    for (
      let j = Math.max(0, Math.ceil(this.row(lo)));
      j <= Math.min(this.height - 1, Math.floor(this.row(hi)));
      j++
    ) {
      const y = this.minY + (j + 0.5) * this.pixel;
      crossings.length = 0;
      for (const ring of rings)
        for (let k = 0; k < ring.length; k++) {
          const [p, q] = [ring[k], ring[(k + 1) % ring.length]];
          if (p[1] <= y !== q[1] <= y)
            crossings.push(p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]));
        }
      crossings.sort((m, n) => m - n);
      for (let k = 0; k + 1 < crossings.length; k += 2) {
        const from = Math.max(0, Math.ceil(this.col(crossings[k])));
        const to = Math.min(this.width - 1, Math.floor(this.col(crossings[k + 1])));
        if (from <= to) this.data.fill(value, j * this.width + from, j * this.width + to + 1);
      }
    }
  }

  /** Set the pixels of a box. */
  box(minX: number, minY: number, maxX: number, maxY: number, value: number): void {
    this.fill(
      [
        [
          [minX, minY],
          [maxX, minY],
          [maxX, maxY],
          [minX, maxY],
        ],
      ],
      value
    );
  }
}

/** The points of an arc from `from` to `to` around `centre`, `from` left out. A full circle when the two meet. */
export const arcPoints = (from: XY, to: XY, centre: XY, clockwise: boolean, step: number): XY[] => {
  const radius = Math.hypot(from[0] - centre[0], from[1] - centre[1]);
  const start = Math.atan2(from[1] - centre[1], from[0] - centre[0]);
  let sweep = Math.atan2(to[1] - centre[1], to[0] - centre[0]) - start;
  if (clockwise) {
    if (sweep >= -1e-12) sweep -= 2 * Math.PI;
  } else if (sweep <= 1e-12) sweep += 2 * Math.PI;
  // the chord stays within `step` of the arc
  const each = 2 * Math.acos(Math.max(0, 1 - step / Math.max(radius, step)));
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / Math.max(each, 0.01)));
  const out: XY[] = [];
  for (let k = 1; k < count; k++) {
    const angle = start + (sweep * k) / count;
    out.push([centre[0] + radius * Math.cos(angle), centre[1] + radius * Math.sin(angle)]);
  }
  out.push(to);
  return out;
};

/** A document path as straight segments. A closed path's arc at its first point comes from its last. */
export const flatten = (points: readonly BoardPoint[], closed: boolean, step: number): XY[] => {
  const out: XY[] = [];
  const arc = (k: number) => {
    const point = points[k];
    const from = points[(k + points.length - 1) % points.length];
    if (point.length === 5)
      out.push(
        ...arcPoints(
          [from[0], from[1]],
          [point[0], point[1]],
          [point[2], point[3]],
          point[4] === "cw",
          step
        )
      );
    else out.push([point[0], point[1]]);
  };
  if (closed) for (let k = 0; k < points.length; k++) arc(k);
  else {
    out.push([points[0][0], points[0][1]]);
    for (let k = 1; k < points.length; k++) arc(k);
  }
  return out;
};

// =============================================================================
// A film drawn from the document
// =============================================================================

export interface FilmOptions {
  /** The width a line of width 0 is plotted with, in micrometres: the film's own setting. */
  undefinedLineWidth: number;
  /**
   * The film leaves out the unconnected pads of its copper layers, as a layer with
   * `unconnectedPads: false` does: for a board whose file does not hold the setting.
   */
  suppressUnconnectedPads?: boolean;
  /** Receives a box around each text the film holds: text strokes are not drawn. */
  texts?: Raster;
}

/** A straight line as a film draws it: its two ends and its width, in micrometres. */
export type Draw = readonly [XY, XY, number];

/**
 * What a film draws, as the Gerber header names it: `ETCH/TOP`, `PIN/TOP`, `VIA CLASS/TOP`,
 * `BOARD GEOMETRY/OUTLINE`. `PLANE/<layer>` is the film of a negative layer.
 */
export const drawFilm = (
  board: UniversalBoard,
  filmLayers: readonly string[],
  target: Raster,
  options: FilmOptions
): { texts: number; undrawn: string[]; textStrokes: Draw[] } => {
  // what the figures below draw on: the film, or for a while a sheet of its size
  let raster = target;
  const step = raster.pixel / 4;
  const copper = new Set(board.layers.filter((l) => l.type === "copper").map((l) => l.name));
  const opposite = new Map(board.layers.map((l) => [l.name, l.opposite]));
  const undrawn: string[] = [];
  /** Every line of every text drawn, on the picture or off it. */
  const textStrokes: Draw[] = [];
  let texts = 0;

  const line = (points: readonly BoardPoint[], width: number, into?: Draw[]) => {
    const path = flatten(points, false, step);
    const w = width || options.undefinedLineWidth;
    // a film whose undefined line width is 0 leaves lines of no width out
    if (!w) return;
    for (let k = 0; k + 1 < path.length; k++) {
      raster.stroke(path[k], path[k + 1], w, 1);
      into?.push([path[k], path[k + 1], w]);
    }
    if (path.length === 1) raster.stroke(path[0], path[0], w, 1);
  };
  const area = (points: readonly BoardPoint[], voids: ReadonlyArray<readonly BoardPoint[]> = []) =>
    raster.fill(
      [flatten(points, true, step), ...voids.map((ring) => flatten(ring, true, step))],
      1
    );
  /** `edge`: an area of an outline layer, which a film plots as the line around it. */
  const figure = (drawn: Figure, edge = false) => {
    if ("text" in drawn) {
      texts++;
      // a text that states its strokes is drawn, and compared like any line
      if (drawn.shapes) {
        for (const shape of drawn.shapes)
          if ("width" in shape) line(shape.points, shape.width, textStrokes);
          else area(shape.points, shape.voids);
        return;
      }
      // a generous box along the text's direction: its length either way from its anchor
      // (so no justification or mirror matters), and its height around its baseline
      const length =
        drawn.text.length * ((drawn.charWidth ?? drawn.height) + (drawn.spacing ?? 0)) * 1.2 +
        drawn.height;
      const at = placer({ x: drawn.x, y: drawn.y, rotation: drawn.rotation ?? 0 }, false);
      const h = drawn.height;
      options.texts?.fill(
        [[at(-length, -0.6 * h), at(length, -0.6 * h), at(length, 1.6 * h), at(-length, 1.6 * h)]],
        1
      );
    } else if ("width" in drawn) line(drawn.points, drawn.width);
    else if (edge && !options.undefinedLineWidth) return;
    else if (edge)
      for (const ring of [drawn.points, ...(drawn.voids ?? [])]) {
        const path = flatten(ring, true, step);
        for (let k = 0; k < path.length; k++)
          raster.stroke(path[k], path[(k + 1) % path.length], options.undefinedLineWidth, 1);
      }
    else area(drawn.points, drawn.voids);
  };

  /** A pad figure at a placed position: its own offset, the mirror of a bottom mount, then the turn. */
  const pad = (shape: BoardPad, x: number, y: number, rotation: number, mirrored: boolean) => {
    const own = placer({ x: shape.x ?? 0, y: shape.y ?? 0, rotation: shape.rotation ?? 0 }, false);
    const placed = placer({ x, y, rotation }, mirrored);
    const at = (px: number, py: number): XY => placed(...own(px, py));
    const ring = (local: XY[]) => raster.fill([local.map(([px, py]) => at(px, py))], 1);
    if (shape.shape === "circle") raster.stroke(at(0, 0), at(0, 0), shape.width, 1);
    else if (shape.shape === "oval") {
      const [w, h] = [shape.width, shape.height];
      const half = Math.abs(w - h) / 2;
      const ends: [XY, XY] =
        w >= h
          ? [
              [-half, 0],
              [half, 0],
            ]
          : [
              [0, -half],
              [0, half],
            ];
      raster.stroke(at(...ends[0]), at(...ends[1]), Math.min(w, h), 1);
    } else if (shape.shape === "rectangle" || shape.shape === "roundrect") {
      const [w, h] = [shape.width / 2, shape.height / 2];
      const r = shape.shape === "roundrect" ? Math.min(shape.radius, w, h) : 0;
      // two crossed rectangles and a disc in each corner
      for (const [a, b] of r
        ? [
            [w - r, h],
            [w, h - r],
          ]
        : [[w, h]])
        ring([
          [-a, -b],
          [a, -b],
          [a, b],
          [-a, b],
        ]);
      if (r)
        for (const [sx, sy] of [
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ])
          raster.stroke(at(sx * (w - r), sy * (h - r)), at(sx * (w - r), sy * (h - r)), 2 * r, 1);
    } else if (shape.shape === "polygon") {
      const rings = [shape.points, ...(shape.voids ?? [])].map((points) => {
        // a mirror turns an arc the other way: flatten in the pad's frame, then place
        return flatten(points, true, step).map(([px, py]) => at(px, py));
      });
      raster.fill(rings, 1);
    }
  };

  /** The document's name for a pad layer the film names by class and subclass. */
  const named = new Set(board.layers.map((l) => l.name));
  const padLayer = (subclass: string, cls = "PIN") =>
    copper.has(subclass) || (named.has(subclass) && !named.has(`${cls}/${subclass}`))
      ? subclass
      : `${cls}/${subclass}`;

  const nets = netsByPin(board);
  /** Whether something on the layer connects to a pad of this net centred here. */
  const connected = (
    net: string | undefined,
    layer: string,
    x: number,
    y: number,
    reach: number
  ) => {
    const copperOf = net === undefined ? undefined : board.copper?.[net];
    if (!copperOf) return false;
    for (const track of copperOf.tracks ?? [])
      if (track.layer === layer)
        for (const point of track.points)
          if (Math.hypot(point[0] - x, point[1] - y) <= reach) return true;
    // a pour connects a pad it touches: the pad's centre or a point of its rim is in the pour
    const probes: Array<[number, number]> = [[x, y]];
    for (let k = 0; k < 8; k++)
      probes.push([
        x + reach * Math.cos((k * Math.PI) / 4),
        y + reach * Math.sin((k * Math.PI) / 4),
      ]);
    for (const pour of copperOf.pours ?? []) {
      if (pour.layer !== layer) continue;
      const rings = [pour.points, ...(pour.voids ?? [])].map((ring) => flatten(ring, true, step));
      for (const [px, py] of probes) {
        let inside = false;
        for (const flat of rings)
          for (let k = 0; k < flat.length; k++) {
            const [p, q] = [flat[k], flat[(k + 1) % flat.length]];
            if (
              p[1] <= py !== q[1] <= py &&
              px < p[0] + ((py - p[1]) / (q[1] - p[1])) * (q[0] - p[0])
            )
              inside = !inside;
          }
        if (inside) return true;
      }
    }
    return false;
  };
  /** The first and last copper layer a padstack has a pad on: a film keeps those pads. */
  const order = board.layers.filter((l) => l.type === "copper").map((l) => l.name);
  const ends = (padstack: string) => {
    const on = order.filter((name) => board.padstacks?.[padstack]?.pads[name]);
    return [on[0], on[on.length - 1]];
  };
  const reachOf = (shape: BoardPad) =>
    "width" in shape ? Math.max(shape.width, "height" in shape ? shape.height : 0) / 2 : 0;
  const leavesOut = new Set(
    board.layers.filter((l) => l.unconnectedPads === false).map((l) => l.name)
  );
  const kept = (
    padstack: string,
    shape: BoardPad,
    net: string | undefined,
    layer: string,
    x: number,
    y: number,
    /** The layer as the padstack names it: the opposite one for a bottom mount. */
    key = layer
  ) =>
    !(options.suppressUnconnectedPads || leavesOut.has(layer)) ||
    !copper.has(layer) ||
    ends(padstack).includes(key) ||
    connected(net, layer, x, y, reachOf(shape));

  for (const name of filmLayers) {
    const [cls, subclass] = [name.slice(0, name.indexOf("/")), name.slice(name.indexOf("/") + 1)];
    if (cls === "ETCH") {
      for (const net of Object.values(board.copper ?? {})) {
        for (const track of net.tracks ?? [])
          if (track.layer === subclass) line(track.points, track.width);
        for (const pour of net.pours ?? [])
          if (pour.layer === subclass) area(pour.points, pour.voids);
      }
      for (const drawn of board.drawings?.[subclass] ?? []) figure(drawn);
    } else if (cls === "PIN") {
      const layer = padLayer(subclass);
      for (const [refdes, component] of Object.entries(board.components)) {
        const mirrored = isBottom(board, component.layer);
        // a bottom mount replaces each layer its padstacks name by that layer's opposite
        const key = mirrored ? (opposite.get(layer) ?? layer) : layer;
        for (const placed of placedPads(board, refdes, nets)) {
          const shape = board.padstacks?.[placed.padstack]?.pads[key];
          if (shape && kept(placed.padstack, shape, placed.net, layer, placed.x, placed.y, key))
            pad(shape, placed.x, placed.y, placed.rotation ?? 0, mirrored);
        }
      }
      // a pin of a symbol with no reference designator is in the document as a via on no net
      for (const via of board.copper?.[""]?.vias ?? []) {
        const shape = board.padstacks?.[via.padstack]?.pads[layer];
        if (shape && kept(via.padstack, shape, undefined, layer, via.x, via.y))
          pad(shape, via.x, via.y, via.rotation ?? 0, false);
      }
    } else if (cls === "VIA CLASS") {
      const layer = padLayer(subclass, "VIA CLASS");
      for (const [net, conductors] of Object.entries(board.copper ?? {}))
        for (const via of conductors.vias ?? []) {
          const shape = board.padstacks?.[via.padstack]?.pads[layer];
          if (shape && kept(via.padstack, shape, net || undefined, layer, via.x, via.y))
            pad(shape, via.x, via.y, via.rotation ?? 0, false);
        }
    } else if (cls === "PLANE") {
      // A negative layer's film is the copper removed: what is drawn on the layer, and at each
      // hole the thermal where a pour of the hole's net holds it, the antipad anywhere else.
      // A hole whose centre is on a drawn figure is in removed copper, so no pour holds it.
      const removed = target.like();
      raster = removed;
      for (const drawn of board.drawings?.[subclass] ?? []) figure(drawn);
      for (const refdes of Object.keys(board.components))
        for (const placed of placedDrawings(board, refdes))
          if (placed.layer === subclass) figure(placed.figure);
      const held = (net: string | undefined, x: number, y: number) => {
        const [col, row] = [
          Math.floor((x - removed.minX) / removed.pixel),
          Math.floor((y - removed.minY) / removed.pixel),
        ];
        const cut =
          col >= 0 && row >= 0 && col < removed.width && row < removed.height
            ? removed.data[row * removed.width + col]
            : 0;
        return !cut && connected(net, subclass, x, y, 0);
      };
      raster = target;
      for (let k = 0; k < removed.data.length; k++) if (removed.data[k]) target.data[k] = 1;
      const hole = (
        placed: { padstack: string; x: number; y: number; rotation?: number },
        net: string | undefined,
        mirrored: boolean
      ) => {
        const stack = board.padstacks?.[placed.padstack];
        const key = mirrored ? (opposite.get(subclass) ?? subclass) : subclass;
        const shape = held(net, placed.x, placed.y)
          ? stack?.thermals?.[key]
          : stack?.antipads?.[key];
        if (shape) pad(shape, placed.x, placed.y, placed.rotation ?? 0, mirrored);
      };
      for (const [refdes, component] of Object.entries(board.components))
        for (const placed of placedPads(board, refdes, nets))
          hole(placed, placed.net, isBottom(board, component.layer));
      for (const [net, conductors] of Object.entries(board.copper ?? {}))
        for (const via of conductors.vias ?? []) hole(via, net, false);
    } else {
      const layer = name;
      const type = board.layers.find((l) => l.name === layer)?.type;
      if (!type) {
        undrawn.push(name);
        continue;
      }
      for (const drawn of board.drawings?.[layer] ?? []) figure(drawn, type === "outline");
      for (const refdes of Object.keys(board.components))
        for (const placed of placedDrawings(board, refdes))
          if (placed.layer === layer) figure(placed.figure);
    }
  }
  return { texts, undrawn, textStrokes };
};

// =============================================================================
// A film drawn from its Gerber file (RS-274X, as the fixture sets use it)
// =============================================================================

interface Aperture {
  kind: "C" | "R" | "O" | "macro";
  /** Micrometres. */
  size: number[];
  macro?: number[][];
}

export interface GerberFilm {
  film: string;
  layoutName: string;
  layers: string[];
  mode: string;
  /** Micrometres. */
  undefinedLineWidth: number;
  /** What the file uses that this reader does not draw. */
  unsupported: string[];
  /** Every line the file draws with a round aperture, on the picture or off it. */
  draws: Draw[];
  /** The smallest step of the file's coordinates, in micrometres. */
  resolution: number;
}

const header = (text: string, key: string) =>
  text.match(new RegExp(`G04 ${key}:\\s*(.*?)\\*`))?.[1].trim() ?? "";

/** Read a film's header, and draw the film when a raster is given. */
export const drawGerber = (text: string, raster?: Raster): GerberFilm => {
  const head = text.slice(0, text.indexOf("end FILE IDENTIFICATION") + 1 || 4000);
  const unsupported = new Set<string>();
  const inch = /MOIN\*/.test(text);
  const unit = inch ? 25400 : 1000;
  const film: GerberFilm = {
    film: header(head, "Film Name"),
    layoutName: header(head, "Layout Name"),
    layers: [...head.matchAll(/G04 Layer:\s*(.*?)\*/g)].map((m) => m[1].trim()),
    mode: header(head, "Mode"),
    // the header states it in mils or millimetres, as the film's unit
    undefinedLineWidth: Number(header(head, "UndefLineWidth")) * (inch ? 25.4 : 1000),
    unsupported: [],
    draws: [],
    resolution: 0,
  };
  if (!raster) return film;

  const format = text.match(/FS([LT]?)([AI])X(\d)(\d)Y\d\d\*/);
  if (!format || format[2] !== "A") throw new Error(`${film.film}: no absolute coordinate format`);
  const [whole, decimals] = [Number(format[3]), Number(format[4])];
  film.resolution = unit / 10 ** decimals;
  const coordinate = (digits: string): number => {
    const negative = digits.startsWith("-");
    let body = digits.replace(/^[+-]/, "");
    // trailing zeros omitted: pad on the right to the full width
    if (format[1] === "T") body = body.padEnd(whole + decimals, "0");
    return ((negative ? -1 : 1) * Number(body) * unit) / 10 ** decimals;
  };

  // a macro's primitives as written: a number may be a parameter (`$1`) or a sum of them
  const macros = new Map<string, string[][]>();
  const apertures = new Map<number, Aperture>();
  const step = raster.pixel / 4;
  let [x, y] = [0, 0];
  let aperture: Aperture | undefined;
  let mode: 1 | 2 | 3 = 1;
  let multiQuadrant = false;
  let dark = 1;
  let region: XY[][] | undefined;
  let lastOp = 1;

  const flash = (ap: Aperture) => {
    const [w, h] = ap.size;
    if (ap.kind === "C") raster.stroke([x, y], [x, y], w, dark);
    else if (ap.kind === "R") raster.box(x - w / 2, y - h / 2, x + w / 2, y + h / 2, dark);
    else if (ap.kind === "O") {
      const half = Math.abs(w - h) / 2;
      if (w >= h) raster.stroke([x - half, y], [x + half, y], h, dark);
      else raster.stroke([x, y - half], [x, y + half], w, dark);
    } else
      for (const p of ap.macro!) {
        const value = p[1] ? dark : 0;
        const turn = (angle: number, px: number, py: number): XY => {
          const [c, s] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
          return [x + (px * c - py * s) * unit, y + (px * s + py * c) * unit];
        };
        if (p[0] === 1) {
          const centre = turn(p[5] ?? 0, p[3], p[4]);
          raster.stroke(centre, centre, p[2] * unit, value);
        } else if (p[0] === 4) {
          const count = p[2];
          const angle = p[5 + 2 * count] ?? 0;
          const ring: XY[] = [];
          for (let k = 0; k < count; k++) ring.push(turn(angle, p[3 + 2 * k], p[4 + 2 * k]));
          raster.fill([ring], value);
        } else if (p[0] === 20) {
          const [width, x1, y1, x2, y2, angle] = [p[2], p[3], p[4], p[5], p[6], p[7] ?? 0];
          const length = Math.hypot(x2 - x1, y2 - y1) || 1;
          const [nx, ny] = [
            (-(y2 - y1) / length) * (width / 2),
            ((x2 - x1) / length) * (width / 2),
          ];
          raster.fill(
            [
              [
                turn(angle, x1 + nx, y1 + ny),
                turn(angle, x2 + nx, y2 + ny),
                turn(angle, x2 - nx, y2 - ny),
                turn(angle, x1 - nx, y1 - ny),
              ],
            ],
            value
          );
        } else if (p[0] === 21) {
          const [w2, h2, cx, cy, angle] = [p[2] / 2, p[3] / 2, p[4], p[5], p[6] ?? 0];
          raster.fill(
            [
              [
                turn(angle, cx - w2, cy - h2),
                turn(angle, cx + w2, cy - h2),
                turn(angle, cx + w2, cy + h2),
                turn(angle, cx - w2, cy + h2),
              ],
            ],
            value
          );
        } else if (p[0] === 5) {
          // a regular polygon: vertices, centre, the diameter of the circle around it, rotation
          const [count, cx, cy, radius, angle] = [p[2], p[3], p[4], p[5] / 2, p[6] ?? 0];
          const ring: XY[] = [];
          for (let k = 0; k < count; k++) {
            const a = (2 * Math.PI * k) / count;
            ring.push(turn(angle, cx + radius * Math.cos(a), cy + radius * Math.sin(a)));
          }
          raster.fill([ring], value);
        } else if (p[0] === 7) {
          // a thermal: a ring between two diameters, cut by a cross of the given thickness
          const [cx, cy, outer, inner, half, angle] = [
            p[1],
            p[2],
            p[3] / 2,
            p[4] / 2,
            p[5] / 2,
            p[6] ?? 0,
          ];
          for (let quarter = 0; quarter < 4; quarter++) {
            const ring: XY[] = [];
            for (const [radius, back] of [
              [outer, false],
              [inner, true],
            ] as const) {
              const cut = Math.asin(Math.min(1, half / radius));
              for (let k = 0; k <= 24; k++) {
                const t = back ? 1 - k / 24 : k / 24;
                const a = quarter * (Math.PI / 2) + cut + t * (Math.PI / 2 - 2 * cut);
                ring.push(turn(angle, cx + radius * Math.cos(a), cy + radius * Math.sin(a)));
              }
            }
            raster.fill([ring], dark);
          }
        } else unsupported.add(`macro primitive ${p[0]}`);
      }
  };

  /** The points from the current point to `to`: one for a line, more for an arc. */
  const path = (to: XY, i: number, j: number): XY[] => {
    if (mode === 1) return [to];
    let centre: XY = [x + i, y + j];
    if (!multiQuadrant) {
      // single quadrant: the offsets are unsigned, and the centre is the one both ends are equally far from
      let best = Infinity;
      for (const [si, sj] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        const c: XY = [x + si * Math.abs(i), y + sj * Math.abs(j)];
        const miss = Math.abs(
          Math.hypot(x - c[0], y - c[1]) - Math.hypot(to[0] - c[0], to[1] - c[1])
        );
        if (miss < best) [best, centre] = [miss, c];
      }
    }
    return arcPoints([x, y], to, centre, mode === 2, step);
  };

  for (const raw of text.split("*")) {
    const block = raw.replace(/[\r\n%]/g, "").trim();
    if (!block || block.startsWith("G04")) continue;
    let m: RegExpMatchArray | null;
    if ((m = block.match(/^AM(\w+)$/))) {
      macros.set(m[1], []);
      continue;
    }
    if (/^0 /.test(block)) continue; // a comment inside a macro
    if (/^\d+,/.test(block)) {
      // a macro primitive: its code, then its numbers
      [...macros.values()].at(-1)?.push(block.split(",").filter(Boolean));
      continue;
    }
    if ((m = block.match(/^ADD(\d+)(\w+?)(?:,(.*))?$/))) {
      const size = (m[3] ?? "")
        .split("X")
        .filter(Boolean)
        .map((v) => Number(v) * unit);
      const kind = m[2];
      // a regular polygon, with no hole: the diameter around it, its vertices, its rotation
      const polygon =
        kind === "P" && size.length <= 3 ? (m[3] ?? "").split("X").map(Number) : undefined;
      if (polygon)
        apertures.set(Number(m[1]), {
          kind: "macro",
          size: [],
          macro: [[5, 1, polygon[1], 0, 0, polygon[0], polygon[2] ?? 0]],
        });
      else if (!macros.has(kind) && ((kind === "C" && size.length > 1) || size.length > 2))
        unsupported.add("aperture hole");
      if (polygon) continue;
      if (kind === "C" || kind === "R" || kind === "O")
        apertures.set(Number(m[1]), { kind, size: [size[0], size[1] ?? size[0]] });
      else if (macros.has(kind)) {
        // each number with the aperture's parameters in place of `$n`, sums and products worked out
        const given = (m[3] ?? "").split("X").map(Number);
        const value = (word: string): number => {
          const plain = word
            .replace(/\$(\d+)/g, (_, n) => `(${given[Number(n) - 1] ?? 0})`)
            .replace(/x/gi, "*");
          if (!/^[\d.+\-*/() eE]+$/.test(plain)) return NaN;
          return Number(new Function(`return ${plain}`)());
        };
        const macro = macros.get(kind)!.map((words) => words.map(value));
        if (macro.some((numbers) => numbers.some(Number.isNaN)))
          unsupported.add(`macro expression in ${kind}`);
        apertures.set(Number(m[1]), { kind: "macro", size: [], macro });
      } else unsupported.add(`aperture ${kind}`);
      continue;
    }
    if (block === "LPD" || block === "LPC") {
      dark = block === "LPD" ? 1 : 0;
      continue;
    }
    // attributes: what a file says of itself, its apertures and its objects, which draws nothing
    if (/^T[FAOD]/.test(block)) continue;
    // the picture as plotted: any rotation, mirror, offset, scale, repeat or negative image is not drawn
    if (
      /^(FS|MO|IN|LN|IR0$|IPPOS$|MIA0B0$|OFA0(\.0+)?B0(\.0+)?$|SFA1(\.0+)?B1(\.0+)?$)/.test(block)
    )
      continue;
    if (/^(IR|IP|OF|MI|SF|AS|SR)/.test(block)) {
      unsupported.add(block);
      continue;
    }
    if (block === "M02" || block === "M00") break;

    let rest = block;
    while ((m = rest.match(/^G(\d\d)/))) {
      const code = Number(m[1]);
      if (code >= 1 && code <= 3) mode = code as 1 | 2 | 3;
      else if (code === 74) multiQuadrant = false;
      else if (code === 75) multiQuadrant = true;
      else if (code === 36) region = [];
      else if (code === 37) {
        for (const contour of region ?? []) if (contour.length > 2) raster.fill([contour], dark);
        region = undefined;
      } else if (code !== 54 && code !== 55 && code !== 70 && code !== 71 && code !== 90)
        unsupported.add(`G${m[1]}`);
      rest = rest.slice(3);
    }
    if (!rest) continue;
    if ((m = rest.match(/^D(\d+)$/)) && Number(m[1]) >= 10) {
      aperture = apertures.get(Number(m[1]));
      if (!aperture) unsupported.add(`aperture D${m[1]} not defined`);
      continue;
    }
    const word = (letter: string) => rest.match(new RegExp(`${letter}([+-]?\\d+)`))?.[1];
    const [wx, wy, wi, wj] = [word("X"), word("Y"), word("I"), word("J")];
    // a coordinate with no operation repeats the last one
    const stated = Number(rest.match(/D0?([123])$/)?.[1] ?? 0);
    const op = stated || lastOp;
    lastOp = op;
    if (!wx && !wy && !stated) {
      unsupported.add(rest.slice(0, 12));
      continue;
    }
    const to: XY = [wx ? coordinate(wx) : x, wy ? coordinate(wy) : y];
    if (op === 2) {
      region?.push([to]);
    } else if (op === 3) {
      [x, y] = to;
      if (aperture) flash(aperture);
    } else {
      const points = path(to, wi ? coordinate(wi) : 0, wj ? coordinate(wj) : 0);
      if (region) {
        if (!region.length) region.push([[x, y]]);
        region.at(-1)!.push(...points);
      } else if (aperture) {
        if (aperture.kind !== "C") unsupported.add(`draw with aperture ${aperture.kind}`);
        let from: XY = [x, y];
        for (const point of points) {
          raster.stroke(from, point, aperture.size[0], dark);
          if (dark) film.draws.push([from, point, aperture.size[0]]);
          from = point;
        }
      }
    }
    [x, y] = to;
  }
  film.unsupported = [...unsupported];
  return film;
};

// =============================================================================
// Comparing two pictures
// =============================================================================

export interface Difference {
  /** Pixels either picture fills. */
  filled: number;
  /** Filled pixels of the first picture with no filled pixel of the second within `reach` pixels. */
  onlyFirst: number;
  onlySecond: number;
}

/** Count the pixels one picture fills and the other does not, off the edges both draw. */
export const compare = (a: Raster, b: Raster, reach: number, ignore?: Raster): Difference => {
  const { width, height } = a;
  const near = (data: Uint8Array, i: number, j: number) => {
    for (let dj = -reach; dj <= reach; dj++)
      for (let di = -reach; di <= reach; di++) {
        const [ii, jj] = [i + di, j + dj];
        if (ii >= 0 && jj >= 0 && ii < width && jj < height && data[jj * width + ii]) return true;
      }
    return false;
  };
  const out = { filled: 0, onlyFirst: 0, onlySecond: 0 };
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const k = j * width + i;
      if (ignore?.data[k]) continue;
      const [pa, pb] = [a.data[k], b.data[k]];
      if (pa || pb) out.filled++;
      if (pa === pb) continue;
      if (pa && !near(b.data, i, j)) out.onlyFirst++;
      if (pb && !near(a.data, i, j)) out.onlySecond++;
    }
  return out;
};

/**
 * The lines of `wanted` that are not among `draws`: a line is found when a draw has both its
 * ends within `reach` micrometres of the line's, either way round, and its width within `reach`.
 */
export const missingDraws = (
  wanted: readonly Draw[],
  draws: readonly Draw[],
  reach: number
): Draw[] => {
  const cell = (v: number) => Math.round(v / reach);
  const index = new Map<string, Draw[]>();
  for (const draw of draws)
    for (const end of [draw[0], draw[1]]) {
      const key = `${cell(end[0])},${cell(end[1])}`;
      if (!index.get(key)?.push(draw)) index.set(key, [draw]);
    }
  const close = (p: XY, q: XY) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= reach;
  return wanted.filter(([a, b, width]) => {
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const [p, q, w] of index.get(`${cell(a[0]) + dx},${cell(a[1]) + dy}`) ?? [])
          if (
            Math.abs(w - width) <= reach &&
            ((close(a, p) && close(b, q)) || (close(a, q) && close(b, p)))
          )
            return false;
    return true;
  });
};
