/**
 * What the board tools share for their arguments: the detail level and pattern validation.
 */

/** How much of a result's heavy lists a tool returns. */
export type Detail = "summary" | "full";

// =============================================================================
// Regex Validation
// =============================================================================

export const validatePattern = (pattern: string): { error: string } | { regex: RegExp } => {
  if (pattern.length > 200) {
    return { error: "Regex pattern too long (max 200 characters)" };
  }
  try {
    return { regex: new RegExp(pattern, "i") };
  } catch {
    return { error: `Invalid regex pattern: '${pattern}'` };
  }
};
