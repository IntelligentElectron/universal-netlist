# query_xnet_by_net

Get full XNET (Extended Net) connectivity for a net.

## Description

Traces circuit connectivity starting from a net name, traversing through series components (resistors, capacitors, inductors, ferrite beads). Stops at power/ground nets to prevent unbounded traversal.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `schematic` | string | Yes | - | Path to the schematic design, as returned by `list_schematics` |
| `net` | string | Yes | - | Net name to start from: an exact name, else the name with leading and trailing whitespace ignored, else the 31-character name a PSTWRITER 16.6 Allegro export gives a longer net |
| `skip_prefixes` | string[] | No | `[]` | Component prefixes to exclude (e.g., `["C", "L"]`) |
| `include_dns` | boolean | No | `false` | Include DNS components in the traversal; by default a DNS part is treated as absent from the board |
| `design_variant` | string | Conditional | - | Design variant name from `list_schematics`' `design_variants`. Required when the design records named variants, which are its only builds. `<Default>` (alias: `default`) is the one build of a design that records none |
| `max_results` | integer | No | 50 | Max `components_by_mpn` entries to return; a larger value counts as 100 |
| `offset` | integer | No | 0 | Index of the first `components_by_mpn` entry to return, from `next_offset` |

`components_by_mpn` is paged. When a page does not hold every entry, `notes` says which entries it holds, and `next_offset` is the offset of the next page while more remain.

## Response Schema

Returns circuit traversal results with components grouped by MPN. See [`AggregatedComponent`](../schemas/shared-types.md#aggregatedcomponent) for the component schema:

```json
{
  "design_variant": "<Default>",        // The variant described: a native name or <Default>
  "starting_point": "string",           // The net name
  "total_components": 0,                // Total components found
  "unique_configurations": 0,           // Unique MPN/orientation combinations
  "components_by_mpn": [AggregatedComponent, ...],
  "component_notes": [ComponentNote, ...], // Optional: notes about some components, with their refdes
  "visited_nets": ["net1", "net2"],     // All nets traversed
  "circuit_hash": "string",             // Unique circuit topology hash
  "skipped": { "C": 5, "L": 2 },        // Skipped component counts by type (optional)
  "net": "string",                      // Optional: the net matched, when the name was not exact
  "notes": ["..."],                     // Optional: how a name that was not exact was matched
  "net_name_warnings": [NetNameWarning, ...], // Optional: visited nets whose names have leading or trailing whitespace
  "net_properties": { "USB_DP": { "DIFFERENTIAL_PAIR": "USB" } } // Optional: the design's own properties of the visited nets that have any
}
```

**Name matching:** an exact name always wins. A name with no exact match is matched ignoring leading and trailing whitespace (`SIGNAL_A` finds the schematic's `"SIGNAL_A "`, which the Allegro netlister writes as `SIGNAL_A`), then as the 31-character name a PSTWRITER 16.6 export gives a longer net. `starting_point` keeps the name you passed, `net` names the net matched, and `notes` says how. The 31-character step applies to Cadence designs only. A name that could mean several nets returns an error listing them. See [Net Name Warnings](../schemas/shared-types.md#net-name-warnings).

**Related types:**
- [`AggregatedComponent`](../schemas/shared-types.md#aggregatedcomponent) - Component grouping with orientation tracking; a group the selected design variant substitutes carries `alternate_part: true`
- [`PinNetConnection`](../schemas/shared-types.md#pinnetconnection) - Pin-to-net mappings
- [`OrientationVariant`](../schemas/shared-types.md#orientationvariant) - Different wiring patterns

## Example

**Tracing an I2C signal:**

Call:
```json
{
  "tool": "query_xnet_by_net",
  "arguments": {
    "schematic": "PowerBoard/PowerBoard.PrjPcb",
    "net": "I2C_SDA"
  }
}
```

Response:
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
      "total_count": 2,
      "refdes": ["R10", "R11"],
      "connections": [
        { "net": "PP3V3", "pins": ["1"] },
        { "net": "I2C_SDA", "pins": ["2"] }
      ]
    },
    {
      "mpn": "STM32F401CCU6",
      "description": "IC MCU 32BIT 256KB FLASH 48UFQFPN",
      "total_count": 1,
      "refdes": ["U5"],
      "connections": [
        { "net": "I2C_SDA", "pins": ["41", "42"] }
      ]
    }
  ],
  "visited_nets": ["I2C_SDA", "PP3V3"],
  "circuit_hash": "a7b3c9d2"
}
```

**With skipped components:**
```json
{
  "design_variant": "<Default>",
  "starting_point": "PP3V3",
  "total_components": 5,
  "unique_configurations": 3,
  "components_by_mpn": [...],
  "visited_nets": ["PP3V3", "PP3V3_FILTERED"],
  "circuit_hash": "e4f5a6b7",
  "skipped": {
    "C": 12,
    "L": 2
  }
}
```

**Error (net not found):**
```json
{
  "error": "Net 'SPI_CLK' not found in design 'PowerBoard'. Use search_nets to find available nets."
}
```

**Error (ground net blocked):**
```json
{
  "error": "GND is a ground net and cannot be queried."
}
```

Ground nets return massive results that are not useful, so they are blocked. Only a net that is a ground by name is refused: `GND`, `GND1`, `AGND`, `VSS`. A name with a separator, such as `GND_SW`, is traced, and the result's `notes` says it looks like a ground. See [Power/Ground Stop Nets](../schemas/shared-types.md#powerground-stop-nets) for the full rule.

## Circuit Hash

The `circuit_hash` uniquely identifies the circuit topology based on:
- Component types present
- MPN values
- Connection patterns

Identical hashes indicate identical circuit structures, useful for comparing designs or detecting duplicates.

## Traversal Behavior

- **Traverses through**: 2-pin series components (R, RS, FR, C, L, FB)
- **Stops at**: Power rails, ground nets, nets with a ground or supply pin, nets with more than 40 pins
- **Stop nets**: See [Power/Ground Stop Nets](../schemas/shared-types.md#powerground-stop-nets)

## skip_prefixes Parameter

Use `skip_prefixes` to exclude components during traversal:

| Pattern | Effect |
|---------|--------|
| `["C"]` | Skip capacitors (useful for AC-coupled signals) |
| `["C", "L"]` | Skip caps and inductors (useful for power rails) |
| `["FB"]` | Skip ferrite beads |

Skipped components appear in the `skipped` field with counts.

## Notes

- Components are aggregated by MPN for compact output
- Components without MPN are named once in `component_notes` (see [`ComponentNote`](../schemas/shared-types.md#componentnote))
- 2-pin components with different orientations are tracked separately
- DNS components are treated as absent from the board by default; pass `include_dns: true` to traverse through them, flagged `dns: true`
- `design_variant` names the assembly the result describes. A design that records named variants requires it on every call; those variants are its only builds and `<Default>` is refused on it. `<Default>` (alias `default`) is the one build of a design that records no variant, the design with every part's own Do Not Stuff state
- A component group the selected design variant substitutes for the base part carries `alternate_part: true`, and its part fields describe the part as built for that variant

## See Also

- [Power/Ground Stop Nets](../schemas/shared-types.md#powerground-stop-nets) - Which nets stop circuit traversal
- [AggregatedComponent Modes](../schemas/shared-types.md#single-vs-multiple-orientation-modes) - Single vs multiple orientation
- [DNS Detection](../schemas/shared-types.md#dns-detection) - How DNS components are identified
