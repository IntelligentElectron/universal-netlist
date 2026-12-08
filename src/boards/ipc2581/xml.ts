/**
 * A small XML element walker for IPC-2581 files. A file may be tens of megabytes, so no
 * whole tree is built: an element named in `items` is handed over with its subtree when
 * it closes and is then let go, and every other element is announced when it opens.
 */

export interface XmlElement {
  tag: string;
  attributes: Record<string, string>;
  children: XmlElement[];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** A numbered character, or the reference as written when no character has that number. */
const character = (name: string, whole: string): string => {
  const code =
    name[1].toLowerCase() === "x"
      ? Number.parseInt(name.slice(2), 16)
      : Number.parseInt(name.slice(1), 10);
  return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
};

const decode = (value: string): string =>
  value.includes("&")
    ? value.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) =>
        name[0] === "#" ? character(name, whole) : (ENTITIES[name] ?? whole)
      )
    : value;

const attributesOf = (source: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const m of source.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
    out[m[1]] = decode(m[2] ?? m[3]);
  return out;
};

/**
 * Walk a document. `item(element, ancestors)` gets each element named in `items` that is
 * not inside another one, whole; `open(element, ancestors)` gets every element outside an
 * item when it opens, without children.
 */
export const walkXml = (
  text: string,
  items: ReadonlySet<string>,
  item: (element: XmlElement, ancestors: readonly XmlElement[]) => void,
  open?: (element: XmlElement, ancestors: readonly XmlElement[]) => void
): void => {
  const tags =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  const stack: XmlElement[] = [];
  /** The index in `stack` of the item being collected, or -1. */
  let inside = -1;
  for (let m = tags.exec(text); m; m = tags.exec(text)) {
    if (m[2] === undefined) continue;
    if (m[1]) {
      const closed = stack.pop();
      if (closed && stack.length === inside) {
        inside = -1;
        item(closed, stack);
      }
      continue;
    }
    const element: XmlElement = { tag: m[2], attributes: attributesOf(m[3]), children: [] };
    if (inside >= 0) stack[stack.length - 1].children.push(element);
    else if (items.has(element.tag)) {
      if (m[4]) item(element, stack);
      else inside = stack.length;
    } else open?.(element, stack);
    if (!m[4]) stack.push(element);
  }
};
