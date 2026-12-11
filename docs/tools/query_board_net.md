# query_board_net

Look up the nets of a board by a regular expression on their names.

## Description

Each matching net gives its pins by component, its properties, and its copper on each layer it uses, in the board's layer order: the number of tracks, their length and widths, and the number of pours and their area. Then its vias by padstack, and the length of all its tracks. The numbers are computed from the board's [Universal Board](../schemas/universal-board.md) document. Lengths are in micrometres and include arcs; `pourAreaMm2` is in mm² with voids taken out.

`detail: "full"` adds `copper`, the net's entry in the document: its tracks, vias and pours with their points. `matches` is one page of the nets, in the document's order: `max_results` of them from `offset`. `matchCount` is the true number, a note in `notes` says which the page shows, and `nextOffset` is the `offset` of the next page. One answer holds at most 1,000 copper points and 200 vias over all its nets; a page ends before a net that does not fit, so it can hold fewer nets than `max_results`, and `nextOffset` starts at that net. A net too large for any page comes first on its page, cut: `truncated` on it marks the cut, and the counts beside it stay the true ones. The cut keeps whole tracks, then whole pours, and stops at the first that does not fit; [`query_board_layer`](query_board_layer.md) pages through everything on a layer. A board that defines no net answers `matchCount` 0 and a note that says so, whatever the pattern.

An item with more points than one answer holds comes without its `points` and `voids`. It keeps its other keys and adds `pointCount`, `bounds`, `areaMm2` when it is closed (a pour or an area, voids taken out) and `truncated: true`, and the list goes on after it. Its full geometry is in the board's `*.board.json` export.

A pattern that matches every net of the board, such as `.`, lists them all, a page at a time.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board, as returned by `list_boards` |
| `pattern` | string | Yes | - | Regular expression on net names, case-insensitive (e.g. `^DDR_D0$`, `CLK`) |
| `detail` | `"summary"` \| `"full"` | No | `"summary"` | `"full"` adds the net's copper with its points, capped |
| `max_results` | number | No | 50 | How many nets one page holds; a larger value counts as 100 |
| `offset` | number | No | 0 | Index of the first of them, from `nextOffset` |

## Response Schema

```typescript
interface BoardNetsResult {
  pattern: string;
  matchCount: number;                     // nets the pattern matches
  notes?: string[];                       // which entries the page shows
  nextOffset?: number;                   // the offset of the next page, when there is one
  matches: Array<{
    net: string;
    pins: Record<string, string[]>;       // refdes to pins
    pinCount: number;
    properties?: Record<string, string>;  // named as the file names them
    copperByLayer: Array<{
      layer: string;
      trackCount: number;
      trackLength: number;                // micrometres
      trackWidths: number[];
      pourCount: number;
      pourAreaMm2: number;
    }>;
    viaCount: number;
    viasByPadstack: Array<{ padstack: string; count: number }>;
    totalLength: number;                  // micrometres, every track of the net
    copper?: {                            // detail "full"
      tracks?: Array<{ layer: string; width: number; points: Point[] }>;
      vias?: Array<{ x: number; y: number; padstack: string }>;
      pours?: Array<{ layer: string; points: Point[]; voids?: Point[][] }>;
    };                                    // a track or pour too large for an answer: see above
    truncated?: true;                     // the answer's budget ran out inside this net
  }>;
}
```

A `Point` is `[x, y]`, or `[x, y, cx, cy, "cw" | "ccw"]` for the end of an arc around `(cx, cy)` from the point before it.

## Example

`^POE_VC1$` on `reComputer J401_V1.0.brd`, with `detail: "full"`:

```json
{
  "pattern": "^POE_VC1$",
  "matchCount": 1,
  "matches": [
    {
      "net": "POE_VC1",
      "pins": { "J8": ["1"], "J6": ["11"] },
      "pinCount": 2,
      "copperByLayer": [
        { "layer": "LAY3", "trackCount": 1, "trackLength": 11730.887805, "trackWidths": [304.8], "pourCount": 0, "pourAreaMm2": 0 }
      ],
      "viaCount": 0,
      "viasByPadstack": [],
      "totalLength": 11730.887805,
      "copper": {
        "tracks": [
          {
            "layer": "LAY3",
            "width": 304.8,
            "points": [[-248131.33, 229912.418], [-247151.906, 229912.418], [-245618, 231446.324], [-245618, 233070.4], [-244348, 234340.4], [-244348, 235500.672], [-242416.33, 237432.342], [-242416.33, 238702.342]]
          }
        ]
      }
    }
  ]
}
```

## Notes

- An IPC-2581 `.xml` file written by Cadence Allegro gives each pin on no net a net of its own, named `Unused_` and a number. They are nets of the file, and they are listed: [how an IPC-2581 file is read](../ipc2581-format.md).
