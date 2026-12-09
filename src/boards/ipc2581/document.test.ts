import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ipc2581Sample } from "../../../test/helpers/ipc2581-sample.js";
import { nodeFileReader } from "../../parsers/context.js";
import { loadBoard } from "../load.js";
import { boundsOf, pathLength, ringArea } from "../measure.js";
import { placePoints } from "../placement.js";
import {
  toUniversalBoardDocument,
  validateUniversalBoard,
  type UniversalBoard,
} from "../universal-board.js";
import { isBottom, netsByPin, placedPads } from "../view.js";
import { padOutline, readIpc2581Document, type IpcDocument } from "./document.js";
import { walkXml, type XmlElement } from "./xml.js";

const read = (text: string): IpcDocument => {
  const document = readIpc2581Document(text);
  if (typeof document === "string") throw new Error(document);
  return document;
};
const valid = (board: UniversalBoard) =>
  validateUniversalBoard(
    toUniversalBoardDocument(board, {
      origin: { type: "vendor", source: { vendor: "ipc-2581", fileType: ".xml" } },
    })
  );

describe("walkXml", () => {
  const walk = (text: string, items: string[]) => {
    const got: Array<[string, XmlElement, string[]]> = [];
    const opened: string[] = [];
    walkXml(
      text,
      new Set(items),
      (el, ancestors) => got.push([el.tag, el, ancestors.map((a) => a.tag)]),
      (el) => opened.push(el.tag)
    );
    return { got, opened };
  };

  it("hands an item over whole, with its ancestors, and announces the rest", () => {
    const { got, opened } = walk(
      `<?xml version="1.0"?><a><b k="1"><c v='x &amp; &#65;&#x42;'/><b/></b><d/></a>`,
      ["b"]
    );
    expect(opened).toEqual(["a", "d"]);
    expect(got).toHaveLength(1);
    const [, b, ancestors] = got[0];
    expect(ancestors).toEqual(["a"]);
    expect(b.attributes).toEqual({ k: "1" });
    // an item inside an item is its child, not an item of its own
    expect(b.children.map((c) => c.tag)).toEqual(["c", "b"]);
    expect(b.children[0].attributes.v).toBe("x & AB");
  });

  it("passes over comments and character data", () => {
    const { got } = walk(`<a><!-- <b/> --><![CDATA[ <b/> ]]><b/></a>`, ["b"]);
    expect(got).toHaveLength(1);
  });
});

