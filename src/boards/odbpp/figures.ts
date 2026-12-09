/**
 * What the features of an ODB++ job's layers are in the document: tracks, pours, pads and
 * holes, and drawings (`docs/odbpp-format.md` §9 to §11), each under the net the job's net
 * data gives it, and the pads and the hole of one pin or one via as one padstack (§13).
 */

import { unnamedPadstackName } from "../naming.js";
import { clean, placePoints, placer } from "../placement.js";
import type {
  BoardDrawings,
  BoardNetCopper,
  BoardPad,
  BoardPadstack,
  BoardPoint,
} from "../universal-board.js";
import type { Feature, Features } from "./features.js";
import { padOutline, standardSymbol, thermalRelief, type Area } from "./symbols.js";

interface Line {
  points: BoardPoint[];
  width: number;
  cap?: "square";
}
/** A line or an area: the two figures every feature comes down to. */
type Figure = Line | Area;

/** A symbol as a pad, or as the figures of a symbol that is no single pad. */
type SymbolShape = BoardPad | Figure[];

/** The features the job's net data names as one pin's or one via's. */
export interface PadGroup {
  holes: { x: number; y: number; rotation: number; hole: Partial<BoardPadstack> }[];
  pads: { layer: string; x: number; y: number; rotation: number; pad: BoardPad }[];
  /** What the pin or via removes from a negative layer. */
  planes: { layer: string; key: "antipads" | "thermals"; x: number; y: number; pad: BoardPad }[];
}

export const padGroup = (): PadGroup => ({ holes: [], pads: [], planes: [] });

/** Whose a feature is: its net, and the pin or via it is a part of. */
export interface Owner {
  net: string;
  group?: PadGroup;
}

/** A padstack placed on the board: one pin's or one via's hole and pads, as seen from the top. */
export interface PlacedStack {
  x: number;
  y: number;
  /** Counter-clockwise, in degrees, 0 to 360. */
  rotation: number;
  /** The turn that leaves the padstack as it is, in degrees: 0 where any turn does. */
  turns: number;
  stack: BoardPadstack;
}

/** The turn that leaves a figure of a padstack as it is: 0 for a circle on the padstack's origin. */
const turnsOf = (pad: BoardPad): number => (pad.x || pad.y ? 360 : shapeTurns(pad));

export interface OdbFigures {
  /** Tracks, pours and placed padstacks by net name, `""` for no net. */
  copper: Record<string, Required<BoardNetCopper>>;
  padstacks: Record<string, BoardPadstack>;
  drawings: BoardDrawings;
  /** Features the document does not state, counted by cause. */
  leftOut: Record<string, number>;
}

/**
 * How a layer's features are stated: `copper` as tracks, pours and pads; `pads` (a mask or
 * a paste layer) as pads and drawings; `drawn` as drawings; `negative` (a negative copper
 * layer) as drawings, and as the antipad or thermal of the pin or via a figure belongs to;
 * `drill` as holes; `rout` as holes that are plated only where they say so.
 */
export type LayerUse = "copper" | "pads" | "drawn" | "negative" | "drill" | "rout";

export const ERASING = "features that erase what is drawn before them";
export const TEXTS = "texts";
const SHAPED_LINES = "lines drawn with a symbol that is no circle and no square";
const RESIZED = "pads drawn with a resized symbol";
const UNKNOWN = "features drawn with a symbol this reader does not read";
const NO_SIZE = "pads of no size";
const NOT_HOLES = "features of a drill layer that are no round hole and no slot";

const turned = (rotation: number): number => clean(((rotation % 360) + 360) % 360);

const periods = new WeakMap<readonly BoardPoint[], number>();
/** The least turn, a quarter, a half or a whole, that puts an outline's points on themselves. */
const outlineTurns = (pad: Extract<BoardPad, { shape: "polygon" }>): number => {
  const known = periods.get(pad.points);
  if (known) return known;
  const rings = [pad.points, ...(pad.voids ?? [])];
  const at = (x: number, y: number) => `${Math.round(x)},${Math.round(y)}`;
  const own = new Set(rings.flatMap((ring) => ring.map((p) => at(p[0], p[1]))));
  const fits = (turn: (x: number, y: number) => string) =>
    rings.every((ring) => ring.every((p) => own.has(turn(p[0], p[1]))));
  const period = fits((x, y) => at(-y, x)) ? 90 : fits((x, y) => at(-x, -y)) ? 180 : 360;
  periods.set(pad.points, period);
  return period;
};

