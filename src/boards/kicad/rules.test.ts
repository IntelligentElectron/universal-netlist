import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readKicadDocument } from "./document.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../../test/fixtures/kicad");

const board = (body: string): string =>
  `(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal) (1 "In1.Cu" signal) (2 "B.Cu" signal))
    (net 1 "/A") (net 2 "/B_P") (net 3 "GND") ${body})`;
const rulesOf = (pcb: string, project?: object, customRules?: string) => {
  const read = readKicadDocument(
    pcb,
    "b.kicad_pcb",
    project && JSON.stringify(project),
    customRules
  );
  if (typeof read === "string") throw new Error(read);
  return read;
};
const PROJECT = {
  board: { design_settings: { rules: { min_track_width: 0.1, min_hole_clearance: 0.25 } } },
  net_settings: {
    classes: [
      { name: "Default", clearance: 0.2, track_width: 0.25, via_diameter: 0.6, via_drill: 0.3 },
      {
        name: "Fast",
        clearance: 0.1,
        track_width: 0.15,
        diff_pair_width: 0.12,
        diff_pair_gap: 0.18,
      },
    ],
    netclass_assignments: { "/A": ["Fast"], GND: "Missing", "/gone": ["Fast"] },
    netclass_patterns: [{ netclass: "Fast", pattern: "/B_?" }],
  },
};

describe("the rules of a KiCad board", () => {
  it("states the Default class and the constraints as defaults, and each class with its members", () => {
    const { board: doc, rules } = rulesOf(board(""), PROJECT);
    expect(doc.rules?.defaults).toEqual({
      clearance: 200,
      trackWidth: 250,
      minTrackWidth: 100,
      properties: {
        "Via Size": "0.6 mm",
        "Via Hole": "0.3 mm",
        "Copper to hole clearance": "0.25 mm",
      },
    });
    // by name, by pattern; a net the board does not have is left out
    expect(doc.rules?.netClasses?.Fast).toEqual({
      nets: ["/A", "/B_P"],
      clearance: 100,
      trackWidth: 150,
      diffPairWidth: 120,
      diffPairGap: 180,
    });
    // a class a net is assigned to and no one defines has members and no values
    expect(doc.rules?.netClasses?.Missing).toEqual({ nets: ["GND"] });
    expect(rules).toMatchObject({ noProject: false, undefinedClasses: ["Missing"] });
  });

  it("says a KiCad 6 board with no project file has no classes read", () => {
    const { board: doc, rules } = rulesOf(board(""));
    expect(doc.rules).toBeUndefined();
    expect(rules.noProject).toBe(true);
    // a project file that is not JSON is there and unreadable, which is another thing
    const damaged = readKicadDocument(board(""), "b.kicad_pcb", '{"net_settings": {');
    if (typeof damaged === "string") throw new Error(damaged);
    expect(damaged.rules).toMatchObject({ noProject: false, projectUnreadable: true });
    expect(damaged.board.rules).toBeUndefined();
  });

  it("reads a KiCad 5 board's own classes over a project file beside it", () => {
    const { board: doc, rules } = rulesOf(
      board(`(setup (trace_min 0.2) (via_min_size 0.4))
        (net_class Default "" (clearance 0.2) (trace_width 0.25) (via_dia 0.8) (via_drill 0.4) (add_net GND))
        (net_class Power "" (clearance 0.3) (trace_width 0.5) (add_net /A))`),
      PROJECT
    );
    expect(doc.rules?.defaults).toEqual({
      clearance: 200,
      trackWidth: 250,
      minTrackWidth: 200,
      properties: { "Via Size": "0.8 mm", "Via Hole": "0.4 mm", "Minimum via diameter": "0.4 mm" },
    });
    expect(doc.rules?.netClasses).toEqual({
      Power: { nets: ["/A"], clearance: 300, trackWidth: 500 },
    });
    expect(rules.noProject).toBe(false);
  });

  it("states a custom rule of one class by keys and layers, and any other rule whole", () => {
    const { board: doc, rules } = rulesOf(
      board(""),
      PROJECT,
      `(version 1)
       # a comment (with a bracket
       (rule "inner" (constraint track_width (min 0.12mm) (opt 5mil)) (condition "(A.NetClass == 'Fast')") (layer inner))
       (rule "gap" (constraint diff_pair_gap (opt 0.2mm)) (condition "A.NetClass == 'Fast'"))
       (rule net (constraint length (max 1in)) (condition "A.NetName == '/A'"))
       (rule "all" (constraint clearance (min 0.15mm)))
       (rule "near" (constraint clearance (min 0.3mm)) (condition "A.NetClass == 'Fast' && A.insideCourtyard('U1')"))
       (rule "off" (severity ignore) (constraint clearance (min 9mm)))
       (rule "odd" (constraint track_width (opt 0.3mm)) (constraint hole_size (min 0.2mm)) (condition "A.NetClass == 'Fast'"))`
    );
    expect(doc.rules?.netClasses?.Fast).toMatchObject({
      // the board's least width on the other layers
      minTrackWidth: { "F.Cu": 100, "In1.Cu": 120, "B.Cu": 100 },
      // the part of "odd" its keys state, over the class value and the layer rule before it
      trackWidth: 300,
      diffPairGap: 200,
    });
    expect(doc.rules?.nets).toEqual({ "/A": { maxLength: 25400 } });
    expect(doc.rules?.defaults?.clearance).toBe(150);
    expect(doc.rules?.defaults?.properties).toMatchObject({
      near: `(constraint clearance (min 0.3mm)) (condition "A.NetClass == 'Fast' && A.insideCourtyard('U1')")`,
      odd: `(constraint track_width (opt 0.3mm)) (constraint hole_size (min 0.2mm)) (condition "A.NetClass == 'Fast'")`,
    });
    expect(rules).toMatchObject({ customRules: 7, customRulesAsText: 3 });
  });

  it("keeps a layer's own value beside the class value on the other layers", () => {
    const { board: doc } = rulesOf(
      board(""),
      PROJECT,
      `(rule a (constraint track_width (opt 0.1mm)) (condition "A.NetClass == 'Fast'") (layer "In1.Cu"))`
    );
    expect(doc.rules?.netClasses?.Fast.trackWidth).toEqual({
      "F.Cu": 150,
      "In1.Cu": 100,
      "B.Cu": 150,
    });
  });
});