describe("an IPC-2581 file read as a board document", () => {
  const { board, revision, leftOut } = read(ipc2581Sample());

  it("is a valid document", () => {
    expect(valid(board)).toBeTruthy();
    expect(revision).toBe("C");
    expect(leftOut).toEqual({
      figures: 0,
      undeclaredLayers: 0,
      negativeSets: 0,
      specs: 1,
      slots: 0,
      wholePlanes: 0,
      unnamedPlaneAreas: 0,
    });
  });

  it("states the layers with the copper first and each side's facing layer", () => {
    expect(board.layers).toEqual([
      { name: "TOP", type: "copper", opposite: "BOTTOM" },
      { name: "BOTTOM", type: "copper", opposite: "TOP" },
      { name: "SM_TOP", type: "soldermask", opposite: "SM_BOTTOM" },
      { name: "SM_BOTTOM", type: "soldermask", opposite: "SM_TOP" },
      { name: "DRILL", type: "drawing" },
      { name: "outline", type: "outline" },
    ]);
    expect(board.drawings?.outline).toEqual([
      {
        points: [
          [0, 0],
          [20000, 0],
          [20000, 10000],
          [0, 10000],
        ],
      },
    ]);
  });

  it("turns a bottom part the other way: the file turns and then mirrors it", () => {
    expect(board.components.R1).toEqual({
      footprint: "R0603",
      layer: "TOP",
      x: 5000,
      y: 5000,
      rotation: 90,
      properties: { part: "RES & 10K" },
    });
    expect(board.components.R2).toMatchObject({ layer: "BOTTOM", x: 10000, rotation: 270 });
    // each pin lands where its layer shows its pad
    const at = (refdes: string) =>
      placedPads(board, refdes, netsByPin(board)).map((p) => [p.pin, p.x, p.y, p.net]);
    expect(at("R1")).toEqual([
      ["1", 5000, 4200, "A"],
      ["2", 5000, 5800, "B"],
    ]);
    expect(at("R2")).toEqual([
      ["1", 10000, 4200, "A"],
      ["2", 10000, 5800, "B"],
    ]);
  });

  it("states a pin's pad in its footprint and padstack, and not again as copper", () => {
    expect(board.footprints?.R0603.pads).toEqual([
      { pin: "1", x: -800, y: 0, padstack: "SMD" },
      { pin: "2", x: 800, y: 0, padstack: "SMD" },
    ]);
    expect(board.padstacks).toEqual({
      SMD: {
        pads: {
          TOP: { shape: "rectangle", width: 1000, height: 600 },
          SM_TOP: { shape: "rectangle", width: 1100, height: 700 },
        },
      },
      VIA: {
        drill: 300,
        pads: { TOP: { shape: "circle", width: 600 }, BOTTOM: { shape: "circle", width: 600 } },
      },
    });
    expect(board.copper).toEqual({
      A: {
        vias: [{ x: 8000, y: 4200, padstack: "VIA" }],
        tracks: [
          {
            layer: "TOP",
            points: [
              [5000, 4200],
              [8000, 4200],
            ],
            width: 200,
          },
          {
            layer: "BOTTOM",
            points: [
              [8000, 4200],
              [10000, 4200],
            ],
            width: 200,
          },
        ],
      },
    });
    expect(Object.keys(board.drawings ?? {})).toEqual(["outline"]);
  });

  it("mirrors a part on the bottom that the file marks only by its layer", () => {
    const text = ipc2581Sample()
      .replace(
        '<Layer name="DRILL"',
        '<Layer name="ASSY_B" layerFunction="ASSEMBLY" side="BOTTOM" polarity="POSITIVE"/><Layer name="DRILL"'
      )
      .replace(
        /layerRef="BOTTOM" part="RES">\s*<Xform rotation="90" mirror="true"\/>/,
        'layerRef="ASSY_B" part="RES"><Xform rotation="90"/>'
      );
    expect(text).toContain('layerRef="ASSY_B" part="RES"');
    expect(read(text).board.components.R2).toEqual(board.components.R2);
  });

  it("makes the padstacks a file does not name from the pads its layers show", () => {
    const text = ipc2581Sample()
      .replaceAll(' padstackDefRef="SMD"', "")
      .replaceAll(' padstackDefRef="VIA"', "")
      .replace(/<PadStackDef[\s\S]*<\/PadStackDef>/, "");
    const unnamed = read(text).board;
    expect(valid(unnamed)).toBeTruthy();
    expect(unnamed.footprints?.R0603.pads.map((p) => p.padstack)).toEqual([
      "padstack 1",
      "padstack 1",
    ]);
    expect(unnamed.padstacks).toEqual({
      "padstack 1": board.padstacks?.SMD,
      // the hole is the one the drill layer shows at the pad
      "padstack 2": board.padstacks?.VIA,
    });
    expect(unnamed.copper?.A.vias).toEqual([{ x: 8000, y: 4200, padstack: "padstack 2" }]);
  });

  it("states a slot as the hole of the padstack whose uses lie on it", () => {
    const slot = (points: string) =>
      `<LayerFeature layerRef="DRILL"><Set geometry="VIA"><SlotCavity name="S1" platingStatus="PLATED"><Outline><Polygon>${points}</Polygon></Outline></SlotCavity></Set></LayerFeature>`;
    const square = read(
      ipc2581Sample(
        slot(
          '<PolyBegin x="7.5" y="4"/><PolyStepSegment x="8.5" y="4"/><PolyStepSegment x="8.5" y="4.4"/><PolyStepSegment x="7.5" y="4.4"/><PolyStepSegment x="7.5" y="4"/>'
        )
      )
    );
    expect(square.board.padstacks?.VIA).toMatchObject({
      slot: { width: 1000, height: 400 },
      square: true,
    });
    expect(square.board.padstacks?.VIA.drill).toBeUndefined();
    expect(square.leftOut.slots).toBe(0);
    // an oval: two sides and two half circles, measured to the ends of its arcs
    const oval = read(
      ipc2581Sample(
        slot(
          '<PolyBegin x="7.7" y="4"/><PolyStepSegment x="8.3" y="4"/><PolyStepCurve x="8.3" y="4.4" centerX="8.3" centerY="4.2" clockwise="false"/><PolyStepSegment x="7.7" y="4.4"/><PolyStepCurve x="7.7" y="4" centerX="7.7" centerY="4.2" clockwise="false"/>'
        )
      )
    );
    expect(oval.board.padstacks?.VIA.slot).toEqual({ width: 1000, height: 400 });
    expect(oval.board.padstacks?.VIA.square).toBeUndefined();
    // a slot on no pin is counted, not stated
    const stray = read(
      ipc2581Sample(
        slot(
          '<PolyBegin x="1" y="1"/><PolyStepSegment x="2" y="1"/><PolyStepSegment x="2" y="1.4"/><PolyStepSegment x="1" y="1.4"/>'
        )
      )
    );
    expect(stray.leftOut.slots).toBe(1);
    expect(stray.board.padstacks?.VIA).toEqual(board.padstacks?.VIA);
  });

  it("counts what it leaves out", () => {
    const more = read(
      ipc2581Sample(
        '<LayerFeature layerRef="TOP"><Set polarity="NEGATIVE"><Features><Polyline><PolyBegin x="1" y="1"/><PolyStepSegment x="2" y="1"/><LineDescRef id="W02"/></Polyline></Features></Set></LayerFeature>' +
          '<LayerFeature layerRef="NOWHERE"><Set><Features><Polyline><PolyBegin x="1" y="1"/><PolyStepSegment x="2" y="1"/><LineDescRef id="W02"/></Polyline></Features></Set></LayerFeature>'
      )
    );
    expect(more.leftOut).toMatchObject({ negativeSets: 1, undeclaredLayers: 1 });
    expect(more.board).toEqual(board);
  });

  it("keeps a pad that names its pin with that pin, wherever the layer shows it", () => {
    // the pads name no padstack, and R1 pin 1 is shown 50 µm from where its part puts it
    const plain = ipc2581Sample().replaceAll('<Pad padstackDefRef="SMD">', "<Pad>");
    const there = read(plain).board;
    const moved = read(
      plain.replaceAll('<Location x="5" y="4.2"/>', '<Location x="5.05" y="4.2"/>')
    ).board;
    expect(moved.nets).toEqual(there.nets);
    expect(moved.copper?.A.vias).toEqual(there.copper?.A.vias);
    expect(moved.copper?.A.vias).toHaveLength(1);
  });

  it("states what the bill of materials says of a part, a net without pins, and a numbered character", () => {
    const more = read(
      ipc2581Sample(
        '<Bom><BomItem OEMDesignNumberRef="RES" description="resistor &#x2126; &#x110000;"><RefDes name="R1"/>' +
          '<Characteristics><Textual textualCharacteristicName="VALUE" textualCharacteristicValue="10K"/></Characteristics></BomItem></Bom>' +
          '<LogicalNet name="SPARE"/>'
      )
    );
    expect(more.board.components.R1.properties).toMatchObject({
      description: "resistor \u2126 &#x110000;",
      VALUE: "10K",
    });
    expect(more.board.nets.SPARE).toEqual({});
  });

  it("keeps the profile on a layer of its own beside a layer the file names outline", () => {
    const named = read(
      ipc2581Sample().replace(
        '<Layer name="DRILL"',
        '<Layer name="outline" layerFunction="DOCUMENT" side="ALL" polarity="POSITIVE"/><Layer name="FAB" layerFunction="BOARD_OUTLINE" side="ALL" polarity="POSITIVE"/><Layer name="DRILL"'
      )
    );
    const types = Object.fromEntries(named.board.layers.map((l) => [l.name, l.type]));
    expect(types).toMatchObject({ outline: "drawing", FAB: "drawing", "outline (2)": "outline" });
    expect(named.board.drawings?.["outline (2)"]).toEqual(board.drawings?.outline);
  });

  it("reads each length in the unit its part of the file states", () => {
    const inch = read(
      ipc2581Sample().replace('<CadHeader units="MILLIMETER">', '<CadHeader units="INCH">')
    );
    expect(inch.board.components.R1).toMatchObject({ x: 127000, y: 127000 });
    // the dictionary still states its figures in millimetres
    expect(inch.board.padstacks?.SMD.pads.TOP).toEqual({
      shape: "rectangle",
      width: 1000,
      height: 600,
    });
  });

  it("refuses a file that is not IPC-2581", () => {
    expect(readIpc2581Document("<eagle/>")).toBe("The file is not an IPC-2581 document");
  });
});

