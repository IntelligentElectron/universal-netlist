/**
 * list_board_components on every fixture board and ODB++ job: the invariants that hold
 * whatever the board, and the pad box on a turned and a mirrored part.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { boards, jobs } from "../../../test/helpers/board-tool-calls.js";
import { joinBounds, type Bounds } from "../../boards/measure.js";
import { serializeUniversalBoard, type UniversalBoard } from "../../boards/universal-board.js";
import { serviceContextFromEnvironment } from "../context.js";
import { queryComponent } from "./board-component.js";
import { listComponents, type BoardComponentsResult } from "./board-components.js";
import { getDesignOverview } from "./board-overview.js";

const context = serviceContextFromEnvironment();

const list = async (
  board: string,
  opts: Parameters<typeof listComponents>[1] = {}
): Promise<BoardComponentsResult> => {
  const result = await listComponents(board, opts, context);
  if ("error" in result) throw new Error(result.error);
  return result;
};

/** Every match, walked page by page. */
const walk = async (board: string, opts: Parameters<typeof listComponents>[1]) => {
  const out: BoardComponentsResult["components"] = [];
  let offset: number | undefined = 0;
  while (offset !== undefined) {
    const page = await list(board, { ...opts, offset });
    expect(page.components.length).toBeGreaterThan(0);
    out.push(...page.components);
    offset = page.nextOffset;
  }
  return out;
};

describe("list_board_components on every fixture board", () => {
  it.each([...boards, ...jobs].map((b) => [path.basename(b), b]))(
    "%s",
    async (_, board) => {
      const overview = await getDesignOverview(board, context);
      // a board the loader refuses is refused here with the same sentence
      if ("error" in overview) {
        expect(await listComponents(board, {}, context)).toEqual(overview);
        return;
      }
      const all = await list(board);
      expect(all.matchCount).toBe(all.componentCount);
      expect(all.componentCount).toBe(overview.componentCount);
      expect(Object.values(all.layers).reduce((a, b) => a + b, 0)).toBe(all.matchCount);
      if (!all.componentCount) {
        expect(all.notes).toEqual(["The board places no component."]);
        return;
      }

      // pages of an odd size, with properties, give every match once, in order
      const walked = await walk(board, { maxResults: 37, detail: "full" });
      const names = walked.map((c) => c.refdes);
      expect(names.length).toBe(all.matchCount);
      expect(names).toEqual(
        [...names].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      );
      expect(new Set(names).size).toBe(names.length);

      // top and bottom split the matches
      const top = await list(board, { side: "top" });
      const bottom = await list(board, { side: "bottom" });
      expect(top.matchCount + bottom.matchCount).toBe(all.matchCount);

      // the box around every pad holds every part that has one
      const padded = walked.filter((c) => c.bounds);
      const box = padded.reduce<Bounds | undefined>((b, c) => joinBounds(b, c.bounds), undefined);
      if (box) {
        const inside = await list(board, {
          within: `${box.minX},${box.minY},${box.maxX},${box.maxY}`,
        });
        const contains = (c: (typeof walked)[number]) =>
          c.x >= box.minX && c.x <= box.maxX && c.y >= box.minY && c.y <= box.maxY;
        expect(inside.matchCount).toBe(
          padded.length + walked.filter((c) => !c.bounds && contains(c)).length
        );
      }

      // each listed part is the one query_board_component finds, with the same pads
      for (const c of walked.slice(0, 200)) {
        const one = await queryComponent(board, c.refdes, "summary", context);
        if ("error" in one) throw new Error(one.error);
        expect(c.padCount).toBe(one.padCount);
        expect([c.footprint, c.layer, c.x, c.y, c.rotation]).toEqual([
          one.footprint,
          one.layer,
          one.x,
          one.y,
          one.rotation,
        ]);
      }
    },
    300_000
  );
});

