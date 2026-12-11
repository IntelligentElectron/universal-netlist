# Shared Response Types

This document defines shared types used across tool responses in Universal Netlist.

For the core netlist data model, see [universal-netlist.md](universal-netlist.md).

### KiCad part-number fields

KiCad field names are user-defined. The parser reads both exported `fields`
and `property` records, ignoring case and separators in their names:

- Manufacturer-specific names such as `Manufacturer Part Number`, `MFR_PART_NUMBER`,
  and `Mfg P/N` populate `mpn`. Specific manufacturer names take precedence over
  `MPN`, regardless of their order in the file.
- `Internal Part Number`, `CUST_PART_NUMBER`, and similar internal identifiers
  populate `internal_pn`, ahead of generic `Part Number`, `PartNumber`, or `PN`.
  Generic names alone do not establish that a manufacturer assigned the number,
  so they are retained as the design's identifier rather than put in `mpn`.
- `Manufacturer`, `Manufacturer_Name`, `MFR_NAME`, and common abbreviations
  populate `manufacturer`.

Blank values are skipped. Neither part-number field falls back to supplier
SKUs or library symbols. `search_components_by_mpn` searches both fields, so
a generic part number remains searchable after this separation.

## ComponentGroup

Used in `list_components` and `search_components_by_*` results. Groups components by MPN for compact output. Every part field describes the part as built for the selected design variant; `dns` and `alternate_part` sit beside them.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "refdes": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Component reference designators"
    },
    "count": {
      "type": "integer",
      "description": "Number of components in group"
    },
    "error": {
      "type": "string",
      "description": "The part's own problem, when it has one: \"Reference designator is duplicated\" or a section it draws more than once. A part with an error is grouped alone"
    },
    "mpn": {
      "type": "string",
      "description": "The manufacturer's part number (omitted if the design records none)"
    },
    "internal_pn": {
      "type": "string",
      "description": "The part number the design owner identifies the part by (omitted if missing)"
    },
    "manufacturer": {
      "type": "string",
      "description": "The manufacturer's name (omitted if missing); an MPN is unique only within a manufacturer"
    },
    "description": {
      "type": "string",
      "description": "Component description (omitted if not available)"
    },
    "comment": {
      "type": "string",
      "description": "Optional comment field"
    },
    "value": {
      "type": "string",
      "description": "Optional value (e.g., '10uF', '4.7k')"
    },
    "dns": {
      "type": "boolean",
      "description": "True if Do Not Stuff"
    },
    "alternate_part": {
      "type": "boolean",
      "description": "True when the selected design variant substitutes this part for the base one; the group's part fields describe the substituted part"
    }
  },
  "required": ["refdes", "count"]
}
```

**Example:**

```json
{
  "mpn": "RC0402FR-071KL",
  "internal_pn": "INT-1001",
  "description": "RES 1K OHM 1% 1/16W 0402",
  "value": "1k",
  "count": 5,
  "refdes": ["R1", "R2", "R3", "R5", "R7"]
}
```

## AggregatedComponent

Used in `query_xnet_*` results. Groups components by MPN with orientation tracking.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "mpn": {
      "type": "string",
      "description": "The manufacturer's part number (omitted if the design records none)"
    },
    "internal_pn": {
      "type": "string",
      "description": "The part number the design owner identifies the part by (omitted if missing)"
    },
    "manufacturer": {
      "type": "string",
      "description": "The manufacturer's name (omitted if missing); an MPN is unique only within a manufacturer"
    },
    "description": { "type": "string" },
    "comment": { "type": "string" },
    "value": { "type": "string" },
    "dns": { "type": "boolean" },
    "alternate_part": {
      "type": "boolean",
      "description": "True when the selected design variant substitutes this part for the base one"
    },
    "total_count": {
      "type": "integer",
      "description": "Total components with this MPN"
    },
    "error": {
      "type": "string",
      "description": "\"Reference designator is duplicated\" when this is one of several parts sharing its refdes"
    },
    "refdes": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Present when single orientation"
    },
    "connections": {
      "type": "array",
      "items": { "$ref": "#/$defs/PinNetConnection" },
      "description": "Present when single orientation"
    },
    "orientations": {
      "type": "array",
      "items": { "$ref": "#/$defs/OrientationVariant" },
      "description": "Present when multiple orientations"
    }
  },
  "required": ["total_count"]
}
```

