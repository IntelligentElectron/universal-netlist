# query_board_distance

Measure between two things on a board: centre to centre, copper edge to copper edge, hole to hole, hole to copper, body to body, and the routed length between two pins.

## Description

`from` and `to` each name one thing. One call answers with every distance that exists between the two, in micrometres, rounded to 0.1. The tool measures and does not judge: the value a gap must meet is in the board's rules.

A thing is written in one of these forms:

| Form         | Example         | What it names                                                                                                                                                                                      |
| ------------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A point      | `12500,8300`    | The point, in board coordinates (y up). It counts on every layer                                                                                                                                   |
| A pin        | `U13.A3`        | Every pad of that pin, with its hole                                                                                                                                                               |
| A component  | `U13`           | All its pads, their holes, and the copper its footprint draws                                                                                                                                      |
| A net        | `DDR_CLK_P`     | All its tracks, vias, pads and pours                                                                                                                                                               |
| `at` a point | `at 12500,8300` | The one copper object at the point: a via, else a pad, a track, drawn copper, a pour, and the plane of a negative layer where nothing else is there. With `copper_layer`, the object on that layer |
| `outline`    | `outline`       | The board edge, cutouts included. It counts on every layer                                                                                                                                         |

Any other text is read as a pin, then as a component, then as a net, each by its exact name. A pin is a reference designator, a dot and a pin name; where both contain dots, every split is tried.

The answer holds each distance that exists for the pair:

- `center`: between the two centres, with its `dx` and `dy` from `from` to `to`. A point, a pin with one pad, a component and a via have a centre.
- `copper`: the smallest gap between copper edges on a layer both have copper on, with the layer, the two nearest points, and what each end is (`pad U2.47, roundrect 200 x 875`). `copperByLayer` lists the gap on each such layer when there are several, nearest first. With `copper_layer`, that layer only.
- `projected`: the gap with all copper layers laid on one plane. It is the only copper figure for two things on opposite sides.
- `hole`: hole wall to hole wall.
- `holeToCopper`: from a hole of one to copper of the other, on a layer the hole passes through.
- `body`: with `body_layer`, the gap between what each component draws on that layer, such as its courtyard. Lines that close into a loop count as the area they enclose. A thing with nothing on the layer is measured from its copper, and its `What` says so.
- `routed`: between two pins or vias of one net, the length of the shortest path along track centre lines, its length on each layer, and `viaCount`, the vias where the path changes layer. `{ "throughPour": true }` where the two are joined only through a pour, which has no one length. `{ "connected": false }` where the net's copper does not join them.

`overlap: true` marks a gap of 0: the two touch, cross, or one lies inside the other. `fromPoint` and `toPoint` are then one shared point.

What is measured as copper:

- A pad is the figure its padstack has on each layer. A part on the bottom is mirrored.
- A track is its centre line grown by half its width, with the end caps the file states.
- A pour is its area less its voids. A zone that a file stores as a fill plus an outline drawn with a pen is both together.
- On a layer the file draws in the negative, copper is what the layer leaves: the plane, less what the layer draws, less each hole's antipad or thermal.
- On a layer that leaves out unconnected pads, a pad with nothing joined to it on that layer is left out.
- An arc is measured within 0.1 µm of its true curve.

## Input Parameters

| Parameter      | Type   | Required | Default            | Description                                                                  |
| -------------- | ------ | -------- | ------------------ | ---------------------------------------------------------------------------- |
| `board`        | string | Yes      | -                  | Path to the board, as returned by `list_boards`                              |
| `from`         | string | Yes      | -                  | The first thing, in one of the forms above                                   |
| `to`           | string | Yes      | -                  | The second thing                                                             |
| `copper_layer` | string | No       | every copper layer | Each thing is its copper on this layer only; `at x,y` finds the object on it |
| `body_layer`   | string | No       | -                  | A drawing layer that holds component bodies: adds `body`                     |

## Response

