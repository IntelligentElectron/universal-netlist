/**
 * The thickness and the material of a job's layers, from the attributes each layer's
 * `attrlist` file states (`docs/odbpp-format.md` §16).
 */

import { clean } from "../placement.js";
import type { BoardLayer } from "../universal-board.js";

type Stated = Pick<BoardLayer, "thickness" | "material" | "dielectricConstant" | "lossTangent">;

/** Copper thinner than this, in micrometres, is no weight in micrometres (§16). */
const THINNEST_COPPER = 5;

/** The word a tool writes for a material it does not name. */
const NO_MATERIAL = "not_specified";

/**
 * What a layer's attributes state of it. `unit` is the micrometres to one unit of the file,
 * from its own `UNITS` line or, where it has none, from the job's. Only a job whose matrix
 * holds dielectric rows is read this way: `dielectrics` says whether it does.
 */
export const layerStackup = (
  type: BoardLayer["type"],
  attrlist: string,
  jobUnit: number,
  dielectrics: boolean
): Stated => {
  if (!dielectrics) return {};
  const unit =
    { MM: 1000, INCH: 25400 }[
      /^\s*UNITS\s*=\s*(MM|INCH)\s*$/im.exec(attrlist)?.[1].toUpperCase() ?? ""
    ] ?? jobUnit;
  const value = (key: string) => attribute(attrlist, key);
  const number = (key: string) => {
    const n = Number(value(key));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };
  if (type === "copper") {
    // a weight is micrometres of copper in a file in millimetres, and ounces in one in inches
    const weight = unit === 1000 ? number(".copper_weight") : undefined;
    return weight !== undefined && weight >= THINNEST_COPPER ? { thickness: clean(weight) } : {};
  }
  if (type !== "dielectric" && type !== "soldermask") return {};
  const thickness = number(".layer_dielectric");
  const constant = number(".dielectric_constant");
  const loss = number(".loss_tangent");
  const material = value(".material");
  return {
    ...(thickness !== undefined ? { thickness: clean(thickness * unit) } : {}),
    ...(material && material !== NO_MATERIAL ? { material } : {}),
    ...(constant !== undefined ? { dielectricConstant: constant } : {}),
    ...(loss !== undefined ? { lossTangent: loss } : {}),
  };
};

const attribute = (attrlist: string, key: string): string | undefined => {
  for (const line of attrlist.split(/\r?\n/)) {
    const at = line.indexOf("=");
    if (at > 0 && line.slice(0, at).trim() === key) return line.slice(at + 1).trim();
  }
  return undefined;
};
