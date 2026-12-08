# get_board_constraints

Read the layout constraints of an Allegro `.brd` board: rule sets, net classes, differential pairs, match groups, regions and stackup.

## Description

Reads the constraints stored inside an Allegro `.brd` board directly, with no Cadence installation. Operates in two modes:

- **Overview mode** (no `section`): Returns the file size and a list of sections with object counts, useful for discovering what constraint categories exist.
- **Section mode** (with `section`): Returns all constraint objects in the specified section, each with attributes, references, members, and (for the Design section) cross-section stackup data.

A board holds constraints in two places:

- **Embedded Constraint Manager archives.** Their sections keep Constraint Manager names (`PhysicalCSet`, `SpacingCSet`, `ElectricalCSet`, `NetClass`, `MatchGroup`, `DiffPair`, `Region`, `Design`, ...). A board can embed several archives: the second copy of a section is named `<Section>#<archive>`. The archives are snapshots that can be older than the board or, rarely, come from another design; each section's `source` names the archive it came from.
- **The binary database** (Allegro 17.2 and later): `Brd*` sections, `BrdPhysicalCSet`, `BrdElectricalCSet`, `BrdNetClass`, `BrdMatchGroup`, `BrdDiffPair`, `BrdRegion`, `BrdXnet`, `BrdBus`, `BrdNet` (nets with a set assignment or a direct rule) and `BrdStackup` (the cross-section: material, thickness in mm, Dk, loss tangent and conductivity per layer). These are the board's live rules; their `source` is `binary`. Binary lengths are in mm; a per-layer value is a `:` list from top to bottom. Attributes carry their Constraint Manager names, including the spacing overrides of regions, Xnets and nets (`MVIA_TO_MVIA_SPACING`, `BBV_TO_SMDPIN_SPACING`, ...); enumerated rules such as `RATSNEST_SCHEDULE` read as their Constraint Manager values, and a code not identified yet is reported as `FIELD_0x<code>`.

Constraint files exported from Allegro (`.tcfx`, `.dcf`) are not read: pass the `.brd` board they came from.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to an Allegro `.brd` board |
| `section` | string | No | - | Section name to query (e.g., `PhysicalCSet`, `BrdNetClass`). Omit for overview. |

## Response Schema

**Overview mode** (no section):

```typescript
interface ConstraintsOverviewResult {
  fileName: string;
  fileSizeBytes: number;
  allegroVersion?: string;                 // .brd: release that wrote the file, e.g. "17.2"
  note?: string;                           // .brd: why the Brd* sections are missing, if they are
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
  crossSection?: CrossSection;
  kind?: string;                           // kind of a nested child object
  children?: ConstraintObject[];           // e.g. match groups inside an ElectricalCSet
}

interface CrossSection {
  primaryStackup?: string;
  topIndex?: number;
  bottomIndex?: number;
  layers: CrossSectionLayer[];
}

interface CrossSectionLayer {
  type: string;                           // "Conductor", "Dielectric", "Mask", "Surface"
  attributes: Record<string, string>;
}
```

## Examples

The examples use a public board from the test-fixtures repo.

**Overview** (first three and last two sections shown):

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
    { "name": "BrdStackup", "objectCount": 1, "source": "binary", "units": "mm" },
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
- `crossSection` is only present on Design section objects that define a stackup
- The overview mode is fast (just counts objects per section); the section mode parses all objects in the requested section
