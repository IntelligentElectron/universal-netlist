# IPC-2581 board files

How an IPC-2581 `.xml` file is read into a [Universal Board](schemas/universal-board.md)
document. The standard is openly published; this page records what the files on hand
actually write, what the reader states from it, and what it leaves out.

The evidence is the eleven public sample files of the IPC-2581 consortium
(`test/fixtures/ipc2581/download-fixtures.sh` downloads them): BeagleBone Black RevB6 and
RevC, parallella RevB, testcase1 RevC, testcase3 RevA, RevB and RevC, testcase4 RevA
(written by Zuken), testcase5 RevA, testcase6 RevA and testcase9 RevC. Every count below is
over those files. The reader is `src/boards/ipc2581/document.ts`; its tests are
`document.test.ts` beside it.

## 1. What a file is

A file has an `<IPC-2581>` root with a `revision` attribute (`A`, `B` or `C`; two of the
eleven files write none). The reader refuses an `.xml` file without that root, and one
that ends before the root closes.

A file states a board twice:

- as **definitions**: padstacks (`PadStackDef`), packages (`Package`), component placements
  (`Component`) and logical nets (`LogicalNet`);
- as **what each layer shows**: one `LayerFeature` per layer, holding `Set` elements with
  the pads, lines and areas on that layer, each with its net.

The document takes the definitions for the parts and their pads, and the layer features for
everything else: tracks, pours, vias and what is drawn. A pad of a component pin is stated
by its footprint and padstack, so the layer's copy of it is not stated a second time.

Only the first `Step` of a file is read. Every sample file has one.

## 2. What the reader states

| Document key | Read from |
|---|---|
| `metadata.origin` | `{ vendor: "ipc-2581", fileType: ".xml", formatVersion }`, the revision letter where the file writes one |
| `layers` | `Layer` elements; copper in the order of the `Stackup` from the top down where the file has one; `layerFunction` gives the type |
| layer `thickness`, `material`, dielectric properties | the copper and dielectric rows of the `Stackup`, and the `Spec` entries they name |
| `components` | `Component`: refdes, package, position, turn, side, part |
| `footprints` | `Package`: pins with their padstacks, and its outline and drawings |
| `padstacks` | `PadStackDef`: one pad per layer, the hole from `PadstackHoleDef` |
| `nets` | `LogicalNet` and its `PinRef` entries |
| `copper` tracks and pours | `Polyline`, `Line`, `Arc` and `Contour` features on copper layers, under the net of their `Set` |
| `copper` vias | a pad of a padstack with a hole that belongs to no component pin |
| `drawings` | the features of every other layer, and the `Profile` as the board outline |

Lengths are micrometres. A file's unit (`MILLIMETER`, `INCH`, `MICRON`) is taken from the
`CadHeader`, and from the dictionary's own `units` for the shapes a dictionary defines.

## 3. Measured facts

### 3.1 Positions are rounded to the file's own step

A pad is stated twice, by its component and by its layer, and the two positions differ by
the rounding of the file. The step is taken from the most decimals any `Component` or pad
`Location` is written with, trailing zeros aside. testcase3 RevA writes three decimals of an
inch, a step of 25.4 µm: within that step every pad its layers show is a pad its components
state, and within a micrometre 504 of them are not.

### 3.2 A part on the bottom is mirrored

A part on the bottom layer is mirrored whether or not its `Xform` writes `mirror`. The Zuken
file writes it on no component and leaves it to the component's layer reference. The file turns
a part and then mirrors it, and the document states the turn as the schema's placement rule
has it. Read that way, every pad the document states for the Zuken file is where its layers
show one; read with the mirror taken from the attribute alone, 382 are not.

### 3.3 A padstack's hole comes from its own definition

A `PadStackDef` with a `PadstackHoleDef` states its hole. A padstack that a file uses and
does not define gets the hole the layers show at its pins. A defined padstack takes no hole
from the layers: an exposed pad that sits on a via would take the via's drill.

### 3.4 Slots

A slot is a `SlotCavity` with an outline. The reader states it as the padstack's `slot`
(width, height, turn) when the slot lies at the centre of a pin or of a lone pad and every
use of that padstack has the same slot; an outline of straight lines only is `square`. All
27 slots of the sample files are stated: 7 in each BeagleBone Black file, 9 in parallella
and 4 in testcase5.

### 3.5 Padstacks without a name

Where a pad names no padstack, the reader numbers one: `padstack 1`, `padstack 2`, in the
order the pads are first met.

### 3.6 The same board in two formats

BeagleBone Black RevC ships as an Allegro `.brd` and as an IPC-2581 export of it. The two
documents agree on:

- placement: 413 of 413 parts at the same position, turn and side;
- nets: every net of the `.brd`, pin for pin;
- pads: 1,769 of 1,769 with the same copper box, hole and net;
- track length: 2,743,270 µm on the top layer and 2,086,422 µm on the bottom, the same in both;
- vias: 860 in both;
- the board outline, point for point.

They differ where the export itself differs from the board:

- the export states the top and bottom copper layers only, so the document of that file has
  two copper layers;
- the export names 171 single-pin nets `Unused_…` that the board leaves unnamed, and the
  document keeps the file's names;
- the export states 6 fiducial vias of the board as parts;
- the export writes an oval pad with its long side as the width and the pin turned a quarter:
  the same copper, factored differently.

## 4. What the document does not state

`get_board_rules` reports these as counts in a note.

| Left out | Files | Count |
|---|---|---|
| `Spec` entries beyond what the layer stack takes | 6 | 11 to 23 per file |
| Pads whose figure is of a kind the reader does not state | parallella | 107 |
| Pads and figures on a layer the file does not declare | BeagleBone Black RevC | 464 |
| Feature sets drawn in the negative on a positive layer | testcase4 (Zuken) | 328 |
| Slots that lie on no pin, or that the uses of one padstack do not share | none | 0 |

A file holds no design rule sets: spacing, width and net class rules are in the board's own
design file.

Every pad a layer shows is in the document. Some pads the definitions state are on no layer:
16 in parallella (one connector's inner layers), 116 in testcase5 and 1,606 in testcase6
(surface pads the layers omit). The document states them, as the definitions do.

## 5. Open points

- **The stack's overall thickness.** A `Stackup` writes `overallThickness` (1193.8 µm in
  BeagleBone Black RevC, whose rows add up to 1168.4; 1620 µm in the Zuken file, whose rows
  are copper only and add up to 144). The document has no key for it, so
  `get_board_stackup` gives a total only when every layer has a thickness and the stack
  has a dielectric.
- **Panels.** A file with several `Step` elements is read as its first. No sample file has
  more than one.
- **Layers the file does not declare.** BeagleBone Black RevC puts 464 pads and figures on
  layer names with no `Layer` element. Which layers they belong to is not known from the file.
