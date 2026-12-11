import { deflateSync, inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { decodeBmp, imageDataUri, readStoredImages } from "./images.js";

/** A bottom-up bitmap of `bits` per pixel: `rows` top row first, `palette` as BGRA quads. */
const bmp = (
  bits: number,
  width: number,
  rows: number[][],
  palette: number[][] = [],
  masks?: number[]
): Buffer => {
  const stride = Math.floor((bits * width + 31) / 32) * 4;
  const extra = (masks?.length ?? 0) * 4 + palette.length * 4;
  const pixels = 54 + extra;
  const out = Buffer.alloc(pixels + stride * rows.length);
  out.write("BM", 0, "latin1");
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(pixels, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(rows.length, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(bits, 28);
  out.writeUInt32LE(masks ? 3 : 0, 30);
  out.writeUInt32LE(palette.length, 46);
  masks?.forEach((m, i) => out.writeUInt32LE(m, 54 + i * 4));
  palette.forEach((q, i) => Buffer.from(q).copy(out, 54 + (masks?.length ?? 0) * 4 + i * 4));
  rows.forEach((row, y) => Buffer.from(row).copy(out, pixels + (rows.length - 1 - y) * stride));
  return out;
};

const pixel = (image: { rgba: Buffer; width: number }, x: number, y: number) => [
  ...image.rgba.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4),
];

describe("decodeBmp", () => {
  it("reads 24-bit rows bottom-up, blue first, opaque", () => {
    const image = decodeBmp(
      bmp(24, 1, [
        [0, 0, 255],
        [255, 0, 0],
      ])
    )!;
    expect(pixel(image, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(image, 0, 1)).toEqual([0, 0, 255, 255]);
  });

  it("reads an 8-bit and a 4-bit palette", () => {
    const palette = [
      [0, 0, 0, 0],
      [0, 255, 0, 0],
    ];
    expect(pixel(decodeBmp(bmp(8, 1, [[1]], palette))!, 0, 0)).toEqual([0, 255, 0, 255]);
    const four = decodeBmp(bmp(4, 2, [[0x10]], palette))!;
    expect([pixel(four, 0, 0), pixel(four, 1, 0)]).toEqual([
      [0, 255, 0, 255],
      [0, 0, 0, 255],
    ]);
  });

  it("keeps a 32-bit alpha only when some pixel writes one", () => {
    expect(pixel(decodeBmp(bmp(32, 1, [[10, 20, 30, 0]]))!, 0, 0)).toEqual([30, 20, 10, 255]);
    const alpha = decodeBmp(bmp(32, 2, [[10, 20, 30, 0, 1, 2, 3, 128]]))!;
    expect(pixel(alpha, 0, 0)[3]).toBe(0);
    expect(pixel(alpha, 1, 0)[3]).toBe(128);
  });

  it("reads 16-bit channel masks", () => {
    // 5-6-5: pure green is 0x07e0.
    const image = decodeBmp(bmp(16, 1, [[0xe0, 0x07]], [], [0xf800, 0x07e0, 0x001f]))!;
    expect(pixel(image, 0, 0)).toEqual([0, 255, 0, 255]);
  });

  it("refuses what is no bitmap", () => {
    expect(
      decodeBmp(Buffer.from("not a bitmap at all, but long enough to have a header....."))
    ).toBe(undefined);
  });

  it("refuses a masked bitmap too short to hold its masks, and one too large", () => {
    const masked = bmp(16, 1, [[0xe0, 0x07]], [], [0xf800, 0x07e0, 0x001f]);
    // Pixels said to start at 54, where the masks belong, and the file ending at 58.
    const short = Buffer.from(masked.subarray(0, 58));
    short.writeUInt32LE(54, 10);
    expect(decodeBmp(short)).toBe(undefined);
    const huge = bmp(24, 1, [[0, 0, 0]]);
    huge.writeInt32LE(5000, 18);
    huge.writeInt32LE(5000, 22);
    expect(decodeBmp(huge)).toBe(undefined);
  });

  it("draws nothing, rather than failing, for a bitmap shorter than it says", () => {
    const short = bmp(8, 2, [[1, 1]], [[0, 0, 0, 0]]);
    short.writeUInt32LE(70, 46); // a palette of 70 colours the file does not hold
    expect(imageDataUri(deflateSync(short.subarray(0, 54)))).toBe(undefined);
  });
});

describe("readStoredImages and imageDataUri", () => {
  it("finds an image by name and turns it into a PNG", () => {
    const data = deflateSync(bmp(24, 1, [[0, 0, 255]]));
    const header = Buffer.from("|HEADER=Icon storage|Weight=1\0", "latin1");
    const name = Buffer.from("Logo", "latin1");
    const body = Buffer.concat([
      Buffer.from([0xd0, name.length]),
      name,
      Buffer.from(new Uint32Array([data.length]).buffer),
      data,
    ]);
    const length = (b: Buffer) => Buffer.from(new Uint32Array([b.length]).buffer);
    const stream = Buffer.concat([length(header), header, length(body), body]);
    const stored = readStoredImages(stream).get("logo")!;
    expect(inflateSync(stored).toString("latin1", 0, 2)).toBe("BM");
    const uri = imageDataUri(stored)!;
    expect(uri.startsWith("data:image/png;base64,iVBORw0KGgo")).toBe(true);
  });
});
