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
| `components` | `Component`: refdes, package, position, turn, side, part; `properties` also take the `BomItem` of the part: its `description` and each `Textual` characteristic by name |
| `footprints` | `Package`: its pins, each with its padstack. A package's own outline and drawings are not read: the layers show them placed, and they are stated as `drawings` |
| `padstacks` | `PadStackDef`: one pad per layer, the hole from `PadstackHoleDef` |
| `nets` | `LogicalNet` and its `PinRef` entries; a net with no pins is stated with none |
| `copper` tracks and pours | `Polyline`, `Line`, `Arc` and `Contour` features on copper layers, under the net of their `Set` |
| `copper` pours of a plane drawn in the negative | the `Profile` less what the layer draws, where the file states no copper on the layer (§3.10) |
| `copper` vias | every pad a layer shows that belongs to no component pin, as its padstack placed on its own, with or without a hole |
| `drawings` | the features of every other layer, and the `Profile` as the board outline, on a layer of type `outline` named `outline` |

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
(the width and height of the outline's box in the pin's own frame) when the slot lies at
the centre of a pin or of a lone pad, along the pin's axes, and every use of that padstack
has the same slot; an outline of straight lines only is `square`. All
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

### 3.7 A pad that names its pin

A pad on a layer may name the pin it belongs to. It is that pin's pad wherever the layer
shows it. testcase6 shows the pads of 804 parts 50 µm from where the package puts the pin
(`R644` pin 1: the package says x 102.7350, the layers 102.6850): the padstack states the
pad at the offset the layers show when every use of it agrees, and the reader draws it on
its layer otherwise. Read by position alone, those pads become 1,604 vias in testcase6 and
180 in testcase5 that the boards do not have.

### 3.8 The board outline

The `Profile` is the board's outline. A layer the file declares with the `BOARD_OUTLINE`
function beside a `Profile` is a drawing: testcase3 RevB puts 1,646 figures of its
fabrication drawing on such a layer, and the board is 99,060 by 110,490 µm in RevA, RevB and
RevC alike. Where a file already has a layer named `outline` (testcase6, a document layer),
the profile's layer is `outline (2)`.

### 3.9 A stack's stated overall thickness

A `Stackup` writes `overallThickness`, and it need not be the sum of its rows: BeagleBone
Black RevC states 1193.8 µm over rows that add up to 1168.4, and the Zuken file states
1620 µm over rows that are copper only and add up to 144. The document states each layer's
thickness and no total. `get_board_stackup` gives the sum of the rows, and only when every
layer has a thickness and the stack has a dielectric.

### 3.10 A plane drawn in the negative

A copper layer the file declares with negative polarity is a plane of copper as wide as the
board, and its features are the copper removed. 3 of the 10 sample files have such layers,
14 in all, and they state a plane's copper in two ways.

**The file states the copper too.** parallella has, on each of its 6 negative layers, the
plane's areas as `Contour` features under their nets, and the reader states them as pours as
it does on any layer. They are the pours of the board's own design file, checked on a copy of
it kept outside the fixtures: the same nets on the same layers, one pour each, the same area
to 0.1 mm², on all 16 net and layer pairs.

**The file states the removed copper alone.** testcase1 and testcase5, 4 negative layers
each, state no copper on them. The reader works the copper out as it does for an ODB++ job
and for an Altium plane: the `Profile` less every line and area the layer draws, each piece
that is left a pour, with the lines and areas kept as drawings of the layer. The antipad and
the thermal of a hole are on its padstack and are not taken out.

The file names no net for a piece. A piece is under the net of the holes that reach it: the
drilled pins and vias on a net whose padstack has a figure on a layer above the plane and on
one below it, and states on the plane's own layer neither a pad nor an antipad. Only copper
layers count as above and below. Where all the holes that reach a plane are of one net, every
piece is under that net, as in the ODB++ reader; no sample file has such a plane. Otherwise a
piece that holes of several nets reach, or none, is under no net, and the note counts those.

- testcase5: its padstacks state a pad on a plane layer where the hole is isolated from the
  plane and nothing where it connects. The 4 planes come to 28 pieces, and every one has the
  holes of exactly one net reaching it. Checked the other way round, all 2,395 holes that lie
  in a piece and are on the piece's net reach it, and none of the 8,475 holes of other nets
  that lie in a piece does. The planes have 8, 6, 7 and 7 pieces.
- testcase1: every padstack states a pad, an antipad and a thermal on each plane layer, the
  whole definition of its design tool, so the file does not say which holes connect. Its 15
  pieces are under no net. **Open:** the same 4 layers draw 6,732 lines of no width (2,658,
  1,200, 216 and 2,658), which the reader keeps as drawings and takes nothing out for. Whether
  they bound the areas of a split plane is not known from the file, and no sample file with a
  source board decides it.
- A hole that ends above or below a plane does not reach it. All 2,395 holes of testcase5 that
  state nothing on a plane pass through it, and no sample file has one that ends short, so
  that part of the rule is not exercised.
- Reading testcase1 takes 4.5 s with its planes worked out, against 0.7 s without.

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

Every pad a layer shows is in the document. 16 pads the definitions state are on no layer:
one connector of parallella, on four inner layers. The document states them, as the
definitions do.

Also not read: a `BomItem`'s quantity and category, `overallThickness` (§3.9), and the
copper weight a `Spec` gives.

## 5. Open points

- **Panels.** A file with several `Step` elements is read as its first. No sample file has
  more than one.
- **A pad figure written in place.** A standard shape written inside `Features` in place of
  a reference to the dictionary is counted and not stated. No sample file writes one.
- **A slot off the axes of its pin.** It is counted and not stated. No sample file has one.
- **A part's refdes written twice.** testcase6 has 11 `Component` elements whose refdes is
  already taken; the first is kept. What the repeats are is not known from the file.
- **Layers the file does not declare.** BeagleBone Black RevC puts 464 pads and figures on
  layer names with no `Layer` element. Which layers they belong to is not known from the file.
