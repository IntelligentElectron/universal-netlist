/**
 * The fixture boards the board tools are run on, and one call of each kind on a board,
 * shared by the tests that run every tool on every board.
 */

import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadBoard } from "../../src/boards/load.js";
import { nodeFileReader } from "../../src/parsers/context.js";
import { RULE_SECTIONS } from "../../src/service/tools/board-rules.js";
import { ipc2581Sample } from "./ipc2581-sample.js";

const FIXTURES = path.resolve(import.meta.dirname, "../fixtures");
// a small IPC-2581 board, so that format is read wherever the downloaded ones are absent
const sample = path.join(mkdtempSync(path.join(tmpdir(), "results-")), "sample.xml");
writeFileSync(sample, ipc2581Sample());
const under = (dir: string, files: RegExp): string[] =>
  existsSync(path.join(FIXTURES, dir))
    ? readdirSync(path.join(FIXTURES, dir), { recursive: true, encoding: "utf8" })
        .filter((f) => files.test(f))
        .map((f) => path.join(FIXTURES, dir, f))
    : [];

/** Every fixture board that is one file. */
export const boards = [
  ...under("cadence", /\.(brd|pcbdoc)$/i),
  ...under("altium", /\.(brd|pcbdoc)$/i),
  ...under("ipc2581", /\.xml$/),
  ...under("kicad", /\.kicad_pcb$/),
  sample,
];

/** The ODB++ jobs, the archives and the jobs kept as folders. */
export const jobs = [
  ...under("odbpp", /\.(zip|tgz)$/),
  ...["altium-nfc-wisp/odb", "altium-amds-daisy-chain/odb", "diptrace-drv2667/drv2667"]
    .map((job) => path.join(FIXTURES, "odbpp", job))
    .filter((job) => existsSync(job)),
];

const escaped = (name: string) => `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`;

/** One call of each kind on a board, at full detail. */
export const calls = async (board: string): Promise<Array<[string, Record<string, unknown>]>> => {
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
  const outlined = loaded.board.layers.some(
    (layer) =>
      layer.type === "outline" &&
      (loaded.board.drawings?.[layer.name] ?? []).some((figure) => !("text" in figure))
  );
  return [
    ["get_board_overview", {}],
    ["get_board_stackup", {}],
    ["list_board_components", { detail: "full" }],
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
    ["query_board_layer", { pattern: ".", detail: "full" }],
    ["query_board_footprint", { pattern: ".", detail: "full" }],
    ["get_board_rules", {}],
    ...RULE_SECTIONS.map(
      (section) => ["get_board_rules", { section }] as [string, Record<string, string>]
    ),
    ...(refdes && net
      ? [
          [
            "query_board_distance",
            // on the part's own layer: a net's planes on every layer take seconds to work out
            { from: refdes, to: net, copper_layer: loaded.board.components[refdes].layer },
          ] as [string, Record<string, unknown>],
        ]
      : []),
    ...(refdes
      ? [
          [
            "query_board_distance",
            // the board edge, or a point on a board that states no outline
            { from: refdes, to: outlined ? "outline" : "0,0" },
          ] as [string, Record<string, unknown>],
        ]
      : []),
    ["run_drc", {}],
    ["render_board", {}],
    ...(refdes || net
      ? [
          ["render_board", { focus: [refdes, net].filter(Boolean) }] as [
            string,
            Record<string, unknown>,
          ],
        ]
      : []),
  ];
};
