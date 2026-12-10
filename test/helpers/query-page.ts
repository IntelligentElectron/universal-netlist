/**
 * Read a whole schematic page through `query_page`, one answer at a time, and
 * check the paging on the way: the answers follow each other by `next_offset`,
 * none goes past the character budget by more than its own largest item, and
 * their lists put together are the page's lists, each item once and in order.
 */

import { expect } from "vitest";
import { callTool, PAGE_CHARS } from "../../src/tools/index.js";
import { getPage } from "../../src/service/tools/pages.js";
import { serviceContextFromEnvironment, type ServiceContext } from "../../src/service/context.js";
import type { PageView } from "../../src/pages/page-view.js";

export const PAGE_LISTS = [
  "parts",
  "blocks",
  "wires",
  "net_labels",
  "ports",
  "globals",
  "off_page_connectors",
  "bus_entries",
  "text_notes",
  "erc_markers",
] as const;

type Answer = Record<string, unknown> & { next_offset?: number; error?: string };

/** The page whole, put together from its `query_page` answers; an error answer as it came. */
export const wholePage = async (
  args: { schematic: string; page: string; max_results?: number },
  context: ServiceContext = serviceContextFromEnvironment()
): Promise<PageView & { answers: number; error?: string }> => {
  const lists: Record<string, unknown[]> = {};
  let first: Answer | undefined;
  let offset: number | undefined = 0;
  let answers = 0;
  while (offset !== undefined) {
    const answer = (await callTool("query_page", { ...args, offset }, context)) as Answer;
    if (answer.error) return answer as unknown as PageView & { answers: number; error: string };
    first ??= answer;
    answers++;
    let shown = 0;
    let largest = 0;
    for (const list of PAGE_LISTS) {
      const items = (answer[list] ?? []) as unknown[];
      shown += items.length;
      // an item as it sits in the answer: four spaces before each line, a comma and newline after
      for (const item of items)
        largest = Math.max(
          largest,
          JSON.stringify(item, null, 2).replace(/\n/g, "\n    ").length + 6
        );
      lists[list] = [...(lists[list] ?? []), ...items];
    }
    // only a page with no items answers with none, and whole
    if (shown === 0) expect([offset, answer.next_offset]).toEqual([0, undefined]);
    expect(JSON.stringify(answer, null, 2).length, `offset ${offset}`).toBeLessThanOrEqual(
      PAGE_CHARS + largest
    );
    if (answer.next_offset !== undefined) expect(answer.next_offset).toBe(offset + shown);
    offset = answer.next_offset;
  }
  const whole = await getPage(args.schematic, args.page, context);
  if (!("error" in whole))
    for (const list of PAGE_LISTS)
      expect(lists[list], list).toEqual((whole as unknown as Record<string, unknown>)[list] ?? []);
  const { notes: _notes, next_offset: _next, ...rest } = first!;
  return { ...(rest as unknown as PageView), ...lists, answers };
};
