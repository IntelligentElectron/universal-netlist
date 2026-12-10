/**
 * query_board_footprint: footprint and padstack definitions by name pattern.
 */

import { readOnce } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { loadBoard } from "../../boards/load.js";
import type { ServiceContext } from "../context.js";
import type { BoardFootprint, BoardPadstack } from "../../boards/universal-board.js";
import { validatePattern, type Detail } from "../../boards/detail.js";
import { cut, pointCount, withoutPoints, type WithoutPoints } from "../../boards/view.js";
import { pageGroups } from "../pagination.js";
import type { PageOptions } from "./board-rules.js";

// what one answer holds, over all its footprints
const MAX_COMPONENTS = 500;
const MAX_PADS = 300;
const MAX_DRAWING_POINTS = 1000;

export interface FootprintRow {
  name: string;
  padCount: number;
  /** The names of the padstacks its pads use. */
  padstackNames: string[];
  /** The reference designators of the components that use the footprint. */
  componentRefdes: string[];
  componentCount: number;
  /** `detail: "full"`: the footprint's pads and drawings, as the document states them. */
  pads?: BoardFootprint["pads"];
  /** A figure with more points than one answer holds is stated without them. */
  drawings?: Record<string, Array<Drawn | WithoutPoints<Extract<Drawn, { points: unknown }>>>>;
  /** `detail: "full"`: how many figures the footprint draws; `drawings` lists the first of them when cut. */
  drawingCount?: number;
}

export type PadstackRow = BoardPadstack & {
  name: string;
  /** The names of the footprints with a pad of this padstack. */
  footprintNames: string[];
  /** The vias of this padstack on the board. */
  viaCount: number;
};

export interface FootprintQueryResult {
  pattern: string;
  footprints: FootprintRow[];
  /** How many footprints the pattern matches; `footprints` and `padstacks` are one page of the definitions, footprints first. */
  footprintCount: number;
  padstacks: PadstackRow[];
  padstackCount: number;
  /** A footprint's components, pads or drawings are cut to what one answer holds. */
  truncated?: true;
  /** Which definitions the page shows. */
  notes?: string[];
  /** The `offset` of the next page, when there is one. */
  nextOffset?: number;
}

type Drawn = NonNullable<BoardFootprint["drawings"]>[string][number];

export const queryFootprint = async (
  board: string,
  pattern: string,
  detail: Detail,
  { maxResults, offset }: PageOptions,
  context: ServiceContext
): Promise<FootprintQueryResult | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  const v = validatePattern(pattern);
  if ("error" in v) return v;
  const loaded = await loadBoard(filePath, readOnce(context.parser.files));
  if (typeof loaded === "string") return { error: loaded };
  const document = loaded.board;

  const footprintNames = Object.keys(document.footprints ?? {}).filter((n) => v.regex.test(n));
  const padstackNames = Object.keys(document.padstacks ?? {}).filter((n) => v.regex.test(n));
  const none =
    !Object.keys(document.footprints ?? {}).length && !Object.keys(document.padstacks ?? {}).length;
  // a board that defines no footprint and no padstack answers that, whatever the pattern
  if (none)
    return {
      pattern,
      footprints: [],
      footprintCount: 0,
      padstacks: [],
      padstackCount: 0,
      notes: ["The board defines no footprint and no padstack."],
    };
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
  // one page of the definitions, counted across the footprints and then the padstacks
  const pageOf = (count: number) =>
    pageGroups(
      [
        ["footprints", footprintNames],
        ["padstacks", padstackNames],
      ] as const,
      "definitions",
      count,
      offset
    );
  let page = pageOf(maxResults);
  let shown = new Map(page.groups);

  const footprintRow = (name: string): FootprintRow => {
    const footprint = document.footprints![name];
    const placed = users.get(name) ?? [];
    const components = cut(placed, left.components);
    left.components -= components.rows.length;
    truncated ||= components.truncated;
    const row: FootprintRow = {
      name,
      padCount: footprint.pads.length,
      padstackNames: [...new Set(footprint.pads.map((p) => p.padstack))].sort(),
      componentRefdes: components.rows,
      componentCount: placed.length,
    };
    if (detail !== "full") return row;
    const pads = cut(footprint.pads, left.pads);
    left.pads -= pads.rows.length;
    row.pads = pads.rows;
    truncated ||= pads.truncated;
    // drawings are cut in document order: whole figures, within the point budget
    const drawings: NonNullable<FootprintRow["drawings"]> = {};
    row.drawingCount = Object.values(footprint.drawings ?? {}).reduce((n, f) => n + f.length, 0);
    let full = false;
    for (const [layer, figures] of Object.entries(footprint.drawings ?? {})) {
      const kept: NonNullable<FootprintRow["drawings"]>[string] = [];
      for (const figure of figures) {
        if (!full && "points" in figure && pointCount(figure) > MAX_DRAWING_POINTS) {
          // more points than any answer holds: stated without them, and the list goes on
          kept.push(withoutPoints(figure, !("width" in figure)));
          continue;
        }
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
  };
  const footprints: FootprintRow[] = [];
  for (const name of shown.get("footprints") ?? []) {
    // a page ends before a footprint the answer's budget cannot hold; a page's first is cut instead
    const before = { ...left };
    const row = truncated ? undefined : footprintRow(name);
    if (truncated && footprints.length) {
      // the page's first footprint keeps its cut; a later one takes nothing from the budget
      if (row) Object.assign(left, before);
      truncated = !row;
      page = pageOf(footprints.length);
      shown = new Map(page.groups);
      break;
    }
    footprints.push(row!);
  }
  const padstacks = (shown.get("padstacks") ?? []).map((name): PadstackRow => ({
    name,
    ...document.padstacks![name],
    footprintNames: [...(footprintsOf.get(name) ?? [])].sort(),
    viaCount: viaCounts.get(name) ?? 0,
  }));
  return {
    pattern,
    footprints,
    footprintCount: footprintNames.length,
    padstacks,
    padstackCount: padstackNames.length,
    ...(truncated ? { truncated: true as const } : {}),
    ...(page.note ? { notes: [page.note] } : {}),
    ...(page.next_offset !== undefined ? { nextOffset: page.next_offset } : {}),
  };
};
