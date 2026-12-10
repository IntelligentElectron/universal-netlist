import { describe, it, expect } from "vitest";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ipc2581Sample } from "../../../test/helpers/ipc2581-sample.js";
import {
  queryFootprint as queryFootprintIn,
  type FootprintQueryResult,
} from "./board-footprint.js";
import {
  queryComponent as queryComponentIn,
  type BoardComponentResult,
} from "./board-component.js";
import { queryNet as queryNetIn, type BoardNetsResult } from "./board-net.js";
import { serviceContextFromEnvironment } from "../context.js";
import { callTool } from "../../tools/index.js";
import type { Detail } from "../../boards/detail.js";

const context = serviceContextFromEnvironment();
const queryFootprint = (
  file: string,
  pattern: string,
  detail: Detail = "summary",
  page = { maxResults: 50, offset: 0 }
) => queryFootprintIn(file, pattern, detail, page, context);
const queryComponent = (file: string, refdes: string, detail: Detail = "summary") =>
  queryComponentIn(file, refdes, detail, context);
const queryNet = (file: string, pattern: string, detail: Detail = "summary") =>
  queryNetIn(file, pattern, detail, { maxResults: 50, offset: 0 }, context);

const BBB = path.resolve(
  import.meta.dirname,
  "../../../test/fixtures/cadence/BeagleBone-Black/ALLEGRO/BeagleBone Black_PCB_RevC_No Logo_210401.brd"
);

// Every padstack's drill, plating and its pad on each layer equal the PadStackDefs of the board's
// IPC-2581 export. The document states the padstacks the board uses: 63 of the file's 336.
describe.skipIf(!existsSync(BBB))("query_board_footprint on an Allegro .brd", () => {
  it("describes a through-hole padstack layer by layer", async () => {
    const r = (await queryFootprint(BBB, "^60S32D$")) as FootprintQueryResult;
    const square = { shape: "rectangle", width: 1524, height: 1524 };
    const mask = { shape: "rectangle", width: 1676.4, height: 1676.4 };
    expect(r).toEqual({
      pattern: "^60S32D$",
      footprints: [],
      footprintCount: 0,
      padstacks: [
        {
          name: "60S32D",
          drill: 889,
          pads: {
            TOP: square,
            LYR2_GND: square,
            LYR3: square,
            LYR4: square,
            LYR5_PWR: square,
            BOTTOM: square,
            "PIN/SOLDERMASK_TOP": mask,
            "PIN/SOLDERMASK_BOTTOM": mask,
          },
          footprintNames: ["HEADER23X2"],
          viaCount: 0,
        },
      ],
      padstackCount: 1,
    });
  });

  it("reads slots, unplated holes and the vias that use a padstack", async () => {
    const r = (await queryFootprint(
      BBB,
      "^(65X100OB_26X60SLOT|RD128-160|18RD8-1)$"
    )) as FootprintQueryResult;
    const byName = Object.fromEntries(r.padstacks.map((p) => [p.name, p]));
    expect(byName["65X100OB_26X60SLOT"].slot).toEqual({ width: 381, height: 1270 });
    expect(byName["65X100OB_26X60SLOT"]).not.toHaveProperty("drill");
    expect(byName["RD128-160"]).toMatchObject({ drill: 3251.2, plated: false });
    expect(byName["18RD8-1"]).toMatchObject({ drill: 203.2, footprintNames: [] });
    expect(byName["18RD8-1"].viaCount).toBe(543);
  });

  it("describes a footprint, its pads and the parts placed with it", async () => {
    const r = (await queryFootprint(BBB, "^MICRO_SD", "full")) as FootprintQueryResult;
    const [fp] = r.footprints;
    expect(fp).toMatchObject({
      name: "MICRO_SD_15X14_3X1_8MM",
      padCount: 14,
      componentRefdes: ["P10"],
      componentCount: 1,
    });
    // in the footprint's own frame
    expect(fp.pads).toContainEqual({
      pin: "10",
      x: -849.884,
      y: 8979.916,
      padstack: "1_3X1_4MM_REC",
    });
    expect(fp.drawings!["PACKAGE GEOMETRY/SILKSCREEN_TOP"].length).toBeGreaterThan(0);
    expect(fp.drawingCount).toBe(Object.values(fp.drawings!).reduce((n, f) => n + f.length, 0));
  });

  it("pages the definitions, footprints first, and states the true counts", async () => {
    const r = (await queryFootprint(BBB, ".")) as FootprintQueryResult;
    expect(r).toMatchObject({ footprintCount: 41, padstackCount: 63, nextOffset: 50 });
    expect([r.footprints.length, r.padstacks.length]).toEqual([41, 9]);
    expect(r.notes).toEqual([
      "definitions shows entries 1-50 of 104. Pass offset=50 for the next page.",
    ]);
    const rest = (await queryFootprint(BBB, ".", "summary", {
      maxResults: 100,
      offset: 50,
    })) as FootprintQueryResult;
    expect([rest.footprints.length, rest.padstacks.length]).toEqual([0, 54]);
    expect(rest.nextOffset).toBeUndefined();
    const all = (await queryFootprint(BBB, ".", "summary", {
      maxResults: 500,
      offset: 0,
    })) as FootprintQueryResult;
    expect([...r.padstacks, ...rest.padstacks].map((p) => p.name)).toEqual(
      all.padstacks.map((p) => p.name)
    );
  });

  it("gives a component's properties and padstacks", async () => {
    const c = (await queryComponent(BBB, "P10")) as BoardComponentResult;
    expect(c.properties!.DEVICE_CLASS).toBe("MicroSD Card_10+4P");
    expect(c.padstackNames).toContain("1_88X0_6MM_REC");
  });

  it("gives net properties", async () => {
    const n = (await queryNet(BBB, "^DDR_CKE$")) as BoardNetsResult;
    expect(n.matches[0].properties).toEqual({ TOTAL_ETCH_LENGTH: "978MIL:988MIL" });
  });
});

