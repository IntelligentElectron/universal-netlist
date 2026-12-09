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
| Layers, from the matrix (§5)                             | Read. Thickness and material are not read yet.      |
| Outline, from the board step's profile (§6)              | Read.                                               |
| Steps and panels (§7)                                    | The board step is read. A panel is named in a note. |
| Copper, holes, cuts and drawings (the layers' features)  | Not read yet.                                       |
| Components, nets, footprints and padstacks               | Not read yet.                                       |
| Texts, attributes                                        | Not read yet.                                       |
| Rules                                                    | A job holds none (§8).                              |

A board tool says the same in its `notes`.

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
job. A zip lists its files at its end, so it is read whole (the largest job archive is 9.8 MB as a
zip and 11.7 MB as a tgz).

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
| `BOARD` / `ROUT`             | 42           | 5              | no layer: cuts                             |

- A layer's name is the row's `NAME`, as the matrix writes it. O
- The specification also defines the type `MIXED`, a copper layer of signals and planes. No corpus
  or fixture job has one; the reader states it as `copper`, from the specification alone.
- The copper layers of a job are the copper layers of its source board, in number, in planes and in
  negative layers, on the five fixtures compared: 4 with 2 negative planes, 4 with none, 6 with 2
  planes, 14 with 8 planes, 4 with none. R
- `POLARITY=NEGATIVE` on a copper row is `negative: true`: the figures on the layer are copper
  removed. Corpus: 7 rows, all `POWER_GROUND`. Fixtures: 7 rows in 4 copies, all written by older
  Altium releases. R (the source `.PcbDoc` states the same planes as negative, 2 fixtures)
- `DIELECTRIC_TYPE` is `CORE` or `PREPREG`, and `Prepreg` from one tool: corpus 37, 57 and 5 rows.
  It is `dielectricType`. One fixture names a layer `core` and states `Prepreg` for it; the
  document states what the key says. O
- `START_NAME` and `END_NAME` on a drill or rout row name the layers the holes run between: corpus,
  103 of 123 drill rows and 16 of 42 rout rows state both. The reader keeps them for the holes. O
- A solder mask, a paste or a silkscreen layer above the first copper row is on the top side, and
  one below the last copper row on the bottom. Where a job has one of a kind on each side, each is
  the other's `opposite`, as are the first and the last copper layer. O
- No job has a stackup file (`matrix/stackup.xml`): corpus 0, fixtures 0. Thickness, where a job
  states it, is in the attributes of each layer, which the reader does not read yet.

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

**Open: a profile drawn outside the board's edge.** On the NFC-WISP fixture the profile measures
85,450 by 53,784 µm, and the outline of the `.PcbDoc` beside the job 84,650 by 53,000 µm: the
profile runs about 0.4 mm outside the board's edge on every side, with the corners of a line traced
at a width. The reader states the profile as the job has it. The films of the same board will show
which of the two the fabricator's data draws; until then the difference is recorded here and not
explained.

**Open: an outline in two parts.** One Allegro fixture's source board states two outline areas (its
design outline and a cutout), and the job's profile is one island with no hole. The cutout is to be
looked for in the job's rout layer when the features are read.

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

## 9. The corpus read end to end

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

## Open questions

- A profile drawn outside the board's edge (§6).
- An outline in two parts on the source board and one in the job (§6).
- `UNITS=INCH`, `U IN` and `U INCH` against independent output (§4).
- Panels (§7), and the job with several steps that repeat nothing.
- An archive that holds two jobs: the reader refuses it; a way to name the job inside it is not
  designed.
