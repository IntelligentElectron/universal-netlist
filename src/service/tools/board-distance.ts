/**
 * query_board_distance: every distance between two things on a board. Centre to centre,
 * copper edge to copper edge on each layer and across layers, hole wall to hole wall, hole
 * to copper, body to body on a named layer, and the routed length between two pins or vias
 * of one net.
 */

import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import {
  copperItems,
  holes,
  netGraph,
  pinNode,
  shortestPath,
  touching,
  viaNode,
  type CopperItem,
  type Hole,
} from "../../boards/connectivity.js";
import { loadBoard } from "../../boards/load.js";
import { straight } from "../../boards/plane.js";
import {
  CHORD,
  areaShape,
  closest,
  figureShapes,
  tree,
  type Nearest,
  type Shape,
  type Tree,
  type XY,
} from "../../boards/shapes.js";
import type { UniversalBoard } from "../../boards/universal-board.js";
import { copperNames, netsByPin, placedDrawings, placedPads } from "../../boards/view.js";
import type { ServiceContext } from "../context.js";

/** A gap between two edges: where it is and what it runs between. */
export interface Gap {
  gap: number;
  layer?: string;
  fromPoint: XY;
  toPoint: XY;
  fromWhat: string;
  toWhat: string;
  /** The two touch or overlap; `gap` is 0. */
  overlap?: true;
}

/** What a name resolved to. */
export interface Named {
  kind:
    "point" | "pin" | "component" | "net" | "via" | "track" | "pour" | "drawn copper" | "outline";
  name?: string;
  net?: string;
  /** The copper layer a component is mounted on, or a track, a pour or drawn copper lies on. */
  layer?: string;
  /** The copper layers the thing has copper on, in stackup order. */
  layers?: string[];
  center?: XY;
  width?: number;
  padstack?: string;
}

export interface BoardDistanceResult {
  board?: string;
  from: Named;
  to: Named;
  center?: { distance: number; dx: number; dy: number };
  copper?: Gap;
  copperByLayer?: Array<{ layer: string; gap: number }>;
  projected?: Gap;
  hole?: Gap;
  holeToCopper?: Gap;
  body?: Gap;
  routed?:
    | { length: number; byLayer: Array<{ layer: string; length: number }>; viaCount: number }
    | { throughPour: true }
    | { connected: false };
}

export interface DistanceOptions {
  copperLayer?: string;
  bodyLayer?: string;
}

/** One of the two things measured between. */
interface Thing {
  named: Named;
  /** Edges that count on every layer: a point's, the outline's. */
  everywhere?: Shape[];
  copper: Map<string, Shape[]>;
  holes: Hole[];
  /** The component whose footprint draws the thing's body. */
  refdes?: string;
  /** A pin or a via: an end of a routed path. */
  end?: { net: string; node: string };
}

const round = (v: number): number => Math.round(v * 10) / 10;
const quoted = (names: readonly string[]): string => names.map((n) => `'${n}'`).join(", ");

const NUMBER = String.raw`(-?\d+(?:\.\d+)?)`;
const POINT = new RegExp(String.raw`^\s*${NUMBER}\s*,\s*${NUMBER}\s*$`);
const AT = new RegExp(String.raw`^\s*at\s+${NUMBER}\s*,\s*${NUMBER}\s*$`, "i");

const dot = (at: XY, what: string): Shape => ({ rings: [[at]], filled: false, r: 0, what });

/** Copper items as a thing's copper, layer by layer in stackup order. */
const byLayer = (board: UniversalBoard, items: readonly CopperItem[]): Map<string, Shape[]> => {
  const out = new Map<string, Shape[]>();
  for (const layer of copperNames(board)) {
    const shapes = items.filter((item) => item.layer === layer).flatMap((item) => item.shapes);
    if (shapes.length) out.set(layer, shapes);
  }
  return out;
};

/** The pads of one pin, or of the pad at a position where it has no pin, as a thing. */
const pinThing = (
  board: UniversalBoard,
  refdes: string,
  pin: string | undefined,
  layer?: string,
  at?: XY
): Thing => {
  const mine = <T extends { refdes?: string; pin?: string }>(all: T[]): T[] =>
    all.filter((item) => item.pin === pin);
  const pads = placedPads(board, refdes, netsByPin(board)).filter(
    (pad) => pad.pin === pin && (pin !== undefined || (pad.x === at?.[0] && pad.y === at?.[1]))
  );
  const copper = byLayer(
    board,
    mine(copperItems(board, { refdes, layer })).filter(
      (item) =>
        item.kind === "pad" && (pin !== undefined || (item.x === at?.[0] && item.y === at?.[1]))
    )
  );
  const net = pads[0]?.net;
  return {
    named: {
      kind: "pin",
      name: pin === undefined ? refdes : `${refdes}.${pin}`,
      ...(net ? { net } : {}),
      layers: [...copper.keys()],
      // several pads on one pin number have no one centre
      ...(pads.length === 1 ? { center: [pads[0].x, pads[0].y] as XY } : {}),
      ...(pads.length === 1 ? { padstack: pads[0].padstack } : {}),
    },
    copper,
    holes: mine(holes(board, { refdes })).filter(
      (hole) => pin !== undefined || pads.some((pad) => hole.x === pad.x && hole.y === pad.y)
    ),
    ...(net && pin !== undefined ? { end: { net, node: pinNode(refdes, pin) } } : {}),
  };
};

