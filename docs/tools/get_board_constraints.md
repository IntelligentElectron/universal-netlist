# get_board_constraints

Read the layout constraints of an Allegro `.brd` board (rule sets, net classes, differential pairs, match groups and regions), or the specifications an IPC-2581 `.xml` file carries.

## Description

Reads the constraints stored inside an Allegro `.brd` board directly, with no Cadence installation, or the `<Spec>` entries of an IPC-2581 file. Operates in two modes:

- **Overview mode** (no `section`): Returns the file size and a list of sections with object counts, useful for discovering what constraint categories exist.
- **Section mode** (with `section`): Returns all constraint objects in the specified section, each with attributes, references, members and nested children.

A board holds constraints in two places:

- **Embedded Constraint Manager archives.** Their sections keep Constraint Manager names (`PhysicalCSet`, `SpacingCSet`, `ElectricalCSet`, `NetClass`, `MatchGroup`, `DiffPair`, `Region`, `Design`, ...). A board can embed several archives: the second copy of a section is named `<Section>#<archive>`. The archives are snapshots that can be older than the board or, rarely, come from another design; each section's `source` names the archive it came from.
- **The binary database** (Allegro 17.2 and later): `Brd*` sections, `BrdPhysicalCSet`, `BrdElectricalCSet`, `BrdNetClass`, `BrdMatchGroup`, `BrdDiffPair`, `BrdRegion`, `BrdXnet`, `BrdBus`, `BrdNet` (nets with a set assignment or a direct rule). The board's cross-section is not part of this result. These are the board's live rules; their `source` is `binary`. Binary lengths are in mm; a per-layer value is a `:` list from top to bottom. Attributes carry their Constraint Manager names, including the spacing overrides of regions, Xnets and nets (`MVIA_TO_MVIA_SPACING`, `BBV_TO_SMDPIN_SPACING`, ...); enumerated rules such as `RATSNEST_SCHEDULE` read as their Constraint Manager values, and a code not identified yet is reported as `FIELD_0x<code>`.

Constraint files exported from Allegro (`.tcfx`, `.dcf`) are not read: pass the `.brd` board they came from.

### IPC-2581 files

IPC-2581 describes a board as manufactured, so it carries no design rule sets. The overview says so in its `note`, and lists one section, `Spec`, when the file has `<Spec>` entries (an empty `sections` list otherwise). Each object of `Spec` is one `<Spec>` entry:

- `attributes`: one per specification element of the entry (General, Dielectric, Conductor, Impedance, Technology, Tool, Temperature, Backdrill, Compliance, V_Cut, Thieving, EdgeChamfer, as the IPC-2581 schema lists them), named `<Element>.<type>`, or `<Element>.<comment>` for type `OTHER` (`General.MATERIAL`, `General.LAYER_TYPE`, `Dielectric.DIELECTRIC_CONSTANT`). The value is each `<Property>`'s `text`, or its `value` and `unit`, with a tolerance as `(+plus/-minus)` when the file states one; several properties are joined with `; `.
- `members`: the layers, stackups and stackup layers that reference the entry with `<SpecRef>`, as `{ kind: "Layer", name }`. An entry no element references (a panel or fabrication note) has none.

On the IPC-2581 fixtures, 6 of 11 files carry `<Spec>` entries, 105 in all; every `<SpecRef>` sits in a stackup layer, and each of those entries describes one layer's material and electrical properties.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to an Allegro `.brd` board or an IPC-2581 `.xml` file |
| `section` | string | No | - | Section name to query (e.g., `PhysicalCSet`, `BrdNetClass`). Omit for overview. |

## Response Schema

**Overview mode** (no section):

```typescript
interface ConstraintsOverviewResult {
  fileName: string;
  fileSizeBytes: number;
  allegroVersion?: string;                 // .brd: release that wrote the file, e.g. "17.2"
  note?: string;                           // .brd: why the Brd* sections are missing, if they are; .xml: that the format carries no rule sets
  sections: Array<{
    name: string;
    objectCount: number;
    source?: string;                       // "binary", or the embedded archive it came from
    units?: string;                        // unit of lengths in the section
  }>;
}
```

**Section mode** (with section):

