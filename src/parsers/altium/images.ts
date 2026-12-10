/**
 * Images a sheet embeds (docs/altium-format.md, Images): the `Storage` stream holds them,
 * each zlib-compressed under the name an image record's `FileName` gives, and every one is a
 * Windows bitmap. A drawing needs a format an SVG renderer reads, so a bitmap becomes a PNG.
 */

import { deflateSync, inflateSync } from "node:zlib";

/** The marker that opens each image in the `Storage` stream. */
const IMAGE_TAG = 0xd0;

/** Largest bitmap decoded, in pixels: 64 MB of RGBA. */
const MAX_PIXELS = 16e6;

/**
 * The images of a `Storage` stream by lower-case name, still compressed. The stream is a
 * header record, then per image a record: the tag, a name of one length byte and that many
 * bytes, a 32-bit size, and the zlib data.
 */
export const readStoredImages = (storage: Buffer): Map<string, Buffer> => {
  const images = new Map<string, Buffer>();
  const recordLength = (at: number) => storage.readUInt32LE(at) & 0xffffff;
  let at = 4 + recordLength(0);
  while (at + 4 <= storage.length) {
    const record = storage.subarray(at + 4, at + 4 + recordLength(at));
    at += 4 + recordLength(at);
    if (record[0] !== IMAGE_TAG || record.length < 2) continue;
    const nameLength = record[1]!;
    if (record.length < 6 + nameLength) continue;
    const name = record.subarray(2, 2 + nameLength).toString("latin1");
    const size = record.readUInt32LE(2 + nameLength);
    images.set(name.toLowerCase(), record.subarray(6 + nameLength, 6 + nameLength + size));
  }
  return images;
};

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

const crc32 = (bytes: Buffer): number => {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type: string, data: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
};

/** An RGBA image as a PNG. */
const encodePng = (width: number, height: number, rgba: Buffer): Buffer => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const rows = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++)
    rgba.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

/** A channel `mask` selects, scaled to 0 to 255. */
const channel = (pixel: number, mask: number): number => {
  if (!mask) return 0;
  const shift = 31 - Math.clz32(mask & -mask); // the mask's lowest set bit
  return Math.round((((pixel & mask) >>> shift) * 255) / (mask >>> shift));
};

/**
 * A Windows bitmap (`BM`, an info header of 40 bytes or more) as RGBA: 1, 4 and 8 bits with
 * a palette, 16 and 32 bits uncompressed or with channel masks, 24 bits. A 32-bit bitmap whose
 * fourth bytes are all zero is opaque. Undefined for anything else.
 */
export const decodeBmp = (
  bmp: Buffer
): { width: number; height: number; rgba: Buffer } | undefined => {
  if (bmp.length < 54 || bmp.toString("latin1", 0, 2) !== "BM") return undefined;
  const pixels = bmp.readUInt32LE(10);
  const headerSize = bmp.readUInt32LE(14);
  const width = bmp.readInt32LE(18);
  const rawHeight = bmp.readInt32LE(22);
  const bits = bmp.readUInt16LE(28);
  const compression = bmp.readUInt32LE(30);
  const height = Math.abs(rawHeight);
  if (headerSize < 40 || width <= 0 || height === 0 || width * height > MAX_PIXELS)
    return undefined;
  if (compression !== 0 && !(compression === 3 && (bits === 16 || bits === 32))) return undefined;
  if (compression === 3 && bmp.length < 66) return undefined; // the three channel masks
  if (![1, 4, 8, 16, 24, 32].includes(bits)) return undefined;
  const stride = Math.floor((bits * width + 31) / 32) * 4;
  if (pixels + stride * height > bmp.length) return undefined;
  const paletteAt = 14 + headerSize;
  const colours = bits <= 8 ? bmp.readUInt32LE(46) || 1 << bits : 0;
  const masks =
    compression === 3
      ? [bmp.readUInt32LE(54), bmp.readUInt32LE(58), bmp.readUInt32LE(62)]
      : bits === 16
        ? [0x7c00, 0x03e0, 0x001f]
        : undefined;
  const rgba = Buffer.alloc(width * height * 4);
  let anyAlpha = false;
  for (let y = 0; y < height; y++) {
    const row = pixels + (rawHeight > 0 ? height - 1 - y : y) * stride;
    for (let x = 0; x < width; x++) {
      const out = (y * width + x) * 4;
      let r: number, g: number, b: number;
      let a = 255;
      if (bits <= 8) {
        const byte = bmp[row + ((x * bits) >> 3)]!;
        const index = (byte >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1);
        const at = paletteAt + 4 * Math.min(index, colours - 1);
        [b, g, r] = [bmp[at] ?? 0, bmp[at + 1] ?? 0, bmp[at + 2] ?? 0];
      } else if (masks) {
        const pixel = bits === 16 ? bmp.readUInt16LE(row + x * 2) : bmp.readUInt32LE(row + x * 4);
        [r, g, b] = masks.map((mask) => channel(pixel, mask)) as [number, number, number];
      } else {
        const at = row + x * (bits / 8);
        [b, g, r] = [bmp[at]!, bmp[at + 1]!, bmp[at + 2]!];
        if (bits === 32) {
          a = bmp[at + 3]!;
          anyAlpha ||= a !== 0;
        }
      }
      rgba[out] = r;
      rgba[out + 1] = g;
      rgba[out + 2] = b;
      rgba[out + 3] = a;
    }
  }
  if (bits === 32 && !masks && !anyAlpha) for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  return { width, height, rgba };
};

/** A stored image as a PNG data URI, or undefined when it is no bitmap this reads. */
export const imageDataUri = (compressed: Buffer): string | undefined => {
  let bmp: Buffer;
  try {
    bmp = inflateSync(compressed, { maxOutputLength: 64 + MAX_PIXELS * 4 });
  } catch {
    return undefined;
  }
  let image: ReturnType<typeof decodeBmp>;
  try {
    image = decodeBmp(bmp);
  } catch {
    return undefined; // a bitmap shorter than its header says draws as nothing, never fails the page
  }
  return image
    ? `data:image/png;base64,${encodePng(image.width, image.height, image.rgba).toString("base64")}`
    : undefined;
};
