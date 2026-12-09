/**
 * The standard symbols of ODB++: a symbol's name states its shape and its sizes
 * (`docs/odbpp-format.md` §10). Sizes come out in micrometres.
 */

import { clean } from "../placement.js";
import type { BoardPad, BoardPoint } from "../universal-board.js";

export interface Area {
  points: BoardPoint[];
  voids?: BoardPoint[][];
}

/** A circle around a centre: two half-circle arc points. */
export const circle = (radius: number, x = 0, y = 0): BoardPoint[] => [
  [clean(x + radius), y, x, y, "ccw"],
  [clean(x - radius), y, x, y, "ccw"],
];

/** A rectangle around the origin, its corners rounded where `radius` is not 0. */
const rectangle = (width: number, height: number, radius = 0): BoardPoint[] => {
  const [w, h] = [width / 2, height / 2];
  const r = Math.min(radius, w, h);
  if (!r)
    return [
      [-w, -h],
      [w, -h],
      [w, h],
      [-w, h],
    ];
  return [
    [clean(w - r), -h],
    [w, clean(-h + r), clean(w - r), clean(-h + r), "ccw"],
    [w, clean(h - r)],
    [clean(w - r), h, clean(w - r), clean(h - r), "ccw"],
    [clean(-w + r), h],
    [-w, clean(h - r), clean(-w + r), clean(h - r), "ccw"],
    [-w, clean(-h + r)],
    [clean(-w + r), -h, clean(-w + r), clean(-h + r), "ccw"],
  ];
};

/** The outline of a pad, around the pad's own centre and before its own turn. */
export const padOutline = (pad: BoardPad): Area => {
  switch (pad.shape) {
    case "circle":
      return { points: circle(pad.width / 2) };
    case "rectangle":
      return { points: rectangle(pad.width, pad.height) };
    case "oval":
      return { points: rectangle(pad.width, pad.height, Math.min(pad.width, pad.height) / 2) };
    case "roundrect":
      return { points: rectangle(pad.width, pad.height, pad.radius) };
    case "polygon":
      return { points: pad.points, ...(pad.voids ? { voids: pad.voids } : {}) };
  }
};

const NUMBER = "(\\d+(?:\\.\\d+)?)";
const form = (pattern: string) => new RegExp(`^${pattern.replaceAll("#", NUMBER)}$`, "i");
/** Each form with its shape, from the name's numbers as lengths and as written. */
const FORMS: [RegExp, (n: number[], written: number[]) => BoardPad | Area[]][] = [
  [form("r#"), ([d]) => ({ shape: "circle", width: d })],
  [form("s#"), ([s]) => ({ shape: "rectangle", width: s, height: s })],
  [form("rect#x#"), ([w, h]) => ({ shape: "rectangle", width: w, height: h })],
  // every corner rounded: no list of corners, or the list of all four
  [
    form("rect#x#xr#(?:x1234)?"),
    ([w, h, r]) => ({ shape: "roundrect", width: w, height: h, radius: r }),
  ],
  [form("oval#x#"), ([w, h]) => ({ shape: "oval", width: w, height: h })],
  [
    form("di#x#"),
    ([w, h]) => ({
      shape: "polygon",
      points: [
        [w / 2, 0],
        [0, h / 2],
        [-w / 2, 0],
        [0, -h / 2],
      ],
    }),
  ],
  [
    // a rectangle with each corner cut by `c` along both sides
    form("oct#x#x#"),
    ([width, height, c]) => {
      const [w, h] = [width / 2, height / 2];
      return {
        shape: "polygon",
        points: [
          [clean(w - c), -h],
          [w, clean(-h + c)],
          [w, clean(h - c)],
          [clean(w - c), h],
          [clean(-w + c), h],
          [-w, clean(h - c)],
          [-w, clean(-h + c)],
          [clean(-w + c), -h],
        ],
      };
    },
  ],
  [
    form("donut_r#x#"),
    ([outer, inner]) => ({
      shape: "polygon",
      points: circle(outer / 2),
      voids: [circle(inner / 2)],
    }),
  ],
  [
    // a rounded rectangle drawn as a ring of one line width
    form("donut_rc#x#x#xr#"),
    ([w, h, line, r]) => ({
      shape: "polygon",
      points: rectangle(w, h, r),
      voids: [rectangle(w - 2 * line, h - 2 * line, Math.max(0, r - line))],
    }),
  ],
  [
    // a round thermal: a ring cut by `count` gaps, the first at `angle`
    form("thr#x#x#x#x#"),
    ([outer, inner, , , gap], [, , angle, count]) => {
      const [ro, ri] = [outer / 2, inner / 2];
      const at = (radius: number, degrees: number): [number, number] => [
        clean(radius * Math.cos((degrees * Math.PI) / 180)),
        clean(radius * Math.sin((degrees * Math.PI) / 180)),
      ];
      // half a gap, as an angle on each circle
      const half = (radius: number) => (Math.asin(Math.min(1, gap / 2 / radius)) * 180) / Math.PI;
      const pieces: Area[] = [];
      for (let k = 0; k < count; k++) {
        const [from, to] = [angle + (k * 360) / count, angle + ((k + 1) * 360) / count];
        pieces.push({
          points: [
            at(ro, from + half(ro)),
            [...at(ro, to - half(ro)), 0, 0, "ccw"],
            at(ri, to - half(ri)),
            [...at(ri, from + half(ri)), 0, 0, "cw"],
          ],
        });
      }
      return pieces;
    },
  ],
];