// The downloaded boards (test/fixtures/ipc2581/download-fixtures.sh): what the reader states
// for each. revision, copper layers, components, footprints, padstacks, nets, tracks, vias,
// pours, and what it counts as left out.
const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures");
const IPC = path.join(FIXTURES, "ipc2581");
const BOARDS: Array<[string, string | undefined, number[], Record<string, number>]> = [
  [
    "BeagleBone Black_PCB_RevC_No Logo_210401.xml",
    "C",
    [2, 419, 42, 336, 505, 1668, 860, 805],
    { undeclaredLayers: 464 },
  ],
  ["BeagleBone_Black_RevB6.xml", "B", [6, 391, 43, 329, 484, 2343, 854, 1334], { specs: 11 }],
  ["parallella-RevB.xml", "B", [12, 552, 42, 66, 638, 2763, 1846, 81], { figures: 107, specs: 23 }],
  [
    "testcase1-RevC.xml",
    "C",
    [12, 1656, 105, 90, 2436, 9972, 5800, 394],
    { specs: 23, unnamedPlaneAreas: 15 },
  ],
  ["testcase3-RevA.xml", "A", [6, 42, 8, 9, 262, 295, 111, 294], {}],
  ["testcase3-RevB.xml", "B", [6, 42, 8, 9, 261, 295, 111, 294], { specs: 22 }],
  ["testcase3-RevC.xml", "C", [6, 42, 8, 9, 261, 295, 111, 294], { specs: 11 }],
  [
    "testcase4-RevA-Zuken.xml",
    undefined,
    [8, 720, 28, 66, 1549, 2925, 3916, 5373],
    { negativeSets: 328 },
  ],
  ["testcase5-RevA.xml", "A", [13, 927, 63, 82, 1078, 4488, 2839, 172], {}],
  ["testcase6-RevA.xml", undefined, [9, 1267, 58, 67, 956, 5078, 2334, 116], {}],
  ["testcase9-RevC.xml", "C", [6, 60, 15, 29, 79, 286, 151, 9], { specs: 15 }],
];
const copperCount = (board: UniversalBoard, kind: "tracks" | "vias" | "pours") =>
  Object.values(board.copper ?? {}).reduce((sum, net) => sum + (net[kind]?.length ?? 0), 0);

