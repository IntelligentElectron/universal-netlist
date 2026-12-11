# Universal Netlist Schema

This document defines the **Universal Netlist Schema** - the core data model that represents netlists from any supported EDA format (Cadence OrCAD/CIS, Altium Designer, KiCad). All parsers convert format-specific data into this unified representation.

Every on-disk Universal Netlist is named `*.netlist.json`. Its top-level
`universalNetlistSchemaVersion` identifies the document and schema; its nested
`metadata` records when the document was generated, the origin of its content,
the design variant whose build it holds, and a verified SHA-256 identity for
`nets`, `components` and `netProperties` together. The current version is `4`; ordinary JSON files are not Universal Netlists, even if
they happen to contain keys named `nets` or `components`.

### Schema evolution

Readers are registered by schema version. Each reader validates its historical
document shape and normalizes it into the server's internal `ParsedNetlist`, so
query tools do not need version-specific behavior. The exporter writes only the
current schema version.

When introducing a new version:

1. Add a new version-specific reader and writer to the schema codec registry.
2. Keep every older reader registered so existing files remain loadable.
3. Advance `UNIVERSAL_NETLIST_SCHEMA_VERSION` only after the new codec exists.
4. Keep at least one fixture for every supported historical version.
5. Add an entry to the [schema changelog](changelog.md).

A document with an unregistered version is refused and the error lists the
versions that build supports.

Each version's writer drops the component fields that version does not define
before hashing, so a version can never sign a `netlistHash` covering a field its
own reader would discard. This is also why a field cannot be back-fitted to an
older version: that reader would discard it and then fail the hash.

### Version history

Every version, what changed in it and when, is in the
[schema changelog](changelog.md). `test/universal/demo-board.netlist.json` is
kept at version 1 as the fixture proving older files still load.

## Overview

```
UniversalNetlistDocument
├── universalNetlistSchemaVersion: 4
├── metadata
│   ├── generatedAt: "2026-09-01T12:34:56.789Z"
│   ├── netlistHash: "sha256:<64 lowercase hex digits>"
│   ├── origin: { type: "native" } | { type: "vendor", source: ... }
│   └── designVariant?: "Fab-A"
├── nets: NetConnections
│   └── {netName}: { refdes: pin(s) }
├── components: ComponentDetails
│   └── {refdes}: { mpn, internal_pn, manufacturer, description, pins: { pinNum: PinEntry } }
└── netProperties?: { netName: { propertyName: value } }
```

## UniversalNetlistDocument

