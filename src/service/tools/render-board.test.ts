import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadBoard } from "../../boards/load.js";
import { nodeFileReader } from "../../parsers/context.js";
import { rasterizeSvg } from "../../render/rasterize.js";
import { sampleBoard } from "../../../test/helpers/render-board-sample.js";
import { colourCount, pngPixels } from "../../../test/helpers/png-pixels.js";
import { renderBoardSvg } from "../../boards/render.js";
import { planBoard } from "./render-board.js";

/** A box with its sides to a picometre, so float noise does not count. */
const rounded = (box: { minX: number; minY: number; maxX: number; maxY: number }) =>
  Object.fromEntries(Object.entries(box).map(([k, v]) => [k, Math.round(v * 1e6) / 1e6]));

describe("planBoard", () => {
  const board = sampleBoard();

  it("crops a focus to its pads and its nets' copper, with a 2 mm margin", () => {
    // a 1000 by 800 pad reaches half its diagonal from its centre
    const r = Math.hypot(1000, 800) / 2;
    const plan = planBoard(board, { focus: ["T2"] });
    if ("error" in plan) throw new Error(plan.error);
    expect(rounded(plan.area)).toEqual(
      rounded({
        minX: 19000 - r - 2000,
        minY: 10000 - r - 2000,
        maxX: 21000 + r + 2000,
        maxY: 10000 + r + 2000,
      })
    );
    expect(plan.pixel).toBeCloseTo((6000 + 2 * r) / 1600, 9);
    const net = planBoard(board, { focus: ["N1"] });
    if ("error" in net) throw new Error(net.error);
    // T1 pin 1, B1 pin 1 (turned a quarter on the bottom) and the track up to y 25000
    expect(rounded(net.area)).toEqual(
      rounded({
        minX: 7000 - r,
        minY: 10000 - r - 2000,
        maxX: 32000 + r,
        maxY: 27000,
      })
    );
  });

  it("shows a whole board at 2,400 pixels, with a 1 mm margin", () => {
    const plan = planBoard(board, {});
    if ("error" in plan) throw new Error(plan.error);
    expect(plan.area).toEqual({ minX: -1000, minY: -1000, maxX: 41000, maxY: 31000 });
    expect(plan.pixel).toBe(42000 / 2400);
  });

  it("views the side most focused parts are on, the top on a tie", () => {
    const side = (focus: string[]) => {
      const plan = planBoard(board, { focus });
      return "error" in plan ? plan.error : [plan.side, plan.otherSide];
    };
    expect(side(["B1"])).toEqual(["bottom", []]);
    expect(side(["T1", "B1"])).toEqual(["top", ["B1"]]);
    expect(side(["T1", "T2", "B1"])).toEqual(["top", ["B1"]]);
  });

  it("refuses unknown focus entries and layers in one sentence each", () => {
    expect(planBoard(board, { focus: ["X1"] })).toEqual({
      error: "'X1' is neither a component nor a net of this board.",
    });
    expect(planBoard(board, { focus: ["X1", "T1", "N9"] })).toEqual({
      error: "'X1', 'N9' are neither components nor nets of this board.",
    });
    expect(planBoard(board, { layers: ["outline"] })).toEqual({
      error:
        "'outline' is not a copper layer of this board; its copper layers are 'TOP', 'PLANE', 'BOTTOM'.",
    });
  });

  it("refuses a board with nothing to draw", () => {
    const empty = { ...sampleBoard(), components: {}, copper: {}, drawings: {} };
    expect(planBoard(empty, {})).toEqual({
      error: "This board has nothing to draw: no outline, no components and no copper.",
    });
  });
});

describe("renderBoardSvg", () => {
  it("draws a picture of more than one colour, mirrored for the bottom", async () => {
    const board = sampleBoard();
    for (const side of ["top", "bottom"] as const) {
      const plan = planBoard(board, { side, focus: ["N1"] });
      if ("error" in plan) throw new Error(plan.error);
      const svg = renderBoardSvg(board, plan);
      expect(svg).toContain(side === "top" ? "matrix(0." : "matrix(-0.");
      const { rasterizeSvg } = await import("../../render/rasterize.js");
      const png = await rasterizeSvg(svg, 400);
      const pixels = await pngPixels(
        Buffer.from(png.data).toString("base64"),
        png.width,
        png.height
      );
      expect(colourCount(pixels)).toBeGreaterThan(3);
    }
  });

  it("draws every part of a board whose large parts reach past the view", async () => {
    // A faded group of pads wholly outside the picture once made the rasterizer abort.
    const zip =
      "../../../test/fixtures/odbpp/flux-derek-cluster-controller/derek-cluster-controller-v2.zip";
    const loaded = await loadBoard(join(import.meta.dirname, zip), nodeFileReader);
    if (typeof loaded === "string") throw new Error(loaded);
    const failed: string[] = [];
    for (const refdes of Object.keys(loaded.board.components)) {
      const plan = planBoard(loaded.board, { focus: [refdes] });
      if ("error" in plan) throw new Error(plan.error);
      await rasterizeSvg(renderBoardSvg(loaded.board, plan), 400).catch(() => failed.push(refdes));
    }
    expect(failed).toEqual([]);
  }, 120_000);

  it("writes a full circle as two arcs, and escapes labels", () => {
    const board = sampleBoard();
    board.components["A&B"] = board.components.T1;
    board.drawings!.outline.push({
      points: [
        [5000, 5000],
        [5000, 5000, 6000, 5000, "ccw"],
      ],
    });
    const plan = planBoard(board, { focus: ["A&B"] });
    if ("error" in plan) throw new Error(plan.error);
    const svg = renderBoardSvg(board, plan);
    expect(svg).toContain("A&amp;B");
    expect(svg).toMatch(/M5000 5000A1000 1000 0 0 1 7000 5000A1000 1000 0 0 1 5000 5000Z/);
  });
});