const PRESENT = BOARDS.filter(([name]) => existsSync(path.join(IPC, name)));
// the boards are downloaded, and a checkout without them has nothing to run here
describe.skipIf(!PRESENT.length)("the downloaded IPC-2581 boards", () => {
  it.each(PRESENT)(
    "%s",
    (name, revision, counts, leftOut) => {
      const document = read(readFileSync(path.join(IPC, name), "utf8"));
      const { board } = document;
      expect(valid(board)).toBeTruthy();
      expect(document.revision).toBe(revision);
      expect([
        board.layers.filter((layer) => layer.type === "copper").length,
        Object.keys(board.components).length,
        Object.keys(board.footprints ?? {}).length,
        Object.keys(board.padstacks ?? {}).length,
        Object.keys(board.nets).length,
        copperCount(board, "tracks"),
        copperCount(board, "vias"),
        copperCount(board, "pours"),
      ]).toEqual(counts);
      expect(Object.fromEntries(Object.entries(document.leftOut).filter(([, n]) => n))).toEqual(
        leftOut
      );
      // every pin of a net is a pad of its part
      for (const members of Object.values(board.nets))
        for (const [refdes, pins] of Object.entries(members)) {
          const pads = board.footprints?.[board.components[refdes]?.footprint]?.pads;
          if (pads) for (const pin of pins) expect(pads.some((pad) => pad.pin === pin)).toBe(true);
        }
    },
    60_000
  );
});

