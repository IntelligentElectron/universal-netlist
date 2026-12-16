/**
 * The design rules of a KiCad board (`docs/kicad-pcb-format.md` section 8): its net classes
 * with their members and values, its board constraints, and its custom rules. KiCad 6 on
 * keeps the classes and constraints in the project file beside the board (`.kicad_pro`) and
 * the custom rules in a third file (`.kicad_dru`); KiCad 4 and 5 keep classes and constraints
 * in the board itself.
 */
import {
  childByTag,
  childrenByTag,
  isList,
  parseSexpr,
  type SExpr,
} from "../../parsers/kicad/sexpr.js";
import { clean } from "../placement.js";
import type { BoardRuleValues, BoardRules } from "../universal-board.js";

type Node = SExpr[];
type RuleValue = NonNullable<BoardRuleValues["trackWidth"]>;
type RuleKey =
  | "trackWidth"
  | "minTrackWidth"
  | "maxTrackWidth"
  | "clearance"
  | "diffPairWidth"
  | "diffPairGap"
  | "minDiffPairGap"
  | "maxDiffPairGap"
  | "maxUncoupledLength"
  | "minLength"
  | "maxLength";

export interface KicadRulesContext {
  /** The board's net names. */
  readonly nets: readonly string[];
  /** The board's copper layers as the document names them, top to bottom. */
  readonly copper: readonly string[];
  /** The document's name for a layer a rule names, when it is a copper layer of the board. */
  readonly copperLayer: (named: string) => string | undefined;
  /** The padstacks of the board's vias with this pad diameter and hole, in micrometres. */
  readonly viaPadstacks: (diameter: number, drill: number) => string[];
}

export interface KicadRules {
  readonly rules: BoardRules | undefined;
  /** The board is of KiCad 6 on and no project file is beside it: classes and constraints are not read. */
  readonly noProject: boolean;
  /** A project file is beside the board and is not readable JSON: classes and constraints are not read. */
  readonly projectUnreadable: boolean;
  /** Custom rules stated whole in `defaults.properties`: a condition or constraint with no rule key. */
  readonly customRulesAsText: number;
  /** Custom rules read. */
  readonly customRules: number;
  /** Net classes a net is assigned to that the project does not define, stated with members and no values. */
  readonly undefinedClasses: string[];
}

const um = (mm: number): number => clean(mm * 1000) || 0;
const mmText = (mm: number): string => `${clean(mm)} mm`;

/** A net class's values under the project file's names, or the older board's. */
const CLASS_KEYS: [project: string, board: string, key: RuleKey][] = [
  ["clearance", "clearance", "clearance"],
  ["track_width", "trace_width", "trackWidth"],
  ["diff_pair_width", "diff_pair_width", "diffPairWidth"],
  ["diff_pair_gap", "diff_pair_gap", "diffPairGap"],
];
/** The class values with no rule key, under the column names of KiCad's net class table. */
const CLASS_PROPERTIES: [project: string, board: string, label: string][] = [
  ["via_diameter", "via_dia", "Via Size"],
  ["via_drill", "via_drill", "Via Hole"],
  ["microvia_diameter", "uvia_dia", "uVia Size"],
  ["microvia_drill", "uvia_drill", "uVia Hole"],
];
/** The board constraints with no rule key, under the labels of KiCad's Constraints page. */
const CONSTRAINTS: [project: string, board: string | undefined, label: string][] = [
  ["min_clearance", undefined, "Minimum clearance"],
  ["min_connection", undefined, "Minimum connection width"],
  ["min_via_annular_width", undefined, "Minimum annular width"],
  ["min_via_diameter", "via_min_size", "Minimum via diameter"],
  ["min_hole_clearance", undefined, "Copper to hole clearance"],
  ["min_copper_edge_clearance", undefined, "Copper to edge clearance"],
  ["min_through_hole_diameter", "via_min_drill", "Minimum through hole"],
  ["min_hole_to_hole", undefined, "Hole to hole clearance"],
  ["min_microvia_diameter", "uvia_min_size", "Minimum uVia diameter"],
  ["min_microvia_drill", "uvia_min_drill", "Minimum uVia hole"],
  ["min_silk_clearance", undefined, "Minimum item clearance"],
  ["min_text_height", undefined, "Minimum text height"],
  ["min_text_thickness", undefined, "Minimum text thickness"],
];

