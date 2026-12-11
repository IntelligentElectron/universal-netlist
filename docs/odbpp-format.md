# ODB++ job format

How an ODB++ job is read into the Universal Board (`docs/schemas/universal-board.md`) by
`src/boards/odbpp/`, and what was measured to decide each rule. Counts marked "corpus" come from a
collection of 88 published jobs (86 after the two archives of section 2 that hold two jobs each),
written by ten tools. Counts marked "fixtures" come from the 13 job copies of 11 designs under
`test/fixtures/odbpp`.

## What the reader states today

| Part of the job                                          | State                                               |
| -------------------------------------------------------- | --------------------------------------------------- |
| The job as files: folder, archive, compressed files (§2) | Read.                                               |
| Units (§4)                                               | Read.                                               |
| Layers, from the matrix (§5)                             | Read, with thickness and material (§16).            |
| Outline, from the board step's profile (§6)              | Read.                                               |
| Steps and panels (§7)                                    | The board step is read. A panel is named in a note. |
| Copper, holes and drawings (the layers' features)        | Read (§9 to §11), each under its net (§13).         |
| Nets, components, footprints, padstacks across layers    | Read (§13).                                         |
| Planes on negative layers                                | Read (§13): a pour, antipads and thermals.          |
| Cuts: slots and cutouts of a rout layer                  | Read (§14).                                         |
| Texts                                                    | Read as their records; their lines are open (§15).  |
| Attributes of parts and features                         | Surveyed (§17); `PRP` records are properties (§13). |
| Rules                                                    | A job holds none (§8).                              |

A board tool says the same in its `notes`, with a count of each kind of feature it left out.

## How to read this document

The ODB++ Design format specification is public (https://odbplusplus.com/design/our-resources/) and
is the reference for the syntax. This page does not repeat it. It states how real jobs are written,
which differs from tool to tool, and each statement carries its evidence:

- **R** reader: compared with the board the job was written from, read by that format's own reader
  (`.PcbDoc`, `.brd`, `.kicad_pcb`).
- **T** tool: compared with the output of an independent tool for the same bytes (`uncompress`,
  `tar`, `unzip`).
- **O** observed: seen in the files, with a count, and not yet compared with independent output.

## 1. A job

A job is a tree of files under one folder, the job's root. The root holds `matrix/matrix`, and
beside it `steps/`, `misc/`, `fonts/`, `symbols/` and often `input/` and `user/`.

- `matrix/matrix` is in every job: corpus 86 of 86, fixtures 13 of 13. It is the one file the
  reader requires, and a folder or an archive is a job when it holds it. O
- `misc/info` is absent from 10 corpus jobs and 4 fixture copies, all written by older Altium
  releases. Such a job states no version, no units and no producing tool. O
- Versions stated in `misc/info` (`ODB_VERSION_MAJOR`, `ODB_VERSION_MINOR`): corpus 6.1 (3 jobs),
  7.0 (14), 7.8 (2), 8.0 (18), 8.1 (39). Fixtures 7.0, 7.8, 8.0 and 8.1 (6). The reader decides
  from what a file holds and never from the version. O
- `misc/info` is `KEY=VALUE` lines; one tool writes `KEY = VALUE`, with spaces. O
- File and folder names are lower case in the tree and upper case in the matrix on many jobs
  (`NAME=PCB` for the folder `steps/pcb`). The reader compares names without case. O
- Lines end with a line feed, or with a carriage return and a line feed (the DipTrace fixture and
  one Altium fixture). O

### The producing tool

`misc/info` names the tool in `ODB_SOURCE` and the application that last saved the job in
`SAVE_APP`. The document states the tool as `metadata.origin.source.producer`: `ODB_SOURCE`, or
`SAVE_APP` where it is the same name with a version after it.

| `ODB_SOURCE`                   | `SAVE_APP`                        | `producer`                     |
| ------------------------------ | --------------------------------- | ------------------------------ |
| `Altium Designer`              | `Altium Designer 24.9.1.31`       | `Altium Designer 24.9.1.31`    |
| `KiCad EDA`                    | `KiCad EDA 10.0.8`                | `KiCad EDA 10.0.8`             |
| `Xpedition Layout`             | `Xpedition Layout XENTP2504`      | `Xpedition Layout XENTP2504`   |
| `DipTrace`                     | `DipTrace 3.0.0.2`                | `DipTrace 3.0.0.2`             |
| `Cadence Allegro extract file` | `ODB++ Cadence Allegro 2409.0000` | `Cadence Allegro extract file` |
| `Cadence Allegro extract file` | `ODB++ Viewer 9.4`                | `Cadence Allegro extract file` |
| `Autodesk Fusion Electronics`  | empty                             | `Autodesk Fusion Electronics`  |
| `flux.ai`                      | `flux.ai`                         | `flux.ai`                      |

The second Allegro row is why `SAVE_APP` alone is never taken: a job opened and saved in a viewer
names the viewer there. A job with no `ODB_SOURCE` states no producer. O

## 2. How a job is stored

### 2.1 Folder or archive

A job is published as a folder, or as an archive of one. Corpus: 37 folders, 27 `.tgz`, 23
`.zip`, 1 `.tar`. Fixtures: 4 folders, 5 `.zip`, 4 `.tgz`.

- An archive holds the job's root as its one top folder, or the job's own folders at its top:
  fixtures, 7 and 2 (the latter written by KiCad and by flux.ai). The reader finds the root by the
  path of `matrix/matrix`, wherever it is. O
- One job read from its folder, its `.zip` and its `.tgz` gives the same files with the same text
  and the same document (the Infinity ESC fixture, 51 files). T
- A tar header of a folder may state a size, though no bytes follow it: one fixture archive
  writes `420` on each folder. The reader takes bytes after the header of a file only. T (`tar`
  lists the same 51 files)
- An archive may hold more than one job: 2 corpus `.zip` archives each hold two, a board and its
  panel, side by side. A board is one job, so the reader refuses the archive and names the jobs'
  folders. A job inside another job's folder is part of the outer one. O
- The document states the archive's extension as `metadata.origin.source.fileType`: `.zip`,
  `.tar`, or `.tgz`, which also stands for `.tar.gz`. A job in a folder states none.
- An archive cut short is refused: a gzip stream that ends early, a tar stream that ends inside a
  file, a zip without its list of files. Read on, it would give a board with some of its files
  missing. No corpus or fixture archive is cut.

### 2.2 Recognising an archive

`list_boards` tells a job from any other archive by reading as little as settles it. A tar stream
names its files in order: of 31 real `.tgz` archives of a job, 28 show `matrix/matrix` in their
first 64 KiB and 3 in their first 1 MiB; the one `.tar` shows it in its first 1 MiB. An archive
that shows fifty files and none under `matrix/`, `steps/`, `misc/`, `fonts/` or `symbols/` is not a
job.

A zip lists its files at its end. The listing reads a zip's first four bytes, which say it is a
zip, and its last 64 KiB, which hold the end record and the list of files; where the list is
longer, it reads the last bytes again at the length the end record states. The files themselves are
never read. Measured on 863 real zip archives (28 of them jobs, the rest Gerber sets, libraries and
other project files, 536 MB in all, the largest 43.7 MB): every one was settled from its tail, 3
needed the second read, the longest list of files is 148 KiB, and 46 MB were read in all, most of
it archives smaller than 64 KiB.

### 2.3 Files stored compressed

Any file of a job may be stored compressed under its name with `.Z` added. Two things carry that
name:

- the output of Unix `compress` (LZW, magic `1F 9D`): 21 files in the corpus jobs kept as folders;
- a zip archive that holds the one file (magic `PK`): 106 files in the corpus, and all 42 of the
  DipTrace fixture.

The reader tells them by their first bytes and reads the file under its own name.
`src/boards/odbpp/lzw.ts` decodes the first kind. T: it gives the same bytes as `gzip -dc` on the 21
corpus files, and the bytes `uncompress` gives on files written by `compress` for the purpose. Two
of those are in `test/odbpp`, one of them at a 12-bit code width that empties its table on the way,
which the decoder must follow.

A `.sum` file beside a file is its checksum. The reader does not read it.

## 3. Two text forms

- A structured file (`matrix/matrix`, `stephdr`, `misc/info`) holds `KEY=VALUE` lines and blocks
  `NAME { ... }` of such lines.
- A line file (`profile`, `features`, `eda/data`, `components`) holds one record a line, its
  fields separated by spaces. `#` starts a comment. `;` ends a record's fields and starts its
  attributes (`S P 0;;ID=36334`).

## 4. Units

A file states its own units, in one of three ways, and they apply to that file:

| Form              | Step profiles, corpus | Fixture copies | Fixtures that write it                             |
| ----------------- | --------------------- | -------------- | -------------------------------------------------- |
| `UNITS=MM` line   | 33                    | 6              | Altium 24.9, Allegro (8.1), KiCad, Fusion, flux.ai |
| `UNITS=INCH` line | 14                    | 1              | Xpedition                                          |
| `U MM` line       | 4                     | 1              | Allegro (7.0)                                      |
| `U INCH` line     | 11                    | 0              | none                                               |
| `U IN` line       | 1                     | 1              | DipTrace                                           |
| none              | 35                    | 4              | older Altium                                       |

A file with none of them is in inches, the specification's default.

- No units, read as inches: the Infinity ESC job's outline is 36,703 by 51,562 µm, and so is the
  outline of the `.PcbDoc` it was written from. R
- `UNITS=MM`: the outline agrees with the source board on three fixtures (an Altium board at
  54,991 by 71,120 µm, an Allegro board at 76,500 by 69,000 µm, a KiCad board at 14,000 by
  16,000 µm). R
- `U MM`: the outline agrees with the source `.brd` on one fixture (90,170 by 95,885 µm). R
- `UNITS=INCH` and `U IN` give boards of 100.0 by 35.0 mm and 15.24 by 15.24 mm on their one
  fixture each, which no reader of a source board confirms yet. `U INCH` is in no fixture. O
- `UNITS=` in `misc/info` is not what the files go by: of the 76 corpus jobs with a `misc/info`, 27
  have no `UNITS` key in it and 3 an empty one. The reader takes units from each file. O

## 5. The matrix: layers

`matrix/matrix` holds one `STEP` block for each step and one `LAYER` block for each layer, the
layers numbered by `ROW` from the top of the board to the bottom.

### Rows

| `CONTEXT` / `TYPE`           | Rows, corpus | Rows, fixtures | In the document                            |
| ---------------------------- | ------------ | -------------- | ------------------------------------------ |
| `BOARD` / `SIGNAL`           | 261          | 45             | a `copper` layer                           |
| `BOARD` / `POWER_GROUND`     | 61           | 17             | a `copper` layer with `plane: true`        |
| `BOARD` / `DIELECTRIC`       | 169          | 23             | a `dielectric` layer                       |
| `BOARD` / `SOLDER_MASK`      | 176          | 26             | a `soldermask` layer                       |
| `BOARD` / `SOLDER_PASTE`     | 141          | 25             | a `paste` layer                            |
| `BOARD` / `SILK_SCREEN`      | 161          | 26             | a `silkscreen` layer                       |
| `MISC` / `DOCUMENT`          | 511          | 87             | a `drawing` layer                          |
| `BOARD` / `DOCUMENT`         | 5            | 0              | a `drawing` layer                          |
| `BOARD` / `MASK`             | 8            | 0              | a `drawing` layer                          |
| `BOARD` / `CONDUCTIVE_PASTE` | 6            | 0              | a `drawing` layer                          |
| `MISC` / `SIGNAL`            | 3            | 0              | a `drawing` layer: it is outside the board |
| `BOARD` / `COMPONENT`        | 150          | 26             | no layer: the parts of one side            |
| `BOARD` / `DRILL`            | 123          | 14             | no layer: holes                            |
| `BOARD` / `ROUT`             | 42           | 5              | a `drawing` layer: its lines are the cuts  |

- A layer's name is the row's `NAME`, as the matrix writes it. O
- The specification also defines the type `MIXED`, a copper layer of signals and planes. No corpus
  or fixture job has one; the reader states it as `copper` with `use: "mixed"`, from the
  specification alone.
- The copper layers of a job are the copper layers of its source board, in number, in planes and in
  negative layers, on the five fixtures compared: 4 with 2 negative planes, 4 with none, 6 with 2
  planes, 14 with 8 planes, 4 with none. R
- `POWER_GROUND` is a plane and no designer's label. KiCad labels a copper layer `signal`,
  `power`, `mixed` or `jumper` and draws all four alike; the fixture board with two inner layers
  labelled `power`, exported by `kicad-cli pcb export odb` (KiCad 10.0.8), has four rows of type
  `SIGNAL` and none of type `POWER_GROUND`. So KiCad does not carry its label into the row type,
  and a `POWER_GROUND` row stays `plane: true`, as the source boards of the fixtures above have
  it. T (1 board, 4 rows)
- `POLARITY=NEGATIVE` on a copper row is `negative: true`: the figures on the layer are copper
  removed. Corpus: 7 rows, all `POWER_GROUND`. Fixtures: 7 rows in 4 copies, all written by older
  Altium releases. R (the source `.PcbDoc` states the same planes as negative, 2 fixtures)
- `DIELECTRIC_TYPE` is `CORE` or `PREPREG`, and `Prepreg` from one tool: corpus 37, 57 and 5 rows.
  It is `dielectricType`. One fixture names a layer `core` and states `Prepreg` for it; the
  document states what the key says. O
- `START_NAME` and `END_NAME` on a drill or rout row name the layers the holes run between: corpus,
  103 of 123 drill rows and 16 of 42 rout rows state both. The document does not state the span
  yet: a hole is a padstack with no pads until the pads of each layer are joined to it. O
- A solder mask, a paste or a silkscreen layer above the first copper row is on the top side, and
  one below the last copper row on the bottom. Where a job has one of a kind on each side, each is
  the other's `opposite`. Each copper layer's `opposite` is the copper layer as far from the
  bottom as it is from the top, since a board turned over has its copper layers in the reverse
  order. R: on the two Altium and the two Allegro pairs the type, the plane and polarity flags and
  the `opposite` of every copper layer are those of the source board's document, 4, 4, 6 and 14
  layers, in the same order; on the two KiCad pairs the `opposite` of each of the 4 copper layers
  is the board's too. With the pairing, a test point on the bottom of the NFC-WISP board has the padstack the
  `.PcbDoc` gives it: its pad on the plane layer and its antipad on the signal layer.
- No job has a stackup file (`matrix/stackup.xml`): corpus 0, fixtures 0. Thickness, where a job
  states it, is in the attributes of each layer (§16).

### Where the outline goes

The matrix has no row for the outline. The document adds a layer of type `outline`, named
`outline`, after the matrix's layers, when the step has a profile.

## 6. The profile: the outline

`steps/<step>/profile` is a line file with one surface. `OB x y I` begins an island and `OB x y H`
a hole in the island before it; `OS x y` is a straight step, `OC x y cx cy Y|N` an arc to `x y`
around `cx cy`, clockwise for `Y`; `OE` ends the contour, which closes on its first point.

- The reader states each island as an area on the outline layer, and each hole as a void of it. A
  contour's last point repeats its first and is dropped; where the closing step is an arc, the
  first point carries it.
- Corpus, 98 step profiles: 91 hold one island and 7 hold none. 9 have holes and 22 have arcs. No
  profile holds two islands. O
- The outline's size agrees with the source board's on five fixtures (§4). R
- A step with no profile, or an empty one, has no outline: 1 corpus job that is read. O

### A profile drawn around the keep-out lines

On the NFC-WISP fixture the profile measures 85,450 by 53,784 µm, and the outline of the `.PcbDoc`
beside the job 84,650 by 53,000 µm: the profile runs about 0.4 mm outside the board's edge on every
side. The job's own layers say what the profile is:

| In the job                              | Extent, mm                       |
| --------------------------------------- | -------------------------------- |
| The rout layer's lines, at their centre | 0.00 to 84.66 by 0.00 to 53.01   |
| The keep-out layer's lines, at centre   | -0.27 to 84.90 by -0.25 to 53.25 |
| The same lines, at their outer edge     | -0.40 to 85.03 by -0.38 to 53.38 |
| The profile                             | -0.41 to 85.04 by -0.39 to 53.39 |

The keep-out lines are drawn 0.254 mm wide, 0.254 mm outside the board's edge. The profile is the
outer contour of those lines, which is why its corners are those of a line traced at a width. The
board's edge is the centre of the rout layer's lines, and it is the `.PcbDoc` outline to 20 µm.

The films confirm both layers: the job's keep-out layer, drawn from the document, is the keep-out
film of the same board with no differing pixel either way (§11). So this job's profile is larger
than the board by the keep-out margin, and the reader states the profile as the job has it: a
profile is the outline by the format's definition, and the cut path is in the document as the rout
layer's lines. The board's note says so, with the measured difference: on this job the profile lies
399, 382, 383 and 383 µm outside the rout path on the left, the bottom, the right and the top.

How often a profile differs from the cut path, across the corpus: 42 of 87 jobs have a rout row,
and 27 rout rows close a path around the board. On 24 the path's extent is the profile's to the
micrometre. On 3 it is not: this job (0.4 mm, the keep-out margin) and two copies of one job whose
profile lies 138 to 152 µm outside the path. One of the 24 also closes a second path 13 µm outside
the profile. O

**Open: an outline in two parts.** One Allegro fixture's source board states two outline areas (its
design outline and a cutout), and the job's profile is one island with no hole. The job's rout
layer is now read; the two have not been compared.

## 7. Steps and panels

A job holds one or more steps, each a folder under `steps/`. Corpus: 80 jobs with one step, 3 with
two, 3 with four.

- A step whose `stephdr` holds a `STEP-REPEAT` block repeats another step: it is a panel. The
  reader reads the one step that repeats nothing, and its note names the panels it left out.
  Corpus: 3 jobs hold a board step and a panel step. O
- Where more than one step repeats nothing, the job does not say which is the board, and the
  reader refuses it and names the steps. Corpus: 1 job, published in three forms, holds four steps
  of which one is a panel. O
- No fixture holds a panel, so no panel is compared with independent output. Panels are open.

## 8. Rules

A job describes the board as it is made. It holds attributes, and no design rule sets: no net
class, no clearance rule, no differential pair. `get_board_rules` answers with empty sections and
says so.

## 9. Features: what a layer draws

`steps/<step>/layers/<layer>/features` is a line file: a table of symbols (`$0 r10`), a table of
attribute names (`@0 .smd`) and of attribute text strings (`&0 ...`), then one record for each
feature. A user symbol is the same file under `symbols/<name>/features`.

| Record                                                      | Layer files, corpus | Layer files, fixtures | Read as                                            |
| ----------------------------------------------------------- | ------------------- | --------------------- | -------------------------------------------------- |
| `L xs ys xe ye symbol polarity dcode`                       | 2,628,585           | 221,011               | a line drawn with the symbol                       |
| `P x y symbol polarity dcode turn`                          | 587,941             | 75,972                | the symbol placed at a point                       |
| `A xs ys xe ye xc yc symbol polarity dcode cw`              | 106,569             | 1,008                 | an arc around `xc yc`, clockwise for `Y`           |
| `S polarity dcode` ... `SE`                                 | 32,280              | 3,188                 | a surface: islands and their holes, as a profile's |
| `T x y font polarity turn xsize ysize width 'text' version` | 204                 | 0                     | a text (§15)                                       |

- Every record of every layer file is one of these five: no other record occurs. O
- Coordinates are in the file's units (§4). A symbol's sizes are in mils where the file is in
  inches and in micrometres where it is in millimetres; a symbol may state its own with `I` or `M`
  after its name (823 and 816 symbols in the corpus).
  - Inches and mils: every film of the NFC-WISP job (§11). T
  - Millimetres and micrometres: every layer of one Altium job against its `.PcbDoc` (§11). R
  - `I` and `M` on a symbol: read from the specification; no film covers a job that writes them.
- A pad's turn is one number, 0 to 7 (quarter turns, and from 4 the same mirrored), or `8 angle`
  and `9 angle` (any angle, and the same mirrored). The specification states the turn as
  clockwise. Fixtures: 6 designs write `8` or `9`, 5 the single number, and every symbol they turn
  looks the same turned either way (rectangles and ovals by quarter turns, squares by 45
  degrees), so no fixture decides the direction, nor the mirror's axis. Read from the
  specification; open. The pads of the six jobs with a source board beside them were compared pin
  by pin with that board's document (§13): 5,718 pads, every one the same shape and extent, which
  proves the quarter turns (width and height exchanged) and leaves the direction open, because
  the only four pads turned off the axes with unequal sides are written as surfaces by their job.
- A symbol may be resized (`-1 symbol factor` in place of the symbol's index). No corpus or
  fixture job does it; such a pad is counted as left out.
- An arc that ends where it begins is a full circle. T (the circles of the NFC-WISP silkscreen
  films)
- A surface contour of one `OC` that ends where its `OB` begins is a whole circle: the reader
  states it as two half arcs. The Allegro jobs write every clearance of a pad in a plane this
  way, a hole of the plane's surface (840 on `GND_L2` of the parallella job, as many as the
  `.brd`'s plane has voids). A contour of one point would leave the hole out and the plane over
  the pad. S
- After `;` a record states attributes, `0=3,1=0,2`, each number before `=` an index into the
  file's attribute names. One tool separates them with spaces. The attributes are not in the
  document yet, apart from `.drill` (§11).
- A feature of polarity `N` erases what is drawn before it. Corpus: 3,987 features, all in the
  one job that is refused for its steps (§7), and 1,236 surfaces on two copper layers of one job
  that is read, each a surface record with no island contour. No fixture has one. The reader
  counts such a feature as left out; the Universal Board has no figure that erases.
- A surface record with no contour is a feature like any other: the net data names a feature by
  its place in the file (§13), so the reader keeps its place. Fixtures: 8 such records. O

## 10. Symbols

A symbol's name states its shape. Every symbol table of every features file, 99 job copies:

| Form                             | Symbols | Job copies | In the document                                |
| -------------------------------- | ------- | ---------- | ---------------------------------------------- |
| `r<d>`                           | 8,001   | 99         | a `circle`                                     |
| `rect<w>x<h>`                    | 4,884   | 90         | a `rectangle`                                  |
| `rect<w>x<h>xr<r>`               | 1,009   | 49         | a `roundrect`                                  |
| `s<side>`                        | 895     | 76         | a `rectangle` of equal sides                   |
| `oval<w>x<h>`                    | 526     | 49         | an `oval`                                      |
| a user symbol                    | 285     | 18         | its own features (below)                       |
| `donut_r<od>x<id>`               | 19      | 7          | a `polygon`: a circle with a round void        |
| `oct<w>x<h>x<corner>`            | 12      | 3          | a `polygon` of eight sides                     |
| `rect<w>x<h>xr<r>x1234`          | 12      | 1          | a `roundrect`: the list names all four corners |
| `thr<od>x<id>x<angle>x<n>x<gap>` | 10      | 2          | the pieces of a ring cut by `n` gaps: areas    |
| `donut_rc<w>x<h>x<line>xr<r>`    | 8       | 6          | a `polygon`: a rounded rectangle with a void   |
| `di<w>x<h>`                      | 6       | 1          | a `polygon` of four sides                      |

- Circles, rectangles, squares, ovals and round thermals are on the NFC-WISP films, and the first
  four on the layers of the job compared with its `.PcbDoc` (§11). T and R
- Rounded rectangles, `oct`, `di`, `donut_r` and `donut_rc` are read from the specification: the
  two jobs with an independent drawing use none. The
  ends of a thermal's pieces are cut straight along the gap; the specification rounds them for
  `thr`. O
- A user symbol's name is a folder under `symbols/`. Altium writes a rectangle turned by an angle
  as a user symbol named after it (`rect31.4961x66.9291_315`), a file of one surface. A user symbol
  of one area is a `polygon` pad of that outline (the turned rectangles of the NFC-WISP films, T);
  any other is the lines and areas of its features.
- One job draws 28 lines with a circle of a negative size (`r-5`). They are counted as left out.
- A pad of a symbol with a size of zero (`r0`) is counted as left out: 456 pads in 8 corpus
  entries.

## 11. The layers' features in the document

A job states no net and no component in its layers' features: those are in `eda/data` and the
component layers (§13), which say whose each feature is. This table is what a feature is where the
net data names it for no pin and no via; a job with no net data is read by it alone, with every
conductor under the empty net name and each pad and each hole a padstack placed on its own.

| Layer                         | Lines and arcs        | Surfaces | Pads                                   |
| ----------------------------- | --------------------- | -------- | -------------------------------------- |
| a copper layer                | tracks                | pours    | a padstack with a pad on that layer    |
| a negative copper layer       | drawings on the layer | drawings | drawings: the pad's outline            |
| a solder mask or paste layer  | drawings on the layer | drawings | a padstack with a figure on that layer |
| a silkscreen or drawing layer | drawings on the layer | drawings | drawings: the pad's outline            |
| a rout layer (§14)            | a slot, a cutout      | drawings | drawings: the pad's outline            |
| a drill layer                 | a slotted hole        | left out | a hole: a padstack with a `drill`      |

- A line drawn with a circle is a line of that width with round ends, and one drawn with a square
  a line with square ends (144 lines in the corpus). No job draws a line with any other symbol.
- The figures of a negative layer are copper removed, so they are the layer's drawings, as the
  schema has them. The figure a pin or a via removes is on its padstack, as an antipad or a
  thermal (§13).
- A drill layer's pad is a hole of the symbol's diameter. A line is a slot: its `width` is the
  run plus one tool. Corpus: 58,527 pads, 65 lines and 14 arcs on drill layers; the arcs are
  counted as left out.
- `.drill` on a hole is `0` for plated, `1` for not plated and `2` for a via. This is the
  specification's order, checked against each layer's `tools` file where a tool of the hole's
  size is in it: `1` with a `NON_PLATED` tool on 793 holes, `2` with a `VIA` tool on 40,071, `0`
  with a `PLATED` tool on 6,605. On 64 holes `0` meets a tool marked `NON_PLATED`; the reader
  goes by the attribute. Seven of them are on a fixture with its `.brd` beside it, the pins of
  three connectors with a pad on all 16 copper layers, and the `.brd` states all seven plated: the
  attribute is right and the tools file wrong. R (7 of 7) A hole with no `.drill` (883) is stated
  as plated; every tool found for one is `PLATED`.
- A rout layer's lines are the cuts, each as wide as its tool (§14). Corpus: 10,196 lines, 472
  arcs and 63 pads on rout layers.

### Proof

`test/integration/board-render.test.ts` draws each layer from the document on a grid of 25 µm
pixels and compares it, both ways, with an independent drawing of the same layer.

The NFC-WISP job against the eleven Gerber films written from the same board (inches, mils):

| Films                                                                      | Result                                            |
| -------------------------------------------------------------------------- | ------------------------------------------------- |
| Top and bottom copper, both masks, both pastes, both silkscreens, keep-out | no differing pixel either way (9 films)           |
| The inner signal layer                                                     | 85,660 pixels the job draws and the film does not |
| The negative plane                                                         | 57,142 pixels the film draws and the job does not |

- The inner layer: the film leaves out the pads nothing connects to, and the job states every
  pad. The job's layer and the `.PcbDoc`'s, drawn with all its pads, have no differing pixel.
- The plane: the film fills the inside of a slot cut through the board (one area, 1.57 by
  23.5 mm). The job draws the pullback around the slot on the plane and the slot on its rout
  layer, where the reader states it as a void of the outline (§14).

One Altium job against the `.PcbDoc` it was written from (millimetres, micrometres), ten layers:
four copper, two masks, two pastes and two silkscreens have no pixel the board draws and the job
does not, with the board's inner layers drawn without their unconnected pads, which this job
leaves out. The job draws 126,839 pixels more on the top silkscreen: three texts the board's
reader states without the lines that draw them.

The Infinity ESC job is no proof of features: it was written from another revision of the board
than the `.PcbDoc` and the films beside it (261 tracks on its top layer against 312), though its
outline is the same.

## 12. The corpus read end to end

Every read validates against the Universal Board schema. The 83 entries read hold 11,990 nets,
10,007 components on 1,809 footprints, 3,780 padstacks, 324,298 tracks (229,019 under a net),
62,262 padstacks placed on their own (43,885 under a net), 19,975 pours (17,503 under a net) and
2,441,497 drawings, 204 of them texts (2 entries), and all 83 read in 9.5 s. 82 entries state
components and 81 nets; one job holds no net data. 53 entries state a thickness on 339 layers,
24 of them on copper (§16). Left out, by cause: 1,236 features that erase (1), 456 pads of no
size (8), 28 lines drawn with a symbol of a negative size (2), 14 arcs on a drill layer (1).

Every corpus entry was listed and then read. Entries: 90, of which two pairs name the same archive.

| Result                                                    | Entries |
| --------------------------------------------------------- | ------- |
| Listed by `list_boards` as `ODB++`                        | 90      |
| Read as a board                                           | 83      |
| Read, with an outline                                     | 82      |
| Read, beside a panel step                                 | 3       |
| Refused: the archive holds two jobs (2 archives)          | 4       |
| Refused: three steps that could each be the board (1 job) | 3       |
| Failed in any other way                                   | 0       |

## 13. Nets, components, footprints and padstacks

`steps/<step>/eda/data` holds the nets and the packages, and each component row's
`layers/<row>/components` the parts of one side. Corpus: 82 of 87 jobs hold all of them. Fixtures,
13 job copies: 2,086 nets, 1,451 components, 354 packages; 8,203 pin subnets, 5,397 via subnets,
14,198 trace subnets and 949 plane subnets.

### The records

| Record                                              | Read as                                                           |
| --------------------------------------------------- | ----------------------------------------------------------------- |
| `LYR name ...`                                      | the layer names a feature reference counts into, in lower case    |
| `NET name`                                          | a net; `$NONE$` is the features of no net                         |
| `SNT TOP T\|B component pin`                        | a pin of the component at that place in the side's file           |
| `SNT VIA`, `SNT TRC`, `SNT PLN ...`                 | a via, a run of trace, a plane area of the net                    |
| `FID C\|L\|H layer feature`                         | a feature of the subnet: the layer, and its place in the file     |
| `FGR TEXT`                                          | a group of text features; it ends the subnet before it            |
| `PKG name pitch xmin ymin xmax ymax`, `PIN name...` | a package and its pins                                            |
| `CMP package x y turn mirror refdes part`           | a part (components file); `PRP name 'value'` a property of it     |
| `TOP pin x y turn mirror net subnet name`           | a pin of the part: where it is, and the net by its place in `NET` |

- `FID` counts the feature records of the layer's file from 0, each `L`, `P`, `A`, `S` and `T`
  one, and a surface with no contour one too. Every reference of every fixture job lands on a
  feature this way. O
- A net's name is the rest of the line up to `;`: 233 fixture nets carry attributes after it.
- The features after `FGR TEXT` are the lines of the job's texts. They follow the last subnet of
  the last net and belong to none.
- A pin subnet and the `TOP` record of the same pin name the same net on every fixture pin. O
- Matrix rows are named in either case and `LYR` in lower case: names are compared without case.

### What a feature becomes

The reader goes through each layer's features as §11 states, with the subnet that names the
feature deciding whose it is:

- A line, an arc or a surface of a trace or plane subnet is a track or a pour under that net.
- The features of one via subnet are one padstack: its hole, its pad on each layer, and what it
  removes from each plane. It is placed under the net at the hole's point. Fixtures: 5,359 via
  subnets hold one hole and pads at one point; 7 hold pads and no hole; 31 hold nothing.
- The features of one pin are one pad of the part's footprint. Where a pin has two features on a
  layer, or two holes, each point is a pad of its own under the pin's name (4 fixture pins, one
  tool). A pin with no feature is a pad with no figure at the pin's point (116 fixture pins).
- A surface of one area that a pin names is a pad of that outline (128 pin pads of one tool).
- A pad feature on a negative layer that a pin or a via names is on that padstack: a round
  thermal (`thr...`) under `thermals`, any other figure under `antipads`. A thermal is stated as
  the Altium reader states one, so one plane reads alike from a board and from its job: a polygon
  whose outline is the ring's outer circle and whose void is the copper that stays, the disc
  inside the ring and the spokes.
- A feature no subnet names keeps the reading of §11, under no net.

### Footprints

A package's own pin positions are not what the board shows on every tool: on two tools some parts
that are not turned have pins at other points than their package's (13 and 3 fixture parts). The
pads on the layers are the board. So a footprint is built from the pads of each part's pins,
taken back into the part's frame, and two parts of one package share a footprint where their pads come out
alike. It is named after the package; where one package gives two sets of pads, the second is
named `name (2)`.

- A pad's point is rounded to a hundredth of a micrometre: two files of a job state one point
  apart by less.
- A pad at a quarter turn with every figure around its origin is stated without the turn, with
  width and height exchanged, so a part turned a quarter shares its footprint with one that is
  not.
- Result on the six jobs with a source board: 39 footprints against 47 on one, 12 against 11, 29
  against 28, 25 against 21, 11 against 11 and 8 against 5. The source counts a footprint for
  each library name and the job one for each package and set of pads.

### A part's side and turn

- A part is on the first copper layer where its component row is above the first copper row of
  the matrix, and on the last where it is below.
- The file's angle is clockwise for a part on the top: 309 turned fixture parts fit it and no
  other reading. O
- A part on the bottom whose mirror flag is `N` turns counter-clockwise by the file's angle, seen
  from the top, with its footprint mirrored left to right. 58 fixture parts fit this alone and
  470 this and another reading; the parts of four tools.
- A part on the bottom whose mirror flag is `M` turns by 180 degrees less the file's angle. Two
  tools write `M`, and only on the bottom: KiCad and DipTrace. R on KiCad: 12 of 12 bottom parts
  have the rotation of the `.kicad_pcb`, three of them at 0 and 180 degrees, which the other
  reading puts half a turn off. DipTrace (1 fixture part, 7 corpus parts) is read by the same
  rule with no source board to prove it: open.
- The mirror flag is no marker of the side: Altium, Allegro, Fusion and Xpedition write `N` on
  every bottom part (652 fixture parts).

### A pin's name

`TOP` ends with the pin's name. One tool writes it as the part and the pin, `C23-1`, while its
package names the pin `1`: the reader takes the package's name there, so a pin is named as its
source board names it. A pin with no name takes the package's, and with neither its number.
Fixtures: 1,878 pins of four job copies are written `refdes-pin`; 4 pins of one job carry another name
than the package's and keep their own.

### Planes

A negative layer is copper as wide as the board, and the job names its net nowhere: no subnet
names the plane's surface. The net is the net of the holes that reach the plane, those with a
thermal on the layer or with nothing removed around them.

A job states a plane by what is removed from it, and the document states a pour by its outline.
The reader subtracts: the copper of a negative layer is the profile less every line and area the
layer draws, a line as the area its round pen covers, an arc as chords that lie within 1 µm of
it. Each piece of copper that is left is one pour, with the holes in it as its voids. The lines
and areas stay drawn on the layer as well, as the copper removed, which is how a board's own
reader states a plane. The antipad and the thermal of a hole are on its padstack and are not
subtracted, on a job and on a board alike.

Where the holes that reach a layer are of one net, each piece is a pour under that net. Where
they are of several, the plane is split, and a piece is under the net of the holes that lie in
it: a piece that holes of several nets reach, or none, is under no net, and the board's note
counts those.

- R: the NFC-WISP job's plane is one pour under `GND` of 1,850.6 mm². The `.PcbDoc` holds the
  plane's region, 1,942.1 mm², and draws on the layer a rectangle of removed copper inside it;
  its reader takes what the layer draws out of the region as this reader takes it out of the
  profile, and states one pour of 1,850.3 mm², within 0.3 mm² of the job's.
- R: the first plane of the Infinity ESC job is one pour under `GND` of 1,791.1 mm²; the
  `.PcbDoc`, of a later revision, states one pour of 1,791.0 mm².
  Its second plane is split into five pieces, under `VCC`, `12V`, `VDD`, `NetC43_2` and `5V`:
  the five nets the `.PcbDoc` states five pours under there.
- Corpus: 4 entries have a negative layer, 7 layers in all. Every piece of every one is under a
  net, and no subtraction failed.
- A hole is taken to reach every negative layer, whatever its span. Of 87 entries, 83 have a
  drill row and 63 of those state its span; 2 entries, one design, have a drill row that does not
  run from the first copper layer to the last, and 4 have a negative layer. No entry has both.
- What a job cannot give: the clearance around a hole that is connected by a thermal (the
  `.PcbDoc` states both an antipad and a thermal on such a hole, the job the thermal alone), and
  the pullback from the edge as a distance (it is drawn).

### Proof against the source boards

Each job with its source board beside it, both read into the document and compared:

| Job (tool)             | Nets with the same pins | Components: same place, side and rotation | Pins: pad at the same point | Pads: same shape and extent |
| ---------------------- | ----------------------- | ----------------------------------------- | --------------------------- | --------------------------- |
| NFC-WISP (Altium)      | 113 of 114              | 141 of 141                                | 461 of 461                  | 457 of 461                  |
| AMDS (Altium)          | 24 of 24                | 33 of 33                                  | 121 of 121                  | 121 of 121                  |
| PC069C (Allegro)       | 123 of 123              | 193 of 193                                | 992 of 992                  | 992 of 992                  |
| Parallella (Allegro)   | 1,222 of 1,222          | 451 of 451                                | 3,889 of 3,889              | 3,889 of 3,889              |
| IR thermometer (KiCad) | 33 of 33                | 20 of 20 (3 places 5 µm apart)            | 87 of 87                    | 87 of 87                    |
| COB mezzanine (KiCad)  | 65 of 65                | 10 of 10 (5 places 5 µm apart)            | 168 of 168                  | 168 of 168                  |

- NFC-WISP: the board has one more pin on `GND` and one more part, a part with no pad in the
  job. Its four pads that differ are rectangles turned 45 degrees on the board and surfaces in
  the job, the same figure on the films (§11).
- The Allegro jobs hold parts the boards do not name, 4 and 17, each written `NO_REFDES+n`.
- KiCad writes a job to 10 µm, which is where the 5 µm come from. The round rectangles of both
  jobs, 20 pads, have the board's radius.
- Vias under a net: the same number on all six (109, 31, 549, 2,055, 0 and 98).
- The flux.ai job against the IPC-D-356 netlist written with it: 24 of 24 nets have the same
  number of vias, 258 in all. The job puts every pin on `$NONE$` (426 pins), and the netlist
  writes the same pads as `N/C`: the two agree, and this tool's jobs state no pin of any net.
- The Infinity ESC job is of another revision than its `.PcbDoc` (116 parts against 122) and is
  no proof.

### Where a job's document differs in shape from its board's

The Universal Board is one schema: a fact is under the same key from a job and from the board. The
documents of the six pairs were compared key by key. These differences remain, each with its
reason:

| Key                       | From the job                                                   | Reason                                                                      |
| ------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `layers`                  | the job's row names; dielectric rows where the matrix has them | the matrix names layers its own way (§16 for thickness)                     |
| `layers[].thickness`      | absent in a job with no dielectric row or a weight in ounces   | §16                                                                         |
| `layers[].material`       | absent from Altium and Allegro jobs                            | those tools write no `.material`                                            |
| `footprints`              | one for each set of pads, named after the package              | a package's pins are not the board's pads on every tool (above)             |
| `footprints[].drawings`   | absent; the figures are on the board's layers                  | a job draws silkscreen and courtyard on the layer, under no part            |
| `components[].properties` | `part` and the `PRP` records                                   | a job holds no other field of a part                                        |
| `padstacks`               | one for each distinct set of figures; numbered names           | a job holds no padstack names                                               |
| `padstacks[].antipads`    | absent on a hole with a thermal                                | the job draws the thermal alone                                             |
| `copper[net].tracks`      | one track for each line or arc on two tools                    | those tools write a path as separate lines (2,421 against 1,062 on one job) |
| `drawings`                | a text without `shapes`, `lineWidth` and `justify`             | §15                                                                         |
| `drawings.outline`        | the profile, which one job draws around the keep-out lines     | §6; the note states the difference from the cut path                        |
| `rules`                   | absent                                                         | a job holds none (§8)                                                       |

## 14. A rout layer: slots and cutouts

A rout layer holds the paths a router's tool runs along, at the tool's centre. The reader joins
the lines and arcs that meet end to end into paths, and states each path under the key the other
readers state the same cut:

| Path                                                          | Stated as                                             |
| ------------------------------------------------------------- | ----------------------------------------------------- |
| one line on its own                                           | a slot: a padstack with a `slot`, placed under no net |
| closed, inside the outline, and no void of the profile        | a void of the outline                                 |
| closed, inside the outline, and a void of the profile already | nothing more: the outline states it                   |
| closed around the board, its extent the profile's             | nothing more: the outline states it                   |
| closed around the board, another extent than the profile's    | drawings on the layer, and the difference in the note |
| anything else (an open path, a pad)                           | drawings on the layer                                 |

- A slot is plated where its line carries `.rout_plated` or a `.drill` that says so, and is not
  plated otherwise: a rout is a cut through the finished board. Read from the specification;
  no fixture has a routed slot. Corpus: 54 lines on their own, and 30 padstacks
  with a slot across the entries read.
- A path counts as around the board where its extent covers more than half of the profile's.
- R: the NFC-WISP job's rout layer closes one path inside the board, 2.6 by 24.5 mm, which its
  profile does not hold. The `.PcbDoc` states the same cutout, as a second area of its outline.
- Corpus: 306 closed paths inside a board are voids of the profile already, and 1 is not.

## 15. Texts

A `T` record is a text: its place, the name of a font, a turn, an x size and a y size, a width
factor and the string. The job holds the font as a file, `fonts/<name>`: for each character the
lines that draw it, in a cell whose sizes the file states (`XSIZE`, `YSIZE`, `OFFSET`).

The document states a text as its record does: `text`, `x`, `y`, `height` (the y size),
`charWidth` (the x size), `rotation`, `mirrored` and `font`. It does not state `shapes`,
`lineWidth` or `justify`: what they would say depends on readings no file here proves.

- Corpus: 204 `T` records, in 2 entries that are one design twice, written by one tool, 102 on
  each: 51 on a silkscreen layer and 51 on a document layer. Fixtures: 0. Every other job draws
  its texts as lines (§13, the features after `FGR TEXT`). O
- Every job has `fonts/standard`; 3 entries have a second font. O
- No film and no source board of the same layout is published with that design, so nothing shows
  where the lines of a text fall. What the records themselves show, on the 51 silkscreen texts,
  each the reference designator of a part: 30 have their place at the part's own x in the text's
  frame, with the part 1.6 y sizes below; the other 21 have the part half a y size above their
  place, at a distance along the text that varies (0.175 x sizes to the right on 6 of the 9 texts
  of three characters, 0.325 to the left on 6 of the 12 of two). Half a y size on all 21 fits a
  place on the text's lower edge and a text one y size high. Nothing here fixes the place along
  the text. O
- Open: the point of a text its place names, the advance, the scale from the font's cell to the
  sizes, and the width of the pen from the width factor.

## 16. Thickness and material

Each layer has a file `attrlist` of `name = value` lines beside its features. Four of its
attributes describe the layer as built: `.layer_dielectric`, `.copper_weight`,
`.dielectric_constant` and `.loss_tangent`; one tool adds `.material`. The file's lengths are in
the unit its own `UNITS` line states, or the job's (`misc/info`) where it has none, or inches.

What the attributes mean differs by the tool that wrote them, so the reader states what the
fixtures prove and leaves the rest out:

| Layer                                     | Stated                                                          | Proof                                                                                               |
| ----------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| a dielectric row                          | `thickness` from `.layer_dielectric`; constant, loss, material  | 5 of 5 rows on the PC069C `.brd`, 3 of 3 on AMDS, 3 of 3 on the COB mezzanine to the job's rounding |
| a solder mask row                         | the same, in a job that has dielectric rows                     | 2 of 2 on AMDS and on the COB mezzanine                                                             |
| a copper row, millimetres                 | `thickness` from `.copper_weight`, in micrometres, from 5 µm up | 6 of 6 on PC069C, 4 of 4 on the COB mezzanine, 4 of 4 on AMDS to the job's rounding                 |
| a copper row, inches                      | none: the weight is in ounces                                   | below                                                                                               |
| any row, no dielectric rows in the matrix | none                                                            | below                                                                                               |

- A value of 0, and a material written `not_specified`, state nothing.
- KiCad rounds a thickness to a hundredth of a millimetre: the COB mezzanine's prepreg is 196 µm in
  the `.kicad_pcb` and `0.20` in the job. Altium rounds a copper thickness of 35.0012 µm to
  `35.001`. The document states what the job holds. R
- A copper row's `.layer_dielectric` is ignored. Altium writes there the thickness of the
  dielectric under the layer, the same number as the next dielectric row; KiCad writes the copper's
  own thickness, rounded (`0.03` beside a weight of `35.0`); Allegro writes 0. O
- A weight in ounces has no thickness the job holds. Two Altium jobs in inches, beside their
  `.PcbDoc`: `0.9929078` is 35.56 µm and `1.00496454` is 35.9918 µm, 35.814 µm to the ounce on
  both. Other tools write weights such as `1.03783` and `0.875563`, and no source board is
  published with those jobs. Open.
- A weight under 5 in a file in millimetres is no thickness in micrometres. Two tools write such
  values: one writes `1.0` beside a `.layer_dielectric` of `0.03` on the same copper row, the
  other `0.0350012`. They read as ounces and as millimetres, and no source board proves either. O
- A job with no dielectric row keeps its dielectrics on the copper rows: the two Altium jobs of
  this kind have, on each copper row, the thickness of the dielectric under it, and on the last
  the thickness of the bottom solder mask (7 of 7 values and 2 of 2 on the two `.PcbDoc` files).
  Another tool's jobs of this kind have 1 mil there on both layers of a board 39 mil thick, so the
  reading does not hold for every job without dielectric rows, and nothing in a job says which
  kind it is. The document states no thickness for such a job. Open.
- Corpus: 57 of 83 entries have dielectric rows; 53 state a thickness, on 339 layers, and 24 of
  them a copper thickness. `.board_thickness`, on the job, is not stated: one of the two Altium
  jobs counts the solder masks in it and the other does not. O

## 17. Attributes of parts and features

A components file and a features file each declare attribute names (`@0 .comp_mount_type`) and
text values (`&0 chip`), and a record names them by number after a `;`. An attribute's kind (a
flag, a number, one of a list of options, a text) is defined by the tool that wrote the job and
is not in the job: no entry holds an attribute definition file.