/** The turn that leaves a pad's own shape as it is: 0 for a circle. */
const shapeTurns = (pad: BoardPad): number => {
  if (pad.shape === "circle") return 0;
  if (pad.shape === "polygon") return outlineTurns(pad);
  return pad.width === pad.height ? 90 : 180;
};

/** A pad's turn, brought down by the turns that leave its shape as it is. */
const ownTurn = (pad: BoardPad, rotation: number): number => {
  const turns = shapeTurns(pad);
  return turns ? clean(turned(rotation) % turns) : 0;
};

const mirrorPoints = (points: readonly BoardPoint[]): BoardPoint[] =>
  placePoints(points, { x: 0, y: 0, rotation: 0 }, true);

/** A pad as it is seen through the board: mirrored left to right. */
const mirrorPad = (pad: BoardPad): BoardPad => {
  const { x, rotation, ...rest } = pad;
  const flipped: BoardPad =
    rest.shape === "polygon"
      ? {
          ...rest,
          points: mirrorPoints(rest.points),
          ...(rest.voids ? { voids: rest.voids.map(mirrorPoints) } : {}),
        }
      : rest;
  const turn = rotation ? ownTurn(flipped, -rotation) : 0;
  return { ...flipped, ...(x ? { x: clean(-x) } : {}), ...(turn ? { rotation: turn } : {}) };
};

/**
 * A padstack as it is described for a part on the bottom: seen from above with the part on
 * the top, so every figure mirrored and every layer its opposite.
 */
export const mirrorStack = (
  stack: BoardPadstack,
  opposite: (layer: string) => string,
  /** A layer's place in the board, so the layers keep the order every padstack states them in. */
  rank: (layer: string) => number
): BoardPadstack => {
  const flip = (byLayer: Record<string, BoardPad>) =>
    Object.fromEntries(
      Object.entries(byLayer)
        .map(([layer, pad]): [string, BoardPad] => [opposite(layer), mirrorPad(pad)])
        .sort((a, b) => rank(a[0]) - rank(b[0]))
    );
  const { pads, antipads, thermals, ...hole } = stack;
  return {
    ...hole,
    pads: flip(pads),
    ...(antipads ? { antipads: flip(antipads) } : {}),
    ...(thermals ? { thermals: flip(thermals) } : {}),
  };
};

/**
 * A padstack placed at a quarter turn, stated without the turn: figures that are all around
 * the origin, turned a quarter, are the same figures with width and height exchanged. Stated
 * so, the same pad is the same padstack however its part is turned.
 */
export const withoutQuarterTurn = (
  stack: BoardPadstack,
  rotation: number
): { stack: BoardPadstack; rotation: number } => {
  const { pads, antipads, thermals, ...hole } = stack;
  const all = [pads, antipads ?? {}, thermals ?? {}].flatMap((byLayer) => Object.values(byLayer));
  if (
    !(rotation >= 90 && rotation < 180) ||
    stack.slot ||
    !all.every((pad) => pad.shape !== "polygon" && !pad.x && !pad.y && !pad.rotation)
  )
    return { stack, rotation };
  const quarter = (byLayer: Record<string, BoardPad>) =>
    Object.fromEntries(
      Object.entries(byLayer).map(([layer, pad]): [string, BoardPad] => [
        layer,
        "height" in pad ? { ...pad, width: pad.height, height: pad.width } : pad,
      ])
    );
  return {
    rotation: clean(rotation - 90),
    stack: {
      ...hole,
      pads: quarter(pads),
      ...(antipads ? { antipads: quarter(antipads) } : {}),
      ...(thermals ? { thermals: quarter(thermals) } : {}),
    },
  };
};

/**
 * The padstacks of one pin or one via. Its features are one padstack where no layer holds
 * two of them, with `at` or the hole as its origin; otherwise the features at each point
 * are a padstack of their own.
 */
