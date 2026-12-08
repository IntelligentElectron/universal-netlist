# query_board_net

Look up the nets of a board by a regular expression on their names.

## Description

Each matching net gives its pins by component, its properties, and its copper on each layer it uses, in the board's layer order: the number of tracks, their length and widths, and the number of pours and their area. Then its vias by padstack, and the length of all its tracks. The numbers are computed from the board's [Universal Board](../schemas/universal-board.md) document. Lengths are in micrometres and include arcs; `pourAreaMm2` is in mm² with voids taken out.

`detail: "full"` adds `copper`, the net's entry in the document: its tracks, vias and pours with their points. `matches` is one page of the nets, in the document's order: `max_results` of them from `offset`. `matchCount` is the true number, a note in `notes` says which the page shows, and `next_offset` is the `offset` of the next page. One answer holds at most 1,000 copper points and 200 vias over all its nets; a page ends before a net that does not fit, so it can hold fewer nets than `max_results`, and `next_offset` starts at that net. A net too large for any page comes first on its page, cut: `truncated` on it marks the cut, and the counts beside it stay the true ones. The cut keeps whole tracks, then whole pours, and stops at the first that does not fit; [`query_board_layer`](query_board_layer.md) pages through everything on a layer.

An item with more points than one answer holds comes without its `points` and `voids`. It keeps its other keys and adds `pointCount`, `bounds`, `areaMm2` when it is closed (a pour or an area, voids taken out) and `truncated: true`, and the list goes on after it. Its full geometry is in the board's `*.board.json` export.

A pattern that matches every net of the board is refused.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board file |
| `pattern` | string | Yes | - | Regular expression on net names, case-insensitive (e.g. `^DDR_D0$`, `CLK`) |
| `detail` | `"summary"` \| `"full"` | No | `"summary"` | `"full"` adds the net's copper with its points, capped |
| `max_results` | number | No | 50 | How many nets one page holds |
| `offset` | number | No | 0 | Index of the first of them, from `next_offset` |

## Response Schema

```typescript
interface BoardNetsResult {
  pattern: string;
  matchCount: number;                     // nets the pattern matches
  notes?: string[];                       // which entries the page shows
  next_offset?: number;                   // the offset of the next page, when there is one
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

## IPC-2581 files

An IPC-2581 `.xml` file is answered from its XML, in the shape below. `max_results` and `offset` do not apply to it.

### Response Schema

```typescript
interface QueryNetsResult {
  pattern: string;
  units: string; // Always "MICRON"
  matches: QueryNetResult[];
}

interface QueryNetResult {
  netName: string;
  pinCount: number;                  // total connected pins (independent of any pins-map cap)
  pins: Record<string, string[]>;  // { refdes: [pin, ...] }
  routing?: NetRouteInfo[];          // omitted when empty
  viaCounts?: ViaCount[];            // compact rollup, returned by default; omitted when no vias
  viaDrills?: ViaDrill[];            // detail="full" only
  viaColumns?: ["x", "y", "drillIndex"]; // detail="full" only
  viaRows?: ViaRow[];                // detail="full" only (capped)
  totalSegments?: number;            // omitted when 0
  totalVias?: number;                // omitted when 0
  totalTraceLength?: number;         // omitted when 0
  layersUsed: string[];
  truncated?: boolean;               // true when a detail array or the pins map was capped
}

interface NetRouteInfo {
  layerName: string;
  traceWidths: number[]; // Unique widths in microns; empty for shape/plane-routed (poured) copper
  segmentCount: number;  // Number of conductor-bearing <Set> elements on the layer (centerline traces and/or poured shapes); a Set with multiple shapes counts once
  traceLength: number;   // microns; 0 for poured copper, which has no centerline length
}

interface ViaCount {
  diameter: number;
  layer: string;
  count: number;
}

interface ViaDrill {
  diameter: number;
  layer: string;
}

