/**
 * A features file of an ODB++ job: what one layer, or one user symbol, draws
 * (`docs/odbpp-format.md` §9). Lengths come out in micrometres.
 */

import type { BoardPoint } from "../universal-board.js";
import { clean } from "../placement.js";

/**
 * Micrometres per unit of a file's coordinates (§4): the file's `UNITS=MM` or `UNITS=INCH`
 * line, or its `U MM`, `U IN` or `U INCH` line, and inches where the file has none.
 */
export const unitsOf = (text: string): number => {
  const stated = /^\s*(?:UNITS\s*=\s*|U\s+)(MM|INCH|IN)\s*$/im.exec(text)?.[1].toUpperCase();
  return stated === "MM" ? 1000 : 25400;
};

/**
 * A feature's attributes: name to the value as the file writes it, `""` for a bare flag. The
 * value of a text attribute is an index into the file's `strings`, that of an option
 * attribute the number of the option.
 */
export type Attributes = Readonly<Record<string, string>>;

interface Common {
  /** The symbol's index in the file's table. */
  symbol: number;
  /** False where the feature removes what is drawn before it. */
  positive: boolean;
  attributes?: Attributes;
}

export type Feature =
  | (Common & { kind: "line"; from: [number, number]; to: [number, number] })
  | (Common & {
      kind: "arc";
      from: [number, number];
      to: [number, number];
      centre: [number, number];
      clockwise: boolean;
    })
  | (Common & {
      kind: "pad";
      x: number;
      y: number;
      /** Counter-clockwise, in degrees. */
      rotation: number;
      mirrored: boolean;
      /** The factor a resized symbol is drawn at. */
      resize?: number;
    })
  | (Omit<Common, "symbol"> & {
      kind: "surface";
      /** Islands, each with the holes in it. */
      islands: { points: BoardPoint[]; holes: BoardPoint[][] }[];
    })
  | (Omit<Common, "symbol"> & {
      kind: "text";
      x: number;
      y: number;
      font: string;
      rotation: number;
      mirrored: boolean;
      xSize: number;
      ySize: number;
      widthFactor: number;
      text: string;
    });

export interface Features {
  /** Micrometres to one unit of a symbol's sizes, for a symbol that states no unit of its own. */
  symbolUnit: number;
  /** Symbol names by index, each with the unit its sizes are in where the table states one. */
  symbols: { name: string; unit?: number }[];
  /** The file's attribute text strings, by index. */
  strings: string[];
  features: Feature[];
  /** Records the reader does not read, by their first word. */
  unread: Record<string, number>;
}

const MIL = 25.4;

/** `0=3,1=0,2` or `0=2 1=1`: each key an index into the file's attribute names. */
const attributesOf = (text: string, names: readonly string[]): Attributes | undefined => {
  const out: Record<string, string> = {};
  for (const part of text.split(/[,\s]+/)) {
    if (!part) continue;
    const [key, value = ""] = part.split("=");
    const name = names[Number(key)];
    if (name !== undefined) out[name] = value;
  }
  return Object.keys(out).length ? out : undefined;
};

/** The legacy turns 0 to 7, and `8 angle` or `9 angle`: clockwise in the file, mirrored from 4 and for 9. */
const orientation = (tokens: readonly string[]): { rotation: number; mirrored: boolean } => {
  const code = Number(tokens[0] ?? 0);
  if (code >= 8) return { rotation: -Number(tokens[1] ?? 0), mirrored: code === 9 };
  return { rotation: -90 * (code % 4), mirrored: code >= 4 };
};

/** A closed contour: `OB` to `OE`, its last point the first again and so dropped. */
const contour = (lines: readonly string[][], unit: number): BoardPoint[] => {
  const um = (value: string) => clean(Number(value) * unit) || 0;
  const points: BoardPoint[] = [];
  for (const t of lines) {
    const [x, y] = [um(t[1]), um(t[2])];
    if (t[0] === "OC") points.push([x, y, um(t[3]), um(t[4]), t[5] === "Y" ? "cw" : "ccw"]);
    else points.push([x, y]);
  }
  if (points.length > 1) {
    const [first, last] = [points[0], points.at(-1)!];
    if (first[0] === last[0] && first[1] === last[1]) {
      points.pop();
      // the closing step's arc moves to the first point, which it ends on
      if (last.length === 5) points[0] = last;
    }
  }
  // a contour that is one arc ending where it begins is a whole circle: two half arcs
  if (points.length === 1 && points[0].length === 5) {
    const [x, y, cx, cy, turn] = points[0];
    const half: BoardPoint = [clean(2 * cx - x), clean(2 * cy - y), cx, cy, turn];
    return [[x, y, cx, cy, turn], half];
  }
  return points;
};