**Example (single orientation):**

```json
{
  "mpn": "RC0402FR-074K7L",
  "description": "RES 4.7K OHM 1% 0402",
  "value": "4.7k",
  "total_count": 2,
  "refdes": ["R10", "R11"],
  "connections": [
    { "net": "PP3V3", "pins": ["1"] },
    { "net": "I2C_SDA", "pins": ["2"] }
  ]
}
```

**Example (multiple orientations):**

```json
{
  "mpn": "RC0402FR-0710KL",
  "description": "RES 10K OHM 1% 0402",
  "value": "10k",
  "total_count": 4,
  "orientations": [
    {
      "count": 2,
      "refdes": ["R1", "R2"],
      "connections": [
        { "net": "PP3V3", "pins": ["1"] },
        { "net": "GPIO_A", "pins": ["2"] }
      ]
    },
    {
      "count": 2,
      "refdes": ["R3", "R4"],
      "connections": [
        { "net": "GPIO_B", "pins": ["1"] },
        { "net": "PP3V3", "pins": ["2"] }
      ]
    }
  ]
}
```

### Count Field Naming

`AggregatedComponent` uses `total_count` while `OrientationVariant` uses `count`. This distinction is intentional:

| Type | Field | Meaning |
|------|-------|---------|
| `AggregatedComponent` | `total_count` | Sum of all components with this MPN across all orientations |
| `OrientationVariant` | `count` | Number of components with this specific orientation |

When all components share the same orientation, `total_count` equals the implicit count. When multiple orientations exist, `total_count` = sum of all `orientations[].count`.

### Single vs Multiple Orientation Modes

`AggregatedComponent` has two mutually exclusive modes based on whether components share the same pin-to-net wiring:

**Single orientation mode** (all components wired identically):
- `refdes`: present (array of strings)
- `connections`: present (array of `PinNetConnection`)
- `orientations`: absent

**Multiple orientations mode** (different wiring patterns exist):
- `refdes`: absent
- `connections`: absent
- `orientations`: present (array of `OrientationVariant`)

This is an XOR relationship: a response will have either (`refdes` + `connections`) OR `orientations`, never both.

## PinNetConnection

Represents pin-to-net connections in circuit traversal results.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "net": {
      "type": "string",
      "description": "Connected net name"
    },
    "pins": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Pin numbers on this net"
    }
  },
  "required": ["net", "pins"]
}
```

**Examples:**

```json
// Single pin
{ "net": "PP3V3", "pins": ["1"] }

// Multiple pins on same net
{ "net": "GND", "pins": ["2", "4", "6"] }
```

## OrientationVariant

Tracks different orientations/polarities for 2-pin components.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "count": {
      "type": "integer",
      "description": "Number of components with this orientation"
    },
    "refdes": {
      "type": "array",
      "items": { "type": "string" }
    },
    "connections": {
      "type": "array",
      "items": { "$ref": "#/$defs/PinNetConnection" }
    }
  },
  "required": ["count", "refdes", "connections"]
}
```

**Example:**

```json
{
  "count": 3,
  "refdes": ["R1", "R2", "R3"],
  "connections": [
    { "net": "PP3V3", "pins": ["1"] },
    { "net": "EN_SIGNAL", "pins": ["2"] }
  ]
}
```

## ComponentNote

