import { describe, expect, it } from "vitest";
import { imageSvg, readImage } from "./image.js";
import { renderKicadSheet } from "./page-render.js";

/** A PNG header of `width` x `height` pixels, with a `pHYs` chunk when `phys` is given. */
const png = (width: number, height: number, phys?: [perUnit: number, unit: number]) => {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4, "latin1");
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr];
  if (phys) {
    const chunk = Buffer.alloc(21);
    chunk.writeUInt32BE(9, 0);
    chunk.write("pHYs", 4, "latin1");
    chunk.writeUInt32BE(phys[0], 8);
    chunk.writeUInt32BE(phys[0], 12);
    chunk[16] = phys[1];
    parts.push(chunk);
  }
  return Buffer.concat([...parts, Buffer.from([0, 0, 0, 0, 73, 68, 65, 84])]).toString("base64");
};

/** A JPEG's JFIF and frame headers for `width` x `height` pixels at `density` per `unit`. */
const jpeg = (width: number, height: number, unit: number, density: number) => {
  // APP0: length 16, "JFIF\0", version 1.1, then the unit and the densities.
  const app0 = Buffer.from("ffe000104a46494600010100000000000000", "hex");
  app0[11] = unit;
  app0.writeUInt16BE(density, 12);
  app0.writeUInt16BE(density, 14);
  const sof = Buffer.from([0xff, 0xc0, 0, 11, 8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof]).toString("base64");
};

/** A 2 x 2 bottom-up 24-bit BMP at `ppm` pixels per metre: blue, green / red, white. */
const bmp = (ppm: number) => {
  const b = Buffer.alloc(54 + 16);
  b.write("BM", 0, "latin1");
  b.writeUInt32LE(b.length, 2);
  b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14);
  b.writeInt32LE(2, 18);
  b.writeInt32LE(2, 22);
  b.writeUInt16LE(1, 26);
  b.writeUInt16LE(24, 28);
  b.writeInt32LE(ppm, 38);
  // Bottom row first, each pixel blue-green-red, each row padded to 4 bytes.
  Buffer.from([0, 0, 255, 255, 255, 255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0]).copy(b, 54);
  return b.toString("base64");
};

describe("KiCad images", () => {
  // kicad-cli 10 sizes a 40 x 20 PNG as below: 300 ppi with no pHYs, pixels per metre taken
  // as whole pixels per centimetre (3937 is 39 per cm, 99 ppi), and an unknown unit as per inch.
  it.each([
    ["no pHYs", png(40, 20), 300],
    ["pixels per metre", png(40, 20, [3937, 1]), 99],
    ["an unknown unit", png(40, 20, [150, 0]), 150],
    ["a JPEG at 96 dpi", jpeg(40, 20, 1, 96), 96],
    ["a JPEG with no unit", jpeg(40, 20, 0, 1), 300],
  ])("reads the resolution of %s as KiCad does", (_, data, ppi) => {
    expect(readImage(data)).toMatchObject({ width: 40, height: 20, ppi });
  });

  it("turns a BMP into a PNG, at its pixels per metre taken as whole pixels per centimetre", () => {
    const image = readImage(bmp(4724))!;
    expect(image).toMatchObject({ width: 2, height: 2, ppi: 119, mime: "image/png" });
    expect(Buffer.from(image.base64, "base64").readUInt32BE(0)).toBe(0x89504e47);
  });

  it("reads nothing from a truncated image, rather than failing the page", () => {
    const whole = Buffer.from(jpeg(40, 20, 1, 96), "base64");
    for (const cut of [4, 10, 16, 22]) {
      const part = whole.subarray(0, cut).toString("base64");
      expect(readImage(part)).toBeUndefined();
      expect(imageSvg(part, 0, 0, 1)).toBe("");
    }
  });

  it("centres an image on its position", () => {
    expect(imageSvg(png(40, 20, [3937, 1]), 90, 170, 1)).toContain(
      `x="84.8687" y="167.4343" width="10.2626" height="5.1313"`
    );
  });

  it("sizes an image at 300 ppi in a file older than KiCad 8, whatever it states", () => {
    const sheet = (version: number) =>
      renderKicadSheet(
        `(kicad_sch (version ${version}) (image (at 90 170) (scale 1) (data "${png(40, 20, [3937, 1])}")))`,
        { uuidPath: "/r", paper: { width: 297, height: 210 } }
      );
    expect(sheet(20230121)).toContain(`width="3.3867" height="1.6933"`);
    expect(sheet(20231120)).toContain(`width="10.2626" height="5.1313"`);
  });
});
