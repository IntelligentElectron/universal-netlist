/**
 * Board Inspector
 *
 * The raw records of an Allegro .brd or an Altium .PcbDoc, for developers
 * working on a board reader. No tool offers these to a client.
 *
 * Usage:
 *   node --import tsx scripts/board-inspect.ts <board> [--key K] [--type T] [--attachment A]
 *
 * With no option: every block type (.brd) or stream (.PcbDoc) with its count,
 * and the embedded files. --type lists the records of one type or stream,
 * --key reads one record (a .brd block key, or Stream#index such as Pads6#167),
 * --attachment reads an embedded file.
 */

import { serviceContextFromEnvironment } from "../src/service/context.js";
import { queryObject } from "./lib/board-inspect.js";

const [board, ...rest] = process.argv.slice(2);
const opts: Record<string, string> = {};
for (let i = 0; i < rest.length; i += 2) opts[rest[i].replace(/^--/, "")] = rest[i + 1];
if (!board || Object.keys(opts).some((k) => !["key", "type", "attachment"].includes(k))) {
  console.error(
    "Usage: node --import tsx scripts/board-inspect.ts <board> [--key K] [--type T] [--attachment A]"
  );
  process.exit(2);
}
console.log(
  JSON.stringify(await queryObject(board, opts, serviceContextFromEnvironment()), null, 2)
);