export const stacksOf = (group: PadGroup, at?: { x: number; y: number }): PlacedStack[] => {
  const items = [...group.holes, ...group.pads];
  if (!items.length) return [];
  const layers = group.pads.map((pad) => pad.layer);
  const one = group.holes.length <= 1 && new Set(layers).size === layers.length;
  const key = (item: { x: number; y: number }) => `${Math.round(item.x)},${Math.round(item.y)}`;
  const keys = one ? ["all"] : [...new Set(items.map(key))];
  return keys.map((k): PlacedStack => {
    const mine = <T extends { x: number; y: number }>(list: T[]) =>
      one ? list : list.filter((item) => key(item) === k);
    const [hole] = mine(group.holes);
    const pads = mine(group.pads);
    const origin = hole ?? (one && at ? at : pads[0]);
    // a slot's direction is the padstack's turn; otherwise the turn of its first pad that has one
    const rotation = hole?.hole.slot
      ? turned(hole.rotation)
      : (pads.map((p) => ownTurn(p.pad, p.rotation)).find(Boolean) ?? 0);
    const back = placer({ x: 0, y: 0, rotation: -rotation }, false);
    const figure = (item: { x: number; y: number; pad: BoardPad }, own: number): BoardPad => {
      const [x, y] = back(item.x - origin.x, item.y - origin.y).map(
        // to a hundredth of a micrometre: two files of a job round the same point apart by less
        (v) => Math.round(v * 100) / 100 || 0
      );
      return {
        ...item.pad,
        ...(x ? { x } : {}),
        ...(y ? { y } : {}),
        ...(own ? { rotation: own } : {}),
      };
    };
    // what the group removes from a plane is stated with its hole
    const planes =
      k === (!one && group.holes[0] ? key(group.holes[0]) : keys[0]) ? group.planes : [];
    const on = (which: "antipads" | "thermals") => {
      const found = planes.filter((p) => p.key === which);
      return found.length
        ? { [which]: Object.fromEntries(found.map((p) => [p.layer, figure(p, 0)])) }
        : {};
    };
    const stack: BoardPadstack = {
      ...hole?.hole,
      pads: Object.fromEntries(
        pads.map((p) => [p.layer, figure(p, ownTurn(p.pad, p.rotation - rotation))])
      ),
      ...on("antipads"),
      ...on("thermals"),
    };
    const turns = Math.max(
      stack.slot ? 180 : 0,
      ...[stack.pads, stack.antipads ?? {}, stack.thermals ?? {}].flatMap((byLayer) =>
        Object.values(byLayer).map(turnsOf)
      )
    );
    return { x: origin.x, y: origin.y, rotation: turns ? rotation : 0, turns, stack };
  });
};

