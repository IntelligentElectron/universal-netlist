/**
 * A KiCad drawing sheet (`.kicad_wks`): the frame and title block KiCad plots
 * on every schematic page, read from the file a project names, or KiCad's
 * default when it names none, and laid out on one page as kicad-cli lays it.
 */

import { childByTag, childrenByTag, parseSexpr, type SExpr } from "../sexpr.js";

type Node = SExpr[];

/** The page corner a position counts from, inward. */
export type Corner = "lt" | "lb" | "rt" | "rb";

interface Position {
  x: number;
  y: number;
  corner: Corner;
}

/** Every item but the first of a repeat is moved by `x`, `y` and its label stepped by `label`. */
interface Repeat {
  count: number;
  x: number;
  y: number;
  label: number;
}

type PageOption = "page1only" | "notonpage1" | undefined;

interface ItemBase {
  repeat: Repeat;
  option: PageOption;
}

export type DrawingSheetItem = ItemBase &
  (
    | { kind: "line" | "rect"; start: Position; end: Position; width?: number }
    | {
        kind: "text";
        text: string;
        pos: Position;
        size?: number;
        bold: boolean;
        italic: boolean;
        h: "start" | "middle" | "end";
        v: "top" | "middle" | "bottom";
        angle: number;
      }
    | { kind: "bitmap"; pos: Position; scale: number; png: string }
  );

export interface DrawingSheet {
  margins: { left: number; right: number; top: number; bottom: number };
  textSize: number;
  lineWidth: number;
  items: DrawingSheetItem[];
}

const once: Repeat = { count: 1, x: 0, y: 0, label: 1 };
const rb = (x: number, y: number): Position => ({ x, y, corner: "rb" });
const line = (kind: "line" | "rect", start: Position, end: Position, repeat = once) =>
  ({ kind, start, end, repeat, option: undefined }) as const;
const text = (
  value: string,
  pos: Position,
  more: Partial<Extract<DrawingSheetItem, { kind: "text" }>> = {}
): DrawingSheetItem => ({
  kind: "text",
  text: value,
  pos,
  bold: false,
  italic: false,
  h: "start",
  v: "middle",
  angle: 0,
  repeat: once,
  option: undefined,
  ...more,
});

/**
 * KiCad's default drawing sheet, the one kicad-cli draws when a project names
 * none or names a file it cannot read: a double border with a tick every 50 mm,
 * numbered along the top and bottom and lettered down both sides, and the
 * title block in the bottom right corner. Positions are millimetres in from the
 * corner each names, the margins 10 mm. Measured from kicad-cli 10's plots.
 */
export const DEFAULT_DRAWING_SHEET: DrawingSheet = {
  margins: { left: 10, right: 10, top: 10, bottom: 10 },
  textSize: 1.5,
  lineWidth: 0.15,
  items: [
    line("rect", rb(110, 34), rb(2, 2)),
    line("rect", { x: 0, y: 0, corner: "lt" }, rb(0, 0), { count: 2, x: 2, y: 2, label: 1 }),
    ...(["lt", "lb"] as const).flatMap((corner) => [
      line("line", { x: 50, y: 2, corner }, { x: 50, y: 0, corner }, { ...once, count: 30, x: 50 }),
      text("1", { x: 25, y: 1, corner }, { size: 1.3, repeat: { ...once, count: 100, x: 50 } }),
    ]),
    ...(["lt", "rt"] as const).flatMap((corner) => [
      line("line", { x: 0, y: 50, corner }, { x: 2, y: 50, corner }, { ...once, count: 30, y: 50 }),
      text(
        "A",
        { x: 1, y: 25, corner },
        { size: 1.3, h: "middle", repeat: { ...once, count: 100, y: 50 } }
      ),
    ]),
    text("Date: ${ISSUE_DATE}", rb(87, 6.9)),
    line("line", rb(110, 5.5), rb(2, 5.5)),
    text("${KICAD_VERSION}", rb(109, 4.1)),
    line("line", rb(110, 8.5), rb(2, 8.5)),
    text("Rev: ${REVISION}", rb(24, 6.9), { bold: true }),
    text("Size: ${PAPER}", rb(109, 6.9)),
    text("Id: ${#}/${##}", rb(24, 4.1)),
    line("line", rb(110, 12.5), rb(2, 12.5)),
    text("Title: ${TITLE}", rb(109, 10.7), { size: 2, bold: true, italic: true }),
    text("File: ${FILENAME}", rb(109, 14.3)),
    line("line", rb(110, 18.5), rb(2, 18.5)),
    text("Sheet: ${SHEETPATH}", rb(109, 17)),
    text("${COMPANY}", rb(109, 20), { bold: true }),
    ...[1, 2, 3, 4].map((i) => text(`\${COMMENT${i}}`, rb(109, 20 + 3 * i))),
    line("line", rb(90, 8.5), rb(90, 5.5)),
    line("line", rb(26, 8.5), rb(26, 2)),
  ],
};

