/**
 * render_board: a board, or the area a set of parts and nets covers, as a PNG.
 */

import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { loadBoard } from "../../boards/load.js";
import { boundsOf, joinBounds, type Bounds } from "../../boards/measure.js";
import { padExtent, pictureSize, renderBoardSvg } from "../../boards/render.js";
import type { BoardPoint, UniversalBoard } from "../../boards/universal-board.js";
import { isBottom, netsByPin, placedPads } from "../../boards/view.js";
import { rasterizeSvg } from "../../render/rasterize.js";
import type { ServiceContext } from "../context.js";

type Side = "top" | "bottom";

/** Space kept around a focus, in micrometres. */
const FOCUS_MARGIN = 2000;
/** Space kept around a whole board, in micrometres. */
const BOARD_MARGIN = 1000;
/** The longest side of the picture, in pixels. */
const FOCUS_PIXELS = 1600;
const BOARD_PIXELS = 2400;

export interface RenderBoardResult {
  board: string;
  focus?: string[];
  side: Side;
  layers: string[];
  area: Bounds;
  micrometresPerPixel: number;
  width: number;
  height: number;
  /** Focused parts mounted on the side opposite the one drawn, drawn faded. */
  otherSide?: string[];
  /** Base64 PNG; the MCP server sends it as image content. */
  image: { mimeType: "image/png"; data: string };
}

export interface RenderBoardOptions {
  focus?: string[];
  side?: Side;
  layers?: string[];
}

/** What the picture will show: its area, side, layers and highlights, or why it cannot be drawn. */
export interface BoardPlan {
  area: Bounds;
  pixel: number;
  side: Side;
  layers: string[];
  faded?: string;
  refdes: Set<string>;
  nets: Set<string>;
  otherSide: string[];
}

const grow = (box: Bounds, by: number): Bounds => ({
  minX: box.minX - by,
  minY: box.minY - by,
  maxX: box.maxX + by,
  maxY: box.maxY + by,
});

/** The box around a board's outline, or around its copper and parts when it has no outline. */
const boardBox = (board: UniversalBoard): Bounds | undefined => {
  let box: Bounds | undefined;
  for (const layer of board.layers.filter((l) => l.type === "outline"))
    for (const figure of board.drawings?.[layer.name] ?? [])
      if (!("text" in figure))
        box = joinBounds(box, boundsOf([figure.points], !("width" in figure)));
  if (box) return box;
  const nets = netsByPin(board);
  for (const refdes of Object.keys(board.components))
    box = joinBounds(
      box,
      boundsOf([placedPads(board, refdes, nets).map((p): BoardPoint => [p.x, p.y])])
    );
  for (const copper of Object.values(board.copper ?? {})) {
    for (const item of [...(copper.tracks ?? []), ...(copper.pours ?? [])])
      box = joinBounds(box, boundsOf([item.points]));
    box = joinBounds(box, boundsOf([(copper.vias ?? []).map((v): BoardPoint => [v.x, v.y])]));
  }
  return box;
};