/** The rule key of a custom rule's constraint, by its kind and which of min, opt and max it gives. */
const CUSTOM: Record<string, Partial<Record<"min" | "opt" | "max", RuleKey>>> = {
  track_width: { min: "minTrackWidth", opt: "trackWidth", max: "maxTrackWidth" },
  clearance: { min: "clearance" },
  diff_pair_gap: { min: "minDiffPairGap", opt: "diffPairGap", max: "maxDiffPairGap" },
  diff_pair_uncoupled: { max: "maxUncoupledLength" },
  length: { min: "minLength", max: "maxLength" },
};

/** A length a custom rule writes, `0.13mm`, `5mil`, `0.2in` or `130um`, in micrometres. */
const ruleLength = (text: string): number | undefined => {
  const m = /^(-?[\d.]+)\s*(mm|mil|mils|in|um|µm)?$/.exec(text.trim());
  if (!m || !Number.isFinite(Number(m[1]))) return undefined;
  const scale = { mm: 1000, mil: 25.4, mils: 25.4, in: 25400, um: 1, µm: 1 }[m[2] ?? "mm"]!;
  return clean(Number(m[1]) * scale);
};

/**
 * The test of a class pattern. A pattern is read two ways and either may match the whole net
 * name: with `*` as any run of characters and `?` as any one, and as a regular expression.
 */
