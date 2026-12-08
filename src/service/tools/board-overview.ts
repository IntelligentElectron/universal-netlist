/**
 * get_board_overview: a board's file metadata, layers, outline, and component
 * and net counts.
 */

import { readOnce, type FileReader } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { loadBoard, type LoadedDocument } from "../../boards/load.js";
import { joinBounds, type Bounds } from "../../boards/measure.js";
import { clean } from "../../boards/placement.js";
import type {
  BoardLayer,
  UniversalBoard,
  UniversalBoardOrigin,
} from "../../boards/universal-board.js";
import { figureBounds, isBottom, pointCount, type Figure } from "../../boards/view.js";
import type { ServiceContext } from "../context.js";

/** What get_board_overview returns for a board read as a Universal Board document. */
export interface BoardOverview {
  /** Where the board came from: the document's `metadata.origin`. */
  origin: UniversalBoardOrigin;
  /** The box around the board outline; absent when the board draws none. */
  size?: Bounds & { width: number; height: number };
  componentCount: number;
  netCount: number;
  /** The document's layer list, each with the number of figures on it: tracks, pours and drawings. */
  layers: Array<BoardLayer & { items?: number }>;
  /** The lines and areas on the layers of type `outline`, each with its layer. */
  outline: Array<Figure & { layer: string }>;
  /** How many figures the outline layers hold; `outline` lists the first of them when cut. */
  outlineCount: number;
  truncated?: true;
  /** What the answer leaves out, when the file is read in part. */
  notes?: string[];
}

const PARTIAL_NOTE =
  "Only the layer list, the outline and the component and net counts are read from this file; what the layers hold is not read yet.";

const MAX_OUTLINE_ITEMS = 50;
const MAX_OUTLINE_POINTS = 1000;

/** The number of figures on each layer: copper, board drawings, and each component's footprint drawings. */
export const itemsByLayer = (board: UniversalBoard): Map<string, number> => {
  const counts = new Map<string, number>();
  const add = (layer: string, n = 1) => counts.set(layer, (counts.get(layer) ?? 0) + n);
  for (const copper of Object.values(board.copper ?? {})) {
    for (const track of copper.tracks ?? []) add(track.layer);
    for (const pour of copper.pours ?? []) add(pour.layer);
  }
  for (const [layer, figures] of Object.entries(board.drawings ?? {})) add(layer, figures.length);
  const opposite = new Map(board.layers.map((l) => [l.name, l.opposite]));
  for (const component of Object.values(board.components)) {
    const drawn = board.footprints?.[component.footprint]?.drawings ?? {};
    const mirrored = isBottom(board, component.layer);
    for (const [layer, figures] of Object.entries(drawn))
      add(mirrored ? (opposite.get(layer) ?? layer) : layer, figures.length);
  }
  return counts;
};

const overviewOf = ({ board, origin, partial }: LoadedDocument): BoardOverview => {
  const items = itemsByLayer(board);
  const outlineLayers = board.layers.filter((l) => l.type === "outline").map((l) => l.name);
  const all = outlineLayers.flatMap((layer) =>
    (board.drawings?.[layer] ?? []).map((figure) => ({ ...figure, layer }))
  );
  const box = all.map(figureBounds).reduce(joinBounds, undefined);
  // the cut is in document order: whole figures, up to the item and point budgets
  const outline: BoardOverview["outline"] = [];
  let points = 0;
  for (const figure of all) {
    if (outline.length >= MAX_OUTLINE_ITEMS || points + pointCount(figure) > MAX_OUTLINE_POINTS)
      break;
    points += pointCount(figure);
    outline.push(figure);
  }
  return {
    origin,
    ...(box
      ? { size: { width: clean(box.maxX - box.minX), height: clean(box.maxY - box.minY), ...box } }
      : {}),
    componentCount: partial?.componentCount ?? Object.keys(board.components).length,
    netCount: Object.keys(board.nets).length,
    // a layer whose contents were not read states no count: a zero would say it is empty
    layers: board.layers.map((layer) =>
      partial ? layer : { ...layer, items: items.get(layer.name) ?? 0 }
    ),
    outline,
    outlineCount: all.length,
    ...(outline.length < all.length ? { truncated: true as const } : {}),
    ...(partial ? { notes: [PARTIAL_NOTE] } : {}),
  };
};

const getBrdOverview = async (
  filePath: string,
  files: FileReader
): Promise<BoardOverview | ErrorResult> => {
  const loaded = await loadBoard(filePath, files);
  return typeof loaded === "string" ? { error: loaded } : overviewOf(loaded);
};

export const getDesignOverview = async (
  board: string,
  context: ServiceContext
): Promise<BoardOverview | ErrorResult> => {
  const filePath = resolvePath(board, context.root);
  return getBrdOverview(filePath, readOnce(context.parser.files));
};
