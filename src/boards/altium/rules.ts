/**
 * The design rules of an Altium board: its net classes and differential pairs, and the
 * width, clearance, differential pair, length and matched length rules whose scope names
 * what they govern (`docs/altium-pcbdoc-format.md` §17).
 */

import { clean } from "../placement.js";
import type { BoardRules } from "../universal-board.js";
import { LAYER, milText, type PcbDocLayers } from "./document.js";
import type { TextRecord } from "./pcbdoc.js";

type Values = NonNullable<BoardRules["defaults"]>;
type RuleValue = NonNullable<Values["trackWidth"]>;
/** What a rule governs: the whole board, or one net class, net or differential pair by name. */
type Target = readonly ["defaults"] | readonly ["netClasses" | "nets" | "diffPairs", string];

export interface PcbDocRules {
  readonly rules: BoardRules | undefined;
  /** Enabled rules of the kinds read whose scope or value the document cannot state, each with why. */
  readonly unstated: string[];
  /**
   * Enabled rules of those kinds whose scope names only classes, nets or pairs the board does
   * not have, each with what it names.
   */
  readonly dangling: string[];
}

/** The members of a class record, `M0`, `M1` and on, in order. */
const members = (record: TextRecord): string[] => {
  const out: string[] = [];
  for (let k = 0; record[`M${k}`] !== undefined; k++) out.push(record[`M${k}`]);
  return out;
};

/** A scope without the parentheses that wrap the whole of it: `(A)` is `A`, `(A) or (B)` is itself. */
const outerParentheses = (text: string): string => {
  const out = text.trim();
  if (!out.startsWith("(") || !out.endsWith(")")) return out;
  // the opening parenthesis wraps the whole when it closes at the last character
  let depth = 0;
  for (let k = 0; k < out.length - 1; k++) {
    depth += out[k] === "(" ? 1 : out[k] === ")" ? -1 : 0;
    if (depth === 0) return out;
  }
  return outerParentheses(out.slice(1, -1));
};

const length = (text: string | undefined): number | undefined => {
  const value = clean(milText(text));
  return Number.isFinite(value) ? value : undefined;
};

/** The layer keys of a rule: `TOPLAYER_`, `MIDLAYERn_` for layer n + 1, `BOTTOMLAYER_`. */
const layerKey = (n: number): string =>
  n === LAYER.top ? "TOPLAYER" : n === LAYER.bottom ? "BOTTOMLAYER" : `MIDLAYER${n - 1}`;