/** The one copper object at a point: a via, then a pad, a track, drawn copper, a pour, a plane. */
const thingAt = (board: UniversalBoard, at: XY, layer: string | undefined): Thing | ErrorResult => {
  const probe = tree([dot(at, "")]);
  const order = copperNames(board);
  const rank = ["via", "pad", "track", "drawn", "pour"];
  const found = (planes?: false) =>
    copperItems(board, { around: at, layer, planes })
      .filter((item) => closest(probe, tree(item.shapes))?.gap === 0)
      .sort(
        (a, b) =>
          rank.indexOf(a.kind) - rank.indexOf(b.kind) ||
          order.indexOf(a.layer) - order.indexOf(b.layer)
      );
  // a negative layer's plane is worked out only where nothing else is at the point
  const hit = found(false)[0] ?? found()[0];
  if (!hit)
    return {
      error: `No copper is at ${at.join(",")}${layer === undefined ? "" : ` on layer '${layer}'`}.`,
    };
  if (hit.kind === "pad") return pinThing(board, hit.refdes!, hit.pin, layer, [hit.x!, hit.y!]);
  if (hit.kind === "via") {
    const copper = byLayer(
      board,
      copperItems(board, { net: hit.net, layer, planes: false }).filter(
        (item) => item.kind === "via" && item.index === hit.index
      )
    );
    return {
      named: {
        kind: "via",
        ...(hit.net ? { net: hit.net } : {}),
        layers: [...copper.keys()],
        center: [hit.x!, hit.y!],
        padstack: hit.padstack,
      },
      copper,
      holes: holes(board, { net: hit.net }).filter(
        (hole) => hole.refdes === undefined && hole.x === hit.x && hole.y === hit.y
      ),
      ...(hit.net ? { end: { net: hit.net, node: viaNode(hit.index!) } } : {}),
    };
  }
  return {
    named: {
      kind: hit.kind === "drawn" ? "drawn copper" : hit.kind,
      ...(hit.refdes ? { name: hit.refdes } : {}),
      ...(hit.net ? { net: hit.net } : {}),
      layer: hit.layer,
      ...(hit.width === undefined ? {} : { width: hit.width }),
    },
    copper: new Map([[hit.layer, hit.shapes]]),
    holes: [],
  };
};

/**
 * Read a name. A point, `at` a point and `outline` come first; any other text is a pin, then
 * a component, then a net.
 */
export const resolveThing = (
  board: UniversalBoard,
  text: string,
  copperLayer?: string
): Thing | ErrorResult => {
  const point = POINT.exec(text);
  if (point) {
    const at: XY = [Number(point[1]), Number(point[2])];
    return {
      named: { kind: "point", center: at },
      everywhere: [dot(at, "point")],
      copper: new Map(),
      holes: [],
    };
  }
  const where = AT.exec(text);
  if (where) return thingAt(board, [Number(where[1]), Number(where[2])], copperLayer);
  if (text === "outline") {
    const edges = board.layers
      .filter((l) => l.type === "outline")
      .flatMap((l) => board.drawings?.[l.name] ?? [])
      // the edge is a line, not an area: a thing on the board is not inside it
      .flatMap((f) => figureShapes(f, "board outline").map((s) => ({ ...s, filled: false })));
    if (!edges.length) return { error: "This board has no outline." };
    return { named: { kind: "outline" }, everywhere: edges, copper: new Map(), holes: [] };
  }
  for (let k = text.indexOf("."); k >= 0; k = text.indexOf(".", k + 1)) {
    const [refdes, pin] = [text.slice(0, k), text.slice(k + 1)];
    if (!Object.hasOwn(board.components, refdes)) continue;
    const footprint = board.footprints?.[board.components[refdes].footprint];
    if (footprint?.pads.some((pad) => pad.pin === pin))
      return pinThing(board, refdes, pin, copperLayer);
  }
  if (Object.hasOwn(board.components, text)) {
    const placed = board.components[text];
    const copper = byLayer(board, copperItems(board, { refdes: text, layer: copperLayer }));
    return {
      named: {
        kind: "component",
        name: text,
        layer: placed.layer,
        layers: [...copper.keys()],
        center: [placed.x, placed.y],
      },
      copper,
      holes: holes(board, { refdes: text }),
      refdes: text,
    };
  }
  if (text && (Object.hasOwn(board.nets, text) || Object.hasOwn(board.copper ?? {}, text))) {
    const copper = byLayer(board, copperItems(board, { net: text, layer: copperLayer }));
    return {
      named: { kind: "net", name: text, layers: [...copper.keys()] },
      copper,
      holes: holes(board, { net: text }),
    };
  }
  return { error: `'${text}' is not a pin, a component or a net of this board.` };
};

