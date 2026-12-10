/**
 * The pixels of a PNG, decoded by resvg itself: an SVG holding the PNG as its one image.
 */
import { Resvg } from "@resvg/resvg-wasm";
import { rasterizeSvg } from "../../src/render/rasterize.js";

/** RGBA bytes of an SVG drawn `width` pixels wide, through the same WASM the tools use. */
export const svgPixels = async (svg: string, width: number): Promise<Uint8Array> => {
  // loads the WASM once
  await rasterizeSvg('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>', 1);
  return new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().pixels;
};

/** RGBA bytes of a base64 PNG of the given size. */
export const pngPixels = (png: string, width: number, height: number): Promise<Uint8Array> =>
  svgPixels(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}"><image width="${width}" height="${height}" xlink:href="data:image/png;base64,${png}"/></svg>`,
    width
  );

/** How many different colours the pixels hold, counted up to `cap`. */
export const colourCount = (pixels: Uint8Array, cap = 16): number => {
  const seen = new Set<number>();
  const view = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  for (let k = 0; k + 3 < pixels.length && seen.size < cap; k += 4) seen.add(view.getUint32(k));
  return seen.size;
};
