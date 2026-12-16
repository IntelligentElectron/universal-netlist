/**
 * run_drc against KiCad's own rule check, board by board: the count of each check beside the
 * count of the KiCad findings that state the same fact.
 *
 *   kicad-cli pcb drc --format json --units mm --severity-all --all-track-errors -o report.json board.kicad_pcb
 *   node --import tsx scripts/board-drc-vs-kicad.ts <board.kicad_pcb> <report.json> [check]
 *
 * With a check named, prints that check's findings from both sides.
 */
import { readFileSync } from "node:fs";
import { loadBoard } from "../src/boards/load.js";
import { nodeFileReader, readOnce } from "../src/parsers/context.js";
import { contacts, copperItems, islands } from "../src/boards/connectivity.js";
import { runChecks } from "../src/service/tools/board-drc.js";

const [boardPath, reportPath, only] = process.argv.slice(2);
const loaded = await loadBoard(boardPath, readOnce(nodeFileReader));
if (typeof loaded === "string") throw new Error(loaded);
const drc = JSON.parse(readFileSync(reportPath, "utf8"));
const started = Date.now();
const ours = runChecks(loaded.board, undefined, loaded.origin);
const seconds = (Date.now() - started) / 1000;

interface Finding {
  type: string;
  description: string;
  items: Array<{ description: string; pos: { x: number; y: number } }>;
}
const findings: Finding[] = drc.violations;
const of = (type: string) => findings.filter((f) => f.type === type);
const actualZero = (f: Finding) => /actual 0\.0000 mm/.test(f.description);
const kicad: Record<string, Finding[]> = {
  open: drc.unconnected_items,
  // KiCad files an overlap with a pour, among others, as a clearance of zero
  short: [
    ...of("shorting_items"),
    ...of("clearance").filter((f) => {
      const nets = f.items.map((i) => /\[(.*?)\]/.exec(i.description)?.[1]);
      // a footprint's drawn copper is on no net: touching one net is no short
      const drawn = f.items.some((i) =>
        /^(Polygon|Segment|Arc|Circle|Rectangle|Bezier|Text)/.test(i.description)
      );
      return (
        actualZero(f) && !drawn && nets.length === 2 && nets.every(Boolean) && nets[0] !== nets[1]
      );
    }),
  ],
  dangling_track: of("track_dangling"),
  dangling_via: of("via_dangling"),
  off_board: of("copper_edge_clearance").filter(actualZero),
  hole_overlap: [...of("holes_co_located"), ...of("hole_to_hole").filter(actualZero)],
  isolated_pour: of("isolated_copper"),
};
/** KiCad counts one open per missing connection: a net in n pieces is n - 1 of them. */
const count = (check: string): number =>
  check === "open"
    ? ours.violations.reduce((n, v) => n + (v.check === "open" ? v.groups.length - 1 : 0), 0)
    : (ours.checks[check as keyof typeof ours.checks] ?? 0);
// KiCad's ratsnest joins every island of a net, pins or none: the islands less one per net
const items = copperItems(loaded.board);
const island = islands(loaded.board, items, contacts(items));
const perNet = new Map<string, Set<number>>();
items.forEach((item, k) => {
  if (item.kind === "drawn" || !item.net) return;
  perNet.set(item.net, (perNet.get(item.net) ?? new Set()).add(island[k]));
});
const missing = [...perNet.values()].reduce((n, s) => n + s.size - 1, 0);
const row = [
  `islands ${missing}/${kicad.open.length}`,
  ...Object.keys(kicad).map((c) => `${c} ${count(c)}/${kicad[c].length}`),
];
if (only === "islands")
  for (const [net, s] of perNet) if (s.size > 1) console.log("  ours ", net, s.size - 1);
console.log(`${boardPath.split("/").at(-1)} (${seconds.toFixed(1)} s): ${row.join("  ")}`);
if (only) {
  const mm = (v: number[]) => v.map((n) => (n / 1000).toFixed(4)).join(",");
  for (const v of ours.violations.filter((v) => v.check === only))
    console.log(
      "  ours ",
      JSON.stringify(v, (k, x) => (k === "at" ? mm(x) : x))
    );
  for (const f of kicad[only] ?? [])
    console.log(
      "  kicad",
      f.description,
      "|",
      f.items.map((i) => `${i.description} @${i.pos.x},${-i.pos.y}`).join(" | ")
    );
}
