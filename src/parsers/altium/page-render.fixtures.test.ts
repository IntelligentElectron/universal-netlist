/**
 * Real sheets drawn whole: what each one draws, and that the SVG is one resvg reads.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { rasterizeSvg } from "../../render/rasterize.js";
import { readDocument } from "./document.js";
import { renderAltiumSheet, textWidth } from "./page-render.js";
import { parseAltiumPages, sheetSize } from "./pages.js";
import { RECORD_TYPES } from "./types.js";

const FIXTURES = path.resolve(__dirname, "../../../test/fixtures/altium");
const Q23 = path.join(FIXTURES, "qfsae-harness/q23-harness");
const PEDALBOX = path.join(Q23, "Pedalbox.SchDoc");
const MISKO3_MCU = path.join(FIXTURES, "misko3/MCU.SchDoc");
const LIME_DDR2 = path.join(FIXTURES, "LimeSDR-USB/hardware/plug/1v2/Schematics/10_DDR2.SchDoc");

/** A sheet's SVG, drawn as the page tools draw it, without project parameters. */
const drawSheet = (file: string): string => {
  const { records } = readDocument(file, readFileSync(file)).hierarchical;
  const sheet = records.find((r) => r.RECORD === RECORD_TYPES.SHEET);
  return renderAltiumSheet(records, sheetSize(sheet), (d) => d, {});
};

describe.skipIf(!existsSync(PEDALBOX))("Altium sheets drawn from fixtures", () => {
  it("shows the title block's =title as the document name its sheet parameter names", async () => {
    // Title is written =DocumentName; Altium's print of this sheet shows Pedalbox.SchDoc.
    const { pages, svgs } = await parseAltiumPages(path.join(Q23, "q23-harness.PrjPcb"), {}, true);
    const index = pages.findIndex((p) => p.page === "Pedalbox.SchDoc");
    expect(svgs[index]).toContain(">Pedalbox.SchDoc<");
    // The page view reads it the same way: its name, its title field and no raw =... note.
    const view = pages[index]!;
    expect(view.name).toBe("Pedalbox.SchDoc");
    expect(view.title_block?.fields.Title).toBe("Pedalbox.SchDoc");
    expect(view.text_notes.some((note) => note.text.startsWith("="))).toBe(false);
  });

  it("draws each embedded bitmap as a PNG, which resvg reads", async () => {
    const svg = drawSheet(PEDALBOX);
    // Five embedded pictures of connectors; the template's linked logo is not in the file.
    expect(svg.match(/<image [^>]*xlink:href="data:image\/png;base64,/g)).toHaveLength(5);
    const png = await rasterizeSvg(svg, 400);
    expect(png.width).toBe(400);
  });

  it("draws harness connectors, their entries and types, and harness lines", () => {
    const svg = drawSheet(PEDALBOX);
    // Four connectors, each a brace in the record's colour, three entries and a type.
    expect(svg.match(/stroke="#8f9ec9"/g)).toHaveLength(4);
    expect(svg.match(/fill="#edf2fb" stroke="none"/g)).toHaveLength(4);
    expect(svg.match(/>SEN_5V</g)).toHaveLength(4);
    expect(svg.match(/>3WIRE_PSG_SENSOR</g)).toHaveLength(4);
    expect(svg.match(/<circle [^>]*fill="#003a70"/g)).toHaveLength(12);
    // ECU's one harness line runs from the CAN connector to its port, thick and light blue.
    const ecu = drawSheet(path.join(Q23, "ECU.SchDoc"));
    expect(
      ecu.match(/d="M420 [\d.]+L410 [\d.]+" fill="none" stroke="#adbce7" stroke-width="3"/g)
    ).toHaveLength(1);
  });

  it.skipIf(!existsSync(LIME_DDR2))(
    "draws the not-logic crosses of the pins its parts show",
    () => {
      // The sheet writes the cross on 20 pins, half of them on a part this sheet does not show.
      const crosses = drawSheet(LIME_DDR2).match(
        /d="M[\d.]+ [\d.]+L[\d.]+ [\d.]+M[\d.]+ [\d.]+L[\d.]+ [\d.]+" fill="none" stroke="#[0-9a-f]+" stroke-width="0.5"/g
      );
      expect(crosses).toHaveLength(10);
    }
  );

  it("wraps a note's text inside the note, at its margin", () => {
    const svg = drawSheet(PEDALBOX);
    // The note spans x 780 to 920 and writes TextMargin=5: four lines on the vendor's print.
    const note = /<text[^>]*>(<tspan x="785"[^<]*>NOTE: Series.*?)<\/text>/.exec(svg)?.[1] ?? "";
    const lines = [...note.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((m) => m[1]!);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const line of lines) expect(textWidth(line, 7.5)).toBeLessThanOrEqual(130);
    expect(lines.join(" ")).toBe(
      "NOTE: Series resistors between SEN_5V and SEN_0V may be required to get the desired voltage range for APPS of 1-5V"
    );
  });

  it.skipIf(!existsSync(MISKO3_MCU))(
    "draws a sheet whose text holds a control character",
    async () => {
      // A text on this sheet holds a character XML cannot hold; resvg refused the whole drawing.
      const png = await rasterizeSvg(drawSheet(MISKO3_MCU), 400);
      expect(png.width).toBe(400);
    }
  );
});