A note about some of the components in a result, stated once with the refdes it
applies to. `list_components`, the `search_components_by_*` tools, and the
`query_xnet_*` tools return these in `component_notes`, which is omitted when no
note applies. Each distinct note appears once per result, so a hundred parts
without an MPN cost one sentence and a hundred refdes.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "note": {
      "type": "string",
      "description": "The note"
    },
    "refdes": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Every component in the result the note applies to, in natural order"
    }
  },
  "required": ["note", "refdes"]
}
```

**Example:**

```json
{
  "note": "MPN not found in exported netlist data. Tell user to update symbol properties in library, or to point you to the BOM",
  "refdes": ["J1", "J2", "R4", "R12"]
}
```

| Note | Applies to |
|------|------------|
| `"MPN not found in exported netlist data..."` | Every listed component whose MPN is missing or whitespace, including one that has an `internal_pn`; suggest the user provide a BOM |

The rules for which components a note names are the golden decision table in
[`docs/decision-tables/component-notes`](../decision-tables/component-notes/mpn-note.rules.md).

## AggregatedCircuitResult

Response type for `query_xnet_by_net` and `query_xnet_by_pin`.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "design_variant": {
      "type": "string",
      "description": "The design variant this result describes: a native name or <Default>"
    },
    "starting_point": {
      "type": "string",
      "description": "The query starting point (net name or 'REFDES.PIN')"
    },
    "net": {
      "type": "string",
      "description": "The starting net name: present when querying by pin, or when a net name matched other than exactly"
    },
    "total_components": {
      "type": "integer",
      "description": "Total number of components in the circuit"
    },
    "unique_configurations": {
      "type": "integer",
      "description": "Number of unique MPN/orientation combinations"
    },
    "components_by_mpn": {
      "type": "array",
      "items": { "$ref": "#/$defs/AggregatedComponent" },
      "description": "Components grouped by MPN with orientation tracking"
    },
    "component_notes": {
      "type": "array",
      "items": { "$ref": "#/$defs/ComponentNote" },
      "description": "Each note about some of the components, once, with the refdes it applies to; see ComponentNote"
    },
    "visited_nets": {
      "type": "array",
      "items": { "type": "string" },
      "description": "All nets encountered during traversal"
    },
    "circuit_hash": {
      "type": "string",
      "description": "Stable 16-character hash identifying this circuit topology"
    },
    "skipped": {
      "type": "object",
      "additionalProperties": { "type": "integer" },
      "description": "Count of skipped components by type (when skip_prefixes used)"
    },
    "notes": {
      "type": "array",
      "items": { "type": "string" },
      "description": "How the queried net name was matched, when it was not the net's exact name (query_xnet_by_net)"
    },
    "net_name_warnings": {
      "type": "array",
      "items": { "$ref": "#/$defs/NetNameWarning" },
      "description": "Nets in this result whose names the Allegro netlister writes differently; see Net Name Warnings"
    },
    "net_properties": {
      "type": "object",
      "additionalProperties": { "type": "object", "additionalProperties": { "type": "string" } },
      "description": "The design's own properties of nets in this result, such as DIFFERENTIAL_PAIR and VOLTAGE, by net name"
    },
    "next_offset": {
      "type": "integer",
      "description": "The offset of the next page of components_by_mpn, when this page is not the last"
    }
  },
  "required": ["design_variant", "starting_point", "total_components", "unique_configurations", "components_by_mpn", "visited_nets", "circuit_hash"]
}
```

**Example:**

```json
{
  "design_variant": "<Default>",
  "starting_point": "I2C_SDA",
  "total_components": 3,
  "unique_configurations": 2,
  "components_by_mpn": [
    {
      "mpn": "RC0402FR-074K7L",
      "description": "RES 4.7K OHM 1% 0402",
      "value": "4.7k",
      "total_count": 1,
      "refdes": ["R10"],
      "connections": [
        { "net": "PP3V3", "pins": ["1"] },
        { "net": "I2C_SDA", "pins": ["2"] }
      ]
    },
    {
      "mpn": "TPS62840DLCR",
      "description": "IC REG BUCK 750MA",
      "total_count": 1,
      "refdes": ["U5"],
      "connections": [
        { "net": "I2C_SDA", "pins": ["3"] }
      ]
    }
  ],
  "visited_nets": ["I2C_SDA", "PP3V3"],
  "circuit_hash": "a1b2c3d4e5f67890"
}
```