/** Line paths joined end to end: the ones that close, and the ones left open. */
const joinPaths = (paths: XY[][]): { closed: XY[][]; open: XY[][] } => {
  const key = ([x, y]: XY) => `${Math.round(x)},${Math.round(y)}`;
  const pool = [...paths];
  const out = { closed: [] as XY[][], open: [] as XY[][] };
  while (pool.length) {
    let chain = pool.pop()!;
    for (let grew = true; grew && key(chain[0]) !== key(chain.at(-1)!);) {
      grew = false;
      for (const [k, path] of pool.entries()) {
        const [head, tail] = [key(chain[0]), key(chain.at(-1)!)];
        if (key(path[0]) === tail) chain = [...chain, ...path.slice(1)];
        else if (key(path.at(-1)!) === tail) chain = [...chain, ...path.toReversed().slice(1)];
        else if (key(path.at(-1)!) === head) chain = [...path, ...chain.slice(1)];
        else if (key(path[0]) === head) chain = [...path.toReversed(), ...chain.slice(1)];
        else continue;
        pool.splice(k, 1);
        grew = true;
        break;
      }
    }
    (chain.length > 3 && key(chain[0]) === key(chain.at(-1)!) ? out.closed : out.open).push(chain);
  }
  return out;
};

/** What a component draws on a layer: its areas, its lines' centre lines, and the loops the lines close. */
const bodyShapes = (board: UniversalBoard, refdes: string, layer: string): Shape[] => {
  const figures = placedDrawings(board, refdes)
    .filter((placed) => placed.layer === layer)
    .map((placed) => placed.figure);
  const lines: XY[][] = [];
  const out: Shape[] = [];
  for (const figure of figures) {
    if ("text" in figure) continue;
    if ("width" in figure) lines.push(straight(figure.points, false, CHORD));
    else out.push(areaShape(figure.points, figure.voids, `area on ${layer}`));
  }
  const { closed, open } = joinPaths(lines);
  for (const ring of closed)
    out.push({ rings: [ring], filled: true, r: 0, what: `outline on ${layer}` });
  for (const path of open)
    out.push({ rings: [path], filled: false, r: 0, what: `line on ${layer}` });
  return out;
};

const trees = new WeakMap<readonly Shape[], Tree>();
const treeOf = (shapes: readonly Shape[]): Tree => {
  let kept = trees.get(shapes);
  if (!kept) trees.set(shapes, (kept = tree(shapes)));
  return kept;
};

const gapOf = (nearest: Nearest, layer?: string): Gap => ({
  gap: round(nearest.gap),
  ...(layer === undefined ? {} : { layer }),
  fromPoint: [round(nearest.from[0]), round(nearest.from[1])],
  toPoint: [round(nearest.to[0]), round(nearest.to[1])],
  fromWhat: nearest.a.what,
  toWhat: nearest.b.what,
  ...(nearest.gap === 0 ? { overlap: true as const } : {}),
});

const between = (a: readonly Shape[], b: readonly Shape[], layer?: string): Gap | undefined => {
  const nearest = a.length && b.length ? closest(treeOf(a), treeOf(b)) : undefined;
  return nearest && gapOf(nearest, layer);
};

const smallest = (gaps: Array<Gap | undefined>): Gap | undefined =>
  gaps.filter((g): g is Gap => !!g).sort((a, b) => a.gap - b.gap)[0];

