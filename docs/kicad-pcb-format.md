# KiCad `.kicad_pcb` file format

How a KiCad board file is read into the Universal Board (`docs/schemas/universal-board.md`) by
`src/boards/kicad/document.ts`, and what was measured to decide each rule. Counts marked "corpus" come from a
collection of over 33,000 boards. Counts marked "lower bound" matched a token followed by a space on one line, and
miss the files that write the token alone on a line.

## What the reader states today

| Part of the board                                      | State                                                          |
| ------------------------------------------------------ | -------------------------------------------------------------- |
| Layers and stackup (section 3, Layers)                 | Read.                                                          |
| Outline (section 3, Outline)                           | Read, except curves and polygons with arcs, which are counted. |
| Components, nets, footprints and padstacks (section 3) | Read. Pads with a figure per layer are stated by their first.  |
| Copper: tracks, vias, zones (section 4)                | Read. Graphics drawn on copper layers are not.                 |
| Mask, paste, drawings and texts (sections 3 and 5)     | Measured, not read yet.                                        |
| Rules                                                  | Not measured yet.                                              |

A board tool says the same in its `notes`, with the counts of what the board holds.

## How to read this document

KiCad documents the syntax itself: the s-expression introduction
(https://dev-docs.kicad.org/en/file-formats/sexpr-intro/) and the board format
(https://dev-docs.kicad.org/en/file-formats/sexpr-pcb/). This page does not repeat them. It states how a board is
drawn from its file, which the syntax pages do not say, and each statement carries its evidence:

- **F** film: compared with KiCad's own plot of the same file (kicad-cli 10.0.8, `plots/` in each fixture).
- **X** export: compared with another kicad-cli export (position file, drill file, the attributes a film carries).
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
  Open: primitives that are arcs, curves, rings or polygons with arcs (none on the fixtures).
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
- The physical layers are the entries of `(setup (stackup ...))`, top to bottom: each layer of the table it names,
  with its thickness and material, and between the copper layers the dielectrics, named `dielectric N`, with their
  thickness, material, `epsilon_r`, `loss_tangent` and `core` or `prepreg`. A file without the block states its
  copper layers only, top to bottom with `B.Cu` last. O
- A dielectric of several sheets lists each sheet's values after the word `addsublayer`, and the reader states one
  dielectric layer a sheet, the later ones named `dielectric N (2)` and on. One fixture has two such dielectrics;
  corpus: 45 boards. O
- A copper layer's type word is the designer's label: `signal` 62,648, `power` 2,592 (on 1,377 boards), `mixed` 854,
  `jumper` 161 (corpus, lower bounds). A `power` layer is drawn positive like any other, so it is no plane.

### Outline

- The outline is the graphics on `Edge.Cuts`, the board's and the footprints', chained end to end into closed rings; a
  ring inside another is its cutout. A rectangle, a circle and a polygon are each a ring of their own. Corpus: over
  1,000 boards draw a circle on the outline layer. F: on 13
  boards every end point the outline film draws is a vertex of the document's outline and the reverse; 43 arcs have
  the film's centre and direction.
- A footprint's outline graphics are placed like its pads (Placement and the two sides). F: one fixture's connector
  footprint draws a slot of two lines and four arcs, which is on the film where the document has it.
- Two boards have joints whose ends are 1 nm and 33 nm apart (one joint each). The reader joins ends up to 1 µm
  apart, a reading tolerance, and the film shows one closed outline on both. KiCad's own joining distance: open.
- The render test (`test/integration/board-render.test.ts`) draws the outline of each of the 14 fixture boards from
  the document and compares it with the film at 25 µm a pixel. 11 films agree with no differing pixel either way.
  One board has no graphics on `Edge.Cuts`: its film draws nothing and the document states no outline. One film has
  1,171 pixels the document lacks: five Bezier curves (`gr_curve`), which the reader counts and does not state yet.
  One film has 216 pixels fewer than the document: the footprint's slot above is drawn 10 µm wide on the film and
  the test draws every outline at the board's 120 µm. F
- An arc in the older form (centre, first point, angle) on the outline: read as clockwise on the page for a positive
  angle; 676 corpus boards have the form and no fixture outline does. Open.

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
  covered; what its own era's plot option did is open.
- Corpus: `(tenting front back)` 5,284 boards, `(tenting none)` 54, one side alone 13, the form with `yes` and `no`
  495; `remove_unused_layers yes` 263 boards; `filled_areas_thickness no` 14,968 boards. A board older than KiCad 6
  whose zones say `filled_areas_thickness no` is read with its fills as stored, with no stroke: no fixture has one,
  open.
- A zone fill on a mask or paste layer is an opening of that layer (46 fills of one fixture, equal on its paste
  films). The reader states it as a figure drawn on the layer.
- Film check of this reader, both ways, 25 µm a pixel: 34,958 segments, 5,935 arcs, 8,242 vias and 2,039 fills on
  68 copper films. 58 films equal to the pixel; no film lacks a pixel of the document; the 10 others hold graphics drawn on copper (9 films) and the trapezoid above (1), which the reader does not state yet.
- Teardrops, hatched fills (402 boards) and fills stored as segments (12 boards, no fixture): not measured yet.

## 5. Text

A text in KiCad's built-in stroke font is drawn from one table and one rule. F: all 4,275 visible stroke texts of ten
fixture boards, 217,448 strokes, are on their films with both ends within 2 µm and the same line width; files from
KiCad 4 to KiCad 10.

- A glyph is straight strokes on a lattice of 1/21 of the font size, x scaled by the width and y by the height, with
  its own advance. Curves are short straight strokes. 95 characters, 788 strokes.
- Evidence per character: F for space, the digits, A to Z, a to z except j and q, and `% & ( ) + , - . / _ ~`; S for
  `! " # $ ' * : ; < = > ? @ [ \ ] ^` backtick `j q { | }`.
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
- Open: overbar, subscript and superscript markup, tab, text variables beyond reference and value, text boxes,
  knockout text, dimension texts, characters above U+007E (3 texts here), texts in an outline font (`render_cache`
  polygons; 2,182 corpus boards).

## 6. What a kicad-cli plot does not prove

- Zone copper of a board saved by KiCad 4 or 5 (section 4).
- A text in a font the plotting machine lacks: kicad-cli substitutes another font (Lato and Audiowide on two fixtures).
- A shipped film can be older than its board: of five upstream film sets compared with the saved boards, two draw the
  same board and three do not.

## Open questions

0. Bezier curves and polygons with arcs on the outline layer (5 curves on one fixture); how KiCad turns a curve into
   lines is to be measured from the film. KiCad's joining distance for outline ends. An outline arc in the older form.

1. A real board with a hole offset on a pad turned inside its footprint (the rule is specimen-only).
2. A paste ratio stated by a pad or a footprint; mask and paste of polygon pads; a via's mask opening (tenting).
3. A via pad kept by a track end under unused layer removal; a pad's trapezoid, chamfered or custom figure for one
   layer; a micro via with no `drill`; via openings of a board that states no tenting, as its own era plotted them.
4. The stamp at which each syntax change of section 2 happened.
5. Stored zone fill of KiCad 4 and 5 boards, with no film of the era that matches a board.
6. Text markup, tabs, text boxes, knockout, dimensions, characters past ASCII.
7. Fills stored as segments (12 corpus boards).
8. Legacy `.pro` project files beside KiCad 4 and 5 boards: what rules they hold.
