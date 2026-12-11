/**
 * The routed length of query_board_distance against KiCad's own net lengths, on the two-pin
 * nets of a board. KiCad states a net's length in a finding of a length rule, so run its rule
 * check on a copy of the board with this rule in a `.kicad_dru` file beside it:
 *
 *   (version 1)
 *   (rule every_net_length (constraint length (max 0.001mm)))
 *
 *   kicad-cli pcb drc --format json --severity-all -o lengths.json copy.kicad_pcb
 *   node --import tsx scripts/board-distance-vs-kicad-lengths.ts <board.kicad_pcb> <lengths.json> [all]
 *
 * Counts the nets that are equal, that differ by the board height KiCad adds for a via, and
 * where KiCad's whole-net length is longer or shorter than the shortest path.
 */
import { readFileSync } from "node:fs";
import { copperItems, netGraph, pinNode, shortestPath } from "../src/boards/connectivity.js";
import { loadBoard } from "../src/boards/load.js";
import { pathLength } from "../src/boards/measure.js";
import { nodeFileReader, readOnce } from "../src/parsers/context.js";

const loaded = await loadBoard(process.argv[2], readOnce(nodeFileReader));
if (typeof loaded === "string") throw new Error(loaded);
const board = loaded.board;
const drc = JSON.parse(readFileSync(process.argv[3], "utf8"));
const kicad = new Map<string, number>();
for (const v of drc.violations)
  if (v.type === "length_out_of_range") {
    const net = /\[(.*?)\]/.exec(v.items[0].description)?.[1];
    const actual = Number(/actual ([\d.]+) mm/.exec(v.description)?.[1]) * 1000;
    if (net) kicad.set(net, actual);
  }
const counts = { nets: 0, equal: 0, viaHeights: 0, kicadLonger: 0, kicadShorter: 0 };
const perVia = new Map<number, number>();
for (const [net, members] of Object.entries(board.nets)) {
  const pins = Object.entries(members).flatMap(([r, ps]) => ps.map((p) => pinNode(r, p)));
  const copper = board.copper?.[net];
  const actual = kicad.get(net);
  if (pins.length !== 2 || !copper?.tracks?.length || actual === undefined) continue;
  const total = copper.tracks.reduce((sum, t) => sum + pathLength(t.points), 0);
  const path = shortestPath(netGraph(copperItems(board, { net })), pins[0], pins[1]);
  if (!path) continue;
  counts.nets++;
  const diff = actual - path.length;
  const kind =
    Math.abs(diff) <= 1
      ? "equal"
      : diff < 0
        ? "kicadShorter"
        : path.viaCount
          ? "viaHeights"
          : "kicadLonger";
  counts[kind]++;
  if (kind === "viaHeights") {
    const each = Math.round((diff / path.viaCount) * 10) / 10;
    perVia.set(each, (perVia.get(each) ?? 0) + 1);
  }
  if (kind === "kicadShorter" || (kind === "kicadLonger" && process.argv[4]))
    console.log(
      kind,
      net,
      pins.join(" "),
      "vias",
      path.viaCount,
      "of",
      copper.vias?.length ?? 0,
      "total",
      total.toFixed(1),
      "routed",
      path.length.toFixed(1),
      "kicad",
      actual.toFixed(1),
      "diff",
      diff.toFixed(1)
    );
}
console.log(
  JSON.stringify({
    board: process.argv[2].split("/").at(-2),
    ...counts,
    perVia: Object.fromEntries([...perVia].sort((a, b) => b[1] - a[1]).slice(0, 6)),
  })
);