/** Every distance between two things of a board, or a refusal in one sentence. */
export const measureDistance = (
  board: UniversalBoard,
  fromText: string,
  toText: string,
  options: DistanceOptions = {}
): BoardDistanceResult | ErrorResult => {
  const order = copperNames(board);
  if (options.copperLayer !== undefined && !order.includes(options.copperLayer))
    return {
      error: `'${options.copperLayer}' is not a copper layer of this board; its copper layers are ${quoted(order)}.`,
    };
  const from = resolveThing(board, fromText, options.copperLayer);
  if ("error" in from) return from;
  const to = resolveThing(board, toText, options.copperLayer);
  if ("error" in to) return to;
  const result: BoardDistanceResult = { from: from.named, to: to.named };

  const [a, b] = [from.named.center, to.named.center];
  if (a && b)
    result.center = {
      distance: round(Math.hypot(b[0] - a[0], b[1] - a[1])),
      dx: round(b[0] - a[0]),
      dy: round(b[1] - a[1]),
    };

  // copper, on each layer both have copper on; a point and the outline count on every layer
  const layers = options.copperLayer === undefined ? order : [options.copperLayer];
  const on = (thing: Thing, layer: string) => thing.everywhere ?? thing.copper.get(layer) ?? [];
  const perLayer =
    from.everywhere && to.everywhere
      ? [between(from.everywhere, to.everywhere)]
      : layers.map((layer) => between(on(from, layer), on(to, layer), layer));
  const shared = perLayer.filter((g): g is Gap => !!g).sort((x, y) => x.gap - y.gap);
  if (shared.length) result.copper = shared[0];
  if (shared.length > 1)
    result.copperByLayer = shared.map(({ layer, gap }) => ({ layer: layer!, gap }));

  const all = (thing: Thing) => thing.everywhere ?? [...thing.copper.values()].flat();
  const [allFrom, allTo] = [all(from), all(to)];
  if (!(from.everywhere && to.everywhere)) {
    const projected = between(allFrom, allTo);
    if (projected) result.projected = projected;
  }

  const walls = (thing: Thing, k?: number) =>
    thing.holes.filter((h) => k === undefined || (h.first <= k && k <= h.last)).map((h) => h.shape);
  const hole = between(walls(from), walls(to));
  if (hole) result.hole = hole;
  const holeToCopper = smallest(
    layers.flatMap((layer) => {
      const k = order.indexOf(layer);
      return [
        between(walls(from, k), on(to, layer), layer),
        between(on(from, layer), walls(to, k), layer),
      ];
    })
  );
  if (holeToCopper) result.holeToCopper = holeToCopper;

  if (options.bodyLayer !== undefined) {
    const layer = options.bodyLayer;
    const drawn = (thing: Thing) =>
      thing.refdes === undefined ? [] : bodyShapes(board, thing.refdes, layer);
    const [bodyFrom, bodyTo] = [drawn(from), drawn(to)];
    if (!bodyFrom.length && !bodyTo.length) {
      const has = [
        ...new Set(
          [from, to].flatMap((thing) =>
            thing.refdes === undefined
              ? []
              : placedDrawings(board, thing.refdes)
                  .filter((placed) => !("text" in placed.figure))
                  .map((placed) => placed.layer)
          )
        ),
      ];
      const known = board.layers.some((l) => l.name === layer);
      return {
        error:
          `${known ? `Neither thing has anything drawn on layer '${layer}'` : `'${layer}' is not a layer of this board`}; ` +
          (has.length
            ? `they have figures on ${quoted(has)}.`
            : "neither has figures on any layer."),
      };
    }
    // a thing with nothing on the layer is measured from its copper, which its `What` then names
    const body = between(
      bodyFrom.length ? bodyFrom : allFrom,
      bodyTo.length ? bodyTo : allTo,
      layer
    );
    if (body) result.body = body;
  }

  if (from.end && to.end && from.end.net === to.end.net && from.end.node !== to.end.node) {
    const net = from.end.net;
    // the tracks first: a net's planes are worked out only where no track path joins the two
    const path = shortestPath(
      netGraph(copperItems(board, { net, planes: false })),
      from.end.node,
      to.end.node
    );
    result.routed = path
      ? {
          length: round(path.length),
          byLayer: order.flatMap((layer) =>
            layer in path.byLayer ? [{ layer, length: round(path.byLayer[layer]) }] : []
          ),
          viaCount: path.viaCount,
        }
      : touching(copperItems(board, { net }), from.end.node, to.end.node)
        ? { throughPour: true }
        : { connected: false };
  }
  return result;
};

export const queryDistance = async (
  boardPath: string,
  from: string,
  to: string,
  options: DistanceOptions,
  context: ServiceContext
): Promise<BoardDistanceResult | ErrorResult> => {
  const filePath = resolvePath(boardPath, context.root);
  const loaded = await loadBoard(filePath, readOnce(context.parser.files));
  if (typeof loaded === "string") return { error: loaded };
  const result = measureDistance(loaded.board, from, to, options);
  return "error" in result ? result : { board: filePath, ...result };
};
