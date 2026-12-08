/**
 * The `<Spec>` entries of an IPC-2581 document, as constraint objects.
 *
 * A `<Spec name>` holds specification elements (General, Dielectric, Conductor,
 * Impedance, Technology, Tool, Temperature, Backdrill, Compliance, V_Cut,
 * Thieving, EdgeChamfer), each with a required `type`, an optional `comment`,
 * and `<Property>` children carrying `value` with its `unit`, or `text`, and
 * optional tolerances (IPC-2581B schema, SpecType and PropertyType). Elements
 * that reference a Spec do so with `<SpecRef id>`.
 */

import type { ConstraintObject } from "../types.js";

const attrOf = (tag: string, name: string): string | undefined =>
  tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`))?.[1];

/** One `<Property>` as text: its `text`, or its `value` and `unit`, with any tolerance. */
const propertyText = (tag: string): string | undefined => {
  const text = attrOf(tag, "text");
  const value = attrOf(tag, "value");
  const unit = attrOf(tag, "unit");
  const base = text ?? (value !== undefined ? `${value}${unit ? ` ${unit}` : ""}` : undefined);
  if (base === undefined) return undefined;
  const plus = attrOf(tag, "tolPlus");
  const minus = attrOf(tag, "tolMinus");
  const percent = attrOf(tag, "tolPercent") === "true" ? "%" : "";
  return plus !== undefined || minus !== undefined
    ? `${base} (+${plus ?? "0"}${percent}/-${minus ?? "0"}${percent})`
    : base;
};

/** Elements that can hold a `<SpecRef>`, with the attribute that names them. */
const REFERRERS: Record<string, string> = {
  StackupLayer: "layerOrGroupRef",
  StackupGroup: "name",
  Stackup: "name",
  Layer: "name",
};

/**
 * Every `<Spec>` of the document, in file order: its specification elements as
 * attributes named `<Element>.<type>` (`<Element>.<comment>` for type OTHER),
 * and the layers, stackups and stackup layers that reference it as members.
 */
export const readIpcSpecs = (text: string): ConstraintObject[] => {
  const members = new Map<string, Array<{ kind: string; name: string }>>();
  const opener = new RegExp(`<(${Object.keys(REFERRERS).join("|")})\\b([^>]*?)(/?)>`, "g");
  for (let m = opener.exec(text); m; m = opener.exec(text)) {
    if (m[3] === "/") continue;
    const [, element, head] = m;
    const end = text.indexOf(`</${element}>`, opener.lastIndex);
    if (end === -1) continue;
    // only the element's own SpecRefs: stop at a nested referrer
    const body = text.slice(opener.lastIndex, end).split(/<(?:StackupLayer|StackupGroup)\b/)[0];
    const name = attrOf(head, REFERRERS[element]);
    if (!name) continue;
    for (const ref of body.matchAll(/<SpecRef\b[^>]*>/g)) {
      const id = attrOf(ref[0], "id");
      if (!id) continue;
      const list = members.get(id) ?? members.set(id, []).get(id)!;
      const kind = element === "StackupLayer" ? "Layer" : element;
      if (!list.some((x) => x.kind === kind && x.name === name)) list.push({ kind, name });
    }
  }

  const objects: ConstraintObject[] = [];
  for (const spec of text.matchAll(/<Spec\b([^>]*)>(.*?)<\/Spec>/gs)) {
    const name = attrOf(spec[1], "name");
    if (!name) continue;
    const attributes: ConstraintObject["attributes"] = {};
    for (const el of spec[2].matchAll(/<(\w+)\b([^>]*?)(?:\/>|>(.*?)<\/\1>)/gs)) {
      const [, element, head, inner = ""] = el;
      const type = attrOf(head, "type");
      if (!type) continue; // Xform, Location, Outline
      const key = `${element}.${(type === "OTHER" && attrOf(head, "comment")) || type}`;
      const values = [...inner.matchAll(/<Property\b[^>]*>/g)]
        .map((p) => propertyText(p[0]))
        .filter((v): v is string => v !== undefined);
      const value = values.join("; ");
      // the same element and type twice in one Spec: keep both values
      attributes[key] = { value: attributes[key] ? `${attributes[key].value}; ${value}` : value };
    }
    objects.push({ name, attributes, references: [], members: members.get(name) ?? [] });
  }
  return objects;
};