## Net Name Warnings

Every tool that reports net names (`list_nets`, `search_nets`, `query_component`, `query_xnet_by_net`, `query_xnet_by_pin`) reports them as the schematic writes them, and adds a `net_name_warnings` array for each net in the result whose name carries label whitespace: leading or trailing whitespace, whitespace after a KiCad sheet path (`/Sheet/ SIG`), or, inside a Cadence hierarchical block, whitespace ahead of the placement suffix (`"SIG _U1"`). A net without whitespace of its own that reads the same as one of those also gets a warning, as the other half of the collision. The array is omitted when there is none.

Capture keeps leading and trailing whitespace as part of a net name; the Allegro netlister trims leading and trailing spaces on export. `"SIGNAL_A "` is written `SIGNAL_A` in `pstxnet.dat`, so an exact lookup, a mating board's netlist, or the design's own export spells the net differently from the schematic. Spaces inside a name are written unchanged.

```json
{
  "net": "SIGNAL_A ",
  "netlist_name": "SIGNAL_A",
  "problem": "trailing_whitespace",
  "sources": [
    { "kind": "off_page_connector", "text": "SIGNAL_A ", "page": "PAGE2", "x": 410, "y": 170 },
    { "kind": "net_alias", "text": "SIGNAL_A ", "page": "PAGE5", "x": 50, "y": 430 }
  ],
  "message": "Net name \"SIGNAL_A \" has trailing whitespace. The Allegro netlister trims it and writes \"SIGNAL_A\", which is the name to compare against an export or another design."
}
```

| Field | Meaning |
|-------|---------|
| `net` | The name every tool reports, whitespace included |
| `netlist_name` | Cadence only: the trimmed name the Allegro netlister writes. Omitted when the schematic does not decide it, or no export shows it: an all-whitespace name, a name padded with whitespace other than spaces (a tab or a non-breaking space), a name that reads the same as another net's once the whitespace is removed, or a padded label inside a hierarchical block |
| `problem` | `leading_whitespace`, `trailing_whitespace`, `leading_and_trailing_whitespace`, `whitespace_only`, `whitespace_before_block_suffix`, or `same_name_as_padded_net` (no whitespace of its own, but reads the same as a net whose label carries it) |
| `same_name_after_trim` | Other nets whose names read the same once the whitespace is removed. They are separate nets; the Allegro netlister renames one of them on export (warning `ORCAP-36005`), so compare them by connectivity |
| `sources` | Cadence `.DSN` only: the objects whose text names the net (`net_alias`, `off_page_connector`, `global`, `hierarchical_port`), with that `text`, the page each is on (with the block placement path for a page inside a hierarchical block), and its location in the page's own coordinates. An object is listed only on the net the connectivity puts it on |
| `message` | The same, in a sentence |

`query_xnet_by_net` resolves a name with no exact match in two further steps, and says which in `notes`:

1. Ignoring label whitespace on both the name and the nets: `SIGNAL_A` finds `"SIGNAL_A "`, and `SIG_U1` finds `"SIG _U1"`.
2. Cadence only: as the 31-character name a PSTWRITER 16.6 export gives a longer net: `DDR4_DQS_P_BYTE_LANE_0_TO_FPGA_` finds `DDR4_DQS_P_BYTE_LANE_0_TO_FPGA_BANK_64`. PSTWRITER 17.4 and later write long names in full.

An exact match always wins, so a name is never moved onto another net. A name that matches more than one net, by either step or by both, returns an error listing them. `starting_point` keeps the name passed in, and `net` names the net matched.

The Allegro rules (`netlist_name`, the 31-character step) apply to Cadence designs. Other formats get the same whitespace warnings, lookups and ERC findings without them.

`run_erc` reports the same nets under `net.whitespace_in_name` and `net.whitespace_name_collision`.

