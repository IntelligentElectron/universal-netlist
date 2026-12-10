import type { ErrorResult } from "../types.js";

/**
 * Parse PCRE-style inline flags from a regex pattern and convert to JS RegExp flags.
 * Supports (?i), (?m), (?s), (?u) and combinations like (?im) at the start of the pattern.
 */
export const parseRegexPattern = (
  pattern: string,
  defaultFlags = ""
): { regex: RegExp } | { error: string } => {
  let flags = defaultFlags;
  let cleanPattern = pattern;

  const inlineFlagMatch = cleanPattern.match(/^\(\?([imsu]+)\)/);
  if (inlineFlagMatch) {
    cleanPattern = cleanPattern.slice(inlineFlagMatch[0].length);
    const allFlags = new Set([...flags, ...inlineFlagMatch[1]]);
    flags = [...allFlags].filter((f) => "gimsuvy".includes(f)).join("");
  }

  try {
    return { regex: new RegExp(cleanPattern, flags) };
  } catch {
    return { error: `Invalid regex pattern '${pattern}'` };
  }
};

/**
 * The refusal of a search pattern that matches every one of several items,
 * which would list them all; `next` says where the whole list is. A pattern
 * that matches the only item answers it, as an exact name must.
 */
export const matchesEveryItem = (
  pattern: string,
  matchCount: number,
  total: number,
  items: string,
  next: string
): ErrorResult | undefined =>
  matchCount > 1 && matchCount === total
    ? {
        error: `Pattern '${pattern}' matched all ${matchCount} ${items}. Use a more specific pattern; ${next}.`,
      }
    : undefined;
