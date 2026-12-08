# get_board_overview

Get an overview of a board: where the file comes from, the board's size, its component and net counts, its layers and its outline.

## Description

Use this first on a board. The result is read from the board's [Universal Board](../schemas/universal-board.md) document, so it has one shape for every board file type. Lengths are in micrometres.

- `layers` is the document's layer list in order: the physical stack from top to bottom first, then the other layers. Each layer adds `items`, the number of tracks, pours and drawings on it, a component's own drawings included. [`query_board_layer`](query_board_layer.md) reads what a layer holds. A `.PcbDoc` is read in part: its layers state no `items`, and `notes` says what the answer leaves out.
- `outline` lists the lines and areas on the layers of type `outline`, each with its `layer`. A board that draws its edge on two layers lists it twice. At most 50 figures and 1,000 points are returned; `outlineCount` is the true number of figures, and `truncated` marks a cut list.
- `size` is the box around the outline, arcs included. It is absent when the board draws no outline.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board file |

## Response Schema

```typescript
interface BoardOverview {
  origin: {                    // the document's metadata.origin
    type: "vendor";
    source: { vendor: string; fileType: string; formatVersion?: string };
  };
  size?: { width: number; height: number; minX: number; minY: number; maxX: number; maxY: number };
  componentCount: number;
  netCount: number;
  layers: Array<Layer & { items?: number }>;   // Layer: the schema's layer entry
  outline: Array<Figure & { layer: string }>; // Figure: a line or an area of the schema's drawings
  outlineCount: number;
  truncated?: true;
  notes?: string[];            // what the answer leaves out, when the file is read in part
}
```

A point is `[x, y]`, or `[x, y, cx, cy, "cw" | "ccw"]` for the end of an arc around `(cx, cy)` from the point before it.

## Example

The public board `reComputer J401_V1.0.brd` of the test fixtures (first three layers and the first outline figure shown):

```json
{
  "origin": { "type": "vendor", "source": { "vendor": "cadence", "fileType": ".brd", "formatVersion": "17.4" } },
  "size": { "width": 100000.054, "height": 78999.842, "minX": -319366.392, "minY": 216832.434, "maxX": -219366.338, "maxY": 295832.276 },
  "componentCount": 728,
  "netCount": 534,
  "layers": [
    { "name": "TOP", "type": "copper", "opposite": "BOTTOM", "thickness": 30.48, "material": "COPPER", "items": 2932 },
    { "name": "dielectric 1", "type": "dielectric", "thickness": 67.06, "material": "FR-4", "dielectricConstant": 4.5, "lossTangent": 0.035, "items": 0 },
    { "name": "GND02", "type": "copper", "opposite": "PWR05", "thickness": 30.48, "material": "COPPER", "items": 192 }
  ],
  "outline": [
    {
      "points": [
        [-219366.338, 295232.328],
        [-219966.286, 295832.276, -219966.286, 295232.328, "ccw"],
        [-318766.444, 295832.276],
        [-319366.392, 295232.328, -318766.444, 295232.328, "ccw"],
        [-319366.392, 217432.382],
        [-318766.444, 216832.434, -318766.444, 217432.382, "ccw"],
        [-219966.286, 216832.434],
        [-219366.338, 217432.382, -219966.286, 217432.382, "ccw"]
      ],
      "layer": "BOARD_GEOMETRY/OUTLINE"
    }
  ],
  "outlineCount": 8
}
```

## Notes

- An Altium `.PcbDoc` answers this tool with its copper layers, its counts and its board shape; the other board tools answer that their part of the file is not yet read. The file must be a binary PcbDoc: an ASCII one is refused with a message that says so ([format specification](../altium-pcbdoc-format.md)).

## IPC-2581 files

An IPC-2581 `.xml` file is answered from its XML, in the shape below.

### Response Schema

```typescript
interface DesignOverview {
  fileName: string;
  fileSizeBytes: number;
  totalLines?: number;        // XML only
  units: string;              // Always "MICRON"
  ipc2581Revision?: string;   // e.g. "B", "C"
  stepName?: string;          // e.g. "board"
  layers: LayerInfo[];
  componentCount: number;
  netCount: number;
  outline?: BoardOutline;     // absent when the file has no outline
  sections?: SectionInfo[];   // XML only; sorted by lineCount descending
}

interface BoardOutline {
  width: number;              // extent of the board edge, arcs included
  height: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  contours: OutlineContour[]; // the board edge first, then other closed shapes (cutouts, panel rails)
}

interface OutlineContour {
  points: [number, number][]; // closed contours repeat their first point last
  arcs?: { index: number; centerX: number; centerY: number; clockwise: boolean }[];
  closed?: false;             // the drawing leaves a gap in this contour
}

interface LayerInfo {
  name: string;
  side?: string;              // e.g. "TOP", "BOTTOM", "INTERNAL"
  layerFunction?: string;     // e.g. "SIGNAL", "POWER_GROUND", "SOLDERMASK"
}

interface SectionInfo {
  name: string;
  lineCount: number;
}
```

### Example

**Call:**
```json
{
  "tool": "get_board_overview",
  "arguments": {
    "board": "/designs/motherboard_ipc2581.xml"
  }
}
```

**Response:**
```json
{
  "fileName": "motherboard_ipc2581.xml",
  "fileSizeBytes": 14523680,
  "totalLines": 312450,
  "units": "MICRON",
  "ipc2581Revision": "C",
  "stepName": "board",
  "layers": [
    { "name": "TOP", "side": "TOP", "layerFunction": "SIGNAL" },
    { "name": "GND", "side": "INTERNAL", "layerFunction": "POWER_GROUND" },
    { "name": "PWR", "side": "INTERNAL", "layerFunction": "POWER_GROUND" },
    { "name": "SIG1", "side": "INTERNAL", "layerFunction": "SIGNAL" },
    { "name": "SIG2", "side": "INTERNAL", "layerFunction": "SIGNAL" },
    { "name": "BOTTOM", "side": "BOTTOM", "layerFunction": "SIGNAL" }
  ],
  "componentCount": 847,
  "netCount": 1523,
  "sections": [
    { "name": "LayerFeature", "lineCount": 198340 },
    { "name": "Content", "lineCount": 52100 },
    { "name": "Ecad", "lineCount": 31200 },
    { "name": "Component", "lineCount": 18450 },
    { "name": "PhyNetGroup", "lineCount": 8920 },
    { "name": "Bom", "lineCount": 2340 },
    { "name": "LogisticHeader", "lineCount": 85 }
  ]
}
```

**Error (file not found):**
```json
{
  "error": "File not found: '/designs/missing.xml'"
}
```

### Notes

- Uses a single streaming pass, so performance scales linearly with file size
- Sections are sorted by `lineCount` descending, making it easy to see which parts dominate the file
- `componentCount` is derived from placement entries in the Component section (not BOM line items)
- `netCount` is the number of `PhyNet` entries
- `ipc2581Revision` and `stepName` may be absent if the file omits them
- `outline` comes from the IPC-2581 `<Profile>` (its `<Polygon>` and `<Cutout>`s). An arc's point at `index` is reached along the arc from the point before it, as in `query_board_net` traces. The board edge can be open (`closed: false`) where a footprint draws part of it, such as an edge connector's notch; `width` and `height` still measure the drawn edge
