/**
 * query_board_net: the pins, routing, vias and shapes of the nets matching a
 * pattern.
 */

import { readOnce, type FileReader } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { validatePattern, type Detail } from "../../boards/detail.js";
import { loadBoard, pcbDocNotYetRead } from "../../boards/load.js";
import { pathLength, ringArea } from "../../boards/measure.js";
import { clean } from "../../boards/placement.js";
import type { BoardNetCopper, UniversalBoard } from "../../boards/universal-board.js";
import { cut, withoutPoints, type WithoutPoints } from "../../boards/view.js";
import { pageEntries } from "../pagination.js";
import type { PageOptions } from "./board-rules.js";
import type { ServiceContext } from "../context.js";

/** One net of a board read as a Universal Board document. */
export interface BoardNetMatch {
  net: string;
  /** The net's pins by component: its entry in the document's `nets`. */
  pins: Record<string, string[]>;
  pinCount: number;
  /** The net's entry in the document's `netProperties`. */
  properties?: Record<string, string>;
  /** The net's copper on each layer it is routed on, in the board's layer order. */
  copperByLayer: Array<{
    layer: string;
    trackCount: number;
    /** Micrometres, arcs included. */
    trackLength: number;
    trackWidths: number[];
    pourCount: number;
    /** Square millimetres, voids taken out. */
    pourAreaMm2: number;
  }>;
  viaCount: number;
  viasByPadstack: Array<{ padstack: string; count: number }>;
  /** The length of every track of the net, in micrometres, arcs included. */
  totalLength: number;
  /**
   * `detail: "full"`: the net's copper as the document states it. A track or pour with more
   * points than one answer holds is stated without them.
   */
  copper?: {
    tracks?: Array<Track | WithoutPoints<Track>>;
    vias?: BoardNetCopper["vias"];
    pours?: Array<Pour | WithoutPoints<Pour>>;
  };
  /** The answer's budget ran out inside this net: `copper` lists the first of its tracks, vias and pours. */
  truncated?: true;
}

type Track = NonNullable<BoardNetCopper["tracks"]>[number];
type Pour = NonNullable<BoardNetCopper["pours"]>[number];

/** What query_board_net returns for a board read as a Universal Board document. */
export interface BoardNetsResult {
  pattern: string;
  /** How many nets the pattern matches; `matches` is one page of them. */
  matchCount: number;
  matches: BoardNetMatch[];
  /** Which matches the page shows. */
  notes?: string[];
  /** The `offset` of the next page, when there is one. */
  next_offset?: number;
}

// `detail: "full"`: what one answer holds of copper, over all its nets
const MAX_POINTS = 1000;
const MAX_VIAS = 200;

/** What is left of an answer's copper budget. */
interface Budget {
  points: number;
  vias: number;
}

