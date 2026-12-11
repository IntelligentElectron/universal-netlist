# list_board_components

List the components a board places, narrowed by reference designator, side and area.

## Description

Returns one page of the components in the board's [Universal Board](../schemas/universal-board.md) document, in natural reference designator order (`C2` before `C10`). Each component gives the document's own fields (`footprint`, `layer`, `x`, `y`, `rotation`) and two the tool computes: `padCount`, the number of its pads, and `bounds`, the box around its pads where it sits on the board. `bounds` covers each pad's copper shapes and its hole, and is absent for a component with no pad. `detail: "full"` adds the component's `properties` where the board states them.

The filters combine: a component is listed when it passes every filter given.

- `pattern` is a case-insensitive regular expression on reference designators.
- `side` is `top` or `bottom`. A component is on the bottom when it is mounted on the board's last copper layer, where its footprint is mirrored ([placement](../schemas/universal-board.md#components)), and on the top otherwise.
- `within` is a box. A component passes when its `bounds` overlap the box, edges included; a component with no pad passes when its placement point lies in the box.

`componentCount` is the number of components on the board, before any filter. `matchCount` is the true number that pass, and `layers` counts the matches mounted on each layer over all of them, not only this page. A filter that matches nothing answers `matchCount: 0` with an empty list. A board that places no component answers the same, with a note.

Positions are in micrometres. `rotation` is in degrees counterclockwise seen from the top of the board. Pins, nets and pads are left out; the agent looks up the parts it picks one by one.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board, as returned by `list_boards` |
| `pattern` | string | No | - | Case-insensitive regex on reference designators (e.g. `^C`, `^U13$`) |
| `side` | `"top"` \| `"bottom"` | No | - | Only components mounted on this side |
| `within` | string | No | - | `minX,minY,maxX,maxY` in micrometres: only components whose pads overlap this box |
| `detail` | `"summary"` \| `"full"` | No | `"summary"` | `"full"` adds each component's `properties` |
| `max_results` | number | No | 50 | Components a page holds at most; a larger value counts as 100 |
| `offset` | number | No | 0 | Index of the first component, from `nextOffset` |

An invalid regular expression, a malformed `within`, a `side` outside its two values and an unknown argument are refused with one sentence.

## Response Schema

```typescript
interface BoardComponentsResult {
  componentCount: number;            // every component on the board
  matchCount: number;                // the components that pass the filters
  layers: Record<string, number>;    // layer name to matches mounted on it, over every match
  components: Array<{
    refdes: string;
    footprint: string;
    layer: string;
    x: number;
    y: number;
    rotation: number;
    padCount: number;
    bounds?: { minX: number; minY: number; maxX: number; maxY: number };
    properties?: Record<string, string>;  // detail "full", where the board states them
  }>;
  nextOffset?: number;               // the offset of the next page, when there is one
  notes?: string[];                  // a board that places no component
}
```

With `detail: "full"`, a page also ends before it would pass 300 property values, and `nextOffset` continues from there. A component with more than that comes alone on its page.

## Example

The top-side capacitors of `reComputer J401_V1.0.brd` named `C10` to `C12`, in a 15 by 10 mm area, with `detail: "full"`:

```json
{
  "componentCount": 728,
  "matchCount": 3,
  "layers": { "TOP": 3 },
  "components": [
    { "refdes": "C10", "footprint": "C0402", "layer": "TOP", "x": -271580.356, "y": 234506.262, "rotation": 90, "padCount": 2,
      "bounds": { "minX": -271830.419, "minY": 233793.665, "maxX": -271330.293, "maxY": 235218.859 },
      "properties": { "DEVICE_TYPE": "CC_C0402_100NF", "VALUE": "100nF", "DEVICE_CLASS": "CC" } },
    { "refdes": "C11", "footprint": "C0402", "layer": "TOP", "x": -262581.644, "y": 234530.138, "rotation": 270, "padCount": 2,
      "bounds": { "minX": -262831.707, "minY": 233817.541, "maxX": -262331.581, "maxY": 235242.735 },
      "properties": { "DEVICE_TYPE": "CC_C0402_100NF", "VALUE": "100nF", "DEVICE_CLASS": "CC" } },
    { "refdes": "C12", "footprint": "AVX_C", "layer": "TOP", "x": -267058.14, "y": 234618.276, "rotation": 0, "padCount": 2,
      "bounds": { "minX": -270614.14, "minY": 233348.276, "maxX": -263502.14, "maxY": 235888.276 },
      "properties": { "DEVICE_TYPE": "CT_AVX_C_330UF", "VALUE": "330uF", "DEVICE_CLASS": "CT" } }
  ]
}
```

[`query_board_component`](query_board_component.md) gives one component's pins, nets and pads.
