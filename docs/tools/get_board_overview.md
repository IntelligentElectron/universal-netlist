# get_board_overview

Get an overview of a board: where the file comes from, the board's size, its component and net counts, its layers and its outline.

## Description

Use this first on a board. The result is read from the board's [Universal Board](../schemas/universal-board.md) document, so it has one shape for every board file type. Lengths are in micrometres.

- `layers` is the document's layer list in order: the physical stack from top to bottom first, then the other layers. Each layer adds `items`, the number of tracks, pours and drawings on it, a component's own drawings included. [`query_board_layer`](query_board_layer.md) reads what a layer holds. A copper layer with `unconnectedPads: false` still lists every pad, and the mark tells a renderer which are not drawn ([the test](../schemas/universal-board.md#layers)). A `.PcbDoc` is read in part: its layers state no `items`, and `notes` says what the answer leaves out.
- `outline` lists the lines and areas on the layers of type `outline`, each with its `layer`. A board that draws its edge on two layers lists it twice. At most 50 figures and 1,000 points are returned; `outlineCount` is the true number of figures, and `truncated` marks a cut list.
- `size` is the box around the outline, arcs included. It is absent when the board draws no outline.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board, as returned by `list_boards` |

## Response Schema

```typescript
interface BoardOverview {
  origin: {                    // the document's metadata.origin
    type: "vendor";
    source: { vendor: string; fileType?: string; formatVersion?: string; producer?: string };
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
      "layer": "BOARD GEOMETRY/OUTLINE"
    }
  ],
  "outlineCount": 8
}
```

## Notes

- A KiCad `.kicad_pcb` states its layers and stackup, outline, components, footprints, padstacks, nets, copper, drawings, dimensions and texts, mask and paste openings, and its rules. `notes` counts what the board holds that the document does not state, such as text boxes, tables, dashed lines stated as solid and zones saved unfilled. Boards of KiCad 4 to 10 are read ([how a KiCad board is read](../kicad-pcb-format.md)).
- An IPC-2581 `.xml` file states `ipc-2581` as its `vendor` and the revision letter of the standard as its `formatVersion`. Its outline is the file's `Profile`, on a layer of type `outline` named `outline`: [how an IPC-2581 file is read](../ipc2581-format.md).
- An Altium `.PcbDoc` states its layers and stackup, outline, components, footprints, padstacks, nets, copper, drawings, texts, mask and paste openings, and its net classes, differential pairs and track width, clearance, differential pair, length and matched length rules. `notes` says which of its rules are not read and counts what the document could not state. The file must be a binary PcbDoc: an ASCII one is refused with a message that says so ([format specification](../altium-pcbdoc-format.md)).
