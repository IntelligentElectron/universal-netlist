/**
 * An IPC-2581 file as a Universal Board document.
 *
 * The file states a board twice: as definitions (padstacks, packages, component
 * placements, logical nets) and as what each layer shows (`LayerFeature`). The document
 * takes the definitions for parts and their pads, and the layer features for everything
 * else: tracks, pours, vias, and what is drawn. A pad of a component pin is in the
 * footprint and its padstack, so the layer features' copy of it is not repeated.
 */

import type { NetConnections } from "../../types.js";
import { mirroredPadstackName, OUTLINE_LAYER, uniqueName, unnamedPadstackName } from "../naming.js";
import { boundsOf } from "../measure.js";
import { clean, placePoints } from "../placement.js";
import { inArea, planeCopper } from "../plane.js";
import { netsByPin, placedPads } from "../view.js";
import { ipc2581Stackup } from "../stackup.js";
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
import { walkXml, type XmlElement } from "./xml.js";

/** What a file holds that the document does not state, as counts. */
export interface IpcLeftOut {
  /** Pads whose figure is of a kind the reader does not state. */
  figures: number;
  /** Pads and figures on a layer the file does not declare. */
  undeclaredLayers: number;
  /** Feature sets drawn in the negative on a positive layer. */
  negativeSets: number;
  /** `Spec` entries: of them the document states what the layer stack takes. */
  specs: number;
  /** Slots that lie on no pin, or that the uses of one padstack do not share. */
  slots: number;
  /** Negative layers whose copper could not be worked out: the pour is the profile. */
  wholePlanes: number;
  /** Pieces of a plane's copper under no net: holes of several nets reach them, or none does. */
  unnamedPlaneAreas: number;
}

export interface IpcDocument {
  board: UniversalBoard;
  /** The revision letter of the standard the file is written to. */
  revision?: string;
  leftOut: IpcLeftOut;
}

const UNITS: Record<string, number> = { MICRON: 1, MILLIMETER: 1000, MM: 1000, INCH: 25_400 };

const COPPER = new Set(["CONDUCTOR", "SIGNAL", "MIXED", "PLANE", "POWER_GROUND"]);
const PLANES = new Set(["PLANE", "POWER_GROUND"]);
const typeOf = (fn: string): BoardLayer["type"] =>
  COPPER.has(fn)
    ? "copper"
    : fn.startsWith("DIEL")
      ? "dielectric"
      : fn === "SOLDERMASK"
        ? "soldermask"
        : fn === "PASTEMASK" || fn === "SOLDERPASTE"
          ? "paste"
          : fn === "SILKSCREEN" || fn === "LEGEND"
            ? "silkscreen"
            : fn === "BOARD_OUTLINE" || fn === "BOARDOUTLINE"
              ? "outline"
              : "drawing";

const yes = (value: string | undefined): boolean => value?.toLowerCase() === "true";
const turned = (angle: number): number => clean(((angle % 360) + 360) % 360);
const child = (el: XmlElement, tag: string): XmlElement | undefined =>
  el.children.find((c) => c.tag === tag);
const pinKey = (refdes: string, pin: string): string => `${refdes}\0${pin}`;

type Figure = BoardDrawings[string][number];

interface Xform {
  x: number;
  y: number;
  rotation: number;
  mirror: boolean;
}
const IDENTITY: Xform = { x: 0, y: 0, rotation: 0, mirror: false };
const FLIP: Xform = { ...IDENTITY, mirror: true };

/** One transform after another: `inner` first. */
const compose = (outer: Xform, inner: Xform): Xform => {
  const [[x, y]] = placePoints([[inner.x, inner.y]], outer, outer.mirror);
  return {
    x,
    y,
    rotation: turned(outer.rotation + (outer.mirror ? -1 : 1) * inner.rotation),
    mirror: outer.mirror !== inner.mirror,
  };
};

const moved = (points: BoardPoint[], xf: Xform): BoardPoint[] =>
  xf === IDENTITY ? points : placePoints(points, xf, xf.mirror);

/** The outline of a rectangle about the origin, its corners rounded where `round` says. */
const rectangle = (
  width: number,
  height: number,
  radius = 0,
  round: readonly boolean[] = [true, true, true, true]
): BoardPoint[] => {
  const [w, h] = [width / 2, height / 2];
  const r = Math.min(radius, w, h);
  // corners counterclockwise from the lower right; each is entered along one side and left along the next
  const corners = [
    [w, -h],
    [w, h],
    [-w, h],
    [-w, -h],
  ];
  const sides = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  const out: BoardPoint[] = [];
  corners.forEach(([x, y], k) => {
    if (r <= 0 || !round[k]) return void out.push([x, y]);
    const [ix, iy] = sides[k];
    const [ox, oy] = sides[(k + 1) % 4];
    const from: BoardPoint = [clean(x - r * ix), clean(y - r * iy)];
    const last = out.at(-1);
    if (!last || last[0] !== from[0] || last[1] !== from[1]) out.push(from);
    out.push([
      clean(x + r * ox),
      clean(y + r * oy),
      clean(x - r * ix + r * ox),
      clean(y - r * iy + r * oy),
      "ccw",
    ]);
  });
  return out;
};

/** The outline of a pad figure about the pad's own origin. */
export const padOutline = (pad: BoardPad): { points: BoardPoint[]; voids?: BoardPoint[][] } => {
  let points: BoardPoint[];
  let voids: BoardPoint[][] | undefined;
  if (pad.shape === "polygon") ({ points, voids } = pad);
  else if (pad.shape === "circle" || (pad.shape === "oval" && pad.width === pad.height)) {
    const r = pad.width / 2;
    points = [
      [r, 0],
      [-r, 0, 0, 0, "ccw"],
      [r, 0, 0, 0, "ccw"],
    ];
  } else if (pad.shape === "rectangle") points = rectangle(pad.width, pad.height);
  else if (pad.shape === "oval")
    points = rectangle(pad.width, pad.height, Math.min(pad.width, pad.height) / 2);
  else points = rectangle(pad.width, pad.height, "radius" in pad ? pad.radius : 0);
  const at = { x: pad.x ?? 0, y: pad.y ?? 0, rotation: pad.rotation ?? 0 };
  if (!at.x && !at.y && !at.rotation) return { points, ...(voids ? { voids } : {}) };
  return {
    points: placePoints(points, at, false),
    ...(voids ? { voids: voids.map((v) => placePoints(v, at, false)) } : {}),
  };
};

/**
 * Read an IPC-2581 document, or return an error message.
 */
