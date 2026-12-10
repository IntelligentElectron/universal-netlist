import { describe, it, expect } from "vitest";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ipc2581Sample } from "../../../test/helpers/ipc2581-sample.js";
import { queryNet as queryNetIn, type BoardNetsResult } from "./board-net.js";
import { serviceContextFromEnvironment } from "../context.js";
import type { Detail } from "../../boards/detail.js";

const context = serviceContextFromEnvironment();
const queryNet = (file: string, pattern: string, detail: Detail = "summary") =>
  queryNetIn(
    file,
    pattern,
    detail,
    { maxResults: 50, offset: 0 },
    context
  ) as Promise<BoardNetsResult>;

const FIXTURE_DIR = path.resolve(import.meta.dirname, "../../../test/fixtures/ipc2581");
const BEAGLEBONE = path.join(FIXTURE_DIR, "BeagleBone_Black_RevB6.xml");
const dir = mkdtempSync(path.join(tmpdir(), "net-"));
const sample = path.join(dir, "sample.xml");
writeFileSync(sample, ipc2581Sample());

describe("query_board_net pattern checks", () => {
  it("rejects a pattern over 200 characters and an invalid one", async () => {
    expect(await queryNet(sample, "A".repeat(201))).toEqual({
      error: "Regex pattern too long (max 200 characters)",
    });
    expect(await queryNet(sample, "A".repeat(200))).toMatchObject({ matchCount: 0 });
    expect(await queryNet(sample, "[invalid")).toEqual({
      error: "Invalid regex pattern: '[invalid'",
    });
  });

  it("lists every net for a pattern that matches them all, and none on a board with none", async () => {
    const all = (await queryNet(sample, ".")) as BoardNetsResult;
    expect(all.matchCount).toBe(2);
    expect(all.matches.map((m) => m.net)).toHaveLength(2);
    const bare = path.join(dir, "bare.xml");
    writeFileSync(bare, '<IPC-2581><CadHeader units="MILLIMETER"/><Step name="s"/></IPC-2581>');
    expect(await queryNet(bare, ".*")).toEqual({
      pattern: ".*",
      matchCount: 0,
      matches: [],
      notes: ["The board defines no net."],
    });
  });
});

describe("query_board_net on an IPC-2581 file", () => {
  it("sums a net's copper by layer and counts its vias by padstack", async () => {
    expect(await queryNet(sample, "^a$")).toEqual({
      pattern: "^a$",
      matchCount: 1,
      matches: [
        {
          net: "A",
          pins: { R1: ["1"], R2: ["1"] },
          pinCount: 2,
          copperByLayer: [
            {
              layer: "TOP",
              trackCount: 1,
              trackLength: 3000,
              trackWidths: [200],
              pourCount: 0,
              pourAreaMm2: 0,
            },
            {
              layer: "BOTTOM",
              trackCount: 1,
              trackLength: 2000,
              trackWidths: [200],
              pourCount: 0,
              pourAreaMm2: 0,
            },
          ],
          viaCount: 1,
          viasByPadstack: [{ padstack: "VIA", count: 1 }],
          totalLength: 5000,
        },
      ],
    });
  });

  it("gives the net's copper as the document states it at full detail", async () => {
    const [match] = (await queryNet(sample, "^A$", "full")).matches;
    expect(match.copper).toEqual({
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
      vias: [{ x: 8000, y: 4200, padstack: "VIA" }],
    });
  });

  it("states a net with pins and no copper", async () => {
    const [match] = (await queryNet(sample, "^B$")).matches;
    expect(match).toMatchObject({ net: "B", pinCount: 2, viaCount: 0, totalLength: 0 });
  });

  it.skipIf(!existsSync(BEAGLEBONE))("reads a supply net of the BeagleBone RevB6", async () => {
    const r = await queryNet(BEAGLEBONE, "^VDD_3V3B$");
    expect(r.matchCount).toBe(1);
    const [net] = r.matches;
    expect(net.pinCount).toBe(57);
    expect(net.pins.R157).toEqual(["2"]);
    expect(net.pins.U13).toEqual(["K9", "J10", "P3", "P5", "M4", "N4", "C6", "E6", "F5"]);
    expect(net.copperByLayer.map((l) => l.layer)).toContain("TOP");
    expect(net.copperByLayer.map((l) => l.layer)).toContain("BOTTOM");
    expect((await queryNet(BEAGLEBONE, "^VDD")).matchCount).toBeGreaterThan(1);
    expect(await queryNet(BEAGLEBONE, "^NONEXISTENT_NET_12345$")).toMatchObject({
      matchCount: 0,
      matches: [],
    });
  });
});
