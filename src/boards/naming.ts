/**
 * Names a board reader gives where the file gives none. Every reader takes them from
 * here, so the same unnamed thing has the same name whatever tool drew the board.
 */

/** The n-th layer of a stackup that the file leaves unnamed, counted from the top. */
export const dielectricName = (n: number): string => `dielectric ${n}`;

/** The layer of a board outline that the file keeps on no layer of its own. */
export const OUTLINE_LAYER = "outline";

/** The layer that holds what keeps copper out of a copper layer, where the file draws it on the copper layer itself. */
export const keepoutLayerName = (layer: string): string => `${layer} keepout`;

/** A padstack placed on the bottom with no footprint to mirror it: its layers and figures swapped. */
export const mirroredPadstackName = (name: string): string => `${name} (mirrored)`;

/**
 * The two nets of a differential pair, positive first, where the file does not say which is
 * which. The names decide, compared without a trailing `_<digits>` each may carry:
 * they differ in one character that marks polarity (`P`/`N`, `+`/`-`, `P`/`M`), or one is
 * the other with an `N` put in (`CLK` and `CLKN`). Undefined when the names do not say.
 */
export const byPolarity = (a: string, b: string): [string, string] | undefined => {
  const [x, y] = [a, b].map((name) => name.replace(/_\d+$/, "").toUpperCase());
  if (x.length === y.length) {
    const differ = [...x].flatMap((ch, k) => (ch === y[k] ? [] : [k]));
    if (differ.length !== 1) return undefined;
    const pair = x[differ[0]] + y[differ[0]];
    if (pair === "PN" || pair === "+-" || pair === "PM") return [a, b];
    if (pair === "NP" || pair === "-+" || pair === "MP") return [b, a];
    return undefined;
  }
  // the longer name with one `N` taken out is the shorter: the longer is the negative
  const withN = (long: string, short: string) =>
    long.length === short.length + 1 &&
    [...long].some((ch, k) => ch === "N" && long.slice(0, k) + long.slice(k + 1) === short);
  if (withN(x, y)) return [b, a];
  if (withN(y, x)) return [a, b];
  return undefined;
};

/** The n-th padstack a file describes without naming it, in the order its pads are first met. */
export const unnamedPadstackName = (n: number): string => `padstack ${n}`;

/** The n-th component a file places without a reference designator, in the file's order. */
export const componentName = (n: number): string => `component ${n}`;

/** The n-th footprint a file places without a name, in the file's order. */
export const footprintName = (n: number): string => `footprint ${n}`;

/** A name no other thing has taken: the name, or the name with `(2)`, `(3)` and on after it. */
export const uniqueName = (name: string, taken: ReadonlySet<string>): string => {
  let unique = name;
  for (let n = 2; taken.has(unique); n++) unique = `${name} (${n})`;
  return unique;
};