describe("a plane drawn in the negative", () => {
  // the sample with a plane between its two layers, cut in two by a line from edge to edge;
  // the sample's via, on net A at (8, 4.2), states nothing on the plane and so reaches it
  const withPlane = (features: string, padOnPlane = "", more = "") =>
    ipc2581Sample(`<LayerFeature layerRef="PLANE"><Set>${features}</Set></LayerFeature>${more}`)
      .replace(
        '<Layer name="BOTTOM"',
        '<Layer name="PLANE" layerFunction="PLANE" side="INTERNAL" polarity="NEGATIVE"/>\n<Layer name="BOTTOM"'
      )
      .replace(
        '<PadstackPadDef layerRef="BOTTOM" padUse="REGULAR"><Location x="0" y="0"/><StandardPrimitiveRef id="VIAPAD"/>',
        `${padOnPlane}<PadstackPadDef layerRef="BOTTOM" padUse="REGULAR"><Location x="0" y="0"/><StandardPrimitiveRef id="VIAPAD"/>`
      );
  const cut =
    '<Features><Polyline><PolyBegin x="12" y="-1"/><PolyStepSegment x="12" y="11"/>' +
    '<LineDescRef id="W02"/></Polyline></Features>';
  const pours = (text: string) => {
    const { board, leftOut } = read(text);
    expect(valid(board)).toBeTruthy();
    const on = Object.entries(board.copper ?? {}).flatMap(([net, copper]) =>
      (copper.pours ?? []).filter((pour) => pour.layer === "PLANE").map((pour) => ({ net, pour }))
    );
    return { on, leftOut, board };
  };

  // a second via, on net B at (16, 4.2), on the other side of the cut
  const viaB = ["TOP", "BOTTOM"]
    .map(
      (layer) =>
        `<LayerFeature layerRef="${layer}"><Set net="B" padUsage="VIA"><Pad padstackDefRef="VIA">` +
        `<Location x="16" y="4.2"/><StandardPrimitiveRef id="VIAPAD"/></Pad></Set></LayerFeature>`
    )
    .join("");

  it("states each piece of the profile the layer leaves, under the net of the hole in it", () => {
    const { on, leftOut, board } = pours(withPlane(cut, "", viaB));
    expect(board.layers.find((layer) => layer.name === "PLANE")).toMatchObject({ negative: true });
    // the board is 20 by 10 mm and the line 0.2 mm wide at x = 12: 11.9 by 10 and 7.9 by 10
    const piece = (net: string) => on.find((p) => p.net === net)!.pour.points.map(([x]) => x);
    expect(on.map((p) => p.net).sort()).toEqual(["A", "B"]);
    expect([Math.min(...piece("A")), Math.max(...piece("A"))]).toEqual([0, 11900]);
    expect([Math.min(...piece("B")), Math.max(...piece("B"))]).toEqual([12100, 20000]);
    // the line stays drawn on the layer
    expect(board.drawings?.PLANE).toHaveLength(1);
    expect(leftOut.unnamedPlaneAreas).toBe(0);
  });

  it("states a plane that holes of one net reach under that net in every piece", () => {
    const { on, leftOut } = pours(withPlane(cut));
    expect(on.map((p) => p.net)).toEqual(["A", "A"]);
    expect(leftOut.unnamedPlaneAreas).toBe(0);
  });

  it("takes a hole with a pad on the plane's layer as cut off from the plane", () => {
    const { on, leftOut } = pours(
      withPlane(
        cut,
        '<PadstackPadDef layerRef="PLANE" padUse="REGULAR"><Location x="0" y="0"/><StandardPrimitiveRef id="VIAPAD"/></PadstackPadDef>'
      )
    );
    expect(on.map((p) => p.net)).toEqual(["", ""]);
    expect(leftOut.unnamedPlaneAreas).toBe(2);
  });
});

