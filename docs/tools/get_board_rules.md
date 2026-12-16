# get_board_rules

Read a board's design rules: its defaults, net classes, per-net rules, differential pairs and match groups, and its net properties.

## Description

The rules come from the `rules` and `netProperties` keys of the board's [Universal Board](../schemas/universal-board.md) document, and have one shape for every board file type. The tool works in two modes:

1. **Overview** (no `section`): the sections with the number of entries in each, and a sentence in `notes` when the file holds rules the sections do not state, or holds none.
2. **Section** (with `section`): the entries of that section, as the document states them. The entries are paged: `max_results` of them from `offset`. `count` is the true number, a note in `notes` says which entries the page shows, and `nextOffset` is the `offset` of the next page. A section of a board whose rules are not read carries the overview's sentence in `notes`.

| Section | Entries |
|---------|---------|
| `defaults` | The rule values that apply where nothing more specific does |
| `netClasses` | Class name to its `nets` and rule values |
| `nets` | Net name to the rule values set on that net |
| `diffPairs` | Pair name to its `positive` and `negative` net and rule values |
| `matchGroups` | Group name to its `nets` and rule values |
| `netProperties` | Net name to the net's properties, named as the file names them |

A rule value is one of `trackWidth`, `minTrackWidth`, `maxTrackWidth`, `clearance`, `diffPairWidth`, `diffPairGap`, `minDiffPairWidth`, `maxDiffPairWidth`, `minDiffPairGap`, `maxDiffPairGap`, `maxUncoupledLength`, `minNeckWidth`, `maxNeckLength`, `diffPairNeckGap`, `minLength`, `maxLength`, `tolerance` (micrometres) and `impedance` (ohms): a number, or a map from layer name to number where the rule differs by layer. `viaPadstacks` names the padstacks routing may use. A rule the schema has no name for is kept in `properties` under the file's own name, as text.

A rule set a file applies to several objects is resolved onto each of them, so every entry states its own values. An Altium `.PcbDoc` states its net classes, differential pairs and the rules whose scope names what they govern: every object, or classes, nets and pairs by name. Its notes name each rule left out with the reason: a rule whose scope is another query, and a rule that names only classes, nets or pairs the board does not have, with the names it asks for, since such a rule checks nothing. A KiCad board's notes name each net class its nets are assigned to that the project defines nowhere. Rules files exported from a board (`.tcfx`, `.dcf`) are not read: pass the board they came from.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board, as returned by `list_boards` |
| `section` | string | No | - | `defaults`, `netClasses`, `nets`, `diffPairs`, `matchGroups` or `netProperties`. Omit for the overview. |
| `max_results` | number | No | 50 | How many entries of a section one page holds; a larger value counts as 100 |
| `offset` | number | No | 0 | Index of the first of them, from `nextOffset` |

## Response Schema

```typescript
interface BoardRulesOverview {
  sections: Array<{ name: string; count: number }>;  // defaults counts its rule values
  notes?: string[];
}

interface BoardRulesSection {
  section: string;
  count: number;
  entries: Record<string, unknown>;   // one page of that part of the document
  notes?: string[];
  nextOffset?: number;
}
```

## Examples

**Overview** of `reComputer J401_V1.0.brd`:

```json
{
  "sections": [
    { "name": "defaults", "count": 3 },
    { "name": "netClasses", "count": 1 },
    { "name": "nets", "count": 6 },
    { "name": "diffPairs", "count": 101 },
    { "name": "matchGroups", "count": 0 },
    { "name": "netProperties", "count": 38 }
  ],
  "notes": [
    "The file also holds 3 references to spacing rule sets and 2 rule values of kinds this tool does not name, which the sections do not state. A spacing rule set is named in `properties`; its values are not read."
  ]
}
```

**Section** `netClasses` of the same board:

```json
{
  "section": "netClasses",
  "count": 1,
  "entries": {
    "POE": {
      "nets": ["POE_VC4", "POE_VC3", "POE_VC2", "POE_VC1"],
      "properties": { "SPACING_CONSTRAINT_SET": "25MIL" }
    }
  }
}
```

**A section name the tool does not have:**

```json
{
  "error": "No section 'PhysicalCSet'. The sections are defaults, netClasses, nets, diffPairs, matchGroups, netProperties."
}
```

## Notes

- The rules of a Cadence Allegro board are read from boards saved by release 17.2 or later. An older board answers with every count at zero and a sentence in `notes` that says its rules are not read. A board of a later release whose rules cannot be read says so in its own sentence.
- A KiCad `.kicad_pcb` keeps its rules in up to three files, and all three are read: the board, the project file beside it (`.kicad_pro`) and the custom rules file beside that (`.kicad_dru`). The net class named `Default` is `defaults`, with the board's constraints. A custom rule for the whole board, one net class or one net sets rule values; any other custom rule is stated whole, as its text, in `properties` of `defaults` under its name. KiCad pairs nets by their names and stores no differential pair, so `diffPairs` is empty. `notes` says when the project file or the custom rules file is absent or could not be read ([how a KiCad board is read](../kicad-pcb-format.md)).
- An IPC-2581 `.xml` file describes a board as it is made and holds no design rule sets: every count is zero, and the sentence in `notes` says so and counts what the board's document leaves out of the file ([how an IPC-2581 file is read](../ipc2581-format.md)).
- Which net of a differential pair is positive comes from the two net names where they say so (`_P`/`_N`, `+`/`-`); otherwise the file's order is kept.
