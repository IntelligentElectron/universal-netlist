/**
 * An Allegro board as a Universal Board (docs/schemas/universal-board.md). The decoder in
 * layout.ts reads the records; this file states them in the document's terms.
 * docs/cadence-brd-format.md, "The board as a Universal Board", gives each choice made here
 * and the evidence for it.
 */

import type { BoardItem, BoardLayout, BoardPadFigure } from "../model.js";
import { dielectricName, mirroredPadstackName } from "../naming.js";
import { clean, placePoints } from "../placement.js";
import type { ConstraintObject, OutlineContour } from "../types.js";
import type {
  BoardDrawings,
  BoardLayer,
  BoardNetCopper,
  BoardPad,
  BoardPadstack,
  BoardRules,
  BoardPoint,
  UniversalBoard,
} from "../universal-board.js";
import { readBrdConstraints, type BrdInfo } from "./brd.js";
import { textStrokes } from "./glyphs.js";
import { brdRules, type BrdRulesLeftOut } from "./rules.js";
import { readBrdLayout } from "./layout.js";

type Drawn = BoardDrawings[string][number];
type Figure = Exclude<Drawn, { text: string }>;
type Line = Extract<Figure, { width: number }>;

const isLine = (figure: Drawn): figure is Line => "width" in figure;
const isArc = (point: BoardPoint) => point.length === 5;

/** A contour as a point list. A full circle, stored as one arc back to its start, becomes two half circles. */
const path = (contour: OutlineContour): BoardPoint[] => {
  const arcs = new Map(contour.arcs?.map((arc) => [arc.index, arc]));
  return contour.points.flatMap(([x, y], k): BoardPoint[] => {
    const arc = arcs.get(k);
    if (!arc) return [[x, y]];
    const way = arc.clockwise ? "cw" : "ccw";
    const [fromX, fromY] = contour.points[k - 1];
    const whole: BoardPoint = [x, y, arc.centerX, arc.centerY, way];
    if (fromX !== x || fromY !== y) return [whole];
    const across = [clean(2 * arc.centerX - x), clean(2 * arc.centerY - y)] as const;
    return [[...across, arc.centerX, arc.centerY, way], whole];
  });
};

/** A closed contour as an area's point list: the straight closing point is left out. */
const ring = (contour: OutlineContour): BoardPoint[] => closed(path(contour));

const closed = (points: BoardPoint[]): BoardPoint[] => {
  const last = points[points.length - 1];
  const repeats = last.length === 2 && last[0] === points[0][0] && last[1] === points[0][1];
  return points.length > 2 && repeats ? points.slice(0, -1) : points;
};

/** The lines and areas of a drawn item that is not a text. */
const figures = (item: BoardItem): Figure[] => {
  const contours = item.contours ?? [];
  if (item.kind !== "line" && item.filled) {
    const [outline, ...holes] = contours;
    if (!outline) return [];
    return [{ points: ring(outline), ...(holes.length ? { voids: holes.map(ring) } : {}) }];
  }
  // A shape that is not solid is its outline as a stroked line, and its hatch lines.
  return [
    ...contours.map((c) => ({ points: path(c), width: item.width ?? 0 })),
    ...(item.hatch ?? []).map((line) => ({ points: path(line), width: line.width })),
  ];
};

const text = (item: BoardItem): Drawn | undefined => {
  if (!item.text || !item.height || item.height <= 0) return undefined;
  // the strokes need every measure of the text block
  const shapes =
    item.charWidth && item.charWidth > 0 && item.lineWidth !== undefined && item.lineWidth >= 0
      ? textStrokes({
          text: item.text,
          x: item.x ?? 0,
          y: item.y ?? 0,
          height: item.height,
          charWidth: item.charWidth,
          spacing: item.spacing ?? 0,
          lineWidth: item.lineWidth,
          rotation: item.rotation,
          mirrored: item.mirrored,
          justify: item.justify,
        })
      : undefined;
  return {
    text: item.text,
    x: item.x ?? 0,
    y: item.y ?? 0,
    height: item.height,
    ...(item.rotation ? { rotation: item.rotation } : {}),
    ...(item.charWidth && item.charWidth > 0 ? { charWidth: item.charWidth } : {}),
    ...(item.lineWidth !== undefined && item.lineWidth >= 0 ? { lineWidth: item.lineWidth } : {}),
    ...(item.spacing !== undefined ? { spacing: item.spacing } : {}),
    ...(item.mirrored ? { mirrored: true as const } : {}),
    ...(item.justify ? { justify: item.justify } : {}),
    ...(shapes ? { shapes } : {}),
  };
};

