/**
 * Every board tool, on every fixture board: a result names nothing after a vendor
 * or a file format, a paged or cut list comes with its true count, and a key the result
 * adds does not take the name of a document key of another shape.
 */

import path from "node:path";
import { boards, calls } from "../../../test/helpers/board-tool-calls.js";
import { describe, expect, it } from "vitest";
import { loadBoard } from "../../boards/load.js";
import { NUMERIC_RULES } from "../../boards/universal-board.js";
import { nodeFileReader } from "../../parsers/context.js";
import { callTool } from "../../tools/index.js";
import { netsByPin, placedPads } from "../../boards/view.js";
import { colourCount, pngPixels } from "../../../test/helpers/png-pixels.js";

/** The formats every tool answers for in full. */
const read = (board: string) => /\.(brd|xml)$/.test(board);
/** Keys whose object value is keyed by a name the file gives: a net, a layer, a property. */
const NAMED = new Set<string>([
  "nets",
  "layers",
  "pins",
  "pads",
  "properties",
  "entries",
  "drawings",
  "antipads",
  "thermals",
  // run_drc: each check it ran, by the check's name
  "checks",
  ...NUMERIC_RULES,
]);
const VENDOR =
  /allegro|cadence|orcad|altium|kicad|ipc|brd|pcbdoc|subclass|cset|constraint|etch|field_|0x|block|stream|record/i;

/** The field names of a result, leaving out the names a file gives. */
const fieldNames = (value: unknown, into = new Set<string>(), named = false): Set<string> => {
  if (Array.isArray(value)) for (const v of value) fieldNames(v, into);
  else if (value && typeof value === "object")
    for (const [key, v] of Object.entries(value)) {
      if (!named) into.add(key);
      fieldNames(v, into, NAMED.has(key) && !Array.isArray(v));
    }
  return into;
};

/** A render_board picture: its size, more than a couple of colours, and the focused pads inside it. */
const checkPicture = async (
  board: string,
  args: Record<string, unknown>,
  result: Record<string, unknown>
) => {
  const { area, width, height, image } = result as {
    area: { minX: number; minY: number; maxX: number; maxY: number };
    width: number;
    height: number;
    image: { data: string };
  };
  expect(Math.max(width, height)).toBe(args.focus ? 1600 : 2400);
  expect(colourCount(await pngPixels(image.data, width, height))).toBeGreaterThan(2);
  const loaded = await loadBoard(board, nodeFileReader);
  if (typeof loaded === "string") return;
  const refdes = (args.focus as string[] | undefined)?.find((f) =>
    Object.hasOwn(loaded.board.components, f)
  );
  if (!refdes) return;
  for (const pad of placedPads(loaded.board, refdes, netsByPin(loaded.board))) {
    expect(pad.x).toBeGreaterThanOrEqual(area.minX);
    expect(pad.x).toBeLessThanOrEqual(area.maxX);
    expect(pad.y).toBeGreaterThanOrEqual(area.minY);
    expect(pad.y).toBeLessThanOrEqual(area.maxY);
  }
};