The root schema representing a complete netlist.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "universalNetlistSchemaVersion": {
      "const": 4
    },
    "metadata": {
      "type": "object",
      "properties": {
        "generatedAt": {
          "type": "string",
          "format": "date-time"
        },
        "netlistHash": {
          "type": "string",
          "pattern": "^sha256:[0-9a-f]{64}$"
        },
        "origin": {
          "oneOf": [
            {
              "type": "object",
              "properties": { "type": { "const": "native" } },
              "required": ["type"],
              "additionalProperties": false
            },
            {
              "type": "object",
              "properties": {
                "type": { "const": "vendor" },
                "source": {
                  "type": "object",
                  "properties": {
                    "vendor": { "type": "string", "minLength": 1 },
                    "fileType": {
                      "type": "string",
                      "pattern": "^\\.[a-z0-9][a-z0-9_+-]*$"
                    },
                    "formatVersion": { "type": "string", "minLength": 1 }
                  },
                  "required": ["vendor", "fileType"],
                  "additionalProperties": false
                }
              },
              "required": ["type", "source"],
              "additionalProperties": false
            }
          ]
        },
        "designVariant": {
          "type": "string",
          "minLength": 1,
          "pattern": "^\\S(.*\\S)?$",
          "not": { "pattern": "^<[Dd][Ee][Ff][Aa][Uu][Ll][Tt]>$" }
        }
      },
      "required": ["generatedAt", "netlistHash", "origin"],
      "additionalProperties": false
    },
    "nets": {
      "$ref": "#/$defs/NetConnections"
    },
    "components": {
      "$ref": "#/$defs/ComponentDetails"
    },
    "netProperties": {
      "type": "object",
      "description": "Properties the design attaches to a net, by net name. Every key is a declared net. Omitted when no net has any.",
      "additionalProperties": {
        "type": "object",
        "minProperties": 1,
        "additionalProperties": { "type": "string" }
      }
    }
  },
  "required": [
    "universalNetlistSchemaVersion",
    "metadata",
    "nets",
    "components"
  ],
  "additionalProperties": false
}
```

**Example:**

```json
{
  "universalNetlistSchemaVersion": 4,
  "metadata": {
    "generatedAt": "2026-09-01T12:34:56.789Z",
    "netlistHash": "sha256:102387f6c9f8135da22c7f433e45122d31377d4b43cd24b13f0edc1b1fff92d5",
    "origin": {
      "type": "vendor",
      "source": {
        "vendor": "Cadence",
        "fileType": ".dsn",
        "formatVersion": "3.3"
      }
    },
    "designVariant": "Fab-A"
  },
  "nets": {
    "PP3V3": { "U1": "3", "C1": "1", "R1": "1" },
    "GND": { "U1": "2", "C1": "2" },
    "I2C_SDA": { "U1": "10", "R1": "2" }
  },
  "components": {
    "U1": {
      "mpn": "TPS62840DLCR",
      "internal_pn": "INT-1002",
      "manufacturer": "Example Mfr",
      "description": "IC REG BUCK ADJ 750MA 8WSON",
      "pins": {
        "2": { "name": "GND", "net": "GND" },
        "3": { "name": "EN", "net": "PP3V3" },
        "10": { "name": "SDA", "net": "I2C_SDA" }
      }
    },
    "C1": {
      "mpn": "GRM155R61A105KE15D",
      "value": "1uF",
      "pins": { "1": "PP3V3", "2": "GND" }
    },
    "R1": {
      "mpn": "RC0402FR-071KL",
      "value": "1k",
      "pins": { "1": "PP3V3", "2": "I2C_SDA" }
    }
  }
}
```

## NetConnections

Maps net names to their component-pin connections. Each net lists which component pins connect to it.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "additionalProperties": {
    "type": "object",
    "description": "Map of refdes to pin number(s)",
    "additionalProperties": {
      "oneOf": [
        { "type": "string", "description": "Single pin number" },
        {
          "type": "array",
          "items": { "type": "string" },
          "description": "Multiple pin numbers"
        }
      ]
    }
  }
}
```

**Example:**

```json
{
  "PP3V3": {
    "U1": "3",
    "C1": "1",
    "R1": "1"
  },
  "I2C_SDA": {
    "U1": ["10", "11"],
    "R5": "2"
  }
}
```

## ComponentDetails

Maps reference designators to component information including pin-to-net mappings.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "additionalProperties": {
    "type": "object",
    "properties": {
      "mpn": {
        "type": "string",
        "description": "The manufacturer's part number (omitted if the design records none). Never filled from an internal part number or a library symbol name."
      },
      "internal_pn": {
        "type": "string",
        "description": "The part number the design owner identifies the part by (omitted if missing). A different namespace from mpn, not a synonym. Added in schema version 2."
      },
      "manufacturer": {
        "type": "string",
        "description": "The manufacturer's name (omitted if missing). An MPN is unique only within a manufacturer. Added in schema version 2."
      },
      "description": {
        "type": "string",
        "description": "Component description"
      },
      "comment": {
        "type": "string",
        "description": "Comment field from schematic"
      },
      "value": {
        "type": "string",
        "description": "Component value (e.g., '10uF', '4.7k')"
      },
      "dns": {
        "type": "boolean",
        "description": "True when the part is Do Not Stuff in the build the file records"
      },
      "pins": {
        "type": "object",
        "description": "Pin number to net mapping",
        "additionalProperties": {
          "$ref": "#/$defs/PinEntry"
        }
      }
    },
    "required": ["pins"]
  }
}
```

**Example:**

```json
{
  "U1": {
    "mpn": "TPS62840DLCR",
    "description": "IC REG BUCK ADJ 750MA 8WSON",
    "pins": {
      "1": { "name": "VIN", "net": "PP5V" },
      "2": { "name": "GND", "net": "GND" },
      "3": { "name": "EN", "net": "PP5V" },
      "4": { "name": "VSET", "net": "U1_VSET" },
      "5": { "name": "SW", "net": "U1_LX" },
      "6": { "name": "VOS", "net": "PP1V8" }
    }
  },
  "R1": {
    "mpn": "RC0402FR-071KL",
    "internal_pn": "INT-1001",
    "description": "RES 1K OHM 1% 1/16W 0402",
    "value": "1k",
    "pins": {
      "1": "PP3V3",
      "2": "U1_EN"
    }
  }
}
```

## PinEntry

Represents a pin-to-net connection. Uses a string for a pin with nothing to say beyond its net, or an object when the pin has a name that differs from its number, an electrical type, or is hidden.

A pin is keyed by its number. A symbol pin with no number (KiCad writes `(pin "")`; an Altium pin with no designator) is keyed by its name instead, and is then a plain net string. A part whose unnumbered pins share a name has one pin under that name, on the first net with other pins on it.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "oneOf": [
    {
      "type": "string",
      "description": "Net name (used when the pin has no meaningful name, no type and is not hidden)"
    },
    {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Pin name (e.g., 'VIN', 'GND', 'EN'), when it differs from the pin number"
        },
        "net": {
          "type": "string",
          "description": "Connected net name"
        },
        "type": {
          "enum": [
            "input", "output", "bidirectional", "tristate", "open_collector",
            "open_emitter", "passive", "power", "power_in", "power_out",
            "unspecified", "free", "no_connect"
          ],
          "description": "Electrical type the pin's library symbol declares"
        },
        "hidden": {
          "const": true,
          "description": "Set on a pin the symbol does not draw; the parsers write it together with `type`"
        }
      },
      "required": ["net"],
      "anyOf": [
        { "required": ["name"] },
        { "required": ["type"] },
        { "required": ["hidden"] }
      ],
      "additionalProperties": false
    }
  ]
}
```

