/**
 * Names a board reader gives where the file gives none. Every reader takes them from
 * here, so the same unnamed thing has the same name whatever tool drew the board.
 */

/** The n-th layer of a stackup that the file leaves unnamed, counted from the top. */
export const dielectricName = (n: number): string => `dielectric ${n}`;

/** A padstack placed on the bottom with no footprint to mirror it: its layers and figures swapped. */
export const mirroredPadstackName = (name: string): string => `${name} (mirrored)`;

/**
 * The two nets of a differential pair, positive first, where the file does not say which is
 * which: the names decide when they differ in one character that marks polarity (`P`/`N`,
 * `+`/`-`, `P`/`M`). Undefined when the names do not say.
 */
export const byPolarity = (a: string, b: string): [string, string] | undefined => {
  if (a.length !== b.length) return undefined;
  const differ = [...a].flatMap((ch, k) => (ch === b[k] ? [] : [k]));
  if (differ.length !== 1) return undefined;
  const pair = (a[differ[0]] + b[differ[0]]).toUpperCase();
  if (pair === "PN" || pair === "+-" || pair === "PM") return [a, b];
  if (pair === "NP" || pair === "-+" || pair === "MP") return [b, a];
  return undefined;
};