describe("list_board_components pad bounds", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "board-components-"));
  const file = path.join(dir, "bounds.board.json");
  const board: UniversalBoard = {
    layers: [
      { name: "TOP", type: "copper", opposite: "BOTTOM" },
      { name: "BOTTOM", type: "copper", opposite: "TOP" },
    ],
    nets: {},
    components: {
      // a 1000 x 400 pad 2000 right of the origin, turned a quarter
      R1: { footprint: "F", layer: "TOP", x: 10000, y: 10000, rotation: 90 },
      // the same on the bottom: mirrored, so the pad lands left of the origin
      R2: { footprint: "F", layer: "BOTTOM", x: 20000, y: 10000, rotation: 0 },
      // a roundrect turned 45 degrees: its box is the corner circles', not the square's
      R3: { footprint: "G", layer: "TOP", x: 30000, y: 10000, rotation: 45 },
      // no footprint pads: placed by its point
      P1: { footprint: "E", layer: "TOP", x: 0, y: 0, rotation: 0 },
    },
    footprints: {
      F: { pads: [{ pin: "1", x: 2000, y: 0, padstack: "R" }] },
      G: { pads: [{ pin: "1", x: 0, y: 0, padstack: "Q" }] },
      E: { pads: [] },
    },
    padstacks: {
      R: { pads: { TOP: { shape: "rectangle", width: 1000, height: 400 } } },
      Q: { pads: { TOP: { shape: "roundrect", width: 1000, height: 1000, radius: 500 } } },
    },
  };
  writeFileSync(file, serializeUniversalBoard(board, { generatedAt: new Date(0) }));

  it("places each pad's shape as its part does", async () => {
    const result = await list(file);
    const by = Object.fromEntries(result.components.map((c) => [c.refdes, c]));
    expect(by.R1.bounds).toEqual({ minX: 9800, minY: 11500, maxX: 10200, maxY: 12500 });
    expect(by.R2.bounds).toEqual({ minX: 17500, minY: 9800, maxX: 18500, maxY: 10200 });
    // a roundrect whose radius is half its side is a circle of radius 500
    const r3 = { minX: 29500, minY: 9500, maxX: 30500, maxY: 10500 };
    for (const [key, value] of Object.entries(r3))
      expect(by.R3.bounds![key as keyof Bounds]).toBeCloseTo(value, 3);
    expect(by.P1.bounds).toBeUndefined();
    expect(by.P1.padCount).toBe(0);
    expect(result.layers).toEqual({ TOP: 3, BOTTOM: 1 });
  });

  it("counts a layer named like an object key as any other", async () => {
    const odd = path.join(dir, "odd.board.json");
    const named: UniversalBoard = {
      layers: [
        { name: "constructor", type: "copper", opposite: "__proto__" },
        { name: "__proto__", type: "copper", opposite: "constructor" },
      ],
      nets: {},
      components: {
        A1: { footprint: "E", layer: "constructor", x: 0, y: 0, rotation: 0 },
        A2: { footprint: "E", layer: "__proto__", x: 0, y: 0, rotation: 0 },
      },
      footprints: { E: { pads: [] } },
    };
    writeFileSync(odd, serializeUniversalBoard(named, { generatedAt: new Date(0) }));
    const result = await list(odd);
    expect(Object.entries(result.layers)).toEqual([
      ["constructor", 1],
      ["__proto__", 1],
    ]);
  });

  it("refuses a blank within", async () => {
    expect(await listComponents(file, { within: "" }, context)).toEqual({
      error: "'within' must be minX,minY,maxX,maxY in micrometres, not ''",
    });
  });

  it("finds a part with no pad by its placement point", async () => {
    expect((await list(file, { within: "-1,-1,1,1" })).components.map((c) => c.refdes)).toEqual([
      "P1",
    ]);
    // a box that touches R1's pads at an edge holds it
    expect(
      (await list(file, { within: "10200,12500,10300,12600" })).components.map((c) => c.refdes)
    ).toEqual(["R1"]);
  });

  it("ends a full page before the property budget", async () => {
    const many: UniversalBoard = {
      ...board,
      components: Object.fromEntries(
        Array.from({ length: 5 }, (_, k) => [
          `U${k + 1}`,
          {
            footprint: "E",
            layer: "TOP",
            x: 0,
            y: 0,
            rotation: 0,
            properties: Object.fromEntries(Array.from({ length: 120 }, (_, n) => [`P${n}`, "v"])),
          },
        ])
      ),
    };
    const budget = path.join(dir, "budget.board.json");
    writeFileSync(budget, serializeUniversalBoard(many, { generatedAt: new Date(0) }));
    const first = await list(budget, { detail: "full" });
    expect(first.components.map((c) => c.refdes)).toEqual(["U1", "U2"]);
    expect(first.nextOffset).toBe(2);
    expect(first.matchCount).toBe(5);
    // summary carries no properties, so the page is not cut
    expect((await list(budget)).components).toHaveLength(5);
  });
});

describe("max_results ceiling", () => {
  it("runs an agent's larger max_results as MAX_RESULTS, with the paging fields reaching the rest", async () => {
    const { agentArguments, findTool, MAX_RESULTS, runTool } = await import("../../tools/index.js");
    const agentCall = async (name: string, args: Record<string, unknown>) => {
      const tool = findTool(name)!;
      return runTool(tool, agentArguments(tool, tool.inputSchema.parse(args)), context);
    };
    const board = path.join(
      import.meta.dirname,
      "../../../test/fixtures/odbpp/altium-infinity-esc/ESC.PcbDoc"
    );
    const page = (await agentCall("list_board_components", {
      board,
      max_results: 100_000,
    })) as BoardComponentsResult;
    expect(page.matchCount).toBeGreaterThan(MAX_RESULTS);
    expect(page.components).toHaveLength(MAX_RESULTS);
    expect(page.nextOffset).toBe(MAX_RESULTS);
    const schematic = path.join(
      import.meta.dirname,
      "../../../test/fixtures/altium/aberrant-sound-module/aberrant_sound_module.PrjPCB"
    );
    const nets = (await agentCall("list_nets", { schematic, max_results: 100_000 })) as {
      nets: string[];
      next_offset?: number;
    };
    expect(nets.nets).toHaveLength(MAX_RESULTS);
    expect(nets.next_offset).toBe(MAX_RESULTS);
  }, 60_000);
});
