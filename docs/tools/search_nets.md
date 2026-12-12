# search_nets

Search for nets matching a regex pattern.

## Description

Searches all net names in a design using a regular expression pattern. Useful for finding related signals (e.g., all I2C nets, all power rails).

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `pattern` | string | Yes | - | Regex pattern to match against net names |
| `schematic` | string | Yes | - | Path to the schematic design, as returned by `list_schematics` |
| `design_variant` | string | Conditional | - | Design variant name from `list_schematics`' `design_variants`. Required when the design records named variants, which are its only builds. `<Default>` (alias: `default`) is the one build of a design that records none |
| `max_results` | integer | No | 50 | Max `results` entries to return; a larger value counts as 100 |
| `offset` | integer | No | 0 | Index of the first `results` entry to return, from `next_offset` |

`results` is paged. When a page does not hold every entry, `notes` says which entries it holds, and `next_offset` is the offset of the next page while more remain.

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
    "results": {
      "type": "object",
      "description": "Keyed by design name",
      "additionalProperties": {
        "type": "array",
        "items": { "type": "string" }
      }
    },
    "notes": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Present when no matches found"
    },
    "net_name_warnings": {
      "type": "array",
      "items": { "$ref": "../schemas/shared-types.md#net-name-warnings" },
      "description": "Nets listed whose names have leading or trailing whitespace; omitted when none"
    },
    "net_properties": {
      "type": "object",
      "description": "The design's own properties of the nets listed, by net, such as DIFFERENTIAL_PAIR (the pair the net belongs to) and VOLTAGE; omitted when none of them has any. Read from Cadence designs (Capture's net properties), Altium designs (a Differential Pair directive on two nets named <pair>_P and <pair>_N), KiCad designs (nets KiCad's router pairs by their +/- or P/N names, less pairs that carry a supply pin), and Universal Netlist files that carry them",
      "additionalProperties": { "type": "object", "additionalProperties": { "type": "string" } }
    }
  },
  "required": ["design_variant", "results"]
}
```

## Example

**Searching for I2C nets:**

Call:
```json
{
  "tool": "search_nets",
  "arguments": {
    "pattern": "I2C",
    "schematic": "PowerBoard/PowerBoard.PrjPcb"
  }
}
```

Response:
```json
{
  "design_variant": "<Default>",
  "results": {
    "PowerBoard": [
      "I2C0_SCL",
      "I2C0_SDA",
      "I2C1_SCL",
      "I2C1_SDA"
    ]
  }
}
```

**No matches:**
```json
{
  "design_variant": "<Default>",
  "results": {
    "PowerBoard": []
  },
  "notes": ["No nets matched pattern 'SPI_.*'"]
}
```

**Error (invalid regex):**
```json
{
  "error": "Invalid regex pattern '[unclosed'"
}
```

**Error (pattern matches everything):** a pattern that matches every one of the nets, when there are several, is refused.
```json
{
  "error": "Pattern '.*' matched all 412 nets. Use a more specific pattern; list_nets lists every net."
}
```

## Example Patterns

| Pattern | Matches |
|---------|---------|
| `I2C` | Any net containing "I2C" |
| `^PP` | Nets starting with "PP" (power rails) |
| `_[PN]$` | Nets ending with "_P" or "_N" (differential pairs) |
| `SPI.*MOSI` | SPI MOSI signals |
| `CLK\|CLOCK` | Nets containing "CLK" or "CLOCK" |
| `vdd` | Case-insensitive: matches "VDD", "vdd", "Vdd" |

## Notes

- Pattern matching is **case-insensitive** by default
- Inline flags like `(?i)` are accepted (matching is already case-insensitive by default)
- Results are sorted alphabetically
- The design name (without extension) is used as the results key
- Empty results include a `notes` field explaining the empty match
- `design_variant` names the assembly the result describes. A design that records named variants requires it on every call; those variants are its only builds and `<Default>` is refused on it. `<Default>` (alias `default`) is the one build of a design that records no variant, the design with every part's own Do Not Stuff state
- **KiCad**: nets declared inside a hierarchical sheet are sheet-path-prefixed (e.g. a `D0` data line on the Peripherals sheet is named `/Peripherals/D0`, not `/D0`). Prefer unanchored patterns like `D0` over `^/D0$` to avoid missing bussed or hierarchical nets
