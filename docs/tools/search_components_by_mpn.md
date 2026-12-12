# search_components_by_mpn

Search for components by Manufacturer Part Number (MPN) pattern.

## Description

Searches components using a regex pattern against part numbers. Useful for finding all instances of a specific part or part family.

Both part numbers are searched: `mpn`, the manufacturer's, and `internal_pn`,
the number the design owner identifies the part by. They are different
namespaces, and a caller holding one of them has no way to know which, so
matching only `mpn` would answer "no such part" to a correct internal number.
A group is returned once however many of its numbers matched.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `pattern` | string | Yes | - | Regex pattern for either part number (case-insensitive) |
| `schematic` | string | Yes | - | Path to the schematic design, as returned by `list_schematics` |
| `include_dns` | boolean | No | `true` | Include DNS components, flagged `dns: true`; pass `false` for fitted parts only |
| `design_variant` | string | Conditional | - | Design variant name from `list_schematics`' `design_variants`. Required when the design records named variants, which are its only builds. `<Default>` (alias: `default`) is the one build of a design that records none |
| `max_results` | integer | No | 50 | Max `results` entries to return; a larger value counts as 100 |
| `offset` | integer | No | 0 | Index of the first `results` entry to return, from `next_offset` |

`results` is paged. When a page does not hold every entry, `notes` says which entries it holds, and `next_offset` is the offset of the next page while more remain.

## Response Schema

Returns the design variant the result describes and results keyed by design name, each containing an array of [`ComponentGroup`](../schemas/shared-types.md#componentgroup) objects:

```json
{
  "design_variant": "<Default>",       // The variant described: a native name or <Default>
  "results": {
    "DesignName": [ComponentGroup, ...]
  },
  "component_notes": [ComponentNote, ...], // Optional: notes about some components, with their refdes
  "notes": ["..."]  // Present when no matches or no MPN data
}
```

## Example

**Searching for TPS buck regulators:**

Call:
```json
{
  "tool": "search_components_by_mpn",
  "arguments": {
    "pattern": "TPS62",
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
      {
        "mpn": "TPS62840DLCR",
        "internal_pn": "INT-1002",
        "description": "IC REG BUCK ADJ 750MA 8WSON",
        "count": 2,
        "refdes": ["U1", "U5"]
      },
      {
        "mpn": "TPS62088YFPR",
        "description": "IC REG BUCK ADJ 2A 12DSBGA",
        "count": 1,
        "refdes": ["U3"]
      }
    ]
  }
}
```

**No MPN data in design:**
```json
{
  "design_variant": "<Default>",
  "results": {
    "OldDesign": []
  },
  "notes": ["This netlist has no MPN data. Ask user for BOM or schematic PDF"]
}
```

**No matches:**
```json
{
  "design_variant": "<Default>",
  "results": {
    "PowerBoard": []
  },
  "notes": ["No components matched pattern 'STM32.*'. Try a broader pattern or use search_components_by_refdes instead"]
}
```

**Error (invalid regex):**
```json
{
  "error": "Invalid regex pattern '(?invalid)'"
}
```

**Error (pattern matches everything):** a pattern that matches every one of the components with an MPN, when there are several, is refused.
```json
{
  "error": "Pattern '.*' matched all 120 components. Use a more specific pattern; list_components lists them by prefix: C, D, J, R, U."
}
```

## Example Patterns

| Pattern | Matches |
|---------|---------|
| `TPS62` | All TPS62xxx buck regulators |
| `^RC0402` | 0402 resistors starting with RC |
| `DLCR$` | Parts ending in DLCR package code |
| `LDO\|REG` | LDO or regulator parts |
| `.*BUCK.*` | Any part with "BUCK" in the MPN |

## Notes

- Pattern matching is **case-insensitive**
- Inline flags like `(?i)` are accepted (matching is already case-insensitive by default)
- Only searches components that have at least one part number
- If a design has no part-number data at all, `notes` will suggest asking for a BOM
- Components without any part number cannot be found with this tool; use `search_components_by_refdes` instead
- Each field is omitted when the design records nothing for it, so a design that
  carries only one of the two is matched on that one
- Matches without an MPN are named once in `component_notes` (see [`ComponentNote`](../schemas/shared-types.md#componentnote))
- DNS components are included by default and flagged `dns: true`; pass `include_dns: false` for fitted parts only
- `design_variant` names the assembly the result describes. A design that records named variants requires it on every call; those variants are its only builds and `<Default>` is refused on it. `<Default>` (alias `default`) is the one build of a design that records no variant, the design with every part's own Do Not Stuff state
- `alternate_part: true` marks a group whose part the selected design variant substitutes for the base one; its `value`, `mpn`, `manufacturer`, and `description` describe the part as built for that variant. The `mpn` searched is the substituted part's, so a variant's alternate part is found by its own number
