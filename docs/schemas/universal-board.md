# Universal Board Schema

This document defines the **Universal Board Schema**: one description of a printed circuit
board that every board reader fills, whatever tool the board was drawn in. It is the
board counterpart of the [Universal Netlist schema](universal-netlist.md), and its `nets`
key has exactly the netlist's shape, so a schematic and its board compare key by key.

Every on-disk Universal Board is named `*.board.json`. Its top-level
`universalBoardSchemaVersion` identifies the document and schema. The current version
is `1`.

The machine-readable definition is
[`universal-board.schema.json`](universal-board.schema.json) (JSON Schema, draft 07). It
is generated from the code that validates a document, and a test keeps the two equal.
[`test/universal/demo-board.board.json`](../../test/universal/demo-board.board.json) is a
complete small board.

## Rules

1. **The document is the board.** It holds everything needed to draw the board as its
   original file draws it, on every layer, with the original file gone.
2. **One unit system.** Every length is a number of micrometres, exact to the resolution
   of the original file. Every angle is in degrees, counterclockwise. Every coordinate is
   seen from the top of the board, X to the right and Y up.
3. **Names are the designer's.** A layer, net, footprint or padstack name is the name the
   designer sees in their tool, unchanged. A name a file gives to two things of one kind is
   kept on the first and gets ` (2)`, ` (3)` after it on the later ones, in the file's order.
