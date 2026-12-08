/**
 * Names a board reader gives where the file gives none. Every reader takes them from
 * here, so the same unnamed thing has the same name whatever tool drew the board.
 */

/** The n-th layer of a stackup that the file leaves unnamed, counted from the top. */
export const dielectricName = (n: number): string => `dielectric ${n}`;

/** A padstack placed on the bottom with no footprint to mirror it: its layers and figures swapped. */
export const mirroredPadstackName = (name: string): string => `${name} (mirrored)`;
