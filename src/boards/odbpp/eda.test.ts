/**
 * The net data of an ODB++ job (docs/odbpp-format.md §13 and §14): the records of `eda/data`
 * and of a components file, the thermal of a plane, and the cuts of a rout layer.
 */
import { describe, expect, it } from "vitest";
import { readComponents, readEda } from "./eda.js";
import { readFeatures } from "./features.js";
import { readRout } from "./rout.js";
import { thermalRelief } from "./symbols.js";

describe("eda/data", () => {
  const eda = readEda(`HDR Some tool
UNITS=MM
LYR top bottom drill
NET $NONE$
NET VCC 3V3;0=1
SNT TOP T 0 1
FID C 0 7
FID H 2 3
SNT VIA
FID C 0 9
FID C 1 4
SNT TRC
FID C 0 12
FGR TEXT
FID C 0 99
PKG R0603 1.6 -1 -0.5 1 0.5
RC -1 -0.5 2 1
PIN 1 S -0.8 0 0 U U
PIN 2 S 0.8 0 0 U U ID=4
`);

  it("reads nets with their subnets, and the features each subnet names", () => {
    expect(eda.nets.map((net) => net.name)).toEqual(["$NONE$", "VCC 3V3"]);
    expect(eda.nets[1].subnets).toEqual([
      {
        kind: "pin",
        side: "T",
        component: 0,
        pin: 1,
        features: [
          { type: "C", layer: "top", feature: 7 },
          { type: "H", layer: "drill", feature: 3 },
        ],
      },
      {
        kind: "via",
        features: [
          { type: "C", layer: "top", feature: 9 },
          { type: "C", layer: "bottom", feature: 4 },
        ],
      },
      // a group of texts ends the subnet: its features are no net's
      { kind: "trace", features: [{ type: "C", layer: "top", feature: 12 }] },
    ]);
  });

  it("reads a package's pins in micrometres", () => {
    expect(eda.packages).toEqual([
      {
        name: "R0603",
        pins: [
          { name: "1", x: -800, y: 0 },
          { name: "2", x: 800, y: 0 },
        ],
      },
    ]);
  });

  it("reads a components file: parts, their pins and their properties", () => {
    const [part] = readComponents(`UNITS=MM
CMP 0 10 20 90.0 N R1 RES-10K ;0=1
PRP Value '10k'
TOP 0 10 19.2 90.0 N 1 0 R1-1
TOP 1 10 20.8 90.0 N 0 5 R1-2
`);
    expect(part).toEqual({
      refdes: "R1",
      package: 0,
      part: "RES-10K",
      x: 10000,
      y: 20000,
      // the file turns clockwise
      rotation: -90,
      mirrored: false,
      properties: { Value: "10k" },
      pins: [
        { pin: 0, name: "R1-1", x: 10000, y: 19200, net: 1 },
        { pin: 1, name: "R1-2", x: 10000, y: 20800, net: 0 },
      ],
    });
  });
});

describe("a thermal on a plane", () => {
  it("is the ring's outer circle, with the copper that stays as its void", () => {
    const relief = thermalRelief("thr1000x600x45x4x200", 1)!;
    expect(relief.shape).toBe("polygon");
    if (relief.shape !== "polygon") return;
    // four gaps: the outer circle in eight arcs, and the disc with four spokes inside it
    expect(relief.points).toHaveLength(9);
    expect(relief.voids).toHaveLength(1);
    for (const [x, y] of relief.points) expect(Math.hypot(x, y)).toBeCloseTo(500, 3);
    const radii = relief.voids![0].map(([x, y]) => Math.round(Math.hypot(x, y)));
    expect(new Set(radii)).toEqual(new Set([300, 500]));
  });

  it("is undefined for a symbol that is no round thermal, or whose spokes leave no ring", () => {
    expect(thermalRelief("r100", 1)).toBeUndefined();
    expect(thermalRelief("thr1000x600x45x4x700", 1)).toBeUndefined();
  });
});

describe("a rout layer", () => {
  const outline = [
    {
      points: [
        [0, 0],
        [100000, 0],
        [100000, 50000],
        [0, 50000],
      ] as [number, number][],
    },
  ];
  const square = (x: number, y: number, size: number) =>
    [
      [x, y, x + size, y],
      [x + size, y, x + size, y + size],
      [x + size, y + size, x, y + size],
      [x, y + size, x, y],
    ]
      .map((p) => `L ${p.map((v) => v / 1000).join(" ")} 0 P 0`)
      .join("\n");

  it("states a closed path inside the board as a cutout, and one line as a slot", () => {
    const rout = readRout(
      readFeatures(
        `UNITS=MM\n$0 r2000\n@0 .rout_plated\n${square(10000, 10000, 5000)}\nL 50 20 60 20 0 P 0;0\nL 70 20 80 20 0 P 0\nL 0 0 100 0 0 P 0\nL 100 0 100 50 0 P 0\nL 100 50 0 50 0 P 0\nL 0 50 0 0 0 P 0\n`
      ),
      outline
    );
    expect(rout.cutouts).toEqual([
      [
        [15000, 10000],
        [15000, 15000],
        [10000, 15000],
        [10000, 10000],
      ],
    ]);
    expect(rout.slots.features).toHaveLength(2);
    // the path around the board is the outline: nothing of this layer is left to draw
    expect(rout.edge).toBeUndefined();
    expect(rout.rest.features).toHaveLength(0);
  });

  it("keeps a path around the board that is not the outline, with how far the outline is from it", () => {
    const rout = readRout(
      readFeatures(
        "UNITS=MM\n$0 r2000\nL 1 1 99 1 0 P 0\nL 99 1 99 49 0 P 0\nL 99 49 1 49 0 P 0\nL 1 49 1 1 0 P 0\n"
      ),
      outline
    );
    expect(rout.edge).toEqual({ width: 98000, height: 48000, outside: [1000, 1000, 1000, 1000] });
    expect(rout.rest.features).toHaveLength(4);
    expect(rout.cutouts).toEqual([]);
  });
});
