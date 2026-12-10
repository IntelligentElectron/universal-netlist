import {
  isErrorResult,
  type ComponentNote,
  type ErrorResult,
  type NetNameWarning,
} from "../types.js";

/** The fields a paged result adds, and the notes it trims to the page. */
export interface Paged {
  notes?: string[];
  next_offset?: number;
  component_notes?: ComponentNote[];
  net_name_warnings?: NetNameWarning[];
}

/**
 * `maxResults` items from `offset`, with a note saying which entries of `field`
 * they are and the offset of the next page. A list that fits whole is returned
 * as it is.
 */
export const pageEntries = <T>(
  items: T[],
  field: string,
  maxResults: number,
  offset: number
): { items: T[]; note?: string; next_offset?: number } => {
  const total = items.length;
  if (offset === 0 && total <= maxResults) return { items };

  const page = items.slice(offset, offset + maxResults);
  const end = offset + page.length;
  const note =
    page.length === 0
      ? `${field} has ${total} ${total === 1 ? "entry" : "entries"}, and offset ${offset} is past the last.`
      : `${field} shows entries ${offset + 1}-${end} of ${total}.` +
        (end < total ? ` Pass offset=${end} for the next page.` : "");
  return { items: page, note, ...(end < total && { next_offset: end }) };
};

/** Page the list a result carries in `field`. */
export const pageField = <R extends Paged, K extends keyof R & string>(
  result: R | ErrorResult,
  field: K,
  maxResults: number,
  offset: number
): R | ErrorResult => {
  if (isErrorResult(result)) return result;
  const page = pageEntries(result[field] as unknown[], field, maxResults, offset);
  return withPage(result, field, page.items as R[K], page);
};

/**
 * Page items that sit in groups, counting across the groups in order. Each
 * group comes back with its items on this page; a group with none is left out.
 */
export const pageGroups = <G, T>(
  groups: (readonly [G, T[]])[],
  field: string,
  maxResults: number,
  offset: number
): { groups: [G, T[]][]; note?: string; next_offset?: number } => {
  const entries = groups.flatMap(([group, items]) => items.map((item) => [group, item] as const));
  const page = pageEntries(entries, field, maxResults, offset);
  if (page.note === undefined) return { groups: groups.map(([g, items]) => [g, items]) };
  const paged = new Map<G, T[]>();
  for (const [group, item] of page.items) paged.set(group, [...(paged.get(group) ?? []), item]);
  return { ...page, groups: [...paged] };
};

/** Page a result whose `results` group lists by design, counting across all of them. */
export const pageResults = <T, R extends Paged & { results: Record<string, T[]> }>(
  result: R | ErrorResult,
  maxResults: number,
  offset: number
): R | ErrorResult => {
  if (isErrorResult(result)) return result;
  const page = pageGroups(Object.entries(result.results), "results", maxResults, offset);
  if (page.note === undefined) return result;
  return withPage(result, "results", Object.fromEntries(page.groups) as R["results"], page);
};

/**
 * Page a query_component result's pins. A refdes several parts share pages
 * their pins together, part by part.
 */
export const pagePins = <
  R extends Paged & {
    pins?: Record<string, unknown>;
    components?: { pins: Record<string, unknown> }[];
  },
>(
  result: R | ErrorResult,
  maxResults: number,
  offset: number
): R | ErrorResult => {
  if (isErrorResult(result)) return result;
  const parts = result.components ?? [result as { pins: Record<string, unknown> }];
  const page = pageGroups(
    parts.map((part) => [part, Object.entries(part.pins)] as const),
    "pins",
    maxResults,
    offset
  );
  if (page.note === undefined) return result;
  const paged = page.groups.map(([part, pins]) => ({ ...part, pins: Object.fromEntries(pins) }));
  return result.components
    ? withPage(result, "components", paged as R["components"], page)
    : withPage(result, "pins", paged[0]?.pins ?? {}, page);
};

/** The characters an item adds to a list of a result printed as indented JSON. */
const printedSize = (item: unknown): number =>
  // four spaces before each of its lines, and the comma and newline after it
  JSON.stringify(item, null, 2).replace(/\n/g, "\n    ").length + 6;

