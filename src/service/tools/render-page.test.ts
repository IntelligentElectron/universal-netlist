import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DsnReader } from "../../parsers/cadence/dsn/dsn-reader.js";
import { parsePage } from "../../parsers/cadence/dsn/page-parser.js";
import { parseLibraryStream } from "../../parsers/cadence/dsn/library-parser.js";
import { placedSymbol, placement } from "../../parsers/cadence/dsn/symbol-graphics.js";
import type { PageView } from "../../pages/page-view.js";
import { readCacheSymbols } from "../../parsers/cadence/dsn/symbol-graphics.js";
import { callTool } from "../../tools/index.js";
import { cropSvg, fitWidth, focusBox, MAX_SIDE } from "./render-page.js";
import { rasterizeSvg } from "../../render/rasterize.js";
import { loadPages } from "./pages.js";
import { parserContextFromEnvironment } from "../../parsers/context.js";

const FIXTURES = join(import.meta.dirname, "../../../test/fixtures/cadence");
const MULTIO = join(FIXTURES, "multio/MULTIO.DSN");
const META_CARRIER = join(FIXTURES, "parallella-meta-carrier/meta_carrier_sch_rev1.dsn");
// Caches R.Normal twice, drawn vertical (DISCRETE.OLB) and horizontal (ANALOG.OLB).
const DIGITAL_CONVERTOR = join(FIXTURES, "digital-convertor/DIGITAL_CONVERTOR.DSN");

describe("symbol placement", () => {
  it.each([MULTIO, META_CARRIER, DIGITAL_CONVERTOR])(
    "puts every cached pin's hot point on the page pin it draws (%s)",
    (design) => {
      const ole = new DsnReader(readFileSync(design));
      const symbols = readCacheSymbols(ole.readStreamByPath("Cache"));
      const { strLst } = parseLibraryStream(ole.readStreamByPath("Library"));
      let checked = 0;
      for (const entry of ole.listAllEntries()) {
        if (!/^Views\/[^/]+\/Pages\//.test(entry.path) || entry.entry.type !== 2) continue;
        for (const inst of parsePage(ole.readStreamByPath(entry.path)).placedInstances) {
          if (inst.libraryIdx !== undefined) inst.library = strLst[inst.libraryIdx];
          const sym = placedSymbol(inst, symbols);
          if (!sym) continue;
          const t = placement(sym.box, inst.locX, inst.locY, inst.rotation, inst.mirrored);
          const [p1, p2] = sym.pins;
          const inline =
            inst.t0x10s.length === 2 &&
            sym.pins.length === 2 &&
            p1 &&
            p2 &&
            (p1.hotX - p1.startX) * (p2.hotX - p2.startX) +
              (p1.hotY - p1.startY) * (p2.hotY - p2.startY) <
              0;
          if (inline) {
            // A two-terminal body lies between its pins: each pin's inner end is on the line between them.
            const [a, b] = inst.t0x10s.map((p) => [p.pointX, p.pointY]);
            for (const pin of sym.pins) {
              const [x, y] = t([pin!.startX, pin!.startY]);
              const cross = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
              const along = (x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1]);
              const length = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
              expect(cross === 0 && along >= 0 && along <= length, `${inst.reference} body`).toBe(
                true
              );
            }
          }
          for (const pin of inst.t0x10s) {
            const drawn = sym.pins[pin.pinIndex - 1];
            if (!drawn) continue;
            expect(t([drawn.hotX, drawn.hotY]), `${inst.reference}.${pin.pinIndex}`).toEqual([
              pin.pointX,
              pin.pointY,
            ]);
            checked++;
          }
        }
      }
      expect(checked).toBeGreaterThan(40);
    },
    60_000
  );
});

describe("focus", () => {
  const view = {
    parts: [
      {
        refdes: "R1",
        box: [100, 100, 120, 160],
        pins: [{ number: "1", x: 110, y: 90, net: "VCC" }],
      },
    ],
    wires: [{ x1: 110, y1: 90, x2: 300, y2: 90, bus: false, net: "VCC" }],
    ports: [],
    globals: [],
    off_page_connectors: [],
  } as unknown as PageView;

  it("covers a part's box and pins, or everything on a net", () => {
    expect(focusBox(view, "r1")).toEqual([100, 90, 120, 160]);
    expect(focusBox(view, "VCC")).toEqual([110, 90, 300, 90]);
    expect(focusBox(view, "GND")).toBeUndefined();
  });

  it("narrows the drawing's view to the box with a margin", () => {
    const svg = '<svg viewBox="0 0 11000 8500" width="11000" height="8500"></svg>';
    expect(cropSvg(svg, [1000, 900, 1200, 1600])).toBe(
      '<svg viewBox="600 500 1000 1500" width="1000" height="1500"></svg>'
    );
  });
});