export const readRules = (
  ruleRecords: readonly TextRecord[],
  classRecords: readonly TextRecord[],
  pairRecords: readonly TextRecord[],
  netNames: ReadonlySet<string>,
  layers: PcbDocLayers
): PcbDocRules => {
  // Names in a scope are matched without regard to case.
  const key = (name: string) => name.toLowerCase();
  const nets = new Map([...netNames].map((name) => [key(name), name]));

  const netClasses: NonNullable<BoardRules["netClasses"]> = {};
  const classNames = new Map<string, string>();
  const pairClasses = new Map<string, string[]>();
  for (const record of classRecords) {
    if (record.SUPERCLASS === "TRUE" || !record.NAME) continue;
    // kind 0 is a class of nets, kind 6 a class of differential pairs
    if (record.KIND === "6") pairClasses.set(key(record.NAME), members(record));
    if (record.KIND !== "0" || classNames.has(key(record.NAME))) continue;
    classNames.set(key(record.NAME), record.NAME);
    // a member that names no net of the board is a net the board no longer has
    netClasses[record.NAME] = { nets: members(record).filter((name) => netNames.has(name)) };
  }

  const diffPairs: NonNullable<BoardRules["diffPairs"]> = {};
  const pairNames = new Map<string, string>();
  for (const { NAME, POSITIVENETNAME: positive, NEGATIVENETNAME: negative } of pairRecords) {
    if (!NAME || pairNames.has(key(NAME)) || !netNames.has(positive) || !netNames.has(negative))
      continue;
    pairNames.set(key(NAME), NAME);
    diffPairs[NAME] = { positive, negative };
  }

  const WORDS: Record<string, string> = {
    net: "net",
    netclass: "net class",
    differentialpair: "differential pair",
    differentialpairclass: "differential pair class",
  };
  /**
   * What a scope names, the names it gives that the board does not have, or undefined for a
   * query that is more than a list of names.
   */
  const targetsOf = (
    expression: string | undefined
  ): Target[] | { missing: string[] } | undefined => {
    const out: Target[] = [];
    const missing: string[] = [];
    for (const part of outerParentheses(expression ?? "").split(/\s+or\s+/i)) {
      const term = outerParentheses(part);
      if (/^all$/i.test(term)) {
        out.push(["defaults"]);
        continue;
      }
      const [, word, quoted] =
        /^in(net|netclass|differentialpair|differentialpairclass)\s*\(\s*'([^']*)'\s*\)$/i.exec(
          term
        ) ?? [];
      const name = key(quoted ?? "");
      const kind = word?.toLowerCase();
      if (kind === "net" && nets.has(name)) out.push(["nets", nets.get(name)!]);
      else if (kind === "netclass" && name === "all nets") out.push(["defaults"]);
      else if (kind === "netclass" && classNames.has(name))
        out.push(["netClasses", classNames.get(name)!]);
      else if (kind === "differentialpair" && pairNames.has(name))
        out.push(["diffPairs", pairNames.get(name)!]);
      else if (kind === "differentialpairclass") {
        // every pair of the board, or the pairs of a class of them the board still has
        const named =
          name === "all differential pairs"
            ? Object.keys(diffPairs)
            : (pairClasses.get(name) ?? []).flatMap((pair) => pairNames.get(key(pair)) ?? []);
        if (!named.length) missing.push(`${WORDS[kind]} ${quoted}`);
        out.push(...named.map((pair) => ["diffPairs", pair] as const));
      } else if (kind) missing.push(`${WORDS[kind]} ${quoted}`);
      else return undefined;
    }
    // a rule that names only what the board does not have governs nothing
    return !out.length && missing.length ? { missing } : out;
  };

  /**
   * A value a rule may state by layer: each signal layer of the stack takes its own key
   * where the rule has one and the rule's one value otherwise.
   */
  const byLayer = (rule: TextRecord, word: string, single?: string): RuleValue | undefined => {
    const signal = layers.stack.filter((n) => n <= LAYER.bottom);
    const values = signal.map((n) => length(rule[`${layerKey(n)}_${word}`] ?? single));
    if (!values.length || values.includes(undefined)) return undefined;
    if (values.every((value) => value === values[0])) return values[0];
    return Object.fromEntries(signal.map((n, k) => [layers.name(n), values[k]!]));
  };

  /** The values a rule states, by the schema's names; undefined where it states none of them. */
  const valuesOf = (rule: TextRecord): Values | undefined => {
    const stated: Values =
      rule.RULEKIND === "Width"
        ? {
            trackWidth: byLayer(rule, "PREFWIDTH", rule.PREFEREDWIDTH),
            minTrackWidth: byLayer(rule, "MINWIDTH", rule.MINLIMIT),
            maxTrackWidth: byLayer(rule, "MAXWIDTH", rule.MAXLIMIT),
          }
        : rule.RULEKIND === "Clearance"
          ? { clearance: length(rule.GAP) }
          : rule.RULEKIND === "DiffPairsRouting"
            ? {
                diffPairWidth: byLayer(rule, "PREFWIDTH"),
                diffPairGap: byLayer(rule, "PREFGAP", rule.MOSTFREQGAP),
                minDiffPairWidth: byLayer(rule, "MINWIDTH"),
                maxDiffPairWidth: byLayer(rule, "MAXWIDTH"),
                minDiffPairGap: byLayer(rule, "MINGAP", rule.MINLIMIT),
                maxDiffPairGap: byLayer(rule, "MAXGAP", rule.MAXLIMIT),
                maxUncoupledLength: length(rule.MAXUNCOUPLEDLENGTH),
              }
            : rule.RULEKIND === "Length"
              ? { minLength: length(rule.MINLIMIT), maxLength: length(rule.MAXLIMIT) }
              : // a tolerance given as a delay is a time, which is no length
                rule.RULEKIND === "MatchedLengths" && rule.USEDELAYUNITS !== "TRUE"
                ? { tolerance: length(rule.TOLERANCE) }
                : {};
    const values = Object.fromEntries(Object.entries(stated).filter(([, v]) => v !== undefined));
    return Object.keys(values).length ? values : undefined;
  };

  const netsOf = (target: Target): string[] | undefined => {
    if (target[0] === "nets") return [target[1]];
    if (target[0] === "netClasses") return netClasses[target[1]].nets;
    if (target[0] === "diffPairs") {
      const pair = diffPairs[target[1]];
      return [pair.positive, pair.negative].flat();
    }
    return undefined;
  };

  const defaults: Values = {};
  const perNet: NonNullable<BoardRules["nets"]> = {};
  const matchGroups: NonNullable<BoardRules["matchGroups"]> = {};
  const holder = (target: Target): Values =>
    target[0] === "defaults"
      ? defaults
      : target[0] === "nets"
        ? (perNet[target[1]] ??= {})
        : target[0] === "netClasses"
          ? netClasses[target[1]]
          : diffPairs[target[1]];

  const unstated: string[] = [];
  const dangling: string[] = [];
  const KINDS: Record<string, string> = {
    Width: "track width",
    Clearance: "clearance",
    DiffPairsRouting: "differential pair",
    Length: "length",
    MatchedLengths: "matched length",
  };
  const READ = new Set(Object.keys(KINDS));
  /** A rule as a note names it: its kind and its name, then what it names or why it is left out. */
  const named = (rule: TextRecord, detail: string) =>
    `${KINDS[rule.RULEKIND]} rule ${rule.NAME ? `'${rule.NAME}'` : "with no name"} (${detail})`;
  // Among the rules of one kind the lowest priority number governs: it is applied first and kept.
  const enabled = ruleRecords
    .filter((rule) => READ.has(rule.RULEKIND) && rule.ENABLED !== "FALSE")
    .sort((a, b) => (Number(a.PRIORITY) || 0) - (Number(b.PRIORITY) || 0));
  for (const rule of enabled) {
    const targets = targetsOf(rule.SCOPE1EXPRESSION);
    const values = valuesOf(rule);
    if (targets && !Array.isArray(targets)) {
      dangling.push(named(rule, targets.missing.join(", ")));
      continue;
    }
    // a clearance is between two scopes: it is one target's own where the other is every object
    const between =
      rule.RULEKIND === "Clearance" &&
      !/^all$/i.test(outerParentheses(rule.SCOPE2EXPRESSION ?? ""));
    if (!targets?.length || !values || between) {
      unstated.push(
        named(
          rule,
          !targets?.length
            ? "its scope is a query"
            : between
              ? "a clearance between two scopes"
              : rule.USEDELAYUNITS === "TRUE"
                ? "its tolerance is a time"
                : "it states no value of its kind"
        )
      );
      continue;
    }
    if (rule.RULEKIND === "MatchedLengths") {
      // the nets matched are those the scope names; a rule over every net names none
      const matched = targets.map(netsOf);
      if (!rule.NAME || Object.hasOwn(matchGroups, rule.NAME) || matched.includes(undefined)) {
        unstated.push(
          named(
            rule,
            matched.includes(undefined)
              ? "it matches every net"
              : rule.NAME
                ? "another rule has its name"
                : "a group of nets needs a name"
          )
        );
        continue;
      }
      matchGroups[rule.NAME] = { nets: [...new Set(matched.flat() as string[])], ...values };
      continue;
    }
    for (const target of targets) {
      const held = holder(target);
      for (const [name, value] of Object.entries(values) as [keyof Values, never][])
        if (held[name] === undefined) held[name] = value;
    }
  }

  const rules: BoardRules = {
    ...(Object.keys(defaults).length ? { defaults } : {}),
    ...(Object.keys(netClasses).length ? { netClasses } : {}),
    ...(Object.keys(perNet).length ? { nets: perNet } : {}),
    ...(Object.keys(diffPairs).length ? { diffPairs } : {}),
    ...(Object.keys(matchGroups).length ? { matchGroups } : {}),
  };
  return { rules: Object.keys(rules).length ? rules : undefined, unstated, dangling };
};
