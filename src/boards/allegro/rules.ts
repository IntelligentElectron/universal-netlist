/**
 * The design rules of an Allegro board as the `rules` key of a Universal Board
 * (docs/schemas/universal-board.md, "rules"; docs/cadence-brd-format.md, 24.7).
 *
 * A constraint set is resolved onto the objects that use it, then the object's own
 * values override it. The set's name is not kept.
 */

import { clean } from "../placement.js";
import type { ConstraintObject } from "../types.js";
import type { BoardRules, BoardRuleValues } from "../universal-board.js";

/** What the board's constraint database holds that `rules` cannot state. */
export interface BrdRulesLeftOut {
  /** Constraint regions: rules that apply inside an area of the board. */
  areaRules: number;
  /** Values under a code the reader has no name for. */
  unnamedValues: number;
  /** References to a spacing constraint set, whose values the reader does not decode. */
  spacingSetReferences: number;
}

type Values = BoardRuleValues;
type Attributes = ConstraintObject["attributes"];

/** A length the constraint reader printed in millimetres, four decimals; one per copper layer when `:`-separated. */
const MILLIMETRES = /^-?\d+\.\d{4}(:-?\d+\.\d{4})*$/;

const LENGTH_RULES: Record<string, "minTrackWidth" | "maxTrackWidth" | "diffPairGap"> = {
  MIN_LINE_WIDTH: "minTrackWidth",
  MAX_LINE_WIDTH: "maxTrackWidth",
  DIFFP_PRIMARY_GAP: "diffPairGap",
};

/** The net names a `P`/`N` style marker tells apart, positive first; undefined when the names do not say. */
export const byPolarity = (a: string, b: string): [string, string] | undefined => {
  if (a.length !== b.length) return undefined;
  const differ = [...a].flatMap((ch, k) => (ch === b[k] ? [] : [k]));
  if (differ.length !== 1) return undefined;
  const pair = (a[differ[0]] + b[differ[0]]).toUpperCase();
  if (pair === "PN" || pair === "+-" || pair === "PM") return [a, b];
  if (pair === "NP" || pair === "-+" || pair === "MP") return [b, a];
  return undefined;
};

