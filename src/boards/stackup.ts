/**
 * Board stackups in one shape for every format: the layers from top to bottom,
 * with what the file states about each.
 *
 * Allegro: the cross-section of the binary database (Allegro 17.2 and later).
 * Its rows carry no layer names, so conductor and plane rows take the board's
 * copper layer names in order; the other rows are named by their type. A board
 * whose cross-section is not decoded lists its copper layers alone.
 *
 * IPC-2581: the `<Stackup>`, in document order. A row's type comes from its
 * `<Layer layerFunction>`, else from a `LAYER_TYPE` the file states. Its
 * properties come from the `<Spec>` its `<SpecRef>` names (RevB, RevC) or from
 * its own attributes (RevA). A `<StackupGroup>` named after a layer is a row of
 * its own, as Zuken writes one group per conductor.
 */

import type { ConstraintObject, StackupLayer } from "./types.js";

/** Microns, kept to 0.01: copper is commonly 17.5 or 30.48 µm thick. */
const microns = (value: number): number => Number(value.toFixed(2));

const ALLEGRO_TYPES: Record<string, string> = {
  SURFACE: "surface",
  CONDUCTOR: "conductor",
  PLANE: "plane",
  DIELECTRIC: "dielectric",
  DIELECTRIC_PREPREG: "dielectric",
};

/** Number of a stated value, or undefined when it is absent or not a number. */
const num = (value: string | undefined): number | undefined => {
  if (value === undefined || value.trim() === "") return undefined;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * The stackup of an Allegro board from the cross-section object its binary
 * database holds, if any, and its copper layers from top to bottom.
 */
export const allegroStackup = (
  crossSection: ConstraintObject | undefined,
  copper: ReadonlyArray<{ name: string; plane: boolean }>
): StackupLayer[] => {
  const rows = crossSection?.crossSection?.layers;
  const conductors = rows?.filter((r) => r.type === "CONDUCTOR" || r.type === "PLANE").length;
  // Rows are named by matching copper rows to copper layers one to one. Without that
  // match only the copper layer list is reported: 4 of 144 distinct boards read, among them a
  // design whose layer list also names its dielectric layers.
  if (!rows || conductors !== copper.length) {
    return copper.map((l) => ({ name: l.name, type: l.plane ? "plane" : "conductor" }));
  }
  let copperIndex = 0;
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const type = ALLEGRO_TYPES[row.type] ?? row.type.toLowerCase();
    const copperRow = row.type === "CONDUCTOR" || row.type === "PLANE";
    const n = (seen.get(row.type) ?? 0) + 1;
    seen.set(row.type, n);
    const a = row.attributes;
    const thickness = num(a.CDS_LAYER_THICKNESS); // mm
    const conductivity = a.CDS_LAYER_ELECTRICAL_CONDUCTIVITY;
    return {
      name: copperRow ? copper[copperIndex++].name : `${row.type} ${n}`,
      type,
      ...(thickness !== undefined ? { thickness: microns(thickness * 1000) } : {}),
      ...(a.CDS_LAYER_MATERIAL ? { material: a.CDS_LAYER_MATERIAL } : {}),
      ...(num(a.CDS_LAYER_DIELECTRIC_CONSTANT) !== undefined
        ? { dielectricConstant: num(a.CDS_LAYER_DIELECTRIC_CONSTANT) }
        : {}),
      ...(num(a.CDS_LAYER_LOSS_TANGENT) !== undefined
        ? { lossTangent: num(a.CDS_LAYER_LOSS_TANGENT) }
        : {}),
      ...(conductivity !== undefined
        ? { attributes: { CDS_LAYER_ELECTRICAL_CONDUCTIVITY: conductivity } }
        : {}),
    };
  });
};

// =============================================================================
// IPC-2581
// =============================================================================