// A plane drawn in the negative: the file draws what is removed and names no net for the
// copper, so each piece of copper left is under the net of the holes that reach it (§3.10).
const SPLIT = path.join(IPC, "testcase5-RevA.xml");
describe.skipIf(!existsSync(SPLIT))("the planes of a file that draws them in the negative", () => {
  it("states each piece of a plane's copper under the net of the holes that reach it", () => {
    const document = read(readFileSync(SPLIT, "utf8"));
    const on = (layer: string) =>
      Object.entries(document.board.copper ?? {})
        .flatMap(([net, copper]) =>
          (copper.pours ?? []).filter((pour) => pour.layer === layer).map(() => net)
        )
        .sort();
    expect(on("GND2")).toEqual(
      ["DGND_PLANE", "FG1", "GND", "GNDEARTH", "GNDEARTH", "N48V", "NEG48A_S", "NEG48_RTN_S"].sort()
    );
    expect(on("VCC2")).toEqual(
      ["3.3V_PLANE", "FG1", "GNDEARTH", "GNDEARTH", "P3P3V", "UNNAMED_13_CCAP_I227_B"].sort()
    );
    expect(document.leftOut.unnamedPlaneAreas).toBe(0);
    expect(document.leftOut.wholePlanes).toBe(0);
  }, 60_000);
});

// One board in two formats: the BeagleBone Black as its design tool saved it, and as the
// same tool exported it to IPC-2581 (top and bottom layers only).
const BBB_BRD = path.join(
  FIXTURES,
  "cadence/BeagleBone-Black/ALLEGRO/BeagleBone Black_PCB_RevC_No Logo_210401.brd"
);
const BBB_XML = path.join(IPC, "BeagleBone Black_PCB_RevC_No Logo_210401.xml");

