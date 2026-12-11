# query_board_layer

List what is on the layers of a board whose name matches a regular expression.

## Description

A layer holds copper (the tracks and pours of each net) and drawings (lines, areas and texts): silkscreen, assembly, keepouts, the outline. The tool reads both from the board's [Universal Board](../schemas/universal-board.md) document, and puts each component's own footprint drawings where the component is placed. Lengths are in micrometres.

The summary gives, for each matching layer that holds something, its type, the count of each kind of item and the `bounds` of what was counted. `detail: "full"` adds the items, in the document's order, each with its `layer` and `kind`; a track or a pour has its `net`, a drawing that belongs to a component has its `refdes`. The items are paged: `max_results` of them from `offset`, and at most 1,000 points a page, so a page can hold fewer items than asked for. `itemCount` is the true number, a note in `notes` says which items the page shows, and `nextOffset` is the `offset` of the next page; following it reaches every item once.

An item with more points than one answer holds comes without its `points` and `voids`. It keeps its other keys and adds `pointCount`, `bounds`, `areaMm2` when it is closed (a pour or an area, voids taken out) and `truncated: true`, and the list goes on after it. Its full geometry is in the board's `*.board.json` export.

`refdes` keeps only the drawings of one component's footprint. `within` keeps only the items whose bounds overlap a box.

A matched layer that holds nothing, such as a mask or a dielectric, is left out of `layers`; when nothing on any matched layer is counted, the matched layers are answered with every count 0 and `itemCount` 0. A board that defines no layer answers an empty `layers`, `itemCount` 0 and a note that says so, whatever the pattern. On a board that has layers, a pattern that names none of them is refused, and so is a `refdes` or a `within` with nothing on the matching layers.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board, as returned by `list_boards` |
| `pattern` | string | Yes | - | Case-insensitive regular expression on layer names |
| `refdes` | string | No | - | Only the drawings of this component's footprint (exact reference designator) |
| `within` | string | No | - | Only items overlapping this box: `minX,minY,maxX,maxY` in micrometres |
| `detail` | `"summary"` \| `"full"` | No | `"summary"` | `"full"` adds one page of the items |
| `max_results` | number | No | 50 | How many items one page holds; a larger value counts as 100 |
| `offset` | number | No | 0 | Index of the first of them, from `nextOffset` |

[`get_board_overview`](get_board_overview.md) lists a board's layers and how many items each holds.

## Response Schema

```typescript
interface LayerQueryResult {
  layers: Array<{
    name: string;
    type: string;
    counts: { tracks: number; pours: number; lines: number; areas: number; texts: number };
    bounds?: { minX: number; minY: number; maxX: number; maxY: number }; // a text counts by its anchor
  }>;
  itemCount: number;
  items?: LayerItem[];   // detail "full": one page
  notes?: string[];      // which items the page shows
  nextOffset?: number;  // the offset of the next page, when there is one
}

type LayerItem = { layer: string } & (
  | { kind: "track"; net: string; width: number; points: Point[] }
  | { kind: "pour"; net: string; points: Point[]; voids?: Point[][] }
  | { kind: "line"; points: Point[]; width: number; refdes?: string }
  | { kind: "area"; points: Point[]; voids?: Point[][]; refdes?: string }
  | { kind: "text"; text: string; x: number; y: number; refdes?: string } // with the text's size and rotation where stated
);
```

A track or pour under the net name `""` is copper on no net.

## Example

`PACKAGE KEEPOUT/TOP` on the public board `BeagleBone Black_PCB_RevC_No Logo_210401.brd`:

```json
{
  "layers": [
    {
      "name": "PACKAGE KEEPOUT/TOP",
      "type": "drawing",
      "counts": { "tracks": 0, "pours": 0, "lines": 0, "areas": 4, "texts": 0 },
      "bounds": { "minX": 10795, "minY": -634.972027, "maxX": 84455.000001, "maxY": 55245 }
    }
  ],
  "itemCount": 4
}
```

## Notes

- A layer is named as the board's document names it; a layer the file keeps in a group is named `GROUP/LAYER`.
- A component's reference text is a drawing of the board, so `refdes` does not select it; `within` does.