// -----------------------------------------------------------------------------
// Comparing a placed drawing with its footprint's
// -----------------------------------------------------------------------------

const samePoint = (a: BoardPoint, b: BoardPoint, tol: number): boolean =>
  a.length === b.length &&
  Math.abs(a[0] - b[0]) <= tol &&
  Math.abs(a[1] - b[1]) <= tol &&
  (a.length === 2 ||
    (Math.abs(a[2] - b[2]!) <= tol && Math.abs(a[3] - b[3]!) <= tol && a[4] === b[4]));

/** Centre and radius of a point list that is one full circle. */
const circle = (p: readonly BoardPoint[]): [number, number, number] | undefined => {
  if (p.length !== 3 || !isArc(p[1]) || !isArc(p[2])) return undefined;
  if (p[0][0] !== p[2][0] || p[0][1] !== p[2][1]) return undefined;
  if (p[1][2] !== p[2][2] || p[1][3] !== p[2][3]) return undefined;
  return [p[1][2]!, p[1][3]!, Math.hypot(p[0][0] - p[1][2]!, p[0][1] - p[1][3]!)];
};

/**
 * Whether two point lists draw the same path. A placed copy may start a closed path at
 * another corner or run it the other way, and starts a circle at another point of it. A
 * path with arcs is compared point for point only.
 */
const samePath = (
  p: readonly BoardPoint[],
  q: readonly BoardPoint[],
  loop: boolean,
  tol: number
): boolean => {
  const [a, b] = [circle(p), circle(q)];
  if (a && b) return a.every((value, k) => Math.abs(value - b[k]) <= tol);
  if (p.length !== q.length) return false;
  const n = p.length;
  if (p.every((point, k) => samePoint(point, q[k], tol))) return true;
  if (p.some(isArc) || q.some(isArc)) return false;
  if (p.every((point, k) => samePoint(point, q[n - 1 - k], tol))) return true;
  if (!loop) return false;
  for (let shift = 0; shift < n; shift++) {
    if (p.every((point, k) => samePoint(point, q[(k + shift) % n], tol))) return true;
    if (p.every((point, k) => samePoint(point, q[(shift - k + n) % n], tol))) return true;
  }
  return false;
};

const sameFigure = (a: Figure, b: Figure, tol: number): boolean => {
  if (isLine(a) !== isLine(b)) return false;
  if (isLine(a) && isLine(b)) {
    if (Math.abs(a.width - b.width) > tol) return false;
    // a stroked rectangle repeats its first corner: compared as a loop without it
    const [p, q] = [closed(a.points), closed(b.points)];
    const loop = p.length < a.points.length && q.length < b.points.length;
    return loop ? samePath(p, q, true, tol) : samePath(a.points, b.points, false, tol);
  }
  const [va, vb] = [
    (a as { voids?: BoardPoint[][] }).voids,
    (b as { voids?: BoardPoint[][] }).voids,
  ];
  return (
    samePath(a.points, b.points, true, tol) &&
    (va?.length ?? 0) === (vb?.length ?? 0) &&
    (va ?? []).every((hole, k) => samePath(hole, vb![k], true, tol))
  );
};

const placeFigure = (
  figure: Figure,
  placement: { x: number; y: number; rotation: number },
  mirrored: boolean
): Figure => {
  const voids = (figure as { voids?: BoardPoint[][] }).voids;
  return {
    ...figure,
    points: placePoints(figure.points, placement, mirrored),
    ...(voids ? { voids: voids.map((hole) => placePoints(hole, placement, mirrored)) } : {}),
  };
};

// -----------------------------------------------------------------------------
// Outline layers
// -----------------------------------------------------------------------------

/** A stroked path run the other way: each arc moves to the point it now arrives at. */
const reversed = (p: readonly BoardPoint[]): BoardPoint[] =>
  p.map((_, k): BoardPoint => {
    const to = p[p.length - 1 - k];
    const leg = p[p.length - k];
    return k === 0 || leg.length === 2
      ? [to[0], to[1]]
      : [to[0], to[1], leg[2], leg[3], leg[4] === "cw" ? "ccw" : "cw"];
  });

