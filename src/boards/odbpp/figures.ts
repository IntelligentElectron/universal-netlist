/**
 * What the features of an ODB++ job's layers are in the document: tracks, pours, pads and
 * holes, and drawings (`docs/odbpp-format.md` §9 to §11).
 */

import { unnamedPadstackName } from "../naming.js";
import { clean, placePoints } from "../placement.js";
import type {
  BoardDrawings,
  BoardNetCopper,
  BoardPad,
  BoardPadstack,
  BoardPoint,
} from "../universal-board.js";
import type { Feature, Features } from "./features.js";
import { padOutline, standardSymbol, type Area } from "./symbols.js";

interface Line {
  points: BoardPoint[];
  width: number;
  cap?: "square";
}
/** A line or an area: the two figures every feature comes down to. */
type Figure = Line | Area;

/** A symbol as a pad, or as the figures of a symbol that is no single pad. */
type SymbolShape = BoardPad | Figure[];

export interface OdbFigures {
  tracks: NonNullable<BoardNetCopper["tracks"]>;
  pours: NonNullable<BoardNetCopper["pours"]>;
  vias: NonNullable<BoardNetCopper["vias"]>;
  padstacks: Record<string, BoardPadstack>;
  drawings: BoardDrawings;
  /** Features the document does not state, counted by cause. */
  leftOut: Record<string, number>;
}

/**
 * How a layer's features are stated: `copper` as tracks, pours and pads; `pads` (a mask or
 * a paste layer) as pads and drawings; `drawn` as drawings; `drill` as holes.
 */
export type LayerUse = "copper" | "pads" | "drawn" | "drill";

export const ERASING = "features that erase what is drawn before them";
export const TEXTS = "texts";
const SHAPED_LINES = "lines drawn with a symbol that is no circle and no square";
const RESIZED = "pads drawn with a resized symbol";
const UNKNOWN = "features drawn with a symbol this reader does not read";
const NO_SIZE = "pads of no size";
const NOT_HOLES = "features of a drill layer that are no round hole and no slot";

/** The reader of one job's features: it keeps the job's symbols and the padstacks it names. */
export const figureReader = (
  /** The features file of a user symbol, by the symbol's name. */
  userSymbol: (name: string) => Features | undefined
): { figures: OdbFigures; add: (file: Features, use: LayerUse, layer: string) => void } => {
  const figures: OdbFigures = {
    tracks: [],
    pours: [],
    vias: [],
    padstacks: {},
    drawings: {},
    leftOut: {},
  };
  const leave = (cause: string) => (figures.leftOut[cause] = (figures.leftOut[cause] ?? 0) + 1);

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
  /** The name of a padstack, the same for the same hole and pads. */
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
  const turned = (rotation: number) => {
    const turn = clean(((rotation % 360) + 360) % 360);
    return turn ? { rotation: turn } : {};
  };

  const add = (file: Features, use: LayerUse, layer: string) => {
    const draw = (drawn: Figure[]) => {
      if (!drawn.length) return;
      const on = (figures.drawings[layer] ??= []);
      for (const figure of drawn) on.push(figure);
    };
    for (const feature of file.features) {
      if (use === "drill") {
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
        const plated =
          feature.attributes?.[".drill"] === NON_PLATED ? { plated: false as const } : {};
        if (feature.kind === "pad")
          figures.vias.push({
            x: feature.x,
            y: feature.y,
            padstack: padstackName({ drill: pen.width, ...plated, pads: {} }),
          });
        else if (feature.kind === "line") {
          // a slot: the tool runs from one end to the other, so it is one tool longer than its run
          const [dx, dy] = [feature.to[0] - feature.from[0], feature.to[1] - feature.from[1]];
          figures.vias.push({
            x: clean((feature.from[0] + feature.to[0]) / 2),
            y: clean((feature.from[1] + feature.to[1]) / 2),
            ...turned((Math.atan2(dy, dx) * 180) / Math.PI),
            padstack: padstackName({
              slot: { width: clean(Math.hypot(dx, dy) + pen.width), height: pen.width },
              ...plated,
              pads: {},
            }),
          });
        }
        continue;
      }
      // a pad of a copper, a mask or a paste layer is a padstack placed on the board
      if (
        feature.kind === "pad" &&
        use !== "drawn" &&
        feature.positive &&
        feature.resize === undefined
      ) {
        const shape = symbolOf(feature, file, 0);
        if (
          shape &&
          !Array.isArray(shape) &&
          "width" in shape &&
          !(shape.width && (shape.shape === "circle" || shape.height))
        ) {
          leave(NO_SIZE);
          continue;
        }
        if (shape && !Array.isArray(shape)) {
          // a mirrored pad is the pad of the mirrored outline
          const pad: BoardPad =
            feature.mirrored && shape.shape === "polygon"
              ? {
                  shape: "polygon",
                  points: placePoints(shape.points, { x: 0, y: 0, rotation: 0 }, true),
                  ...(shape.voids
                    ? {
                        voids: shape.voids.map((ring) =>
                          placePoints(ring, { x: 0, y: 0, rotation: 0 }, true)
                        ),
                      }
                    : {}),
                }
              : shape;
          figures.vias.push({
            x: feature.x,
            y: feature.y,
            ...turned(feature.rotation),
            padstack: padstackName({ pads: { [layer]: pad } }),
          });
          continue;
        }
      }
      const drawn = figuresOf(feature, file);
      if (use !== "copper") draw(drawn);
      else
        for (const figure of drawn)
          if ("width" in figure) figures.tracks.push({ layer, ...figure });
          else figures.pours.push({ layer, ...figure });
    }
  };

  return { figures, add };
};

/** The value of `.drill` on a hole that is not plated: the attribute's second option. */
const NON_PLATED = "1";
