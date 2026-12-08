/**
 * An Altium board as a Universal Board document, from the older board model its reader
 * still fills: the copper layers, the outline, the components and the net names.
 *
 * This adapter goes when the Altium reader fills the document itself, and `../model.ts`
 * with it.
 */

import type { BoardLayout } from "../model.js";
import { OUTLINE_LAYER } from "../naming.js";
import type { OutlineContour } from "../types.js";
import type { BoardPoint, UniversalBoard } from "../universal-board.js";

const ring = (contour: OutlineContour): BoardPoint[] => {
  // an open line that ends where it starts keeps its last point: that segment is drawn
  const arcs = new Map((contour.arcs ?? []).map((arc) => [arc.index, arc]));
  const points = contour.points.map(([x, y], k): BoardPoint => {
    const arc = arcs.get(k);
    return arc ? [x, y, arc.centerX, arc.centerY, arc.clockwise ? "cw" : "ccw"] : [x, y];
  });
  // an area's last point joins its first without repeating it
  const [first, last] = [points[0], points.at(-1)!];
  const repeats = points.length > 2 && first[0] === last[0] && first[1] === last[1];
  return repeats && last.length === 2 && contour.closed !== false ? points.slice(0, -1) : points;
};

export const pcbDocBoard = (layout: BoardLayout): UniversalBoard => {
  const copper = layout.copperLayers;
  const outline = (layout.outline?.contours ?? []).filter((c) => c.points.length > 1);
  const components: UniversalBoard["components"] = {};
  const footprints: NonNullable<UniversalBoard["footprints"]> = {};
  for (const c of layout.components) {
    // the document names a component by its reference designator, and a footprint by its name
    if (!c.refdes || !c.packageRef || Object.hasOwn(components, c.refdes)) continue;
    components[c.refdes] = {
      footprint: c.packageRef,
      layer: c.layer,
      x: c.x,
      y: c.y,
      rotation: c.rotation,
    };
    footprints[c.packageRef] = { pads: [] };
  }
  return {
    layers: [
      ...copper.map((l, k) => {
        // a mirrored footprint lands on the layer as far from the other side
        const opposite = copper[copper.length - 1 - k].name;
        return {
          name: l.name,
          type: "copper" as const,
          ...(opposite !== l.name ? { opposite } : {}),
        };
      }),
      ...(outline.length ? [{ name: OUTLINE_LAYER, type: "outline" as const }] : []),
    ],
    nets: Object.fromEntries(layout.nets.filter((n) => n.name).map((n) => [n.name, {}])),
    components,
    ...(Object.keys(footprints).length ? { footprints } : {}),
    ...(outline.length
      ? {
          drawings: {
            [OUTLINE_LAYER]: outline.map((c) =>
              c.closed === false ? { points: ring(c), width: 0 } : { points: ring(c) }
            ),
          },
        }
      : {}),
  };
};
