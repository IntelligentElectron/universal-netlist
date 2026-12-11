# render_page

Render one schematic page of a Cadence `.DSN`, KiCad or Altium design as a PNG image.

## Description

Draws the page from the design file itself: symbols placed with their rotation and mirror, pins with their numbers and (on parts with four or more pins) their names, property text such as reference designators and values, wires and buses, junction dots, net labels, hierarchical ports and blocks, power and ground symbols, off-page connectors, free text and shapes, and the title block. No Capture installation is needed.

A KiCad page is drawn from its `.kicad_sch` file and the symbols embedded in it: shapes, pins with their names and numbers as the symbol shows them and with their graphic (inverted bubble, clock wedge, active-low marker, non-logic cross) at the project's pin symbol size, visible fields such as reference (with the unit letter on multi-unit parts) and value, wires, buses, bus entries, junctions, no-connect flags, local, global and hierarchical labels with their fields and intersheet references, net class flags and directive labels with their fields, rule areas, sheet symbols with their pins, text, text boxes broken into lines as KiCad breaks them, tables, and images. Text variables such as `${TITLE}` or `${VALUE}` show their values. The page carries its drawing sheet: the frame with its zone ticks, numbers and letters, and the title block with the page's title, date, revision, company, comments, file, sheet path and page number, from the drawing sheet the project names or KiCad's default. Everything is clipped to the sheet, as KiCad plots it. No KiCad installation is needed.

An Altium page is drawn from its `.SchDoc` records: the drawn part of each component (shapes, pins with their names and designators as the pin shows them, their inversion dots, clock wedges and not-logic crosses, visible designator with its part letter and parameters), wires, buses, bus entries, junctions, no-ERC markers, net labels, power ports, ports, sheet symbols with their entries, signal harnesses (connectors, entries, types and harness lines), directives and blankets, free text, text frames and notes with their text wrapped inside the frame, the images the file embeds, and the sheet template's graphics. A text written `=<name>` shows the value of that component, sheet or project parameter, or the document's name; one Altium fills in only when printing (the date, the time, the file's full path, the variant) is left out. Colours come from the file. Text is drawn in one sans face, so Courier and Times text runs wider or narrower than Altium prints it, and a frame's lines may break at other words than on Altium's print. An image the sheet only links to, and the IEEE symbols other than the buffer triangle, are not drawn. No Altium installation is needed.

Pass `focus` to crop to one part (a refdes) or to everything on one net, with a margin. Over MCP the image comes back as image content, followed by a short JSON result; on the command line the PNG is written to a file.

Pages are read from Cadence OrCAD `.DSN` schematics, KiCad designs and Altium projects or sheets.

The page is the drawing as saved, the same in every design variant, so the tool takes no `design_variant`.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `schematic` | string | Yes | - | Path to the schematic design, as returned by `list_schematics` |
| `page` | string | Yes | - | The page as `list_pages` names it |
| `focus` | string | No | - | A refdes or net name on the page: crop to that part, or to everything on that net. Omit for the whole page |
| `output` | string | No | `<page>.png` | Command line only: the PNG path to write |

## Response

Over MCP: an `image/png` content item, then:

```json
{
  "design": "/designs/board/BOARD.DSN",
  "page": "P1: PI",
  "focus": "Q1",
  "width": 1000,
  "height": 903
}
```

On the command line the same fields, plus `output`, the absolute path of the written PNG.

A whole page renders at about 180 pixels per inch of sheet width; a crop at 1,000 to 2,400 pixels wide. An image is scaled down until neither side is more than 8,000 pixels, the largest image a model accepts, and `width` and `height` state the size it has.

**Error (nothing to focus on):**
```json
{ "error": "'NOPE' is neither a part nor a net on page 'P1: PI'. Use query_page to see what the page holds." }
```

## Notes

- Colours are a plain scheme (black symbols and text, blue wires): the colour indexes stored in the file have no verified meaning.
- Text uses Liberation Sans, which has Arial's metrics, Capture's default face.
- Bitmaps and embedded OLE objects are not drawn.