const THERMAL = form("thr#x#x#x#x#");

/**
 * A round thermal as a padstack states it: the outer circle of the ring a plane removes, with
 * the copper that stays, the disc inside the ring and the spokes, as its void. Undefined for a
 * name that is no round thermal, and for one whose spokes leave no ring.
 */
export const thermalRelief = (name: string, unit: number): BoardPad | undefined => {
  const sizes = THERMAL.exec(name)?.slice(1).map(Number);
  if (!sizes) return undefined;
  const [outer, inner, half] = [sizes[0] / 2, sizes[1] / 2, sizes[4] / 2].map(
    (size) => size * unit
  );
  const [angle, count] = [sizes[2], sizes[3]];
  if (!(count >= 1 && half > 0 && half < inner && outer > inner)) return undefined;
  const [alongInner, alongOuter] = [
    Math.sqrt(inner ** 2 - half ** 2),
    Math.sqrt(outer ** 2 - half ** 2),
  ];
  const stays: BoardPoint[] = [];
  const around: BoardPoint[] = [];
  for (let k = 0; k < count; k++) {
    const turn = ((angle + (k * 360) / count) * Math.PI) / 180;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const at = (along: number, side: number): [number, number] => [
      clean(along * cos - side * half * sin) || 0,
      clean(along * sin + side * half * cos) || 0,
    ];
    const [start, out, back] = [at(alongInner, -1), at(alongOuter, -1), at(alongOuter, 1)];
    // along the inner circle to this spoke, out one side, across its end, back the other
    stays.push(k ? [...start, 0, 0, "ccw"] : start);
    stays.push(out, [...back, 0, 0, "ccw"], at(alongInner, 1));
    around.push(k ? [...out, 0, 0, "ccw"] : out, [...back, 0, 0, "ccw"]);
  }
  stays.push([...(stays[0] as [number, number]), 0, 0, "ccw"]);
  around.push([...(around[0] as [number, number]), 0, 0, "ccw"]);
  return { shape: "polygon", points: around, voids: [stays] };
};

/**
 * The shape a standard symbol's name states: a pad, the pieces of a symbol that is several
 * areas, or undefined for a name that is no standard symbol this reader reads. `unit` is
 * micrometres to one unit of the name's sizes.
 */
export const standardSymbol = (name: string, unit: number): BoardPad | Area[] | undefined => {
  for (const [pattern, shape] of FORMS) {
    const sizes = pattern.exec(name);
    if (!sizes) continue;
    const written = sizes.slice(1).map(Number);
    return shape(
      written.map((size) => clean(size * unit)),
      written
    );
  }
  return undefined;
};