```json
{
  "board": "/designs/Easyduino_RP2040.kicad_pcb",
  "from": {
    "kind": "pin",
    "name": "U2.47",
    "net": "/USB_R_DP",
    "layers": ["F.Cu"],
    "center": [145590, -99762.5],
    "padstack": "padstack 3"
  },
  "to": {
    "kind": "pin",
    "name": "R4.2",
    "net": "/USB_R_DP",
    "layers": ["F.Cu"],
    "center": [145300, -95710],
    "padstack": "padstack 13"
  },
  "center": { "distance": 4062.9, "dx": -290, "dy": 4052.5 },
  "copper": {
    "gap": 3345.4,
    "layer": "F.Cu",
    "fromPoint": [145539.2, -99325],
    "toPoint": [145487.1, -95980],
    "fromWhat": "pad U2.47, roundrect 200 x 875",
    "toWhat": "pad R4.2, roundrect 540 x 640"
  },
  "projected": {
    "gap": 3345.4,
    "fromPoint": [145539.2, -99325],
    "toPoint": [145487.1, -95980],
    "fromWhat": "pad U2.47, roundrect 200 x 875",
    "toWhat": "pad R4.2, roundrect 540 x 640"
  },
  "routed": { "length": 4183.7, "byLayer": [{ "layer": "F.Cu", "length": 4183.7 }], "viaCount": 0 }
}
```

`from` and `to` say what each name resolved to: its `kind` (`point`, `pin`, `component`, `net`, `via`, `track`, `pour`, `drawn copper` or `outline`), its net, the copper layers it has copper on, and its centre where it has one.

**Errors:**

```json
{ "error": "'X9' is not a pin, a component or a net of this board." }
```

```json
{ "error": "No copper is at 14000,16000 on layer 'TOP'." }
```

```json
{ "error": "'COURT' is not a copper layer of this board; its copper layers are 'TOP', 'BOTTOM'." }
```

```json
{ "error": "Neither thing has anything drawn on layer 'TOP'; they have figures on 'COURT'." }
```

```json
{ "error": "This board has no outline." }
```

## How the routed length is measured

The path runs along track centre lines and through pads and vias, and is the shortest one between the two ends.

- Inside a pad or a via, the path runs straight from the point where a centre line crosses the pad's edge to the pad's position. Where a run of tracks stops inside the pad, the path may also follow the tracks as drawn to that stop; the shorter of the two counts.
- A via adds no length of its own: the height of the board is not in `length`.
- Stubs, second branches and tracks doubled on one another are left out, since the path is the shortest one.

Against KiCad's own net lengths on the two-pin nets of twelve KiCad boards (661 nets): 315 are equal within 1 µm, 291 differ by the board height KiCad adds for each via, and 55 are shorter than KiCad's, which counts every track of the net (doubled tracks, branches) and keeps a track that overshoots a pad's centre as drawn. None is longer than KiCad's.

## Notes

- Compared with the "actual" value of KiCad's rule check on sixteen KiCad boards (358 clearance, edge clearance and hole clearance findings): 339 are equal within 0.1 µm. Seven differ by 1.3 µm or less, the tool smaller: six against a zone of a KiCad 4 board, whose outline pen the tool measures as a true round and KiCad as a polygon, and one against a board edge drawn as a Bézier curve. Twelve name a track or a teardrop that `at x,y` cannot single out and were not compared.
- A board file states no hole depth. A component's hole is measured through the whole board. A via's hole runs between the outermost layers the via has a pad on, and through the whole board where it has a pad on fewer than two layers.
- Copper a footprint draws counts in its component and is found by `at x,y`. It is under no net, so a net name does not include it.
- `outline` is the outline layer. A margin or keep-out drawn on another layer is not an edge the tool measures to.
- A slot is measured as its oval, a square hole as its square.
- Texts drawn in copper are not measured.
- A pad is measured as the document states it on each layer. Where a board leaves unused inner pads out in a way its file does not state, a through-hole pad can be reported touching a pour on an inner layer.
- The copper of a negative layer is worked out when a question first needs it, which takes seconds for a plane with thousands of holes. `copper_layer` keeps the work to one layer.
- `throughPour` gives no length: current spreads through a pour, and a centre line through it would be an invention.
