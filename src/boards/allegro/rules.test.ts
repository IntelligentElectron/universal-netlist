import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { alignedBuffer } from "../load.js";
import type { UniversalBoard } from "../universal-board.js";
import { readBrdInfo, type BrdInfo } from "./brd.js";
import { readBrdBoard } from "./document.js";
import { byPolarity } from "../naming.js";
import { brdRules } from "./rules.js";

const CADENCE = path.resolve(import.meta.dirname, "../../../test/fixtures/cadence");
const read = (file: string): UniversalBoard => {
  const buf = alignedBuffer(readFileSync(path.join(CADENCE, file)));
  const board = readBrdBoard(buf, readBrdInfo(buf) as BrdInfo);
  if (typeof board === "string") throw new Error(board);
  return board;
};

describe("the rules of an Allegro board", () => {
  const bbb = read("BeagleBone-Black/ALLEGRO/BeagleBone Black_PCB_RevC_No Logo_210401.brd");
  const dune = read("dune-gps-interface-board/gps_interface_boardv49dc_downrev.brd");

  it("states the DEFAULT physical set as the defaults, by layer where the layers differ", () => {
    expect(bbb.rules!.defaults).toMatchObject({
      minTrackWidth: {
        TOP: 120.6,
        LYR2_GND: 120.6,
        LYR3: 133.3,
        LYR4: 133.3,
        LYR5_PWR: 120.6,
        BOTTOM: 120.6,
      },
      viaPadstacks: ["18RD8-1"],
      // MIN_NECK_WIDTH 4.75 mil and MAXIMUM_NECK_LENGTH 200 mil
      minNeckWidth: 120.6,
      maxNeckLength: 5080,
    });
    // DIFFP_NECK_GAP is zero in the set: not set
    expect(bbb.rules!.defaults).not.toHaveProperty("diffPairNeckGap");
    // a value of zero is a rule not set
    expect(bbb.rules!.defaults).not.toHaveProperty("maxTrackWidth");
  });

  it("resolves a constraint set onto the pair that uses it, and names the sides by polarity", () => {
    const pair = bbb.rules!.diffPairs!.HDMI_TXC;
    expect(pair).toMatchObject({
      positive: "HDMI_TXC+",
      negative: "HDMI_TXC-",
      minTrackWidth: { TOP: 95.3, LYR3: 101.6 },
      diffPairGap: { TOP: 184.2, LYR3: 203.2 },
    });
    // the set's name is not kept, and no undecoded code is
    const keys = Object.keys(pair.properties ?? {});
    expect(keys.filter((k) => /CONSTRAINT_SET|^FIELD_/.test(k))).toEqual([]);
    // a delay is a rule in time or in the drawing's own units: kept as its text
    expect(pair.properties!.PROPAGATION_DELAY).toBe("U2.M2:U8.B3:1930 mil:2030 mil");
  });

  it("names only nets and padstacks the board has", () => {
    const rules = bbb.rules!;
    const named = [
      ...Object.keys(rules.nets ?? {}),
      ...Object.values(rules.netClasses ?? {}).flatMap((c) => c.nets),
      ...Object.values(rules.diffPairs ?? {}).flatMap((p) => [p.positive, p.negative].flat()),
    ];
    expect(named.length).toBe(123);
    expect(named.filter((net) => !Object.hasOwn(bbb.nets, net))).toEqual([]);
    expect(Object.keys(bbb.padstacks!)).toContain("18RD8-1");
  });

  it("lets an object's own value override its constraint set's", () => {
    // the bus CLK_TO_SFP sets its own line width (0.2032) over its set 100R_DIFF (0.3302)
    expect(dune.rules!.nets!["CLK_TO_SFP.CLK_TO_SFP_N5"].minTrackWidth).toBe(203.2);
    expect(dune.rules!.diffPairs!.RECOV_ACLK_CLK.minTrackWidth).toBe(330.2);
  });

  it("states a pair's minimum gap and its maximum uncoupled length", () => {
    const rules = dune.rules!;
    const pairs = Object.values(rules.diffPairs!);
    expect(pairs).toHaveLength(65);
    // DIFFP_MIN_SPACE, from the pair's electrical set
    expect(pairs.filter((p) => p.minDiffPairGap === 203.2)).toHaveLength(65);
    // DIFFP_UNCOUPLED_LENGTH, set on the pair itself: 20 mil
    expect(pairs.filter((p) => p.maxUncoupledLength === 508)).toHaveLength(43);
    expect(pairs.filter((p) => p.maxUncoupledLength === undefined)).toHaveLength(22);
    // on a net, and in the DEFAULT physical set
    expect(Object.values(rules.nets!).filter((n) => n.minDiffPairGap === 165.1)).toHaveLength(160);
    expect(rules.defaults!.minDiffPairGap).toBe(169.9);
    // a value stated under its key is not repeated as a property
    expect(JSON.stringify(rules)).not.toMatch(/DIFFP_MIN_SPACE|DIFFP_UNCOUPLED_LENGTH/);
  });

  it("states the width a line may narrow to, for how long, and a pair's gap where it narrows", () => {
    // the DEFAULT set: 6.5 mil, 10 mm and 7.09 mil
    expect(dune.rules!.defaults).toMatchObject({
      minNeckWidth: 165.1,
      maxNeckLength: 10000,
      diffPairNeckGap: 180.1,
    });
    // a pair takes the gap of its electrical set, 13.5 mil; no archive states an electrical set's
    const pairs = Object.values(dune.rules!.diffPairs!);
    expect(pairs.filter((p) => p.diffPairNeckGap === 342.9)).toHaveLength(65);
    // a net's own neck width, 7 mil, over its set's 6.5
    expect(dune.rules!.nets!["CLK_TO_SFP.CLK_TO_SFP_N5"].minNeckWidth).toBe(177.8);
    const board = read(
      "OSHW-Jetson-Series/reServer Jetson carrier board/reServer J2032/Layout/reServer J2032_V1.brd"
    );
    // the set gives 6.5 mil on the two plane layers: the length there, and the gap there alone
    expect(board.rules!.diffPairs!.HUB_T_USB3_RX).toMatchObject({
      minNeckWidth: 76.2,
      maxNeckLength: {
        TOP: 508000,
        LYR2_GND: 165.1,
        LYR3: 508000,
        LYR4_PWR: 508000,
        LYR5_GND: 165.1,
        BOTTOM: 508000,
      },
      diffPairNeckGap: { LYR2_GND: 165.1, LYR5_GND: 165.1 },
    });
    // a value stated under its key is not repeated as a property; the gap tolerances stay properties
    for (const b of [bbb, dune, board])
      expect(JSON.stringify(b.rules)).not.toMatch(
        /MIN_NECK_WIDTH|MAXIMUM_NECK_LENGTH|DIFFP_NECK_GAP/
      );
    expect(JSON.stringify(dune.rules)).toMatch(/DIFFP_COUPLED_PLUS/);
  });

  it("states a minimum gap by layer, on the layers that set one", () => {
    const board = read(
      "OSHW-Jetson-Series/reServer Jetson carrier board/reServer J2032/Layout/reServer J2032_V1.brd"
    );
    // the set gives 0.1651 on the two plane layers and 0 on the four others
    expect(board.rules!.diffPairs!.HUB_T_USB3_RX.minDiffPairGap).toEqual({
      LYR2_GND: 165.1,
      LYR5_GND: 165.1,
    });
  });

  it("lists an Xnet side of a pair as its nets", () => {
    const board = read(
      "OSHW-Jetson-Series/reServer Jetson carrier board/reServer Industrial J401/Layout/reServer industrial J401 Carrier Board v11.brd"
    );
    const sides = Object.values(board.rules!.diffPairs!).flatMap((p) => [p.positive, p.negative]);
    // 6 pairs whose two sides are both Xnets
    expect(sides.filter(Array.isArray).length).toBe(12);
  });

  it("gives a 16.x board no rules: its constraint blocks are not decoded", () => {
    expect(read("BeagleBoard-xM/PCB/ALLEGRO/BeagleBoard-xM.brd").rules).toBeUndefined();
  });

  it("counts what the rules cannot state", () => {
    const region = { name: "BGA", attributes: {}, references: [], members: [] };
    const net = {
      name: "A",
      attributes: {
        FIELD_0x1a2: { value: "2" },
        SPACING_CONSTRAINT_SET: { value: "WIDE" },
        MIN_LINE_WIDTH: { value: "0.2000" },
      },
      references: [],
      members: [],
    };
    expect(
      brdRules({ BrdRegion: [region, region], BrdNet: [net] }, [
        { name: "TOP", copper: true },
        { name: "BOTTOM", copper: true },
      ])
    ).toEqual({
      rules: {
        nets: { A: { minTrackWidth: 200, properties: { SPACING_CONSTRAINT_SET: "WIDE" } } },
      },
      leftOut: { areaRules: 2, unnamedValues: 1, spacingSetReferences: 1 },
    });
  });

  it("reads a value per entry of the conductor list, dielectrics included", () => {
    // as dune-gps-interface-board's set PCS1 gives them: 23 values for 8 copper layers
    const set = {
      name: "DEFAULT",
      attributes: { MIN_LINE_WIDTH: { value: "0.3302:0.3302:0.1524:0.3302:0.3302" } },
      references: [],
      members: [],
    };
    const list = ["TOP", "PREPREG 1", "SIG", "CORE 1", "BOTTOM"].map((name, k) => ({
      name,
      copper: k % 2 === 0,
    }));
    expect(brdRules({ BrdPhysicalCSet: [set] }, list).rules!.defaults).toEqual({
      minTrackWidth: { TOP: 330.2, SIG: 152.4, BOTTOM: 330.2 },
    });
    // a list of any other length names no layers: the text is kept as a property
    expect(brdRules({ BrdPhysicalCSet: [set] }, list.slice(1)).rules!.defaults).toEqual({
      properties: { MIN_LINE_WIDTH: "0.3302:0.3302:0.1524:0.3302:0.3302" },
    });
  });

  it("tells the positive net from the names, where they say", () => {
    expect(byPolarity("USB0_DM", "USB0_DP")).toEqual(["USB0_DP", "USB0_DM"]);
    expect(byPolarity("HDMI_TXC+", "HDMI_TXC-")).toEqual(["HDMI_TXC+", "HDMI_TXC-"]);
    expect(byPolarity("CLK_N3", "CLK_P3")).toEqual(["CLK_P3", "CLK_N3"]);
    expect(byPolarity("N717833", "N717829")).toBeUndefined();
    // one name is the other with an N put in
    expect(byPolarity("DDR_DQSN0", "DDR_DQS0")).toEqual(["DDR_DQS0", "DDR_DQSN0"]);
    expect(byPolarity("DDR_CLK", "DDR_CLKN")).toEqual(["DDR_CLK", "DDR_CLKN"]);
    // a trailing number each net carries is not part of the name compared
    expect(byPolarity("USB2_A_N_31554805", "USB2_A_P_31554812")).toEqual([
      "USB2_A_P_31554812",
      "USB2_A_N_31554805",
    ]);
    expect(byPolarity("SDA", "SCL")).toBeUndefined();
  });
});