## ErrorResult

All tools may return an error result instead of the expected response.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "error": {
      "type": "string",
      "description": "Error message"
    }
  },
  "required": ["error"],
  "additionalProperties": false
}
```

**Example:**

```json
{
  "error": "Component 'U99' not found in design 'PowerBoard'. Use list_components to find available components."
}
```

## Design Variants

A design variant is one assembly of a design: the same schematic with some parts left off, substituted, or given different parameter values. `list_schematics` reports each design's builds under `design_variants`: every native name the design records (Altium `ProjectVariantN` sections, Cadence CIS BOM variants, KiCad instance variant blocks), or `<Default>` alone for a design that records none. A design that records variants has only those to build. No vendor's file marks the bare design as an assembly: Altium's per-variant `AllowFabrication` is 0 on nearly every real project, KiCad and Cadence CIS record no such flag, and across the designs read for this the variants carry the parts left off the board while the bare design has everything fitted.

Every tool that loads a design takes `design_variant`. A design that records named variants requires it on every call, because no single fitted/not-fitted answer represents several assemblies. Pass a native name. `<Default>` (alias `default`) is the one build of a design that records no variant, the design with every part's own Do Not Stuff state, and is refused on a design that records any. A declared variant named `default` takes the plain alias; the literal `<Default>` always names the base build. Names match case-insensitively; results echo the canonical spelling in a top-level `design_variant` field, which is the first field of every result from `list_components`, `list_nets`, `search_nets`, the three `search_components_by_*` tools, `query_component`, both `query_xnet_*` tools, and `run_erc`.

An omitted selector on a variant-bearing design is an error:

```json
{
  "error": "Design 'BSPD_002.PrjPcb' defines design variants ['BSPD-DNP']. Pass design_variant as one of those names; they are the only builds it records. list_schematics reports them under design_variants."
}
```

So is an unknown name:

```json
{
  "error": "Design variant 'Production' not found for design 'BSPD_002.PrjPcb'. Available: ['BSPD-DNP']."
}
```

Names are quoted in both messages, so a variant literally named `0` reads as a name.

**`alternate_part`.** A component the selected variant substitutes for the base part carries `alternate_part: true`, next to `dns`. It appears on `query_component` results, on `ComponentGroup` entries in list and search results, and on `AggregatedComponent` entries in `query_xnet_*` results. The main fields (`value`, `mpn`, `manufacturer`, `description`) always describe the part as built for the selected variant, so a caller reads the substituted part directly and the flag says only that it differs from the base design. Altium is the format that records substitutions in the schematic project (`Kind=2` rows with parameter overrides, see [altium-format.md](../altium-format.md#design-variants)). Cadence CIS keeps alternate parts in the CIS database rather than the `.DSN`, so no Cadence part is ever flagged; KiCad 10 records the overlay per symbol instance, and the parser applies a `Value`, part-number, or manufacturer field override from it, flagging the part; kicad-cli's export ignores `--variant`, so the flag never depends on it.

## DNS Detection

Components are marked as DNS (Do Not Stuff) at parse time when any of their MPN, description, comment, or value fields match these markers (case-insensitive). Altium designs also check the "Assembly Info" component parameter. Cadence designs also check every other property on the part, which is where a library keeps its assembly option (`ASSY=DNP`, `ASSY_OPT=DNP`, `Assembly=DNP`, `BuildOptions=DNI`, `INSTALL=DNI`); there, `NC` and `NF` on their own are read as a contact state and a unit rather than a marker.

**Cadence:** the `.DSN` schematic supplies the part's own markers, its assembly property, and the CIS variant store. In every format a result describes one build: a design that declares variants has only those to build, and a design that declares none has its base build. A part an alternate BOM leaves off the board can keep an ordinary value and all of its net connections; its stuffing flag is recorded in the schematic's CIS variant store. Selecting `LAUNCHXL-CC1310`'s `Standard` BOM variant adds the parts needed to match the 25 references its CIS-generated BOM writes as Quantity 0, beyond the 11 named by markers alone.

**Altium:** a selected `.PrjPcb` design variant applies its rows after the project's sheets are merged: `Kind=1` (Not Fitted) marks the part `dns: true`, `Kind=2` (Alternate Part) marks it `alternate_part: true`, and `ParamVariationN` rows override its value, description, manufacturer, and MPN. The `.PrjPcbVariants` sidecar stores the alternate parts' symbol data; the rows themselves are in the project file.

**KiCad:** DNS is taken from KiCad's own structural Do-Not-Populate flag, the valueless `(property (name "dnp"))` marker on a symbol, rather than text matching. A user BOM field literally named `DNP` that carries a value (e.g. `(property (name "DNP") (value "DNP"))`) is a normal field and does **not** mark the component DNS.

**Acronyms:**
- `DNS` - Do Not Stuff
- `DNP` - Do Not Populate
- `DNF` - Do Not Fit
- `DNI` - Do Not Install
- `DNM` - Do Not Mount
- `NF` - Not Fitted
- `NC` - Not Connected (when used as a component marker, not a pin designation)

**Phrases:**
- `DO NOT STUFF`, `DO NOT POPULATE`, `DO NOT INSTALL`, `DO NOT FIT`, `DO NOT MOUNT`
- `NOT POPULATED`, `NOT FITTED`, `NOT CONNECTED`, `NOT MOUNTED`
- `NO POP`

**Regex pattern (for reference):**
```regex
/(?:^|[_,\s])(DNS|DNP|DNF|DNI|DNM|NF|NC)(?:$|[_,\s])|DO\s*NOT\s*(STUFF|POPULATE|INSTALL|FIT|MOUNT)|NOT\s*(POPULATED|FITTED|CONNECTED|MOUNTED)|NO\s*POP/i
```

When DNS is detected, marker tokens are stripped from MPN and value fields (e.g., `"10K,DNI"` becomes `"10K"`).

`include_dns` defaults differ by what the tool does. `list_components` and the three `search_components_by_*` tools list DNS parts by default, flagged `dns: true`; pass `include_dns: false` to hide them. `query_xnet_by_net`, `query_xnet_by_pin`, and `run_erc` default to `false` and treat a DNS part as absent from the board; `run_erc` counts the parts it left out in `skipped.dns`.

Variant selection happens first, and `include_dns` then filters the resulting assembly. See [Design Variants](#design-variants) for the `design_variant` argument.

**Limitation (Cadence):** Graphical-only text annotations such as "DNP" or "DNM" placed near a component do not set a structured component property or variant flag. They are not used for DNS detection.

The Cadence schematic parser reads both markers and variants. The regression suite also retains an independent DAT reference for designs that include one; DAT parsing is not offered over MCP. See [How Cadence Records Do Not Install](../cadence-dni.md) for the two mechanisms and what each leaves on disk.

## Power/Ground Stop Nets

Circuit traversal (`query_xnet_*`) stops at power and ground nets to prevent unbounded exploration.

**Ground nets:**
- `GND`, `VSS`, `AGND`, `DGND`, `PGND`, `SGND`, `CGND`, followed by letters and digits only: `GND1`, `GNDREF`, `AGND2`, `VSSA`
- A name with a separator is not a ground by name: `GND_SW`, `GND_23` and `GND_SIGNAL` are signals, usually local links named after the ground they lead to. A query starting on one is answered, with a note that it looks like a ground.
- The query tools refuse only a net that is a ground by name.

**Ground and supply pins:** traversal also stops at a net with a pin whose function name is a ground by the same rule (`GND`, `GND1`, `PGND`, `VSSA`, but not `GND_BRIDGE`), or a supply pin: `VCC` or `VDD` with letters and digits after them and an optional `A`, `D`, `P` or `IO` before (`AVDD`, `VDDIO`, `VCCB`), or `VBAT`, `VBATT`, `VBUS`, `VSYS` with at most digits after them. A repeated pin name such as `GND#10` counts as `GND`. The pin rule stops a trace but never refuses a query.