describe("query_board_footprint errors", () => {
  it("names a missing file and a pattern with no match", async () => {
    expect(await queryFootprint("/no/such/board.xml", "X")).toEqual({
      error: "File not found: '/no/such/board.xml'.",
    });
    if (existsSync(BBB))
      expect(await queryFootprint(BBB, "NO_SUCH_FOOTPRINT")).toHaveProperty("error");
  });
});

describe("query_board_footprint on an IPC-2581 file", () => {
  it("lists the footprints and padstacks with who uses them", async () => {
    const sample = path.join(mkdtempSync(path.join(tmpdir(), "footprint-")), "sample.xml");
    writeFileSync(sample, ipc2581Sample());
    expect(await queryFootprint(sample, "R0603|VIA", "full")).toEqual({
      pattern: "R0603|VIA",
      footprints: [
        {
          name: "R0603",
          padCount: 2,
          padstackNames: ["SMD"],
          componentRefdes: ["R1", "R2"],
          componentCount: 2,
          pads: [
            { pin: "1", x: -800, y: 0, padstack: "SMD" },
            { pin: "2", x: 800, y: 0, padstack: "SMD" },
          ],
          drawingCount: 0,
        },
      ],
      footprintCount: 1,
      padstacks: [
        {
          name: "VIA",
          drill: 300,
          pads: { TOP: { shape: "circle", width: 600 }, BOTTOM: { shape: "circle", width: 600 } },
          footprintNames: [],
          viaCount: 1,
        },
      ],
      padstackCount: 1,
    });
  });
});

describe("a page of footprints in full detail", () => {
  it("ends before a footprint the answer cannot hold, and the next page starts there", async () => {
    const seen: string[] = [];
    for (let offset: number | undefined = 0, pages = 0; offset !== undefined; pages++) {
      if (pages > 60) throw new Error("the pages do not end");
      const r = (await queryFootprint(BBB, ".", "full", {
        maxResults: 50,
        offset,
      })) as FootprintQueryResult;
      // only a page's first footprint may be cut
      if (r.truncated) expect(r.footprints.length).toBe(1);
      seen.push(...r.footprints.map((f) => f.name), ...r.padstacks.map((p) => p.name));
      offset = r.nextOffset;
    }
    expect(seen.length).toBe(104);
    expect(new Set(seen).size).toBe(104);
  });
});

describe("a board file that states no board content", () => {
  it("answers empty lists and says the board is empty, and a blank board path is refused", async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "empty-")), "root.xml");
    writeFileSync(file, `<IPC-2581 revision="C"><Content/></IPC-2581>`);
    expect(await queryFootprint(file, ".")).toEqual({
      pattern: ".",
      footprints: [],
      footprintCount: 0,
      padstacks: [],
      padstackCount: 0,
      notes: ["The board defines no footprint and no padstack."],
    });
    const overview = (await callTool("get_board_overview", { board: file })) as {
      notes?: string[];
    };
    expect(overview.notes?.[0]).toBe(
      "This board states no content: no components, no nets, no copper and no drawings."
    );
    // each pattern tool says the board defines none of what it looks for, whatever the pattern
    const kicad = path.join(path.dirname(file), "empty.kicad_pcb");
    writeFileSync(kicad, "(kicad_pcb (version 20221018) (generator pcbnew))\n");
    for (const board of [file, kicad]) {
      expect(await callTool("query_board_layer", { board, pattern: "." })).toEqual({
        layers: [],
        itemCount: 0,
        notes: ["The board defines no layer."],
      });
      expect(await callTool("query_board_net", { board, pattern: "x" })).toEqual({
        pattern: "x",
        matchCount: 0,
        matches: [],
        notes: ["The board defines no net."],
      });
      expect(
        ((await callTool("query_board_footprint", { board, pattern: "." })) as { notes: string[] })
          .notes
      ).toEqual(["The board defines no footprint and no padstack."]);
    }
    expect(await callTool("get_board_overview", { board: "   " })).toEqual({
      error: expect.stringContaining(
        '"board" takes the path of a board file or an ODB++ job folder'
      ),
    });
  });
});
