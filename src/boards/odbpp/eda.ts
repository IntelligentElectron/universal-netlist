/**
 * The net and component data of an ODB++ step (`docs/odbpp-format.md` §13): `eda/data`, which
 * names the nets, says which features of which layer belong to each, and describes the
 * packages; and a component layer's `components` file, which places the parts of one side.
 * Lengths come out in micrometres.
 */

import { clean } from "../placement.js";
import { unitsOf } from "./features.js";

/** A feature of a layer, as `eda/data` names it: by its place in the layer's features file. */
export interface FeatureRef {
  /** `C` copper, `L` a mask or paste layer, `H` a hole. */
  type: string;
  /** The layer's name, as the `LYR` line writes it. */
  layer: string;
  feature: number;
}

/** A part of a net: a pin of a component, a via, a trace or a plane. */
export interface Subnet {
  kind: "pin" | "via" | "trace" | "plane";
  /** For a pin: the side of its component, the component's place in that side's file, and the pin's. */
  side?: "T" | "B";
  component?: number;
  pin?: number;
  features: FeatureRef[];
}

export interface EdaPackage {
  name: string;
  pins: { name: string; x: number; y: number }[];
}

export interface Eda {
  nets: { name: string; subnets: Subnet[] }[];
  packages: EdaPackage[];
}

const KINDS: Readonly<Record<string, Subnet["kind"]>> = {
  TOP: "pin",
  VIA: "via",
  TRC: "trace",
  PLN: "plane",
};

export const readEda = (text: string): Eda => {
  const unit = unitsOf(text);
  const um = (value: string) => clean(Number(value) * unit) || 0;
  const nets: Eda["nets"] = [];
  const packages: EdaPackage[] = [];
  let layers: string[] = [];
  let subnet: Subnet | undefined;
  let pack: EdaPackage | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (!line || line[0] === "#") continue;
    const t = line.split(";")[0].trim().split(/\s+/);
    switch (t[0]) {
      case "LYR":
        layers = t.slice(1);
        break;
      case "NET":
        // a net's name is the rest of the line: one tool writes names with spaces in them
        nets.push({ name: line.split(";")[0].slice(4).trim(), subnets: [] });
        subnet = undefined;
        break;
      case "SNT": {
        const kind = KINDS[t[1]];
        subnet = kind && {
          kind,
          ...(kind === "pin"
            ? { side: t[2] === "B" ? "B" : "T", component: Number(t[3]), pin: Number(t[4]) }
            : {}),
          features: [],
        };
        if (subnet) nets.at(-1)?.subnets.push(subnet);
        break;
      }
      case "FID":
        subnet?.features.push({
          type: t[1],
          layer: layers[Number(t[2])] ?? "",
          feature: Number(t[3]),
        });
        break;
      case "FGR":
        // a group of features that is no net's: the lines of a text
        subnet = undefined;
        break;
      case "PKG":
        subnet = undefined;
        packages.push((pack = { name: t[1], pins: [] }));
        break;
      case "PIN":
        pack?.pins.push({ name: t[1], x: um(t[3]), y: um(t[4]) });
        break;
    }
  }
  return { nets, packages };
};

export interface PlacedComponent {
  refdes: string;
  /** The package's place in `eda/data`. */
  package: number;
  part: string;
  x: number;
  y: number;
  /** Counter-clockwise, in degrees, seen from the top of the board. */
  rotation: number;
  mirrored: boolean;
  properties: Record<string, string>;
  pins: {
    /** The pin's place in the package. */
    pin: number;
    name: string;
    x: number;
    y: number;
    /** The net's place in `eda/data`. */
    net: number;
  }[];
}

/** The parts of one side, in the file's order: a pin's subnet names a part by that order. */
export const readComponents = (text: string): PlacedComponent[] => {
  const unit = unitsOf(text);
  const um = (value: string) => clean(Number(value) * unit) || 0;
  const components: PlacedComponent[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line || line[0] === "#") continue;
    const head = line.split(";")[0].trim();
    const t = head.split(/\s+/);
    const last = components.at(-1);
    if (t[0] === "CMP")
      components.push({
        package: Number(t[1]),
        x: um(t[2]),
        y: um(t[3]),
        // the file turns clockwise
        rotation: -Number(t[4]),
        mirrored: t[5] === "M" || t[5] === "Y",
        refdes: t[6] ?? "",
        part: t.slice(7).join(" "),
        properties: {},
        pins: [],
      });
    else if (t[0] === "TOP" && last)
      last.pins.push({
        pin: Number(t[1]),
        x: um(t[2]),
        y: um(t[3]),
        net: Number(t[6]),
        name: t.slice(8).join(" "),
      });
    else if (t[0] === "PRP" && last) {
      const value = /^PRP\s+(\S+)\s+'(.*)'/.exec(line);
      if (value?.[2].trim()) last.properties[value[1]] = value[2].trim();
    }
  }
  return components;
};