describe("image size", () => {
  it("scales a tall sheet down until its longer side fits", async () => {
    // A user sheet 457 mm wide and 3000 mm tall, in mils.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 17992 118110" width="17992" height="118110"><rect width="17992" height="118110" fill="#fff"/></svg>`;
    const png = await rasterizeSvg(svg, fitWidth(svg, Math.round(17.992 * 180)));
    expect(png.height).toBeLessThanOrEqual(MAX_SIDE);
    expect(png.height).toBeGreaterThan(MAX_SIDE - 10);
  });

  it("keeps a wide sheet within the limit and a small one as asked", () => {
    expect(fitWidth('<svg viewBox="0 0 46811 33110">', 8426)).toBe(MAX_SIDE);
    expect(fitWidth('<svg viewBox="0 0 11693 8268">', 2105)).toBe(2105);
  });
});

describe("render_page", () => {
  it("returns a PNG of a page and of one part", async () => {
    for (const focus of [undefined, "Q1"]) {
      const result = (await callTool("render_page", {
        schematic: MULTIO,
        page: "P1: PI",
        ...(focus ? { focus } : {}),
      })) as { width: number; image: { mimeType: string; data: string } };
      expect(result.image.mimeType).toBe("image/png");
      const png = Buffer.from(result.image.data, "base64");
      expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
      expect(png.readUInt32BE(16)).toBe(result.width);
    }
  }, 60_000);

  it("draws an off-page connector's name once, not again for its IREF property", async () => {
    const design = join(FIXTURES, "BeagleBone-Black/ALLEGRO/BEAGLEBONEBLK_C3.DSN");
    const loaded = await loadPages(design, { parser: parserContextFromEnvironment() }, true);
    if ("error" in loaded) throw new Error(loaded.error);
    const i = loaded.pages.findIndex((p) => /eMMC/.test(p.page));
    // The connector at (250, 160) shows Name at x - 60, its box top at y 165 (baseline one
    // ascent lower); its IREF display sits at x - 94.
    expect(loaded.svgs[i]!.match(/<text [^>]*>MMC1_DAT0<\/text>/g)).toEqual([
      '<text x="190" y="173.1" font-size="9" fill="#1a1a1a">MMC1_DAT0</text>',
    ]);
  }, 60_000);

  it("says when the focus is on nothing on the page", async () => {
    const result = (await callTool("render_page", {
      schematic: MULTIO,
      page: "P1: PI",
      focus: "NOPE",
    })) as { error?: string };
    expect(result.error).toMatch(/neither a part nor a net/);
  }, 60_000);
});

