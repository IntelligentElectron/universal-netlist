# KiCad `.kicad_pcb` file format

How a KiCad board file is read into the Universal Board (`docs/schemas/universal-board.md`) by
`src/boards/kicad/document.ts`, and what was measured to decide each rule. Counts marked "corpus" come from a
collection of over 33,000 boards. Counts marked "lower bound" matched a token followed by a space on one line, and
miss the files that write the token alone on a line.

## What the reader states today

| Part of the board                                      | State                                               |
| ------------------------------------------------------ | --------------------------------------------------- |
| Layers and stackup (section 3, Layers)                 | Read.                                               |
| Outline (section 3, Outline)                           | Read.                                               |
| Components, nets, footprints and padstacks (section 3) | Read.                                               |
| Copper: tracks, vias, zones (section 4)                | Read.                                               |
| Drawings, dimensions and texts (sections 5 and 6)      | Read. Text boxes, tables and barcodes are counted.  |
| Rules (section 8)                                      | Read. Custom rules with no rule key are kept whole. |

A board tool says the same in its `notes`, with the counts of what the board holds.

## How to read this document

KiCad documents the syntax itself: the s-expression introduction
(https://dev-docs.kicad.org/en/file-formats/sexpr-intro/) and the board format
(https://dev-docs.kicad.org/en/file-formats/sexpr-pcb/). This page does not repeat them. It states how a board is
drawn from its file, which the syntax pages do not say, and each statement carries its evidence:

- **F** film: compared with KiCad's own plot of the same file (kicad-cli 10.0.8, `plots/` in each fixture).
- **X** export: compared with another output of KiCad itself (position file, drill file, the attributes a film
  carries, a design rule check report, the answers of KiCad's own Python).
- **S** specimen: measured on a board written for the purpose and plotted by kicad-cli; no designer drew it.
- **O** observed: seen in the files, with a count, and not yet compared with KiCad's output.

## 1. The file

- A board is one text file whose first token is `kicad_pcb`, after its opening bracket. Corpus: 33,180 of 33,273
  files named `.kicad_pcb` begin so, one of them with the word on a line of its own after the bracket. The other 93
  are 66 Git LFS pointers, 4 empty files and 23 others, among them files with the markers of an unfinished merge and
  placeholder text. None starts `PCBNEW-BOARD` (that older format is named `.brd`). The reader names each of these
  cases in its error. O
- A file with the markers of an unfinished Git merge is two versions of a board. Corpus: 21 files have a line that
  starts `<<<<<<< `, some of them after a first line that begins like a board. The reader refuses each, wherever the
  markers are. O
- The board KiCad writes for a new project is its header alone, with no `(layers ...)` table: corpus, 6,594 files,
  each read as a board with nothing on it. A file with footprints and no table is a fragment (corpus: 62 files, 57
  of them under 5 kB, test inputs of tools), and the reader refuses it in those words. O
- `(version N)` is the format stamp. Corpus: 117 distinct stamps. Release stamps: 3 (91 boards), 4 (956), 20171130
  (2,906, KiCad 5), 20211014 (5,811, KiCad 6), 20221018 (6,568, KiCad 7), 20240108 (7,379, KiCad 8), 20241229 (7,009,
  KiCad 9), 20260206 (663, KiCad 10). About 2,500 boards carry a development stamp between two releases, so the reader
  decides from the tokens a file holds and never from a table of stamps. O
- `generator_version` exists from KiCad 8; `(host pcbnew "(5.1.9)")` before KiCad 6. O
- Lengths are millimetres in decimal text; KiCad's own unit is the nanometre in a 32-bit integer, so no coordinate
  passes 2,147 mm (a specimen text placed further out was plotted wrapped). S
- The page's Y axis points down. The position file negates Y (`PosY` is minus the file's y on all 39 components of one
  board looked at; to be run on every component of every fixture). X

## 2. Two syntaxes

| Fact                  | Older form                                   | Newer form                                               | Corpus (lower bound)        |
| --------------------- | -------------------------------------------- | -------------------------------------------------------- | --------------------------- |
| Footprint             | `(module ...)`                               | `(footprint ...)`                                        | 3,598 / 20,867              |
| Reference and value   | `(fp_text reference ...)`                    | `(property "Reference" ...)`                             | 13,622 / 10,825             |
| Net on a pad or track | `(net 5)` with a table `(net 5 "GND")`       | `(net "GND")`, no table (stamp 20260206 on two fixtures) |                             |
| Net classes           | `(net_class ...)` in the board               | in the `.kicad_pro`                                      | 3,647 boards hold the block |
| Item identity         | `(tstamp ...)`                               | `(uuid ...)`                                             | 14,304 / 10,977             |
| Arc                   | `(arc (start centre) (end start) (angle a))` | start, mid, end                                          | 676 old form                |

The exact stamp of each change is to be read off the corpus in the sweep.

## 3. Footprints and pads

- A pad's place on the board is the footprint's `at` plus the pad's `at` turned by the footprint's angle
  (counterclockwise on the page). F: 13,085 pads of 12 boards have a flash at that point on the front or back copper
  film, within 1 µm. The pads without one are 124 unplated holes with no copper and 84 pads with a hole offset.
- A pad's stored angle is absolute: the footprint's angle is already in it. F: 4,476 rounded-rectangle pads lie on film
  at the stored angle.
- A rounded rectangle's corner radius is `roundrect_rratio` times its shorter side. F: 4,476 of 4,476.
- On film a circle pad is a circle aperture (4,151), a rectangle a rectangle (2,140), an oval an obround (2,257), a
  rounded rectangle a macro of its four corners and radius (4,476), a trapezoid and a chamfered rectangle a polygon
  macro (6 and 35), and a custom pad one polygon: KiCad merges the anchor and the drawn primitives into a single
  outline (16). F
- A pad with `(drill (offset x y))` has its hole at the pad's point and its copper at that point plus the offset turned
  by the pad's angle. F and X: 84 of 84 pads of the KiCad 4 fixture have the flash of their pin there, and a hole at the
  pad's point in the drill file. On all 84 the pad's angle equals the footprint's. S: on a specimen board, three pads
  turned inside their footprint (one on a back footprint) have their copper at the offset turned by the pad's angle and
  at no other candidate. The choice of the pad's angle over the footprint's is specimen-only evidence.
- Two pads of one footprint can share a point (the two rows of a USB-C receptacle, a copper pad over a mounting pad).
- A film names the component, pin, pin function and net of each pad flash (`TO.P`, `TO.N`), with `,` and `\` written
  as `\u002C` and `\u005C`. X: reference and pin equal on 13,057 pads, the net on 12,365 plus 524 that differ only by
  that escaping, the pin function on 8,266. The 24 and 4 that differ are pads that share a point with another pad. A
  pad the file gives no net is named `N/C` or left unnamed on film.
- A mask opening is the pad's size plus twice a margin on each axis. The margin is the pad's `solder_mask_margin`,
  else the footprint's, else the board's `pad_to_mask_clearance`, else zero. F: 10,515 of 10,581 pads on a mask layer
  of 14 boards (172 with the pad's margin, 1 with the footprint's, 1,775 with a board margin, 8,567 with zero). The
  others: 43 pads whose margin of -1 mm leaves no opening have no flash, 19 are polygon apertures not sized here, and
  4 pads on the mask layers alone, with no copper layer, are opened at their drawn size with no margin.
- The mask opening of a trapezoid and of a rectangle with cut corners is the pad's outline moved by the margin. Moved
  out, each corner is an arc about the pad's corner with the margin as its radius; moved in, the sides meet at a
  corner. The paste opening of a trapezoid is its outline moved the same way by the margin plus the ratio times the
  pad's width, on all four sides. The paste opening of a rectangle with cut corners is the pad drawn again at the
  paste's size (each side plus twice the margin plus the ratio times that side), the cut and the corner radius by
  the same ratios of the new shorter side. S: a specimen of 70 pads (two trapezoids and three cut rectangles, each
  with seven settings of mask margin, paste margin and paste ratio, on the front and turned 30 degrees on the back);
  at 4 µm a pixel the reader's mask and paste pictures and the films differ on 5,613 of 53.9 million filled pixels,
  all on the edges. No fixture board has such a pad with a margin other than zero. An opening that leaves nothing
  of a side is counted in the board's note.
- The opening is the pad's outline moved out by the margin, so its corners round by it: a rectangle with a positive
  margin is flashed as a rounded rectangle whose radius is the margin (518 pads), and a rounded rectangle's radius
  grows by the margin. F
- A paste opening is, per axis, the side plus twice (margin plus ratio times that side). The margin is the pad's
  `solder_paste_margin`, else the footprint's, else the board's `pad_to_paste_clearance`; the ratio is the board's
  `pad_to_paste_clearance_ratio` on every pad that has one here. F: 5,008 of 5,133 pads on a paste layer (1,235 of
  them with a nonzero ratio, 46 with a nonzero margin too). The others: 73 pads on a paste layer only, with no copper,
  are flashed at their drawn size with no margin and no ratio; 43 have no flash (margin of -1 mm); 9 are polygons.
  A pad's or a footprint's own ratio: no fixture has one, open.
- The corner radius of a rounded rectangle on paste depends on how the pad grows. Grown by the same amount on both
  axes (a margin alone, or a ratio on a square pad), the outline moves and the radius changes by that amount, never
  below zero. Grown by different amounts (a ratio on an oblong pad), the pad keeps its corner ratio: the radius is the
  ratio times the new shorter side. F: all 635 resized rounded rectangles of the fixtures, 16 of them square pads
  drawn with square corners. S: a specimen of 125 cases (five sizes, five corner ratios, five settings) fits with
  no exception.
- A custom pad is flashed as one polygon: its anchor merged with its primitives. The reader states the anchor and
  each primitive as figures of the same pin (a filled polygon, plus an oval along each edge where it has a stroke
  width or a mask margin; a filled circle as a circle), which cover the same copper. F: by sampling, the figures of 85
  pad and layer cases (custom, chamfered and trapezoid pads) differ from the film's polygon by at most 1.2% of the
  pad's area, the chords of rounded corners. 17 custom pads on the fixtures: 27 filled polygons and 8 filled circles.
- A custom pad's primitive that is an arc is a band of the primitive's width along the arc, round at both ends,
  stated as a polygon of four arcs. A curve is 32 chords, each an oval. A rectangle, a circle or a polygon with
  `(fill no)` is its outline alone, a line of the primitive's width; a polygon's side may be an arc. S: a specimen
  of four custom pads (front and back, turned 0, 30 and 120 degrees) with two arcs, a curve, an unfilled circle,
  rectangle and triangle, and two filled polygons with arc sides; the copper, mask and paste pictures equal the six
  films to the pixel at 5 µm. An arc as wide as its own diameter or wider has no inner side and is stated as
  chords of at most 10 degrees, each an oval. S: three such arcs and one of 270 degrees on four pads, equal to the
  six films to the pixel at 5 µm. Open and counted: an unfilled rectangle, circle or polygon of no width. On the film
  it is a line 0.1 mm wide on copper (0.2 mm on a mask with a margin of 0.05 mm); whether that width is the pad's
  copper or the plot's default pen is not settled by a film.
- A rounded rectangle with chamfered corners has the chamfered corners cut and the others rounded (33 pads). F
- An unplated hole no smaller than its pad has no copper: nothing is flashed for it on a copper film (364 pads). F
- An oval with equal sides is flashed as an obround with equal sides, a circle (3,851 pads). F
- A trapezoid's `rect_delta` is checked on film through the reader prototype (6 pads). F
- A pad's `pintype` is the pin's electrical type, and KiCad appends `+no_connect` to it when the schematic has a
  no-connect flag on the pin (`passive+no_connect`). On 11 fixture boards: 10,533 pads state a type, 633 of them with
  the suffix on a type other than `no_connect`, and 66 with the type `no_connect` itself. O
- A pad's `pinfunction` is the name the symbol gives the pin. Two forms are in files: the name alone, and the name with
  `_<pad number>` after it. X, against kicad-cli's netlist of each board's schematic, on the 11 fixture boards with pin
  functions: on 2 boards every pad has the second form (326 pads), and with the number taken off all 294 names the
  netlist has equal the board's; on the other 9 the name alone equals the netlist's on 5,429 of 5,443 pins, the 14
  being one part whose symbol was edited after the board was last updated. The reader takes the number off on a board
  where every pad's function ends in it. kicad-cli 10 writes the second form for every pin of its netlist (7,779 of
  7,779 pin functions in 19 netlists), so a board carries it once KiCad 10 has updated it from its schematic. The
  file's version stamp does not tell the two apart: of the three fixture boards with stamp 20260206, two have the
  second form and one the first. No fact in the file names the form; open: a board updated in part.
- The reader states a pin's name where it is not the pad's number or `~`, its type, and `noConnect` for the suffix. X:
  the type equals the netlist's on all 10,054 pins the netlist has.
- A net named in the board with `/` inside a name writes it `{slash}`, as kicad-cli's netlist does (4 fixture boards).
  The reader states the name as written, which is the name the schematic tools give the net. O
- Corpus: oval holes 6,419 boards, `solder_mask_margin` 4,828, `solder_paste_margin` 831, chamfers 667, trapezoids
  206, `die_length` 142, pin functions 17,057.
- `net_tie_pad_groups` lists the groups of pad numbers a net-tie footprint joins on purpose, each a string of
  numbers parted by commas. The reader states them as the footprint's `netTies`. Open: a footprint of a file before
  KiCad 7 tagged `net tie`; the reader states it as one group of all its pads, which no fixture or KiCad output has
  shown yet. Fixture: the four current sense
  resistors of `cynthion-usb-fpga`, `"1, 2" "3, 4"`. X: KiCad's rule check reports no short between two pads of a
  group.
- Open: pads on inner layers of a through pad;
  `padstack` blocks (KiCad 9 and later); `remove_unused_layers` and `keep_end_layers` (9,489 and 376 boards).

### Placement and the two sides

- A footprint on the bottom copper layer is stored already flipped. Read with the stored y kept (a top footprint's is
  negated to turn the page's Y up), its rotation taken as the stored angle plus 180, and its layers swapped front for
  back, it is the footprint as seen from above mounted on the top. F: with this rule 19,024 copper, 10,525 mask and
  5,071 paste figures of 14 boards, placed by the schema's placement rule, equal a film flash in position, size,
  corner radius and turn.
- X: 1,846 of 1,847 components in the position files are at the same point; the document's rotation equals the
  file's on the top and is the file's plus 180 on the bottom.
- KiCad 10's upgrade of four older fixture boards (`kicad-cli pcb upgrade`) reads to the same nets, pins, padstacks
  and placements as the original file, in another order. Three differences are in the files themselves: KiCad 10
  drops the number of an unplated hole's pad, moves the sheet name and file from properties to tokens of their own
  and drops the `ki_` fields, and on one board replaces `Description`.
- An unplated hole's pad with a number is a pin of that number; with an empty number it is a hole with no pin.
  Fixtures: 6 numbered, 62 empty. Corpus (lower bound): 9,105 numbered, 411,079 empty.
- A footprint states the schematic sheet it comes from: `(sheetname ...)` and `(sheetfile ...)` in newer files
  (corpus: 8,849 boards), properties `Sheetname` and `Sheetfile` in KiCad 6 and 7 files (8,044 boards). O
- `ki_` properties are KiCad's own bookkeeping and are not read as properties.

### Layers

- A layer has KiCad's canonical name (`F.SilkS`) and, where the layers table gives a fourth word, the designer's
  name (`F.Silkscreen`, `overlay`). The document uses the designer's name where there is one. X: kicad-cli names
  its film by the designer's name on 102 of 102 renamed layers that have a film, one of them a free name. Corpus:
  1,025 boards rename a copper layer; no fixture does.
- KiCad 4 and 5 write a renamed copper layer's new name in place of the standard one: `(0 Top signal)` in the
  table and `(layer Top)` on every item of the layer. The layer is then known by its number: 0 is the front and 31
  the back, and in a version 3 file 15 is the front and 0 the back, with the inner layers between them in table
  order. Corpus: of the table rows numbered 0 in files of this syntax, 3,297 are named `F.Cu` and 85 `B.Cu` (the
  version 3 files); of the rows numbered 31, 3,291 are `B.Cu`; 133 boards place a part on a copper layer named otherwise, and the
  reader states each such layer under the designer's name. O
- A footprint may draw, or have a pad, on a layer the board's table does not list, and a footprint on the bottom is
  stated on the twin of each layer it names, which the table may not list either. A layer's twin is the layer that
  takes its place when the board is turned over, and it is the layer's `opposite` in the document: `B.` for `F.`,
  and for a copper layer the copper layer as far from the bottom as it is from the top, the inner ones too, as the
  other board readers pair them. Fixtures: on the 12 boards with more than two copper layers every inner layer has
  its `opposite`, and no pad or drawing of a placed part moves to another layer by it. The reader leaves such a pad
  figure or drawing out and counts it. Corpus: 11 boards. O
- The physical layers are the entries of `(setup (stackup ...))`, top to bottom: each layer of the table it names,
  with its thickness and material, and between the copper layers the dielectrics, named `dielectric N`, with their
  thickness, material, `epsilon_r`, `loss_tangent` and `core` or `prepreg`. A file without the block states its
  copper layers only, top to bottom with `B.Cu` last. O
- A dielectric of several sheets lists each sheet's values after the word `addsublayer`, and the reader states one
  dielectric layer a sheet, the later ones named `dielectric N (2)` and on. One fixture has two such dielectrics;
  corpus: 45 boards. O
- A copper layer's type word is the designer's label: `signal` 62,648, `power` 2,592 (on 1,377 boards), `mixed` 854,
  `jumper` 161 (corpus, lower bounds). A `power` layer is drawn positive like any other, so it is no plane. The
  document states the word as the layer's `use` where it is not `signal`. O

### Outline

- The outline is the graphics on `Edge.Cuts`, the board's and the footprints', chained end to end into closed rings; a
  ring inside another is its cutout. A rectangle, a circle and a polygon are each a ring of their own. Corpus: over
  1,000 boards draw a circle on the outline layer. F: on 13
  boards every end point the outline film draws is a vertex of the document's outline and the reverse; 43 arcs have
  the film's centre and direction.
- A footprint's outline graphics are placed like its pads (Placement and the two sides). F: one fixture's connector
  footprint draws a slot of two lines and four arcs, which is on the film where the document has it.
- KiCad joins two outline ends up to 10 µm apart, measured in a straight line. S: on specimen rectangles with one
  corner left open, kicad-cli's design rule check reports a closed outline for a gap of 10.0 µm along one axis and
  of 7 µm along both (9.9 µm), and "not a closed shape" for 10.4 µm and for 8 µm along both (11.3 µm). X: one
  fixture board's outline misses by 20 µm at one corner and KiCad's report calls it not closed, as the document
  does. The reader chains the ends that meet within 1 µm first and what is left with the 10 µm distance, taking
  the nearest end where several are in reach.
- A Bezier curve on the outline is one item, joined by its two ends; the document states it as chords.
- KiCad's check calls an outline malformed when it holds a line of 1 µm or less ("segment has null or very small
  length": S, 1 nm, 0.5 µm and 1 µm are reported, 5 µm is not), a line drawn twice, or a line that ends on the
  ring from outside. The reader keeps a line from a point to itself apart, as an item that closes no shape, and
  chains a shorter-than-1 µm line like any other. What KiCad builds from an outline it calls malformed: open.
- Corpus: before these rules 1,878 boards had 259,143 outline items that close no shape. 59 boards with 1,000 or
  more items each held 187,266 of them: curves counted a chord at a time, and drawings of very short lines broken
  by a gap of 1 to 10 µm. With these rules 833 of the boards have a whole outline and 45,365 items are left on
  1,045 boards: on 692 an end misses every other end by more than 10 µm (KiCad calls such an outline not closed),
  on 340 the only items left are lines of no length, and on 13 a line is drawn twice or branches off. Over the
  whole corpus 45,122 items are left on 1,125 boards; 81 of those boards counted none before and hold 100 items
  together. O
- The render test (`test/integration/board-render.test.ts`) draws the outline of each of the 14 fixture boards from
  the document and compares it with the film at 25 µm a pixel. 12 films agree with no differing pixel either way,
  among them the board whose outline has five Bezier curves (section 6).
  One board has no graphics on `Edge.Cuts`: its film draws nothing and the document states no outline.
  One film has 216 pixels fewer than the document: the footprint's slot above is drawn 10 µm wide on the film and
  the test draws every outline at the board's 120 µm. The document states the outline as an area, which has no
  line width, so the film's width of each line is a property of the plot the test cannot take from it. F
- An arc in the older form (centre, first point, angle) turns clockwise on the page for a positive angle. F: 20 arcs
  of two KiCad 5 fixtures, 4 of them on an outline and 16 on drawing layers, equal to the pixel on their films.
  Corpus: 676 boards have the form on the outline.

## 4. Copper

- A zone's copper is its `filled_polygon` entries. For a board saved by KiCad 6 or later, each stored polygon is drawn
  as one region with the same vertices. F: 875 polygons of eight boards equal a film region vertex for vertex, and no
  film region has an arc.
- A board saved by KiCad 4 or 5: kicad-cli 10 says it converts the fill "on best-effort basis", and none of the 24
  stored polygons of the two fixtures that have one equals a film region. Each film has one region per stored polygon,
  and 13,311 of 13,396 film vertices lie at half the zone's `min_thickness` from the stored outline (the other 85 at
  0.98 or 0.99 of it, on the rounded corners), on the KiCad 4 board and on the KiCad 5 board alike. Every vertex that is short (97 at a
  tolerance of 0.4%) has a stored corner as its nearest outline point and is short by 0.5 to 2.4 µm: it is a vertex of
  the chords KiCad draws for the round join at that corner. KiCad 10 therefore draws a stored pre-6 polygon as the
  polygon plus its outline stroked with a round pen of the minimum width, and the reader states exactly that: the
  polygon as copper and its outline as lines of that width. This is KiCad 10 reading the old file; no film of the era
  was compared. Corpus: 4,074 boards are
  older than KiCad 6. Recorded as read from the file, unproven by film.
- A zone saved unfilled has no copper in the file (the 3 zones of one KiCad 5 fixture).
- A track segment is a line between its two ends with a round aperture of its width. F: 34,946 of 34,946 segments of
  14 boards.
- A track arc is the arc of the circle through its start, mid and end points, drawn with its width. F: 5,935 of 5,935
  arcs of five boards have a film arc with the same ends and a centre within 2 µm of that circle's.
- A via is a round flash of its `size` on every copper layer from the first to the second of its `layers`, and on no
  other layer. F: 61,252 flashes for 8,242 vias (7,942 through, 298 blind, 2 micro); 2,208 layers outside a blind or
  micro via's span have no flash. Each flash carries the via's net. Its hole is in the drill file with the via's
  `drill`, rounded there to 1 µm. X: 8,208 vias.
- A KiCad 4 or 5 via can state no `drill`: 34 of 38 on one fixture. Its hole is the `via_drill` of its net's
  `net_class`. X: on six boards whose classes state different drills, 50 of 50 such vias on a net of another class
  have a hole of that class's drill in kicad-cli's drill file, and 265 of 265 on a Default net the Default class's.
  The board's `setup` `via_drill` equals the Default class's on all of them. A micro via without a drill: open.
- A via's `padstack` states a size per layer: in the mode `front_inner_back` the via's own `size` is the front
  layer's, the entry `Inner` the inner layers' and the entry `B.Cu` the back's; in the mode `custom` each entry names
  its layer. F: the 3 such vias of one KiCad 10 fixture, on all 8 copper films.
- A via with `remove_unused_layers yes` has a pad on a layer where a track ends on it or that its
  `zone_layer_connections` names, and on its two end layers with `keep_end_layers yes`. F: one via on a net, with
  pads on the front, the back and the one inner layer its zone connection names, and none on the 5 others. A via
  on no net keeps every pad: one via, 6 inner flashes. Both on one fixture; a pad kept by a track end is unproven.
- A pad's `padstack` states a figure for the inner layers or the back in the same way. F: one pad whose inner layers
  are an oval, equal on 6 films. Its back layer states a trapezoid, which the reader counts and states by the pad's
  own figure (1,177 pixels of that film).
- A segment or arc may name `layers`, its copper layer and a mask layer, with a `solder_mask_margin`: the mask is
  open along the track, wider by the margin on each side. F: 12 segments of one fixture, equal on the copper and the
  mask film.
- The mask is open over a via on a side that is not tented. The via's own `(tenting (front ..) (back ..))` decides,
  else the board's in `setup`, written `(tenting front back)` for the tented sides or with `yes` and `no` a side. The
  opening is the via's pad wider by the board's mask margin. F: 98 vias of one fixture whose board says no on both
  sides, and one via that says so itself on a tented board; on the other boards, 4 whose setup says tented and 9 that state none, no via has an opening on film. A board that states none is plotted by kicad-cli 10 with its vias
  covered. A board older than KiCad 8 states the choice as a plot option in its own `setup`,
  `(pcbplotparams (viasonmask ...))`: the reader opens the mask over its vias when that says `true` or `yes`. The 9
  fixture boards with the option say `false` or `no` and their films have no via opening; no fixture says `true`
  (corpus: 173 boards say `true` or `yes`, 20,314 `false` or `no`), so the open half is unproven. The project file
  beside a board holds nothing on tenting.
- Corpus: `(tenting front back)` 5,284 boards, `(tenting none)` 54, one side alone 13, the form with `yes` and `no`
  495; `remove_unused_layers yes` 263 boards; `filled_areas_thickness no` 14,968 boards. The token is a child of the zone, beside
  `min_thickness`, never of its `fill`, in all 14,968 boards. A board older than KiCad 6 whose zones say
  `filled_areas_thickness no` is read with its fills as stored, with no stroke: no fixture has one. On the one corpus
  board of that kind the stress test compared with `kicad-cli pcb drc`, read so, the fills touch no other net (0 shorts,
  as kicad-cli finds), and stroked they gave 815 shorts.
- A zone fill on a mask or paste layer is an opening of that layer (46 fills of one fixture, equal on its paste
  films). The reader states it as a figure drawn on the layer.
- Film check of this reader, both ways, 25 µm a pixel: 34,958 segments, 5,935 arcs, 8,242 vias and 2,039 fills on
  68 copper films. 67 films are equal to the pixel and no film lacks a pixel of the document; the other holds a text
  with a character outside the measured font (section 5).
- A zone is filled when its `fill` says `yes`. F: 567 zones of the fixtures say so and each stores its fill; 2 zones
  of one board do not and store none. The reader counts the second kind in the board's note: such a zone is on a net
  and states no copper.
- Teardrops, hatched fills (402 boards) and fills stored as segments (12 boards, no fixture): not measured yet.

## 5. Text

A text in KiCad's built-in stroke font is drawn from one table and one rule. F: all 4,275 visible stroke texts of ten
fixture boards, 217,448 strokes, are on their films with both ends within 2 µm and the same line width; files from
KiCad 4 to KiCad 10.

- A glyph is straight strokes on a lattice of 1/21 of the font size, x scaled by the width and y by the height, with
  its own advance. Curves are short straight strokes. 302 characters, 2,837 strokes.
- Evidence per character: F for space, the digits, A to Z, a to z except j and q, and `% & ( ) + , - . / _ ~`; S for
  `! " # $ ' * : ; < = > ? @ [ \ ] ^` backtick `j q { | }`.
- Past ASCII the table has the 207 characters that ten or more corpus boards hold in a text: Ω, µ, ±, ©, °, the
  accented Latin letters, Greek and Cyrillic letters, arrows and others. S: each was plotted alone and between two
  `H`, and all 5,340 lines the reader draws for those 414 texts are on the film within 2 µm. F: the texts of two
  fixture boards that hold such characters, whose films had 90,623 pixels the document did not draw, now agree with
  no differing pixel. Five of the 207 draw nothing and only move the pen (the no-break space among them).
- `~{...}` draws a bar over what it holds: 26.83 lattice units above the baseline (1.2776 of the height), from 2.1
  units after the first pen position to 2.1 before the last. `_{...}` and `^{...}` set what they hold at 0.8 of the
  size, on a baseline 2.32 units below and 6.08 above, with the same line width; the advance is 0.8 of each
  character's. A bar spans a subscript it holds, and a bar inside a subscript stays at the full height. An italic
  leans a small character by an eighth of its height within its own glyph. A group the line does not close is drawn
  as written, and an empty `~{}` draws nothing. S: 48 texts of 17 cases at two sizes and three justifications, all
  699 lines on film. F: an italic, bold `V_{BATT}`, mirrored on the back, of one fixture, on both films with no
  differing pixel. A small group inside a small group, and the bar over an italic text, are not measured: such a
  text is stated without its lines.
- A text that states no thickness is drawn an eighth of its smaller side thick. S: one text, drawn 1.25 mm thick
  at a size of 10 mm. A text of size 0 is drawn 2 nm high; the reader leaves it out and counts it.
- With w, h the font size and t the thickness: the line drawn is min(t, min(w, h)/4) wide (the limit is S only).
  Left justification starts the line 25/38 t after the anchor, right ends it 25/38 t before it, centre centres the
  sum of the advances. A block of n lines is 1.17 h + (n - 1) 1.60994 h high and is placed by the vertical
  justification; the first baseline is 22/21 h - 0.052 t below its top. S: 82 cases within 0.1 µm; F as above.
- Italic slants by 0.125. Bold changes the thickness only. Mirror negates x about the anchor.
- `(size h w)`: the height comes first.
- A board text is drawn at its stored angle. A footprint's text stores an absolute angle and is drawn turned upright,
  an angle over 90 up to 270 losing 180, unless it is `unlocked`. F: 482 texts fit only turned, 25 only unturned.
- A footprint text's point is the footprint's point plus its own offset turned by the footprint's angle. F
- A trailing newline draws nothing. F: 18 texts.
- A hidden text is on no film (4,140 on these boards).
- KiCad 6 writes the bare word `locked` before the text of a locked text (`(gr_text locked "..."`,
  `(fp_text reference locked "R3"`). F: 11 texts of one fixture, among them three references.
- A footprint text says `unlocked` as a word of its own or inside its `at`. F: both forms on film.
- `${NAME}` stands for a value. In a footprint text, `${REFERENCE}` and `${VALUE}` are the footprint's. Elsewhere the
  value is a text variable of the project file beside the board (`text_variables` of the `.kicad_pro`), else a field
  of the board's `title_block`: `TITLE`, `ISSUE_DATE`, `REVISION`, `COMPANY`, `COMMENT1` to `COMMENT9`. F: `${VERSION}`
  and `${DATE}` from one fixture's project file and `${REVISION}` from another's title block are on film as their
  values. A name found in neither (two `${DRC_ERROR ...}` texts of one fixture) leaves the text stated as written,
  without its lines. Which of the two wins when both state a name: open, no fixture has the case.
- A text in an outline font (`(face "...")`) stores the polygons that draw it in `render_cache`; the reader states
  them as the text's shapes, each polygon with its holes. O: 22 texts of three fixtures. No film proves them: the machine that made the films has
  neither font (section 7).
- Reader check on film: the texts of the 13 boards with silkscreen, fabrication and user films draw 250,710 lines,
  and each is a line its film draws, both ends within 2 µm and the same width, on the picture and off it. The
  exception is 374 lines of three dimension texts of a KiCad 5 board (section 6).
- Open, each stated as text without the lines that draw it and counted in the board's note: a tab, a variable
  with no value, knockout text (marked `knockout` in the text's `layer`), a character outside the table. Text
  boxes: section 6.
- Corpus, before the 207 characters and the markup were added: 42,430 such texts on 4,507 boards. By cause, as
  boards and texts: a character outside the table 3,043 and 24,395 (Ω 850 boards, µ 681, ± 270, μ 256, © 250);
  knockout 930 and 9,740; overbar 504 and 2,847; a variable with no value 207 and 1,111; a tab 202 and 304;
  subscript 125 and 1,456; no thickness stated 113 and 1,187; size zero 108 and 1,244; an outline font with no
  stored drawing 23 and 840; superscript 11 and 25. 2,977 distinct characters are outside the table, 2,770 of them
  on fewer than ten boards. O

## 6. Drawings

- A graphic (`gr_line`, `gr_arc`, `gr_rect`, `gr_circle`, `gr_poly`, `gr_curve`, and the `fp_` forms in a footprint)
  is a line of its stroke width, or a closed shape. A closed shape with `(fill yes)` or `(fill solid)` is its area,
  and its outline as a line where the stroke has a width. A polygon in the older syntax states no fill and is
  filled. A footprint's graphics are in its own frame and are placed like its pads.
- A polygon's `pts` may hold `(arc (start ...) (mid ...) (end ...))` among its `xy` corners: the side from the
  arc's start to its end is that arc, and a straight side joins it to the corner before and after. S: five polygons
  on the silkscreen and copper layers, filled and unfilled, one made of two arcs alone; equal to the films to the
  pixel at 5 µm.
- `gr_curve` is a cubic Bezier through its four points. The reader states it as 32 chords. F: 10 curves of one
  fixture, five of them on the outline, equal to the pixel at 25 µm. KiCad's own chord count: open.
- A graphic names one `layer` or several `layers`. On a mask layer it is wider by its `solder_mask_margin` on each
  side. F: one curve on front copper and mask.
- A graphic on a copper layer that states a `net` is copper of that net: a line is a track, a filled shape a pour.
  F: 3 shapes of one fixture, on its copper films.
- A pad that names a layer other than copper, mask and paste (`F.SilkS`, an adhesive or user layer) is drawn on it
  as it is. F: 109 pads of four fixtures, on their silkscreen films.
- A dimension of KiCad 6 on stores its two points, the `height` of its crossbar over them and a `style`. The lines
  follow: an extension line from each point, starting `extension_offset` from it and passing the crossbar by
  `extension_height`; the crossbar; two arrow lines of `arrow_length` at each end of the crossbar, 27.5 degrees
  either side of it (the fixtures' arrows point outward; `arrow_direction inward` is open). An `aligned` dimension moves the crossbar square to the line through its points; an
  `orthogonal` one measures along x (`orientation 0`) or y. The text is the `gr_text` inside, at its stored place.
  F: 53 aligned and 3 orthogonal dimensions of six fixtures, equal to the pixel, one of them inside a footprint
  (stored in board coordinates like the others).
- A dimension of KiCad 4 and 5 stores its seven lines (`feature1`, `feature2`, `crossbar`, four `arrow` lines) and a
  text position KiCad no longer uses: kicad-cli 10 sets the text along the crossbar, upright, its centre one text
  height and one line thickness above it. F: 3 dimensions of one fixture; their lines are equal to the pixel and the
  text sits where the film has it. The film's characters differ: section 7.
- Open and counted in the board's note: `leader`, `radial` and `center` dimensions (one each on one fixture), text
  boxes (1), tables (2) and barcodes (1). A dashed or dotted stroke (5 graphics of one fixture)
  is stated as a solid line and counted.
- Film check of this reader, both ways, on every film of every layer: 375 films of 14 boards, 364 equal to the pixel.
  The 11 others are pinned in the render test with their cause: the outline width above (1 film), dashed lines
  (2), markup (2), characters outside the font (3), knockout texts and a table (1), unread dimensions and
  variables (1), and the replacement font of section 7 (1).

## 7. What a kicad-cli plot does not prove

- Zone copper of a board saved by KiCad 4 or 5 (section 4).
- A text in a font the plotting machine lacks: kicad-cli substitutes another font (Lato and Audiowide on two fixtures).
- The value of a KiCad 4 or 5 dimension: kicad-cli 10 writes it anew in its own default unit ("1.9685 in" where the
  board stores "50.000 mm"). The document states the stored text.
- A shipped film can be older than its board: of five upstream film sets compared with the saved boards, two draw the
  same board and three do not.

## 8. Rules

`src/boards/kicad/rules.ts`. A board's rules are in up to three files: the board, the project file beside it
(`.kicad_pro`, JSON) and the custom rules file beside that (`.kicad_dru`). The reference for each fixture board is
KiCad's own output, kept in its `plots/`: the net class KiCad's Python resolves each net to, and the report of
`kicad-cli pcb drc`, which states the constraint behind each violation with its value.

- **Net classes of KiCad 6 on** are in the project file, `net_settings.classes`: `clearance`, `track_width`,
  `diff_pair_width` and `diff_pair_gap` become the rule values of the same meaning, and `via_diameter`, `via_drill`,
  `microvia_diameter` and `microvia_drill` are stated in `properties` under the column names of KiCad's net class
  table (Via Size, Via Hole, uVia Size, uVia Hole). A class that states a via size and hole also names the padstacks
  of the board's vias of that size as `viaPadstacks`. `diff_pair_via_gap` has no column and is left out.
- **The class named `Default`** is every net no other class has. Its values are the document's `defaults`, and it is
  no entry of `netClasses`.
- **Members.** KiCad 6 lists a class's nets in the class (`nets`). KiCad 7 on assigns by net,
  `netclass_assignments` (net to one class name in KiCad 7, to a list from KiCad 8), and by pattern,
  `netclass_patterns`. A pattern is read two ways, and a net is a member when either matches its whole name: as a
  wildcard, where `*` is any run of characters, `?` any one and every other character itself, and as a regular
  expression. A net may be in several classes. X: the classes of all 4,104 nets of 16 fixture boards are the ones
  KiCad names. One board's patterns are regular expressions (`/USB/OTG_D[MP]`), and the same board has a pattern
  that only a wildcard reads (`/DDR/DDR_~{RE*}`). Of the memberships the
  480 patterns of the fixtures give, 146 come from both readings, 96 from the wildcard reading alone and 100 from
  the regular expression alone, and KiCad names every one. A regular expression that matched part of a name would
  add members KiCad does not name on three boards, so the match is of the whole name.
- A net assigned to a class the project does not define keeps the assignment: the class is stated with its members
  and no values. X: one fixture, 2 nets, which KiCad names `I2C,Default`.
- **Board constraints** are in the project file, `board.design_settings.rules`. `min_track_width` is
  `minTrackWidth` of `defaults`; the others are `properties` of `defaults` under the labels of KiCad's Constraints
  page (Minimum clearance, Copper to hole clearance, and so on). X: 137 violations on the fixture boards state a
  constraint the document states, each with the same value (hole clearance, edge clearance, annular width,
  connection width, through hole, via diameter, text height, text thickness). 141 clearance violations of 3 boards
  state the larger class clearance of their two nets.
- A constraint a project does not state is KiCad's own default, which no file holds. The document states what the
  files state. X: 271 violations on the fixture boards cite such a value.
- **KiCad 4 and 5** keep classes in the board, `(net_class NAME "description" (clearance ...) (trace_width ...)
(via_dia ...) (add_net ...))`, and the least sizes in its `setup` (`trace_min`, `via_min_size`, `via_min_drill`,
  `uvia_min_size`, `uvia_min_drill`). Such a board is read from itself, also where a project file is beside it. X:
  one KiCad 4 fixture's project file says an edge clearance of 0.075 mm and KiCad's check of the board cites 0.5 mm,
  so KiCad does not take that board's constraints from the project file. The three fixtures of these versions have
  the `Default` class alone; a second class in such a board (corpus: 3,656 boards have `net_class`) is read as
  written and is unproven. O
- **Custom rules** (`.kicad_dru`): each `(rule NAME (constraint KIND (min V) (opt V) (max V)) (condition "...")
(layer L))`. A rule sets rule values where all of these hold: its condition is absent (the whole board),
  `A.NetClass == 'X'` or `A.hasNetclass('X')` (one class), or `A.NetName == 'N'` (one net); its layer is absent, a
  copper layer, `outer` or `inner`; and its constraint is `track_width`, `clearance` (min), `diff_pair_gap`,
  `diff_pair_uncoupled` (max) or `length` (min, max). A value for some layers is stated as a map of layer to value
  beside the class value on the others. A rule's value is over the class's own, and a later rule is over an earlier
  one. A rule with a part other than constraints, condition and layer (a `severity`) sets no value. A rule with any
  part the keys cannot state is also stated whole, as its text, in `properties` of `defaults` under its name.
  X: 100 violations of two fixture boards cite a custom rule of one net class, and each states the value the
  document has on that class: a clearance on the outer and on the inner layers (72, over the class's own
  clearance), a least track width on the outer layers (12) and a greatest length (16). 81 more cite a rule the
  document states as text (a courtyard condition, a skew). The order of two rules for the same class and layer is
  not cited by any violation and stays unproven. Corpus: 1,086 custom rules files; their constraints by count are
  clearance 2,276, hole_size 1,942, track_width 1,146, hole_clearance 963.
- **Read and unproven.** A class's track width, differential pair width and gap, and via sizes come from the same
  class record as its clearance, which is proven. KiCad's check cites a constraint only where a board breaks it,
  and no fixture board breaks one of these, so nothing of KiCad's output states them.
- **Differential pairs.** KiCad pairs nets by their names when it routes and stores no pair. The document states
  none; a class's `diffPairWidth` and `diffPairGap` are on the class.
- A board of KiCad 6 on with no project file beside it states no rules, and the rules note says so. A project
  file that is not one JSON object is said to be unreadable, with the same result. The note also
  says when no custom rules file is beside the board.

## 9. The corpus read end to end

Every file named `.kicad_pcb` of the corpus was read by the reader and its document checked against the schema:
33,282 files.

- **Read: 33,076**, each a valid Universal Board document, with no crash. By the release its stamp falls in or
  after: KiCad 4 and older 1,139, KiCad 5 2,939, KiCad 6 6,629, KiCad 7 6,781, KiCad 8 7,629, KiCad 9 7,187,
  KiCad 10 765, and 7 with no stamp. 8,584 of them have no part and no net, 6,594 being the header KiCad writes
  for a new project.
- **Refused in plain words: 206.** 66 Git LFS pointers, 62 fragments with footprints and no layer table, 29 files
  cut short or damaged, 24 that do not start as a board, 21 with the markers of an unfinished merge, 4 empty.
- **Left out and counted.** 29,054 boards have nothing left out. The kinds, by the boards that hold one, with the
  count of the sweep before the outline, text, polygon and opening rules of this page were added:

  | Kind                                                                | Boards | Items  | Boards before | Items before |
  | ------------------------------------------------------------------- | ------ | ------ | ------------- | ------------ |
  | Texts stated without the lines that draw them                       | 1,683  | 14,623 | 4,507         | 42,430       |
  | Outline lines and arcs that close no shape                          | 1,125  | 45,122 | 1,878         | 259,143      |
  | Dashed or dotted lines, stated solid                                | 635    | 5,642  | 635           | 5,642        |
  | Zones with no stored fill                                           | 418    | 7,382  | 418           | 7,382        |
  | Text boxes, dimensions, tables and barcodes                         | 389    | 1,666  | 389           | 1,666        |
  | Pads with no name                                                   | 207    | 3,817  | 207           | 3,817        |
  | Mask or paste openings of polygon and custom pads                   | 26     | 574    | 359           | 21,836       |
  | Parts of custom pads: unfilled with no line width, or a point short | 25     | 618    | 206           | 16,509       |
  | Fills stored as segments                                            | 12     | 14     | 12            | 14           |
  | Zone fills the reader cannot state                                  | 12     | 71     | 12            | 71           |
  | Pad figures and drawings on a layer the board does not have         | 11     | 12,278 | 11            | 12,278       |
  | Vias whose hole size the file does not state                        | 8      | 201    | 8             | 201          |
  | Pads with a figure of their own on each layer                       | 3      | 503    | 3             | 503          |
  | Arcs, curves or polygons with a point missing                       | 1      | 2      | 132           | 7,322        |
  | Vias between layers the board does not have                         | 1      | 468    | 1             | 468          |
  | Curves of the board outline                                         | 0      | 0      | 46            | 485          |

- **Rules.** 30,708 boards state rules. 1,567 boards of KiCad 6 on have no project file beside them, and 17 have
  one that is not readable JSON. 1,040 boards have a custom rules file, 7,357 rules in all, 7,292 of them stated as
  text (on 568 boards) because a part of the rule has no rule key. 89 boards assign a net to a class defined
  nowhere.
- **Time and memory** (an Apple M-series laptop). Half of the boards read in 7 ms or less and 99 in 100 in under
  0.4 s, eight processes side by side; the whole corpus takes 1,089 s of reading. The five largest files, 84 to
  88 MB, read in 3.6 to 4.7 s with a peak of 2.1 to 3.6 GB of memory, the document's schema check included. The
  slowest board, 20 MB with 7,680 components, takes 6.3 s. The outline is joined through an index of its ends, in
  time that grows with the number of lines: two boards of 3,000 to 20,000 open outline lines went from 6.6 and
  5.9 s to 0.1 and 0.6 s.
- **What the sweep changed in the reader.** A copper layer renamed in a KiCad 4 or 5 board (section 3, Layers), a
  pad or drawing on a layer the board does not have, a class assignment to the empty name, a line width below
  zero, and the fragment with no layer table each produced a document the schema refused, on 224 boards in all.
  Each now reads or is refused in plain words, with a test built from a file written for it.

## Open questions

0. An arc whose `mid` is on the arc and away from its middle: KiCad draws another arc through the same ends (one
   specimen arc); KiCad writes the middle itself, and the reader takes the circle through the three points.
   A custom pad's primitive with no `fill` word in a board older than KiCad 6, and a line of no width in a custom
   pad under a mask margin: no film. KiCad's chord count for a curve. What KiCad builds from an outline its check calls malformed. Whether an
   unfilled part of a custom pad with no line width is copper.

1. A real board with a hole offset on a pad turned inside its footprint (the rule is specimen-only).
2. A paste ratio stated by a pad or a footprint on a fixture board (pads of the polygon pad specimen state one);
   the paste opening of a custom pad with a paste margin (one fixture
   pad has one, a margin of -1 mm that leaves nothing of its 0.6 mm shapes, and its paste film is empty there; the
   reader states no opening where the shrink is at least half the shape's smallest extent, and counts any other).
3. A via pad kept by a track end under unused layer removal; a pad's chamfered or custom figure for one layer, and
   a trapezoid's mask opening wider than itself (the trapezoid one fixture pad states for its back layer is on its
   copper and mask films, with a mask margin of zero); a micro via with no `drill`; via openings of a board whose plot option says its vias are on the mask (no fixture).
4. The stamp at which each syntax change of section 2 happened.
5. Stored zone fill of KiCad 4 and 5 boards, with no film of the era that matches a board.
6. Tabs, knockout, the characters fewer than ten corpus boards hold, a small group inside a small group, the bar
   over an italic text; text boxes, tables, barcodes; leader, radial and centre
   dimensions; dashed and dotted strokes; which source of a text variable wins.
7. Fills stored as segments (12 corpus boards). A line width below zero (4 corpus boards), which the reader
   states as zero.
8. Rules: the order of two custom rules for the same class and layer. A class's track width, pair width and gap
   and via sizes in KiCad's own output. Letter case in a class pattern. A KiCad 4 or 5 board with a second net
   class. The constraints of a custom rule that have no rule key (hole size, hole clearance, edge clearance and
   others). Legacy `.pro` project files beside KiCad 4 and 5 boards: what rules they hold.