const matcher = (pattern: string): ((net: string) => boolean) => {
  const wildcard = new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".")}$`
  );
  let expression: RegExp | undefined;
  try {
    expression = new RegExp(`^(?:${pattern})$`);
  } catch {
    // a pattern that is no regular expression matches as a wildcard only
  }
  return (net) => wildcard.test(net) || !!expression?.test(net);
};

/** Each `(rule ...)` of a custom rules file as its own text, comments left out. */
const ruleTexts = (text: string): string[] => {
  const body = text.replace(/^\s*#.*$/gm, "");
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"' && body[i - 1] !== "\\") quoted = !quoted;
    if (quoted) continue;
    if (c === "(" && depth++ === 0) start = i;
    else if (c === ")" && --depth === 0 && /^\(\s*rule\b/.test(body.slice(start, start + 12)))
      out.push(body.slice(start, i + 1));
  }
  return out;
};

/** A condition without the parentheses that wrap the whole of it. */
const unwrapped = (text: string): string => {
  const out = text.trim();
  if (!out.startsWith("(") || !out.endsWith(")")) return out;
  let depth = 0;
  for (let k = 0; k < out.length - 1; k++) {
    depth += out[k] === "(" ? 1 : out[k] === ")" ? -1 : 0;
    if (depth === 0) return out;
  }
  return unwrapped(out.slice(1, -1));
};

export const readKicadRules = (
  root: Node,
  project: string | undefined,
  customRules: string | undefined,
  context: KicadRulesContext
): KicadRules => {
  const boardNets = new Set(context.nets);
  const defaults: BoardRuleValues = {};
  const netClasses: NonNullable<BoardRules["netClasses"]> = {};
  const netRules: NonNullable<BoardRules["nets"]> = {};
  const undefinedClasses: string[] = [];

  const property = (values: BoardRuleValues, label: string, text: string): void => {
    (values.properties ??= {})[label] = text;
  };
  /** One class's values, from a getter of its numbers in millimetres by column. */
  const classValues = (
    values: BoardRuleValues,
    get: (column: number) => (name: string) => unknown
  ) => {
    for (const [a, b, key] of CLASS_KEYS) {
      const v = get(0)(a) ?? get(1)(b);
      if (typeof v === "number") values[key] = um(v);
    }
    const size: Record<string, number> = {};
    for (const [a, b, label] of CLASS_PROPERTIES) {
      const v = get(0)(a) ?? get(1)(b);
      if (typeof v !== "number") continue;
      property(values, label, mmText(v));
      size[label] = um(v);
    }
    if (size["Via Size"] !== undefined && size["Via Hole"] !== undefined) {
      const stacks = context.viaPadstacks(size["Via Size"], size["Via Hole"]);
      if (stacks.length) values.viaPadstacks = stacks;
    }
  };
  const member = (name: string, net: string): void => {
    // an assignment to no name (`"/IN": ""`) is no class
    if (!name || name === "Default" || !boardNets.has(net)) return;
    if (!netClasses[name]) {
      netClasses[name] = { nets: [] };
      undefinedClasses.push(name);
    }
    if (!netClasses[name].nets.includes(net)) netClasses[name].nets.push(net);
  };

  // KiCad 4 and 5: the board's own classes and the limits of its `setup`
  const boardClasses = childrenByTag(root, "net_class");
  const setup = childByTag(root, "setup");
  const number = (node: Node | undefined): number | undefined => {
    const v = node?.[1];
    return typeof v === "string" && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined;
  };
  let settings: Record<string, unknown> | undefined;
  try {
    const parsed: unknown = project === undefined ? undefined : JSON.parse(project);
    // a project file is one JSON object
    settings =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : undefined;
  } catch {
    settings = undefined;
  }
  const object = (v: unknown): Record<string, unknown> =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

  if (boardClasses.length) {
    for (const cls of boardClasses) {
      const name = typeof cls[1] === "string" ? cls[1] : "";
      if (!name) continue;
      const values = name === "Default" ? defaults : (netClasses[name] ??= { nets: [] });
      classValues(
        values,
        (column) => (key) => (column === 1 ? number(childByTag(cls, key)) : undefined)
      );
      for (const net of childrenByTag(cls, "add_net"))
        if (typeof net[1] === "string") member(name, net[1]);
    }
    const least = number(childByTag(setup, "trace_min"));
    if (least !== undefined) defaults.minTrackWidth = um(least);
    for (const [, key, label] of CONSTRAINTS) {
      const v = key ? number(childByTag(setup, key)) : undefined;
      if (v !== undefined) property(defaults, label, mmText(v));
    }
  } else if (settings) {
    const netSettings = object(settings.net_settings);
    for (const raw of list(netSettings.classes)) {
      const cls = object(raw);
      const name = typeof cls.name === "string" ? cls.name : "";
      if (!name) continue;
      const values = name === "Default" ? defaults : (netClasses[name] ??= { nets: [] });
      classValues(values, (column) => (key) => (column === 0 ? cls[key] : undefined));
      // KiCad 6 lists a class's nets in the class
      for (const net of list(cls.nets)) if (typeof net === "string") member(name, net);
    }
    // KiCad 7 on: a net is assigned its classes by name, and by patterns its name matches
    for (const [net, assigned] of Object.entries(object(netSettings.netclass_assignments)))
      for (const name of typeof assigned === "string" ? [assigned] : list(assigned))
        if (typeof name === "string") member(name, net);
    for (const raw of list(netSettings.netclass_patterns)) {
      const { netclass, pattern } = object(raw);
      if (typeof netclass !== "string" || typeof pattern !== "string") continue;
      const matches = matcher(pattern);
      for (const net of context.nets) if (matches(net)) member(netclass, net);
    }
    const constraints = object(object(object(settings.board).design_settings).rules);
    if (typeof constraints.min_track_width === "number")
      defaults.minTrackWidth = um(constraints.min_track_width);
    for (const [key, , label] of CONSTRAINTS)
      if (typeof constraints[key] === "number") property(defaults, label, mmText(constraints[key]));
  }

  // Custom rules: a rule whose condition names one net class or one net, or has none, sets rule
  // values there; a later rule is over an earlier one. Any other rule is stated whole, as text.
  let customRulesAsText = 0;
  const texts = customRules === undefined ? [] : ruleTexts(customRules);
  const layerValue = (
    values: BoardRuleValues,
    key: RuleKey,
    value: number,
    layers: readonly string[] | undefined
  ): void => {
    if (!layers) return void (values[key] = value);
    const now: RuleValue | undefined =
      values[key] ?? (values === defaults ? undefined : defaults[key]);
    const map: Record<string, number> =
      typeof now === "number"
        ? Object.fromEntries(context.copper.map((l) => [l, now]))
        : { ...now };
    for (const layer of layers) map[layer] = value;
    // one value on every copper layer is one number
    const same = context.copper.every((l) => map[l] === value);
    values[key] = same ? value : map;
  };
  for (const text of texts) {
    let rule: Node;
    try {
      rule = parseSexpr(text)[0] as Node;
    } catch {
      continue;
    }
    const name = typeof rule[1] === "string" ? rule[1] : "";
    const condition = childByTag(rule, "condition");
    const where = typeof condition?.[1] === "string" ? unwrapped(condition[1]) : undefined;
    const ofClass =
      where &&
      (/^A\.NetClass\s*==\s*'([^']*)'$/.exec(where) ??
        /^A\.hasNetclass\(\s*'([^']*)'\s*\)$/.exec(where));
    const ofNet = where && /^A\.NetName\s*==\s*'([^']*)'$/.exec(where);
    const target: BoardRuleValues | undefined =
      where === undefined
        ? defaults
        : ofClass
          ? ofClass[1] === "Default"
            ? defaults
            : netClasses[ofClass[1]]
          : ofNet && boardNets.has(ofNet[1])
            ? (netRules[ofNet[1]] ??= {})
            : undefined;
    const layerNode = childByTag(rule, "layer");
    const word = typeof layerNode?.[1] === "string" ? layerNode[1] : undefined;
    const layers =
      word === undefined
        ? undefined
        : word === "outer"
          ? [context.copper[0], context.copper.at(-1)!]
          : word === "inner"
            ? context.copper.slice(1, -1)
            : context.copperLayer(word) !== undefined
              ? [context.copperLayer(word)!]
              : [];
    // every part of the rule must be one this reader states for the rule to be stated by keys
    const sets: [RuleKey, number][] = [];
    let whole = !!target && !(layers && !layers.length);
    let plain = true;
    for (const child of rule.slice(2).filter(isList)) {
      if (child[0] === "condition" || child[0] === "layer") continue;
      if (child[0] !== "constraint" || typeof child[1] !== "string") {
        // a part that changes what the rule does, such as a severity: nothing of it is stated by keys
        whole = false;
        plain = false;
        continue;
      }
      for (const part of child.slice(2)) {
        const key =
          isList(part) && typeof part[0] === "string"
            ? CUSTOM[child[1]]?.[part[0] as "min"]
            : undefined;
        const value = isList(part) && typeof part[1] === "string" ? ruleLength(part[1]) : undefined;
        if (key && value !== undefined) sets.push([key, value]);
        else whole = false;
      }
      if (child.length < 3) whole = false;
    }
    // what the rule's keys state is stated there; a rule with a part they cannot state is also stated whole
    if (plain && target && !(layers && !layers.length))
      for (const [key, value] of sets) layerValue(target, key, value, layers);
    if (!whole) {
      customRulesAsText++;
      property(
        defaults,
        name || `rule ${customRulesAsText}`,
        text
          .replace(/^\(\s*rule\s+("[^"]*"|\S+)\s*/, "")
          .replace(/\)\s*$/, "")
          .replace(/\s+/g, " ")
          .trim()
      );
    }
  }

  const rules: BoardRules = {
    ...(Object.keys(defaults).length ? { defaults } : {}),
    ...(Object.keys(netClasses).length ? { netClasses } : {}),
    ...(Object.keys(netRules).length ? { nets: netRules } : {}),
  };
  return {
    rules: Object.keys(rules).length ? rules : undefined,
    noProject: !boardClasses.length && project === undefined,
    projectUnreadable: !boardClasses.length && project !== undefined && settings === undefined,
    customRules: texts.length,
    customRulesAsText,
    undefinedClasses,
  };
};
