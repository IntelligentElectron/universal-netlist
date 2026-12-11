# render_board

Render a board, or the area around the parts and nets you name, as a PNG image.

## Description

Draws the board from its file alone, the same way for every board format the server reads (Allegro, Altium, KiCad, IPC-2581, ODB++ and Universal Board). From back to front:

1. The board outline, with its cutouts.
2. Copper, one layer at a time from the far side to the near one: pours (faint), tracks with the caps the file states, then the pads and vias that have a pad on the layer. A layer the file draws in the negative is drawn as the copper it leaves: the outline, less what the layer draws, less each hole's antipad or thermal. A layer that leaves out unconnected pads is drawn without them.
3. Drill holes and slots.
4. The silkscreen lines and areas of the viewed side. Silkscreen texts are left out: the labels stand for them.
5. Labels, upright and never mirrored: each part's reference designator at the centre of its pads, sized to the part, left out where it would be too small to read (except on a focused part), and the pin numbers on a focused part's pads where they fit.

The top copper layer is red, the bottom one blue and inner layers take colours from a fixed list in stackup order.

With `focus`, the picture is cropped to the focused parts' pads and the focused nets' pads and copper, with a 2 mm margin. Focused parts' pads are yellow. When the focus holds a net, that net's copper stays bright and every other net's copper is dimmed.

`side` is the side the board is seen from. The bottom is drawn as seen from below, mirrored left to right. Omitted, it is the side most focused parts are mounted on, and the top when there is no focus or a tie. Focused parts mounted on the other side are drawn faded and listed in `otherSide`.

`layers` names the copper layers to draw, by the names `get_board_stackup` gives. Omitted, the outer copper layer of the viewed side is drawn in full and the opposite outer layer faded.

Over MCP the image comes back as image content, followed by a short JSON result; on the command line the PNG is written to a file.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board, as returned by `list_boards` |
| `focus` | string[] | No | - | Reference designators and net names. A name is first a reference designator, then a net name, both exact |
| `side` | `top` or `bottom` | No | see above | The side the board is seen from |
| `layers` | string[] | No | see above | The copper layers to draw |
| `output` | string | No | `<board name>.png` | Command line only: the PNG path to write |

## Response

Over MCP: an `image/png` content item, then:

```json
{
  "board": "/designs/board.kicad_pcb",
  "focus": ["U2", "SYS_5V"],
  "side": "top",
  "layers": ["F.Cu", "B.Cu"],
  "area": { "minX": 4858, "minY": -730, "maxX": 86137.5, "maxY": 49307.5 },
  "micrometresPerPixel": 50.8,
  "width": 1600,
  "height": 985
}
```

`area` is the rectangle the picture shows, in micrometres, in board coordinates (y up). A pixel at column `i` and row `j` is at `x = minX + (i + 0.5) × micrometresPerPixel` on the top side (`maxX − …` on the bottom side) and `y = maxY − (j + 0.5) × micrometresPerPixel`. `otherSide` lists the focused parts mounted on the side not drawn, when there are any.

On the command line the same fields, plus `output`, the absolute path of the written PNG.

A focused picture's longest side is 1,600 pixels, a whole board's 2,400. A track thinner than one pixel is drawn one pixel wide.

**Errors:**
```json
{ "error": "'X1', 'N9' are neither components nor nets of this board." }
```
```json
{ "error": "'L9' is not a copper layer of this board; its copper layers are 'TOP', 'GND', 'BOTTOM'." }
```
```json
{ "error": "This board has nothing to draw: no outline, no components and no copper." }
```

## Notes

- Soldermask, paste and drawing layers, dimensions, rules and the ratsnest are not drawn.
- Text uses Liberation Sans.