const num = (node: SExpr | undefined, fallback = 0): number => {
  const value = typeof node === "string" ? Number(node) : NaN;
  return Number.isFinite(value) ? value : fallback;
};

const CORNERS: Record<string, Corner> = {
  ltcorner: "lt",
  lbcorner: "lb",
  rtcorner: "rt",
  rbcorner: "rb",
};

const position = (node: Node | undefined): Position => ({
  x: num(node?.[1]),
  y: num(node?.[2]),
  corner: CORNERS[String(node?.[3])] ?? "rb",
});

/**
 * The `%` codes of a drawing sheet older than KiCad 6, as the text variables
 * KiCad reads them as. KiCad draws any other as nothing, `%L` (a board's
 * layer) included.
 */
const LEGACY: Record<string, string> = {
  D: "ISSUE_DATE",
  R: "REVISION",
  K: "KICAD_VERSION",
  Z: "PAPER",
  S: "#",
  N: "##",
  F: "FILENAME",
  P: "SHEETPATH",
  Y: "COMPANY",
  T: "TITLE",
};
const legacyText = (s: string): string =>
  s.replace(/%(C(\d)|.)/g, (_raw, code: string, digit?: string) =>
    digit !== undefined
      ? `\${COMMENT${Number(digit) + 1}}`
      : code === "%"
        ? "%"
        : LEGACY[code]
          ? `\${${LEGACY[code]}}`
          : ""
  );

/** An embedded image's PNG as base64: `|base64|` or quoted base64 in `data`, or hex bytes in `pngdata`. */
const bitmapPng = (node: Node): string => {
  const data = childByTag(node, "data");
  if (data) return data.slice(1).map(String).join("").replace(/[|\s]/g, "");
  const hex = childrenByTag(childByTag(node, "pngdata"), "data")
    .flatMap((d) => d.slice(1).map(String))
    .join("")
    .replace(/\s/g, "");
  return hex ? Buffer.from(hex, "hex").toString("base64") : "";
};

/** A `.kicad_wks` file (or its older `page_layout` form), read as KiCad reads it. */
export function parseDrawingSheet(content: string): DrawingSheet {
  const root = parseSexpr(content)[0];
  if (!Array.isArray(root) || (root[0] !== "kicad_wks" && root[0] !== "page_layout"))
    throw new Error("Not a KiCad drawing sheet");
  // Files before KiCad 6 (version 20210606) write their variables as % codes.
  const legacy = num(childByTag(root, "version")?.[1]) < 20210606;
  const setup = childByTag(root, "setup");
  const setting = (tag: string, fallback: number, index = 1) =>
    num(childByTag(setup, tag)?.[index] ?? childByTag(setup, tag)?.[1], fallback);
  const sheet: DrawingSheet = {
    margins: {
      left: setting("left_margin", 10),
      right: setting("right_margin", 10),
      top: setting("top_margin", 10),
      bottom: setting("bottom_margin", 10),
    },
    // `(textsize width height)`: the height sizes the text.
    textSize: setting("textsize", 1.5, 2),
    lineWidth: setting("linewidth", 0.15),
    items: [],
  };
  for (const item of root) {
    if (!Array.isArray(item)) continue;
    const repeat: Repeat = {
      count: Math.max(1, num(childByTag(item, "repeat")?.[1], 1)),
      x: num(childByTag(item, "incrx")?.[1]),
      y: num(childByTag(item, "incry")?.[1]),
      label: num(childByTag(item, "incrlabel")?.[1], 1),
    };
    const optionNode = childByTag(item, "option");
    const option: PageOption = optionNode?.includes("page1only")
      ? "page1only"
      : optionNode?.includes("notonpage1")
        ? "notonpage1"
        : undefined;
    const base = { repeat, option };
    if (item[0] === "line" || item[0] === "rect") {
      // A width or text size of 0 is the setup's, as KiCad reads it.
      const width = num(childByTag(item, "linewidth")?.[1]);
      sheet.items.push({
        ...base,
        kind: item[0],
        start: position(childByTag(item, "start")),
        end: position(childByTag(item, "end")),
        ...(width > 0 ? { width } : {}),
      });
    } else if (item[0] === "tbtext") {
      const font = childByTag(item, "font") ?? [];
      const height = num(childByTag(font, "size")?.[2] ?? childByTag(font, "size")?.[1]);
      const justify = childByTag(item, "justify") ?? [];
      const raw = String(item[1] ?? "");
      sheet.items.push({
        ...base,
        kind: "text",
        text: legacy ? legacyText(raw) : raw,
        pos: position(childByTag(item, "pos")),
        ...(height > 0 ? { size: height } : {}),
        bold: font.includes("bold"),
        italic: font.includes("italic"),
        h: justify.includes("center") ? "middle" : justify.includes("right") ? "end" : "start",
        v: justify.includes("top") ? "top" : justify.includes("bottom") ? "bottom" : "middle",
        angle: num(childByTag(item, "rotate")?.[1]),
      });
    } else if (item[0] === "bitmap") {
      const png = bitmapPng(item);
      if (png)
        sheet.items.push({
          ...base,
          kind: "bitmap",
          pos: position(childByTag(item, "pos")),
          scale: num(childByTag(item, "scale")?.[1], 1),
          png,
        });
    }
  }
  return sheet;
}

