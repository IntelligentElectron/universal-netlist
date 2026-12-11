# list_nets

List all net names in a design.

## Description

Returns all net names defined in the design, sorted alphabetically. Use this to understand the design's signal structure or find specific nets for querying.

## Input Parameters

| Parameter        | Type    | Required    | Default | Description                                                                                                                                                                                                              |
| ---------------- | ------- | ----------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schematic`      | string  | Yes         | -       | Path to the schematic design, as returned by `list_schematics`                                                                                                                                                           |
| `design_variant` | string  | Conditional | -       | Design variant name from `list_schematics`' `design_variants`. Required when the design records named variants, which are its only builds. `<Default>` (alias: `default`) is the one build of a design that records none |
| `max_results`    | integer | No          | 50      | Max `nets` entries to return; a larger value counts as 100                                                                                                                                                                                             |
| `offset`         | integer | No          | 0       | Index of the first `nets` entry to return, from `next_offset`                                                                                                                                                            |

`nets` is paged. When a page does not hold every entry, `notes` says which entries it holds, and `next_offset` is the offset of the next page while more remain.

## Response Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "design_variant": {
      "type": "string",
      "description": "The design variant this result describes: a native name or <Default>"
    },
    "nets": {
      "type": "array",
      "items": { "type": "string" },
      "description": "List of net names, sorted alphabetically"
    },
    "net_name_warnings": {
      "type": "array",
      "items": { "$ref": "../schemas/shared-types.md#net-name-warnings" },
      "description": "Nets listed whose names have leading or trailing whitespace; omitted when none"
    }
  },
  "required": ["design_variant", "nets"]
}
```

## Example

**Listing all nets in a design:**

Call:

```json
{
  "tool": "list_nets",
  "arguments": {
    "schematic": "PowerBoard/PowerBoard.PrjPcb"
  }
}
```

Response:

```json
{
  "design_variant": "<Default>",
  "nets": [
    "AGND",
    "CLK_25MHZ",
    "GND",
    "I2C_SCL",
    "I2C_SDA",
    "NC",
    "PP1V8",
    "PP3V3",
    "PP5V",
    "SPI_CLK",
    "SPI_CS",
    "SPI_MISO",
    "SPI_MOSI",
    "USB_DM",
    "USB_DP",
    "VBUS"
  ]
}
```

**Error (not a schematic):**

```json
{
  "error": "'Board.kicad_pcb' is not a schematic file. A schematic is a Cadence .DSN, an Altium .PrjPcb, a KiCad .kicad_pro or root .kicad_sch, or a Universal Netlist .netlist.json; list_schematics finds them in a folder."
}
```

## Notes

- Nets are sorted alphabetically, with upper and lower case letters together (`gnd` next to `GND`)
- The `NC` net holds every pin connected to nothing, in every format, as Capture's netlist export does; a design's own net named `NC` is the same net
- Power nets typically follow naming conventions:
  - `PP*` for power rails (e.g., `PP3V3`, `PP1V8_CORE`)
  - `GND`, `AGND`, `DGND` for grounds
- For targeted searches, use `search_nets` with a regex pattern instead
- `design_variant` names the assembly the result describes. A design that records named variants requires it on every call; those variants are its only builds and `<Default>` is refused on it. `<Default>` (alias `default`) is the one build of a design that records no variant, the design with every part's own Do Not Stuff state