**Examples:**

```json
// Simple pin: no meaningful name, no type
"1": "GND"

// Named pin with its electrical type
"1": { "name": "VIN", "net": "PP5V", "type": "power" }

// A resistor pin: the number is its name, so only the type is written
"2": { "net": "PP5V", "type": "passive" }

// A hidden power pin on a logic gate, joined to GND by name
"7": { "name": "GND", "net": "GND", "type": "power", "hidden": true }
```

`type` is one of the electrical types a library symbol can declare. Cadence Capture
and Altium declare `input`, `output`, `bidirectional`, `tristate`, `open_collector`,
`open_emitter`, `passive` and `power` (a supply pin of either direction). KiCad
declares the first seven and `power_in`, `power_out`, `unspecified`, `free` and
`no_connect`.
A pin that no placed symbol draws, such as a pad of a section nobody placed, has no
type.

## Format-Specific Behavior

### Cadence OrCAD/CIS

- Component properties, net connections, pin names, pin types and hidden power pins come directly from the `.DSN` binary schematic
- CIS BOM names, exact group membership, and stuffing information come from the schematic's variant store; the store carries stuffing only, so no Cadence part is ever flagged `alternate_part`
- MCP queries use the `.DSN` path returned by `list_schematics`

### Altium Designer

- Component properties parsed from `.SchDoc` XML
- Net connections derived from wire/junction analysis
- Pin names come from component library definitions
- Pin types come from each pin record's `Electrical` code (0 input, written as no field; 1 bidirectional; 2 output; 3 open collector; 4 passive; 5 three-state, Altium's HiZ; 6 open emitter; 7 power)
- A selected design variant applies the `.PrjPcb` rows for that variant: `Kind=1` Not Fitted rows mark `dns`, `Kind=2` Alternate Part rows mark `alternate_part`, and `ParamVariationN` parameter overrides land on `value`, `description`, `manufacturer`, and `mpn`

### KiCad