describe.skipIf(!existsSync(BBB_BRD) || !existsSync(BBB_XML))(
  "a board and its IPC-2581 export",
  () => {
    /** Each placed pad: the box of its top-side figure, its hole and its net, by part and place. */
    const padsOf = (board: UniversalBoard): Map<string, string> => {
      const out = new Map<string, string>();
      const nets = netsByPin(board);
      const step = (v: number) => Math.round(v / 5) * 5;
      for (const refdes of Object.keys(board.components)) {
        const bottom = isBottom(board, board.components[refdes].layer);
        for (const placed of placedPads(board, refdes, nets)) {
          const stack = board.padstacks![placed.padstack];
          const { x = 0, y = 0, ...figure } = stack.pads.TOP;
          const points = placePoints(
            placePoints(
              padOutline(figure as typeof stack.pads.TOP).points,
              { x, y, rotation: 0 },
              false
            ),
            { x: placed.x, y: placed.y, rotation: placed.rotation ?? 0 },
            bottom
          );
          const box = boundsOf([points], true)!;
          const net = placed.net?.startsWith("Unused_") ? undefined : placed.net;
          out.set(
            `${refdes} ${step(placed.x)},${step(placed.y)}`,
            `${[box.minX, box.minY, box.maxX, box.maxY].map(step)} ${stack.slot ? "slot" : stack.drill ? Math.round(stack.drill) : "smd"} ${net ?? ""}`
          );
        }
      }
      return out;
    };
    const lengthOn = (board: UniversalBoard, layer: string) =>
      Math.round(
        Object.values(board.copper ?? {})
          .flatMap((net) => net.tracks ?? [])
          .filter((track) => track.layer === layer)
          .reduce((sum, track) => sum + pathLength(track.points), 0)
      );

    it("agree on every part, pad and track of the layers the export holds", async () => {
      const loaded = await loadBoard(BBB_BRD, nodeFileReader);
      if (typeof loaded === "string") throw new Error(loaded);
      const [brd, ipc] = [loaded.board, read(readFileSync(BBB_XML, "utf8")).board];

      // the 413 parts of the board, placed alike; the export adds 6 it gives no name of the board's
      expect(Object.keys(brd.components)).toHaveLength(413);
      for (const [refdes, part] of Object.entries(brd.components)) {
        const { footprint, layer, x, y, rotation } = ipc.components[refdes];
        expect({ footprint, layer, rotation }).toEqual({
          footprint: part.footprint,
          layer: part.layer,
          rotation: part.rotation,
        });
        expect(Math.hypot(x - part.x, y - part.y)).toBeLessThan(2);
      }
      expect(Object.keys(ipc.components).filter((refdes) => !brd.components[refdes])).toHaveLength(
        6
      );

      // every net of the board, pin for pin; the export adds a net for each pin on none
      const pins = (members: Record<string, string[]>) =>
        Object.fromEntries(
          Object.entries(members).map(([refdes, list]) => [refdes, [...list].sort()])
        );
      for (const [net, members] of Object.entries(brd.nets))
        expect(pins(ipc.nets[net]), net).toEqual(pins(members));
      const added = Object.keys(ipc.nets).filter((net) => !brd.nets[net]);
      expect(added).toHaveLength(171);
      expect(added.every((net) => net.startsWith("Unused_"))).toBe(true);

      // 1,769 pads: the same copper box, hole and net
      const [a, b] = [padsOf(brd), padsOf(ipc)];
      expect(a.size).toBe(1769);
      for (const [key, pad] of a) expect(b.get(key), key).toBe(pad);

      for (const layer of ["TOP", "BOTTOM"])
        expect(lengthOn(ipc, layer)).toBe(lengthOn(brd, layer));
      expect(copperCount(ipc, "vias")).toBe(860);

      // the same poured copper, voids taken out. The export also states three fiducial dots
      // as filled areas on nets of their own, which the board has as pads.
      const pours = (board: UniversalBoard, layer: string, known: (net: string) => boolean) =>
        Object.entries(board.copper ?? {})
          .filter(([net]) => known(net))
          .flatMap(([, copper]) => copper.pours ?? [])
          .filter((pour) => pour.layer === layer);
      const areaOf = (list: ReturnType<typeof pours>) =>
        list.reduce(
          (sum, pour) =>
            sum +
            Math.abs(ringArea(pour.points)) -
            (pour.voids ?? []).reduce((holes, hole) => holes + Math.abs(ringArea(hole)), 0),
          0
        ) / 1e6;
      let dots = 0;
      for (const layer of ["TOP", "BOTTOM"]) {
        const [a, b] = [pours(brd, layer, () => true), pours(ipc, layer, (net) => net in brd.nets)];
        expect(b).toHaveLength(a.length);
        expect(areaOf(b)).toBeCloseTo(areaOf(a), 3);
        dots += pours(ipc, layer, (net) => !(net in brd.nets)).length;
      }
      expect(dots).toBe(3);

      // the board says two of its layers are drawn without their unconnected pads; the
      // export, which holds the layers and not how the board plots them, says so of none
      const leftOut = (board: UniversalBoard) =>
        board.layers.filter((l) => l.unconnectedPads === false).map((l) => l.name);
      expect(leftOut(brd)).toEqual(["LYR2_GND", "LYR5_PWR"]);
      expect(leftOut(ipc)).toEqual([]);
    }, 60_000);
  }
);