```typescript
interface ConstraintsSectionResult {
  fileName: string;
  section: string;
  source?: string;
  units?: string;
  objects: ConstraintObject[];
}

interface ConstraintObject {
  name: string;
  attributes: Record<string, { value: string; generic?: string }>;
  references: Array<{ kind: string; name: string }>;
  members: Array<{ kind: string; name: string }>;
  kind?: string;                           // kind of a nested child object
  children?: ConstraintObject[];           // e.g. match groups inside an ElectricalCSet
}
```

## Examples

The examples use a public board from the test-fixtures repo.

**Overview** (first three and last section shown):

Call:
```json
{
  "tool": "get_board_constraints",
  "arguments": { "board": "/designs/reComputer J401_V1.0.brd" }
}
```

Response:
```json
{
  "fileName": "reComputer J401_V1.0.brd",
  "fileSizeBytes": 14830920,
  "allegroVersion": "17.4",
  "sections": [
    { "name": "Design", "objectCount": 1, "source": "embedded archive 1: Design/physical, design \"RECOMPUTER JETSON NANO A01_SCH_220223\"", "units": "mm" },
    { "name": "DiffPair", "objectCount": 50, "source": "embedded archive 1: Design/physical, design \"RECOMPUTER JETSON NANO A01_SCH_220223\"", "units": "mm" },
    { "name": "Net", "objectCount": 404, "source": "embedded archive 1: Design/physical, design \"RECOMPUTER JETSON NANO A01_SCH_220223\"", "units": "mm" },
    { "name": "BrdNet", "objectCount": 6, "source": "binary", "units": "mm" }
  ]
}
```

**Allegro board, binary physical constraint set** (first set shown):

Call:
```json
{
  "tool": "get_board_constraints",
  "arguments": { "board": "/designs/reComputer J401_V1.0.brd", "section": "BrdPhysicalCSet" }
}
```

Response:
```json
{
  "fileName": "reComputer J401_V1.0.brd",
  "section": "BrdPhysicalCSet",
  "source": "binary",
  "units": "mm",
  "objects": [
    {
      "name": "85",
      "attributes": {
        "MIN_LINE_WIDTH": { "value": "0.1041:0.1041:0.0787:0.0787:0.1041:0.1041" },
        "DIFFP_PRIMARY_GAP": { "value": "0.1016:0.1016:0.1067:0.1067:0.1016:0.1016" },
        "MIN_BVIA_STAGGER": { "value": "0.1270" },
        "ALLOW_ON_ETCH_SUBCLASS": { "value": "TRUE" },
        "VIA_LIST": { "value": "VIA16D8" }
      },
      "references": [],
      "members": []
    }
  ]
}
```

**Section not found:**
```json
{
  "error": "Section 'FooBar' not found in file"
}
```

**IPC-2581 file** (overview, then the second `Spec` entry):

```json
{
  "fileName": "testcase3-RevC.xml",
  "fileSizeBytes": 3025111,
  "note": "IPC-2581 describes the board as manufactured and carries no design rule sets; read the native board file for spacing, width and net class rules.",
  "sections": [{ "name": "Spec", "objectCount": 11 }]
}
```

```json
{
  "name": "SPEC_LAYER_DIELECTRIC_INDEX_2",
  "attributes": {
    "General.MATERIAL": { "value": "FR-4" },
    "General.LAYER_TYPE": { "value": "DIELECTRIC" },
    "Conductor.CONDUCTIVITY": { "value": "0.0 MHO/CM" },
    "Dielectric.DIELECTRIC_CONSTANT": { "value": "4.500" },
    "Dielectric.LOSS_TANGENT": { "value": "0.035" }
  },
  "references": [],
  "members": [{ "kind": "Layer", "name": "DIELECTRIC_INDEX_2" }]
}
```

**Exported constraint file:**
```json
{
  "error": "'rules.tcfx' is a constraint file exported from Allegro; exported constraint files are not read. Pass the .brd board the constraints came from."
}
```

## Notes

- Attribute names (`MIN_LINE_WIDTH`, `IMPEDANCE`, etc.) carry domain semantics that the LLM interprets directly; the tool does not impose meaning on them
- The `generic` field on attributes holds the values per generic layer type (`G` in Constraint Manager XML)
- `references` link to other constraint objects (e.g., a PhysicalCSet referencing a parent rule)
- `members` list the nets, components, or other objects governed by this constraint
- The overview mode is fast (just counts objects per section); the section mode parses all objects in the requested section
