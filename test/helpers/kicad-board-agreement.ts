/**
 * A KiCad schematic compared with the board beside it. The `.kicad_pcb` carries the net of
 * every pad as KiCad's own netlister named it when the board was last updated from the
 * schematic, so it is an independent reference for the nets the schematic reader states.
 */

import { loadBoard } from "../../src/boards/load.js";
import { nodeFileReader } from "../../src/parsers/context.js";
import { resolveKicadArtifacts } from "../../src/parsers/kicad/discovery.js";
import { readKicadSchematicNetlist } from "../../src/parsers/kicad/schematic/index.js";

export interface BoardAgreement {
  /** Pins, as `refdes.pin`, that the schematic and the board both put on a net. */
  shared: number;
  /** Of those, the pins whose net carries the same name on both. */
  sameName: number;
  /** The others: `refdes.pin: schematic net / board net`. */
  differing: string[];
  /** Board nets whose shared pins the schematic puts on several nets, with those nets. */
  split: string[];
  /** Schematic nets whose shared pins the board puts on several nets, with those nets. */
  merged: string[];
}

const pinsByNet = (nets: Record<string, Record<string, string[]>>): Map<string, string> => {
  const byPin = new Map<string, string>();
  for (const [net, components] of Object.entries(nets))
    for (const [refdes, pins] of Object.entries(components))
      for (const pin of pins) byPin.set(`${refdes}.${pin}`, net);
  return byPin;
};

export const kicadBoardAgreement = async (
  project: string,
  board: string
): Promise<BoardAgreement> => {
  const { rootSchematic } = await resolveKicadArtifacts(project);
  if (!rootSchematic) throw new Error(`No root schematic beside ${project}`);
  const schematic = await readKicadSchematicNetlist(rootSchematic, nodeFileReader, project);
  const loaded = await loadBoard(board, nodeFileReader);
  if (typeof loaded === "string") throw new Error(loaded);
  const onSchematic = pinsByNet(schematic.nets as Record<string, Record<string, string[]>>);
  const onBoard = pinsByNet(loaded.board.nets);
  const differing: string[] = [];
  const across = (into: Map<string, Set<string>>, key: string, value: string) =>
    into.set(key, (into.get(key) ?? new Set()).add(value));
  const byBoardNet = new Map<string, Set<string>>();
  const bySchematicNet = new Map<string, Set<string>>();
  let shared = 0;
  for (const [pin, net] of onSchematic) {
    const boardNet = onBoard.get(pin);
    if (boardNet === undefined) continue;
    shared++;
    across(byBoardNet, boardNet, net);
    across(bySchematicNet, net, boardNet);
    if (boardNet !== net) differing.push(`${pin}: ${net} / ${boardNet}`);
  }
  const several = (groups: Map<string, Set<string>>) =>
    [...groups]
      .filter(([, others]) => others.size > 1)
      .map(([net, others]) => `${net}: ${[...others].sort().join(", ")}`)
      .sort();
  return {
    shared,
    sameName: shared - differing.length,
    differing: differing.sort(),
    split: several(byBoardNet),
    merged: several(bySchematicNet),
  };
};