// KiCad's own answers, kept beside each fixture board: the class it resolves each net to
// (its Python), and the constraint its design rule check states behind each violation.
describe("against KiCad's own output", () => {
  const LABEL: Record<string, string> = {
    "min annular width": "Minimum annular width",
    "edge clearance": "Copper to edge clearance",
    "silk text thickness min thickness": "Minimum text thickness",
    "silk text height min height": "Minimum text height",
    "hole clearance": "Copper to hole clearance",
    "minimum connection width": "Minimum connection width",
    "min hole": "Minimum through hole",
    "min diameter": "Minimum via diameter",
  };
  // the projects, and the boards that come with no schematic
  const folders = [FIXTURES, `${FIXTURES}-boards`].flatMap((root) =>
    existsSync(root) ? readdirSync(root).map((dir) => ({ dir, folder: path.join(root, dir) })) : []
  );
  const boards = folders.flatMap(({ dir, folder }) => {
    const pcb = existsSync(path.join(folder, "plots"))
      ? readdirSync(folder).find((f) => f.endsWith(".kicad_pcb"))
      : undefined;
    const base = pcb && path.join(folder, pcb.replace(/\.kicad_pcb$/, ""));
    const reference = base && path.join(folder, "plots", path.basename(base));
    return base && reference && existsSync(`${reference}-netclasses.json`)
      ? [{ dir, base, reference }]
      : [];
  });
  const text = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : undefined);
  const total = {
    nets: 0,
    constraints: 0,
    clearances: 0,
    unstated: 0,
    ruleValues: 0,
    ruleTexts: 0,
  };
  /** The custom rules of the fixtures that set rule values of one net class and that the check cites. */
  const BY_KEYS = ["50R Outer", "50R Inner", "100ohm diff outer", "ddr3 data"];
  /** The rule key of a constraint as the check words it when it cites a custom rule. */
  const CITED: Record<string, "clearance" | "minTrackWidth" | "maxLength"> = {
    clearance: "clearance",
    "min width": "minTrackWidth",
    "max length": "maxLength",
  };

  it.skipIf(!boards.length).each(boards)(
    "$dir",
    ({ base, reference }) => {
      const read = readKicadDocument(
        text(`${base}.kicad_pcb`)!,
        "b.kicad_pcb",
        text(`${base}.kicad_pro`),
        text(`${base}.kicad_dru`)
      );
      if (typeof read === "string") throw new Error(read);
      const rules = read.board.rules ?? {};
      const classesOf = new Map<string, string[]>();
      for (const [name, cls] of Object.entries(rules.netClasses ?? {}))
        for (const net of cls.nets) classesOf.set(net, [...(classesOf.get(net) ?? []), name]);

      // every net is in the classes KiCad names for it, and in no other
      const resolved = (
        JSON.parse(text(`${reference}-netclasses.json`)!) as {
          nets: Record<string, string>;
        }
      ).nets;
      expect(Object.keys(resolved).sort()).toEqual(Object.keys(read.board.nets).sort());
      for (const [net, named] of Object.entries(resolved)) {
        const theirs = named.split(",").filter((name) => name !== "Default");
        expect([net, (classesOf.get(net) ?? []).sort()]).toEqual([net, theirs.sort()]);
        total.nets++;
      }

      // every constraint the check states is the document's value, or one the files do not state
      const clearance = (net: string): number =>
        Math.max(
          ...(classesOf.get(net) ?? []).map((name) => rules.netClasses![name].clearance as number),
          classesOf.has(net) ? 0 : (rules.defaults?.clearance as number)
        );
      const report = JSON.parse(text(`${reference}-drc.json`)!) as {
        violations: { description: string; items: { description: string }[] }[];
      };
      for (const { description, items } of report.violations) {
        const constraint = /\(board setup constraints (.*?) ([\d.]+) mm; actual/.exec(description);
        if (constraint) {
          const stated = rules.defaults?.properties?.[LABEL[constraint[1]]];
          if (stated === undefined) total.unstated++;
          else {
            expect([description, parseFloat(stated)]).toEqual([description, Number(constraint[2])]);
            total.constraints++;
          }
        }
        const between = /\( clearance ([\d.]+) mm; actual/.exec(description);
        if (between) {
          const nets = items.flatMap((item) => /\[(.*?)\]/.exec(item.description)?.[1] ?? []);
          expect([description, Math.max(...nets.map(clearance)) / 1000]).toEqual([
            description,
            Number(between[1]),
          ]);
          total.clearances++;
        }
        // a custom rule the check cites: its value is a rule value of a class of the cited nets,
        // or the rule is one the document states whole, as text
        const cited = /\(rule '([^']*)' (.*?) ([\d.]+) mm; actual/.exec(description);
        if (cited) {
          const key = CITED[cited[2]];
          const nets = items.flatMap((item) => /\[(.*?)\]/.exec(item.description)?.[1] ?? []);
          const values = nets
            .flatMap((net) => classesOf.get(net) ?? [])
            .flatMap((name) => {
              const value = key ? rules.netClasses![name][key] : undefined;
              return typeof value === "object" ? Object.values(value) : (value ?? []);
            });
          if (key && BY_KEYS.includes(cited[1])) {
            expect([description, values]).toEqual([
              description,
              expect.arrayContaining([Number(cited[3]) * 1000]),
            ]);
            total.ruleValues++;
          } else {
            expect([description, Object.keys(rules.defaults?.properties ?? {})]).toEqual([
              description,
              expect.arrayContaining([cited[1]]),
            ]);
            total.ruleTexts++;
          }
        }
      }
      // the largest board takes seconds to read on a slow machine
    },
    60_000
  );

  it.skipIf(boards.length !== 16)("covers what the format page says it covers", () => {
    expect(total).toEqual({
      nets: 4104,
      constraints: 137,
      clearances: 141,
      unstated: 271,
      ruleValues: 100,
      ruleTexts: 81,
    });
  });
});