type ViaRow = [x: number, y: number, drillIndex: number];
```

### Examples

**Query a signal net:**

Call:
```json
{
  "tool": "query_board_net",
  "arguments": {
    "board": "/designs/motherboard_ipc2581.xml",
    "pattern": "^DDR_D0$"
  }
}
```

Response:
```json
{
  "pattern": "^DDR_D0$",
  "units": "MICRON",
  "matches": [
    {
      "netName": "DDR_D0",
      "pinCount": 2,
      "pins": {
        "U1": ["A5"],
        "U8": ["D3"]
      },
      "routing": [
        {
          "layerName": "SIG1",
          "traceWidths": [100],
          "segmentCount": 12,
          "traceLength": 18400
        }
      ],
      "totalSegments": 12,
      "totalTraceLength": 18400,
      "layersUsed": ["SIG1"]
    }
  ]
}
```

**Query a power net:**

Response:
```json
{
  "pattern": "^VCC_3V3$",
  "units": "MICRON",
  "matches": [
    {
      "netName": "VCC_3V3",
      "pinCount": 6,
      "pins": {
        "C1": ["1"],
        "C2": ["1"],
        "C3": ["1"],
        "L1": ["2"],
        "U1": ["B2", "C7"]
      },
      "routing": [
        {
          "layerName": "PWR",
          "traceWidths": [500],
          "segmentCount": 45,
          "traceLength": 92000
        },
        {
          "layerName": "TOP",
          "traceWidths": [200, 300],
          "segmentCount": 28,
          "traceLength": 41500
        }
      ],
      "viaCounts": [
        { "diameter": 300, "layer": "TOP", "count": 2 }
      ],
      "totalSegments": 73,
      "totalVias": 2,
      "totalTraceLength": 133500,
      "layersUsed": ["PWR", "TOP"]
    }
  ]
}
```

**Query a power net with raw via coordinates (`detail="full"`):**

Response (`viaColumns`/`viaRows` now present; each `viaRows` entry's `drillIndex` references `viaCounts` by position):
```json
{
  "pattern": "^VCC_3V3$",
  "units": "MICRON",
  "matches": [
    {
      "netName": "VCC_3V3",
      "pinCount": 6,
      "pins": { "C1": ["1"], "U1": ["B2", "C7"] },
      "viaCounts": [{ "diameter": 300, "layer": "TOP", "count": 2 }],
      "viaColumns": ["x", "y", "drillIndex"],
      "viaRows": [
        [12000, 34000, 0],
        [12500, 34000, 0]
      ],
      "totalVias": 2,
      "layersUsed": ["PWR", "TOP"]
    }
  ]
}
```

**No match:**
```json
{
  "pattern": "^MISSING_NET$",
  "units": "MICRON",
  "matches": []
}
```

**Error (pattern matches all nets):**
```json
{
  "error": "Pattern '.*' matches all 307 physical nets. Use a more specific pattern, or use get_board_overview for net counts and discovery."
}
```

**Error (invalid regex):**
```json
{
  "error": "Invalid regex pattern: '^VCC[+'"
}
```

### Notes

- Returns all matching nets, sorted by net name
- Uses three passes: (1) match nets and collect LogicalNet/PhyNet data, (2) build a LineDesc dictionary, (3) collect routing and vias from LayerFeature sections
- Reference layers (`REF-route`, `REF-both`) are skipped to avoid counting template geometry
- `traceWidths` contains unique widths found on each layer (not one entry per segment)
- Routing is parsed from `<Polyline>` and `<Line>` centerline conductors and from poured copper shapes (`<Contour>`/`<Polygon>`) found in conductor-layer `<LayerFeature>`/`<Set>` geometry. Centerline conductors contribute trace widths and lengths; poured shapes contribute only layer presence and a segment count (no centerline width or length), so a net poured as filled copper still reports as routed
- Routing requires the IPC-2581 export to actually contain conductor geometry. Some Cadence Allegro exports omit conductor/etch (cline) features and write only drill `<LayerFeature>` sections; on those files routing is empty for every net, and only pins, vias, and `layersUsed` populate (the latter from `<PhyNetPoint>` layer refs). The fix is to re-export with conductor features enabled
- `<PhyNetPoint>` (the elements that define pin/anchor positions) is an unordered connection-point set with no edges or width reference, so it is deliberately not used to synthesize segment counts, lengths, or widths
- Vias are collected from `Hole` elements with `platingStatus="VIA"`. By default they are summarized as `viaCounts` (count per unique drill type + layer). With `detail="full"`, `viaRows` carry per-via coordinates and each row's `drillIndex` references `viaCounts` by position; the raw `viaRows` array is capped to 300 rows (with `truncated: true`) to keep responses token-bounded. When the cap applies, rows are sampled proportionally across drill spans so the truncated array spans every via type rather than just the first span in the file
- On extreme-fanout nets the connected-pin list is capped (to at most a fixed number of pins) before being grouped into the `pins` map, setting `truncated: true`; `pinCount` always reports the true total connected-pin count
- All physical values are normalized to microns
- `layersUsed` merges layers from PhyNet points and routing geometry
- Routing within each match is sorted by layer name