const attrOf = (tag: string, name: string): string | undefined =>
  tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`))?.[1];

/** The type a layer function names. */
const IPC_FUNCTIONS: Record<string, string> = {
  CONDUCTOR: "conductor",
  SIGNAL: "conductor",
  MIXED: "conductor",
  PLANE: "plane",
  POWER_GROUND: "plane",
  DIELPREG: "dielectric",
  DIELCORE: "dielectric",
  DIELBASE: "dielectric",
  DIELADHV: "dielectric",
  SOLDERMASK: "mask",
  SOLDERPASTE: "paste",
  SILKSCREEN: "silkscreen",
  LEGEND: "silkscreen",
};

/** The type a stated `LAYER_TYPE` names. */
const IPC_LAYER_TYPES: Record<string, string> = {
  SURFACE: "surface",
  CONDUCTOR: "conductor",
  PLANE: "plane",
  DIELECTRIC: "dielectric",
};

interface LayerProps {
  material?: string;
  dielectricConstant?: number;
  lossTangent?: number;
  layerType?: string;
  attributes: Record<string, string>;
}

/** What a `<Spec>` body states about a layer. */
const specProps = (body: string): LayerProps => {
  const props: LayerProps = { attributes: {} };
  for (const m of body.matchAll(/<(\w+)\b([^>]*)>(.*?)<\/\1>/gs)) {
    const [, element, head, inner] = m;
    const type = attrOf(head, "type");
    const property = inner.match(/<Property\b[^>]*>/)?.[0] ?? "";
    const text = attrOf(property, "text");
    const value = attrOf(property, "value");
    const unit = attrOf(property, "unit");
    if (!type) continue;
    if (element === "General" && type === "MATERIAL" && text !== undefined) props.material = text;
    else if (element === "Dielectric" && type === "DIELECTRIC_CONSTANT") {
      props.dielectricConstant = num(value);
    } else if (element === "Dielectric" && type === "LOSS_TANGENT") props.lossTangent = num(value);
    else {
      const name = (type === "OTHER" && attrOf(head, "comment")) || type;
      const stated =
        text ?? (value !== undefined ? `${value}${unit ? ` ${unit}` : ""}` : undefined);
      if (stated === undefined) continue;
      if (name === "LAYER_TYPE") props.layerType = stated;
      else props.attributes[name] = stated;
    }
  }
  return props;
};

/** What a RevA `<StackupLayer>` states in its own attributes. */
const nonstandardProps = (head: string, body: string): LayerProps => {
  const props: LayerProps = { attributes: {} };
  const material = attrOf(head, "materialType");
  if (material !== undefined) props.material = material;
  for (const m of body.matchAll(/<NonstandardAttribute\b[^>]*>/g)) {
    const name = attrOf(m[0], "name");
    const value = attrOf(m[0], "value");
    if (!name || value === undefined) continue;
    if (name === "LAYER_TYPE") props.layerType = value;
    else if (name === "LAYER_DIELECTRIC_CONSTANT") props.dielectricConstant = num(value);
    else if (name === "LAYER_LOSS_TANGENT") props.lossTangent = num(value);
    else props.attributes[name] = value.trim();
  }
  return props;
};

export interface IpcStackup {
  layers: StackupLayer[];
  /** `overallThickness` of the `<Stackup>`, in microns, when stated. */
  totalThickness?: number;
}

/**
 * The stackup of an IPC-2581 document, lengths scaled to microns by `factor`
 * (the CadHeader unit's size in microns). Undefined when it has no `<Stackup>`.
 */
export const ipc2581Stackup = (text: string, factor: number): IpcStackup | undefined => {
  const stackup = text.match(/<Stackup\b[^>]*>.*?<\/Stackup>/s)?.[0];
  if (!stackup) return undefined;

  const functions = new Map<string, string>();
  for (const m of text.matchAll(/<Layer\b[^>]*>/g)) {
    const name = attrOf(m[0], "name");
    const fn = attrOf(m[0], "layerFunction");
    if (name && fn) functions.set(name, fn);
  }
  const specs = new Map<string, string>();
  for (const m of text.matchAll(/<Spec\b([^>]*)>(.*?)<\/Spec>/gs)) {
    const name = attrOf(m[1], "name");
    if (name && !specs.has(name)) specs.set(name, m[2]);
  }

  const row = (name: string, thickness: string | undefined, props: LayerProps): StackupLayer => {
    const fn = functions.get(name);
    const t = num(thickness);
    const type =
      (fn && (IPC_FUNCTIONS[fn] ?? fn.toLowerCase())) ||
      (props.layerType && (IPC_LAYER_TYPES[props.layerType] ?? props.layerType.toLowerCase())) ||
      "unknown";
    return {
      name,
      type,
      ...(t !== undefined ? { thickness: microns(t * factor) } : {}),
      ...(props.material !== undefined ? { material: props.material } : {}),
      ...(props.dielectricConstant !== undefined
        ? { dielectricConstant: props.dielectricConstant }
        : {}),
      ...(props.lossTangent !== undefined ? { lossTangent: props.lossTangent } : {}),
      ...(Object.keys(props.attributes).length ? { attributes: props.attributes } : {}),
    };
  };

  const layers: StackupLayer[] = [];
  const tags = /<StackupGroup\b([^>]*)>|<StackupLayer\b([^>]*?)(\/?)>/g;
  for (let m = tags.exec(stackup); m; m = tags.exec(stackup)) {
    if (m[1] !== undefined) {
      const name = attrOf(m[1], "name") ?? attrOf(m[1], "stackupGroupName");
      if (name && functions.has(name)) {
        layers.push(row(name, attrOf(m[1], "thickness"), { attributes: {} }));
      }
      continue;
    }
    const head = m[2];
    const name = attrOf(head, "layerOrGroupRef");
    if (!name) continue;
    let body = "";
    if (m[3] !== "/") {
      const end = stackup.indexOf("</StackupLayer>", tags.lastIndex);
      body = end === -1 ? "" : stackup.slice(tags.lastIndex, end);
    }
    const ref = attrOf(body.match(/<SpecRef\b[^>]*>/)?.[0] ?? "", "id");
    const spec = ref ? specs.get(ref) : undefined;
    const props = spec !== undefined ? specProps(spec) : nonstandardProps(head, body);
    if (spec !== undefined && props.material === undefined) {
      const material = attrOf(head, "materialType");
      if (material !== undefined) props.material = material;
    }
    layers.push(row(name, attrOf(head, "thickness"), props));
  }

  const overall = num(attrOf(stackup.match(/<Stackup\b[^>]*>/)![0], "overallThickness"));
  return {
    layers,
    ...(overall !== undefined ? { totalThickness: microns(overall * factor) } : {}),
  };
};