describe("render_page on KiCad", () => {
  const MIXER = join(FIXTURES, "../kicad/multichannel-mixer/multichannel_mixer.kicad_pro");

  it("draws every visible pin from the point query_page gives it", async () => {
    const loaded = await loadPages(MIXER, { parser: parserContextFromEnvironment() }, true);
    if ("error" in loaded) throw new Error(loaded.error);
    const i = loaded.pages.findIndex((p) => p.page === "CH1");
    const svg = loaded.svgs[i]!;
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 11693 8268"/);
    // The drawing is in millimetres inside the mils viewBox; a pin's line starts at its tip.
    const starts = new Set(
      [...svg.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)"/g)].map(
        (m) => `${Math.round(Number(m[1]) / 0.0254)},${Math.round(Number(m[2]) / 0.0254)}`
      )
    );
    const pins = loaded.pages[i]!.parts.flatMap((p) => p.pins);
    expect(pins.length).toBeGreaterThan(50);
    for (const pin of pins)
      expect(starts.has(`${Math.round(pin.x)},${Math.round(pin.y)}`)).toBe(true);
  }, 60_000);

  it("draws arcs and pin graphics where kicad-cli draws them", async () => {
    const svgOf = async (design: string, page: string) => {
      const loaded = await loadPages(design, { parser: parserContextFromEnvironment() }, true);
      if ("error" in loaded) throw new Error(loaded.error);
      return loaded.svgs[loaded.pages.findIndex((p) => p.page === page)]!;
    };
    // kicad-cli 10 draws this arc from (266.954, 78.74) to (267.513, 80.772) with sweep 0: the same arc.
    expect(await svgOf(MIXER, "CH1")).toContain(
      `d="M267.513 80.772A3.894 3.894 0 0 1 266.954 78.74"`
    );
    // And this clock pin's wedge from (106.68, 67.945) through (107.95, 67.31) to (106.68, 66.675).
    const vco = join(FIXTURES, "../kicad/modular-synth-vco/main_VCO_board.kicad_pro");
    expect(await svgOf(vco, "sub_osc_1/octave_divider_1")).toContain(
      `d="M106.68 66.675L107.95 67.31L106.68 67.945"`
    );
  }, 60_000);

  it("draws the text kicad-cli draws: values, variables, fields, wrapped boxes", async () => {
    const strings = async (fixture: string) => {
      const loaded = await loadPages(
        join(FIXTURES, "../kicad", fixture),
        { parser: parserContextFromEnvironment() },
        true
      );
      if ("error" in loaded) throw new Error(loaded.error);
      return loaded.svgs.join("");
    };
    // KiCad 6 instances keep their values in the root sheet; kicad-cli draws "0.1u" 50 times.
    const lefty = await strings("leftymobo-ham-trx/trx_mobo_concept_2.kicad_pro");
    expect(lefty.match(/>0\.1u</g)?.length).toBe(50);
    // A text box broken into lines as kicad-cli breaks it.
    const eink = await strings("e-ink-proto-one/proto_one.kicad_pro");
    for (const line of ["I2C from power supply", "is 5v, need switching", "to 3v3 for ec."])
      expect(eink).toContain(`>${line}<`);
    // Fields shown with their names, ERC directives hidden, sheet files after "File: ".
    const make = await strings("kicad-make-test-project/test_project.kicad_pro");
    for (const text of [
      "Component Class: CONNECTOR",
      "Manual ERC error (sym field)",
      "Field Additional: aaa",
      "PROP: PROP_VAL",
      "File: power.kicad_sch",
    ])
      expect(make).toContain(`${text}<`);
    expect(make).not.toContain("${");
    // Free text turned 180 or 270 reads as KiCad turns it.
    expect(await strings("openmd-motordriver/OpenMD.kicad_pro")).not.toMatch(
      /<text [^>]*rotate\(-(180|270) /
    );
  }, 120_000);
  // Each expectation below is where kicad-cli 10's SVG export of the fixture draws the same thing.
  const svgAt = async (design: string, index: number) => {
    const loaded = await loadPages(
      join(FIXTURES, "../kicad", design),
      { parser: parserContextFromEnvironment() },
      true
    );
    if ("error" in loaded) throw new Error(loaded.error);
    return loaded.svgs[index]!;
  };

  it("draws KiCad's default drawing sheet with the title block resolved", async () => {
    const svg = await svgAt("easyduino-rp2040/Easyduino_RP2040.kicad_pro", 0);
    // The A3 frame: KiCad's A3 is 16535 mil wide, so the border's right edge is 409.989 mm.
    expect(svg).toContain(`d="M10 10L409.989 10L409.989 287.002L10 287.002L10 10"`);
    expect(svg).toContain(
      `<tspan x="300.989" y="273.452">File: Easyduino_RP2040.kicad_sch</tspan>`
    );
    expect(svg).toContain(`<tspan x="385.989" y="283.652">Id: 1/2</tspan>`);
    expect(svg).toContain(`<tspan x="300.989" y="280.852">Size: A3</tspan>`);
    expect(svg).toContain(`<tspan x="300.989" y="270.752">Sheet: /</tspan>`);
  }, 60_000);

  it("draws net class flags of every shape and rule areas as kicad-cli does", async () => {
    const easyduino = await svgAt("easyduino-rp2040/Easyduino_RP2040.kicad_pro", 0);
    expect(easyduino).toContain(
      `d="M102.87 43.18L102.87 41.148L103.886 40.64L102.87 40.132L101.854 40.64L102.87 41.148Z"`
    );
    expect(easyduino).toContain(
      `d="M104.14 240.03L104.14 237.896L104.953 237.896L104.953 237.084L103.327 237.084L103.327 237.896L104.14 237.896Z"`
    );
    // A dot flag turned 270 and justified right points right, its head filled.
    expect(easyduino).toContain(`d="M328.93 139.7L331.114 139.7"`);
    expect(easyduino).toContain(`<circle cx="331.47" cy="139.7" r="0.356" fill="#484848"`);
    const power = await svgAt("kicad-make-test-project/test_project.kicad_pro", 3);
    expect(power).toContain(`d="M207.01 83.82L207.01 81.788"`);
    expect(power).toContain(`<circle cx="207.01" cy="81.28" r="0.508" fill="none"`);
    const root = await svgAt("kicad-make-test-project/test_project.kicad_pro", 0);
    expect(root).toContain(
      `d="M361.95 215.9L391.16 215.9L392.43 217.17L392.43 242.57L388.62 246.38L360.68 246.38L360.68 217.17Z" fill="none" stroke="#ff0000" stroke-width="0.152" stroke-dasharray="1.676 0.61"`
    );
  }, 60_000);

  it("draws an embedded image centred on its place at its size", async () => {
    const supply = await svgAt("rdimm-ddr4-tester/data-center-rdimm-ddr4-tester.kicad_pro", 9);
    expect(supply).toContain(
      `<image x="14.0377" y="268.1139" width="43.0445" height="13.6821" preserveAspectRatio="none" href="data:image/png;base64,iVBORw0KGgo`
    );
  }, 60_000);

  it("returns a PNG of a KiCad page and of one part on it", async () => {
    for (const focus of [undefined, "R8"]) {
      const result = (await callTool("render_page", {
        schematic: MIXER,
        page: "CH1",
        ...(focus ? { focus } : {}),
      })) as { width: number; image: { mimeType: string; data: string } };
      expect(result.image.mimeType).toBe("image/png");
      expect(Buffer.from(result.image.data, "base64").readUInt32BE(16)).toBe(result.width);
    }
  }, 60_000);
});

