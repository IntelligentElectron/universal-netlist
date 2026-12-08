# query_board_footprint

Look up the footprint and padstack definitions of a board by a regular expression on their names.

## Description

A **footprint** is the pattern a component is placed with: it gives its pad count, the padstacks its pads use, and the components placed with it. `detail: "full"` adds its pads and its drawings, in the footprint's own frame, as the board's [Universal Board](../schemas/universal-board.md) document states them.

A **padstack** is the definition of a pad or a via through the layers: its drill or slot, whether the hole is plated, and its pad on each layer. It lists the footprints that use it and how many vias use it.

The board's document states the footprints and padstacks the board uses. Lengths are in micrometres. At most 25 footprints and 25 padstacks are returned, and over all the footprints of one answer 500 components, 300 pads and 1,000 drawing points; `footprintCount`, `padstackCount`, `componentCount`, `padCount` and `drawingCount` are the true numbers, and `truncated` marks a cut answer.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board file |
| `pattern` | string | Yes | - | Case-insensitive regular expression on footprint and padstack names |
| `detail` | `"summary"` \| `"full"` | No | `"summary"` | `"full"` adds each footprint's pads and drawings, capped |

## Response Schema

```typescript
interface FootprintQueryResult {
  pattern: string;
  footprints: Array<{
    name: string;
    padCount: number;
    padstacks: string[];
    components: string[];
    componentCount: number;
    pads?: Array<{ pin?: string; x: number; y: number; rotation?: number; padstack: string }>; // detail "full"
    drawings?: Record<string, Figure[]>;   // detail "full": layer name to lines, areas and texts
  }>;
  footprintCount: number;
  padstacks: Array<{
    name: string;
    drill?: number;                         // a round hole's diameter
    slot?: { width: number; height: number; rotation?: number };
    plated?: false;                         // an unplated hole
    pads: Record<string, Pad>;              // layer name to the pad on it
    footprints: string[];
    viaCount: number;
  }>;
  padstackCount: number;
  truncated?: true;
}

type Pad =
  | { shape: "circle"; width: number }
  | { shape: "rectangle" | "oval"; width: number; height: number }
  | { shape: "roundrect"; width: number; height: number; radius: number }
  | { shape: "polygon"; points: Point[] };  // each with an optional x, y and rotation offset
```

## Example

`^(R0402|VIA16D8)$` on `reComputer J401_V1.0.brd` (six of the footprint's 276 components shown):

```json
{
  "pattern": "^(R0402|VIA16D8)$",
  "footprints": [
    {
      "name": "R0402",
      "padCount": 2,
      "padstacks": ["0_5X0_5MM_REC"],
      "components": ["R285", "R284", "R283", "R282", "R233", "R281"],
      "componentCount": 276
    }
  ],
  "footprintCount": 1,
  "padstacks": [
    {
      "name": "VIA16D8",
      "drill": 203.2,
      "pads": {
        "TOP": { "shape": "circle", "width": 406.4 },
        "GND02": { "shape": "circle", "width": 406.4 },
        "LAY3": { "shape": "circle", "width": 406.4 },
        "LAY4": { "shape": "circle", "width": 406.4 },
        "PWR05": { "shape": "circle", "width": 406.4 },
        "BOTTOM": { "shape": "circle", "width": 406.4 }
      },
      "footprints": [],
      "viaCount": 1924
    }
  ],
  "padstackCount": 1,
  "truncated": true
}
```

## Notes

- An IPC-2581 `.xml` file is not read by this tool yet.
- A footprint placed on the bottom of the board is the same definition mirrored; [`query_board_component`](query_board_component.md) with `detail: "full"` gives a component's pads where they land.
