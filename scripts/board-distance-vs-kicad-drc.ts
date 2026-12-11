/**
 * query_board_distance against KiCad's own rule check, finding by finding: the "actual" gap
 * of every clearance, edge clearance and hole clearance finding beside the tool's gap for the
 * same two items. Prints the findings that differ (all of them with `all`) and the counts.
 *
 *   kicad-cli pcb drc --format json --units mm --severity-all --all-track-errors -o report.json board.kicad_pcb
 *   node --import tsx scripts/board-distance-vs-kicad-drc.ts <board.kicad_pcb> <report.json> [all]
 */
import { readFileSync } from "node:fs";
import { loadBoard } from "../src/boards/load.js";
import { pathLength } from "../src/boards/measure.js";
import { straight } from "../src/boards/plane.js";
import { nodeFileReader, readOnce } from "../src/parsers/context.js";
import { copperItems } from "../src/boards/connectivity.js";
import { closest, tree } from "../src/boards/shapes.js";
import { measureDistance, resolveThing } from "../src/service/tools/board-distance.js";

interface Item {
  description: string;
  pos: { x: number; y: number };
  uuid: string;
}

const loaded = await loadBoard(process.argv[2], readOnce(nodeFileReader));
if (typeof loaded === "string") throw new Error(loaded);
const board = loaded.board;
const drc = JSON.parse(readFileSync(process.argv[3], "utf8"));
const um = (mm: number): number => Math.round(mm * 1e6) / 1e3;

/** An item of a violation as a name the tool takes, with the layer the item states. */
const named = (item: Item): { name: string; layer?: string; kind: string } | undefined => {
  const d = item.description;
  const at: [number, number] = [um(item.pos.x), -um(item.pos.y)];
  const named1 = /\[(.*?)\]/.exec(d)?.[1];
  const net = named1 === "<no net>" ? "" : named1;
  const layer = / on (\S+?)(,| |$)/.exec(d)?.[1];
  let m: RegExpExecArray | null;
  if ((m = /^(?:PTH pad|Pad|NPTH pad) (\S*) ?(?:\[.*\] )?of (\S+)/.exec(d)))
    return {
      name: m[1] ? `${m[2]}.${m[1]}` : m[2],
      layer: d.startsWith("Pad") ? layer : undefined,
      kind: "pad",
    };
  if (d.startsWith("Via")) return { name: `at ${at.join(",")}`, kind: "via" };
  if (d.startsWith("Track") && net !== undefined) {
    // the item's position is the track's start, where a pad or a via may be: name its middle
    const length = um(Number(/length ([\d.]+) mm/.exec(d)?.[1]));
    const track = board.copper?.[net]?.tracks?.find(
      (t) =>
        t.layer === layer &&
        Math.abs(pathLength(t.points) - length) < 0.11 &&
        t.points.some((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) < 0.01)
    );
    if (!track) return undefined;
    // a point of it where the tool finds this track and nothing above it
    const flat = straight(track.points, false, 0.1);
    for (const f of [0.5, 0.25, 0.75, 0.1, 0.9, 0.02, 0.98]) {
      const k = Math.min(flat.length - 2, Math.floor(f * (flat.length - 1)));
      const g = f * (flat.length - 1) - k;
      const p = [
        flat[k][0] + (flat[k + 1][0] - flat[k][0]) * g,
        flat[k][1] + (flat[k + 1][1] - flat[k][1]) * g,
      ];
      const name = `at ${p.join(",")}`;
      const found = measureDistance(board, name, name, { copperLayer: layer });
      if (
        !("error" in found) &&
        found.from.kind === "track" &&
        (found.from.net ?? "") === net &&
        found.from.width === track.width
      )
        return { name, layer, kind: "track" };
    }
    return undefined;
  }
  if (d.startsWith("Zone") && net !== undefined)
    return {
      name: net,
      layer: /,| and /.test(d.replace(/, priority.*/, "")) ? undefined : layer,
      kind: "zone",
    };
  if (/^(Segment|Curve|Line|Rectangle|Arc|Circle) on Edge\.Cuts/.test(d))
    return { name: "outline", kind: "edge" };
  if ((m = /^Polygon .* of (\S+) on (\S+)/.exec(d)))
    return { name: m[1], layer: m[2], kind: "drawn" };
  return undefined;
};

const counts: Record<string, number> = {};
const seen = new Set<string>();
for (const v of drc.violations) {
  if (!["clearance", "copper_edge_clearance", "hole_clearance"].includes(v.type)) continue;
  const key = `${v.type} ${v.items.map((i: Item) => i.uuid).join(" ")} ${v.description}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const actual = um(Number(/actual (-?[\d.]+) mm/.exec(v.description)?.[1]));
  const [a, b] = (v.items as Item[]).map(named);
  let verdict: string;
  let detail = "";
  if (!a || !b) verdict = "unreadItem";
  else {
    const layer = a.layer ?? b.layer;
    let result = measureDistance(board, a.name, b.name, { copperLayer: layer });
    // a via with no pad on the layer: KiCad measures to its hole there
    const viaHole = "error" in result && [a, b].some((x) => x.kind === "via");
    if (viaHole) result = measureDistance(board, a.name, b.name, {});
    if ("error" in result) {
      verdict = "refused";
      detail = result.error;
    } else {
      const gap = v.type === "hole_clearance" || viaHole ? result.holeToCopper : result.copper;
      // a zone is named by its net: its own copper is the pours and the closed outline tracks
      const zone = [a, b].find((x) => x.kind === "zone");
      const other = zone === a ? b : a;
      let gaps = [gap?.gap, ...(layer ? [] : (result.copperByLayer ?? []).map((g) => g.gap))];
      if (zone && v.type === "clearance") {
        const thing = resolveThing(board, other.name, layer);
        gaps = [];
        if (!("error" in thing))
          for (const l of layer
            ? [layer]
            : board.layers.filter((x) => x.type === "copper").map((x) => x.name)) {
            const mine = [...(thing.copper.get(l) ?? []), ...(thing.everywhere ?? [])];
            const its = copperItems(board, { net: zone.name })
              .filter(
                (i) =>
                  i.layer === l &&
                  (i.kind === "pour" ||
                    (i.kind === "track" &&
                      i.path!.length > 3 &&
                      String(i.path![0]) === String(i.path!.at(-1))))
              )
              .flatMap((i) => i.shapes);
            if (mine.length && its.length)
              gaps.push(Math.round(closest(tree(mine), tree(its))!.gap * 10) / 10);
          }
      }
      const real = gaps.filter((g): g is number => g !== undefined);
      detail = `${a.kind} ${a.name} | ${b.kind} ${b.name} | layer ${layer} | tool ${real.join("/")} (${gap?.fromWhat} to ${gap?.toWhat}) kicad ${actual}`;
      verdict = !real.length
        ? "noGap"
        : real.some((g) => Math.abs(g - actual) <= 0.15)
          ? "equal"
          : Math.min(...real) < actual
            ? "toolSmaller"
            : "toolLarger";
    }
  }
  const group = `${v.type} ${verdict}`;
  counts[group] = (counts[group] ?? 0) + 1;
  if (verdict !== "equal" || process.argv[4])
    console.log(verdict, v.type, detail, "::", v.items.map((i: Item) => i.description).join(" | "));
}
console.log(JSON.stringify({ board: process.argv[2].split("/").at(-2), ...counts }));
