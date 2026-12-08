import { describe, it, expect } from "vitest";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ipc2581Sample } from "../../../test/helpers/ipc2581-sample.js";
import {
  queryComponent as queryComponentIn,
  type BoardComponentResult,
} from "./board-component.js";
import { serviceContextFromEnvironment } from "../context.js";
import type { Detail } from "../../boards/detail.js";

const context = serviceContextFromEnvironment();

const queryComponent = (file: string, refdes: string, detail: Detail = "summary") =>
  queryComponentIn(file, refdes, detail, context) as Promise<BoardComponentResult>;

const FIXTURE_DIR = path.resolve(import.meta.dirname, "../../../test/fixtures/ipc2581");
const BEAGLEBONE_REVB6 = path.join(FIXTURE_DIR, "BeagleBone_Black_RevB6.xml");
const PARALLELLA_REVB = path.join(FIXTURE_DIR, "parallella-RevB.xml");
const sample = path.join(mkdtempSync(path.join(tmpdir(), "component-")), "sample.xml");
writeFileSync(sample, ipc2581Sample());

describe("query_board_component on an IPC-2581 file", () => {
  it("states a component as the document does, with its nets and pad count", async () => {
    expect(await queryComponent(sample, "R1")).toEqual({
      refdes: "R1",
      footprint: "R0603",
      layer: "TOP",
      x: 5000,
      y: 5000,
      rotation: 90,
      properties: { part: "RES & 10K" },
      nets: { A: ["1"], B: ["2"] },
      padCount: 2,
      padstackNames: ["SMD"],
    });
  });

  it("places the pads of a bottom part where the bottom layer shows them", async () => {
    const r = await queryComponent(sample, "R2", "full");
    expect(r).toMatchObject({ layer: "BOTTOM", rotation: 270 });
    expect(r.pads).toEqual([
      { pin: "1", x: 10000, y: 4200, rotation: 270, padstack: "SMD", net: "A" },
      { pin: "2", x: 10000, y: 5800, rotation: 270, padstack: "SMD", net: "B" },
    ]);
  });

  it("matches a reference designator exactly", async () => {
    expect(await queryComponent(sample, "R")).toEqual({ error: "Component 'R' not found" });
    expect(await queryComponent(sample, "r1")).toEqual({ error: "Component 'r1' not found" });
    expect(await queryComponent(sample, "")).toEqual({ error: "refdes must be 1-200 characters" });
  });

  it.skipIf(!existsSync(BEAGLEBONE_REVB6))("reads the BeagleBone's processor", async () => {
    const r = await queryComponent(BEAGLEBONE_REVB6, "U5", "full");
    expect(r).toMatchObject({
      footprint: "AM33XX_15X15",
      layer: "TOP",
      x: 45720,
      y: 29210,
      rotation: 180,
      padCount: 324,
    });
    expect(r.properties).toMatchObject({ VALUE: "XAM3359AZCZ100" });
    expect(r.nets.VDDS).toEqual(["E6", "E14", "F9", "K13", "N6", "P9", "P14"]);
    // the answer holds 300 pads and says it holds a part of them
    expect(r.pads).toHaveLength(300);
    expect(r.truncated).toBe(true);
  });

  it.skipIf(!existsSync(PARALLELLA_REVB))("gives a chip capacitor its two pads", async () => {
    const r = await queryComponent(PARALLELLA_REVB, "C100", "full");
    expect(r.padCount).toBe(2);
    expect(r.pads!.map((p) => p.pin)).toEqual(["1", "2"]);
  });
});
