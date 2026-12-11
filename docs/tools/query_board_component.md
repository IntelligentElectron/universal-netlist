# query_board_component

Look up one component of a board by its exact reference designator.

## Description

Returns the component's entry in the board's [Universal Board](../schemas/universal-board.md) document (its footprint, position, rotation, layer and properties) with the nets on its pins, its pad count and the padstacks its pads use. `detail: "full"` adds every pad where the component puts it.

Positions are in micrometres. `rotation` is in degrees counterclockwise seen from the top of the board, for a component on either side. `properties` are named as the file names them. The reference designator must match exactly; it is not a pattern.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board, as returned by `list_boards` |
| `refdes` | string | Yes | - | Exact reference designator (e.g. `U5`, `C10`) |
| `detail` | `"summary"` \| `"full"` | No | `"summary"` | `"full"` adds every pad with its position, capped at 300 |

## Response Schema

```typescript
interface BoardComponentResult {
  refdes: string;
  footprint: string;
  layer: string;
  x: number;
  y: number;
  rotation: number;
  properties?: Record<string, string>;
  pins?: Record<string, { name?: string; type?: string; noConnect?: true }>; // pin number to its name and electrical type, where the board states them
  nets: Record<string, string[]>;   // net name to the component's pins on it
  padCount: number;
  padstackNames: string[];          // the padstacks its pads use
  pads?: Array<{                    // detail "full": pads on the board, at most 300
    pin?: string;
    x: number;
    y: number;
    rotation?: number;
    padstack: string;
    net?: string;
  }>;
  truncated?: true;                 // pads was cut; padCount is the true number
}
```

## Example

`R1` of `reComputer J401_V1.0.brd`, with `detail: "full"`:

```json
{
  "refdes": "R1",
  "footprint": "R0402",
  "layer": "TOP",
  "x": -233019.6,
  "y": 227223.32,
  "rotation": 180,
  "properties": { "DEVICE_TYPE": "R_R0402_0R", "VALUE": "0R", "DEVICE_CLASS": "R" },
  "nets": { "CGND": ["2"], "GND": ["1"] },
  "padCount": 2,
  "padstackNames": ["0_5X0_5MM_REC"],
  "pads": [
    { "pin": "2", "x": -233482.134, "y": 227223.32, "rotation": 180, "padstack": "0_5X0_5MM_REC", "net": "CGND" },
    { "pin": "1", "x": -232557.066, "y": 227223.32, "rotation": 180, "padstack": "0_5X0_5MM_REC", "net": "GND" }
  ]
}
```

[`query_board_footprint`](query_board_footprint.md) describes a footprint and a padstack by name.
