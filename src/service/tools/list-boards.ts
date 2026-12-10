/**
 * list_boards: the board files under a directory, as list_schematics finds
 * schematic designs.
 */

import { discoverBoards } from "../../boards/discovery.js";
import type { ListBoardsResult } from "../../boards/types.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import type { ServiceContext } from "../context.js";
import { pageEntries } from "../pagination.js";
import { parseRegexPattern } from "../regex-helpers.js";
import { searchFailure } from "../../file-errors.js";
import { searchBoundedReader, searchCutNote } from "../../parsers/context.js";

export interface ListBoardsOptions {
  searchPath?: string;
  pattern?: string;
  maxDepth?: number;
  maxResults: number;
  offset?: number;
  /** How long the walk may take; the default is `SEARCH_SECONDS`. */
  searchSeconds?: number;
}

/** List the board files in a directory whose name matches `pattern`. */
export const listBoards = async (
  options: ListBoardsOptions,
  context: ServiceContext
): Promise<ListBoardsResult | ErrorResult> => {
  const { searchPath, pattern = ".*", maxDepth, maxResults, offset = 0 } = options;
  // A blank path reaches the working directory, as list_schematics treats it.
  const resolvedPath = resolvePath(searchPath?.trim() ? searchPath : ".", context.root);

  const parsed = parseRegexPattern(pattern);
  if ("error" in parsed) return parsed;

  const bounded = searchBoundedReader(context.parser.files, options.searchSeconds);
  let boards;
  try {
    boards = await discoverBoards(bounded.files, resolvedPath, maxDepth);
  } catch (error) {
    return { error: searchFailure(error, resolvedPath) };
  }

  const matched = boards.filter((board) => parsed.regex.test(board.name));
  const page = pageEntries(matched, "boards", maxResults, offset);
  return {
    root: resolvedPath,
    boards: page.items.map(({ name, path, format }) => ({ name, path, format })),
    ...(page.note || bounded.cut()
      ? {
          notes: [
            ...(bounded.cut() ? [searchCutNote("boards")] : []),
            ...(page.note ? [page.note] : []),
          ],
        }
      : {}),
    ...(page.next_offset !== undefined ? { nextOffset: page.next_offset } : {}),
  };
};
