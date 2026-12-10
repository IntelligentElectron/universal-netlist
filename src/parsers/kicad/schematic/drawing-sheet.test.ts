import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { nodeFileReader } from "../../context.js";
import {
  DEFAULT_DRAWING_SHEET,
  layoutDrawingSheet,
  parseDrawingSheet,
  type DrawingSheet,
  type DrawingSheetShape,
} from "./drawing-sheet.js";
import { readDrawingSheet } from "./index.js";

const r = (v: number) => Math.round(v * 10000) / 10000;
const lines = (shapes: DrawingSheetShape[]) =>
  shapes.flatMap((s) =>
    s.kind === "line" ? [{ points: s.points.map((p) => [r(p.x), r(p.y)]), width: s.width }] : []
  );
const texts = (shapes: DrawingSheetShape[]) =>
  shapes.flatMap((s) =>
    s.kind === "text" ? [{ text: s.text, x: r(s.x), y: r(s.y), h: s.h }] : []
  );

describe("KiCad's default drawing sheet", () => {
  // kicad-cli 10's plot of an A3 page: the page is 16535 x 11693 mil, so its right edge is 419.989 mm.
  const a3 = layoutDrawingSheet(DEFAULT_DRAWING_SHEET, { width: 420, height: 297 }, true);

  it("draws the double border and the title block box as kicad-cli does", () => {
    const rects = lines(a3).filter((l) => l.points.length === 5);
    expect(rects.map((l) => l.points[0]!.concat(l.points[2]!))).toEqual([
      [299.989, 253.0022, 407.989, 285.0022],
      [10, 10, 409.989, 287.0022],
      [12, 12, 407.989, 285.0022],
    ]);
    // 0.15 mm lines plot at KiCad's thinnest schematic pen.
    expect(new Set(lines(a3).map((l) => l.width))).toEqual(new Set([0.1524]));
  });

  it("ticks every 50 mm and numbers and letters the zones up to the margin", () => {
    const top = lines(a3).filter((l) => l.points[0]![1] === 12 && l.points[1]![1] === 10);
    expect(top.map((l) => l.points[0]![0])).toEqual([60, 110, 160, 210, 260, 310, 360]);
    const numbers = texts(a3).filter((t) => t.y === 11);
    expect(numbers.map((t) => `${t.text}@${t.x}`)).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `${i}@${i * 50 - 15}`)
    );
    const left = texts(a3).filter((t) => t.x === 11);
    expect(left.map((t) => t.text)).toEqual(["A", "B", "C", "D", "E", "F"]);
    expect(left.every((t) => t.h === "middle")).toBe(true);
  });

  it("places the title block texts where kicad-cli does, left-justified and centred on their line", () => {
    const at = (text: string) => texts(a3).find((t) => t.text === text);
    expect(at("Size: ${PAPER}")).toEqual({
      text: "Size: ${PAPER}",
      x: 300.989,
      y: 280.1022,
      h: "start",
    });
    expect(at("Rev: ${REVISION}")).toMatchObject({ x: 385.989, y: 280.1022 });
    expect(at("Title: ${TITLE}")).toMatchObject({ x: 300.989, y: 276.3022 });
    expect(at("${COMMENT4}")).toMatchObject({ x: 300.989, y: 255.0022 });
  });
});