The reader uses the feature attributes that decide what a feature is: `.drill` and `.rout_plated`
(§11, §14). It states a part's `PRP` records as properties (§13). The other attributes of a part
are not stated:

| Attribute           | Entries (of 100, fixtures included) | Parts  | Values as written                             |
| ------------------- | ----------------------------------- | ------ | --------------------------------------------- |
| `.comp_mount_type`  | 85                                  | 11,077 | a whole number: `0`, `1`, `2`                 |
| `.comp_height`      | 68                                  | 9,047  | a number, in a unit the record does not state |
| `.comp_type2`       | 7                                   | 1,298  | a whole number                                |
| `.package_type`     | 7                                   | 1,298  | a whole number                                |
| `.placement_layer`  | 4                                   | 430    | a whole number                                |
| `.no_pop`           | 2                                   | 2      | no value: a flag                              |
| `.comp_height_area` | 1                                   | 28     | a whole number                                |

- Open: what each number names (an option of a list, or a text of the file's `&` table), the
  unit of `.comp_height`, and whether `.no_pop` is a part left off the board. No fixture pair has
  been compared on them.
- The job's and the step's own attributes (`misc/attrlist`, `steps/<step>/attrlist`) are settings
  of the manufacturing tools: empty or a default in nearly every entry. They are not stated. O

## Open questions

- A text's lines (§15), a copper weight in ounces and the thickness of a job with no dielectric
  row (§16), and the attributes of a part (§17).
- An outline in two parts on the source board and one in the job (§6).
- The direction of a pad's turn and the axis of its mirror, on a symbol that shows it (§9): no
  fixture pad is turned off the axes with unequal sides and written as a symbol.
- Features that erase (§9), in the two jobs that have them.
- `oct`, `di`, `donut_r`, `donut_rc` and the ends of a thermal's pieces against a film or a
  source board (§10): no fixture pin has a pad of these symbols.
- The rotation of a bottom part with the mirror flag on a DipTrace job (§13).
- A routed slot against a source board (§14).
- A job with a blind or buried drill row beside a negative layer (§13): no published job has both.
- Arcs on a drill layer (§11).
- `UNITS=INCH`, `U IN` and `U INCH` against independent output (§4).
- Panels (§7), and the job with several steps that repeat nothing.
- An archive that holds two jobs: the reader refuses it; a way to name the job inside it is not
  designed.