export const readIpc2581Document = (text: string): IpcDocument | string => {
  const root = text.match(/<IPC-2581\b[^>]*>/)?.[0];
  if (!root) return "The file is not an IPC-2581 document";
  const revision = root.match(/\srevision\s*=\s*["']([^"']*)["']/)?.[1];

  const leftOut: IpcLeftOut = {
    figures: 0,
    undeclaredLayers: 0,
    negativeSets: 0,
    specs: 0,
    slots: 0,
    wholePlanes: 0,
    unnamedPlaneAreas: 0,
  };
  let f = 1;
  const num = (el: XmlElement | undefined, name: string, factor = f): number => {
    const value = Number.parseFloat(el?.attributes[name] ?? "");
    return Number.isFinite(value) ? clean(value * factor) : 0;
  };
  const unitsOf = (ancestors: readonly XmlElement[]): number =>
    UNITS[ancestors.at(-1)?.attributes.units?.toUpperCase() ?? ""] ?? f;

  // --- dictionaries -------------------------------------------------------------------
  const standard = new Map<string, { el: XmlElement; f: number }>();
  const user = new Map<string, { el: XmlElement; f: number }>();
  const lineDescs = new Map<string, { el: XmlElement; f: number }>();
  const hollow = new Set<string>();

  const xformOf = (el: XmlElement, factor = f): Xform => {
    const x = child(el, "Xform");
    if (!x) return IDENTITY;
    return {
      x: num(x, "xOffset", factor),
      y: num(x, "yOffset", factor),
      rotation: num(x, "rotation", 1),
      mirror: yes(x.attributes.mirror),
    };
  };
  const locationOf = (el: XmlElement): Xform => {
    const at = child(el, "Location");
    return at ? { ...IDENTITY, x: num(at, "x"), y: num(at, "y") } : { ...IDENTITY };
  };

  /** The points of a `Polygon`, `Polyline` or `Cutout`. */
  const pointsOf = (el: XmlElement, factor: number, closed: boolean): BoardPoint[] => {
    const out: BoardPoint[] = [];
    for (const step of el.children) {
      if (step.tag === "PolyBegin" || step.tag === "PolyStepSegment")
        out.push([num(step, "x", factor), num(step, "y", factor)]);
      else if (step.tag === "PolyStepCurve")
        out.push([
          num(step, "x", factor),
          num(step, "y", factor),
          num(step, "centerX", factor),
          num(step, "centerY", factor),
          yes(step.attributes.clockwise) ? "cw" : "ccw",
        ]);
    }
    const [first, last] = [out[0], out.at(-1)];
    // a closed outline does not repeat its first point
    if (
      closed &&
      out.length > 2 &&
      last!.length === 2 &&
      last![0] === first[0] &&
      last![1] === first[1]
    )
      out.pop();
    return out;
  };

  const widthOf = (el: XmlElement, factor: number): { width: number; cap?: "square" | "flat" } => {
    const ref = child(el, "LineDescRef")?.attributes.id;
    const entry = ref === undefined ? undefined : lineDescs.get(ref);
    const desc = entry?.el ?? child(el, "LineDesc");
    const end = desc?.attributes.lineEnd?.toUpperCase();
    return {
      width: Math.max(0, num(desc, "lineWidth", entry?.f ?? factor)),
      ...(end === "SQUARE"
        ? { cap: "square" as const }
        : end === "NONE"
          ? { cap: "flat" as const }
          : {}),
    };
  };

  /** A `Contour` as an area, or as a closed line when its fill is hollow. */
  const contourOf = (el: XmlElement, factor: number): Figure | undefined => {
    const polygon = child(el, "Polygon");
    if (!polygon) return undefined;
    const points = pointsOf(polygon, factor, true);
    if (points.length < 2) return undefined;
    const fill = child(polygon, "FillDescRef")?.attributes.id;
    if (fill !== undefined && hollow.has(fill))
      return { points: [...points, [points[0][0], points[0][1]]], width: 0 };
    const voids = el.children
      .filter((c) => c.tag === "Cutout")
      .map((c) => pointsOf(c, factor, true))
      .filter((v) => v.length >= 2);
    return { points, ...(voids.length ? { voids } : {}) };
  };

  /** What a geometry element draws, in its own frame. */
  const figuresOf = (el: XmlElement, factor: number): Figure[] => {
    switch (el.tag) {
      case "Polyline": {
        const points = pointsOf(el, factor, false);
        return points.length < 2 ? [] : [{ points, ...widthOf(el, factor) }];
      }
      case "Line":
        return [
          {
            points: [
              [num(el, "startX", factor), num(el, "startY", factor)],
              [num(el, "endX", factor), num(el, "endY", factor)],
            ],
            ...widthOf(el, factor),
          },
        ];
      case "Arc":
        return [
          {
            points: [
              [num(el, "startX", factor), num(el, "startY", factor)],
              [
                num(el, "endX", factor),
                num(el, "endY", factor),
                num(el, "centerX", factor),
                num(el, "centerY", factor),
                yes(el.attributes.clockwise) ? "cw" : "ccw",
              ],
            ],
            ...widthOf(el, factor),
          },
        ];
      case "Contour": {
        const figure = contourOf(el, factor);
        return figure ? [figure] : [];
      }
      case "UserSpecial":
        return el.children.flatMap((c) => figuresOf(c, factor));
      case "UserPrimitiveRef": {
        const entry = user.get(el.attributes.id);
        return entry ? entry.el.children.flatMap((c) => figuresOf(c, entry.f)) : [];
      }
      case "StandardPrimitiveRef": {
        const shape = shapeOf(el);
        if (!shape) leftOut.figures++;
        return shape ? [padOutline(materialize(shape))] : [];
      }
      // a standard shape written in place, which no file on hand does
      case "Circle":
      case "RectCenter":
      case "RectRound":
      case "RectCham":
      case "RectCorner":
      case "Oval":
      case "Thermal":
      case "Donut":
      case "Diamond":
      case "Hexagon":
      case "Octagon":
      case "Triangle":
      case "Ellipse":
      case "Butterfly":
      case "Moire":
        leftOut.figures++;
        return [];
      default:
        return [];
    }
  };

  const place = (figure: Figure, xf: Xform): Figure =>
    xf === IDENTITY || "text" in figure
      ? figure
      : ({
          ...figure,
          points: moved(figure.points, xf),
          ...("voids" in figure && figure.voids
            ? { voids: figure.voids.map((v) => moved(v, xf)) }
            : {}),
        } as Figure);

  /** A pad figure with the mirror and the turn put on it: mirrored first, then turned. */
  interface Shape {
    pad: BoardPad;
    rotation: number;
    mirror: boolean;
  }

  /** The figure a primitive reference names, with the primitive's own `Xform`. */
  const shapeOf = (ref: XmlElement): Shape | undefined => {
    let pad: BoardPad | undefined;
    let own = IDENTITY;
    if (ref.tag === "UserPrimitiveRef") {
      // a user figure is a pad when it is one filled outline
      const figures = figuresOf(ref, f);
      const only = figures.length === 1 ? figures[0] : undefined;
      if (only && !("width" in only) && !("text" in only))
        pad = {
          shape: "polygon",
          points: only.points,
          ...(only.voids ? { voids: only.voids } : {}),
        };
    } else {
      const entry = standard.get(ref.attributes.id);
      const prim = entry?.el.children.find((c) => c.tag !== "Xform");
      if (!entry || !prim) return undefined;
      own = xformOf(prim, entry.f);
      const [w, h] = [num(prim, "width", entry.f), num(prim, "height", entry.f)];
      if (prim.tag === "Circle") {
        const d = num(prim, "diameter", entry.f);
        if (d > 0) pad = { shape: "circle", width: d };
      } else if (prim.tag === "RectCenter") {
        if (w > 0 && h > 0) pad = { shape: "rectangle", width: w, height: h };
      } else if (prim.tag === "Oval") {
        if (w > 0 && h > 0) pad = { shape: "oval", width: w, height: h };
      } else if (prim.tag === "RectRound" && w > 0 && h > 0) {
        const radius = num(prim, "radius", entry.f);
        // lower right, upper right, upper left, lower left: absent means rounded
        const round = ["lowerRight", "upperRight", "upperLeft", "lowerLeft"].map(
          (name) => prim.attributes[name] === undefined || yes(prim.attributes[name])
        );
        if (radius <= 0 || !round.some(Boolean)) pad = { shape: "rectangle", width: w, height: h };
        else if (round.every(Boolean)) pad = { shape: "roundrect", width: w, height: h, radius };
        else pad = { shape: "polygon", points: rectangle(w, h, radius, round) };
      } else if (prim.tag === "Contour") {
        const figure = contourOf(prim, entry.f);
        if (figure && !("width" in figure) && !("text" in figure))
          pad = {
            shape: "polygon",
            points: figure.points,
            ...(figure.voids ? { voids: figure.voids } : {}),
          };
      }
    }
    if (!pad) return undefined;
    return { pad, rotation: own.mirror ? -own.rotation : own.rotation, mirror: own.mirror };
  };

  /** A shape after an `Xform` that turns it and then mirrors it. */
  const turn = (shape: Shape, xf: Xform): Shape => ({
    pad: shape.pad,
    rotation: (xf.mirror ? -1 : 1) * (xf.rotation + shape.rotation),
    mirror: xf.mirror !== shape.mirror,
  });

  /** The figure of an element that holds a primitive reference, with the element's own `Xform`. */
  const shapeIn = (holder: XmlElement): Shape | undefined => {
    const ref = child(holder, "StandardPrimitiveRef") ?? child(holder, "UserPrimitiveRef");
    const shape = ref && shapeOf(ref);
    return shape && turn(shape, xformOf(holder));
  };

  /** A shape as a pad of the document, at an offset. A turn that changes nothing is left out. */
  const materialize = (shape: Shape, x = 0, y = 0): BoardPad => {
    let pad = shape.pad;
    if (shape.mirror && pad.shape === "polygon")
      pad = {
        ...pad,
        points: moved(pad.points, FLIP),
        ...(pad.voids ? { voids: pad.voids.map((v) => moved(v, FLIP)) } : {}),
      };
    const period =
      pad.shape === "circle"
        ? 1
        : pad.shape === "polygon"
          ? 360
          : pad.width === pad.height
            ? 90
            : 180;
    const rotation = clean(((shape.rotation % period) + period) % period);
    return {
      ...pad,
      ...(x ? { x } : {}),
      ...(y ? { y } : {}),
      ...(rotation ? { rotation } : {}),
    } as BoardPad;
  };

  // --- what the walk collects -----------------------------------------------------------
  interface PadFeature {
    layer: string;
    x: number;
    y: number;
    net?: string;
    name?: string;
    refdes?: string;
    pin?: string;
    shape?: Shape;
    /** Its set says the pad is a via's. */
    via: boolean;
  }
  interface PackagePad {
    pin?: string;
    /** The pin's `name`, which some tools write the pin's identifier in. */
    label?: string;
    x: number;
    y: number;
    rotation: number;
    /** The offset of the pad's figure from the pin, in the footprint's frame. */
    dx: number;
    dy: number;
    named?: string;
    shape?: Shape;
  }
  interface Hole {
    x: number;
    y: number;
    drill: number;
    plated: boolean;
    net?: string;
    used?: true;
  }

  const declared: Array<{ name: string; fn: string; side: string; negative: boolean }> = [];
  const layerTypes = new Map<string, BoardLayer["type"]>();
  const negativeLayers = new Set<string>();
  const defs = new Map<string, BoardPadstack>();
  const packages = new Map<string, PackagePad[]>();
  const placements = new Map<
    string,
    {
      footprint: string;
      layer: string;
      x: number;
      y: number;
      rotation: number;
      mirror: boolean;
      properties: Record<string, string>;
    }
  >();
  const nets: NetConnections = {};
  /** What the bill of materials states of each part. */
  const bom = new Map<string, Record<string, string>>();
  const features: PadFeature[] = [];
  const holes: Hole[] = [];
  interface Slot {
    x: number;
    y: number;
    width: number;
    height: number;
    square: boolean;
  }
  const slots: Slot[] = [];
  const copper = new Map<
    string,
    { tracks: NonNullable<BoardNetCopper["tracks"]>; pours: NonNullable<BoardNetCopper["pours"]> }
  >();
  const drawings: BoardDrawings = {};
  let outline: Figure | undefined;
  /** The finest step the file's coordinates are written in, in micrometres. */
  /** The most decimals a placement or a pad's position is written with, trailing zeros aside. */
  let decimals = 0;
  const noteStep = (el: XmlElement): void => {
    const at = child(el, "Location")?.attributes;
    for (const value of [at?.x, at?.y])
      decimals = Math.max(decimals, /\.(\d*?)0*$/.exec(value ?? "")?.[1].length ?? 0);
  };

  const addPin = (net: string, refdes: string, pin: string): void => {
    const pins = ((nets[net] ??= {})[refdes] ??= []);
    if (!pins.includes(pin)) pins.push(pin);
  };
  const copperOf = (net: string) =>
    copper.get(net) ?? copper.set(net, { tracks: [], pours: [] }).get(net)!;
  /** Put a figure on a layer: copper of its net on a copper layer, else a drawing. */
  const draw = (layer: string, net: string | undefined, figure: Figure): void => {
    if (layerTypes.get(layer) === "copper" && net !== undefined && !("text" in figure)) {
      if ("width" in figure) copperOf(net).tracks.push({ layer, ...figure });
      else copperOf(net).pours.push({ layer, ...figure });
    } else (drawings[layer] ??= []).push(figure);
  };

  const readPadstack = (def: XmlElement): void => {
    const hole = child(def, "PadstackHoleDef");
    const drill = num(hole, "diameter");
    const stack: BoardPadstack = {
      ...(drill > 0 ? { drill } : {}),
      ...(drill > 0 && hole!.attributes.platingStatus?.toUpperCase() === "NONPLATED"
        ? { plated: false as const }
        : {}),
      pads: {},
    };
    for (const entry of def.children) {
      if (entry.tag !== "PadstackPadDef") continue;
      const layer = entry.attributes.layerRef;
      const use = entry.attributes.padUse?.toUpperCase() ?? "REGULAR";
      // an antipad and a thermal are drawn on a negative layer only
      if (use !== "REGULAR" && !negativeLayers.has(layer)) continue;
      if (!layerTypes.has(layer)) {
        leftOut.undeclaredLayers++;
        continue;
      }
      const shape = shapeIn(entry);
      if (!shape) {
        if (child(entry, "StandardPrimitiveRef") || child(entry, "UserPrimitiveRef"))
          leftOut.figures++;
        continue;
      }
      const at = compose(locationOf(entry), { ...xformOf(entry), rotation: 0, mirror: false });
      const into =
        use === "ANTIPAD"
          ? (stack.antipads ??= {})
          : use === "THERMAL"
            ? (stack.thermals ??= {})
            : stack.pads;
      into[layer] ??= materialize(shape, at.x, at.y);
    }
    if (!defs.has(def.attributes.name)) defs.set(def.attributes.name, stack);
  };

  const readPackage = (pkg: XmlElement): void => {
    const named = new Map<string, string>();
    for (const pad of child(pkg, "LandPattern")?.children ?? []) {
      const pin = child(pad, "PinRef")?.attributes.pin ?? pad.attributes.pin;
      if (pin !== undefined && pad.attributes.padstackDefRef)
        named.set(pin, pad.attributes.padstackDefRef);
    }
    const pads = pkg.children
      .filter((c) => c.tag === "Pin")
      .map((pin): PackagePad => {
        const at = locationOf(pin);
        const xf = xformOf(pin);
        const number = pin.attributes.number;
        const ref = child(pin, "StandardPrimitiveRef") ?? child(pin, "UserPrimitiveRef");
        let shape = ref && shapeOf(ref);
        // a pin drawn as an outline in the footprint's frame sits at the outline's middle
        const drawn = shape ? undefined : child(child(pin, "Outline") ?? pin, "Polygon");
        const points = drawn && pointsOf(drawn, f, true);
        const box = points && points.length > 2 ? boundsOf([points], true) : undefined;
        if (points && box) {
          const [cx, cy] = [clean((box.minX + box.maxX) / 2), clean((box.minY + box.maxY) / 2)];
          at.x = clean(at.x + cx);
          at.y = clean(at.y + cy);
          shape = {
            pad: { shape: "polygon", points: moved(points, { ...IDENTITY, x: -cx, y: -cy }) },
            rotation: 0,
            mirror: false,
          };
        }
        return {
          ...(number ? { pin: number } : {}),
          ...(pin.attributes.name ? { label: pin.attributes.name } : {}),
          x: at.x,
          y: at.y,
          rotation: xf.rotation,
          dx: xf.x,
          dy: xf.y,
          ...(number !== undefined && named.has(number) ? { named: named.get(number)! } : {}),
          ...(shape ? { shape } : {}),
        };
      });
    if (!packages.has(pkg.attributes.name)) packages.set(pkg.attributes.name, pads);
  };

  const readComponent = (el: XmlElement): void => {
    const refdes = el.attributes.refDes;
    if (!refdes || placements.has(refdes)) return;
    const at = locationOf(el);
    const xf = xformOf(el);
    const properties: Record<string, string> = {};
    for (const name of ["part", "mountType"])
      if (el.attributes[name]) properties[name] = el.attributes[name];
    for (const name of ["height", "standoff"])
      if (num(el, name)) properties[name] = String(num(el, name));
    for (const a of el.children)
      if (a.tag === "NonstandardAttribute" && a.attributes.name && a.attributes.value)
        properties[a.attributes.name] = a.attributes.value;
    placements.set(refdes, {
      footprint: el.attributes.packageRef ?? "",
      layer: el.attributes.layerRef ?? "",
      x: at.x,
      y: at.y,
      rotation: xf.rotation,
      mirror: xf.mirror,
      properties,
    });
  };

  const readSet = (set: XmlElement, layer: string): void => {
    if (!layerTypes.has(layer)) {
      leftOut.undeclaredLayers++;
      return;
    }
    if (set.attributes.polarity?.toUpperCase() === "NEGATIVE" && !negativeLayers.has(layer)) {
      leftOut.negativeSets++;
      return;
    }
    const net = set.attributes.net;
    const via = set.attributes.padUsage?.toUpperCase() === "VIA";
    for (const el of set.children) {
      if (el.tag === "Pad") {
        noteStep(el);
        const at = locationOf(el);
        const ref = child(el, "PinRef");
        const refdes = ref?.attributes.componentRef ?? set.attributes.componentRef;
        const pin = ref?.attributes.pin ?? el.attributes.pin;
        const shape = shapeIn(el);
        features.push({
          layer,
          x: at.x,
          y: at.y,
          ...(net !== undefined ? { net } : {}),
          ...(el.attributes.padstackDefRef ? { name: el.attributes.padstackDefRef } : {}),
          ...(refdes !== undefined ? { refdes } : {}),
          ...(pin ? { pin } : {}),
          ...(shape ? { shape } : {}),
          via,
        });
      } else if (el.tag === "Hole") {
        const drill = num(el, "diameter");
        if (drill > 0)
          holes.push({
            x: num(el, "x"),
            y: num(el, "y"),
            drill,
            plated: el.attributes.platingStatus?.toUpperCase() !== "NONPLATED",
            ...(net !== undefined ? { net } : {}),
          });
      } else if (el.tag === "SlotCavity") {
        const polygon = child(child(el, "Outline") ?? el, "Polygon");
        const points = polygon ? pointsOf(polygon, f, true) : [];
        const box = points.length > 2 ? boundsOf([points], true) : undefined;
        if (box)
          slots.push({
            x: clean((box.minX + box.maxX) / 2),
            y: clean((box.minY + box.maxY) / 2),
            width: clean(box.maxX - box.minX),
            height: clean(box.maxY - box.minY),
            square: points.every((point) => point.length === 2),
          });
        else leftOut.slots++;
      } else if (el.tag === "Features") {
        const xf = compose(locationOf(el), xformOf(el));
        const at = xf.x || xf.y || xf.rotation || xf.mirror ? xf : IDENTITY;
        for (const g of el.children)
          for (const figure of figuresOf(g, f)) draw(layer, net, place(figure, at));
      }
    }
  };

  const ITEMS = new Set([
    "EntryStandard",
    "EntryUser",
    "EntryLineDesc",
    "EntryFillDesc",
    "Layer",
    "PadStackDef",
    "Package",
    "Component",
    "LogicalNet",
    "Profile",
    "Set",
    // read elsewhere or not at all: taken whole so their elements are passed over
    "Stackup",
    "Spec",
    "PhyNetGroup",
    "Bom",
    "PadStack",
  ]);
  let step = 0;
  walkXml(
    text,
    ITEMS,
    (el, ancestors) => {
      // shortcut: the first step is the board; a panel of several steps needs each placed
      if (step > 1) return;
      switch (el.tag) {
        case "EntryStandard":
          standard.set(el.attributes.id, { el, f: unitsOf(ancestors) });
          break;
        case "EntryUser":
          if (el.children[0])
            user.set(el.attributes.id, { el: el.children[0], f: unitsOf(ancestors) });
          break;
        case "EntryLineDesc":
          if (el.children[0])
            lineDescs.set(el.attributes.id, { el: el.children[0], f: unitsOf(ancestors) });
          break;
        case "EntryFillDesc":
          if (child(el, "FillDesc")?.attributes.fillProperty?.toUpperCase() === "HOLLOW")
            hollow.add(el.attributes.id);
          break;
        case "Layer": {
          const { name, layerFunction = "", side = "", polarity } = el.attributes;
          if (!name || layerTypes.has(name)) break;
          const type = typeOf(layerFunction.toUpperCase());
          const negative = type === "copper" && polarity?.toUpperCase() === "NEGATIVE";
          declared.push({
            name,
            fn: layerFunction.toUpperCase(),
            side: side.toUpperCase(),
            negative,
          });
          layerTypes.set(name, type);
          if (negative) negativeLayers.add(name);
          break;
        }
        case "PadStackDef":
          readPadstack(el);
          break;
        case "Spec":
          leftOut.specs++;
          break;
        case "Bom":
          for (const item of el.children.filter((c) => c.tag === "BomItem")) {
            const stated: Record<string, string> = {};
            if (item.attributes.description) stated.description = item.attributes.description;
            for (const group of item.children.filter((c) => c.tag === "Characteristics"))
              for (const c of group.children)
                if (c.tag === "Textual" && c.attributes.textualCharacteristicName)
                  stated[c.attributes.textualCharacteristicName] =
                    c.attributes.textualCharacteristicValue ?? "";
            for (const ref of item.children)
              if (ref.tag === "RefDes" && ref.attributes.name) bom.set(ref.attributes.name, stated);
          }
          break;
        case "PadStack": {
          // one placed stack of pads, as some tools write them in place of pad features
          const net = el.attributes.net;
          const via = !el.children.some((c) => c.tag === "LayerPad" && c.attributes.pin);
          for (const c of el.children) {
            if (c.tag === "LayerHole") {
              const drill = num(c, "diameter");
              if (drill > 0)
                holes.push({
                  x: num(c, "x"),
                  y: num(c, "y"),
                  drill,
                  plated: c.attributes.platingStatus?.toUpperCase() !== "NONPLATED",
                  ...(net !== undefined ? { net } : {}),
                });
            } else if (c.tag === "LayerPad") {
              if (!layerTypes.has(c.attributes.layerRef)) {
                leftOut.undeclaredLayers++;
                continue;
              }
              const at = locationOf(c);
              const shape = shapeIn(c);
              features.push({
                layer: c.attributes.layerRef,
                x: at.x,
                y: at.y,
                ...(net !== undefined ? { net } : {}),
                ...(c.attributes.pin ? { pin: c.attributes.pin } : {}),
                ...(shape ? { shape } : {}),
                via,
              });
            }
          }
          break;
        }
        case "Package":
          readPackage(el);
          break;
        case "Component": {
          noteStep(el);
          readComponent(el);
          break;
        }
        case "LogicalNet":
          // a net with no pins is a net of the board all the same
          if (el.attributes.name) nets[el.attributes.name] ??= {};
          for (const pin of el.children)
            if ((pin.tag === "PinRef" || pin.tag === "LogicalNetPin") && el.attributes.name)
              if (pin.attributes.componentRef && pin.attributes.pin)
                addPin(el.attributes.name, pin.attributes.componentRef, pin.attributes.pin);
          break;
        case "Profile": {
          const figure = contourOf(el, f);
          if (figure) outline = figure;
          break;
        }
        case "Set": {
          const layer = ancestors.at(-1);
          if (layer?.tag === "LayerFeature") readSet(el, layer.attributes.layerRef);
          break;
        }
      }
    },
    (el) => {
      if (el.tag === "CadHeader") f = UNITS[el.attributes.units?.toUpperCase() ?? ""] ?? 1;
      else if (el.tag === "Step") step++;
    }
  );
  // a pin is known by its number; where the nets name pins by `name` instead, the file says so itself
  let [byNumber, byLabel] = [0, 0];
  for (const members of Object.values(nets))
    for (const [refdes, pins] of Object.entries(members)) {
      const pads = packages.get(placements.get(refdes)?.footprint ?? "");
      for (const pin of pads ? pins : []) {
        if (pads!.some((pad) => pad.pin === pin)) byNumber++;
        if (pads!.some((pad) => pad.label === pin)) byLabel++;
      }
    }
  if (byLabel > byNumber)
    for (const pads of packages.values())
      for (const pad of pads) if (pad.label !== undefined) pad.pin = pad.label;
  /** How far two statements of one position may be apart: each is rounded to the file's step. */
  const tol = 1 + (1.5 * f) / 10 ** decimals;

  // --- layers -------------------------------------------------------------------------
  const layers: BoardLayer[] = [];
  const taken = new Set<string>();
  // the profile is the board's outline: a layer the file calls an outline beside it is a drawing
  if (outline)
    for (const [name, type] of layerTypes) if (type === "outline") layerTypes.set(name, "drawing");
  const stack = ipc2581Stackup(text, f);
  const inStack = new Set(stack?.layers.map((row) => row.name));
  const isCopper = (name: string) => layerTypes.get(name) === "copper";
  // the copper of the stackup from the top down, then any copper it leaves out; with no
  // stackup stated, the copper in the file's order
  const copperOrder = [
    ...(stack?.layers ?? []).filter((row) => isCopper(row.name)).map((row) => row.name),
    ...declared.filter((l) => isCopper(l.name) && !inStack.has(l.name)).map((l) => l.name),
  ];
  const sideOf = new Map(declared.map((l) => [l.name, l]));
  const opposite = (name: string): string | undefined => {
    const k = copperOrder.indexOf(name);
    if (k >= 0) {
      const other = copperOrder[copperOrder.length - 1 - k];
      return other === name ? undefined : other;
    }
    const own = sideOf.get(name);
    if (!own || (own.side !== "TOP" && own.side !== "BOTTOM")) return undefined;
    const facing = own.side === "TOP" ? "BOTTOM" : "TOP";
    const others = declared.filter((l) => l.fn === own.fn && l.side === facing);
    const same = declared.filter((l) => l.fn === own.fn && l.side === own.side);
    return others.length === 1 && same.length === 1 ? others[0].name : undefined;
  };
  const push = (
    name: string,
    facts: Partial<BoardLayer> = {},
    type = layerTypes.get(name)
  ): void => {
    if (taken.has(name) || !type) return;
    taken.add(name);
    const own = sideOf.get(name);
    const other = opposite(name);
    layers.push({
      name,
      type,
      ...facts,
      ...(type === "copper" && own && PLANES.has(own.fn) ? { plane: true as const } : {}),
      ...(own?.negative ? { negative: true as const } : {}),
      ...(other ? { opposite: other } : {}),
    });
  };
  for (const row of stack?.layers ?? []) {
    const type = layerTypes.get(row.name) ?? (row.type === "dielectric" ? "dielectric" : undefined);
    const dielectric = type === "dielectric";
    // the stack is its sheets of copper and dielectric: a row for a mask or a drawing layer
    // holds placeholders, and that layer comes after the stack
    if (!dielectric && type !== "copper") continue;
    push(
      row.name,
      {
        ...(row.thickness !== undefined && row.thickness >= 0 ? { thickness: row.thickness } : {}),
        ...(row.material ? { material: row.material } : {}),
        ...(dielectric && row.dielectricConstant !== undefined && row.dielectricConstant > 0
          ? { dielectricConstant: row.dielectricConstant }
          : {}),
        ...(dielectric && row.lossTangent !== undefined && row.lossTangent >= 0
          ? { lossTangent: row.lossTangent }
          : {}),
      },
      type
    );
  }
  for (const l of declared)
    if (isCopper(l.name) || layerTypes.get(l.name) === "dielectric") push(l.name);
  for (const l of declared) push(l.name);
  if (outline) {
    // the name is the profile's own layer: a layer the file declares under it keeps its drawings
    const name = uniqueName(OUTLINE_LAYER, taken);
    layers.push({ name, type: "outline" });
    drawings[name] = [outline];
  }

  // --- components and the pins they place -------------------------------------------------
  const [top, bottom] = [copperOrder[0], copperOrder.at(-1)];
  interface Unit {
    /** The padstack's name in the file, when it has one. */
    name?: string;
    def?: BoardPadstack;
    /** How many pins and lone pads use it. */
    instances: number;
    /** What its uses show on each layer, as seen from above on the top. */
    seen: Map<
      string,
      { pad: BoardPad; dx: number; dy: number; agree: boolean; features: PadFeature[] }
    >;
    holes: Hole[];
    /** The slots its uses lie on, each as the padstack states it; undefined for one turned off the axes. */
    slots: Array<Slot | undefined>;
    /** The offset the file states for its figure. */
    dx: number;
    dy: number;
    /** The pad a package pin states, for a padstack nothing else describes. */
    fallback?: BoardPad;
    result?: string;
  }
  interface PlacedPin {
    refdes: string;
    x: number;
    y: number;
    rotation: number;
    bottom: boolean;
    slot: string;
    pin?: string;
  }
  const components: UniversalBoard["components"] = {};
  const users = new Map<string, string[]>();
  for (const [refdes, part] of placements) {
    if (!packages.has(part.footprint)) continue;
    // a part on a layer that is not copper sits on the copper of that layer's side
    const side = sideOf.get(part.layer)?.side;
    const layer = isCopper(part.layer)
      ? part.layer
      : side === "BOTTOM" || part.mirror
        ? bottom
        : top;
    if (layer === undefined) continue;
    // what the bill of materials says of the part, then what its placement says
    const properties = { ...bom.get(refdes), ...part.properties };
    components[refdes] = {
      footprint: part.footprint,
      layer,
      x: part.x,
      y: part.y,
      // a part on the bottom is mirrored, whether the file says so or leaves it to the layer.
      // The file turns a part and then mirrors it; the document mirrors and then turns
      rotation: copperOrder.length > 1 && layer === bottom ? turned(-part.rotation) : part.rotation,
      ...(Object.keys(properties).length ? { properties } : {}),
    };
    (users.get(part.footprint) ?? users.set(part.footprint, []).get(part.footprint)!).push(refdes);
  }
  const isBottomLayer = (layer: string) => copperOrder.length > 1 && layer === bottom;

  /** Things by position, found again within a distance. */
  const near = <T extends { x: number; y: number }>() => {
    const cells = new Map<string, T[]>();
    const size = 1000;
    const key = (i: number, j: number) => `${i},${j}`;
    return {
      add: (item: T): void => {
        const k = key(Math.floor(item.x / size), Math.floor(item.y / size));
        (cells.get(k) ?? cells.set(k, []).get(k)!).push(item);
      },
      find: (x: number, y: number, reach: number, ok?: (item: T) => boolean): T | undefined => {
        let best: T | undefined;
        let bestDistance = reach;
        const [i, j] = [Math.floor(x / size), Math.floor(y / size)];
        for (let a = i - 1; a <= i + 1; a++)
          for (let b = j - 1; b <= j + 1; b++)
            for (const item of cells.get(key(a, b)) ?? []) {
              const d = Math.hypot(item.x - x, item.y - y);
              if (d <= bestDistance && (!ok || ok(item))) [best, bestDistance] = [item, d];
            }
        return best;
      },
    };
  };

  const slotKey = (footprint: string, k: number) => `${footprint}\0${k}`;
  const pinsByName = new Map<string, PlacedPin[]>();
  const pinsAt = near<PlacedPin>();
  const pinsOfSlot = new Map<string, PlacedPin[]>();
  for (const [refdes, part] of Object.entries(components)) {
    const mirrored = isBottomLayer(part.layer);
    const at = { x: part.x, y: part.y, rotation: part.rotation, mirror: mirrored };
    packages.get(part.footprint)!.forEach((pad, k) => {
      const [[x, y]] = moved([[pad.x, pad.y]], at);
      const placed: PlacedPin = {
        refdes,
        x,
        y,
        rotation: turned(part.rotation + (mirrored ? -1 : 1) * pad.rotation),
        bottom: mirrored,
        slot: slotKey(part.footprint, k),
        ...(pad.pin !== undefined ? { pin: pad.pin } : {}),
      };
      if (pad.pin !== undefined) {
        const key = pinKey(refdes, pad.pin);
        (pinsByName.get(key) ?? pinsByName.set(key, []).get(key)!).push(placed);
      }
      // found again where its figure is: the pin, moved by the figure's offset
      const [[fx, fy]] = moved([[pad.x + pad.dx, pad.y + pad.dy]], at);
      pinsAt.add({ ...placed, x: fx, y: fy });
      (pinsOfSlot.get(placed.slot) ?? pinsOfSlot.set(placed.slot, []).get(placed.slot)!).push(
        placed
      );
    });
  }

  // each pad a layer shows is a pin's or stands alone
  const ofPin: Array<{ feature: PadFeature; pin: PlacedPin }> = [];
  const alone = new Map<string, PadFeature[]>();
  const slotName = new Map<string, string>();
  for (const feature of features) {
    let pin: PlacedPin | undefined;
    // a pin's pad may name its pin: with its part, as `part.pin` in one word, or alone
    let named =
      feature.refdes !== undefined && feature.pin !== undefined
        ? pinsByName.get(pinKey(feature.refdes, feature.pin))
        : undefined;
    const word = feature.refdes === undefined ? (feature.pin ?? "") : "";
    for (let dot = word.indexOf("."); dot >= 0 && !named; dot = word.indexOf(".", dot + 1))
      named = pinsByName.get(pinKey(word.slice(0, dot), word.slice(dot + 1)));
    // several pads may share a pin number: the nearest is the one shown
    const nearest = named?.reduce((a, b) =>
      Math.hypot(a.x - feature.x, a.y - feature.y) <= Math.hypot(b.x - feature.x, b.y - feature.y)
        ? a
        : b
    );
    // a pad that names its pin is that pin's pad, wherever the layer shows it
    if (nearest) {
      pin = nearest;
    } else if (!feature.via) {
      const found = pinsAt.find(
        feature.x,
        feature.y,
        tol,
        (p) => feature.pin === undefined || p.pin === feature.pin
      );
      pin = found && pinsOfSlot.get(found.slot)!.find((p) => p.refdes === found.refdes);
    }
    if (!pin) {
      const key = `${feature.name ?? ""}\0${feature.x},${feature.y}`;
      (alone.get(key) ?? alone.set(key, []).get(key)!).push(feature);
      continue;
    }
    ofPin.push({ feature, pin });
    if (feature.net !== undefined && isCopper(feature.layer) && pin.pin !== undefined)
      addPin(feature.net, pin.refdes, pin.pin);
    if (feature.name !== undefined && !slotName.has(pin.slot)) slotName.set(pin.slot, feature.name);
  }

  // --- padstacks --------------------------------------------------------------------------
  const units = new Map<string, Unit>();
  const unitOf = (key: string, name?: string): Unit => {
    let unit = units.get(key);
    if (!unit) {
      const def = name === undefined ? undefined : defs.get(name);
      unit = {
        ...(name !== undefined ? { name } : {}),
        ...(def ? { def } : {}),
        instances: 0,
        seen: new Map(),
        holes: [],
        slots: [],
        dx: 0,
        dy: 0,
      };
      units.set(key, unit);
    }
    return unit;
  };
  const unitOfSlot = new Map<string, Unit>();
  for (const [footprint, pads] of packages)
    pads.forEach((pad, k) => {
      const slot = slotKey(footprint, k);
      const name = pad.named ?? slotName.get(slot);
      const unit = unitOf(name !== undefined ? `N\0${name}` : `S\0${slot}`, name);
      unitOfSlot.set(slot, unit);
      unit.instances += users.get(footprint)?.length ?? 0;
      // the figure's offset, turned back from the footprint's frame to the pad's own
      const [[dx, dy]] = moved([[pad.dx, pad.dy]], { ...IDENTITY, rotation: -pad.rotation });
      if (name === undefined) [unit.dx, unit.dy] = [dx, dy];
      if (pad.shape && top !== undefined)
        unit.fallback ??= materialize({ ...pad.shape, rotation: pad.shape.rotation }, dx, dy);
    });

  const holesAt = near<Hole>();
  for (const hole of holes) holesAt.add(hole);
  const slotsAt = near<Slot>();
  for (const slot of slots) slotsAt.add(slot);
  /** A slot as the padstack of a pin turned by `rotation` states it. */
  const inFrame = (slot: Slot, rotation: number): Slot | undefined =>
    rotation % 180 === 0
      ? slot
      : rotation % 90 === 0
        ? { ...slot, width: slot.height, height: slot.width }
        : undefined;
  const samePad = (a: BoardPad, b: BoardPad): boolean => JSON.stringify(a) === JSON.stringify(b);
  const show = (
    unit: Unit,
    layer: string,
    pad: BoardPad,
    dx: number,
    dy: number,
    feature: PadFeature
  ) => {
    const entry = unit.seen.get(layer);
    if (!entry) unit.seen.set(layer, { pad, dx, dy, agree: true, features: [feature] });
    else {
      entry.features.push(feature);
      if (!samePad(entry.pad, pad) || Math.hypot(entry.dx - dx, entry.dy - dy) > 2 * tol)
        entry.agree = false;
    }
  };

  for (const { feature, pin } of ofPin) {
    const unit = unitOfSlot.get(pin.slot)!;
    if (!feature.shape) {
      leftOut.figures++;
      continue;
    }
    const s = pin.bottom ? -1 : 1;
    // the figure as the padstack states it: the pin's turn and mirror taken off
    const pad = materialize({
      pad: feature.shape.pad,
      rotation: s * (feature.shape.rotation - pin.rotation),
      mirror: pin.bottom !== feature.shape.mirror,
    });
    const [[ux, uy]] = moved([[feature.x - pin.x, feature.y - pin.y]], {
      ...IDENTITY,
      rotation: -pin.rotation,
    });
    const layer = pin.bottom ? (opposite(feature.layer) ?? feature.layer) : feature.layer;
    show(unit, layer, pad, pin.bottom ? -ux : ux, uy, feature);
  }
  for (const pins of pinsOfSlot.values())
    for (const pin of pins) {
      const hole = holesAt.find(pin.x, pin.y, tol);
      if (hole) unitOfSlot.get(pin.slot)!.holes.push(hole);
      const slot = slotsAt.find(pin.x, pin.y, tol);
      if (slot) unitOfSlot.get(pin.slot)!.slots.push(inFrame(slot, pin.rotation));
    }

  /** A padstack as it reads from the other side: its layers swapped, its figures mirrored. */
  const mirroredStack = (def: BoardPadstack): BoardPadstack => {
    const flip = (pads: BoardPadstack["pads"]): BoardPadstack["pads"] =>
      Object.fromEntries(
        Object.entries(pads).map(([layer, pad]) => {
          const { x, y, rotation, ...rest } = pad;
          return [
            opposite(layer) ?? layer,
            materialize(
              { pad: rest as BoardPad, rotation: -(rotation ?? 0), mirror: true },
              x ? -x : 0,
              y
            ),
          ];
        })
      );
    return {
      ...def,
      pads: flip(def.pads),
      ...(def.antipads ? { antipads: flip(def.antipads) } : {}),
      ...(def.thermals ? { thermals: flip(def.thermals) } : {}),
    };
  };

  interface Lone {
    unit: Unit;
    x: number;
    y: number;
    rotation: number;
    net?: string;
  }
  const lone: Lone[] = [];
  for (const group of alone.values()) {
    const { name, x, y } = group[0];
    const net = group.find((g) => g.net !== undefined && isCopper(g.layer))?.net;
    let unit: Unit;
    let rotation = 0;
    const def = name === undefined ? undefined : defs.get(name);
    if (name !== undefined && def) {
      const on = (stack: BoardPadstack) => group.find((g) => g.shape && stack.pads[g.layer]);
      // shown only on the layers facing the ones it is defined on: it is placed mirrored
      const flipped =
        !on(def) && group.some((g) => def.pads[opposite(g.layer) ?? ""])
          ? mirroredPadstackName(name)
          : undefined;
      unit = unitOf(`N\0${flipped ?? name}`, name);
      if (flipped) {
        unit.def ??= mirroredStack(def);
        unit.def = unit.def === def ? mirroredStack(def) : unit.def;
        unit.name = flipped;
      }
      const first = on(unit.def!);
      // how the pad is turned: its figure against the padstack's own
      if (first)
        rotation = turned(
          (materialize(first.shape!).rotation ?? 0) - (unit.def!.pads[first.layer].rotation ?? 0)
        );
    } else unit = unitOf(name !== undefined ? `N\0${name}` : `L\0${x},${y}`, name);
    unit.instances++;
    for (const feature of group) {
      if (!feature.shape) {
        leftOut.figures++;
        continue;
      }
      show(
        unit,
        feature.layer,
        materialize({ ...feature.shape, rotation: feature.shape.rotation - rotation }),
        0,
        0,
        feature
      );
    }
    const hole = holesAt.find(x, y, tol);
    if (hole) unit.holes.push(hole);
    const slot = slotsAt.find(x, y, tol);
    if (slot) unit.slots.push(inFrame(slot, rotation));
    lone.push({ unit, x, y, rotation, ...(net !== undefined ? { net } : {}) });
  }

  const padstacks: Record<string, BoardPadstack> = {};
  const bySignature = new Map<string, string>();
  let unnamed = 0;
  /** Draw a pad where a layer shows it: its padstack does not state it. */
  const drawPad = (feature: PadFeature): void => {
    if (feature.shape)
      draw(
        feature.layer,
        feature.net,
        place(padOutline(materialize(feature.shape)), { ...IDENTITY, x: feature.x, y: feature.y })
      );
  };
  let slotsStated = 0;
  const settle = (unit: Unit): string => {
    if (unit.result !== undefined) return unit.result;
    const stack: BoardPadstack = unit.def
      ? { ...unit.def, pads: { ...unit.def.pads } }
      : { pads: {} };
    // the offset the padstack's own pads have: a figure shown there is the same pad
    const own = Object.values(unit.def?.pads ?? {})[0];
    const [refX, refY] = unit.def ? [own?.x ?? 0, own?.y ?? 0] : [unit.dx, unit.dy];
    for (const [layer, entry] of unit.seen) {
      if (unit.def?.pads[layer]) continue;
      const whole = entry.agree && entry.features.length === unit.instances;
      const offset =
        Math.hypot(entry.dx - refX, entry.dy - refY) <= 2 * tol
          ? [refX, refY]
          : Math.hypot(entry.dx, entry.dy) <= 2 * tol
            ? [0, 0]
            : // every use shows the pad at one offset from its pin: that is where the pad is
              [entry.dx, entry.dy];
      if (whole) {
        stack.pads[layer] = {
          ...entry.pad,
          ...(offset[0] ? { x: offset[0] } : {}),
          ...(offset[1] ? { y: offset[1] } : {}),
        } as BoardPad;
      } else {
        entry.features.forEach(drawPad);
      }
    }
    // a padstack the file defines states its own hole: one found at a pin of it is another's
    if (!unit.def && unit.holes.length) {
      const [first] = unit.holes;
      const same = unit.holes.every((h) => h.drill === first.drill && h.plated === first.plated);
      if (same && unit.holes.length === unit.instances) {
        stack.drill = first.drill;
        if (!first.plated) stack.plated = false;
      }
    }
    if (stack.drill !== undefined) for (const hole of unit.holes) hole.used = true;
    const [slot] = unit.slots;
    if (
      stack.slot === undefined &&
      slot &&
      unit.slots.length === unit.instances &&
      unit.slots.every(
        (s) => s?.width === slot.width && s.height === slot.height && s.square === slot.square
      )
    ) {
      stack.slot = { width: slot.width, height: slot.height };
      // the slot is the hole: the diameter a definition gives beside it is the slot's width
      delete stack.drill;
      if (slot.square) stack.square = true;
      slotsStated += unit.slots.length;
    }
    if (!Object.keys(stack.pads).length && stack.drill === undefined && unit.fallback && top)
      stack.pads[top] = unit.fallback;
    let name = unit.name;
    if (name === undefined) {
      const signature = JSON.stringify(stack);
      name = bySignature.get(signature);
      if (name === undefined) {
        do name = unnamedPadstackName(++unnamed);
        while (defs.has(name));
        bySignature.set(signature, name);
      }
    }
    padstacks[name] ??= stack;
    return (unit.result = name);
  };

  const footprints: Record<string, BoardFootprint> = {};
  for (const [footprint, pads] of packages) {
    footprints[footprint] = {
      pads: pads.map((pad, k) => ({
        ...(pad.pin !== undefined ? { pin: pad.pin } : {}),
        x: pad.x,
        y: pad.y,
        ...(pad.rotation ? { rotation: pad.rotation } : {}),
        padstack: settle(unitOfSlot.get(slotKey(footprint, k))!),
      })),
    };
  }

  // --- copper -----------------------------------------------------------------------------
  const boardCopper: NonNullable<UniversalBoard["copper"]> = {};
  const addVia = (net: string | undefined, via: NonNullable<BoardNetCopper["vias"]>[number]) =>
    ((boardCopper[net ?? ""] ??= {}).vias ??= []).push(via);
  for (const pad of lone)
    addVia(pad.net, {
      x: pad.x,
      y: pad.y,
      ...(pad.rotation ? { rotation: pad.rotation } : {}),
      padstack: settle(pad.unit),
    });
  // a hole with no pad about it is a padstack of its own
  for (const hole of holes) {
    if (hole.used) continue;
    hole.used = true;
    const unit = unitOf(`H\0${hole.x},${hole.y}`);
    unit.instances = 1;
    unit.holes.push(hole);
    addVia(hole.net, { x: hole.x, y: hole.y, padstack: settle(unit) });
  }
  // a padstack the file defines and nothing uses is still the board's
  for (const [name, def] of defs) padstacks[name] ??= def;
  for (const [net, c] of copper) {
    const entry = (boardCopper[net] ??= {});
    if (c.tracks.length) entry.tracks = c.tracks;
    if (c.pours.length) entry.pours = c.pours;
  }
  for (const net of Object.keys(boardCopper)) if (net) nets[net] ??= {};
  leftOut.slots += slots.length - slotsStated;

  // A negative layer with no copper stated on it is a plane as wide as the board: its copper
  // is the profile less what the layer draws, and each piece is under the net of the holes
  // that reach it (docs/ipc2581-format.md §3.10). A hole reaches a plane it passes through
  // where its padstack states nothing on the layer, or a thermal and no antipad.
  // the copper layers alone say how far a hole runs: a mask is no layer below a plane
  const order = new Map(
    layers.filter((layer) => layer.type === "copper").map((layer, at) => [layer.name, at])
  );
  // the drilled pins and vias on a net, placed: worked out for the first such plane only
  let found: { net: string; x: number; y: number; padstack: string }[] | undefined;
  const holesOnNets = () => {
    if (found) return found;
    const view = { layers, nets, components, footprints, padstacks } as UniversalBoard;
    const pinNets = netsByPin(view);
    return (found = [
      ...Object.entries(boardCopper).flatMap(([net, c]) =>
        (c.vias ?? []).map((via) => ({ net, x: via.x, y: via.y, padstack: via.padstack }))
      ),
      ...Object.keys(components).flatMap((refdes) =>
        placedPads(view, refdes, pinNets).map((p) => ({ ...p, net: p.net ?? "" }))
      ),
    ].filter((hole) => hole.net && padstacks[hole.padstack]?.drill));
  };
  if (outline && "points" in outline && !("width" in outline))
    for (const { name } of layers) {
      if (!negativeLayers.has(name) || !isCopper(name)) continue;
      if (Object.values(boardCopper).some((c) => c.pours?.some((pour) => pour.layer === name)))
        continue;
      const at = order.get(name)!;
      const reaching = holesOnNets().filter(({ padstack }) => {
        const stack = padstacks[padstack];
        if (stack.pads[name] || stack.antipads?.[name]) return false;
        const span = [stack.pads, stack.antipads ?? {}, stack.thermals ?? {}]
          .flatMap((byLayer) => Object.keys(byLayer))
          .map((layer) => order.get(layer) ?? at);
        return Math.min(...span) < at && Math.max(...span) > at;
      });
      let copper = [{ points: outline.points, ...(outline.voids ? { voids: outline.voids } : {}) }];
      try {
        copper = planeCopper(copper, drawings[name] ?? []);
      } catch {
        leftOut.wholePlanes++;
      }
      const whole = new Set(reaching.map(({ net }) => net));
      for (const area of copper) {
        // a plane of one net is that net's in every piece; a split one piece by piece
        const inside =
          whole.size === 1
            ? whole
            : new Set(reaching.filter(({ x, y }) => inArea(area, x, y)).map(({ net }) => net));
        if (inside.size !== 1) leftOut.unnamedPlaneAreas++;
        ((boardCopper[inside.size === 1 ? [...inside][0] : ""] ??= {}).pours ??= []).push({
          layer: name,
          ...area,
        });
      }
    }

  return {
    board: {
      layers,
      nets,
      components,
      ...(Object.keys(footprints).length ? { footprints } : {}),
      ...(Object.keys(padstacks).length ? { padstacks } : {}),
      ...(Object.keys(boardCopper).length ? { copper: boardCopper } : {}),
      ...(Object.keys(drawings).length ? { drawings } : {}),
    },
    ...(revision !== undefined ? { revision } : {}),
    leftOut,
  };
};