**Power rail patterns:**
- `VCC*`, `VDD*` - Standard power rails
- `VIN*`, `VOUT*` - Input/output voltage rails
- `VBAT*`, `VBUS*`, `VSYS*` - Battery, USB, and system rails
- `PP*`, `PN*` - Power positive/negative (common convention)
- `LD_PP*`, `LD_PN*` - Load-side power rails (downstream of sense resistors)
- `PWR_*`, `RAIL_*` - Explicit power rail naming
- Voltage patterns: `+3V3`, `+5V`, `-12V`, `1V8`, etc. (matches `[+-]?\d+V\d*\w*`)
- Any net starting with `+` or `-` (e.g., `+BATT`, `-5V_REF`)

**Regex pattern (for reference):**
```regex
/^(GND[A-Z0-9]*|VSS[A-Z0-9]*|AGND[A-Z0-9]*|DGND[A-Z0-9]*|PGND[A-Z0-9]*|SGND[A-Z0-9]*|CGND[A-Z0-9]*|VCC\w*|VDD\w*|VIN\w*|VOUT\w*|VBAT\w*|VBUS\w*|VSYS\w*|PWR_\w+|RAIL_\w+|PP\w*|PN\w*|LD_PP\w*|LD_PN\w*|[+-]?\d+V\d*\w*|[+-].+)$/i
```

