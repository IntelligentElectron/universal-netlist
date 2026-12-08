# get_board_overview

Get an overview of a PCB design file (IPC-2581 XML, Allegro `.brd` or Altium `.PcbDoc`): metadata, layer stackup, outline, component/net counts, and section sizes.

## Description

Performs a single streaming pass over the IPC-2581 XML file to extract high-level design metadata. Use this as the first tool call when exploring an unfamiliar board file, since it reveals the layer count, component/net totals, and which sections are largest (useful for understanding file structure before drilling into specifics).

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to an IPC-2581 XML file, an Allegro `.brd` file (Allegro 16.0 to 25.1) or an Altium `.PcbDoc` file |

## Response Schema

```typescript
interface DesignOverview {
  fileName: string;
  fileSizeBytes: number;
  totalLines?: number;        // XML only
  units: string;              // Always "MICRON"
  ipc2581Revision?: string;   // e.g. "B", "C"
  allegroVersion?: string;    // .brd only, e.g. "17.2"
  altiumVersion?: string;     // .PcbDoc only, e.g. "Release 23.6"
  stepName?: string;          // e.g. "board"
  layers: LayerInfo[];
  componentCount: number;
  netCount: number;
  properties?: Record<string, string>; // .brd only: named design-level properties
  films?: Array<{ name: string; layers: string[] }>; // .brd only: artwork films and the CLASS/SUBCLASS layers each plots
  drawingLayers?: Array<{ name: string; itemCount: number }>; // .brd only: CLASS/SUBCLASS layers holding lines, shapes or text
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

## Example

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

## Notes

- Uses a single streaming pass, so performance scales linearly with file size
- Sections are sorted by `lineCount` descending, making it easy to see which parts dominate the file
- `componentCount` is derived from placement entries in the Component section (not BOM line items)
- `netCount` is the number of `PhyNet` entries
- `ipc2581Revision` and `stepName` may be absent if the file omits them
- For an Allegro `.brd`, `layers` lists the copper layers top to bottom (`layerFunction` is `PLANE` for a non-routable layer, else `CONDUCTOR`), `componentCount` counts components with a refdes, and `netCount` counts named nets; `totalLines`, `sections` and `ipc2581Revision` are absent. `allegroVersion` is the release that last saved the board. `drawingLayers` lists every layer that holds drawn items (silkscreen, assembly, place bounds, keepouts, copper shapes, notes) with their count, named `CLASS/SUBCLASS` as Allegro names them; [`get_board_layer`](get_board_layer.md) reads them
- `outline` comes from the IPC-2581 `<Profile>` (its `<Polygon>` and `<Cutout>`s), or for an Allegro `.brd` from the board geometry outline. An arc's point at `index` is reached along the arc from the point before it, as in `query_board_net` traces. The board edge can be open (`closed: false`) where a footprint draws part of it, such as an edge connector's notch; `width` and `height` still measure the drawn edge
- For an Altium `.PcbDoc`, `layers` lists the copper layers top to bottom under the names the board gives them (`layerFunction` is `PLANE` for an internal plane, else `CONDUCTOR`), `componentCount` counts the placed components and `netCount` the nets. `altiumVersion` is the release that last saved the board. `outline` is the board shape, relative to the board origin, the frame Altium's own outputs use; an arc of the shape whose ends do not lie on its two vertices is given as the straight span between them. `totalLines`, `sections` and `ipc2581Revision` are absent. The file must be a binary PcbDoc: an ASCII one is refused with a message that says so ([format specification](../altium-pcbdoc-format.md))