/**
 * What is drawn on a board-edge layer, with every closed figure as an area: an edge drawn
 * as separate lines is joined end to end first. Pieces that do not close stay lines.
 */
const outlineAreas = (drawn: Drawn[], tol: number): Drawn[] => {
  const meets = (a: BoardPoint, b: BoardPoint) =>
    Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol;
  const out: Drawn[] = drawn.filter((d) => !isLine(d));
  const open = drawn.filter(isLine).map((line) => ({ ...line, points: [...line.points] }));
  while (open.length) {
    const line = open.shift()!;
    const end = () => line.points[line.points.length - 1];
    while (!meets(end(), line.points[0]) || line.points.length < 3) {
      const k = open.findIndex(
        (o) => meets(o.points[0], end()) || meets(o.points[o.points.length - 1], end())
      );
      if (k < 0) break;
      const [next] = open.splice(k, 1);
      const more = meets(next.points[0], end()) ? next.points : reversed(next.points);
      line.points.push(...more.slice(1));
    }
    const loops = line.points.length > 2 && meets(end(), line.points[0]);
    out.push(loops ? { points: closed(line.points) } : line);
  }
  return out;
};

// -----------------------------------------------------------------------------
// Padstacks
// -----------------------------------------------------------------------------

/** A rectangle with the corners of `mask` cut: rounded by an arc of `radius`, or chamfered. */
const cutCorners = (w: number, h: number, radius: number, mask: number, round: boolean) => {
  // corners counterclockwise from the lower left, as the file numbers them
  const corners = [
    [-w / 2, -h / 2, 1, 0, 0, 1],
    [w / 2, -h / 2, 0, 1, -1, 0],
    [w / 2, h / 2, -1, 0, 0, -1],
    [-w / 2, h / 2, 0, -1, 1, 0],
  ];
  return corners.flatMap(([x, y, outX, outY, inX, inY], k): BoardPoint[] => {
    if (!(mask & (1 << k))) return [[x, y]];
    // the corner is entered along (inX, inY) reversed and left along (outX, outY)
    const enter: BoardPoint = [clean(x + inX * radius), clean(y + inY * radius)];
    const leave = [clean(x + outX * radius), clean(y + outY * radius)] as const;
    return round
      ? [
          enter,
          [...leave, clean(x + (inX + outX) * radius), clean(y + (inY + outY) * radius), "ccw"],
        ]
      : [enter, [...leave]];
  });
};

/** A pad figure of the file as a pad of the document, or undefined for a figure it cannot state. */
const pad = (figure: BoardPadFigure | undefined): BoardPad | undefined => {
  if (!figure) return undefined;
  const { width: w, height: h } = figure;
  const offset = {
    ...(figure.offsetX ? { x: figure.offsetX } : {}),
    ...(figure.offsetY ? { y: figure.offsetY } : {}),
  };
  const polygon = (points: BoardPoint[], voids?: BoardPoint[][]): BoardPad => ({
    shape: "polygon",
    points,
    ...(voids?.length ? { voids } : {}),
    ...offset,
  });
  if (figure.shape === "custom" || figure.shape === "flash") {
    const [outline, ...rest] = figure.outline ?? [];
    return outline ? polygon(ring(outline), rest.map(ring)) : undefined;
  }
  if (!(w > 0)) return undefined;
  const all = !figure.corners || figure.corners === 0xf;
  switch (figure.shape) {
    case "circle":
      return { shape: "circle", width: w, ...offset };
    case "square":
      return { shape: "rectangle", width: w, height: w, ...offset };
    case "rectangle":
      return h > 0 ? { shape: "rectangle", width: w, height: h, ...offset } : undefined;
    case "oblong":
      return h > 0 ? { shape: "oval", width: w, height: h, ...offset } : undefined;
    case "rounded-rectangle":
      if (!(h > 0)) return undefined;
      if (!figure.radius) return { shape: "rectangle", width: w, height: h, ...offset };
      return all
        ? { shape: "roundrect", width: w, height: h, radius: figure.radius, ...offset }
        : polygon(cutCorners(w, h, figure.radius, figure.corners!, true));
    case "chamfered-rectangle":
      if (!(h > 0)) return undefined;
      return figure.radius
        ? polygon(cutCorners(w, h, figure.radius, all ? 0xf : figure.corners!, false))
        : { shape: "rectangle", width: w, height: h, ...offset };
    case "octagon": {
      // a regular octagon in its box: each corner cut by the box's shorter side over (2 + √2)
      const cut = clean(Math.min(w, h > 0 ? h : w) / (2 + Math.SQRT2));
      return polygon(cutCorners(w, h > 0 ? h : w, cut, 0xf, false));
    }
    case "donut": {
      const hole = figure.radius ?? 0;
      const round = (d: number): BoardPoint[] => [
        [d / 2, 0],
        [-d / 2, 0, 0, 0, "ccw"],
        [d / 2, 0, 0, 0, "ccw"],
      ];
      return polygon(round(w), hole > 0 && hole < w ? [round(hole)] : []);
    }
    default:
      return undefined;
  }
};

