/**
 * Every board tool, on every fixture board: a result names nothing after a vendor
 * or a file format, a paged or cut list comes with its true count, and a key the result
 * adds does not take the name of a document key of another shape.
 */

import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ipc2581Sample } from "../../../test/helpers/ipc2581-sample.js";
import { describe, expect, it } from "vitest";
import { loadBoard } from "../../boards/load.js";
import { NUMERIC_RULES } from "../../boards/universal-board.js";
import { nodeFileReader } from "../../parsers/context.js";
import { callTool } from "../../tools/index.js";
import { exportBoardTool } from "../../cli/export-board.js";
import { serviceContextFromEnvironment } from "../context.js";
import { RULE_SECTIONS } from "./board-rules.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures");
// a small IPC-2581 board, so that format is read wherever the downloaded ones are absent
const sample = path.join(mkdtempSync(path.join(tmpdir(), "results-")), "sample.xml");
writeFileSync(sample, ipc2581Sample());
const under = (dir: string, files: RegExp): string[] =>
  existsSync(path.join(FIXTURES, dir))
    ? readdirSync(path.join(FIXTURES, dir), { recursive: true, encoding: "utf8" })
        .filter((f) => files.test(f))
        .map((f) => path.join(FIXTURES, dir, f))
    : [];
const boards = [
  ...under("cadence", /\.(brd|pcbdoc)$/i),
  ...under("altium", /\.(brd|pcbdoc)$/i),
  ...under("ipc2581", /\.xml$/),
  ...under("kicad", /\.kicad_pcb$/),
  sample,
];
/** The formats every tool answers for in full. */
const read = (board: string) => /\.(brd|xml)$/.test(board);
// ODB++ jobs, the archives and the jobs kept as folders. Their reader states layers and the
// outline so far, so they take the round trip only; they join `boards` with their footprints.
const jobs = [
  ...under("odbpp", /\.(zip|tgz)$/),
  ...["altium-nfc-wisp/odb", "altium-amds-daisy-chain/odb", "diptrace-drv2667/drv2667"]
    .map((job) => path.join(FIXTURES, "odbpp", job))
    .filter((job) => existsSync(job)),
];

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
        // every call on a board read in full answers: an error would pass the scan with nothing to scan
        if (read(board))
          expect(result, `${tool} ${JSON.stringify(args)}`).not.toHaveProperty("error");
        // this section is net name to property name: both are the file's names
        if (args.section === "netProperties") delete result.entries;
        for (const name of fieldNames(result)) {
          expect(name, `${tool} ${JSON.stringify(args)}`).not.toMatch(VENDOR);
          // a field is written in camelCase: a name in capitals came from the file.
          // `next_offset` is the paging key every tool of this server uses.
          if (name !== "next_offset")
            expect(name, `${tool} ${JSON.stringify(args)}`).toMatch(/^[a-z][A-Za-z0-9]*$/);
        }
      }
    },
    120_000
  );

  // The export's round trip: the written file answers every tool as its source does.
  const exports = mkdtempSync(path.join(tmpdir(), "round-trip-"));
  it.each([...boards, ...jobs].map((b, i) => [path.basename(b), b, i] as const))(
    "%s: exported and read back, every tool answers byte for byte the same",
    async (_, board, i) => {
      const output = path.join(exports, `${i}.board.json`);
      const written = await exportBoardTool.run({ board, output }, serviceContextFromEnvironment());
      // a file the loader refuses is not exported
      if ("error" in written) {
        expect(typeof (await loadBoard(board, nodeFileReader))).toBe("string");
        return;
      }
      /** A result as its JSON text, with the board's own path set aside. */
      const answer = async (file: string, tool: string, args: Record<string, string>) =>
        JSON.stringify(await callTool(tool, { board: file, ...args }))
          .split(JSON.stringify(file).slice(1, -1))
          .join("<board>");
      for (const [tool, args] of await calls(board)) {
        const fromSource = await answer(board, tool, args);
        const fromExport = await answer(output, tool, args);
        expect(fromExport === fromSource, `${tool} ${JSON.stringify(args)}`).toBe(true);
      }
      rmSync(output);
    },
    300_000
  );

  it.each(boards.filter(read).map((b) => [path.basename(b), b]))(
    "%s: a paged or cut list comes with its true count",
    async (_, board) => {
      const loaded = await loadBoard(board, nodeFileReader);
      if (typeof loaded === "string") throw new Error(loaded);
      const doc = loaded.board;

      const layer = (await callTool("query_board_layer", {
        board,
        layer: ".",
        detail: "full",
      })) as { itemCount: number; items: unknown[]; next_offset?: number };
      expect(layer.items.length).toBeGreaterThan(0);
      expect(layer.items.length).toBeLessThanOrEqual(50);
      // an answer stays far below what an MCP client accepts
      expect(JSON.stringify(layer).length).toBeLessThan(80_000);
      expect(layer.next_offset).toBe(
        layer.items.length < layer.itemCount ? layer.items.length : undefined
      );
      // the next page starts where this one ended
      if (layer.next_offset !== undefined) {
        const next = (await callTool("query_board_layer", {
          board,
          layer: ".",
          detail: "full",
          offset: layer.next_offset,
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
        next_offset?: number;
      };
      // a pattern that matches every net is refused, and the sample names no net with a digit
      if (!nets.error && nets.matchCount) {
        const named = Object.keys(doc.nets).filter((n) => /\d/.test(n));
        expect(nets.matchCount).toBe(named.length);
        // a page of copper ends where the answer's budget does: only its first net may be cut
        const shown = nets.matches.length;
        expect(shown).toBeGreaterThan(0);
        expect(shown).toBeLessThanOrEqual(50);
        expect(nets.matches.slice(1).filter((m) => m.truncated)).toEqual([]);
        expect(nets.next_offset).toBe(shown < named.length ? shown : undefined);
        // the nets come in the document's order
        expect(nets.matches.map((m) => m.net)).toEqual(named.slice(0, shown));
        expect(JSON.stringify(nets).length).toBeLessThan(80_000);
        // a key the result adds has its own name
        for (const match of nets.matches) {
          expect(match).not.toHaveProperty("layers");
          expect(match).not.toHaveProperty("vias");
        }
        if (nets.next_offset !== undefined) {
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
        next_offset?: number;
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
      expect(fp.next_offset).toBe(listed < definitions.length ? listed : undefined);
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
