/**
 * What a text written `=<name>` shows (docs/altium-format.md, Parameters and special
 * strings): a component's own parameter, the sheet's, the project's, then the document name.
 * A value written `=...` is read again; `a + 'text' + b` joins names and quoted text.
 */

/** Where `=<name>` texts find their values. */
export interface ParameterScope {
  sheet: Readonly<Record<string, string>>;
  project?: Readonly<Record<string, string>>;
  documentName?: string;
}

/** Deepest chain of `=` references followed, past which a text resolves to nothing. */
const MAX_DEPTH = 8;

const find = (from: Readonly<Record<string, string>> | undefined, key: string) =>
  from && Object.entries(from).find(([k]) => k.toLowerCase() === key)?.[1];

/**
 * A resolver for one sheet: `text` as it shows, `own` being the owning component's
 * parameters. An `=` text that cannot be resolved shows as "" (never as `=...`); a plain
 * text shows as written.
 */
export const parameterResolver = (scope: ParameterScope) => {
  const lookup = (
    name: string,
    own: Readonly<Record<string, string>> | undefined,
    depth: number
  ): string | undefined => {
    const key = name.trim().toLowerCase();
    // A value written `=<its own name>` stands for the next scope's parameter.
    const usable = (value: string | undefined) =>
      value !== undefined && value.trim().toLowerCase() !== `=${key}` ? value : undefined;
    const ownValue = usable(find(own, key));
    if (ownValue !== undefined) return read(ownValue, own, depth);
    const value = usable(find(scope.sheet, key)) ?? find(scope.project, key);
    if (value !== undefined) return read(value, undefined, depth);
    return key === "documentname" ? scope.documentName : undefined;
  };

  const read = (
    value: string,
    own: Readonly<Record<string, string>> | undefined,
    depth: number
  ): string | undefined =>
    value.startsWith("=") ? evaluate(value.slice(1), own, depth + 1) : value;

  const evaluate = (
    expression: string,
    own: Readonly<Record<string, string>> | undefined,
    depth: number
  ): string | undefined => {
    if (depth > MAX_DEPTH) return undefined;
    const terms =
      expression
        .match(/'[^']*'|[^+']+/g)
        ?.map((t) => t.trim())
        .filter(Boolean) ?? [];
    let value = "";
    for (const term of terms) {
      const part = term.startsWith("'") ? term.slice(1, -1) : lookup(term, own, depth);
      if (part === undefined) return undefined;
      value += part;
    }
    return value;
  };

  return (text: string, own?: Readonly<Record<string, string>>): string => {
    const expression = /^=(.+)$/.exec(text.trim())?.[1];
    return expression === undefined ? text : (evaluate(expression, own, 0) ?? "");
  };
};
