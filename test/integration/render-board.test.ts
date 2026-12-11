/**
 * render_board's copper against the films the board render test draws from the same
 * document: each copper layer of each fixture board is drawn alone, in one flat colour
 * over the whole board, and compared pixel by pixel with `drawFilm`'s picture of that
 * layer, which test/integration/board-render.test.ts checks against the Gerber files the
 * boards ship with. A negative layer is drawn as the copper it leaves, so it is compared
 * with its pours, or the outline where it has none, less the film's removed copper.
 *
 * Both pictures are on one grid. A pixel one fills with no filled pixel of the other
 * within one pixel counts as a difference. Most layers agree with no differing pixel, and
 * every other one differs by a few pixels either way, except where the film draws pads
 * smaller than a pixel: the film draws any figure at least a pixel's diagonal wide, and the
 * picture draws a pad its own size. `SUB_PIXEL` lists those layers.
 */
import { appendFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadBoard } from "../../src/boards/load.js";
import { boundsOf, joinBounds, type Bounds } from "../../src/boards/measure.js";
import { renderBoardSvg } from "../../src/boards/render.js";
import type { BoardPoint, UniversalBoard } from "../../src/boards/universal-board.js";
import { nodeFileReader } from "../../src/parsers/context.js";
import { boards, jobs } from "../helpers/board-tool-calls.js";
import { Raster, compare, drawFilm, flatten } from "../helpers/board-render.js";
import { svgPixels } from "../helpers/png-pixels.js";

/** The longest side of the comparison grid, in pixels. */
const PIXELS = 1200;
/** The most pixels a layer may differ by either way. */
const FEW = 20;
/** Layers whose film draws pads smaller than a pixel of the grid. */
const SUB_PIXEL = new Set(["ipc2581/testcase5-RevA.xml DRILLPADS"]);

const outlineBox = (board: UniversalBoard): Bounds | undefined => {
  let box: Bounds | undefined;
  for (const layer of board.layers.filter((l) => l.type === "outline"))
    for (const figure of board.drawings?.[layer.name] ?? [])
      if (!("text" in figure)) box = joinBounds(box, boundsOf([figure.points], true));
  return box;
};

const cases = [...boards, ...jobs].map((b) => [path.relative(path.resolve("test/fixtures"), b), b]);

describe("render_board copper matches the film drawn from the document", () => {
  it.each(cases)(
    "%s",
    async (name, file) => {
      const loaded = await loadBoard(file, nodeFileReader);
      if (typeof loaded === "string") return; // a file the loader refuses has no copper to compare
      const board = loaded.board;
      const box = outlineBox(board);
      if (!box) return;
      // whole micrometres on a grid of whole pixels, so both pictures have the same size exactly
      const pixel = Math.ceil(Math.max(box.maxX - box.minX, box.maxY - box.minY) / PIXELS);
      const area = {
        minX: (Math.floor(box.minX / pixel) - 1) * pixel,
        minY: (Math.floor(box.minY / pixel) - 1) * pixel,
        maxX: (Math.ceil(box.maxX / pixel) + 1) * pixel,
        maxY: (Math.ceil(box.maxY / pixel) + 1) * pixel,
      };
      const film = new Raster(area.minX, area.minY, area.maxX, area.maxY, pixel);
      const rows: string[] = [];
      for (const layer of board.layers.filter((l) => l.type === "copper")) {
        const expected = film.like();
        if (layer.negative) {
          drawFilm(board, [`PLANE/${layer.name}`], expected, { undefinedLineWidth: 0 });
          // the plane is the layer's pours, or the board outline where it has none
          const outline = film.like();
          const pours = Object.values(board.copper ?? {}).flatMap((c) =>
            (c.pours ?? []).filter((p) => p.layer === layer.name)
          );
          const areas = pours.length
            ? pours
            : board.layers
                .filter((x) => x.type === "outline")
                .flatMap((l) => board.drawings?.[l.name] ?? [])
                .filter((f) => !("text" in f) && !("width" in f));
          for (const f of areas as Array<{ points: BoardPoint[]; voids?: BoardPoint[][] }>)
            outline.fill(
              [
                flatten(f.points, true, pixel / 4),
                ...(f.voids ?? []).map((v) => flatten(v, true, pixel / 4)),
              ],
              1
            );
          for (let k = 0; k < expected.data.length; k++)
            expected.data[k] = outline.data[k] && !expected.data[k] ? 1 : 0;
        } else
          drawFilm(
            board,
            [`ETCH/${layer.name}`, `PIN/${layer.name}`, `VIA CLASS/${layer.name}`, layer.name],
            expected,
            {
              undefinedLineWidth: 0,
            }
          );
        const svg = renderBoardSvg(
          board,
          { area, pixel, side: "top", layers: [layer.name], refdes: new Set(), nets: new Set() },
          { mask: true }
        );
        const rgba = await svgPixels(svg, film.width);
        const drawn = film.like();
        // the picture's first row is the board's highest
        for (let j = 0; j < film.height; j++)
          for (let i = 0; i < film.width; i++)
            drawn.data[(film.height - 1 - j) * film.width + i] =
              rgba[(j * film.width + i) * 4] > 127 ? 1 : 0;
        const d = compare(drawn, expected, 1);
        rows.push(
          `${layer.name}: ${d.filled} filled, ${d.onlyFirst} only drawn, ${d.onlySecond} only film`
        );
        expect(
          d.onlyFirst,
          `${name} ${layer.name}: pixels only the picture fills`
        ).toBeLessThanOrEqual(FEW);
        if (!SUB_PIXEL.has(`${name} ${layer.name}`))
          expect(
            d.onlySecond,
            `${name} ${layer.name}: pixels only the film fills`
          ).toBeLessThanOrEqual(FEW);
      }
      if (process.env.RENDER_REPORT)
        appendFileSync(process.env.RENDER_REPORT, `${name}\n  ${rows.join("\n  ")}\n`);
    },
    300_000
  );
});