describe("a project's drawing sheet", () => {
  // A sheet of this project's own making; every position below is kicad-cli 10's plot of it on A4.
  const sheet = parseDrawingSheet(`(kicad_wks (version 20231118) (generator "pl_editor")
    (setup (textsize 2 2) (linewidth 0.3) (left_margin 8) (right_margin 12) (top_margin 6) (bottom_margin 14))
    (rect (start 0 0 ltcorner) (end 0 0))
    (line (start 20 0 ltcorner) (end 20 5 ltcorner) (linewidth 0.05) (repeat 20) (incrx 20))
    (line (start 0 30 lbcorner) (end 5 30 lbcorner) (linewidth 0.6) (repeat 20) (incry 30))
    (tbtext "A" (pos 10 3 ltcorner) (repeat 30) (incrx 20) (incrlabel 2))
    (tbtext "8" (pos 3 10 lbcorner) (justify center) (repeat 30) (incry 30))
    (tbtext "RIGHT \${TITLE}" (pos 5 5 rtcorner) (justify right top))
    (tbtext "turned" (pos 40 40 rbcorner) (rotate 90) (font (size 3 2.5) bold))
    (tbtext "first" (pos 60 20) (option page1only))
    (tbtext "later" (pos 60 25) (option notonpage1)))`);
  const first = layoutDrawingSheet(sheet, { width: 297, height: 210 }, true);
  const later = layoutDrawingSheet(sheet, { width: 297, height: 210 }, false);

  it("counts each position from its corner, inside the margins", () => {
    expect(lines(first)[0]!.points).toEqual([
      [8, 6],
      [285.0022, 6],
      [285.0022, 196.0072],
      [8, 196.0072],
      [8, 6],
    ]);
    expect(texts(first).find((t) => t.text.startsWith("RIGHT"))).toMatchObject({
      x: 280.0022,
      y: 11,
      h: "end",
    });
    const turned = first.find((s) => s.kind === "text" && s.text === "turned");
    expect(turned).toMatchObject({ angle: 90, size: 2.5, bold: true });
    expect(texts(first).find((t) => t.text === "turned")).toMatchObject({
      x: 245.0022,
      y: 156.0072,
    });
  });

  it("repeats while the start stays inside the margins, stepping labels past Z and 9", () => {
    expect(lines(first).filter((l) => l.width === 0.1524)).toHaveLength(13);
    expect(lines(first).filter((l) => l.width === 0.6)).toHaveLength(6);
    const top = texts(first).filter((t) => t.y === 9);
    expect(top.map((t) => t.text).join(" ")).toBe("A C E G I K M O Q S U W Y AA");
    const side = texts(first).filter((t) => t.x === 11);
    expect(side.map((t) => t.text).join(" ")).toBe("8 9 10 11 12 13 14");
  });

  it("draws a first-page item on the first page only, and a later-page item elsewhere", () => {
    expect(texts(first).map((t) => t.text)).toContain("first");
    expect(texts(first).map((t) => t.text)).not.toContain("later");
    expect(texts(later).map((t) => t.text)).toContain("later");
    expect(texts(later).map((t) => t.text)).not.toContain("first");
  });

  it("reads a sheet older than KiCad 6 with its % codes as text variables", () => {
    const legacy = parseDrawingSheet(
      `(page_layout (tbtext "T:%T C1:%C0 S:%S/%N 100%% %Q L:%L:" (pos 100 10)))`
    );
    expect(legacy.items[0]).toMatchObject({
      text: "T:${TITLE} C1:${COMMENT1} S:${#}/${##} 100%  L::",
    });
  });

  // kicad-cli 10 draws a text that states no size at the setup's height (the second number),
  // and takes a width or text size of 0 as the setup's.
  it("takes the setup's text height, and its defaults for a size or width of 0", () => {
    const zero = parseDrawingSheet(`(kicad_wks (version 20231118)
      (setup (textsize 3 1.5) (linewidth 0.5))
      (line (start 50 50 ltcorner) (end 100 50 ltcorner) (linewidth 0))
      (tbtext "plain" (pos 50 80 ltcorner))
      (tbtext "zero" (pos 50 90 ltcorner) (font (size 0 0))))`);
    const shapes = layoutDrawingSheet(zero, { width: 297, height: 210 }, true);
    expect(shapes[0]).toMatchObject({ kind: "line", width: 0.5 });
    expect(shapes.slice(1).map((s) => s.kind === "text" && s.size)).toEqual([1.5, 1.5]);
  });
});

describe("readDrawingSheet", () => {
  const sheet = `(kicad_wks (version 20231118) (tbtext "MINE" (pos 50 20)))`;
  const firstText = (s: DrawingSheet | undefined) =>
    s?.items.find((i) => i.kind === "text") as { text: string } | undefined;

  it("reads a file through ${KIPRJMOD} and the project's text variables", async () => {
    const dir = mkdtempSync(join(tmpdir(), "wks-"));
    mkdirSync(join(dir, "sheets"));
    writeFileSync(join(dir, "sheets", "x.kicad_wks"), sheet);
    const project = join(dir, "p.kicad_pro");
    const read = (file: string) =>
      readDrawingSheet(file, project, "", nodeFileReader, { WKS: "sheets" });
    expect(firstText(await read("${KIPRJMOD}/sheets/x.kicad_wks"))?.text).toBe("MINE");
    expect(firstText(await read("${WKS}/x.kicad_wks"))?.text).toBe("MINE");
    expect(firstText(await read("sheets/x.kicad_wks"))?.text).toBe("MINE");
    // One through a variable nobody defines, or a missing file, draws KiCad's default.
    expect(await read("${ELSEWHERE}/x.kicad_wks")).toBeUndefined();
    expect(await read("missing.kicad_wks")).toBeUndefined();
  });

  it("reads a sheet the root schematic embeds, zstd-compressed in base64", async () => {
    const data = zstdCompressSync(Buffer.from(sheet)).toString("base64");
    const root = `(kicad_sch (embedded_files (file (name "v2.kicad_wks") (type worksheet) (data |${data}|))))`;
    const read = (file: string) => readDrawingSheet(file, "/p/p.kicad_pro", root, nodeFileReader);
    expect(firstText(await read("kicad-embed://v2.kicad_wks"))?.text).toBe("MINE");
    expect(await read("kicad-embed://other.kicad_wks")).toBeUndefined();
  });
});