describe("render_page on Cadence text and pins, as the vendor PDF prints them", () => {
  const BBB = join(FIXTURES, "BeagleBone-Black/ALLEGRO/BEAGLEBONEBLK_C3.DSN");
  const drawing = async (page: RegExp): Promise<string> => {
    const loaded = await loadPages(BBB, { parser: parserContextFromEnvironment() }, true);
    if ("error" in loaded) throw new Error(loaded.error);
    return loaded.svgs[loaded.pages.findIndex((p) => page.test(p.page))]!;
  };

  it("hangs text from its stored point, a note line by line, and stands an alias on its point", async () => {
    const svg = await drawing(/^P03_/);
    // A note stored as "External clock to the\rMcASP0 interface." at (1780, 900), font height 13.
    expect(svg).toContain(
      '<text x="1780" y="911.8" font-size="13" fill="#1a1a1a"><tspan x="1780" y="911.8">External clock to the</tspan><tspan x="1780" y="924.8">McASP0 interface.</tspan></text>'
    );
    // R167's reference display is stored at (1670, 930): the baseline is one ascent lower.
    expect(svg).toContain('<text x="1670" y="938.1" font-size="9" fill="#1a1a1a">R167</text>');
    // The alias OSC1_IN is stored at (340, 390): its baseline is 3 units higher.
    expect(svg).toContain('<text x="340" y="387" font-size="9" fill="#1a1a1a">OSC1_IN</text>');
  }, 60_000);

  it("draws an inversion bubble and a clock wedge at a pin's inner end", async () => {
    // U3's output Y starts at (1500, 1130) pointing right; LAN8710's XTAL1/CLKIN at (420, 570) pointing left.
    expect(await drawing(/^P03_/)).toContain(
      '<circle cx="1503" cy="1130" r="3" fill="#ffffff" stroke="#1a1a1a"/>'
    );
    expect(await drawing(/^P09_/)).toContain(
      '<polyline points="420,567 423,570 420,573" fill="none" stroke="#1a1a1a"/>'
    );
  }, 60_000);
});
