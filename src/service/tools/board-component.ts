/**
 * query_board_component: one component's placement, package, nets and pads.
 */

import { readOnce, type FileReader } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import { loadBoard, pcbDocNotYetRead } from "../../boards/load.js";
import type { BoardComponent } from "../../boards/universal-board.js";
import { cut, netsByPin, placedPads, type PlacedPad } from "../../boards/view.js";
import type { Detail } from "../../boards/detail.js";
import type { ServiceContext } from "../context.js";

const byPin = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** What query_board_component returns for a board read as a Universal Board document. */
export interface BoardComponentResult extends BoardComponent {
  refdes: string;
  /** The nets the component is on, each with its pins there. */
  nets: Record<string, string[]>;
  padCount: number;
  /** The names of the padstacks its pads use. */
  padstackNames: string[];
  /** `detail: "full"`: each pad where the component puts it on the board. */
  pads?: PlacedPad[];
  truncated?: true;
}

const MAX_PADS = 300;

const queryBrdComponent = async (
  filePath: string,
  files: FileReader,
  refdes: string,
  detail: Detail
): Promise<BoardComponentResult | ErrorResult> => {
  const loaded = await loadBoard(filePath, files);
  if (typeof loaded === "string") return { error: loaded };
  const { board } = loaded;
  if (!Object.hasOwn(board.components, refdes)) return { error: `Component '${refdes}' not found` };

  const nets: Record<string, string[]> = {};
  for (const [net, members] of Object.entries(board.nets))
    if (Object.hasOwn(members, refdes)) nets[net] = [...members[refdes]].sort(byPin);
  const pads = placedPads(board, refdes, netsByPin(board));
  const capped = cut(pads, MAX_PADS);
  return {
    refdes,
    ...board.components[refdes],
    nets,
    padCount: pads.length,
    padstackNames: [...new Set(pads.map((p) => p.padstack))].sort(),
    ...(detail === "full" ? { pads: capped.rows } : {}),
    ...(detail === "full" && capped.truncated ? { truncated: true as const } : {}),
  };
};

export const queryComponent = async (
  board: string,
  refdes: string,
  detail: Detail,
  context: ServiceContext
): Promise<BoardComponentResult | ErrorResult> => {
  if (!refdes || refdes.length > 200) {
    return { error: "refdes must be 1-200 characters" };
  }
  const filePath = resolvePath(board, context.root);
  const pending = pcbDocNotYetRead(filePath, "Components and pads");
  if (pending) return pending;
  return queryBrdComponent(filePath, readOnce(context.parser.files), refdes, detail);
};
