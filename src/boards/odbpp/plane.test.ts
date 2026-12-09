/**
 * The copper of a negative layer and the thickness of a job's layers
 * (docs/odbpp-format.md §13 and §16).
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { nodeFileReader } from "../../parsers/context.js";
import { loadBoard } from "../load.js";
import { ringArea } from "../measure.js";
import type { BoardPoint } from "../universal-board.js";
import { inArea, planeCopper } from "../plane.js";
import { layerStackup } from "./stackup.js";

const ODB = path.resolve(import.meta.dirname, "../../../test/fixtures/odbpp");

const load = async (full: string) => {
  const loaded = await loadBoard(full, nodeFileReader);
  if (typeof loaded === "string") throw new Error(loaded);
  return loaded;
};

const area = (a: { points: BoardPoint[]; voids?: BoardPoint[][] }) =>
  (ringArea(a.points) - (a.voids ?? []).reduce((sum, v) => sum + ringArea(v), 0)) / 1e6;

const SQUARE: BoardPoint[] = [
  [0, 0],
  [10000, 0],
  [10000, 10000],
  [0, 10000],
];

describe("the copper a negative layer leaves", () => {
  it("is the outline as it is where nothing is drawn", () => {
    expect(planeCopper([{ points: SQUARE }], [])).toEqual([{ points: SQUARE }]);
  });

  it("takes out what a round pen covers along an arc: the band and the round at each end", () => {
    // half a turn of radius 2 mm with a 0.5 mm pen: pi x 2 x 0.5 for the band, pi x 0.25² for the ends
    const [copper] = planeCopper(
      [{ points: SQUARE }],
      [
        {
          width: 500,
          points: [
            [7000, 5000],
            [3000, 5000, 5000, 5000, "ccw"],
          ],
        },
      ]
    );
    expect(100 - area(copper)).toBeCloseTo(Math.PI * 2 * 0.5 + Math.PI * 0.25 ** 2, 2);
    // a pen wider than the arc covers the arc's centre too: nothing is left inside
    const [filled] = planeCopper(
      [{ points: SQUARE }],
      [
        {
          width: 1000,
          points: [
            [5100, 5000],
            [4900, 5000, 5000, 5000, "ccw"],
          ],
        },
      ]
    );
    expect(filled.voids).toHaveLength(1);
    expect(inArea(filled, 5000, 5000)).toBe(false);
    // a whole circle of radius 2 mm with a 0.5 mm pen leaves the disc inside it as a second piece
    const pieces = planeCopper(
      [{ points: SQUARE }],
      [
        {
          width: 500,
          points: [
            [7000, 5000],
            [7000, 5000, 5000, 5000, "ccw"],
          ],
        },
      ]
    );
    expect(pieces).toHaveLength(2);
    expect(100 - pieces.reduce((sum, p) => sum + area(p), 0)).toBeCloseTo(Math.PI * 2 * 2 * 0.5, 2);
    // a text takes out the lines that draw it
    const [lettered] = planeCopper(
      [{ points: SQUARE }],
      [
        {
          text: "I",
          x: 5000,
          y: 5000,
          height: 1000,
          shapes: [
            {
              width: 200,
              points: [
                [5000, 4500],
                [5000, 5500],
              ],
            },
          ],
        },
      ]
    );
    expect(100 - area(lettered)).toBeCloseTo(0.2 + Math.PI * 0.1 ** 2, 2);
  });

  it("is the outline less an area drawn inside it, as a void", () => {
    const [copper, ...rest] = planeCopper(
      [{ points: SQUARE }],
      [
        {
          points: [
            [2000, 2000],
            [4000, 2000],
            [4000, 4000],
            [2000, 4000],
          ],
        },
      ]
    );
    expect(rest).toEqual([]);
    expect(copper.voids).toHaveLength(1);
    expect(area(copper)).toBeCloseTo(96, 6);
  });

  it("is two pieces where a line cuts the outline through, each less half the pen", () => {
    const pieces = planeCopper(
      [{ points: SQUARE }],
      [
        {
          width: 1000,
          points: [
            [5000, -2000],
            [5000, 12000],
          ],
        },
      ]
    );
    expect(pieces).toHaveLength(2);
    for (const piece of pieces) expect(area(piece)).toBeCloseTo(45, 6);
    expect(inArea(pieces[0], 1000, 1000) !== inArea(pieces[1], 1000, 1000)).toBe(true);
    expect(pieces.some((piece) => inArea(piece, 5000, 5000))).toBe(false);
  });

  it("gives the NFC-WISP plane the area of its copper, under the net of its holes", async () => {
    const { board } = await load(path.join(ODB, "altium-nfc-wisp/odb"));
    const pours = board.copper!.GND.pours!.filter((pour) => pour.layer === "PLANE1");
    expect(pours).toHaveLength(1);
    // the board's own pour less what its plane layer draws is 1,850.3 mm²
    expect(area(pours[0])).toBeCloseTo(1850.6, 1);
  });

  it("states each piece of a split plane under the net of the holes that reach it", async () => {
    const { board, note } = await load(path.join(ODB, "altium-infinity-esc/odb"));
    const on = (layer: string) =>
      Object.entries(board.copper!)
        .filter(([, copper]) => copper.pours?.some((pour) => pour.layer === layer))
        .map(([net]) => net)
        .sort();
    expect(on("PLANE1")).toEqual(["GND"]);
    expect(on("PLANE2")).toEqual(["12V", "5V", "NetC43_2", "VCC", "VDD"]);
    expect(note).not.toMatch(/split|could not be worked out/);
  });
});

describe("a layer's thickness and material from its attributes", () => {
  const MM =
    "UNITS=MM\n.layer_dielectric = 0.24\n.copper_weight = 35\n.dielectric_constant = 4.5\n.loss_tangent = 0.035\n.material = fr4\n";

  it("states a dielectric row's thickness, constant, loss and material", () => {
    expect(layerStackup("dielectric", MM, 25400, true)).toEqual({
      thickness: 240,
      material: "fr4",
      dielectricConstant: 4.5,
      lossTangent: 0.035,
    });
  });

  it("takes the unit from the job where the file states none", () => {
    expect(layerStackup("soldermask", ".layer_dielectric = 0.0004\n", 25400, true)).toEqual({
      thickness: 10.16,
    });
    expect(
      layerStackup("soldermask", ".layer_dielectric=0.01\n.material=not_specified\n", 1000, true)
    ).toEqual({
      thickness: 10,
    });
  });

  it("states a copper row's weight as its thickness in a file in millimetres only", () => {
    expect(layerStackup("copper", MM, 25400, true)).toEqual({ thickness: 35 });
    // ounces, in a file in inches: the job does not hold the thickness of an ounce
    expect(layerStackup("copper", ".copper_weight = 0.9929078\n", 25400, true)).toEqual({});
    // a weight no copper layer has in micrometres: a tool that wrote ounces or millimetres
    expect(layerStackup("copper", "UNITS=MM\n.copper_weight = 1.0\n", 1000, true)).toEqual({});
  });

  it("states nothing in a job whose matrix has no dielectric row", () => {
    expect(layerStackup("copper", MM, 1000, false)).toEqual({});
    expect(layerStackup("soldermask", MM, 1000, false)).toEqual({});
  });

  it("gives the PC069C job the thicknesses its board states", async () => {
    const { board } = await load(path.join(ODB, "allegro-pc069c/pc069c_toplevel_25.tgz"));
    const of = (type: string) =>
      board.layers.filter((layer) => layer.type === type).map((layer) => layer.thickness);
    expect(of("copper")).toEqual([18, 35, 35, 35, 35, 18]);
    expect(of("dielectric")).toEqual([240, 360, 240, 360, 240]);
    expect(board.layers.find((layer) => layer.type === "dielectric")).toMatchObject({
      dielectricConstant: 4.5,
      lossTangent: 0.035,
    });
  });
});