const netMatch = (board: UniversalBoard, net: string, budget?: Budget): BoardNetMatch => {
  const copper = board.copper?.[net] ?? {};
  const [tracks, vias, pours] = [copper.tracks ?? [], copper.vias ?? [], copper.pours ?? []];
  const byLayer = new Map<
    string,
    BoardNetMatch["copperByLayer"][number] & { widths: Set<number> }
  >();
  const on = (layer: string) =>
    byLayer.get(layer) ??
    byLayer
      .set(layer, {
        layer,
        trackCount: 0,
        trackLength: 0,
        trackWidths: [],
        pourCount: 0,
        pourAreaMm2: 0,
        widths: new Set(),
      })
      .get(layer)!;
  for (const track of tracks) {
    const row = on(track.layer);
    row.trackCount++;
    row.trackLength += pathLength(track.points);
    row.widths.add(track.width);
  }
  for (const pour of pours) {
    const row = on(pour.layer);
    row.pourCount++;
    const holes = (pour.voids ?? []).reduce((sum, hole) => sum + ringArea(hole), 0);
    row.pourAreaMm2 += (ringArea(pour.points) - holes) / 1e6;
  }
  const order = new Map(board.layers.map((l, k) => [l.name, k]));
  const layers = [...byLayer.values()]
    .sort((a, b) => order.get(a.layer)! - order.get(b.layer)!)
    .map(({ widths, ...row }) => ({
      ...row,
      trackLength: clean(row.trackLength),
      trackWidths: [...widths].sort((a, b) => a - b),
      pourAreaMm2: Math.round(row.pourAreaMm2 * 1e4) / 1e4,
    }));
  const viaCounts = new Map<string, number>();
  for (const via of vias) viaCounts.set(via.padstack, (viaCounts.get(via.padstack) ?? 0) + 1);
  const pins = board.nets[net];
  const result: BoardNetMatch = {
    net,
    pins,
    pinCount: Object.values(pins).reduce((n, list) => n + list.length, 0),
    ...(board.netProperties?.[net] ? { properties: board.netProperties[net] } : {}),
    copperByLayer: layers,
    viaCount: vias.length,
    viasByPadstack: [...viaCounts].map(([padstack, count]) => ({ padstack, count })),
    totalLength: clean(layers.reduce((sum, l) => sum + l.trackLength, 0)),
  };
  if (!budget) return result;
  // the cut is in document order: whole tracks, then whole pours, within the point budget
  const within = <T extends Track | Pour>(
    list: readonly T[],
    closed: boolean
  ): Array<T | WithoutPoints<T>> => {
    const kept: Array<T | WithoutPoints<T>> = [];
    for (const item of list) {
      const size =
        item.points.length +
        ("voids" in item ? (item.voids ?? []).reduce((n, v) => n + v.length, 0) : 0);
      if (size > MAX_POINTS) {
        // more points than any answer holds: stated without them, and the list goes on
        kept.push(withoutPoints(item, closed));
        continue;
      }
      if (size > budget.points) break;
      budget.points -= size;
      kept.push(item);
    }
    return kept;
  };
  const keptTracks = within(tracks, false);
  const keptPours = keptTracks.length === tracks.length ? within(pours, true) : [];
  const keptVias = cut(vias, budget.vias);
  budget.vias -= keptVias.rows.length;
  result.copper = {
    ...(keptTracks.length ? { tracks: keptTracks } : {}),
    ...(keptVias.rows.length ? { vias: keptVias.rows } : {}),
    ...(keptPours.length ? { pours: keptPours } : {}),
  };
  if (keptTracks.length < tracks.length || keptPours.length < pours.length || keptVias.truncated)
    result.truncated = true;
  return result;
};

const queryBrdNet = async (
  filePath: string,
  files: FileReader,
  regex: RegExp,
  pattern: string,
  detail: Detail,
  { maxResults, offset }: PageOptions
): Promise<BoardNetsResult | ErrorResult> => {
  const loaded = await loadBoard(filePath, files);
  if (typeof loaded === "string") return { error: loaded };
  const { board } = loaded;
  const named = Object.keys(board.nets);
  const matched = named.filter((name) => regex.test(name));
  if (matched.length > 1 && matched.length === named.length) {
    return {
      error: `Pattern '${pattern}' matches all ${named.length} nets of the board. Use a more specific pattern; get_board_overview gives the net count.`,
    };
  }
  // nets in the document's order
  const budget = detail === "full" ? { points: MAX_POINTS, vias: MAX_VIAS } : undefined;
  const matches: BoardNetMatch[] = [];
  for (const net of matched.slice(offset, offset + maxResults)) {
    const match = netMatch(board, net, budget);
    // a page ends before a net the answer's budget cannot hold; a page's first net is cut instead
    if (match.truncated && matches.length) break;
    matches.push(match);
  }
  const page = pageEntries(matched, "matches", Math.max(matches.length, 1), offset);
  return {
    pattern,
    matchCount: matched.length,
    matches,
    ...(page.note ? { notes: [page.note] } : {}),
    ...(page.next_offset !== undefined ? { next_offset: page.next_offset } : {}),
  };
};

export const queryNet = async (
  board: string,
  pattern: string,
  detail: Detail,
  page: PageOptions,
  context: ServiceContext
): Promise<BoardNetsResult | ErrorResult> => {
  const validation = validatePattern(pattern);
  if ("error" in validation) return validation;
  const { regex } = validation;
  const filePath = resolvePath(board, context.root);
  const pending = pcbDocNotYetRead(filePath, "Nets and routing");
  if (pending) return pending;
  return queryBrdNet(filePath, readOnce(context.parser.files), regex, pattern, detail, page);
};
