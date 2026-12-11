/**
 * A picture of a board as SVG, drawn from its Universal Board document alone: the outline,
 * copper layer by layer from the far side to the near one, holes, the near side's
 * silkscreen, and labels. A pure function: no file access, no rasterizing.
 *
 * Geometry is written in micrometres inside one group whose transform flips y (board y is up)
 * and, for the bottom side, mirrors x. Labels are written outside it, so they stay upright
 * and read left to right.
 */

import { boundsOf, joinBounds, type Bounds } from "./measure.js";
import { padRules, padReach } from "./pad-rules.js";
import type { BoardPad, BoardPadstack, BoardPoint, UniversalBoard } from "./universal-board.js";
import { isBottom, netsByPin, placedDrawings, placedPads, type Figure } from "./view.js";

export interface BoardView {
  /** The rectangle of the board the picture shows, in micrometres. */
  area: Bounds;
  /** Micrometres per pixel. */
  pixel: number;
  side: "top" | "bottom";
  /** The copper layers drawn, in stackup order. */
  layers: readonly string[];
  /** A drawn layer shown faded. */
  faded?: string;
  refdes: ReadonlySet<string>;
  nets: ReadonlySet<string>;
}

export interface RenderOptions {
  /** Reference designators and pin numbers. Default: on. */
  labels?: boolean;
  /** Copper only, in one flat colour on black, with no opacity and no smoothing. For tests. */
  mask?: boolean;
}

const BACKGROUND = "#101214";
const BOARD = "#1d2b23";
const HOLE = "#050505";
const SILK = "#c8c8c8";
const FOCUS = "#ffd400";
const TOP = "#d23c3c";
const BOTTOM = "#3c78dc";
const INNER = ["#3cb44b", "#f58231", "#a04bd2", "#42d4f4", "#f032e6", "#bfef45", "#469990"];
const FADED = 0.3;
const POUR = 0.45;
const DIMMED = 0.25;
/** The smallest label, in pixels; a smaller one is left out, except for a focused part. */
const LEGIBLE = 8;

