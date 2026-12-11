/**
 * An image a KiCad sheet or drawing sheet embeds, placed as KiCad places it:
 * centred on its position, each pixel 1/ppi inch times its scale. KiCad keeps
 * the PNG, JPEG or BMP it was given; a BMP is turned into a PNG here, since
 * an SVG image cannot be a BMP.
 */

import { deflateSync } from "node:zlib";

/** KiCad's resolution for an image that states none. */
export const DEFAULT_PPI = 300;

interface Raster {
  width: number;
  height: number;
  /** The resolution the file states, in pixels per inch, or per centimetre with `cm`. */
  resolution: number;
  cm: boolean;
  mime: string;
  data: Buffer;
}

/** A PNG's size and its `pHYs` resolution: pixels per metre are whole pixels per centimetre to KiCad. */
function png(data: Buffer): Raster | undefined {
  if (data.length < 24 || data.toString("latin1", 12, 16) !== "IHDR") return undefined;
  const raster = {
    width: data.readUInt32BE(16),
    height: data.readUInt32BE(20),
    resolution: 0,
    cm: false,
  };
  for (let at = 8; at + 17 <= data.length;) {
    const type = data.toString("latin1", at + 4, at + 8);
    if (type === "pHYs") {
      const metre = data[at + 16] === 1;
      raster.resolution = metre
        ? Math.floor(data.readUInt32BE(at + 8) / 100)
        : data.readUInt32BE(at + 8);
      raster.cm = metre;
      break;
    }
    if (type === "IDAT") break;
    at += 12 + data.readUInt32BE(at);
  }
  return { ...raster, mime: "image/png", data };
}

/** A JPEG's size from its frame header and its resolution from its JFIF header, per inch or per centimetre. */
function jpeg(data: Buffer): Raster | undefined {
  let resolution = 0;
  let cm = false;
  for (let at = 2; at + 9 < data.length && data[at] === 0xff;) {
    const marker = data[at + 1]!;
    if (
      marker === 0xe0 &&
      at + 14 <= data.length &&
      data.toString("latin1", at + 4, at + 9) === "JFIF\0"
    ) {
      const unit = data[at + 11];
      if (unit === 1 || unit === 2) {
        resolution = data.readUInt16BE(at + 12);
        cm = unit === 2;
      }
    }
    // A start-of-frame marker (not DHT, JPG or DAC) carries the size.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (at + 9 > data.length) return undefined;
      return {
        width: data.readUInt16BE(at + 7),
        height: data.readUInt16BE(at + 5),
        resolution,
        cm,
        mime: "image/jpeg",
        data,
      };
    }
    at += 2 + data.readUInt16BE(at + 2);
  }
  return undefined;
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const chunk = (type: string, body: Buffer): Buffer => {
  const typed = Buffer.concat([Buffer.from(type, "latin1"), body]);
  let c = 0xffffffff;
  for (const byte of typed) c = CRC[(c ^ byte) & 0xff]! ^ (c >>> 8);
  const out = Buffer.alloc(typed.length + 8);
  out.writeUInt32BE(body.length, 0);
  typed.copy(out, 4);
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, typed.length + 4);
  return out;
};

/**
 * An uncompressed 24- or 32-bit BMP as an opaque PNG, with its resolution
 * (pixels per metre, which KiCad takes as whole pixels per centimetre).
 * Undefined for any other BMP.
 */
function bmp(data: Buffer): Raster | undefined {
  if (data.length < 54) return undefined;
  const offset = data.readUInt32LE(10);
  const width = data.readInt32LE(18);
  const rawHeight = data.readInt32LE(22);
  const bpp = data.readUInt16LE(28);
  if (data.readUInt32LE(30) !== 0 || (bpp !== 24 && bpp !== 32) || width <= 0 || !rawHeight)
    return undefined;
  const height = Math.abs(rawHeight);
  const stride = Math.ceil((width * bpp) / 32) * 4;
  if (offset + stride * height > data.length) return undefined;
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    // Rows run bottom up unless the height is negative.
    const src = offset + stride * (rawHeight > 0 ? height - 1 - y : y);
    const dst = y * (width * 3 + 1) + 1;
    for (let x = 0; x < width; x++) {
      const p = src + (x * bpp) / 8;
      rows[dst + x * 3] = data[p + 2]!;
      rows[dst + x * 3 + 1] = data[p + 1]!;
      rows[dst + x * 3 + 2] = data[p]!;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const encoded = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return {
    width,
    height,
    resolution: Math.floor(data.readInt32LE(38) / 100),
    cm: true,
    mime: "image/png",
    data: encoded,
  };
}

/** The raster of an image's bytes, or undefined for bytes it cannot read, a truncated file included. */
function rasterOf(data: Buffer): Raster | undefined {
  try {
    return data.length > 8 && data.readUInt32BE(0) === 0x89504e47
      ? png(data)
      : data[0] === 0xff && data[1] === 0xd8
        ? jpeg(data)
        : data[0] === 0x42 && data[1] === 0x4d
          ? bmp(data)
          : undefined;
  } catch {
    return undefined;
  }
}

/** An embedded image's pixel size, its resolution as KiCad reads it, and data an SVG image can show. */
export function readImage(
  base64: string
): { width: number; height: number; ppi: number; mime: string; base64: string } | undefined {
  const data = Buffer.from(base64, "base64");
  const raster = rasterOf(data);
  if (!raster || !raster.width || !raster.height) return undefined;
  // KiCad keeps a resolution above 1, per centimetre turned to the nearest per inch.
  const ppi =
    raster.resolution > 1
      ? raster.cm
        ? Math.round(raster.resolution * 2.54)
        : raster.resolution
      : DEFAULT_PPI;
  return {
    width: raster.width,
    height: raster.height,
    ppi,
    mime: raster.mime,
    base64: raster.data === data ? base64 : raster.data.toString("base64"),
  };
}

/**
 * An embedded image (base64) centred at `x`, `y` millimetres, `scale` times its
 * size, as an SVG image; `ppi` overrides the resolution the image states.
 */
export function imageSvg(
  base64: string,
  x: number,
  y: number,
  scale: number,
  ppi?: number
): string {
  const image = readImage(base64);
  if (!image || !(scale > 0)) return "";
  const mm = (pixels: number) => (pixels / (ppi ?? image.ppi)) * 25.4 * scale;
  const w = mm(image.width);
  const h = mm(image.height);
  const n = (v: number) => String(Math.round(v * 10000) / 10000);
  return `<image x="${n(x - w / 2)}" y="${n(y - h / 2)}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="none" href="data:${image.mime};base64,${image.base64}"/>`;
}