**Pin count:** a net with more than 40 pins also stops traversal, whatever its name. The net a query starts on is exempt from every stop rule.

**Note:** `NC` (No Connect) is not a stop net but is handled specially - pins connected to NC return an empty circuit.

## Notes Array

The `notes` field provides contextual information about the result as a whole.
A note about particular components is in `component_notes`; see
[ComponentNote](#componentnote).

| Note | Meaning |
|------|---------|
| `"MPN not found in exported netlist data..."` | `query_component`: the component lacks an MPN; suggest user provide BOM |
| `"No nets matched pattern '...'"` | Search returned empty results |
| `"All N components with prefix '...' ... are DNS ..."` | `list_components` was called with `include_dns: false`, found the prefix, and every part under it is DNS; pass `include_dns: true` (the default) to list them |
| `"This netlist has no MPN data..."` | Design has no MPN information |
| `"... is named like a ground, but its name has a separator, so it is answered instead of refused."` | `query_xnet_*` started on a net such as `GND_SW`; see [Power/Ground Stop Nets](#powerground-stop-nets) |
| `"No net is named ... exactly. It matched ..."` | `query_xnet_by_net` matched the name ignoring leading and trailing whitespace, or as a 31-character PSTWRITER 16.6 name; see [Net Name Warnings](#net-name-warnings) |

## Case Sensitivity

Different operations have different case sensitivity behaviors:

| Operation | Case Sensitive | Notes |
|-----------|----------------|-------|
| `search_nets` pattern | Yes | Regex pattern matches exactly as provided |
| `search_components_by_refdes` pattern | No | Regex uses `i` flag for case-insensitive matching |
| `search_components_by_mpn` pattern | No | Regex uses `i` flag for case-insensitive matching |
| `search_components_by_description` pattern | No | Regex uses `i` flag for case-insensitive matching |
| `query_component` refdes | No | Refdes lookup is case-insensitive |
| `query_xnet_by_pin` refdes/pin | No | Both refdes and pin lookup are case-insensitive |
| `query_xnet_by_net` net | Yes | Exact first, then ignoring leading and trailing whitespace; see [Net Name Warnings](#net-name-warnings) |
| `list_components` type prefix | No | Prefix matching is case-insensitive |

**Examples:**
- `search_nets("USB")` matches `USB_DP` but not `usb_dp`
- `search_components_by_refdes("u1")` matches `U1`, `u1`, and `U1A`
- `query_component("u15")` finds component `U15`
- `list_components("u")` returns `U1` and `U15` but not `USB1`: the type is the whole prefix, not a leading substring