/** Room kept in a character budget for the page's note. */
const NOTE_ROOM = 500;

/**
 * Page the lists a result carries in `fields`, counting their items across the
 * lists in that order. A page ends at `maxResults` items or before the item
 * that would take the answer, printed as indented JSON, past `maxChars`,
 * whichever comes first; it always holds at least one item. A result whose
 * lists fit whole is returned as it is; otherwise each list keeps its items on
 * this page (an empty list when it has none here), and a note gives every
 * list's true count.
 */
export const pageLists = <R extends object>(
  result: R | ErrorResult,
  fields: readonly (keyof R & string)[],
  maxResults: number,
  offset: number,
  maxChars = Infinity
): (R & Paged) | ErrorResult => {
  if (isErrorResult(result)) return result;
  const lists = fields.map((field) => [field, (result[field] ?? []) as unknown[]] as const);
  const items = lists.flatMap(([, list]) => list);
  const fits = (answer: unknown) => JSON.stringify(answer, null, 2).length <= maxChars;
  if (offset === 0 && items.length <= maxResults && fits(result)) return result;
  let room =
    maxChars -
    NOTE_ROOM -
    JSON.stringify({ ...result, ...Object.fromEntries(fields.map((f) => [f, []])) }, null, 2)
      .length;
  let count = 0;
  for (const item of items.slice(offset, offset + maxResults)) {
    room -= printedSize(item);
    if (room < 0 && count > 0) break;
    count++;
  }
  const page = pageGroups([...lists], "items", Math.max(count, 1), offset);
  if (page.note === undefined) return result;
  const shown = new Map(page.groups);
  const total = lists.reduce((sum, [, items]) => sum + items.length, 0);
  const counts = lists
    .filter(([, items]) => items.length > 0)
    .map(([field, items]) => `${items.length} ${field}`)
    .join(", ");
  const end = offset + page.groups.reduce((sum, [, items]) => sum + items.length, 0);
  const note =
    end === offset
      ? `The page holds ${total} items (${counts}), and offset ${offset} is past the last.`
      : `The page holds ${total} items (${counts}), counted in that order; this answer shows items ${offset + 1}-${end}.` +
        (page.next_offset !== undefined ? ` Pass offset=${end} for the next page.` : "");
  return {
    ...result,
    ...Object.fromEntries(fields.map((field) => [field, shown.get(field) ?? []])),
    notes: [...((result as Paged).notes ?? []), note],
    ...(page.next_offset !== undefined && { next_offset: page.next_offset }),
  };
};

/** Every string in a value, at any depth. */
const stringsIn = (value: unknown, found = new Set<string>()): Set<string> => {
  if (typeof value === "string") found.add(value);
  else if (Array.isArray(value)) for (const v of value) stringsIn(v, found);
  else if (value && typeof value === "object")
    for (const v of Object.values(value)) stringsIn(v, found);
  return found;
};

/** A page, with the component notes and net name warnings cut to the parts and nets it shows. */
const withPage = <R extends Paged, K extends keyof R>(
  result: R,
  field: K,
  items: R[K],
  page: { note?: string; next_offset?: number }
): R => {
  if (page.note === undefined) return result;
  const { component_notes: _c, net_name_warnings: _w, ...rest } = result;
  const shown = stringsIn({ ...rest, [field]: items });
  const componentNotes = result.component_notes
    ?.map((n) => ({ ...n, refdes: n.refdes.filter((r) => shown.has(r)) }))
    .filter((n) => n.refdes.length > 0);
  const warnings = result.net_name_warnings?.filter((w) => shown.has(w.net));
  return {
    ...rest,
    [field]: items,
    ...(componentNotes?.length && { component_notes: componentNotes }),
    ...(warnings?.length && { net_name_warnings: warnings }),
    notes: [...(result.notes ?? []), page.note],
    ...(page.next_offset !== undefined && { next_offset: page.next_offset }),
  } as R;
};