/** The reader of one job's features: it keeps the job's symbols and the padstacks it names. */
export const figureReader = (
  /** The features file of a user symbol, by the symbol's name. */
  userSymbol: (name: string) => Features | undefined
): {
  figures: OdbFigures;
  /** State a layer's features; `owner` says whose the feature at a place in the file is. */
  add: (
    file: Features,
    use: LayerUse,
    layer: string,
    owner?: (feature: number) => Owner | undefined
  ) => void;
  /** The name of a padstack, the same for the same hole and pads. */
  padstackName: (padstack: BoardPadstack) => string;
  /** A net's copper, `""` for no net. */
  copperOf: (net: string) => Required<BoardNetCopper>;
} => {
  const copper: Record<string, Required<BoardNetCopper>> = {};
  const figures: OdbFigures = { copper, padstacks: {}, drawings: {}, leftOut: {} };
  const leave = (cause: string) => (figures.leftOut[cause] = (figures.leftOut[cause] ?? 0) + 1);
  const copperOf = (net: string) => (copper[net] ??= { tracks: [], vias: [], pours: [] });

  const shapes = new Map<string, SymbolShape | undefined>();
  /** A symbol's shape: a standard symbol by its name, a user symbol by its own features. */
  const shapeOf = (name: string, unit: number, depth = 0): SymbolShape | undefined => {
    const key = `${unit} ${name}`;
    if (shapes.has(key)) return shapes.get(key);
    let shape: SymbolShape | undefined = standardSymbol(name, unit);
    if (!shape && depth < 4) {
      const own = userSymbol(name);
      if (own) {
        const drawn = own.features.flatMap((feature) => figuresOf(feature, own, depth + 1));
        // a symbol that is one area is a pad of that outline
        shape =
          drawn.length === 1 && !("width" in drawn[0]) ? { shape: "polygon", ...drawn[0] } : drawn;
      }
    }
    shapes.set(key, shape);
    return shape;
  };
  const symbolOf = (feature: { symbol: number }, file: Features, depth: number) => {
    const symbol = file.symbols[feature.symbol];
    return symbol && shapeOf(symbol.name, symbol.unit ?? file.symbolUnit, depth);
  };

  /** The line a line or an arc feature draws: a circle draws round ends, a square square ones. */
  const lineOf = (
    feature: Extract<Feature, { kind: "line" | "arc" }>,
    file: Features,
    depth: number
  ): Line | undefined => {
    const pen = symbolOf(feature, file, depth);
    if (!pen) return void leave(UNKNOWN);
    const round = !Array.isArray(pen) && pen.shape === "circle";
    const square = !Array.isArray(pen) && pen.shape === "rectangle" && pen.width === pen.height;
    if (!round && !square) return void leave(SHAPED_LINES);
    const { from, to } = feature;
    let points: BoardPoint[] = [from, to];
    if (feature.kind === "arc") {
      const [cx, cy] = feature.centre;
      const turn = feature.clockwise ? "cw" : "ccw";
      // an arc that ends where it begins is a full circle: two half circles
      points =
        from[0] === to[0] && from[1] === to[1]
          ? [
              from,
              [clean(2 * cx - from[0]), clean(2 * cy - from[1]), cx, cy, turn],
              [...to, cx, cy, turn],
            ]
          : [from, [...to, cx, cy, turn]];
    }
    return { points, width: pen.width, ...(square ? { cap: "square" as const } : {}) };
  };

  /** A pad feature's symbol, placed: the pad's outline, or the figures of a symbol that is no pad. */
  const placed = (feature: Extract<Feature, { kind: "pad" }>, shape: SymbolShape): Figure[] => {
    const at = { x: feature.x, y: feature.y, rotation: feature.rotation };
    const place = (points: readonly BoardPoint[]) => placePoints(points, at, feature.mirrored);
    return (Array.isArray(shape) ? shape : [padOutline(shape)]).map((figure) =>
      "width" in figure
        ? { ...figure, points: place(figure.points) }
        : {
            points: place(figure.points),
            ...(figure.voids ? { voids: figure.voids.map(place) } : {}),
          }
    );
  };

  /** One feature as lines and areas. */
  const figuresOf = (feature: Feature, file: Features, depth = 0): Figure[] => {
    if (!feature.positive) return (leave(ERASING), []);
    switch (feature.kind) {
      case "line":
      case "arc": {
        const line = lineOf(feature, file, depth);
        return line ? [line] : [];
      }
      case "surface":
        return feature.islands.map(({ points, holes }) => ({
          points,
          ...(holes.length ? { voids: holes } : {}),
        }));
      case "pad": {
        if (feature.resize !== undefined) return (leave(RESIZED), []);
        const shape = symbolOf(feature, file, depth);
        return shape ? placed(feature, shape) : (leave(UNKNOWN), []);
      }
      case "text":
        return (leave(TEXTS), []);
    }
  };

  const names = new Map<string, string>();
  const padstackName = (padstack: BoardPadstack): string => {
    const key = JSON.stringify(padstack);
    let name = names.get(key);
    if (!name) {
      name = unnamedPadstackName(names.size + 1);
      names.set(key, name);
      figures.padstacks[name] = padstack;
    }
    return name;
  };

  /** A pad feature's symbol as one pad, a mirrored one as the pad of the mirrored outline. */
  const padOf = (
    feature: Extract<Feature, { kind: "pad" }>,
    file: Features
  ): BoardPad | "no size" | undefined => {
    if (!feature.positive || feature.resize !== undefined) return undefined;
    const shape = symbolOf(feature, file, 0);
    if (!shape || Array.isArray(shape)) return undefined;
    if ("width" in shape && !(shape.width && (shape.shape === "circle" || shape.height)))
      return "no size";
    return feature.mirrored && shape.shape === "polygon"
      ? {
          shape: "polygon",
          points: mirrorPoints(shape.points),
          ...(shape.voids ? { voids: shape.voids.map(mirrorPoints) } : {}),
        }
      : shape;
  };

  const add = (
    file: Features,
    use: LayerUse,
    layer: string,
    owner?: (feature: number) => Owner | undefined
  ) => {
    const draw = (drawn: Figure[]) => {
      if (!drawn.length) return;
      const on = (figures.drawings[layer] ??= []);
      for (const figure of drawn) on.push(figure);
    };
    for (const [index, feature] of file.features.entries()) {
      const whose = owner?.(index);
      const net = whose?.net ?? "";
      if (use === "drill" || use === "rout") {
        if (!feature.positive) {
          leave(ERASING);
          continue;
        }
        const pen =
          feature.kind === "pad" || feature.kind === "line"
            ? symbolOf(feature, file, 0)
            : undefined;
        if (!pen || Array.isArray(pen) || pen.shape !== "circle") {
          leave(NOT_HOLES);
          continue;
        }
        // a drilled hole is plated unless it says it is not; a routed one where it says it is
        const attributes = feature.attributes ?? {};
        const bare =
          attributes[".drill"] === NON_PLATED ||
          (use === "rout" && !(".drill" in attributes) && !(".rout_plated" in attributes));
        const plated = bare ? { plated: false as const } : {};
        let hole: PadGroup["holes"][number];
        if (feature.kind === "pad")
          hole = {
            x: feature.x,
            y: feature.y,
            rotation: 0,
            hole: { drill: pen.width, ...plated },
          };
        else if (feature.kind === "line") {
          // a slot: the tool runs from one end to the other, so it is one tool longer than its run
          const [dx, dy] = [feature.to[0] - feature.from[0], feature.to[1] - feature.from[1]];
          hole = {
            x: clean((feature.from[0] + feature.to[0]) / 2),
            y: clean((feature.from[1] + feature.to[1]) / 2),
            rotation: (Math.atan2(dy, dx) * 180) / Math.PI,
            hole: {
              slot: { width: clean(Math.hypot(dx, dy) + pen.width), height: pen.width },
              ...plated,
            },
          };
        } else continue;
        if (whose?.group) whose.group.holes.push(hole);
        else {
          const rotation = turned(hole.rotation);
          copperOf(net).vias.push({
            x: hole.x,
            y: hole.y,
            ...(rotation ? { rotation } : {}),
            padstack: padstackName({ ...hole.hole, pads: {} }),
          });
        }
        continue;
      }
      // a text is stated by what its record says; the lines that draw it are not (§15)
      if (feature.kind === "text" && feature.positive && feature.text && feature.ySize > 0) {
        const rotation = turned(feature.rotation);
        (figures.drawings[layer] ??= []).push({
          text: feature.text,
          x: feature.x,
          y: feature.y,
          height: feature.ySize,
          ...(rotation ? { rotation } : {}),
          ...(feature.xSize > 0 ? { charWidth: feature.xSize } : {}),
          ...(feature.mirrored ? { mirrored: true as const } : {}),
          font: feature.font,
        });
        continue;
      }
      // what a pin or a via removes from a negative layer is its antipad or its thermal
      if (use === "negative" && feature.kind === "pad" && whose?.group && feature.positive) {
        const symbol = file.symbols[feature.symbol];
        const relief = symbol && thermalRelief(symbol.name, symbol.unit ?? file.symbolUnit);
        const pad = relief ?? padOf(feature, file);
        if (pad && pad !== "no size") {
          const own = ownTurn(pad, feature.rotation);
          whose.group.planes.push({
            layer,
            key: relief ? "thermals" : "antipads",
            x: feature.x,
            y: feature.y,
            pad: own ? { ...pad, rotation: own } : pad,
          });
          continue;
        }
      }
      // a pad of a copper, a mask or a paste layer is a part of a padstack
      if (feature.kind === "pad" && (use === "copper" || use === "pads")) {
        const pad = padOf(feature, file);
        if (pad === "no size") {
          leave(NO_SIZE);
          continue;
        }
        if (pad) {
          const item = { layer, x: feature.x, y: feature.y, rotation: feature.rotation, pad };
          if (whose?.group) whose.group.pads.push(item);
          else {
            const [stack] = stacksOf({ holes: [], pads: [item], planes: [] });
            copperOf(net).vias.push({
              x: stack.x,
              y: stack.y,
              ...(stack.rotation ? { rotation: stack.rotation } : {}),
              padstack: padstackName(stack.stack),
            });
          }
          continue;
        }
      }
      const drawn = figuresOf(feature, file);
      // a pin's pad drawn as an area is a pad of that outline
      if (
        whose?.group &&
        feature.kind === "surface" &&
        (use === "copper" || use === "pads") &&
        drawn.length === 1 &&
        !("width" in drawn[0])
      ) {
        // around the middle of its extent, so the same outline elsewhere is the same pad
        const { points, voids } = drawn[0];
        const xs = points.map((p) => p[0]);
        const ys = points.map((p) => p[1]);
        const x = clean((Math.min(...xs) + Math.max(...xs)) / 2);
        const y = clean((Math.min(...ys) + Math.max(...ys)) / 2);
        const move = (ring: readonly BoardPoint[]) =>
          placePoints(ring, { x: -x, y: -y, rotation: 0 }, false);
        whose.group.pads.push({
          layer,
          x,
          y,
          rotation: 0,
          pad: {
            shape: "polygon",
            points: move(points),
            ...(voids ? { voids: voids.map(move) } : {}),
          },
        });
        continue;
      }
      if (use !== "copper") draw(drawn);
      else
        for (const figure of drawn)
          if ("width" in figure) copperOf(net).tracks.push({ layer, ...figure });
          else copperOf(net).pours.push({ layer, ...figure });
    }
  };

  return { figures, add, padstackName, copperOf };
};

/** The value of `.drill` on a hole that is not plated: the attribute's second option. */
const NON_PLATED = "1";
