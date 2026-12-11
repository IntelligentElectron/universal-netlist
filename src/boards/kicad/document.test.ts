import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { toUniversalBoardDocument } from "../universal-board.js";
import { readKicadDocument, type KicadDocument } from "./document.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures/kicad");
const boards = existsSync(FIXTURES)
  ? readdirSync(FIXTURES, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".kicad_pcb"))
      .sort()
  : [];
// each board is read once: the largest is 66 MB
const documents = new Map<string, KicadDocument>();
const read = (file: string): KicadDocument => {
  if (!documents.has(file)) {
    const doc = readKicadDocument(readFileSync(path.join(FIXTURES, file), "utf8"), file);
    if (typeof doc === "string") throw new Error(doc);
    documents.set(file, doc);
  }
  return documents.get(file)!;
};
const SYNTH = "modular-synth-vco/main_VCO_board.kicad_pcb";
const TESTER = "rdimm-ddr4-tester/data-center-rdimm-ddr4-tester.kicad_pcb";
const KICAD4 = "sensact-inpext-kicad4/sensactInpExt.kicad_pcb";
const MAKE = "kicad-make-test-project/test_project.kicad_pcb";

describe.skipIf(!boards.length)("a KiCad board as a Universal Board", () => {
  it("reads the 14 fixture boards, each a valid document", { timeout: 120_000 }, () => {
    expect(boards).toHaveLength(14);
    for (const file of boards) {
      const { board } = read(file);
      const origin = {
        type: "vendor" as const,
        source: { vendor: "kicad", fileType: ".kicad_pcb" },
      };
      expect(() => toUniversalBoardDocument(board, { origin }), file).not.toThrow();
    }
  });

  it("states the stackup top to bottom, with the dielectrics between the copper layers", () => {
    const stack = read(TESTER)
      .board.layers.filter((l) => l.type === "copper" || l.type === "dielectric")
      .map((l) => [l.name, l.type, l.thickness]);
    expect(stack.filter(([, type]) => type === "copper").map(([name]) => name)).toEqual([
      "F.Cu",
      ...Array.from({ length: 10 }, (_, i) => `In${i + 1}.Cu`),
      "B.Cu",
    ]);
    // a dielectric between each two copper layers
    expect(stack.map(([, type]) => type).join(" ")).toBe(
      Array(11).fill("copper dielectric").join(" ") + " copper"
    );
    expect(stack.every(([, , thickness]) => (thickness as number) > 0)).toBe(true);
  });

  it("states a dielectric of several sheets as one layer a sheet", () => {
    const sheets = read(MAKE).board.layers.filter((l) => l.name.startsWith("dielectric 3"));
    expect(sheets).toEqual([
      {
        name: "dielectric 3",
        type: "dielectric",
        thickness: 120,
        material: "PR2116",
        dielectricConstant: 4.39,
        lossTangent: 0.02,
        dielectricType: "prepreg",
      },
      {
        name: "dielectric 3 (2)",
        type: "dielectric",
        thickness: 120,
        material: "PR2116",
        dielectricConstant: 4.39,
        lossTangent: 0,
        dielectricType: "prepreg",
      },
    ]);
  });

  it("holds a cutout in a round board", () => {
    const board = (extra: string) =>
      `(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user))
        (gr_circle (center 100 100) (end 110 100) (layer "Edge.Cuts"))
        (gr_rect (start 99 99) (end 101 101) (layer "Edge.Cuts")) ${extra})`;
    const doc = readKicadDocument(board(""), "round.kicad_pcb");
    if (typeof doc === "string") throw new Error(doc);
    const areas = doc.board.drawings!["Edge.Cuts"] as { points: unknown[]; voids?: unknown[] }[];
    expect(areas.map((a) => [a.points.length, a.voids?.length])).toEqual([[3, 1]]);
    // the same board with the markers of a merge further down is no board
    expect(
      readKicadDocument(board("\n<<<<<<< HEAD\n(gr_text a)\n=======\n>>>>>>> b\n"), "m.kicad_pcb")
    ).toMatch(/unfinished Git merge/);
  });

  it("states components, their pins, the nets and the padstacks", () => {
    const { board } = read(MAKE);
    expect(Object.keys(board.components).length).toBe(91);
    // every pin a net lists is a pin of a pad of its component's footprint (schema invariant 4)
    const u1 = Object.entries(board.components).find(
      ([, c]) => Object.keys(c.pins ?? {}).length > 8
    )!;
    const pins = Object.values(u1[1].pins!);
    expect(pins.some((p) => p.name && p.type)).toBe(true);
    expect(
      Object.values(board.components).some((c) =>
        Object.values(c.pins ?? {}).some((p) => p.noConnect)
      )
    ).toBe(true);
    expect(Object.keys(board.nets).length).toBeGreaterThan(50);
    expect(Object.keys(board.padstacks ?? {}).length).toBeGreaterThan(10);
  });

  it("takes the pin number off a pin's name where every pad of the board carries it", () => {
    const pad = (n: string, fn: string) =>
      `(pad "${n}" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (net 1 "A") (pinfunction "${fn}") (pintype "input+no_connect"))`;
    const board = (a: string, b: string) =>
      `(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal) (31 "B.Cu" signal)) (net 1 "A")
        (footprint "L:F" (layer "F.Cu") (at 0 0) (property "Reference" "U1")
          ${pad("1", a)} ${pad("2", b)} ${pad("3", "3")}))`;
    const pins = (text: string) => {
      const doc = readKicadDocument(text, "p.kicad_pcb");
      if (typeof doc === "string") throw new Error(doc);
      return doc.board.components.U1.pins;
    };
    expect(pins(board("VDD_1", "Pin_2").replace('"3")', '"3_3")'))).toEqual({
      "1": { name: "VDD", type: "input", noConnect: true },
      "2": { name: "Pin", type: "input", noConnect: true },
      "3": { type: "input", noConnect: true },
    });
    // one pad without the number: the names are the names as written
    expect(pins(board("VDD", "Pin_2"))?.["2"].name).toBe("Pin_2");
  });

  it("states tracks, arcs, vias and zone fills under their nets", () => {
    const { board } = read(MAKE);
    const all = Object.values(board.copper ?? {});
    // 706 segments and arcs, and two shapes drawn on copper that name a net
    expect(all.flatMap((n) => n.tracks ?? []).length).toBe(708);
    expect(all.flatMap((n) => n.vias ?? []).length).toBe(103);
    // 59 zone fills and a filled shape on copper that names a net
    expect(all.flatMap((n) => n.pours ?? []).length).toBe(60);
    // every net with copper is a net of the board
    for (const net of Object.keys(board.copper ?? {}))
      if (net) expect(board.nets[net], net).toBeDefined();
  });

  const tiny = (items: string, version = 20240108) =>
    `(kicad_pcb (version ${version}) (layers (0 "F.Cu" signal) (1 "In1.Cu" signal) (2 "In2.Cu" signal)
      (31 "B.Cu" signal) (39 "F.Mask" user) (38 "B.Mask" user))
      (setup (pad_to_mask_clearance 0.05)) (net 1 "A") (net 2 "B")
      (net_class Default "" (via_drill 0.4) (add_net "A")) (net_class Power "" (via_drill 0.8) (add_net "B"))
      ${items})`;
  const stacks = (text: string) => {
    const doc = readKicadDocument(text, "t.kicad_pcb");
    if (typeof doc === "string") throw new Error(doc);
    const vias = Object.values(doc.board.copper ?? {}).flatMap((n) => n.vias ?? []);
    return { doc, stacks: vias.map((v) => doc.board.padstacks![v.padstack]) };
  };

  it("gives a via with no drill the via drill of its net's class", () => {
    const { stacks: s } = stacks(
      tiny(`(via (at 1 1) (size 0.8) (layers "F.Cu" "B.Cu") (net 2))
            (via (at 2 1) (size 0.8) (drill 0.3) (layers "F.Cu" "B.Cu") (net 2))
            (via micro (at 3 1) (size 0.3) (layers "F.Cu" "In1.Cu") (net 1))`)
    );
    expect(s.map((p) => p.drill)).toEqual([800, 300, undefined]);
    expect(Object.keys(s[2].pads)).toEqual(["F.Cu", "In1.Cu"]);
  });

  it("removes a via's unused pads only where the via is on a net", () => {
    const via = (net: number) =>
      `(via (at 1 1) (size 0.8) (drill 0.3) (layers "F.Cu" "B.Cu") (remove_unused_layers yes)
        (keep_end_layers yes) (zone_layer_connections "In2.Cu") (net ${net})
        (padstack (mode front_inner_back) (layer "Inner" (size 0.5)) (layer "B.Cu" (size 1))))`;
    const { stacks: s } = stacks(tiny(via(1) + via(0)));
    expect(s[0].pads).toEqual({
      "F.Cu": { shape: "circle", width: 800 },
      "In2.Cu": { shape: "circle", width: 500 },
      "B.Cu": { shape: "circle", width: 1000 },
    });
    expect(Object.keys(s[1].pads)).toEqual(["F.Cu", "In1.Cu", "In2.Cu", "B.Cu"]);
  });

  it("opens the mask over a via on a side that is not tented", () => {
    const { stacks: s } = stacks(
      tiny(`(via (at 1 1) (size 0.8) (drill 0.3) (layers "F.Cu" "B.Cu") (net 1) (tenting (front no) (back yes)))
            (via (at 2 1) (size 0.8) (drill 0.3) (layers "F.Cu" "B.Cu") (net 1))`)
    );
    expect(s[0].pads["F.Mask"]).toEqual({ shape: "circle", width: 900 });
    expect(s[0].pads["B.Mask"]).toBeUndefined();
    expect(s[1].pads["F.Mask"]).toBeUndefined();
  });

  it("strokes a stored fill by the zone's minimum width on a board older than KiCad 6", () => {
    const zone = `(zone (net 1) (net_name "A") (layer "F.Cu") (min_thickness 0.25)
      (filled_polygon (pts (xy 0 0) (xy 10 0) (xy 10 10))))`;
    const tracks = (version: number) =>
      stacks(tiny(zone, version)).doc.board.copper!.A.tracks?.map((t) => [
        t.width,
        t.points.length,
      ]);
    expect(tracks(20171130)).toEqual([[250, 4]]);
    expect(tracks(20240108)).toBeUndefined();
    // a zone that says `filled_areas_thickness no`, beside its minimum width, is not stroked
    const unstroked = zone.replace(
      "(min_thickness 0.25)",
      "(min_thickness 0.25) (filled_areas_thickness no)"
    );
    expect(stacks(tiny(unstroked, 20210606)).doc.board.copper!.A.tracks).toBeUndefined();
  });

  it("lists the copper layers top to bottom where the file has no stackup", () => {
    const { layers } = read(KICAD4).board;
    expect(layers.filter((l) => l.type === "copper").map((l) => l.name)).toEqual(["F.Cu", "B.Cu"]);
    expect(layers.some((l) => l.type === "dielectric")).toBe(false);
  });

  it("states the word a copper layer is labelled with, where it is not signal", () => {
    const board = boards.find((b) => b.endsWith("IR_Thermometer.kicad_pcb"))!;
    const copper = read(board).board.layers.filter((l) => l.type === "copper");
    // the file: (0 F.Cu signal) (1 3V0.Cu power hide) (2 GND.Cu power hide) (31 B.Cu signal)
    expect(copper.map((l) => [l.name, l.use])).toEqual([
      ["F.Cu", undefined],
      ["3V0.Cu", "power"],
      ["GND.Cu", "power"],
      ["B.Cu", undefined],
    ]);
  });

  it("pairs every copper layer with the one that takes its place when the board is turned over", () => {
    const board = boards.find((b) => b.endsWith("IR_Thermometer.kicad_pcb"))!;
    const copper = read(board).board.layers.filter((l) => l.type === "copper");
    expect(copper.map((l) => [l.name, l.opposite])).toEqual([
      ["F.Cu", "B.Cu"],
      ["3V0.Cu", "GND.Cu"],
      ["GND.Cu", "3V0.Cu"],
      ["B.Cu", "F.Cu"],
    ]);
  });

  it("names a layer as the designer named it, and pairs the two sides", () => {
    const { layers } = read(SYNTH).board;
    expect(layers.find((l) => l.name === "F.Silkscreen")).toEqual({
      name: "F.Silkscreen",
      type: "silkscreen",
      opposite: "B.Silkscreen",
    });
    expect(layers.find((l) => l.name === "F.SilkS")).toBeUndefined();
  });

  it("states the outline as one area per closed shape, a shape inside another as its void", () => {
    for (const file of boards) {
      const { board, leftOut } = read(file);
      const edge = board.layers.find((l) => l.type === "outline")!.name;
      const items = board.drawings?.[edge] ?? [];
      const areas = items.filter((d) => !("width" in d) && !("text" in d));
      // every line and arc of every fixture outline closes a shape
      expect(leftOut.openOutlines, file).toBe(0);
      expect(items.length, file).toBe(areas.length);
    }
    const edge = (file: string) =>
      read(file).board.drawings!["Edge.Cuts"] as { voids?: unknown[] }[];
    // the slot a connector footprint draws on the outline layer is a cutout of this board
    expect(edge(TESTER).map((a) => a.voids?.length)).toEqual([1]);
    // the board with a round cutout and one closed by five curves
    expect(edge(MAKE).map((a) => a.voids?.length)).toEqual([2]);
    expect(read(MAKE).leftOut.outlineCurves).toBe(0);
  });

  const drawn = (items: string, project?: string) => {
    const doc = readKicadDocument(
      `(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal) (31 "B.Cu" signal)
        (35 "F.Paste" user) (37 "F.SilkS" user "F.Silkscreen") (39 "F.Mask" user)
        (40 "Dwgs.User" user "User.Drawings"))
        (title_block (rev "B2")) (net 1 "A") ${items})`,
      "d.kicad_pcb",
      project
    );
    if (typeof doc === "string") throw new Error(doc);
    return doc;
  };
  const FONT = "(effects (font (size 1 1) (thickness 0.15)))";

  it("states graphics as lines and areas, and a shape on copper with a net as that net's copper", () => {
    const { board } = drawn(`
      (gr_line (start 0 0) (end 10 0) (stroke (width 0.2) (type solid)) (layer "F.SilkS"))
      (gr_rect (start 0 0) (end 2 1) (stroke (width 0.1) (type default)) (fill yes) (layer "F.SilkS"))
      (gr_curve (pts (xy 0 0) (xy 1 1) (xy 2 1) (xy 3 0)) (stroke (width 0.1) (type solid)) (layer "F.SilkS"))
      (gr_poly (pts (xy 0 0) (xy 1 0) (xy 1 1)) (stroke (width 0) (type solid)) (fill yes) (layer "F.Cu") (net 1 "A"))`);
    const silk = board.drawings!["F.Silkscreen"] as { points: unknown[]; width?: number }[];
    // a line, the rectangle's area and its outline, and the curve as one line of 32 chords
    expect(silk.map((f) => [f.points.length, f.width])).toEqual([
      [2, 200],
      [4, undefined],
      [5, 100],
      [33, 100],
    ]);
    expect(board.copper?.A.pours).toEqual([
      {
        layer: "F.Cu",
        points: [
          [0, 0],
          [1000, 0],
          [1000, -1000],
        ],
      },
    ]);
  });

  it("states a polygon drawn with arcs, and the parts of a custom pad drawn as lines", () => {
    const { board, leftOut } = drawn(`
      (gr_poly (pts (xy 5 30) (arc (start 10 30) (mid 12 32) (end 10 34)) (xy 5 34))
        (stroke (width 0) (type solid)) (fill yes) (layer "F.SilkS"))
      (footprint "p" (layer "F.Cu") (at 0 0)
        (pad "1" smd custom (at 0 0) (size 0.6 0.6) (layers "F.Cu")
          (options (clearance outline) (anchor circle))
          (primitives
            (gr_arc (start 2 0) (mid 1.414 1.414) (end 0 2) (width 0.3))
            (gr_circle (center -3 2) (end -2.2 2) (width 0.2) (fill no))
            (gr_rect (start 3 1) (end 5 2.5) (width 0.15) (fill no))
            (gr_curve (pts (xy 0 -1) (xy 1 -3) (xy 2 -1) (xy 3 -3)) (width 0.25))
            (gr_rect (start 1 3) (end 2 3.6) (width 0) (fill no)))))`);
    // the arc's end carries its centre; the page's clockwise arc is clockwise with Y up too
    expect((board.drawings!["F.Silkscreen"] as { points: unknown[] }[])[0].points).toEqual([
      [5000, -30000],
      [10000, -30000],
      [10000, -34000, 10000, -32000, "cw"],
      [5000, -34000],
    ]);
    const figures = Object.values(board.padstacks!).map(
      (p) => (p.pads as Record<string, { shape: string }>)["F.Cu"]
    );
    // the anchor, the arc as a band, the ring as two bands, four sides, 32 chords
    expect(figures.map((f) => f?.shape)).toEqual([
      "circle",
      ...Array(3).fill("polygon"),
      ...Array(36).fill("oval"),
    ]);
    // the band of the arc: 0.3 mm wide about a radius of 2 mm, round at both ends
    const band = (figures[1] as unknown as { points: (number | string)[][] }).points;
    expect(
      band.map((q) => [Math.round(q[0] as number) || 0, Math.round(q[1] as number) || 0, q[4]])
    ).toEqual([
      [2150, 0, undefined],
      [0, -2150, "cw"],
      [0, -1850, "cw"],
      [1850, 0, "ccw"],
      [2150, 0, "cw"],
    ]);
    // the unfilled rectangle of no width is counted
    expect(leftOut.customPads).toBe(1);
    expect(leftOut.graphics).toBe(0);
  });

  it("opens the mask and the paste of a trapezoid and of a rectangle with cut corners", () => {
    const pad = (shape: string, more: string) =>
      drawn(`(footprint "p" (layer "F.Cu") (at 0 0)
        (pad "1" smd ${shape} (at 0 0) (size 3 2) (layers "F.Cu" "F.Mask" "F.Paste") ${more}))`);
    const figures = (doc: ReturnType<typeof drawn>) =>
      Object.values(doc.board.padstacks!)[0].pads as Record<
        string,
        { points: (number | string)[][] }
      >;
    // the mask opening is the outline 0.1 mm out, each corner an arc about the pad's corner
    const wide = pad("trapezoid", "(rect_delta 0 0.6) (solder_mask_margin 0.1)");
    const mask = figures(wide)["F.Mask"].points;
    expect(mask).toHaveLength(8);
    expect(mask.filter((q) => q.length === 5).map((q) => [q[2], q[3]])).toEqual(
      expect.arrayContaining([
        [-1200, 1000],
        [1200, 1000],
        [1800, -1000],
        [-1800, -1000],
      ])
    );
    expect(Math.max(...mask.map((q) => q[1] as number))).toBe(1100);
    // the paste opening is the outline moved in by margin plus ratio times the width, on every
    // side: 0.3 mm here. On the film it is 1.186 mm from the centre to a slanted side.
    const small = pad("trapezoid", "(rect_delta 0 0.6) (solder_paste_margin_ratio -0.1)");
    const paste = figures(small)["F.Paste"].points;
    expect(paste.map((q) => [Math.round(q[0] as number), q[1]]).sort()).toEqual(
      [
        [977, 700],
        [-977, 700],
        [1397, -700],
        [-1397, -700],
      ].sort()
    );
    // a rectangle with cut corners is drawn again at the paste's size, the cut by the same ratio
    const cut = pad(
      "roundrect",
      "(roundrect_rratio 0) (chamfer_ratio 0.2) (chamfer top_left) (solder_paste_margin -0.05)"
    );
    expect(figures(cut)["F.Paste"].points).toEqual(
      expect.arrayContaining([
        [-1450, 570],
        [-1070, 950],
        [1450, 950],
      ])
    );
    for (const doc of [wide, small, cut]) expect(doc.leftOut.maskOpenings).toBe(0);
    // an opening that leaves nothing of the pad is counted
    expect(
      pad("trapezoid", "(rect_delta 0 0.6) (solder_mask_margin -1.2)").leftOut.maskOpenings
    ).toBe(1);
  });

  it("states a text with the lines that draw it, a variable by its value", () => {
    const { board, leftOut } = drawn(
      `(gr_text "Rev \${REVISION} \${BUILD}" (at 10 20 90) (layer "F.SilkS") ${FONT})
       (gr_text locked "L" (at 0 0) (layer "F.SilkS") ${FONT})
       (gr_text "hidden" (at 0 0) (layer "F.SilkS") hide ${FONT})
       (gr_text "V\tBATT" (at 0 0) (layer "F.SilkS") ${FONT})`,
      '{"text_variables":{"BUILD":"7"}}'
    );
    const texts = board.drawings!["F.Silkscreen"] as {
      text: string;
      rotation?: number;
      lineWidth?: number;
      shapes?: unknown[];
    }[];
    expect(texts.map((t) => t.text)).toEqual(["Rev B2 7", "L", "V\tBATT"]);
    expect(texts[0]).toMatchObject({ x: 10000, y: -20000, rotation: 90, lineWidth: 150 });
    // "L" is two lines; a text with a tab is stated without lines and counted
    expect(texts[1].shapes?.length).toBe(2);
    expect(texts[2].shapes).toBeUndefined();
    expect(leftOut.texts).toBe(1);
    // a text in an outline font is the polygons the board stores for it, holes as voids
    const cached = drawn(`(gr_text "o" (at 0 0) (layer "F.SilkS")
      (effects (font (face "Lato") (size 1 1) (thickness 0.15)))
      (render_cache "o" 0 (polygon (pts (xy 0 0) (xy 4 0) (xy 4 4)) (pts (xy 1 0.5) (xy 3 0.5) (xy 3 2)))))`)
      .board.drawings!["F.Silkscreen"][0] as { font?: string; shapes?: { voids?: unknown[] }[] };
    expect(cached.font).toBe("Lato");
    expect(cached.shapes?.map((a) => a.voids?.length)).toEqual([1]);
  });

  it("states a dimension by its lines and its text, and a footprint's reference where it is drawn", () => {
    const { board } = drawn(`
      (dimension (type aligned) (layer "Dwgs.User") (pts (xy 0 0) (xy 10 0)) (height -2)
        (gr_text "10 mm" (at 5 -3.15) (layer "Dwgs.User") ${FONT})
        (style (thickness 0.1) (arrow_length 1.27) (extension_height 0.5) (extension_offset 0.5)))
      (footprint "L:F" (layer "F.Cu") (at 50 50 90)
        (fp_text reference locked "R7" (at 2 0 90) (layer "F.SilkS") ${FONT})
        (fp_text user "\${REFERENCE}" (at 0 0 90) (layer "F.SilkS") ${FONT})
        (fp_line (start -1 0) (end 1 0) (stroke (width 0.12) (type solid)) (layer "F.SilkS")))`);
    const dims = board.drawings!["User.Drawings"] as { points?: number[][]; text?: string }[];
    // two extension lines, the crossbar, four arrow lines, and the text
    expect(dims.filter((d) => d.points).length).toBe(7);
    expect(dims[2].points).toEqual([
      [0, 2000],
      [10000, 2000],
    ]);
    expect(dims.at(-1)?.text).toBe("10 mm");
    expect(Object.keys(board.components)).toEqual(["R7"]);
    const silk = board.drawings!["F.Silkscreen"] as { text: string; x: number; y: number }[];
    // the offset turns with the footprint: 2 mm along x becomes 2 mm up the page
    expect(silk.map((t) => [t.text, t.x, t.y])).toEqual([
      ["R7", 50000, -48000],
      ["R7", 50000, -50000],
    ]);
    expect(board.footprints!["L:F"].drawings!["F.Silkscreen"].length).toBe(1);
  });

  it("counts a zone saved without its fill", () => {
    const zone = (fill: string) =>
      `(zone (net 1) (net_name "A") (layer "F.Cu") (polygon (pts (xy 0 0) (xy 1 0) (xy 1 1))) ${fill})`;
    expect(drawn(zone("")).leftOut.unfilledZones).toBe(1);
    expect(drawn(zone("")).unfilledZones).toEqual([{ net: "A", layers: ["F.Cu"] }]);
    expect(
      drawn(zone('(filled_polygon (layer "F.Cu") (pts (xy 0 0) (xy 1 0) (xy 1 1)))')).leftOut
        .unfilledZones
    ).toBe(0);
  });

  it("says in plain words why a file is not a board", () => {
    expect(readKicadDocument("", "a.kicad_pcb")).toBe("'a.kicad_pcb' is empty.");
    expect(
      readKicadDocument("version https://git-lfs.github.com/spec/v1\n", "a.kicad_pcb")
    ).toMatch(/Git LFS pointer/);
    expect(readKicadDocument("<<<<<<< HEAD\n(kicad_pcb (version 4))", "a.kicad_pcb")).toMatch(
      /unfinished Git merge/
    );
    expect(readKicadDocument("PCBNEW-BOARD Version 1", "a.kicad_pcb")).toMatch(/not a KiCad board/);
    expect(
      readKicadDocument("(kicad_pcb (version 4) (layers (0 F.Cu signal)", "a.kicad_pcb")
    ).toMatch(/cut short or damaged/);
  });

  it("reads a KiCad 5 board whose designer renamed its copper layers", () => {
    const doc = readKicadDocument(
      `(kicad_pcb (version 20171130) (layers (0 Top signal) (1 GND power) (31 Bottom signal hide) (37 F.SilkS user))
        (net 1 A)
        (module L:R (layer Bottom) (at 10 10) (fp_text reference R1 (at 0 0) (layer F.SilkS))
          (pad 1 smd rect (at 0 0) (size 1 1) (layers Bottom) (net 1 A)))
        (segment (start 0 0) (end 5 0) (width 0.2) (layer Top) (net 1))
        (via (at 5 0) (size 0.6) (drill 0.3) (layers Top Bottom) (net 1)))`,
      "renamed.kicad_pcb"
    );
    if (typeof doc === "string") throw new Error(doc);
    // the designer's names, with the types the numbers give them
    expect(doc.board.layers.filter((l) => l.type === "copper").map((l) => l.name)).toEqual([
      "Top",
      "GND",
      "Bottom",
    ]);
    expect(doc.board.components.R1.layer).toBe("Bottom");
    expect(doc.board.copper?.A.tracks?.[0].layer).toBe("Top");
    expect(Object.keys(doc.board.padstacks![doc.board.copper!.A.vias![0].padstack].pads)).toEqual([
      "Top",
      "GND",
      "Bottom",
    ]);
    // a version 3 file numbers the front 15 and the back 0
    const older = readKicadDocument(
      `(kicad_pcb (version 3) (layers (15 Front signal) (0 Back signal)))`,
      "v3.kicad_pcb"
    );
    if (typeof older === "string") throw new Error(older);
    expect(older.board.layers.map((l) => l.name)).toEqual(["Front", "Back"]);
  });

  it("refuses a file with footprints and no layer table in plain words", () => {
    expect(
      readKicadDocument(
        `(kicad_pcb (footprint "P:X" (property "Reference" "U1")))`,
        "stub.kicad_pcb"
      )
    ).toMatch(/has footprints and no layer table/);
    // the board KiCad writes for a new project has nothing on it and reads as an empty board
    const empty = readKicadDocument(
      `(kicad_pcb (version 20240108) (generator "pcbnew"))`,
      "new.kicad_pcb"
    );
    if (typeof empty === "string") throw new Error(empty);
    expect(toUniversalBoardDocument(empty.board).components).toEqual({});
  });

  it("counts what a part on the bottom has on a layer with no top twin, and states a width below zero as zero", () => {
    const doc = readKicadDocument(
      `(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (34 "B.Paste" user) (48 "B.Fab" user))
        (net 1 "A")
        (gr_line (start 0 0) (end 1 0) (stroke (width -0.3) (type solid)) (layer "B.Fab"))
        (footprint "L:C" (layer "B.Cu") (at 5 5) (property "Reference" "C1")
          (fp_line (start 0 0) (end 1 0) (stroke (width 0.1) (type solid)) (layer "B.Fab"))
          (pad "1" smd rect (at 0 0) (size 1 1) (layers "B.Cu" "B.Paste") (net 1 "A"))))`,
      "twin.kicad_pcb"
    );
    if (typeof doc === "string") throw new Error(doc);
    toUniversalBoardDocument(doc.board);
    // the pad's paste and the footprint's line: the board has no F.Paste and no F.Fab
    expect(doc.leftOut.absentLayer).toBe(2);
    expect((doc.board.drawings!["B.Fab"][0] as { width: number }).width).toBe(0);
  });

  describe("the outline's lines joined into shapes", () => {
    const line = (a: number[], b: number[]) =>
      `(gr_line (start ${a[0]} ${a[1]}) (end ${b[0]} ${b[1]}) (stroke (width 0.1) (type default)) (layer "Edge.Cuts"))`;
    const outline = (items: string) => {
      const doc = readKicadDocument(
        `(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user)) ${items})`,
        "o.kicad_pcb"
      );
      if (typeof doc === "string") throw new Error(doc);
      const items_ = doc.board.drawings?.["Edge.Cuts"] ?? [];
      return { open: doc.leftOut.openOutlines, areas: items_.filter((d) => !("width" in d)) };
    };
    // a 20 x 10 mm rectangle whose last line starts (gx, gy) mm off the first corner
    const rect = (gx: number, gy: number) =>
      [
        line([100, 100], [120, 100]),
        line([120, 100], [120, 110]),
        line([120, 110], [100, 110]),
        line([100, 110], [100 + gx, 100 + gy]),
      ].join(" ");

    it("joins ends up to 10 um apart in a straight line, as KiCad's check does", () => {
      // each case is a specimen kicad-cli's design rule check was run on
      for (const [gx, gy, closed] of [
        [0.01, 0, true],
        [0.0104, 0, false],
        [0.007, 0.007, true],
        [0.008, 0.008, false],
      ] as const) {
        const read = outline(rect(gx, gy));
        expect([gx, gy, read.areas.length, read.open]).toEqual([
          gx,
          gy,
          closed ? 1 : 0,
          closed ? 0 : 4,
        ]);
      }
    });

    it("joins a curve by its two ends as one item, and keeps a line from a point to itself apart", () => {
      const curved = outline(
        [
          line([100, 100], [120, 100]),
          line([120, 100], [120, 110]),
          line([120, 110], [100.0004, 110]),
          // a corner so small that each of its chords is under a micrometre
          `(gr_curve (pts (xy 100.0004 110) (xy 100.0002 110) (xy 100 109.9998) (xy 100 109.9996)) (stroke (width 0.1) (type default)) (layer "Edge.Cuts"))`,
          line([100, 109.9996], [100, 100]),
          line([105, 105], [105, 105]),
        ].join(" ")
      );
      expect(curved.areas).toHaveLength(1);
      expect(curved.open).toBe(1);
      // an open curve is one item of the outline
      expect(
        outline(
          `(gr_curve (pts (xy 0 0) (xy 1 0) (xy 2 1) (xy 2 2)) (stroke (width 0.1) (type default)) (layer "Edge.Cuts"))`
        ).open
      ).toBe(1);
    });

    it("reads an open chain of 20,000 lines in well under a second a thousand", () => {
      const chainOf = Array.from({ length: 20000 }, (_, i) =>
        line([i * 0.01, (i % 2) * 0.01], [(i + 1) * 0.01, ((i + 1) % 2) * 0.01])
      ).join(" ");
      const t0 = performance.now();
      const read = outline(`${rect(0, 0)} ${chainOf}`);
      expect(read.areas).toHaveLength(1);
      expect(read.open).toBe(20000);
      // the pair by pair comparison this replaces took over a minute here
      expect(performance.now() - t0).toBeLessThan(10000);
    });
  });
});

describe.skipIf(!boards.length)("net ties", () => {
  it("states the pad groups a footprint's net_tie_pad_groups joins", () => {
    const { board } = read("cynthion-usb-fpga/cynthion.kicad_pcb");
    const tied = Object.entries(board.components).filter(
      ([, c]) => board.footprints![c.footprint].netTies
    );
    // the four current sense resistors
    expect(tied.map(([refdes]) => refdes).sort()).toEqual(["R1", "R2", "R42", "R59"]);
    expect(board.footprints![tied[0][1].footprint].netTies).toEqual([
      ["1", "2"],
      ["3", "4"],
    ]);
  });
});