export const brdRules = (
  constraints: Record<string, ConstraintObject[]>,
  /** The board's conductor list in order: its copper layers, and the dielectrics it lists among them. */
  conductors: ReadonlyArray<{ name: string; copper: boolean }>
): { rules?: BoardRules; leftOut: BrdRulesLeftOut } => {
  const leftOut: BrdRulesLeftOut = {
    areaRules: constraints.BrdRegion?.length ?? 0,
    unnamedValues: 0,
    spacingSetReferences: 0,
  };
  const sets = (kind: string) => new Map((constraints[kind] ?? []).map((o) => [o.name, o]));
  const physical = sets("BrdPhysicalCSet");
  const electrical = sets("BrdElectricalCSet");

  const copper = conductors.filter((l) => l.copper);
  // Micrometres: one number, or a map by copper layer where the layers differ; 0 is "not set".
  // A list holds one value per entry of the conductor list, or one per copper layer;
  // `null` is a list of any other length, which names no layers.
  const lengths = (text: string): Values["minTrackWidth"] | null => {
    const each = text.split(":").map((v) => clean(Number(v) * 1000));
    const layers =
      each.length === 1
        ? [{ name: "", copper: true }]
        : each.length === conductors.length
          ? conductors
          : each.length === copper.length
            ? copper
            : undefined;
    if (!layers) return null;
    const stated = layers.flatMap((l, k) => (l.copper ? [[l.name, each[k]] as const] : []));
    if (stated.every(([, v]) => v === stated[0][1])) return stated[0][1] || undefined;
    const byLayer = Object.fromEntries(stated.filter(([, v]) => v));
    return Object.keys(byLayer).length ? byLayer : undefined;
  };

  const apply = (into: Values, attributes: Attributes, count: boolean): void => {
    for (const [key, { value }] of Object.entries(attributes)) {
      const set = (name: string, text: string) =>
        (into.properties = { ...into.properties, [name]: text });
      if (key.startsWith("FIELD_0x")) {
        if (count) leftOut.unnamedValues++;
      } else if (key === "PHYSICAL_CONSTRAINT_SET" || key === "ELECTRICAL_CONSTRAINT_SET") {
        // resolved by `resolve`
      } else if (key.endsWith("CONSTRAINT_SET")) {
        if (count) leftOut.spacingSetReferences++;
        set(key, value);
      } else if (key in LENGTH_RULES && MILLIMETRES.test(value)) {
        const rule = LENGTH_RULES[key];
        const read = lengths(value);
        if (read === null) set(key, value);
        else if (read !== undefined) into[rule] = read;
      } else if (key === "VIA_LIST") {
        into.viaPadstacks = value.split(":").filter(Boolean);
      } else if (key === "IMPEDANCE_RULE") {
        // "ALL:ALL:85 Ohm:10 %": the target on every layer, and its tolerance in percent
        const ohms = /^ALL:ALL:(\d+(?:\.\d+)?) Ohm:/i.exec(value);
        if (ohms) into.impedance = Number(ohms[1]);
        set(key, value);
      } else if (value !== "") {
        set(
          key,
          MILLIMETRES.test(value)
            ? value
                .split(":")
                .map((v) => `${v} mm`)
                .join(":")
            : value
        );
      }
    }
  };

  /** An object's rule values: its electrical set, its physical set, then what it sets itself. */
  const resolve = (object: ConstraintObject): Values => {
    const values: Values = {};
    const ecs = electrical.get(object.attributes.ELECTRICAL_CONSTRAINT_SET?.value);
    const pcs = physical.get(object.attributes.PHYSICAL_CONSTRAINT_SET?.value);
    if (ecs) apply(values, ecs.attributes, false);
    if (pcs) apply(values, pcs.attributes, false);
    apply(values, object.attributes, true);
    return values;
  };
  const any = (values: Values) => Object.keys(values).length > 0;
  /** `values` over `under`, property by property. */
  const over = (under: Values | undefined, values: Values): Values => ({
    ...under,
    ...values,
    ...(under?.properties || values.properties
      ? { properties: { ...under?.properties, ...values.properties } }
      : {}),
  });

  // an Xnet or a bus is listed as its nets
  const xnets = new Map(
    (constraints.BrdXnet ?? []).map((x) => [x.name, x.members.map((m) => m.name)])
  );
  const netsOf = (members: ConstraintObject["members"]): string[] =>
    members.flatMap((m) => (m.kind === "Xnet" ? (xnets.get(m.name) ?? [m.name]) : [m.name]));

  const rules: BoardRules = {};
  for (const set of [...electrical.values(), ...physical.values()]) {
    // a set's own unnamed values are counted once, here
    leftOut.unnamedValues += Object.keys(set.attributes).filter((k) =>
      k.startsWith("FIELD_0x")
    ).length;
  }
  const defaults = physical.get("DEFAULT");
  if (defaults) {
    const values: Values = {};
    apply(values, defaults.attributes, false);
    if (any(values)) rules.defaults = values;
  }

  const nets: NonNullable<BoardRules["nets"]> = {};
  // widest first, so a net's own values override its bus's and its Xnet's
  for (const group of [...(constraints.BrdBus ?? []), ...(constraints.BrdXnet ?? [])]) {
    const values = resolve(group);
    if (!any(values)) continue;
    for (const net of netsOf(group.members)) nets[net] = over(nets[net], values);
  }
  for (const net of constraints.BrdNet ?? []) {
    const values = resolve(net);
    if (any(values)) nets[net.name] = over(nets[net.name], values);
  }
  if (Object.keys(nets).length) rules.nets = nets;

  for (const netClass of constraints.BrdNetClass ?? []) {
    (rules.netClasses ??= {})[netClass.name] = {
      nets: netsOf(netClass.members),
      ...resolve(netClass),
    };
  }
  for (const group of constraints.BrdMatchGroup ?? []) {
    (rules.matchGroups ??= {})[group.name] = { nets: netsOf(group.members), ...resolve(group) };
  }
  for (const pair of constraints.BrdDiffPair ?? []) {
    if (pair.members.length !== 2) continue;
    const [first, second] = pair.members;
    // the file orders the two members either way round; the names say which is which where they can
    const named = byPolarity(first.name, second.name);
    const [positive, negative] = named
      ? named[0] === first.name
        ? [first, second]
        : [second, first]
      : [first, second];
    const side = (member: (typeof pair.members)[number]) => {
      const names = netsOf([member]);
      return names.length === 1 ? names[0] : names;
    };
    (rules.diffPairs ??= {})[pair.name] = {
      positive: side(positive),
      negative: side(negative),
      ...resolve(pair),
    };
  }
  return { ...(Object.keys(rules).length ? { rules } : {}), leftOut };
};