/** A length as written in the SVG: a tenth of a micrometre is below any pixel. */
const n = (v: number): string => String(Math.round(v * 10) / 10);

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** One step of a path as SVG: a line, or an arc with the document's direction. */
const step = (from: BoardPoint, to: BoardPoint): string => {
  if (to.length !== 5) return `L${n(to[0])} ${n(to[1])}`;
  const [cx, cy] = [to[2], to[3]];
  const r = n(Math.hypot(to[0] - cx, to[1] - cy));
  const a = Math.atan2(from[1] - cy, from[0] - cx);
  const b = Math.atan2(to[1] - cy, to[0] - cx);
  const turn = to[4] === "ccw" ? b - a : a - b;
  const angle = ((turn % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  // board y is up, so a counterclockwise arc is SVG's positive direction
  const sweep = to[4] === "ccw" ? 1 : 0;
  if (angle < 1e-9) {
    // a full turn: two halves, through the point opposite the start
    const [ox, oy] = [2 * cx - from[0], 2 * cy - from[1]];
    return `A${r} ${r} 0 0 ${sweep} ${n(ox)} ${n(oy)}A${r} ${r} 0 0 ${sweep} ${n(to[0])} ${n(to[1])}`;
  }
  return `A${r} ${r} 0 ${angle > Math.PI ? 1 : 0} ${sweep} ${n(to[0])} ${n(to[1])}`;
};

/** A point list as SVG path data. A closed list's arc at its first point comes from its last. */
const pathData = (points: readonly BoardPoint[], closed: boolean): string => {
  let d = `M${n(points[0][0])} ${n(points[0][1])}`;
  for (let k = 1; k < points.length; k++) d += step(points[k - 1], points[k]);
  if (closed) d += `${points[0].length === 5 ? step(points.at(-1)!, points[0]) : ""}Z`;
  return d;
};

const areaPath = (
  points: readonly BoardPoint[],
  voids: ReadonlyArray<readonly BoardPoint[]> = [],
  extra = ""
): string =>
  `<path fill-rule="evenodd"${extra} d="${[points, ...voids].map((r) => pathData(r, true)).join("")}"/>`;

const CAPS = { square: "square", flat: "butt" } as const;

/** A pad figure in its own frame, its offset and turn included. */
const padShape = (shape: BoardPad): string => {
  const own =
    shape.x || shape.y || shape.rotation
      ? ` transform="translate(${n(shape.x ?? 0)} ${n(shape.y ?? 0)}) rotate(${shape.rotation ?? 0})"`
      : "";
  if (shape.shape === "circle") return `<circle${own} r="${n(shape.width / 2)}"/>`;
  if (shape.shape === "polygon") return areaPath(shape.points, shape.voids, own);
  const [w, h] = [shape.width, shape.height];
  const rx =
    shape.shape === "oval"
      ? Math.min(w, h) / 2
      : shape.shape === "roundrect"
        ? Math.min(shape.radius, w / 2, h / 2)
        : 0;
  return `<rect${own} x="${n(-w / 2)}" y="${n(-h / 2)}" width="${n(w)}" height="${n(h)}"${rx ? ` rx="${n(rx)}"` : ""}/>`;
};

/** How far a pad figure reaches from the point it is placed at. */
export const padExtent = (shape: BoardPad): number => {
  const off = Math.hypot(shape.x ?? 0, shape.y ?? 0);
  if (shape.shape === "polygon") {
    const box = boundsOf([shape.points], true)!;
    return off + Math.max(...[box.minX, box.minY, box.maxX, box.maxY].map(Math.abs)) * Math.SQRT2;
  }
  if (shape.shape === "circle") return off + shape.width / 2;
  return off + Math.hypot(shape.width, shape.height) / 2;
};

/** The transform that places a footprint's figure: the turn, then the mirror of a bottom mount. */
const placed = (x: number, y: number, rotation: number, mirrored: boolean): string =>
  `translate(${n(x)} ${n(y)})${rotation ? ` rotate(${rotation})` : ""}${mirrored ? " scale(-1 1)" : ""}`;

/** A hole in its padstack's frame: a drill, a square or a slot. */
const holeShape = (stack: BoardPadstack): string => {
  if (stack.slot) {
    const { width: w, height: h, rotation } = stack.slot;
    return `<rect${rotation ? ` transform="rotate(${rotation})"` : ""} x="${n(-w / 2)}" y="${n(-h / 2)}" width="${n(w)}" height="${n(h)}" rx="${n(Math.min(w, h) / 2)}"/>`;
  }
  if (!stack.drill) return "";
  const d = stack.drill;
  return stack.square
    ? `<rect x="${n(-d / 2)}" y="${n(-d / 2)}" width="${n(d)}" height="${n(d)}"/>`
    : `<circle r="${n(d / 2)}"/>`;
};

/**
 * The side each silkscreen layer is on. A footprint is described mounted on the top, so a
 * layer its drawings name is a top layer and that layer's opposite a bottom one. A pair
 * no footprint names is placed by the word that tells the known pair apart (`TOP` and
 * `BOTTOM`, `F.` and `B.`), and failing that by its place in the stackup.
 */
const silkscreenSides = (board: UniversalBoard): Map<string, "top" | "bottom"> => {
  const silk = board.layers.filter((l) => l.type === "silkscreen");
  const opposite = new Map(board.layers.map((l) => [l.name, l.opposite]));
  const sides = new Map<string, "top" | "bottom">();
  const set = (name: string, side: "top" | "bottom") => {
    if (sides.has(name)) return;
    sides.set(name, side);
    const other = opposite.get(name);
    if (other && !sides.has(other)) sides.set(other, side === "top" ? "bottom" : "top");
  };
  const names = new Set(silk.map((l) => l.name));
  for (const footprint of Object.values(board.footprints ?? {}))
    for (const name of Object.keys(footprint.drawings ?? {})) if (names.has(name)) set(name, "top");
  // the words a known pair differs by
  const words: Array<[string, string]> = [];
  for (const [name, side] of sides) {
    const other = opposite.get(name);
    if (side !== "top" || !other) continue;
    let [p, s] = [0, 0];
    while (p < name.length && name[p] === other[p]) p++;
    while (s < name.length - p && name.at(-1 - s) === other.at(-1 - s)) s++;
    words.push([name.slice(p, name.length - s), other.slice(p, other.length - s)]);
  }
  for (const layer of silk) {
    const other = layer.opposite;
    if (sides.has(layer.name) || !other) continue;
    for (const [top, bottom] of words)
      if (top && layer.name.replace(top, bottom) === other) set(layer.name, "top");
      else if (bottom && layer.name.replace(bottom, top) === other) set(layer.name, "bottom");
  }
  const index = board.layers.map((l) => l.type);
  const [first, last] = [index.indexOf("copper"), index.lastIndexOf("copper")];
  // an unplaced layer above the copper is on the top, one below it on the bottom, unless its
  // opposite is on the same side of the copper, which leaves the pair undecided
  const at = new Map(board.layers.map((l, i) => [l.name, i]));
  const sideOf = (i: number | undefined) =>
    i === undefined ? undefined : i < first ? "top" : i > last ? "bottom" : undefined;
  for (const layer of silk) {
    const side = sideOf(at.get(layer.name));
    if (sides.has(layer.name) || first < 0 || !side) continue;
    if (layer.opposite && sideOf(at.get(layer.opposite)) === side) continue;
    sides.set(layer.name, side);
  }
  return sides;
};

const overlaps = (a: Bounds, b: Bounds | undefined): boolean =>
  !!b && a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;

const around = (x: number, y: number, r: number): Bounds => ({
  minX: x - r,
  minY: y - r,
  maxX: x + r,
  maxY: y + r,
});

/** The colour of a copper layer: the top red, the bottom blue, the inner ones from a list. */
const layerColour = (copper: readonly string[], layer: string): string => {
  const i = copper.indexOf(layer);
  if (i === 0) return TOP;
  if (i === copper.length - 1) return BOTTOM;
  return INNER[(i - 1) % INNER.length];
};

/** The picture's size in pixels; a side that is a whole number of pixels within rounding is that number. */
export const pictureSize = (area: Bounds, pixel: number): { width: number; height: number } => ({
  width: Math.max(1, Math.ceil((area.maxX - area.minX) / pixel - 1e-6)),
  height: Math.max(1, Math.ceil((area.maxY - area.minY) / pixel - 1e-6)),
});

/** The SVG picture of a board, as the view says. */
export const renderBoardSvg = (
  board: UniversalBoard,
  view: BoardView,
  options: RenderOptions = {}
): string => {
  const mask = options.mask === true;
  const labels = !mask && options.labels !== false;
  const { area, pixel } = view;
  const bottomView = view.side === "bottom";
  const { width, height } = pictureSize(area, pixel);
  const copper = board.layers.filter((l) => l.type === "copper").map((l) => l.name);
  const byName = new Map(board.layers.map((l) => [l.name, l]));
  const opposite = new Map(board.layers.map((l) => [l.name, l.opposite]));
  const padstacks = board.padstacks ?? {};
  const rules = padRules(board);
  const nets = netsByPin(board);
  const minWidth = (w: number) => Math.max(w, pixel);
  const dimNet = (net: string | undefined) =>
    !mask && view.nets.size > 0 && !(net !== undefined && view.nets.has(net));
  const nearSide = (refdes: string) =>
    isBottom(board, board.components[refdes].layer) === bottomView;

  // the components that reach the picture, with their pads
  const parts = Object.keys(board.components).flatMap((refdes) => {
    const pads = placedPads(board, refdes, nets);
    const mirrored = isBottom(board, board.components[refdes].layer);
    let box: Bounds | undefined;
    for (const pad of pads) {
      const stack = padstacks[pad.padstack];
      const reach = Math.max(
        0,
        ...Object.values(stack?.pads ?? {}).map(padExtent),
        stack?.drill ?? 0,
        Math.max(stack?.slot?.width ?? 0, stack?.slot?.height ?? 0)
      );
      box = joinBounds(box, around(pad.x, pad.y, reach));
    }
    return overlaps(area, box) ? [{ refdes, pads, mirrored, box: box! }] : [];
  });
  const vias = Object.entries(board.copper ?? {}).flatMap(([net, conductors]) =>
    (conductors.vias ?? [])
      .filter((via) =>
        overlaps(
          area,
          around(
            via.x,
            via.y,
            Math.max(0, ...Object.values(padstacks[via.padstack]?.pads ?? {}).map(padExtent))
          )
        )
      )
      .map((via) => ({ ...via, net }))
  );

  const out: string[] = [];
  const flip = bottomView
    ? `matrix(${-1 / pixel} 0 0 ${-1 / pixel} ${area.maxX / pixel} ${area.maxY / pixel})`
    : `matrix(${1 / pixel} 0 0 ${-1 / pixel} ${-area.minX / pixel} ${area.maxY / pixel})`;
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"${mask ? ' shape-rendering="crispEdges"' : ""}>`,
    `<rect width="${width}" height="${height}" fill="${mask ? "#000" : BACKGROUND}"/>`,
    `<g transform="${flip}">`
  );

  const lineOf = (points: readonly BoardPoint[], w: number, cap?: "square" | "flat") =>
    `<path fill="none" stroke-width="${n(minWidth(w))}"${cap ? ` stroke-linecap="${CAPS[cap]}"` : ""} d="${pathData(points, false)}"/>`;
  const figureOf = (figure: Figure): string => {
    if ("text" in figure) return (figure.shapes ?? []).map(figureOf).join("");
    if ("width" in figure) return lineOf(figure.points, figure.width, figure.cap);
    return areaPath(figure.points, figure.voids);
  };
  /** The box a line covers: its points, its width and the one pixel a thin line is drawn with. */
  const lineBox = (points: readonly BoardPoint[], w: number): Bounds | undefined => {
    const box = boundsOf([points]);
    const r = minWidth(w) / 2;
    return (
      box && { minX: box.minX - r, minY: box.minY - r, maxX: box.maxX + r, maxY: box.maxY + r }
    );
  };
  const figureBox = (figure: Figure): Bounds | undefined =>
    "text" in figure
      ? (figure.shapes ?? []).reduce<Bounds | undefined>(
          (box, s) => joinBounds(box, figureBox(s)),
          undefined
        )
      : "width" in figure
        ? lineBox(figure.points, figure.width)
        : boundsOf([figure.points], true);
  /** The figures drawn on a layer, the board's and its components' own. */
  const placedByLayer = new Map<string, Figure[]>();
  // every component's, a part with no pads (a logo) included
  for (const refdes of Object.keys(board.components))
    for (const p of placedDrawings(board, refdes))
      if (!placedByLayer.get(p.layer)?.push(p.figure)) placedByLayer.set(p.layer, [p.figure]);
  const drawnOn = (layer: string): Figure[] =>
    [...(board.drawings?.[layer] ?? []), ...(placedByLayer.get(layer) ?? [])].filter((f) =>
      overlaps(area, figureBox(f))
    );
  // resvg 2.6 panics on an opacity group drawn wholly outside the picture (a large part's
  // far pads), so each such group also holds an invisible rectangle over the area
  const inArea = `<rect x="${n(area.minX)}" y="${n(area.minY)}" width="${n(area.maxX - area.minX)}" height="${n(area.maxY - area.minY)}" fill-opacity="0" stroke="none"/>`;
  const group = (attributes: string, body: string[]): string =>
    body.length
      ? `<g ${attributes}>${attributes.includes("opacity=") ? inArea : ""}${body.join("")}</g>`
      : "";
  /** Items split by whether they are dimmed: the dimmed ones drawn first, faint. */
  const split = (items: Array<[string, boolean]>, opacity = 1): string =>
    group(
      `opacity="${DIMMED * opacity}"`,
      items.filter(([, dim]) => dim).map(([s]) => s)
    ) +
    group(
      `opacity="${opacity}"`,
      items.filter(([, dim]) => !dim).map(([s]) => s)
    );

  // the outline
  if (!mask) {
    const outline: string[] = [];
    for (const layer of board.layers.filter((l) => l.type === "outline"))
      for (const figure of board.drawings?.[layer.name] ?? [])
        if (!("text" in figure)) outline.push(figureOf(figure));
    out.push(group(`fill="${BOARD}" stroke="${BOARD}"`, outline));
  }

  // copper, from the far side to the near one
  const order = [...view.layers].sort((a, b) => copper.indexOf(a) - copper.indexOf(b));
  if (!bottomView) order.reverse();
  order.forEach((layer, k) => {
    const colour = mask ? "#fff" : layerColour(copper, layer);
    // the faded layer's opacity goes on each group in it: resvg 2 panics on some opacity
    // groups nested in another
    const fade = !mask && layer === view.faded ? FADED : 1;
    const body: string[] = [];
    if (byName.get(layer)?.negative) {
      // the copper the layer leaves: the outline, less its figures and what each hole takes
      const cuts: string[] = drawnOn(layer).map(figureOf);
      const hole = (
        padstack: string,
        net: string | undefined,
        x: number,
        y: number,
        rotation: number,
        mirrored: boolean
      ) => {
        const key = mirrored ? (opposite.get(layer) ?? layer) : layer;
        const shape = rules.atHole(padstack, net, layer, x, y, key);
        if (shape)
          cuts.push(`<g transform="${placed(x, y, rotation, mirrored)}">${padShape(shape)}</g>`);
      };
      for (const part of parts)
        for (const pad of part.pads)
          hole(pad.padstack, pad.net, pad.x, pad.y, pad.rotation ?? 0, part.mirrored);
      for (const via of vias) hole(via.padstack, via.net, via.x, via.y, via.rotation ?? 0, false);
      const outline: string[] = [];
      for (const l of board.layers.filter((x) => x.type === "outline"))
        for (const figure of board.drawings?.[l.name] ?? [])
          if (!("text" in figure) && !("width" in figure))
            outline.push(areaPath(figure.points, figure.voids));
      // a board with no outline area: the plane's copper as the document states it, its pours
      if (!outline.length)
        for (const conductors of Object.values(board.copper ?? {}))
          for (const pour of conductors.pours ?? [])
            if (pour.layer === layer) outline.push(areaPath(pour.points, pour.voids));
      const id = `negative${k}`;
      const [x, y, w, h] = [area.minX, area.minY, area.maxX - area.minX, area.maxY - area.minY];
      body.push(
        `<mask id="${id}" maskUnits="userSpaceOnUse" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}">`,
        group('fill="#fff"', outline),
        group('fill="#000" stroke="#000"', cuts),
        `</mask>`,
        `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${fade < 1 ? ` opacity="${fade}"` : ""} mask="url(#${id})"/>`
      );
    } else {
      const pours: Array<[string, boolean]> = [];
      const lines: Array<[string, boolean]> = [];
      for (const [net, conductors] of Object.entries(board.copper ?? {})) {
        for (const pour of conductors.pours ?? [])
          if (pour.layer === layer && overlaps(area, boundsOf([pour.points], true)))
            pours.push([areaPath(pour.points, pour.voids), dimNet(net)]);
        for (const track of conductors.tracks ?? [])
          if (track.layer === layer && overlaps(area, lineBox(track.points, track.width)))
            lines.push([lineOf(track.points, track.width, track.cap), dimNet(net)]);
      }
      for (const figure of drawnOn(layer)) lines.push([figureOf(figure), dimNet(undefined)]);
      const pads: Array<[string, boolean]> = [];
      const focused: string[] = [];
      const away: string[] = [];
      for (const part of parts) {
        const key = part.mirrored ? (opposite.get(layer) ?? layer) : layer;
        const isFocused = !mask && view.refdes.has(part.refdes);
        for (const pad of part.pads) {
          const shape = padstacks[pad.padstack]?.pads[key];
          if (!shape || !rules.drawn(pad.padstack, shape, pad.net, layer, pad.x, pad.y, key))
            continue;
          const svg = `<g transform="${placed(pad.x, pad.y, pad.rotation ?? 0, part.mirrored)}">${padShape(shape)}</g>`;
          if (!isFocused) pads.push([svg, dimNet(pad.net)]);
          else (nearSide(part.refdes) ? focused : away).push(svg);
        }
      }
      for (const via of vias) {
        const shape = padstacks[via.padstack]?.pads[layer];
        if (shape && rules.drawn(via.padstack, shape, via.net || undefined, layer, via.x, via.y))
          pads.push([
            `<g transform="${placed(via.x, via.y, via.rotation ?? 0, false)}">${padShape(shape)}</g>`,
            dimNet(via.net),
          ]);
      }
      body.push(
        split(pours, (mask ? 1 : POUR) * fade),
        split(lines, fade),
        split(pads, fade),
        // a far-side part's pads are faded once, on whichever layer
        group(`fill="${FOCUS}" opacity="${FADED}"`, away),
        group(`fill="${FOCUS}" opacity="${fade}"`, focused)
      );
    }
    out.push(
      group(
        `fill="${colour}" stroke="${colour}" stroke-linecap="round" stroke-linejoin="round"`,
        body
      )
    );
  });

  if (!mask) {
    // holes
    const holes: string[] = [];
    for (const part of parts)
      for (const pad of part.pads) {
        const stack = padstacks[pad.padstack];
        const shape = stack && holeShape(stack);
        if (shape)
          holes.push(
            `<g transform="${placed(pad.x, pad.y, pad.rotation ?? 0, part.mirrored)}">${shape}</g>`
          );
      }
    for (const via of vias) {
      const stack = padstacks[via.padstack];
      const shape = stack && holeShape(stack);
      if (shape)
        holes.push(`<g transform="${placed(via.x, via.y, via.rotation ?? 0, false)}">${shape}</g>`);
    }
    out.push(group(`fill="${HOLE}"`, holes));

    // the near side's silkscreen, its texts left out: the labels stand for them
    const sides = silkscreenSides(board);
    const silk: string[] = [];
    for (const [layer, side] of sides)
      if (side === view.side)
        for (const figure of drawnOn(layer)) if (!("text" in figure)) silk.push(figureOf(figure));
    out.push(
      group(
        `fill="${SILK}" stroke="${SILK}" stroke-linecap="round" stroke-linejoin="round" opacity="0.6"`,
        silk
      )
    );
  }
  out.push("</g>");

  if (labels) {
    const at = (x: number, y: number): [number, number] => [
      (bottomView ? area.maxX - x : x - area.minX) / pixel,
      (area.maxY - y) / pixel,
    ];
    /** A label; one of a focused part on the far side is faded, as its pads are. */
    const text = (label: string, x: number, y: number, size: number, faded: boolean) => {
      const [px, py] = at(x, y);
      return `<text x="${n(px)}" y="${n(py + size * 0.35)}" font-size="${n(size)}"${faded ? ` opacity="${FADED}"` : ""} fill="#fff" stroke="#000" stroke-width="${n(Math.max(1, size * 0.15))}" paint-order="stroke" text-anchor="middle">${escape(label)}</text>`;
    };
    const words: string[] = [];
    for (const part of parts) {
      const isFocused = view.refdes.has(part.refdes);
      if (!isFocused && !nearSide(part.refdes)) continue;
      const away = !nearSide(part.refdes);
      // the pads' own box, not the holes', centred on the pads
      const box =
        boundsOf([part.pads.map((p): BoardPoint => [p.x, p.y])]) ??
        around(board.components[part.refdes].x, board.components[part.refdes].y, 0);
      const span = Math.max(box.maxX - box.minX, box.maxY - box.minY, 0);
      const narrow = Math.min(box.maxX - box.minX, box.maxY - box.minY);
      const fit =
        Math.min(Math.max(narrow, span / 3) * 0.8, (span * 1.1) / (0.6 * part.refdes.length)) /
        pixel;
      const size = Math.min(48, isFocused ? Math.max(fit, 12) : fit);
      if (size < LEGIBLE) continue;
      words.push(
        text(part.refdes, (box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2, size, away)
      );
      if (!isFocused) continue;
      // pin numbers, where a pad has room for one
      for (const pad of part.pads) {
        if (pad.pin === undefined) continue;
        const stack = padstacks[pad.padstack];
        const outer = bottomView ? copper.at(-1) : copper[0];
        const key = part.mirrored ? (opposite.get(outer ?? "") ?? outer) : outer;
        const shape = (key && stack?.pads[key]) || Object.values(stack?.pads ?? {})[0];
        if (!shape) continue;
        const across = 2 * padReach(shape) || padExtent(shape);
        const pinSize = Math.min(across * 0.6, across / (0.6 * pad.pin.length)) / pixel;
        if (pinSize >= 6) words.push(text(pad.pin, pad.x, pad.y, Math.min(pinSize, 24), away));
      }
    }
    out.push(words.join(""));
  }
  out.push("</svg>");
  return out.join("");
};
