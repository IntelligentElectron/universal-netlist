/**
 * KiCad schematic reading checked against the board.
 *
 * A `.kicad_pcb` carries, on every pad, the net KiCad's netlister gave it when the board
 * was last updated from the schematic. Each fixture that has both is compared pin by pin:
 * which pins share a net, and what the net is called. A fixture whose board differs lists
 * exactly how, so any new disagreement fails by count.
 */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { kicadBoardAgreement } from "../helpers/kicad-board-agreement.js";

const FIXTURES = path.resolve(__dirname, "../fixtures/kicad");

/** Where a fixture's board and schematic differ: pins named differently, nets split, nets merged. */
const DIFFERENCES: Record<string, { why: string; names: number; split?: number; merged?: number }> =
  {
    "ingame-hid-kicad5": {
      why: "the board names a pin-named net by pad number, Net-(D1-Pad2), where the schematic and kicad-cli name it by pin name, Net-(D1-A); the pins grouped are the same",
      names: 24,
    },
    "ir-thermometer-kicad5": {
      why: "the board groups pins differently from the schematic (its +3V0 holds pins of the schematic nets VDD, Net-(DS1-VDD) and Net-(J2-Pin_2)), while kicad-cli's export of the schematic equals the reader's netlist: the board does not match this schematic",
      names: 32,
      split: 4,
      merged: 6,
    },
    "leftymobo-ham-trx": {
      why: "the board names a pin-named net by pad number, Net-(C1205-Pad1), where the schematic and kicad-cli name it by pin name, Net-(U1202-V2); the pins grouped are the same",
      names: 200,
    },
    "sensact-inpext-kicad4": {
      why: "the board names a pin-named net by pad number, Net-(DD1-Pad1) for Net-(DD1-~{INT}), and has /SCL and /SDA where the schematic has SCL1 and SDA1; the pins grouped are the same",
      names: 68,
    },
    "usb-switch-hatch-microvia": {
      why: "the board names the ground /GND where the schematic and kicad-cli name it GND; the pins grouped are the same",
      names: 5,
    },
    "yddraig-68k": {
      why: "the board has other pin names in the nets named after U502, Net-(U502-KBCI) for Net-(U502-KBCI(T0)); the pins grouped are the same",
      names: 24,
    },
  };

/** Every fixture project with a board of the same name beside it. */
const pairs = (): [string, string, string][] =>
  !existsSync(FIXTURES)
    ? []
    : readdirSync(FIXTURES)
        .sort()
        .flatMap((design) => {
          const files = readdirSync(path.join(FIXTURES, design));
          return files
            .filter((f) => f.endsWith(".kicad_pro"))
            .filter((f) => files.includes(f.replace(/\.kicad_pro$/, ".kicad_pcb")))
            .map((f): [string, string, string] => [
              design,
              path.join(FIXTURES, design, f),
              path.join(FIXTURES, design, f.replace(/\.kicad_pro$/, ".kicad_pcb")),
            ]);
        });

describe.skipIf(pairs().length === 0)("KiCad schematic against its board", () => {
  it("compares every fixture that has both", () => {
    expect(pairs().length).toBeGreaterThanOrEqual(14);
    for (const design of Object.keys(DIFFERENCES))
      expect(pairs().map(([name]) => name)).toContain(design);
  });

  it.each(pairs())(
    "%s",
    async (design, project, board) => {
      const agreement = await kicadBoardAgreement(project, board);
      const expected = DIFFERENCES[design];
      // a comparison of nothing would pass
      expect(agreement.shared).toBeGreaterThan(0);
      expect(agreement.differing, expected?.why).toHaveLength(expected?.names ?? 0);
      expect(agreement.split, expected?.why).toHaveLength(expected?.split ?? 0);
      expect(agreement.merged, expected?.why).toHaveLength(expected?.merged ?? 0);
    },
    60_000
  );
});