describe("board tool results on every fixture board", () => {
  it("finds the fixture boards", () => {
    expect(boards.length).toBeGreaterThanOrEqual(12);
  });

  it.each(boards.map((b) => [path.basename(b), b]))(
    "%s: no field is named after a vendor or a file format",
    async (_, board) => {
      for (const [tool, args] of await calls(board)) {
        const result = (await callTool(tool, { board, ...args })) as Record<string, unknown>;
        // every call on a board read in full answers: an error would pass the scan with nothing to scan
        if (read(board))
          expect(result, `${tool} ${JSON.stringify(args)}`).not.toHaveProperty("error");
        // this section is net name to property name: both are the file's names
        if (args.section === "netProperties") delete result.entries;
        if (tool === "render_board" && !result.error) await checkPicture(board, args, result);
        for (const name of fieldNames(result)) {
          expect(name, `${tool} ${JSON.stringify(args)}`).not.toMatch(VENDOR);
          // a field is written in camelCase: a name in capitals came from the file.
          // `nextOffset` is the paging key every tool of this server uses.
          if (name !== "nextOffset")
            expect(name, `${tool} ${JSON.stringify(args)}`).toMatch(/^[a-z][A-Za-z0-9]*$/);
        }
      }
    },
    // the largest board takes about 25 s alone and over 120 s on a loaded machine
    300_000
  );

  it.each(boards.filter(read).map((b) => [path.basename(b), b]))(
    "%s: a paged or cut list comes with its true count",
    async (_, board) => {
      const loaded = await loadBoard(board, nodeFileReader);
      if (typeof loaded === "string") throw new Error(loaded);
      const doc = loaded.board;

      const parts = (await callTool("list_board_components", { board, detail: "full" })) as {
        componentCount: number;
        matchCount: number;
        components: unknown[];
        nextOffset?: number;
      };
      expect(parts.componentCount).toBe(Object.keys(doc.components).length);
      expect(parts.matchCount).toBe(parts.componentCount);
      expect(parts.components.length).toBeLessThanOrEqual(50);
      expect(JSON.stringify(parts).length).toBeLessThan(100_000);
      expect(parts.nextOffset).toBe(
        parts.components.length < parts.matchCount ? parts.components.length : undefined
      );

      const layer = (await callTool("query_board_layer", {
        board,
        pattern: ".",
        detail: "full",
      })) as { itemCount: number; items: unknown[]; nextOffset?: number };
      expect(layer.items.length).toBeGreaterThan(0);
      expect(layer.items.length).toBeLessThanOrEqual(50);
      // an answer stays far below what an MCP client accepts
      expect(JSON.stringify(layer).length).toBeLessThan(80_000);
      expect(layer.nextOffset).toBe(
        layer.items.length < layer.itemCount ? layer.items.length : undefined
      );
      // the next page starts where this one ended
      if (layer.nextOffset !== undefined) {
        const next = (await callTool("query_board_layer", {
          board,
          pattern: ".",
          detail: "full",
          offset: layer.nextOffset,
        })) as { items: unknown[] };
        expect(next.items.length).toBeGreaterThan(0);
        expect(next.items[0]).not.toEqual(layer.items[0]);
      }

      const nets = (await callTool("query_board_net", {
        board,
        pattern: "\\d",
        detail: "full",
      })) as {
        error?: string;
        matchCount: number;
        matches: Array<{ net: string; truncated?: true }>;
        nextOffset?: number;
      };
      // the sample names no net with a digit
      if (!nets.error && nets.matchCount) {
        const named = Object.keys(doc.nets).filter((n) => /\d/.test(n));
        expect(nets.matchCount).toBe(named.length);
        // a page of copper ends where the answer's budget does: only its first net may be cut
        const shown = nets.matches.length;
        expect(shown).toBeGreaterThan(0);
        expect(shown).toBeLessThanOrEqual(50);
        expect(nets.matches.slice(1).filter((m) => m.truncated)).toEqual([]);
        expect(nets.nextOffset).toBe(shown < named.length ? shown : undefined);
        // the nets come in the document's order
        expect(nets.matches.map((m) => m.net)).toEqual(named.slice(0, shown));
        expect(JSON.stringify(nets).length).toBeLessThan(80_000);
        // a key the result adds has its own name
        for (const match of nets.matches) {
          expect(match).not.toHaveProperty("layers");
          expect(match).not.toHaveProperty("vias");
        }
        if (nets.nextOffset !== undefined) {
          const next = (await callTool("query_board_net", {
            board,
            pattern: "\\d",
            offset: shown,
            max_results: 7,
          })) as { matches: Array<{ net: string }> };
          expect(next.matches.map((m) => m.net)).toEqual(named.slice(shown, shown + 7));
        }
      }

      const fp = (await callTool("query_board_footprint", { board, pattern: "." })) as {
        footprints: Array<{ name: string }>;
        footprintCount: number;
        padstacks: Array<{ name: string }>;
        padstackCount: number;
        nextOffset?: number;
      };
      const [footprintNames, padstackNames] = [
        Object.keys(doc.footprints ?? {}),
        Object.keys(doc.padstacks ?? {}),
      ];
      expect(fp.footprintCount).toBe(footprintNames.length);
      expect(fp.padstackCount).toBe(padstackNames.length);
      // one page of the definitions, footprints first
      const definitions = [...footprintNames, ...padstackNames];
      const listed = fp.footprints.length + fp.padstacks.length;
      expect(listed).toBeGreaterThan(0);
      expect(listed).toBeLessThanOrEqual(50);
      expect([...fp.footprints, ...fp.padstacks].map((d) => d.name)).toEqual(
        definitions.slice(0, listed)
      );
      expect(fp.nextOffset).toBe(listed < definitions.length ? listed : undefined);
      for (const row of [...fp.footprints, ...fp.padstacks]) {
        expect(row).not.toHaveProperty("padstacks");
        expect(row).not.toHaveProperty("components");
        expect(row).not.toHaveProperty("footprints");
      }
      // the last page holds the last definitions
      const last = (await callTool("query_board_footprint", {
        board,
        pattern: ".",
        offset: Math.max(0, definitions.length - 3),
      })) as { footprints: Array<{ name: string }>; padstacks: Array<{ name: string }> };
      expect([...last.footprints, ...last.padstacks].map((d) => d.name)).toEqual(
        definitions.slice(-3)
      );

      const overview = (await callTool("get_board_overview", { board })) as {
        componentCount: number;
        netCount: number;
        outline: unknown[];
        outlineCount: number;
        truncated?: true;
      };
      expect(overview.componentCount).toBe(Object.keys(doc.components).length);
      expect(overview.netCount).toBe(Object.keys(doc.nets).length);
      expect(overview.truncated === true).toBe(overview.outline.length < overview.outlineCount);
    },
    120_000
  );
});