export const readFeatures = (text: string): Features => {
  const unit = unitsOf(text);
  const symbols: Features["symbols"] = [];
  const names: string[] = [];
  const strings: string[] = [];
  const features: Feature[] = [];
  const unread: Record<string, number> = {};
  const lines = text.split(/\r?\n/);
  const um = (value: string) => clean(Number(value) * unit) || 0;
  const pair = (a: string, b: string): [number, number] => [um(a), um(b)];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line[0] === "#") continue;
    if (line[0] === "$") {
      const [index, name, own] = line.slice(1).split(/\s+/);
      symbols[Number(index)] = {
        name,
        ...(own === "I" ? { unit: MIL } : own === "M" ? { unit: 1 } : {}),
      };
      continue;
    }
    if (line[0] === "@" || line[0] === "&") {
      const space = line.indexOf(" ");
      (line[0] === "@" ? names : strings)[Number(line.slice(1, space))] = line.slice(space + 1);
      continue;
    }
    const [head, attributeText = ""] = line.split(";");
    const t = head.trim().split(/\s+/);
    const attributes = attributeText ? attributesOf(attributeText, names) : undefined;
    const common = (symbol: string, polarity: string) => ({
      symbol: Number(symbol),
      positive: polarity !== "N",
      ...(attributes ? { attributes } : {}),
    });
    switch (t[0]) {
      case "L":
        features.push({
          kind: "line",
          from: pair(t[1], t[2]),
          to: pair(t[3], t[4]),
          ...common(t[5], t[6]),
        });
        break;
      case "A":
        features.push({
          kind: "arc",
          from: pair(t[1], t[2]),
          to: pair(t[3], t[4]),
          centre: pair(t[5], t[6]),
          clockwise: t[10] === "Y",
          ...common(t[7], t[8]),
        });
        break;
      case "P": {
        // the symbol is one index, or `-1 index factor` for a symbol drawn resized
        const resized = t[3] === "-1";
        const rest = t.slice(resized ? 6 : 4);
        features.push({
          kind: "pad",
          ...(([x, y]) => ({ x, y }))(pair(t[1], t[2])),
          ...orientation(rest.slice(2)),
          ...(resized ? { resize: Number(t[5]) } : {}),
          ...common(resized ? t[4] : t[3], rest[0]),
        });
        break;
      }
      case "S": {
        const islands: { points: BoardPoint[]; holes: BoardPoint[][] }[] = [];
        let open: string[][] | undefined;
        let hole = false;
        for (i++; i < lines.length && !lines[i].startsWith("SE"); i++) {
          const o = lines[i].trim().split(/\s+/);
          if (o[0] === "OB") {
            open = [o];
            hole = o[3] === "H";
          } else if (o[0] === "OE" && open) {
            const points = contour(open, unit);
            if (points.length >= 2)
              if (hole && islands.length) islands.at(-1)!.holes.push(points);
              else if (!hole) islands.push({ points, holes: [] });
            open = undefined;
          } else if (open && (o[0] === "OS" || o[0] === "OC")) open.push(o);
        }
        // a surface with no contour is kept: the job's net data names a feature by its place in the file
        features.push({
          kind: "surface",
          islands,
          positive: t[1] !== "N",
          ...(attributes ? { attributes } : {}),
        });
        break;
      }
      case "T": {
        // T x y font polarity orientation xsize ysize width 'text' version
        const quoted = /'(.*)'/.exec(head);
        const before = head
          .slice(0, quoted?.index ?? head.length)
          .trim()
          .split(/\s+/);
        const turn = orientation(before.slice(5, before.length - 3));
        const sizes = before.slice(-3).map(Number);
        features.push({
          kind: "text",
          ...(([x, y]) => ({ x, y }))(pair(before[1], before[2])),
          font: before[3],
          ...turn,
          xSize: clean(sizes[0] * unit),
          ySize: clean(sizes[1] * unit),
          widthFactor: sizes[2],
          text: quoted?.[1] ?? "",
          positive: before[4] !== "N",
          ...(attributes ? { attributes } : {}),
        });
        break;
      }
      default: {
        // header keys (`UNITS=MM`, `U MM`, `ID=5`, `F 120`) are no features
        const word = t[0].split("=")[0];
        if (!["UNITS", "U", "ID", "F"].includes(word)) unread[word] = (unread[word] ?? 0) + 1;
      }
    }
  }
  return { symbolUnit: unit === 1000 ? 1 : MIL, symbols, strings, features, unread };
};