/** Resolve the arguments against a board, or refuse them in one sentence. */
export const planBoard = (
  board: UniversalBoard,
  options: RenderBoardOptions
): BoardPlan | ErrorResult => {
  const copper = board.layers.filter((l) => l.type === "copper").map((l) => l.name);
  const refdes = new Set<string>();
  const netNames = new Set<string>();
  const unknown: string[] = [];
  for (const entry of options.focus ?? []) {
    if (Object.hasOwn(board.components, entry)) refdes.add(entry);
    else if (entry && Object.hasOwn(board.nets, entry)) netNames.add(entry);
    else unknown.push(entry);
  }
  if (unknown.length)
    return {
      error: `${unknown.map((u) => `'${u}'`).join(", ")} ${unknown.length > 1 ? "are neither components nor nets" : "is neither a component nor a net"} of this board.`,
    };
  const badLayers = (options.layers ?? []).filter((l) => !copper.includes(l));
  if (badLayers.length)
    return {
      error: `${badLayers.map((l) => `'${l}'`).join(", ")} ${badLayers.length > 1 ? "are not copper layers" : "is not a copper layer"} of this board; its copper layers are ${copper.map((l) => `'${l}'`).join(", ")}.`,
    };

  const whole = boardBox(board);
  if (!whole)
    return { error: "This board has nothing to draw: no outline, no components and no copper." };

  const bottom = [...refdes].filter((r) => isBottom(board, board.components[r].layer));
  const side: Side = options.side ?? (bottom.length * 2 > refdes.size ? "bottom" : "top");
  const otherSide = [...refdes].filter(
    (r) => isBottom(board, board.components[r].layer) !== (side === "bottom")
  );

  // the near outer layer in full and the far one faded, unless the layers are named
  const [near, far] = side === "top" ? [copper[0], copper.at(-1)] : [copper.at(-1), copper[0]];
  const named = options.layers?.length ? options.layers : undefined;
  const layers = copper.filter((l) => (named ? named.includes(l) : l === near || l === far));
  const faded = !named && far !== near ? far : undefined;

  let area = grow(whole, BOARD_MARGIN);
  let longest = BOARD_PIXELS;
  if (refdes.size || netNames.size) {
    const nets = netsByPin(board);
    // a pad reaches as far as its widest figure
    const reach = (padstack: string) =>
      Math.max(0, ...Object.values(board.padstacks?.[padstack]?.pads ?? {}).map(padExtent));
    let box: Bounds | undefined;
    for (const r of refdes)
      for (const p of placedPads(board, r, nets))
        box = joinBounds(
          box,
          grow({ minX: p.x, minY: p.y, maxX: p.x, maxY: p.y }, reach(p.padstack))
        );
    for (const net of netNames) {
      for (const [r, pins] of Object.entries(board.nets[net]))
        if (Object.hasOwn(board.components, r))
          for (const p of placedPads(board, r, nets))
            if (p.pin !== undefined && pins.includes(p.pin))
              box = joinBounds(
                box,
                grow({ minX: p.x, minY: p.y, maxX: p.x, maxY: p.y }, reach(p.padstack))
              );
      const conductors = board.copper?.[net];
      for (const item of [...(conductors?.tracks ?? []), ...(conductors?.pours ?? [])])
        box = joinBounds(box, boundsOf([item.points]));
      box = joinBounds(
        box,
        boundsOf([(conductors?.vias ?? []).map((v): BoardPoint => [v.x, v.y])])
      );
    }
    // a part with no pads or a net with no copper and no placed pins: centred on the part, or the whole board
    for (const r of refdes)
      if (!box) box = boundsOf([[[board.components[r].x, board.components[r].y]]]);
    if (box) {
      area = grow(box, FOCUS_MARGIN);
      longest = FOCUS_PIXELS;
    }
  }
  const pixel = Math.max(area.maxX - area.minX, area.maxY - area.minY) / longest;
  return { area, pixel, side, layers, faded, refdes, nets: netNames, otherSide };
};

/** Render a board, or the area around some of its parts and nets, as a PNG. */
export const renderBoard = async (
  boardPath: string,
  options: RenderBoardOptions,
  context: ServiceContext
): Promise<RenderBoardResult | ErrorResult> => {
  const filePath = resolvePath(boardPath, context.root);
  const loaded = await loadBoard(filePath, readOnce(context.parser.files));
  if (typeof loaded === "string") return { error: loaded };
  const plan = planBoard(loaded.board, options);
  if ("error" in plan) return plan;
  const svg = renderBoardSvg(loaded.board, plan);
  const { width } = pictureSize(plan.area, plan.pixel);
  let png: Awaited<ReturnType<typeof rasterizeSvg>>;
  try {
    png = await rasterizeSvg(svg, width);
  } catch {
    // the rasterizer aborts on some inputs; it stays usable for the next call
    return {
      error: "This view of the board could not be drawn; try another focus, side or layers.",
    };
  }
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    board: filePath,
    ...(options.focus?.length ? { focus: options.focus } : {}),
    side: plan.side,
    layers: plan.layers,
    area: {
      minX: round(plan.area.minX),
      minY: round(plan.area.minY),
      maxX: round(plan.area.maxX),
      maxY: round(plan.area.maxY),
    },
    micrometresPerPixel: round(plan.pixel),
    width: png.width,
    height: png.height,
    ...(plan.otherSide.length ? { otherSide: plan.otherSide } : {}),
    image: { mimeType: "image/png", data: Buffer.from(png.data).toString("base64") },
  };
};
