# search_components_by_refdes

Search for components by reference designator pattern.

## Description

Searches components using a regex pattern against reference designators. Components are grouped for compact output. Parts share a group only when their MPN, description, comment, value and the rest of the fields a group reports all agree, so every field of a group is true of every part in it.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `pattern` | string | Yes | - | Regex pattern for refdes (case-insensitive) |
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
  "notes": ["..."]  // Present when no matches
}
```

## Example

**Searching for sense resistors (`RS*`):**

Call:
```json
{
  "tool": "search_components_by_refdes",
  "arguments": {
    "pattern": "RS.*",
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
        "mpn": "ERJ-1GNF10R0C",
        "description": "RES 10 OHM 1% 1/20W 0201",
        "value": "10R",
        "count": 3,
        "refdes": ["RS1", "RS2", "RS3"]
      }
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
  "notes": ["No components matched refdes pattern 'XYZ.*'"]
}
```

**Error (invalid regex):**
```json
{
  "error": "Invalid regex pattern '(unclosed'"
}
```

**Error (pattern matches everything):** a pattern that matches every one of the components, when there are several, is refused.
```json
{
  "error": "Pattern '.*' matched all 186 components. Use a more specific pattern; list_components lists them by prefix: C, D, J, R, U."
}
```

## Example Patterns

| Pattern | Matches |
|---------|---------|
| `U1` | Exact match for U1 |
| `U[0-9]+` | All ICs (U1, U2, U10, etc.) |
| `R[0-9]$` | Single-digit resistors (R1-R9) |
| `FB` | All ferrite beads |
| `J[0-9]+` | All connectors |

## Notes

- Pattern matching is **case-insensitive**
- Inline flags like `(?i)` are accepted (matching is already case-insensitive by default)
- Results are grouped when their MPN, description, comment and value all agree
- Components without MPN are listed individually, and named once in `component_notes` (see [`ComponentNote`](../schemas/shared-types.md#componentnote))
- DNS components are included by default and flagged `dns: true`; pass `include_dns: false` for fitted parts only
- `design_variant` names the assembly the result describes. A design that records named variants requires it on every call; those variants are its only builds and `<Default>` is refused on it. `<Default>` (alias `default`) is the one build of a design that records no variant, the design with every part's own Do Not Stuff state
- `alternate_part: true` marks a group whose part the selected design variant substitutes for the base one; its `value`, `mpn`, `manufacturer`, and `description` describe the part as built for that variant