4. **A small fixed vocabulary.** The fixed words are the layer types
   ([layers](#layers)), the pad shapes ([padstacks](#padstacks)), the line ends and the
   arc directions ([Geometry](#geometry)), the text justifications
   ([drawings](#drawings)) and the rule names ([rules](#rules)). Each list is in the
   section named beside it, and every other name in a document is the designer's.

## Overview

```
UniversalBoardDocument
├── universalBoardSchemaVersion: 1                                        (required)
├── metadata        { generatedAt, boardHash, origin, notes }             (required)
├── layers          [ { name, type, ... } ]  top to bottom: the stackup   (required)
├── nets            { net: { refdes: pin(s) } }  same as the netlist      (required)
├── components      { refdes: { footprint, layer, x, y, rotation } }      (required)
├── footprints      { name: { pads: [ { pin, x, y, padstack } ] } }
├── padstacks       { name: { drill, pads: { layer: shape } } }
├── copper          { net: { tracks, vias, pours } }
├── drawings        { layer: [ lines, areas, texts ] }
├── rules           { defaults, netClasses, nets, diffPairs, matchGroups }
└── netProperties   { net: { name: value } }  same as the netlist
```

A board that lacks an optional key (an unrouted board has no `copper`, a board with no
design rules has no `rules`) omits it.

## Geometry

A point is `[x, y]`. A point reached along an arc is `[x, y, centerX, centerY, "cw"]` or
`"ccw"`: the arc runs from the previous point to this one around that center. This is the
only geometry the schema has. Every track, outline, pour and polygon is a list of points.

- A list with a `width` is a **stroked path**. Its ends are round unless it says
  `"cap": "square"` or `"cap": "flat"`. A `width` of 0 is a line the file draws with
  no stated width; a renderer draws it as the thinnest line it can show.
- A list without a `width` is a **closed, filled area**. Its last point joins its first
  without repeating it. It may have `voids`, a list of point lists, each a hole in it.
- A full circle is two half-circle arc points.

## Keys

### metadata

| Field | Meaning |
|---|---|
| `generatedAt` | When the document was written, an ISO 8601 UTC timestamp. |
| `boardHash` | `sha256:` and 64 hexadecimal digits: the SHA-256 of every key except `universalBoardSchemaVersion` and `metadata`, serialized as JSON with object keys sorted. |
| `origin` | `{ "type": "native" }` for a board written as a Universal Board, or `{ "type": "vendor", "source": { "vendor", "fileType", "formatVersion", "producer" } }` for a board decoded from another tool's file. `fileType` is the file's extension, absent where the board is a folder of files (an ODB++ job kept unpacked). `formatVersion` and `producer` are optional: the version of the format, and the tool that wrote the file, each where the file states it. |
| `notes` | Optional. `board` and `rules`, each one sentence on what the source file holds that this document does not state: `board` on the board as a whole, `rules` on its design rules. The board tools return them in `notes`. |

### layers

An ordered list of every layer of the board. The layers of the board's stackup come
first, from the top of the board to the bottom, and that order is the stackup. Every
other layer follows in the file's order: masks, paste and silkscreen the file gives no
place in the stackup, and layers that are only drawn on.

| Field | Meaning |
|---|---|
| `name` | The layer's name, unique in the list. Every other key names a layer by it. Where the file gives a layer no name (an unnamed dielectric), the reader gives it a plain, stable one such as `dielectric 1`. |
| `type` | `copper`, `dielectric`, `soldermask`, `paste`, `silkscreen`, `outline` or `drawing`. |
| `thickness`, `material`, `dielectricConstant`, `lossTangent` | Optional, on physical layers. |
| `dielectricType` | `core` or `prepreg`, on a dielectric whose file states which it is. |
| `plane` | `true` on a copper layer that is a solid plane. |
| `use` | `power`, `mixed` or `jumper` on a copper layer whose file labels it so. It is the designer's label for what the layer carries, and it says nothing of how the layer is drawn: a `power` layer may be routed like any other. Absent on a layer labelled `signal` and where the file has no such label. |
| `negative` | `true` on a copper layer drawn in the negative: the figures on it are copper removed. |
| `unconnectedPads` | `false` on a copper layer that is drawn without its unconnected pads, by the test below. Absent on a layer whose file does not say its pads are left out. |
| `opposite` | The layer's counterpart on the other side of the board, when it has one: the layer that takes its place when the board is turned over. A copper layer's is the copper layer as far from the bottom as it is from the top, so an inner layer has one too; the middle layer of an odd number has none. |

A physical layer that is neither copper nor mask (a flex coverlay, an adhesive, a
stiffener) is a `dielectric` with its `material`. A drawing layer's purpose (assembly,
courtyard, fabrication, keepout) is told by its name. A board may have several layers of
one type, and several of type `outline`.

The first copper layer is the top of the board and the last is the bottom.

On a copper layer with `unconnectedPads: false`, the pad of a pin or via is not drawn when
all four hold:

- the pad's padstack does not state `unconnectedPads: true`;
- the layer is neither the first nor the last copper layer the pad's padstack has a pad on;
- no track of the pad's net on the layer has a vertex on the pad;
- no pour of the pad's net on the layer touches the pad.

A pad on no net has no track and no pour of its net, so the first two conditions alone decide
it. The key says how the layer is drawn and removes nothing from the document: the padstack
still states its pad on the layer, and every pin and via is listed. The only value is
`false`. A layer without the key is a layer whose file does not say the pads are left out.

### nets

Net name to the pins on it, as `{ refdes: pin }` or `{ refdes: [pins] }`: the
[netlist's `NetConnections`](universal-netlist.md). A reference designator with no entry
in `components` is a part the board has not placed.

### components

Reference designator to a placement.

| Field | Meaning |
|---|---|
| `footprint` | A name in `footprints`. |
| `layer` | The copper layer the component is mounted on. |
| `x`, `y`, `rotation` | Where the footprint's origin sits and how it is turned. |
| `properties` | Optional. The names and values the designer gave the component (value, part number, height). |
| `pins` | Optional. Pin number to what the board says of the pin: `name`, the name its symbol gives it; `type`, its electrical type, one of the pin types of the Universal Netlist; `noConnect: true` where the schematic marks the pin as left unconnected on purpose. Each is present only where the board states it. |

**Top and bottom.** A footprint is described as it looks from above when mounted on the
top of the board. For a component on the bottom copper layer, the footprint is mirrored
left to right (each x becomes its negative), every layer the footprint and its padstacks
name is replaced by that layer's `opposite`, and then it is rotated. `rotation` is
counterclockwise as seen from the top of the board, for both sides. A layer with no
`opposite` keeps its name.

Where a pad sits on the board is computed from the placement and the footprint. The
document does not repeat it. Where a file states each component's pads on the board and
no footprint (Altium), instances equal to within the file's rounding share one footprint
entry, so a component's placed pad lies within 14.4 nm of the file's coordinate; copper on
a net keeps the file's coordinates exactly.

### footprints

Footprint name to its `pads`, a list, and its optional `drawings` (the footprint's own
silkscreen, courtyard and assembly graphics, in the shape of the board's `drawings`).

A pad has `x`, `y` in the footprint's frame, an optional `rotation`, a `padstack` name
and an optional `pin`. Several pads may share a pin number (a thermal pad drawn as an
array), and a mechanical pad has none.

`netTies`, optional, lists the groups of pin numbers a net tie joins on purpose: copper of the
nets on one group's pins may touch inside the footprint's pads without being a short.

### padstacks

Padstack name to its hole and its pads.

| Field | Meaning |
|---|---|
| `drill` | The finished hole diameter. Absent for a surface-mount pad. |
| `slot` | A slotted hole: `width`, `height` and an optional `rotation`. |
| `square` | `true` for a square hole. |
| `plated` | `false` for an unplated hole. |
| `unconnectedPads` | `true` on a padstack whose pads are drawn on every layer it has a pad on, a layer with `unconnectedPads: false` included. |
| `pads` | Layer name to the pad on that layer. |
| `antipads`, `thermals` | Layer name to the figure drawn on a negative layer: the antipad where the pin is not on the plane's net, the thermal where it is. Present only for negative layers. |

A pad is a `shape` with its sizes, and optional `x`, `y` and `rotation` when the pad is
offset from the hole or turned:

| `shape` | Sizes |
|---|---|
| `circle` | `width` |
| `rectangle`, `oval` | `width`, `height` |
| `roundrect` | `width`, `height`, `radius` |
| `polygon` | `points`, optional `voids` |

A pad of any other shape is a `polygon`, with `voids` when it has a hole.

The layers a padstack has pads on are the layers it connects. A via from the top layer
to the second has pads on those two layers, and nothing else says "blind" or "buried". A
figure on a soldermask layer is an opening in the mask, and a figure on a paste layer is
paste. Every pad's mask and paste figure is stated in its padstack.

A padstack is described as seen from above, mounted on the top. One placed on the bottom
with no footprint to mirror it (a fiducial or a mounting hole, stated as a via) uses a
second entry named `<name> (mirrored)`: the same padstack with every layer replaced by its
`opposite` and every figure mirrored left to right. The entry exists only where the two
differ.

### copper

Net name to its conductors. Copper that belongs to no net is under the empty name `""`.

- A **track** has a `layer`, a `width`, `points` and an optional `cap`.
- A **via** has `x`, `y`, a `padstack` and an optional `rotation`. It is any padstack
  placed on the board on its own, so a mounting hole that belongs to no component is a via
  under the empty net name, with an unplated padstack.
- A **pour** has a `layer`, its outline as `points` and its optional `voids`. A hatched
  pour is its outline plus its hatch lines as tracks of the same net.

### drawings

Layer name to what is drawn on it and is not net copper: silkscreen, assembly, courtyard,
dimensions, keepout areas and the board outline. An item is one of three things:

- a **line**: `points` with a `width`, and an optional `cap`;
- an **area**: `points` without a `width`, with optional `voids`;
- a **text**: `text`, `x`, `y`, `height` and an optional `rotation`, with what the file
  states about how it is set, each optional: `charWidth` (the width of one character),
  `lineWidth` (the width of its strokes), `spacing` (the gap between characters),
  `mirrored: true`, `justify` (`left`, `center` or `right`: which point of the text sits
  at `x`, `y`) and `font` (the font's name, where the file names one). `shapes`, also
  optional, holds the lines and areas that draw the text as the original tool draws it;
  a renderer draws them and needs no font.

The board outline is the area drawn on a layer of type `outline`; cutouts are its voids
or further areas there. Text and other figures on a copper layer that belong to no net
are drawings under that layer's name. A label a tool keeps per placed component (its
reference designator on the silkscreen) is a text in the board's `drawings`, at its real
position.

### rules

The design rules, in the maps below, each optional.

| Key | Holds |
|---|---|
| `defaults` | The rule values that apply where nothing more specific does. |
| `netClasses` | Class name to its `nets` and the rule values of the class. A net may be in several classes. |
| `nets` | Net name to the rule values set on that one net. |
| `diffPairs` | Pair name to `positive`, `negative` and its rule values. Each side is a net name, or a list of net names when the side runs through a series part and so spans several nets. Which side is positive comes from the file where the file states it, and from the net names otherwise (`P`/`N`, `+`/`-`, `P`/`M` in the one character where they differ), else the file's order. |
| `matchGroups` | Group name to its `nets` and its rule values. |

Rule values:

| Name | Value |
|---|---|
| `trackWidth`, `minTrackWidth`, `maxTrackWidth`, `clearance`, `diffPairWidth`, `diffPairGap`, `minDiffPairWidth`, `maxDiffPairWidth`, `minDiffPairGap`, `maxDiffPairGap`, `maxUncoupledLength`, `minNeckWidth`, `maxNeckLength`, `diffPairNeckGap`, `minLength`, `maxLength`, `tolerance` | A number of micrometres, or a map of layer name to number where the value differs by layer. |
| `impedance` | Ohms, as a number or a map of layer name to number. |
| `viaPadstacks` | A list of padstack names. |
| `properties` | A map of name to text: the rules a tool defines that the names above do not cover, under the names its rule editor shows, with the text it shows. A rule given in time or percent is kept here. |

### netProperties

Net name to the properties the design attaches to it, such as a voltage. The same shape
as the netlist's `netProperties`.

## Validation on load

A `*.board.json` file may have been written or edited by anyone, so it is checked before
any tool reads it, and refused on the first defect with a message that names it.

1. The document matches the JSON Schema. A key the schema does not define is refused.
2. Layer names are unique, and every layer a key names is in `layers`: a component's
   layer (which must be a copper layer), a layer's `opposite`, the layers of a padstack's
   `pads`, `antipads` and `thermals`, of tracks and pours, of `drawings` and of a
   per-layer rule value. Only a copper layer states `unconnectedPads`.
3. Every footprint a component names is in `footprints`, and every padstack a footprint
   pad, a via or a `viaPadstacks` rule names is in `padstacks`.
4. Every pin `nets` lists for a placed component, and every pin a footprint's `netTies` names, is
   the `pin` of a pad of its footprint.
5. Every net `netProperties` names is in `nets`.
6. `metadata.boardHash` matches the content.

## Schema evolution

Readers are registered by schema version, as for the Universal Netlist. A document with
an unregistered version is refused and the error lists the versions the build supports.
Adding an optional key stays inside the current version: record it in the
[schema changelog](changelog.md#universal-board) under that version. Removing or renaming a
key, or changing what a key means, is a new version: add its reader and writer to the
registry, keep every older reader registered, keep a fixture for every supported version,
and add an entry to the changelog.
