/**
 * Every board tool, on every fixture board: a result names nothing after a vendor
 * or a file format, and a cut list comes with its true count.
 */

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadBoard } from "../../boards/load.js";
import { NUMERIC_RULES } from "../../boards/universal-board.js";
import { nodeFileReader } from "../../parsers/context.js";
import { callTool } from "../../tools/index.js";
import { RULE_SECTIONS } from "./board-rules.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures");
const boards = ["cadence", "altium"].flatMap((dir) =>
  existsSync(path.join(FIXTURES, dir))
    ? readdirSync(path.join(FIXTURES, dir), { recursive: true, encoding: "utf8" })
        .filter((f) => /\.(brd|pcbdoc)$/i.test(f))
        .map((f) => path.join(FIXTURES, dir, f))
    : []
);

/** Keys whose object value is keyed by a name the file gives: a net, a layer, a property. */
const NAMED = new Set<string>([
  "nets",
  "pins",
  "pads",
  "properties",
  "entries",
  "drawings",
  "antipads",
  "thermals",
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

const escaped = (name: string) => `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`;

/** One call of each kind on a board, at full detail. */
const calls = async (board: string): Promise<Array<[string, Record<string, string>]>> => {
  const loaded = await loadBoard(board, nodeFileReader);
  // a file the loader refuses answers with an error, which is scanned too
  if (typeof loaded === "string") return [["get_board_overview", {}]];
  const refdes = Object.keys(loaded.board.components)[0];
  // the net with the most copper
  const size = (net: string) => {
    const copper = loaded.board.copper?.[net];
    return (copper?.tracks?.length ?? 0) + (copper?.vias?.length ?? 0);
  };
  const net = Object.keys(loaded.board.nets)
    .filter(Boolean)
    .sort((a, b) => size(b) - size(a))[0];
  return [
    ["get_board_overview", {}],
    ["get_board_stackup", {}],
    ...(refdes
      ? [["query_board_component", { refdes, detail: "full" }] as [string, Record<string, string>]]
      : []),
    ...(net
      ? [
          ["query_board_net", { pattern: escaped(net), detail: "full" }] as [
            string,
            Record<string, string>,
          ],
        ]
      : []),
    ["query_board_layer", { layer: ".", detail: "full" }],
    ["query_board_footprint", { pattern: ".", detail: "full" }],
    ["get_board_rules", {}],
    ...RULE_SECTIONS.map(
      (section) => ["get_board_rules", { section }] as [string, Record<string, string>]
    ),
  ];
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
        // every call on a .brd answers: an error would pass the scan with nothing to scan
        if (board.endsWith(".brd"))
          expect(result, `${tool} ${JSON.stringify(args)}`).not.toHaveProperty("error");
        // this section is net name to property name: both are the file's names
        if (args.section === "netProperties") delete result.entries;
        for (const name of fieldNames(result)) {
          expect(name, `${tool} ${JSON.stringify(args)}`).not.toMatch(VENDOR);
          // a field is written in camelCase: a name in capitals came from the file
          expect(name, `${tool} ${JSON.stringify(args)}`).toMatch(/^[a-z][A-Za-z0-9]*$/);
        }
      }
    },
    120_000
  );

  it.each(boards.filter((b) => b.endsWith(".brd")).map((b) => [path.basename(b), b]))(
    "%s: a cut list comes with its true count",
    async (_, board) => {
      const loaded = await loadBoard(board, nodeFileReader);
      if (typeof loaded === "string") throw new Error(loaded);
      const doc = loaded.board;

      const layer = (await callTool("query_board_layer", {
        board,
        layer: ".",
        detail: "full",
      })) as { itemCount: number; items: unknown[]; truncated?: true };
      expect(layer.items.length).toBeLessThanOrEqual(200);
      // an answer stays far below what an MCP client accepts
      expect(JSON.stringify(layer).length).toBeLessThan(80_000);
      expect(layer.truncated === true).toBe(layer.items.length < layer.itemCount);

      const nets = (await callTool("query_board_net", {
        board,
        pattern: "\\d",
        detail: "full",
      })) as {
        error?: string;
        matchCount: number;
        matches: Array<{ net: string }>;
        truncated?: true;
      };
      // a pattern that matches every net is refused
      if (!nets.error) {
        expect(nets.matchCount).toBe(Object.keys(doc.nets).filter((n) => /\d/.test(n)).length);
        expect(nets.matches.length).toBe(Math.min(50, nets.matchCount));
        expect(nets.truncated === true).toBe(nets.matches.length < nets.matchCount);
        // the nets come in the document's order
        expect(nets.matches.map((m) => m.net)).toEqual(
          Object.keys(doc.nets)
            .filter((n) => /\d/.test(n))
            .slice(0, 50)
        );
        expect(JSON.stringify(nets).length).toBeLessThan(80_000);
      }

      const fp = (await callTool("query_board_footprint", { board, pattern: "." })) as {
        footprints: unknown[];
        footprintCount: number;
        padstacks: unknown[];
        padstackCount: number;
        truncated?: true;
      };
      expect(fp.footprintCount).toBe(Object.keys(doc.footprints ?? {}).length);
      expect(fp.padstackCount).toBe(Object.keys(doc.padstacks ?? {}).length);
      expect(fp.footprints.length).toBe(Math.min(25, fp.footprintCount));
      expect(fp.padstacks.length).toBe(Math.min(25, fp.padstackCount));
      // the component cut sets it too
      if (fp.footprintCount > 25 || fp.padstackCount > 25) expect(fp.truncated).toBe(true);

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
