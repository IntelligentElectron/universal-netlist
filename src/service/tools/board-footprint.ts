/**
 * query_board_footprint: footprint and padstack definitions by name pattern.
 */

import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { loadBoard, pcbDocNotYetRead } from "../../boards/load.js";
import type { ServiceContext } from "../context.js";
import type { BoardFootprint, BoardPadstack } from "../../boards/universal-board.js";
import { validatePattern, type Detail } from "../../boards/detail.js";
import { cut, pointCount } from "../../boards/view.js";

const MAX_DEFINITIONS = 25;
// what one answer holds, over all its footprints
const MAX_COMPONENTS = 500;
const MAX_PADS = 300;
const MAX_DRAWING_POINTS = 1000;

export interface FootprintRow {
  name: string;
  padCount: number;
  /** The names of the padstacks its pads use. */
  padstacks: string[];
  /** The components that use the footprint. */
  components: string[];
  componentCount: number;
  /** `detail: "full"`: the footprint's pads and drawings, as the document states them. */
  pads?: BoardFootprint["pads"];
  drawings?: BoardFootprint["drawings"];
  /** `detail: "full"`: how many figures the footprint draws; `drawings` lists the first of them when cut. */
  drawingCount?: number;
}

export type PadstackRow = BoardPadstack & {
  name: string;
  /** The footprints with a pad of this padstack. */
  footprints: string[];
  /** The vias of this padstack on the board. */
  viaCount: number;
};

export interface FootprintQueryResult {
  pattern: string;
  footprints: FootprintRow[];
  /** How many footprints the pattern matches; `footprints` lists the first of them when cut. */
  footprintCount: number;
  padstacks: PadstackRow[];
  padstackCount: number;
  truncated?: true;
}

export const queryFootprint = async (
  board: string,
  pattern: string,
  detail: Detail,
  context: ServiceContext
): Promise<FootprintQueryResult | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  const pending = pcbDocNotYetRead(filePath, "Footprints and padstacks");
  if (pending) return pending;
  if (filePath.toLowerCase().endsWith(".xml"))
    return {
      error:
        "query_board_footprint does not read IPC-2581 files yet; query_board_component gives a component's pads there",
    };
  const v = validatePattern(pattern);
  if ("error" in v) return v;
  const loaded = await loadBoard(filePath, readOnce(context.parser.files));
  if (typeof loaded === "string") return { error: loaded };
  const document = loaded.board;

  const footprintNames = Object.keys(document.footprints ?? {}).filter((n) => v.regex.test(n));
  const padstackNames = Object.keys(document.padstacks ?? {}).filter((n) => v.regex.test(n));
  if (!footprintNames.length && !padstackNames.length)
    return {
      error: `No footprint or padstack named like '${pattern}'. query_board_component gives a component's footprint.`,
    };

  const users = new Map<string, string[]>();
  for (const [refdes, component] of Object.entries(document.components))
    (
      users.get(component.footprint) ?? users.set(component.footprint, []).get(component.footprint)!
    ).push(refdes);
  const footprintsOf = new Map<string, Set<string>>();
  for (const [name, footprint] of Object.entries(document.footprints ?? {}))
    for (const pad of footprint.pads)
      (
        footprintsOf.get(pad.padstack) ??
        footprintsOf.set(pad.padstack, new Set()).get(pad.padstack)!
      ).add(name);
  const viaCounts = new Map<string, number>();
  for (const copper of Object.values(document.copper ?? {}))
    for (const via of copper.vias ?? [])
      viaCounts.set(via.padstack, (viaCounts.get(via.padstack) ?? 0) + 1);

  let truncated = false;
  const left = { components: MAX_COMPONENTS, pads: MAX_PADS, points: MAX_DRAWING_POINTS };
  const keptFootprints = cut(footprintNames, MAX_DEFINITIONS);
  const keptPadstacks = cut(padstackNames, MAX_DEFINITIONS);
  truncated ||= keptFootprints.truncated || keptPadstacks.truncated;

  const footprints = keptFootprints.rows.map((name): FootprintRow => {
    const footprint = document.footprints![name];
    const placed = users.get(name) ?? [];
    const components = cut(placed, left.components);
    left.components -= components.rows.length;
    truncated ||= components.truncated;
    const row: FootprintRow = {
      name,
      padCount: footprint.pads.length,
      padstacks: [...new Set(footprint.pads.map((p) => p.padstack))].sort(),
      components: components.rows,
      componentCount: placed.length,
    };
    if (detail !== "full") return row;
    const pads = cut(footprint.pads, left.pads);
    left.pads -= pads.rows.length;
    row.pads = pads.rows;
    truncated ||= pads.truncated;
    // drawings are cut in document order: whole figures, within the point budget
    const drawings: NonNullable<BoardFootprint["drawings"]> = {};
    row.drawingCount = Object.values(footprint.drawings ?? {}).reduce((n, f) => n + f.length, 0);
    let full = false;
    for (const [layer, figures] of Object.entries(footprint.drawings ?? {})) {
      const kept = [];
      for (const figure of figures) {
        // once a figure does not fit, nothing after it is listed
        if (full || pointCount(figure) > left.points) {
          full = truncated = true;
          break;
        }
        left.points -= pointCount(figure);
        kept.push(figure);
      }
      if (kept.length) drawings[layer] = kept;
    }
    if (Object.keys(drawings).length) row.drawings = drawings;
    return row;
  });
  const padstacks = keptPadstacks.rows.map((name): PadstackRow => ({
    name,
    ...document.padstacks![name],
    footprints: [...(footprintsOf.get(name) ?? [])].sort(),
    viaCount: viaCounts.get(name) ?? 0,
  }));
  return {
    pattern,
    footprints,
    footprintCount: footprintNames.length,
    padstacks,
    padstackCount: padstackNames.length,
    ...(truncated ? { truncated: true as const } : {}),
  };
};