/** One drawn piece of a drawing sheet, in the page's millimetres (y down). */
export type DrawingSheetShape =
  | { kind: "line"; points: { x: number; y: number }[]; width: number }
  | {
      kind: "text";
      text: string;
      x: number;
      y: number;
      size: number;
      bold: boolean;
      italic: boolean;
      h: "start" | "middle" | "end";
      v: "top" | "middle" | "bottom";
      angle: number;
    }
  | { kind: "bitmap"; x: number; y: number; scale: number; png: string };

/** KiCad's thinnest plotted line on a schematic, 6 mil: thinner drawing-sheet lines plot at it. */
const MIN_PEN = 0.1524;

/**
 * The drawing sheet laid out on a page `paper` millimetres in size, on the
 * page that is first in the design or not. KiCad keeps its named page sizes
 * in whole mils, so their corners are those of the size in whole mils; a
 * `User` size is kept as given. A repeated item past its
 * first is left out when its start lies outside the margins, as KiCad does,
 * and a repeated text's last letter or number steps with each copy.
 */
export function layoutDrawingSheet(
  sheet: DrawingSheet,
  paper: { width: number; height: number; name?: string },
  firstPage: boolean
): DrawingSheetShape[] {
  const mils = (mm: number) => (paper.name === "User" ? mm : Math.round(mm / 0.0254) * 0.0254);
  const lt = { x: sheet.margins.left, y: sheet.margins.top };
  const rbc = {
    x: mils(paper.width) - sheet.margins.right,
    y: mils(paper.height) - sheet.margins.bottom,
  };
  const place = (p: Position, repeat: Repeat, i: number) => {
    const x = p.x + repeat.x * i;
    const y = p.y + repeat.y * i;
    switch (p.corner) {
      case "lt":
        return { x: lt.x + x, y: lt.y + y };
      case "lb":
        return { x: lt.x + x, y: rbc.y - y };
      case "rt":
        return { x: rbc.x - x, y: lt.y + y };
      default:
        return { x: rbc.x - x, y: rbc.y - y };
    }
  };
  const inside = (q: { x: number; y: number }) =>
    q.x >= lt.x && q.x <= rbc.x && q.y >= lt.y && q.y <= rbc.y;
  const out: DrawingSheetShape[] = [];
  for (const item of sheet.items) {
    if ((item.option === "page1only" && !firstPage) || (item.option === "notonpage1" && firstPage))
      continue;
    for (let i = 0; i < item.repeat.count; i++) {
      const start = place("start" in item ? item.start : item.pos, item.repeat, i);
      if (i > 0 && !inside(start)) continue;
      if ("start" in item) {
        const end = place(item.end, item.repeat, i);
        const width = Math.max(item.width ?? sheet.lineWidth, MIN_PEN);
        const points =
          item.kind === "line"
            ? [start, end]
            : [start, { x: end.x, y: start.y }, end, { x: start.x, y: end.y }, start];
        out.push({ kind: "line", points, width });
      } else if (item.kind === "text") {
        const label =
          item.repeat.count > 1 ? stepLabel(item.text, i * item.repeat.label) : item.text;
        out.push({
          kind: "text",
          text: label,
          x: start.x,
          y: start.y,
          size: item.size ?? sheet.textSize,
          bold: item.bold,
          italic: item.italic,
          h: item.h,
          v: item.v,
          angle: item.angle,
        });
      } else {
        out.push({ kind: "bitmap", x: start.x, y: start.y, scale: item.scale, png: item.png });
      }
    }
  }
  return out;
}

/**
 * A repeated text's label: a last digit counts up as a number (9, 10), a last
 * capital letter as columns are lettered (Z, AA), any other last character by
 * its code.
 */
const stepLabel = (text: string, step: number): string => {
  if (!text || !step) return text;
  const last = text.at(-1)!;
  const head = text.slice(0, -1);
  if (last >= "0" && last <= "9") return `${head}${Number(last) + step}`;
  if (last >= "A" && last <= "Z") {
    let letters = "";
    for (let i = last.charCodeAt(0) - 65 + step; i >= 0; i = Math.floor(i / 26) - 1)
      letters = String.fromCharCode(65 + (i % 26)) + letters;
    return head + letters;
  }
  return `${head}${String.fromCharCode(last.charCodeAt(0) + step)}`;
};