// -----------------------------------------------------------------------------
// The board
// -----------------------------------------------------------------------------

const PAD_LAYERS = {
  soldermaskTop: "PIN/SOLDERMASK_TOP",
  soldermaskBottom: "PIN/SOLDERMASK_BOTTOM",
  pastemaskTop: "PIN/PASTEMASK_TOP",
  pastemaskBottom: "PIN/PASTEMASK_BOTTOM",
  filmmaskTop: "PIN/FILMMASKTOP",
} as const;

const OUTLINES = new Set(["OUTLINE", "DESIGN_OUTLINE", "CUTOUT"]);

/** A length the cross-section states in millimetres, in micrometres. */
const microns = (stated: string | undefined): number | undefined => {
  const mm = stated === undefined || stated.trim() === "" ? NaN : Number.parseFloat(stated);
  return Number.isFinite(mm) ? clean(mm * 1000) : undefined;
};
const stated = (value: string | undefined): number | undefined => {
  const n = value === undefined || value.trim() === "" ? NaN : Number.parseFloat(value);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * The board a decoded layout describes. `crossSection` is the board's cross-section
 * object, when its constraint database holds one; `resolution` is the file's database
 * unit in micrometres.
 */
export const brdToUniversalBoard = (
  layout: BoardLayout,
  crossSection: ConstraintObject | undefined,
  resolution: number,
  rules?: BoardRules
): UniversalBoard => {
  const tol = resolution * 1.001;
  const copper = layout.copperLayers;
  const copperAt = new Map(copper.map((l, k) => [l.name, k]));
  const subclasses = new Map(layout.layers.map((l) => [l.class, new Set(l.subclasses)]));
  /** A layer's name in the document: a copper layer by its own name, any other as CLASS/SUBCLASS. */
  const named = (layer: string) => (layer.startsWith("ETCH/") ? layer.slice(5) : layer);

  const opposite = (name: string): string | undefined => {
    const flip = (k: number) => copper[copper.length - 1 - k].name;
    const k = copperAt.get(name);
    if (k !== undefined) return flip(k) === name ? undefined : flip(k);
    const slash = name.indexOf("/");
    const [cls, sub] = [name.slice(0, slash), name.slice(slash + 1)];
    const subs = subclasses.get(cls);
    const j = copperAt.get(sub);
    const side = /^(.*?)(TOP|BOTTOM)$/.exec(sub);
    const other =
      j !== undefined ? flip(j) : side ? side[1] + (side[2] === "TOP" ? "BOTTOM" : "TOP") : sub;
    return other !== sub && subs?.has(other) ? `${cls}/${other}` : undefined;
  };

  // --- drawings: the board's, and each footprint's -------------------------------
  const boardDrawn = new Map<string, Drawn[]>();
  const draw = (layer: string, items: Drawn[]) => {
    if (!items.length) return;
    const list = boardDrawn.get(layer) ?? boardDrawn.set(layer, []).get(layer)!;
    for (const item of items) list.push(item);
  };
  // what each placed component draws, by layer; `kept` marks a figure its footprint states
  const placed = new Map<string, Map<string, Array<{ figure: Figure; kept: boolean }>>>();
  for (const item of layout.items) {
    const layer = named(item.layer);
    if (item.kind === "text") {
      // a text is a board drawing at its real position, also when a placed footprint owns it
      const label = text(item);
      if (label) draw(layer, [label]);
    } else if (!item.refdes) draw(layer, figures(item));
    else {
      const byLayer =
        placed.get(item.refdes) ?? placed.set(item.refdes, new Map()).get(item.refdes)!;
      const list = byLayer.get(layer) ?? byLayer.set(layer, []).get(layer)!;
      list.push(...figures(item).map((figure) => ({ figure, kept: false })));
    }
  }

  const components: UniversalBoard["components"] = {};
  const byFootprint = new Map<string, string[]>();
  for (const c of layout.components) {
    const properties = {
      ...(c.deviceType ? { DEVICE_TYPE: c.deviceType } : {}),
      ...(c.value ? { VALUE: c.value } : {}),
      ...c.properties,
    };
    components[c.refdes] = {
      footprint: c.packageRef,
      layer: c.layer,
      x: c.x,
      y: c.y,
      // the file's own angle: counterclockwise seen from the top, on both sides
      rotation: c.mirrored ? clean((360 - c.rotation) % 360) : c.rotation,
      ...(Object.keys(properties).length ? { properties } : {}),
    };
    (byFootprint.get(c.packageRef) ?? byFootprint.set(c.packageRef, []).get(c.packageRef)!).push(
      c.refdes
    );
  }
  const mirrored = new Set(layout.components.filter((c) => c.mirrored).map((c) => c.refdes));

  const footprints: NonNullable<UniversalBoard["footprints"]> = {};
  const usedPadstacks = new Set<string>();
  // which padstacks pins use and which vias use: the file keeps a mask figure of each apart
  const [onPins, onVias] = [new Set<string>(), new Set<string>()];
  for (const fp of layout.footprints) {
    const users = byFootprint.get(fp.name);
    if (!users) continue; // a definition no component uses is not on the board
    const pads = fp.pins.flatMap((pin) => {
      if (!pin.padstack) return [];
      usedPadstacks.add(pin.padstack);
      onPins.add(pin.padstack);
      return [
        {
          ...(pin.number ? { pin: pin.number } : {}),
          x: pin.x,
          y: pin.y,
          ...(pin.rotation ? { rotation: pin.rotation } : {}),
          padstack: pin.padstack,
        },
      ];
    });
    // A figure of the definition is the footprint's when every placed copy draws it where
    // the placement rule puts it. Anything else a copy draws stays a board drawing.
    const own = fp.items
      .filter((item) => item.kind !== "text")
      .flatMap((item) => figures(item).map((figure) => ({ layer: named(item.layer), figure })));
    const found = own.map(() => [] as Array<{ kept: boolean }>);
    for (const refdes of users) {
      const flip = mirrored.has(refdes);
      const taken = new Set<object>();
      own.forEach(({ layer, figure }, k) => {
        const there = placeFigure(figure, components[refdes], flip);
        const on = flip ? (opposite(layer) ?? layer) : layer;
        const copy = placed
          .get(refdes)
          ?.get(on)
          ?.find((c) => !taken.has(c) && sameFigure(there, c.figure, tol));
        if (!copy) return;
        taken.add(copy);
        found[k].push(copy);
      });
    }
    const drawings: BoardDrawings = {};
    own.forEach(({ layer, figure }, k) => {
      if (found[k].length !== users.length) return;
      for (const copy of found[k]) copy.kept = true;
      (drawings[layer] ??= []).push(figure);
    });
    footprints[fp.name] = { pads, ...(Object.keys(drawings).length ? { drawings } : {}) };
  }
  for (const byLayer of placed.values()) {
    for (const [layer, list] of byLayer) {
      draw(
        layer,
        list.filter((c) => !c.kept).map((c) => c.figure)
      );
    }
  }

  // --- padstacks --------------------------------------------------------------------
  const defined = new Map<string, BoardPadstack>();
  // a negative layer draws each hole's antipad, or its thermal where its plane holds it
  const negative = new Set(layout.copperLayers.filter((l) => l.negative).map((l) => l.name));
  for (const ps of layout.padstacks) {
    const pads: BoardPadstack["pads"] = {};
    const antipads: BoardPadstack["pads"] = {};
    const thermals: BoardPadstack["pads"] = {};
    for (const l of ps.layers) {
      const figure = pad(l.pad);
      if (figure) pads[l.layer] = figure;
      if (!negative.has(l.layer)) continue;
      const [antipad, thermal] = [pad(l.antipad), pad(l.thermal)];
      if (antipad) antipads[l.layer] = antipad;
      if (thermal) thermals[l.layer] = thermal;
    }
    for (const [key, layer] of Object.entries(PAD_LAYERS)) {
      const figure = pad(ps[key as keyof typeof PAD_LAYERS]);
      if (figure) pads[layer] = figure;
    }
    const slot = ps.slot && ps.slot.width > 0 && ps.slot.height > 0 ? ps.slot : undefined;
    defined.set(ps.name, {
      ...(ps.drill > 0 && !slot ? { drill: ps.drill } : {}),
      ...(slot ? { slot } : {}),
      ...((ps.drill > 0 || slot) && ps.plated === false ? { plated: false as const } : {}),
      ...(ps.unconnectedPads ? { unconnectedPads: true as const } : {}),
      pads,
      ...(Object.keys(antipads).length ? { antipads } : {}),
      ...(Object.keys(thermals).length ? { thermals } : {}),
    });
  }
  const padstacks: NonNullable<UniversalBoard["padstacks"]> = {};
  /**
   * The name of a padstack as it sits when mounted from the bottom: every layer its
   * opposite, every figure mirrored. A padstack that reads the same from both sides keeps
   * its name; any other gets a second entry.
   */
  const fromBottom = (name: string): string => {
    const stack = defined.get(name);
    if (!stack) return name;
    const still = { x: 0, y: 0, rotation: 0 };
    const turn = (figures: BoardPadstack["pads"]): Array<[string, BoardPad]> =>
      Object.entries(figures).map(([layer, figure]): [string, BoardPad] => [
        opposite(layer) ?? layer,
        {
          ...figure,
          ...(figure.x ? { x: -figure.x } : {}),
          ...(figure.shape === "polygon"
            ? {
                points: placePoints(figure.points, still, true),
                ...(figure.voids
                  ? { voids: figure.voids.map((hole) => placePoints(hole, still, true)) }
                  : {}),
              }
            : {}),
        },
      ]);
    const turned = turn(stack.pads);
    const unchanged = (figures: BoardPadstack["pads"] = {}) => {
      const back = turn(figures);
      return (
        back.length === Object.keys(figures).length &&
        back.every(([layer, figure]) => JSON.stringify(figures[layer]) === JSON.stringify(figure))
      );
    };
    if (unchanged(stack.pads) && unchanged(stack.antipads) && unchanged(stack.thermals))
      return name;
    const mirroredName = mirroredPadstackName(name);
    padstacks[mirroredName] = {
      ...stack,
      pads: Object.fromEntries(turned),
      ...(stack.antipads ? { antipads: Object.fromEntries(turn(stack.antipads)) } : {}),
      ...(stack.thermals ? { thermals: Object.fromEntries(turn(stack.thermals)) } : {}),
    };
    return mirroredName;
  };

  // --- copper ---------------------------------------------------------------------
  const nets: UniversalBoard["nets"] = {};
  const netProperties: NonNullable<UniversalBoard["netProperties"]> = {};
  const copperOf = new Map<string, Required<BoardNetCopper>>();
  const conductors = (net: string) =>
    copperOf.get(net) ?? copperOf.set(net, { tracks: [], vias: [], pours: [] }).get(net)!;
  for (const net of layout.nets) {
    if (net.name) {
      const pins = (nets[net.name] ??= {});
      // a pad with no pin number (a mechanical hole) is not a pin of the net
      for (const { refdes, pin } of net.pins) if (pin) (pins[refdes] ??= []).push(pin);
      if (net.properties) netProperties[net.name] = net.properties;
    }
    if (!net.tracks.length && !net.vias.length && !net.shapes.length) continue;
    const c = conductors(net.name);
    for (const track of net.tracks) {
      c.tracks.push({ layer: track.layer, width: track.width, points: path(track) });
    }
    for (const via of net.vias) {
      if (!via.padstack) continue;
      usedPadstacks.add(via.padstack);
      onVias.add(via.padstack);
      c.vias.push({ x: via.x, y: via.y, padstack: via.padstack });
    }
    for (const shape of net.shapes) {
      const layer = named(shape.layer);
      for (const figure of figures(shape)) {
        if (isLine(figure)) c.tracks.push({ layer, ...figure });
        else c.pours.push({ layer, ...figure });
      }
    }
  }
  // the pads of a symbol with no reference designator: padstacks placed on their own
  for (const loose of layout.loosePads ?? []) {
    if (!loose.padstack) continue;
    const padstack = loose.mirrored ? fromBottom(loose.padstack) : loose.padstack;
    if (padstack === loose.padstack) usedPadstacks.add(padstack);
    onPins.add(padstack);
    conductors(loose.net).vias.push({
      x: loose.x,
      y: loose.y,
      ...(loose.rotation ? { rotation: loose.rotation } : {}),
      padstack,
    });
  }
  // a rule names the vias routing may use: those padstacks are stated too
  for (const values of [
    rules?.defaults,
    ...Object.values(rules?.netClasses ?? {}),
    ...Object.values(rules?.nets ?? {}),
    ...Object.values(rules?.diffPairs ?? {}),
    ...Object.values(rules?.matchGroups ?? {}),
  ]) {
    if (!values?.viaPadstacks) continue;
    // shortcut: a via the rule lists but the board does not define is left out of the list
    const vias = values.viaPadstacks.filter((via) => defined.has(via));
    if (vias.length) values.viaPadstacks = vias;
    else delete values.viaPadstacks;
    for (const via of vias) {
      usedPadstacks.add(via);
      onVias.add(via);
    }
  }
  for (const [name, stack] of defined) if (usedPadstacks.has(name)) padstacks[name] = stack;
  // A via's mask and paste figures sit on the VIA CLASS layers, a pin's on the PIN layers. A
  // padstack both use has the figure on both; a mirrored entry is a pin's.
  for (const [name, stack] of Object.entries(padstacks)) {
    if (!onVias.has(name)) continue;
    const pads: BoardPadstack["pads"] = {};
    for (const [layer, figure] of Object.entries(stack.pads)) {
      const masked = layer.startsWith("PIN/");
      if (!masked || onPins.has(name)) pads[layer] = figure;
      if (masked) pads[`VIA CLASS/${layer.slice(4)}`] = figure;
    }
    padstacks[name] = { ...stack, pads };
  }
  const copperKey: NonNullable<UniversalBoard["copper"]> = {};
  for (const [net, c] of copperOf) {
    copperKey[net] = {
      ...(c.tracks.length ? { tracks: c.tracks } : {}),
      ...(c.vias.length ? { vias: c.vias } : {}),
      ...(c.pours.length ? { pours: c.pours } : {}),
    };
  }

  // --- layers -----------------------------------------------------------------------
  const layers: BoardLayer[] = [];
  const rows = crossSection?.crossSection?.layers.filter((row) => row.type !== "SURFACE");
  const isCopper = (type: string) => type === "CONDUCTOR" || type === "PLANE";
  const copperLayer = (k: number): BoardLayer => {
    const other = opposite(copper[k].name);
    // a film is not a layer: the layer states what every film that draws it says
    const drawnBy = layout.films.filter((film) => film.layers.includes(`ETCH/${copper[k].name}`));
    return {
      name: copper[k].name,
      type: "copper",
      ...(copper[k].plane ? { plane: true as const } : {}),
      ...(copper[k].negative ? { negative: true as const } : {}),
      ...(copper[k].unconnectedPads === false ||
      (drawnBy.length && drawnBy.every((film) => !film.keepsUnconnectedPads))
        ? { unconnectedPads: false as const }
        : {}),
      ...(other ? { opposite: other } : {}),
    };
  };
  const listed = layout.etchList ?? copper.map((l) => ({ ...l, copper: true }));
  if (rows && rows.filter((row) => isCopper(row.type)).length === copper.length) {
    // The cross-section's rows carry no names: a copper row is the next copper layer, and a
    // row between takes the name the conductor list gives it there, when it gives one.
    let [k, e, unnamed] = [0, 0, 0];
    for (const row of rows) {
      const a = row.attributes;
      const thickness = microns(a.CDS_LAYER_THICKNESS);
      const facts = {
        ...(thickness !== undefined ? { thickness } : {}),
        ...(a.CDS_LAYER_MATERIAL ? { material: a.CDS_LAYER_MATERIAL } : {}),
      };
      if (isCopper(row.type)) {
        while (e < listed.length && !listed[e].copper) e++;
        e++;
        layers.push({ ...copperLayer(k++), ...facts });
        continue;
      }
      const dk = stated(a.CDS_LAYER_DIELECTRIC_CONSTANT);
      const loss = stated(a.CDS_LAYER_LOSS_TANGENT);
      const own = e < listed.length && !listed[e].copper ? listed[e++].name : undefined;
      layers.push({
        name: own ?? dielectricName(++unnamed),
        type: "dielectric",
        ...facts,
        ...(dk !== undefined && dk > 0 ? { dielectricConstant: dk } : {}),
        ...(loss !== undefined && loss >= 0 ? { lossTangent: loss } : {}),
      });
    }
  } else {
    let k = 0;
    for (const entry of listed) {
      layers.push(entry.copper ? copperLayer(k++) : { name: entry.name, type: "dielectric" });
    }
  }

  // every other layer something is drawn on, and its counterpart, in the file's order
  const used = new Set<string>();
  const use = (name: string) => {
    if (copperAt.has(name)) return;
    used.add(name);
    const other = opposite(name);
    if (other) used.add(other);
  };
  for (const name of boardDrawn.keys()) use(name);
  for (const fp of Object.values(footprints)) Object.keys(fp.drawings ?? {}).forEach(use);
  for (const ps of Object.values(padstacks)) Object.keys(ps.pads).forEach(use);
  const order = layout.layers.flatMap((l) =>
    l.class === "ETCH" ? [] : l.subclasses.map((s) => `${l.class}/${s}`)
  );
  const taken = new Set(layers.map((l) => l.name));
  for (const name of [...order.filter((n) => used.has(n)), ...used]) {
    if (taken.has(name)) continue;
    taken.add(name);
    const [cls, sub] = [name.slice(0, name.indexOf("/")), name.slice(name.indexOf("/") + 1)];
    const other = opposite(name);
    layers.push({
      name,
      type: /SOLDERMASK/.test(sub)
        ? "soldermask"
        : /PASTEMASK/.test(sub)
          ? "paste"
          : /SILKSCREEN|AUTOSILK/.test(sub)
            ? "silkscreen"
            : cls === "BOARD GEOMETRY" && OUTLINES.has(sub)
              ? "outline"
              : "drawing",
      ...(other ? { opposite: other } : {}),
    });
  }

  const outlines = new Set(layers.filter((l) => l.type === "outline").map((l) => l.name));
  const drawings: BoardDrawings = {};
  for (const [layer, items] of boardDrawn) {
    drawings[layer] = outlines.has(layer) ? outlineAreas(items, tol) : items;
  }

  return {
    layers,
    nets,
    components,
    ...(Object.keys(footprints).length ? { footprints } : {}),
    ...(Object.keys(padstacks).length ? { padstacks } : {}),
    ...(Object.keys(copperKey).length ? { copper: copperKey } : {}),
    ...(Object.keys(drawings).length ? { drawings } : {}),
    ...(rules ? { rules } : {}),
    ...(Object.keys(netProperties).length ? { netProperties } : {}),
  };
};

/** An Allegro board as a document, with what its rules leave out, or why it states none. */
export interface BrdDocument {
  board: UniversalBoard;
  /** What the board's constraint database holds that `rules` cannot state. */
  rulesLeftOut?: BrdRulesLeftOut;
  /** Why the board's rules are not read, when they are not. */
  rulesNotRead?: string;
}

/** Read an Allegro board file as a Universal Board, or return the reason it cannot be read. */
export const readBrdDocument = (buf: Buffer, info: BrdInfo): BrdDocument | string => {
  const layout = readBrdLayout(buf, info, true);
  if (typeof layout === "string") return layout;
  // the cross-section sits in the constraint database, which is decoded from 17.2 on
  const constraints = readBrdConstraints(buf, info);
  if (typeof constraints === "string")
    return {
      board: brdToUniversalBoard(layout, undefined, info.mmPerUnit * 1000),
      rulesNotRead: constraints,
    };
  const { rules, leftOut } = brdRules(
    constraints,
    layout.etchList ?? layout.copperLayers.map((l) => ({ name: l.name, copper: true }))
  );
  return {
    board: brdToUniversalBoard(layout, constraints.BrdStackup?.[0], info.mmPerUnit * 1000, rules),
    rulesLeftOut: leftOut,
  };
};

/** The board alone. */
export const readBrdBoard = (buf: Buffer, info: BrdInfo): UniversalBoard | string => {
  const read = readBrdDocument(buf, info);
  return typeof read === "string" ? read : read.board;
};