- Component properties come from each `comp` record's `value`, `description`, and MPN-style fields
- Manufacturer-specific and internal part numbers are kept separate; see [KiCad field mapping](shared-types.md#kicad-part-number-fields)
- Net connections come from the `nets` section of the resolved `kicadsexpr` export
- Pin names come from the `node` entries' `pinfunction`, and pin types from their `pintype` (`tri_state` written as `tristate`; the `+no_connect` KiCad adds when a no-connect flag sits on the net is dropped)
- Nets declared inside a hierarchical sheet carry the sheet path in their name (e.g. `/Peripherals/D0`)
- KiCad 10 named variants are discovered across the schematic hierarchy and applied from the per-instance variant blocks: `(dnp yes)` marks `dns: true`, and a `Value`, part-number, or manufacturer field override substitutes the part and sets `alternate_part: true`. kicad-cli's netlist export ignores `--variant` (measured on 10.0.5), so the base export is read and the overlay is applied by the parser

## Design Decisions

### Why Two Data Structures?

The `nets` and `components` structures are inverses of each other:

- **nets**: Optimized for "what connects to this net?" queries
- **components**: Optimized for "what does this component connect to?" queries

Both are populated during parsing to enable efficient queries without runtime transformation.

### Pin Entry Union Type

The `PinEntry` union type balances information density with token efficiency:

- **String format**: Used for a pin whose name is just its number and whose type is unknown
- **Object format**: Used when the pin has a meaningful name (VIN, EN, SW), an electrical type, or is hidden

A format that records no pin types keeps the short string form for most passives.

## Metadata, content hash, and origin

`metadata.netlistHash` is SHA-256 over one canonical JSON object containing the
complete normalized `nets` and `components` payload together, and `netProperties`
when the document has any. Object keys are
sorted recursively before hashing; array order is preserved. The schema version
and complete `metadata` object are excluded, so identical electrical content
has the same hash regardless of its generation time or provenance. Readers
recompute and verify the hash before accepting a document.

This is an integrity checksum, not a digital signature: anyone who changes a
netlist can recompute its hash. It detects stale or accidental changes and gives
identical content a stable identifier; it does not establish who produced the
file.

`metadata.generatedAt` is the instant this JSON document was generated, encoded
as the canonical UTC form produced by JavaScript `Date.toISOString()`, including
milliseconds and the trailing `Z`. It applies to both native documents and
documents converted from vendor files.

`metadata.origin.type` is `native` when the Universal Netlist was created
directly. Native origins omit `source`. It is `vendor` when a vendor file was
parsed; then `source.vendor` and the canonical lowercase extension in
`source.fileType` are required. `source.formatVersion` is optional because many
files do not carry a reliable embedded format version.

`metadata.designVariant` names the design variant whose build the document
holds: the name, in the source design's own spelling, that the build was
exported with. It is omitted for the base build of a design that declares no
variants, so it is never `<Default>`; a design may declare a variant called
`default`, which is recorded like any other name. It carries no leading or
trailing whitespace. A document that records a variant is that
variant's build and nothing else: loaded as a design, it lists that one name
under `design_variants`, and every query of it names it, as queries of its
source design do. Each component's `dns` is its Do Not Stuff state in that
build. Like the rest of `metadata`, it is outside `netlistHash`.

There is intentionally no `modifiedAt` in the schema: it cannot be kept
reliable when JSON may be hand-edited. Editing `nets` or `components` is allowed,
but requires recomputing `netlistHash`. The hash detects a mismatch; it does not
make the file immutable.

## Loading a Universal Netlist file

A `.netlist.json` file in this schema is itself a design: `list_schematics` discovers it, and every tool accepts its path. `universal-netlist export_schematic <design> [--output <path>] [--design_variant <name>]` writes this format, so an exported design round-trips. Other `.json` files are ignored.

The file is validated on load, because the EDA parsers build a consistent netlist by construction and a file may have been written or edited by anyone. A file is refused, naming the first defect, when:

- `universalNetlistSchemaVersion` is missing, is not an integer, or names a version the reader does not support
- `metadata.netlistHash` is missing, malformed, or does not match canonical `nets` and `components`
- `metadata.generatedAt` is missing or is not a canonical ISO 8601 UTC timestamp
- `metadata.origin` is not a valid native or vendor origin, or vendor source metadata is incomplete
- `metadata.designVariant` is present but empty, padded with whitespace, `<Default>`, or not a string (version 3 and later; earlier versions refuse the key)
- `nets` or `components` is not an object, or the document carries any other top-level or metadata key (`netProperties` is allowed from version 4)
- a component has no `pins` object, a text field (`mpn`, `internal_pn`, `manufacturer`, `description`, `comment`, `value`) that is not a string, or a `dns` that is not a boolean
- a pin entry is neither a net name nor an object with `net` and at least one of `name`, `type` and `hidden` (versions 1 to 3: exactly `name` and `net`), or its `type` is not one of the listed types, or `hidden` is not `true`
- `netProperties` names a net that is not declared, or gives a net no properties or a property whose value is not a string
- a net member is neither a pin number nor an array of pin numbers, is empty, or lists the same pin twice
- a net lists a component or a pin that is not declared, or a pin whose component entry puts it on a different net
- a component pin names a net that is not declared, or one that does not list that pin

A pin whose net is `""` is unconnected, and the server puts it on the net `NC`, the net that holds every pin connected to nothing; `export_schematic` writes such a pin on `NC`. Component fields outside the schema are dropped. A net member written as one pin number string is read as a one-element array.
