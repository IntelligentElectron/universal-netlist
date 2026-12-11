# Cadence Allegro `.brd` file format

A specification of the binary board database that Cadence Allegro PCB Editor writes. Cadence does not publish this format.

## How to read this document

| Marker | Meaning |
| --- | --- |
| plain statement | A fact. |
| **Unknown.** | Not known. The text says exactly what is missing. |
| **Unconfirmed:** | A likely reading that is not proven. |
| Known values: …; meaning unknown | Values that occur, whose meaning is not known. |
| † | Not verified against real files. |

- **Byte order:** little-endian. A "word" is 4 bytes.
- **Doubles:** stored as two 32-bit halves, high half first (§6).
- **Record offsets:** hex, counted from the record's type byte (`+0x00`). The word index follows when the offset is 4-byte aligned, as in `+0x14 (w5)`.
- **Header offsets:** absolute file offsets.
- **Coordinates and dimensions:** signed 32-bit board units. The header gives the unit and divisor (§6).
- **Layout families** are named by the file's magic, not by the Allegro release (§1.1).

| Label | Magic `& 0xFFFFFF00` |
| --- | --- |
| g≤12 † | major ≤ `0x0012` |
| g13.00, g13.04, g13.0C, g13.10, g13.15 † | `0x001300xx` … `0x001315xx` |
| g14.00 | `0x00140000` |
| g14.04 | `0x00140400`–`0x00140700` |
| g14.09 | `0x00140900`, `0x00140E00`, `0x00141100`, `0x00141200` |
| g14.14 | `0x00141400`, `0x00141500`, `0x00141700` |
| g15.00 | `0x00150000` |
| g15.02 | `0x00150200` |
| g16.01 | `0x00160100` |

The release that last saved a file is in the header's version string (§1.2). One release can write more than one family.

## Reading a file, in order

1. **Magic:** read the u32 at `0x00` and pick the layout family (§1.1). Reject unknown families.
2. **Header:** read units, divisor, the header list table, the layer map, the sector grid and the block-end word (§2).
3. **String table:** read the id → text table that follows the header (§3).
4. **Records:** walk them back to back, from the first 4-byte boundary after the string table up to the block-end word − 1. Each record's type byte selects its size rule (§4, §5a, §5b). No record can be skipped without knowing its type.
5. **Attachments:** walk the `0x3B` attachment chain from the block-end word − 1 to the end of the file (§4, §16).
6. **Index:** build the key → record index. Keys are unique within a file (§4).
7. **Objects:** follow the header lists and the records' own chains to build the objects (§5a–§16).

## Allegro's type dictionary

Allegro names its element types in a 62-entry table indexed by `type & 0x7F`. The long names below are Allegro's own; the short names appear where Allegro gives one. Type `0x3E` has no name in that table. "Occurs" says whether the type is known to occur in `.brd` files.

| Type | Allegro name | Short name | What it is | Occurs | § |
| --- | --- | --- | --- | --- | --- |
| `0x01` | ARC SEGMENT | | Arc piece of a line, cline or outline | yes | 5a, 6 |
| `0x02` | OBSTACLE HOLE | | Unknown. | not known to occur | 5a |
| `0x03` | ATTRIBUTE | | Property value on an object | yes | 5a, 13 |
| `0x04` | BRANCH | | Connected piece of a net | yes | 5a, 12 |
| `0x05` | CONNECT LINE | CLINES | Routed trace; owns its segments | yes | 5a, 12 |
| `0x06` | COMPONENT DEFINITION | COMP_DEF | Part definition | yes | 5a, 11 |
| `0x07` | COMPONENT INSTANCE | REF_DES | Part instance (reference designator) | yes | 5a, 11 |
| `0x08` | COMPONENT PIN DEFINITION | COMP_PINDEF | Pin of a part definition | yes | 5a, 11 |
| `0x09` | CONNECTION | | Explicit connectivity edge | yes | 5a, 12 |
| `0x0A` | DRC ERROR | DRC_ERRORS | DRC marker | yes | 5a, 15 |
| `0x0B` | EXTERNAL REFERENCE | | Unknown. | not known to occur | 5a |
| `0x0C` | FIGURE | FIGURES | Drill-legend figure | yes | 5a, 15 |
| `0x0D` | SYMFIX PIN | PINS | Pin of a symbol definition | yes | 5a, 11 |
| `0x0E` | FILLED RECTANGLE | FILLED_RECTS | Filled rectangle | yes | 5a, 6 |
| `0x0F` | FUNCTION DEFINITION | | Gate of a part definition | yes | 5a, 11 |
| `0x10` | FUNCTION INSTANCE | FUNC_DES | Gate of a part instance | yes | 5a, 11 |
| `0x11` | FUNCTION PIN DEFINITION | | Pin of a gate (name, use) | yes | 5a, 11 |
| `0x12` | FUNCTION PIN INSTANCE | | Binds a gate pin to a placed pad | yes | 5a, 11 |
| `0x13` | CLASS-CLASS ENTRY | | Unknown. | not known to occur | 5a, 14 |
| `0x14` | LINE | LINES | Graphic line; owns its segments | yes | 5a, 6 |
| `0x15` | HORIZONTAL LINE SEGMENT | | Straight segment, horizontal | yes | 5a, 6 |
| `0x16` | ODD-ANGLE LINE SEGMENT | | Straight segment, any other angle | yes | 5a, 6 |
| `0x17` | VERTICAL LINE SEGMENT | | Straight segment, vertical | yes | 5a, 6 |
| `0x18` | MEMORY HOLE | | Unknown. | not known to occur | 5a |
| `0x19` | MEMORY SHORT HOLE | | Unknown. | not known to occur | 5a |
| `0x1A` | CROSSTALK RELATION | | Unknown. | not known to occur | 5a, 14 |
| `0x1B` | NET | NETS | Net | yes | 5a, 12 |
| `0x1C` | PAD STACK | | Padstack definition | yes | 5a, 10 |
| `0x1D` | PHYSICAL CONSTRAINTS | | Physical constraint set | yes | 5a, 14 |
| `0x1E` | NET ELECTRICAL CONSTRAINTS | | Electrical constraint set; topology text | yes | 5a, 14 |
| `0x1F` | NET SPACING CONSTRAINTS | | Spacing constraint set, per layer | yes | 5a, 14 |
| `0x20` | PATCH SET | | Hatch pattern of a shape | yes | 5b, 8 |
| `0x21` | PARAMETER | | Typed parameter block, by subtype | yes | 5b, 16 |
| `0x22` | RATSNEST TPOINT | | Unknown. | not known to occur | 5b |
| `0x23` | RATSNEST | | Unrouted pin-to-pin connection | yes | 5b, 12 |
| `0x24` | RECTANGLE | RECTS | Unfilled rectangle | yes | 5b, 6 |
| `0x25` | ROOT | | Unknown. | not known to occur | 5b |
| `0x26` | RELATION | | Links related objects | yes | 5b |
| `0x27` | SECTOR TABLE | | Spatial index; last record | yes | 5b, 17 |
| `0x28` | SHAPE | SHAPES | Shape: outline, fill, keepout | yes | 5b, 8 |
| `0x29` | STAND-ALONE PIN | PINS | Pin of a drawing (`.dra` only) | `.dra` only | 5b |
| `0x2A` | SUBCLASS TABLE | | Layer list of a class | yes | 5b, 9 |
| `0x2B` | SYMBOL DEFINITION | SYMBOLS | Footprint definition | yes | 5b, 11 |
| `0x2C` | GROUP | | Named group (xnet, pin pair, table, …) | yes | 5b |
| `0x2D` | SYMBOL | SYMBOLS | Placed footprint | yes | 5b, 11 |
| `0x2E` | T | | Tee junction | yes | 5b, 12 |
| `0x2F` | PADSTACK REFERENCE | | Padstack alias | yes | 5b, 10 |
| `0x30` | TEXT | | Text placement | yes | 5b, 7 |
| `0x31` | TEXT LINE | | Characters of a text | yes | 5b, 7 |
| `0x32` | SYMBOL PIN | PINS | Placed pad | yes | 5b, 11 |
| `0x33` | VIA | VIAS | Via | yes | 5b, 12 |
| `0x34` | VOID | VOIDS | Hole in a shape | yes | 5b, 8 |
| `0x35` | ECL | | One per file | yes | 5b |
| `0x36` | DATABASE TABLE | | Typed table, by discriminator | yes | 5b |
| `0x37` | DATABASE LIST | | Member-list container | yes | 5b |
| `0x38` | ARTWORK FILM | | Film | yes | 5b, 15 |
| `0x39` | ARTWORK BLOCK | | Film parameters | yes | 5b, 15 |
| `0x3A` | ARTWORK CLASS | | Layer of a film | yes | 5b, 15 |
| `0x3B` | DATABASE ATTACHMENT | | Named attachment, after the records only | yes | 4, 16 |
| `0x3C` | DATABASE FIXED LIST | | Key list | yes | 5b |
| `0x3D` | CROSS SECTION | | Unknown. The cross-section is in a `0x36` table (§9). | not known to occur | 5b, 9 |
| `0x3E` | – | | 44-byte record, g16.01 only | yes | 5b |

Allegro's database also has a field-name dictionary for its structures. Two examples are its grid settings (`number_x_grids`, `x_major_grid`, `x_origin`, …) and its allocator (`appl_mask`, `current_num_inuse`, `max_index_inuse`, `num_of_entries`, `timestamp`, `unique_id`). The complete dictionary is **Unknown.**

## Points that are easy to misread

Each section repeats the points that touch it, with more detail.

| Fact | § |
| --- | --- |
| The magic names a database generation and revision, not a release. `magic & 0xFFFFFF00` selects the layout family. Generation `0x15` is written by 23.1 and 25.1, and `0x16` by 25.1. No release is called 18.x. `0x1414`/`0x1415`/`0x1417` form g14.14, which sizes `0x1F` and `0x36` discriminator `0x05` differently from g14.09. 17.4 writes both. | 1 |
| In `.brd` and `.dra` files the string table is at `0x1200`, with its count at `0x194` (`0x34` in g15.00, g15.02 and g16.01) and entries `[u32 id][NUL text padded to 4]`. `.psm` and `.pad` start the table at `0x5F8`. A second word gives the table's byte length (`0x198` / `0x38`). String ids share the key space. The first record starts at the first 4-byte boundary after the table. | 2, 3 |
| Header list descriptors start at `0x3C` (`0x60` in g15.00, g15.02 and g16.01), and each is a `[sentinel][head]` pair. The sentinel is `B + i`, with `B` ∈ {1, 101, 4,097} varying per file. Every chain on the list ends by pointing at it. There are 23, 24 or 28 pairs, and pair 20 is not a list. | 2 |
| Records run back to back on 4-byte boundaries, from the end of the string table to the end-of-stream word − 1. A chain of `0x3B` attachment records then runs to EOF. With correct sizes there is no zero padding. | 4 |
| Byte 0 is the type; byte 1 is 0, 2 or, rarely, `0x80` (on `0x2C` records). What 2 means is **Unknown.** | 4, 5a |
| The key is word 1, except `0x21` (word 2), `0x2A` (last word) and `0x35` (`+0x78`, w30). Word 1 of `0x21` is its length. `0x27` and `0x3B` are keyless, and `0x3B` never occurs inside the record stream. | 4 |
| Keys are unique. A duplicate key means the framing is wrong. | 4 |
| Record sizes change at g13.04, g13.0C, g13.10, g13.15, g14.04, g14.09, g14.14, g15.00, g15.02 and g16.01. | 4, 20 |
| `0x27` ends one byte before the offset at header `0x18C` (`0x28` in g15.00, g15.02 and g16.01). The byte at that offset − 1 is the `0x3B` tag of the first attachment. | 2, 4 |
| No `0x21` holds ZIP, zlib or XML data. Constraint Manager XML is in the `DBAttachFile` attachment (a ZIP), with a stale copy in `CMDBbase`. `CMFDBAttachment` is the Cadence material library. The binary records are authoritative. | 14 |
| The class table starts at `0x428`, with `[built-in subclass count][0x2A key]` per class, for 28 classes. Read from `0x42C`, each pair appears as `[0x2A key][next class's count]`. | 2, 9 |
| The first word of a layer entry is the name id. The second word is a flag word only in the ETCH list. The third word encodes a layer copy in the lists of classes 2, 3, 13, 16, 17 and 25. Entries before g13.10 are 36 bytes, with fields **Unknown.** † | 9 |
| `0x8000` marks a signal conductor. A plane carries `0x0100`, TOP adds `0x80000` and BOTTOM `0x100000`. **Unconfirmed:** `0x0800` means negative artwork; it is not known to occur. Seven more bits occur, with meaning **Unknown.** | 9 |
| Classes 5, 6, 12, 15, 18 and 19–24 share the ETCH list. | 2, 9 |
| Byte 2 is the class and byte 3 the subclass only on layered record types (§9.1). Elsewhere these bytes hold other things: the property code on `0x03`, side and layer on `0x2D`, symbol kind on `0x2B`, subtype on `0x21`, discriminator on `0x36`, and 0 plus flags on `0x01`/`0x15`–`0x17`. | 5a, 5b, 9 |
| User subclasses index the list from 0. Fixed subclasses are the top *n* codes ending at `0xFD`, where *n* is the class's built-in count, and that count depends on the writing release. | 9 |
| Class 10 is PACKAGE KEEPIN and 14 ROUTE KEEPIN. 0 is unused, 8 is ANALYSIS, 20 ANTI ETCH, 21 BOUNDARY and 22 CONSTRAINT REGION. The names of 23, 24, 25 and 27 are **Unknown.** | 9 |
| From g14.04, `0x03` is `[0x03 \| code<<16][key][previous][owner]`, then the subtype byte at `+0x10`, a flag byte at `+0x11`, the u16 length at `+0x12` and word 5, then the value. Word 2 is the previous property, and the chain ends on the owner. Word 5 is the auxiliary word (§4.10), usually 0. There are 18 value forms: `0x68` is inline text, and `0x6A` is a string id. | 13 |
| Films are `0x38` → `0x39` → chains of `0x3A`, on header list 14. The last `0x3A` points back to its `0x39`. | 15 |

## Contents

1. Versions
2. Header
3. Strings
4. Framing
5a. Block types 0x01–0x1F
5b. Block types 0x20 and above
6. Geometry
7. Text
8. Shapes
9. Layers
10. Padstacks
11. Components
12. Connectivity
13. Properties
14. Constraints
15. Manufacturing
16. Everything else
17. Cached versus live
18. Pitfalls
19. What a complete reader also needs
20. Version change log
21. Examples: a blank board, annotated
22. DRC analysis modes
23. Verification evidence and additions

---

# 1. Versions

**Points that are easy to misread**

- The generation byte (`MM` in `0x00MMRRBB`, §1.1) names a database generation, not a release. Generation `0x14` files are written by Allegro 17.2, 17.4 and 22.1, and by 23.1 when it saves in the older database. Generation `0x15` is the database of 23.1; 25.1 also writes it. Generation `0x16` is the database of 25.1. No Allegro release is called 18.x. This specification therefore names layout families by generation and revision (g14.09, g15.00, …), not by release.
- `0x1409`, `0x140E` †, `0x1411` and `0x1412` form layout family g14.09. `0x1414`, `0x1415` and `0x1417` form g14.14, which sizes record `0x1F` and `0x36` discriminator-`0x05` items differently (§4.3). The revision byte follows the design, not the release: Allegro 17.4 S037–S039 writes both `0x00140902` (g14.09) and `0x00141502` (g14.14) files.

† Not verified against real files.

## 1.1 The magic word and the layout families

The file starts with a little-endian u32 at `0x00`, laid out as `0x00MMRRBB`.

| Byte | Name | Meaning |
| --- | --- | --- |
| `0x03` | – | Always 0 |
| `0x02` (`MM`) | Generation | Database generation: `0x13`, `0x14`, `0x15`, `0x16` |
| `0x01` (`RR`) | Revision | Revision inside a generation. One release writes several revisions, depending on the design. |
| `0x00` (`BB`) | Writer tag | See below. Ignored when choosing a layout. |

### Layout families

`magic & 0xFFFFFF00` selects the layout family. The family fixes the header layout (§2) and every record layout (§4, §5a, §5b). The last-save record and the newest build stamp (§1.2) name the release that wrote a file; the table lists the releases known to write each family.

| Label | `magic & 0xFFFFFF00` (known full magics) | Header layout (§2) | Releases writing it: hotfix (build) |
| --- | --- | --- | --- |
| g≤12 † | generation ≤ `0x12` | Unknown | Unknown. Release names (14.x, 15.x): Unknown. |
| g13.00 † | `0x00130000` | Assumed g14 | Traditionally called 16.0 †. |
| g13.04 † | `0x00130400` | Assumed g14 | Traditionally called 16.2 †. |
| g13.0C † | `0x00130C00` | Assumed g14 | Traditionally called 16.4 †. |
| g13.10 † | `0x00131000` | Assumed g14 | Traditionally called 16.5 †. |
| g13.15 † | `0x00131500` | Assumed g14 | Traditionally called 16.6 †. |
| g14.00 | `0x00140000` (`0x00140000`) | g14, with pointer-valued lists and ids (§1.5) | Not recorded; build stamp `v17-0`. Record layout Unknown. |
| g14.04 | `0x00140400`–`0x00140700` (`0x00140400`, `0x00140500`, `0x00140502`, `0x00140600`; `0x001407xx` †) | g14 | `.brd`: 17.2 S071 (38929), S082 (40205); 22.1 S005 (41136). Library parts: 17.4 S036 (40939); 22.1 S007 (41496); 23.1 S006 (42177), S008 (42627); not recorded, build 37409. |
| g14.09 | `0x00140900`, `0x00140E00` †, `0x00141100`, `0x00141200` (`0x00140902`, `0x00141102`, `0x00141202`) | g14 | 17.4: S027 (40123), S029 (40260), S032 (40525), S034 (40728), S035 (40838), S037 (41085), S038 (41322), S039 (41535), S040 (42544). 22.1: S004 (41038). |
| g14.14 | `0x00141400`, `0x00141500`, `0x00141700` (`0x00141402`, `0x00141405`, `0x00141502`, `0x00141505`, `0x00141705`) | g14 | 17.4: S032 (40525), S035 (40838), S037 (41085), S038 (41322), S039 (41535). 22.1: S007 (41496), S010 (42122). 23.1: S006 (42177), S007 (42410), S008 (42627), S010 (42904), S012 (43649). |
| g15.00 | `0x00150000` (`0x00150000`) | g15 | 23.1: P001 (41472), S006 (42177), S007 (42410), S008 (42627), S009 (42854), S010 (42904), S011 (43091), S012 (43649). 25.1: P001 (43498), S010 (43740), S030 (44140), S040 (44462), S050 (44622), hotfix field `S` (44707). `.pad`: 25.1 S030. |
| g15.02 | `0x00150200` (`0x00150200`) | g16 (§1.5) | 25.1 S030 (44140) |
| g16.01 | `0x00160100` (`0x00160100`) | g16 | 25.1: P001 (43498), S010 (43740), S030 (44140), S040 (44462), S050 (44622), S060 (44989), hotfix field `S` (44707). |

Header layouts, in short (details in §2):

| Header layout | List table | Pairs | Version string |
| --- | --- | --- | --- |
| g14 | `0x3C` | 23 | `0xF8` |
| g15 | `0x60` | 24 | `0x124` |
| g16 | `0x60` | 28 | `0x144`; every field after the list table up to `0x290` sits `0x20` bytes later than in g15 |

Shorthands used in every section: **g13.xx** = g13.00 to g13.15; **g14.xx** = g14.00 to g14.14.

- The release names 16.0 to 16.6 attached to g13.xx are traditional and unconfirmed †.
- A magic outside the table has no known layout. §1.4 gives the procedure for placing one.
- The same release writes several families. 17.4 writes g14.09 and g14.14; 23.1 writes g14.14 and g15.00 (and g14.04 library parts); 25.1 writes g15.00, g15.02 and g16.01.

### Writer tag (`BB`)

| Files | `BB` | Release that wrote them |
| --- | --- | --- |
| `.brd` of generation `0x14` | `0x00` | 17.2 |
| | `0x02` | 17.4 or 22.1 |
| | `0x05` | 23.1 |
| Library parts `0x00140500` | `0x00` | 23.1 |
| Library parts `0x00140502` | `0x02` | 17.4 or 22.1 |
| Generations `0x15`, `0x16` | `0x00` | any |

**Unconfirmed:** in `.brd` files of generation `0x14`, `BB` names the release family that wrote the file.

## 1.2 Release information inside the file

Three places name the software that wrote the file. None of them selects a layout.

### Header version string

| Families | Offset | Length |
| --- | --- | --- |
| g13.xx † | `0xF8` | 60 bytes |
| g14.xx | `0xF8` | 60 bytes |
| g15.00 | `0x124` | 60 bytes |
| g15.02, g16.01 | `0x144` | 60 bytes |

The field is a history of build stamps, newest first.

| Part | Bytes | Content |
| --- | --- | --- |
| Program prefix | 3 | First three letters of the program: `all` (allegro), `pad` (padstack_editor), `mus` (muserver). Also known: `bat`, `dbd`, `qvu`; programs unknown. |
| Build number | 5 | Decimal digits, for example `44140` |
| Date fragment | 5 | `M/D/` of the save date, cut to 5 characters (`3/25/`, `12/17`) |

- The newest stamp always starts at byte 0 of the field.
- Older stamps follow. Runs of `.` (0x2E) separate them.
- The field is cut at 60 bytes, so the last stamp can be partial. The rest is NUL (0x00).
- g14.00 files carry `v17-0` in place of the build number.
- Each build number belongs to exactly one release and hotfix (table in §1.1).

### Last-save record

An attachment record (§4.7) named `ALLEGRO_DESIGN_WAS_LAST_SAVED` holds one NUL-terminated ASCII line:

`<program> <release> <hotfix> - <M/D/YYYY>`

| Field | Known values |
| --- | --- |
| Program | `allegro` (rarely spelt `Allegro`), `netrev`, `create_sym`, `techfile`, `pads_in`, `muserver`, `padstack_editor` |
| Release | `17.2`, `17.4`, `22.1`, `23.1`, `25.1` |
| Hotfix | `Snnn` or `Pnnn`; build 44707 writes the single letter `S` |

The record is missing in g14.00 files and in some old g14.04 library parts.

### `NEW_DB_FEATURES`

Another attachment record, usually present in every family except g14.00. Its payload is either one zero byte or text lines of the form `<n>:<feature name>:<m>:<message>`, where the message says the feature is not supported. **Unconfirmed:** each line names a database feature that an older release cannot hold. Known feature numbers: 1, 9, 11, 12, 13, 14, 15, 16, 18. How these numbers relate to the revision byte: Unknown.

### Header word `0x10`

| Files | Values |
| --- | --- |
| g14.xx `.brd` and `.dra` | 9 |
| g14.xx `.psm`, `.pad` | 3 |
| g15.00, g15.02, g16.01 `.brd` | `0x00120001`, `0x00130001`, `0x00140001`, `0x00150001`, `0x00160001` |
| g15.00 `.pad` | `0x00160000` |

Known values as listed; meaning unknown. It does not follow the release that wrote the file.

## 1.3 Where layouts change

| Family | What changes from the previous family (details in §20) |
| --- | --- |
| g≤12 → g13.00 † | Unknown. No g≤12 layout is known. |
| g13.04 † | `0x1F` sub-record stride 240 → 280 bytes |
| g13.0C † | `0x23` 68 → 84 bytes; `0x2B` 68 → 72; `0x1E` length word moves from `+0x10` (w4) to `+0x14` (w5); `0x36` disc `0x02` item +12 |
| g13.10 † | `0x12` 24 → 28; `0x2A` entries 36 → 12 bytes; `0x1C` header 80 → 84 bytes, fixed slots 10 → 11 |
| g13.15 † | `0x38` 64 → 52 |
| g14.04 | Most records grow by 4–8 bytes; new `0x1C` layout; `0x03` header 16 → 24 bytes; 4-byte tails on `0x1D` and the in-stream `0x3B` †; `0x1E` header 24 → 28 bytes; `0x36` header 28 → 32 |
| g14.09 | `0x04`, `0x09`, `0x0A`, `0x0C`, `0x0D`, `0x0F`, `0x10`, `0x11`, `0x12`, `0x23`, `0x26`, `0x30`, `0x38`, `0x3A` grow; `0x20` 40 → 80; `0x2A` head 8 → 12; `0x31` fixed part 24 → 28; `0x36` header 32 → 36; `0x37` becomes variable; `0x3C` count moves `+0x08` (w2) → `+0x0C` (w3) |
| g14.14 | `0x1F` stride 280 → 384; `0x36` disc `0x05` item 28 → 32. The only differences from g14.09. |
| g15.00 | g15 header (§2); 24 header lists; `0x1C` header 176 → 208; `0x36` disc `0x10` item 108 → 112 |
| g15.02 | g16 header; `0x30` 60 → 64. Every other record as g15.00. |
| g16.01 | g16 header (28 header lists); `0x0F` 64 → 36; `0x30` 64; `0x1E` header 28 → 32 bytes (text at `+0x20`, w8); new type `0x3E` (44 bytes); `0x36` disc `0x08` item 68 → 64 |

The number of reserved low ids also changes with the release that writes the file, independently of the family (§3.3).

## 1.4 Placing an unknown magic

The magic is the only layout selector. For a magic not in §1.1:

1. Frame the file with every candidate family (§4).
2. Keep the family whose walk needs the fewest resynchronisations, then leaves the fewest bytes uncovered. The nearest number is no guide.
3. Accept the result only if the walk passes the checks of §4.9: it ends exactly at the end-of-stream word minus 1, the header object count matches, keys are unique and every header list ends on its sentinel.

Two different families can produce the same high-level board model while only one frames the file correctly. The framing checks decide, not the model.

## 1.5 Irregular magics

### `0x00141705`: part of g14.14

Written by 23.1 S012. Header: g14 layout with 23 list pairs and 24 reserved ids (§3.3). Every record frames cleanly with the g14.14 rules, and the header object count is exact.

### g15.02 (`0x00150200`): g15.00 records with the g16 header

Written by 25.1 S030.

| Part | Follows |
| --- | --- |
| Header (28 list pairs, version string at `0x144`, units byte at `0x1AC`, divisor at `0x28C`) | g16.01 |
| `0x30` TEXT: 64 bytes | g16.01 |
| `0x0F`: 64 bytes | g15.00 (g16.01's 36 bytes leaves a gap) |
| `0x36` disc `0x08` items: 68 bytes | g15.00 (64 leaves a zero run) |
| `0x1E`, `0x3E` | Unknown |
| Header word `0x3C` | `0x01180000` (g16.01: `0x01190000`) |

With these sizes a g15.02 file frames with no gap and no resynchronisation.

### g14.00 (`0x00140000`): layout unknown

No known family frames g14.00 files.

| Part | Content |
| --- | --- |
| Header | g14 layout: units byte `0x180`, divisor `0x26C`, version string `0xF8`, file size `0x20`, end-of-stream word `0x18C`, sector grid `0x2C`–`0x38` |
| Header list table | Sentinels are pointer-like and step by 16 (`base + 16·i`) |
| String table | At `0x1200`, usual entry format, but ids are pointer-like, ascending and not consecutive |
| `max_key` (`0x138`) | Pointer-like, same magnitude |
| Record stream | Does not frame under any known family |
| Attachment records | 176-byte header: the payload starts at `+0xB0` (w44), as before g14.04 (180 from g14.04 on) |
| Version string | `batv17-0…`, `padv17-0…` |

**Unconfirmed:** an early generation-`0x14` database revision that stored raw object addresses in place of keys. Its record layout: Unknown.

## 1.6 g≤12 and byte order

- Which Allegro releases use generations `0x00`–`0x12` (14.x, 15.x): **Unknown.** †
- Every g≤12 layout (header, strings, records): **Unknown.** †
- Big-endian files: **Unknown.** No big-endian file is known.
- One exception to plain little-endian: Allegro doubles are two little-endian u32 words, high word first (§6).

## 1.7 File role

| u32 at `0x08` | Role | Extension | String table at |
| --- | --- | --- | --- |
| 1 | Board | `.brd` | `0x1200` |
| 2 | Drawing | `.dra` | `0x1200` |
| 3 | Symbol | `.psm` | `0x5F8` (§3.1) |
| 4 | Padstack | `.pad` | `0x5F8` (§3.1) |

The role does not depend on the family. Allegro's DBDoctor rebuilds a missing sector table (§4.6) only for role 2.

---

# 2. Header

**Points that are easy to misread**

- The header lists start at `0x3C` (`0x60` in g15.00, g15.02 and g16.01) as `[sentinel][head]` pairs. The sentinel is not a tail pointer: it is a reserved id, `B + i` for list `i`, and every chain on the list ends by pointing at it. There are 23 pairs in g14.xx, 24 in g15.00 and 28 in g15.02 and g16.01.
- The header word at `0x18C` (`0x28` in g15.00) holds the end of the record stream, where the `0x27` record ends, **plus one**. The byte at `word − 1` is the type byte of the first attachment record (§4.7).
- The layer map pairs start at `0x428`: `[built-in subclass count][0x2A key]` at `0x428 + 8·class`. Read from `0x42C`, each pair appears as `[0x2A key][next class's count]`.
- Classes 5, 6, 12, 15, 18 and 19–24 share the ETCH list. These eleven classes always hold the same `0x2A` key, and no other class shares a key.
- The string count is at `0x194` (`0x34` in g15.00, g15.02 and g16.01). A second word gives the table's byte length: `0x198` (g14.xx) and `0x38` (g15.00, g15.02, g16.01).

All offsets in this section are absolute file offsets. "Design units" are the integer coordinate units of §2.8. Columns: **g14.xx** covers generation `0x14` (g14.00, g14.04, g14.09, g14.14); g13.xx † are assumed to share that layout. The **g16.01** column also covers g15.02 (§1.5).

† Not verified against real files.

## 2.1 Region map

| Range | g14.xx | g15.00 | g16.01 |
| --- | --- | --- | --- |
| Fixed words | `0x000`–`0x03B` | `0x000`–`0x05F` | `0x000`–`0x05F` |
| Header list table | `0x03C`–`0x0F3` (23 pairs) | `0x060`–`0x11F` (24 pairs) | `0x060`–`0x13F` (28 pairs) |
| Word after the table | `0x0F4` | `0x120` | `0x140` |
| Version string (§1.2) | `0x0F8`–`0x133` | `0x124`–`0x15F` | `0x144`–`0x17F` |
| Settings words | `0x134`–`0x427` | `0x160`–`0x427` | `0x180`–`0x427` |
| Layer map | `0x428`–`0x507` | `0x428`–`0x507` | `0x428`–`0x507` |
| Post-header area | `0x508`–`0x11FF` | `0x508`–`0x11FF` | `0x508`–`0x11FF` |
| String table (§3) | `0x1200` | `0x1200` | `0x1200` |

`.psm` and `.pad` files have zeros from `0x508` and their string table at `0x5F8` (§2.11).

## 2.2 Fixed words `0x000`–`0x05F`

All words are little-endian u32.

| Offset | g14.xx | g15.00 | g16.01 |
| --- | --- | --- | --- |
| `0x00` (w0) | Magic (§1.1) | Magic | Magic |
| `0x04` (w1) | Always 3; meaning unknown | same | same |
| `0x08` (w2) | File role (§1.7) | same | same |
| `0x0C` (w3) | Always 3; meaning unknown | same | same |
| `0x10` (w4) | 9 (`.brd`, `.dra`), 3 (`.psm`, `.pad`) (§1.2) | `0x00MM0001`, MM = `0x12`…`0x16` (§1.2) | same as g15.00 |
| `0x14` (w5) | **Object count**: records except the `0x27`, plus string-table entries (§2.10) | same | same |
| `0x18` (w6) | Always `0x000A0D0A` (bytes `0A 0D 0A 00`) | same | same |
| `0x1C` (w7) | g14.04: `0x02000000`; g14.09, g14.14: `0x04000000`; g14.00: 0. Known values as listed; meaning unknown | `0x01000000` | `0x01000000` |
| `0x20` (w8) | **File size** in bytes | same | same |
| `0x24` (w9) | Known values: pointer-like, or 0 (some g14.14); meaning unknown | 0 | 0 |
| `0x28` (w10) | Known values: `0x12`, `0x13`, `0x14`; meaning unknown | **End of record stream + 1** (§2.9) | same as g15.00 |
| `0x2C` (w11) | **Sector cell width** `sx`, design units | 0 | 0 |
| `0x30` (w12) | **Sector cell height** `sy`, design units (always = `sx`) | Known values: 25, 50, 75 … 375 (multiples of 25); meaning unknown | same as g15.00 |
| `0x34` (w13) | **Sector columns − 1** `nx` | **String count** (§3) | same as g15.00 |
| `0x38` (w14) | **Sector rows − 1** `ny` | **String-table byte length** (§3) | same as g15.00 |
| `0x3C` (w15) | List table, pair 0 sentinel | 0 | `0x01190000` (g15.02: `0x01180000`); meaning unknown |
| `0x40`–`0x4C` (w16–w19) | List table | 0 | 0 |
| `0x50` (w20) | List table | **Sector cell width** `sx`, design units | same |
| `0x54` (w21) | List table | **Sector cell height** `sy` (always = `sx`) | same |
| `0x58` (w22) | List table | **Sector columns − 1** `nx` | same |
| `0x5C` (w23) | List table | **Sector rows − 1** `ny` | same |

In `.brd` files the file-size word holds the file length. Library parts hold the length up to the end of the attachment chain; some old ones add zero fill up to a 1 KiB multiple after it (§2.11).

## 2.3 The header list table

### Layout

| Item | Rule |
| --- | --- |
| Pair `i` | `[u32 sentinel][u32 head]` at `base + 8·i` |
| `base` | `0x3C` (g14.xx), `0x60` (g15.00, g15.02, g16.01) |
| Pairs | 23 (g14.xx), 24 (g15.00), 28 (g15.02, g16.01) |
| Sentinel of list `i` | `B + i`, where `B` is the sentinel of pair 0 |
| Head | Key of the first record on the list, or 0 for an empty list |

`B` is 1, 101 or 4,097. Library parts use 1.

What selects `B`: **Unknown.** g14.00 files hold pointer-like sentinels that step by 16 instead (§1.5).

### Chains

- Each record on a list holds the key of the next one in its `next` word. The last record's `next` is the list's sentinel.
- `next` is at record `+0x08` (w2) for every type that appears on a header list, except `0x2B` (`+0x20`, w8) and `0x35` (`+0x04`, w1).
- An empty list has head 0. No chain ends on 0.
- Every non-empty list ends on its own sentinel. Lists 9 and 18 do so through their own link words (`0x2B +0x20`, `0x35 +0x04`), not `+0x08`. Pair 20 is not a list (below).
- Keys usually decrease along a chain, but this is not a rule.

### What each list holds

| List | Records | Comment |
| --- | --- | --- |
| 0 | `0x04` | Usually empty. The `0x04` branches on this list hold the list-0 sentinel in their net word (`+0x0C`, w3); every other `0x04` holds a `0x1B` net key there (§12). A small minority of `0x04` records. |
| 1 | `0x06` | |
| 2 | `0x0C` | Most `0x0C` records |
| 3 | `0x28`, `0x0E` | Shapes (§8) |
| 4 | `0x14` | |
| 5 | `0x1B` | Nets (§12) |
| 6 | `0x1C` | Padstacks (§10) |
| 7 | `0x24`, `0x28` | |
| 8 | – | Always empty in `.brd` files. `.dra` files: `0x29` |
| 9 | `0x2B` | Chained through `+0x20` (w8) |
| 10 | `0x30`, `0x03` (g14.xx); `0x30` (g15.00, g15.02, g16.01) | g14.xx: the design-property chain (§13.4). Its sentinel word at `0x8C` is the design owner; the head at `0x90` is the newest design property or free text. |
| 11 | `0x0A` | DRC markers; usually empty |
| 12 | `0x1D`, `0x1E`, `0x1F` | |
| 13 | – | Always empty |
| 14 | `0x38` | Films (§15) |
| 15 | `0x2C` | |
| 16 | `0x0C` | The other `0x0C` records |
| 17 | – | Always empty |
| 18 | One `0x35` | Key at `+0x78` (w30), `next` at `+0x04` (w1) (§4.4) |
| 19 | `0x36` | |
| 20 | – | Not a list. See below. |
| 21 | – | Always empty |
| 22 | `0x0A` | The other `0x0A` records |
| 23 | `0x03` | g15.00, g15.02 and g16.01 only: the design-property chain (§13.4). Its sentinel word at `0x118` is the design owner; the head at `0x11C` is the newest design property. |
| 24–27 | – | g15.02 and g16.01 only; always empty |

Every `0x0C` record is on list 2 or list 16, and every `0x0A` record is on list 11 or list 22. What decides list 2 vs 16 for `0x0C`: **Unknown.** A `0x0A` on list 22 has byte 0 of its `+0x38` word = 4, one on list 11 has 1 or 2 (§15.3); what that byte means: **Unknown.**

### Pair 20

Pair 20 does not behave like a list.

- Its first word, `B + 20`, is always the id of one `0x21` record (§4.4). That record is the only record whose key falls in the reserved range.
- Its second word is key-like but never matches a record. It usually equals the highest `0x21` id plus 1.

Meaning: **Unknown.**

### Reserved ids

The ids from `B` up to `B + R − 1` are reserved. `R` is 23, 24 or 28 and follows the release that wrote the file, not the label (§3.3). The string table's first id is `B + R`.

## 2.4 Words around the version string

| Word | g14.xx | g15.00 | g16.01 |
| --- | --- | --- | --- |
| After the list table | `0x0F4` | `0x120` | `0x140` |
| Version string | `0x0F8`–`0x133` | `0x124`–`0x15F` | `0x144`–`0x17F` |

The word after the table: Known values: small integers, 1–40,418; meaning unknown. The version string is described in §1.2.

## 2.5 Settings words

| Field | g14.xx | g15.00 | g16.01 | Type | Meaning |
| --- | --- | --- | --- | --- | --- |
| Flags A | `0x134` | `0x160` | `0x180` | u32 | Known values: `0x400` (usual), `0x402`, `0x80000600`, `0x80000C00`, `0x80000E00`, 0; meaning unknown |
| `max_key` | `0x138` | `0x164` | `0x184` | u32 | See below |
| Class-10 shape | `0x13C` | `0x168` | `0x188` | u32 key | 0, or the key of one `0x28`/`0x24` shape on class 10, subclass `0xFD` (§8, §9) |
| Class-14 shape | `0x140` | `0x16C` | `0x18C` | u32 key | 0, or the key of one `0x28`/`0x24` shape on class 14, subclass `0xFD` |
| Class-1 shape | `0x144` | `0x170` | `0x190` | u32 key | 0, or the key of one `0x28`/`0x24` shape on class 1, subclass `0xEA` |
| `0x21` reference | `0x148` | `0x174` | `0x194` | u32 key | Usually the id of a `0x21` record (subtype varies); sometimes not a key; meaning unknown |
| Zero words | `0x14C`–`0x168` | – | – | | Always 0 |
| Flags B | `0x16C` | `0x178` | `0x198` | u32 | Byte 2 (`0x16E` / `0x17A` / `0x19A`) = **number of decimal places** = log10(divisor). Whole word: Known values `0x00040100`, `0x00040102`, `0x00040000`, `0x00040002`, `0x00020002`, `0x00010100`, `0x00020100`, `0x00030100` and others; bit `0x2` is set when a stackup is edited (§9.8); other bits' meaning unknown |
| Header box | `0x170`–`0x17F` | `0x17C`–`0x18B` | `0x19C`–`0x1AB` | i32 × 4 | `xmin, ymin, xmax, ymax`, design units. `xmin, ymin` is the sector-grid origin (§2.9). |
| Units word | `0x180` | `0x18C` | `0x1AC` | u32 | Byte 0: units code (§2.8). Byte 1: `0x0F` in `.brd` files (0 in `.pad`). Bytes 2–3: 0, rarely `0x0F00`. |
| Text blocks in use | `0x184` | `0x190` | `0x1B0` | u32 | Equals the rows-in-use count (`+0x14`) of the text-block table (`0x36` discriminator `0x08`, §7.7). It is not the number of non-empty rows (the two can differ), and not the capacity (32, 64 or 128). |
| Word C | `0x188` | – | – | u32 | Known values 9–309; meaning unknown |
| End of stream + 1 | `0x18C` | (`0x28`) | (`0x28`) | u32 | §2.9 |
| Flags D | `0x190` | `0x194` | `0x1B4` | u32 | Bit 0 always set. Known values `1`, `0x01000001`, `0x01800001`, `0x00004001`, `0x01004001`, `0x00200001` and others; meaning unknown |
| String count | `0x194` | (`0x34`) | (`0x34`) | u32 | §3 |
| String-table bytes | `0x198` | (`0x38`) | (`0x38`) | u32 | §3 |
| Flags E | `0x230` | `0x230` | `0x250` | u32 | Known values `0x203` (usual), `0x202`, `0x223`, `0x1203`, `0x13C3`, up to `0x9203`; meaning unknown |
| Word F | `0x25C` | `0x25C` | `0x27C` | u32 | Usually `0x00020000` plus 0–`0x12`; rarely 0. Low part: Known values 0, 9, `0x0D`, `0x0E`, `0x10`, `0x12` and others; meaning unknown |
| Word G | `0x260` | `0x260` | `0x280` | u32 | Known values `0x000500FF` (usual), `0x010500FF`, `0x000600FF`, `0x000400FF`, `0x000000FF`; meaning unknown |
| Word H | `0x264` | `0x264` | `0x284` | u32 | Known values `0xFFE20000` (usual), `0xFFC40000`, `0xFFA60000`, `0xFFE20001`, `0xFFE20200`; meaning unknown |
| Word I | `0x268` | `0x268` | `0x288` | u32 | Always 1; meaning unknown |
| **Units divisor** | `0x26C` | `0x26C` | `0x28C` | u32 | Design units per user unit (§2.8) |
| Flags J | `0x270` | `0x270` | `0x290` | u32 | Known values 3, `0x80000`, 0, `0x80003`, 1, `0x80001`, and rarely 6 (g14.04) or 2 (g14.09); meaning unknown |

Every other word up to `0x427` is 0, except g16.01 `0x1D0`/`0x1D4`, which are sometimes non-zero (values around 6,000; meaning unknown).

**Unconfirmed:** the class-10, class-14 and class-1 shapes are the package keep-in, the route keep-in and the design outline.

### `max_key`

`max_key` is not the largest key.

- It is never itself a record key.
- Larger record keys usually exist.
- Records with a larger key are usually few, but they can be every record.
- (`max_key` − first string id + 1) ÷ object count is usually close to 1.

**Unconfirmed:** `max_key` is the high-water mark of Allegro's id allocator when the ids were last compacted.

Keys above `max_key` are usually in use: `max_key` is not an upper bound on keys (§4.4).

## 2.6 Layer map `0x428`–`0x507`

28 pairs, one per class `c` = 0…27:

| Offset | Type | Meaning |
| --- | --- | --- |
| `0x428 + 8·c` | u32 | Number of built-in subclasses of class `c` |
| `0x42C + 8·c` | u32 | Key of the class's `0x2A` subclass list, or 0 |

- Every non-zero key is the key of a `0x2A` record.
- Classes 5, 6, 12, 15, 18, 19, 20, 21, 22, 23 and 24 always share one key.
- In `.brd` files, class 1 and the eleven shared classes always have a key. Classes 0, 10, 11 and 14 never have one. The other classes sometimes have one.
- The words for classes 28–31 (`0x508`–`0x527`) are always 0.

Usual built-in subclass counts:

| Class | Count | Class | Count | Class | Count | Class | Count |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 0 | 7 | 14 | 14 | 1 | 21 | 2 |
| 1 | 21 | 8 | 6 | 15 | 4 | 22 | 4 |
| 2 | 8 | 9 | 19 | 16 | 8 | 23 | 6 |
| 3 | 8 | 10 | 1 | 17 | 8 | 24 | 0 |
| 4 | 6 | 11 | 3 | 18 | 6 | 25 | 6 |
| 5 | 9 | 12 | 6 | 19 | 4 | 26 | 12 |
| 6 | 3 | 13 | 8 | 20 | 1 | 27 | 20 |

The counts follow the release that wrote the file, not the layout family (§9.2). Exceptions: the oldest g14.04 files have 18 for class 9 and 1 for classes 15 and 19; some g16.01 files have 8 for classes 12 and 18; g14.00 files differ in classes 1, 6, 9, 15, 19, 21 and 25–27. Read the counts from the file. Class names and the use of the counts: §9.

## 2.7 Post-header area `0x508`–`0x11FF`

Most words are 0. Words that usually hold data, in every label:

| Offset | Type | Meaning |
| --- | --- | --- |
| `0x634` | u32 | Known values `0x1F5` (501), `0x101F5`, 0; meaning unknown |
| `0x638`–`0x647` | i32 × 4 | A stored rectangle `xmin, ymin, xmax, ymax`, design units, always ordered and never equal to the header box of §2.5. It is **not** a bounding box: it rarely contains every segment end point, and often many end points lie outside it (§17). When Allegro updates it: **Unknown.** |
| `0x65C`–`0x6AC` | u32 | Grid and display settings. `0x684`/`0x688`: grid spacing x/y, design units (for example 25,400 = 100 mil at divisor 10,000 in mm). Other words: values vary; meaning unknown. |
| `0x10A8 + 8·i`, i < 32 | u32 × 2 | `[string id of a cross-section (stackup) name][small integer]`. The first slot is always filled. Second word: Known values 0–`0x1F`, often 1, 2, 3 … in slot order; meaning unknown. |
| `0x11A8`–`0x11FC` | u32 | Settings. `0x11AC`: display flags, bit `0x400` = plated holes visible. Other words: values vary; meaning unknown. |

## 2.8 Units and coordinates

| Units code | User unit | mm per user unit |
| --- | --- | --- |
| 1 | mil | 0.0254 |
| 2 | inch † | 25.4 |
| 3 | millimetre | 1.0 |
| 4 | centimetre † | 10.0 |
| 5 | micrometre | 0.001 |

- Coordinates are signed 32-bit integers in **design units**. One design unit = (mm per user unit) ÷ divisor mm.
- Known divisors: 10, 100, 1,000, 10,000 (library parts also 1). Common pairs: mm with 10,000 (0.1 µm per design unit), mil with 100 (0.01 mil), µm with 10 (0.1 µm).
- The number of decimal places shown to the user is log10(divisor) and is stored in byte 2 of flags B (§2.5).
- Rotations are signed 32-bit millidegrees.
- Allegro doubles are two little-endian u32 words, high word first (§6).
- No design-origin field is known. Coordinates are relative to the design origin.

## 2.9 Positions and grids the header stores

Records refer to each other by key, never by file position. The header holds only these positions:

| Item | g14.xx | g15.00 | g16.01 |
| --- | --- | --- | --- |
| String table start | `0x1200` (constant; `0x5F8` in `.psm`/`.pad`) | same | same |
| First record | first 4-byte boundary after the string table; also `0x1200 + u32@0x198` | same; also `0x1200 + u32@0x38` | same as g15.00 |
| End of record stream + 1 | `u32@0x18C` | `u32@0x28` | `u32@0x28` |
| File size | `u32@0x20` | `u32@0x20` | `u32@0x20` |

The general rule for the first record is the first 4-byte boundary after the last string-table entry (every table ends on a 4-byte boundary, §3.1). `0x1200 +` the string-table byte length gives the same offset; that length word is `0x198` in g14.xx and `0x38` only in g15.00, g15.02 and g16.01. In g14.xx the word at `0x38` is the sector row count (`ny`), not a length.

The record stream ends at `end − 1`. The byte there is the `0x3B` tag of the first attachment record, and the attachment chain runs from there to the end of the file (§4.7). Library parts set the word the same way.

### Sector grid

| Item | g14.xx | g15.00 | g16.01 |
| --- | --- | --- | --- |
| Cell width, height (design units) | `0x2C`, `0x30` | `0x50`, `0x54` | `0x50`, `0x54` |
| Columns − 1, rows − 1 | `0x34`, `0x38` | `0x58`, `0x5C` | `0x58`, `0x5C` |
| Origin `xmin, ymin` | `0x170`, `0x174` | `0x17C`, `0x180` | `0x19C`, `0x1A0` |

The `0x27` record always has exactly `(nx + 1)·(ny + 1)` cells. A point `(x, y)` falls in cell `iy·(nx + 1) + ix`, with `ix = (x − xmin) ÷ sx` and `iy = (y − ymin) ÷ sy`, both clamped to the grid. Record layout: §5b. Allegro does not resize the grid when it retunes the table.

## 2.10 Words that must stay consistent

The object count at `0x14` equals the number of records, not counting the single `0x27`, plus the number of string-table entries. This holds in g14.04–g16.01, library parts included.

Allegro and its DBDoctor validator check these words when a file is edited:

| Edit | Words that must be updated | Words that must not change |
| --- | --- | --- |
| Delete records | `0x14`, `0x20`, end-of-stream word | – |
| Insert records | `0x14`, `0x20`, end-of-stream word | – |
| Append a string (g15.00, g15.02, g16.01) | `0x20`, `0x34`, `0x38`, `0x28`. Missing ones give DBDoctor error `SPMHA1-230`, non-recoverable corruption. | `0x6C` (list 1 head) and, in g16.01, `0x140`: changing them gives `POINTER TO … INVALID` errors |
| Grow or shrink the `0x27` | `0x20`, end-of-stream word | The sector-grid words |

Allegro rejects a file whose `0x20` disagrees with its length as truncated. No header checksum is known.

## 2.11 Library parts

| | `.dra` | `.psm` | `.pad` |
| --- | --- | --- | --- |
| Role at `0x08` | 2 | 3 | 4 |
| Header layout | Same as `.brd` files of the same label | same | same |
| `0x10` | 9 | 3 | 3 (g14.04), `0x00160000` (g15.00) |
| String table | `0x1200` | `0x5F8`, with a leading `0 → ""` entry (§3.1) | same as `.psm` |
| `0x508`–`0x5F7` | Settings, as in `.brd` files | 0 | 0 |
| `0x27` sector table | none | none | none |
| End-of-stream word | First attachment + 1 | same | same |
| After the attachment chain | Nothing, or zero fill to a 1 KiB multiple (old parts) | same | same |

## 2.12 What the header does not hold

| Item | Status |
| --- | --- |
| Checksums, CRCs | None known. |
| Locks, passwords, encryption | **Unknown.** None known. |
| Compression | None in the header or the record stream. Compressed data appears only inside attachment payloads (§4.7, §16). |
| Timestamps | None in the header. Every attachment record carries a Unix time (§4.7). |
| Design name | Not in the header. |
| Allocator or free-space map | **Unknown.** Allegro's schema has an allocator structure, but no copy of it is known in the file. |

---

# 3. Strings

**Points that are easy to misread**

- In boards and drawings the string table is at `0x1200`, its count at `0x194` (`0x34` in g15.00, g15.02 and g16.01), with entries `[u32 id][NUL-terminated text padded to 4]`. `.psm` and `.pad` files start the table at `0x5F8` with an extra leading entry. A second header word gives the table's byte length (`0x198`; `0x38` in g15.00, g15.02 and g16.01). The first record of the stream starts at the first 4-byte boundary after the table.
- Keys are unique across strings and records: string ids and record keys are one numbering space, and no string id equals a record key. Ids below the first string id are reserved (§3.3).

Header offsets are absolute file offsets. g13.xx † are assumed to use the g14.xx layout.

† Not verified against real files.

## 3.1 Location

| File role | Table starts at | Count word | Byte-length word | Labels |
| --- | --- | --- | --- | --- |
| Board, drawing | `0x1200` | `0x194` | `0x198` | g14.04, g14.09, g14.14 |
| Board, drawing | `0x1200` | `0x34` | `0x38` | g15.00, g15.02, g16.01 |
| Symbol (`.psm`), padstack (`.pad`) | `0x5F8` | `0x194` / `0x34` | `0x198` / `0x38` | as above |

- No header word points at the table start. The start is fixed by the file role (§1.7).
- `.psm` and `.pad` files begin with one extra entry at `0x5F8`: id 0 and an empty text (8 bytes in all). The count and the byte length exclude it; the counted entries start at `0x600`.
- The byte-length word always equals the size of the counted entries.
- Every table ends on a 4-byte boundary. The first record of the stream starts at the first 4-byte boundary after the last entry, which is therefore also `table start + byte length` (§2.9, §4.1). The word at `0x38` is the byte length only in g15.00, g15.02 and g16.01; in g14.xx it belongs to the sector grid (§2.2).

## 3.2 Entry format

| Field | Type | Notes |
| --- | --- | --- |
| id | u32 | String id, in the same number space as record keys (§3.3) |
| text | bytes | Terminated by one NUL (0x00) |
| padding | zero bytes | Pads `4 + length + 1` up to a multiple of 4 |

Example: a 16-character text takes 4 + 17 + 3 = 24 bytes.

- Padding bytes are always zero.
- Ids are strictly ascending.
- Each id is the previous id + 1, except in g14.00 files (§1.5), whose ids are pointer-like.
- No two entries share an id.

## 3.3 Ids and keys

Strings and records draw their ids from one number space, laid out like this:

| Ids | Holder |
| --- | --- |
| below `B` | unused (`B` = 1, 101 or 4,097, §2.3) |
| `B` … `B + R − 1` | Reserved: the sentinels of the header lists (§2.3). One of them, `B + 20`, is the id of one `0x21` record. |
| `B + R` … last string id | String-table entries, consecutive |
| above the last string id | Record keys (§4.4) |

- No string id equals a record key.
- `R` follows the release that wrote the file, not the label:

| Release that wrote the file | `R` | First string id (`B` = 1, 101, 4,097) |
| --- | --- | --- |
| 17.2, 17.4, 22.1 | 23 | 24, 124, 4,120 |
| 23.1 | 24 | 25, 125, 4,121 |
| 25.1 | 28 | 29, 129, 4,125 |

  So a g14.14 file written by 23.1 has 23 list pairs and 24 reserved ids, and a g15.00 file written by 25.1 has 24 list pairs and 28 reserved ids.
- A newly appended string takes the highest string id + 1. Allegro places it at the end of the table, just before the first record, and moves the record stream down. Records keep their keys and stay byte-identical, because no record holds a file offset.

## 3.4 The empty entry

A `.brd` file usually has exactly one entry with empty text, otherwise none. Its position in the table varies. It is a live string: records refer to its id, for example `0x1B` at `+0x0C` (w3) and `0x1C` at `+0x10` (w4). Freed entries left as empty slots are possible in drawings; a `.brd` file has at most one empty entry.

## 3.5 Encoding

String-table text is printable 7-bit ASCII: no byte above 0x7E and no control byte is known to occur. Whether Allegro writes Latin-1, UTF-8 or another encoding for other characters: **Unknown.**

## 3.6 Text stored outside the table

The string table holds names (layer, net, padstack, refdes, property names). Other text is stored inline in records or attachments:

| Where | Form | Section |
| --- | --- | --- |
| Header version string | 60-byte ASCII build stamps | §1.2 |
| `0x31` text line | Length-prefixed text in the record | §7 |
| `0x03` attribute | NUL-terminated text for string-valued subtypes | §13 |
| `0x0F` function | Device-type text inline (the gate name is a string id) | §11 |
| `0x36` tables | Inline names in some discriminators (for example the property dictionary) | §5b, §13 |
| `0x35` | ASCII file names in a fixed 124-byte record | §5b |
| `0x21` payloads | Subtype-specific; some hold paths or names | §16 |
| `0x1E` | Topology text starting `(SKIDL`, NUL-terminated (**Unconfirmed:** SigXplorer topology; not IBIS) | §5a, §14.4 |
| Attachment records | Names, classes and payloads (text, XML, ZIP, zlib) | §4.7, §16 |

Built-in subclass names are not stored in the file; only user-defined subclass names are, through `0x2A` (§9).

---

# 4. Framing

**Points that are easy to misread**

- Records run back to back, each on a 4-byte boundary, from the end of the string table to the end-of-stream word minus 1 (`0x18C`; `0x28` in g15.00 and g16.01). A chain of attachment records follows and runs to EOF. Correctly sized records leave no zero padding.
- Byte 0 is the type; byte 1 is 0, 2 or, rarely, `0x80`. Byte 0 never has bit 7 set.
- The key is in word 1, except `0x21` (word 2), `0x2A` (last word) and `0x35` (`+0x78`, w30). `0x27` has no key. `0x3B` never occurs inside the record stream.
- Keys are unique: no two records in a file share a key.
- Record sizes change at g13.04, g13.0C, g13.10, g13.15, g14.04, g14.09, g14.14, g15.00, g15.02 and g16.01 (§1.3, §20).
- `0x27` ends one byte before the header offset at `0x18C` (`0x28` in g15.00), where the first attachment record starts.
- No `0x21` record holds a ZIP, zlib or XML stream. Constraint Manager XML is in attachment records: `DBAttachFile` (a ZIP of the constraint sets) and `CMDBbase` (a ZIP, an older snapshot). `CMFDBAttachment` is not Constraint Manager data: it is the Cadence material library (§14.12, §16.7).

Offsets in this section are bytes from the start of the record; the type byte is `+0x00`. Header offsets are absolute.

† Not verified against real files.

## 4.1 File layout

| Part | From | To |
| --- | --- | --- |
| Header | `0x0000` | `0x11FF` (§2) |
| String table | `0x1200` (`0x5F8` in `.psm`/`.pad`) | start + byte length (§3) |
| Record stream | first 4-byte boundary after the string table (§2.9) | end-of-stream word − 1 |
| Attachment chain | end-of-stream word − 1 | end of file (§4.7) |

## 4.2 Records

| Property | Rule |
| --- | --- |
| Start | Every record starts on a 4-byte boundary |
| Length | Every record length is a multiple of 4 |
| `+0x00` | Type, 0x01–0x3E. Bit 7 is never set. |
| `+0x01` | 0x00 or 0x02 (see below) |
| `+0x02`, `+0x03` | Type-specific: class and subclass, a subtype, a discriminator or a count (§5a, §5b) |
| Gaps | None between records |

**Unconfirmed:** Allegro treats bytes `+0x00`–`+0x01` as one u16 whose low 7 bits are the type, so byte 1 holds flag bits of that word.

### Byte `+0x01`

| Value | Where |
| --- | --- |
| 0x00 | Every type |
| 0x02 | A few records of types `0x01`, `0x05`, `0x0E`, `0x14`, `0x15`, `0x16`, `0x17`, `0x1B`, `0x24`, `0x28`, `0x29`, `0x2C`, `0x2D`, `0x2E`, `0x30`, `0x31`, `0x32`, `0x33` |
| 0x80 | Rare; `0x2C` records in g15.00 |

Known values: 0x02 and 0x80; meaning unknown.

## 4.3 Sizing

There is no generic way to size a record. No length field is shared by all types:

- `0x21` holds its own total length (u32 at `+0x04` (w1)).
- `0x27` runs to the end-of-stream word minus 1.
- Every other type has a fixed size or a size computed from fields at known offsets. Both depend on the type and the label.

The sizes of g13.0C, g13.10 and g13.15 are verified by framing: 75 boards (6, 10 and 59) walk record by record to the exact end of the stream with no key repeated, so a † on a g13 column of a size table applies to g13.00 and g13.04 only. The one board of each of those two families on hand does not frame.

A record of an unknown type cannot be skipped. Software can only search forward for a place where several consecutive records parse (§4.9). Such a search can lock onto text that happens to look like records, for example inside `0x1E` topology text.

### Fixed sizes

Total record size in bytes, type byte included.

| Type | g13.00 † | g13.04 † | g13.0C † | g13.10 † | g13.15 † | g14.04 | g14.09 | g14.14 | g15.00 | g16.01 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `0x01` | 80 | 80 | 80 | 80 | 80 | 84 | 84 | 84 | 84 | 84 |
| `0x04` | 20 | 20 | 20 | 20 | 20 | 20 | 24 | 24 | 24 | 24 |
| `0x05` | 60 | 60 | 60 | 60 | 60 | 68 | 68 | 68 | 68 | 68 |
| `0x06` | 36 | 36 | 36 | 36 | 36 | 40 | 40 | 40 | 40 | 40 |
| `0x07` | 40 | 40 | 40 | 40 | 40 | 48 | 48 | 48 | 48 | 48 |
| `0x08` | 24 | 24 | 24 | 24 | 24 | 32 | 32 | 32 | 32 | 32 |
| `0x09` | 44 | 44 | 44 | 44 | 44 | 48 | 52 | 52 | 52 | 52 |
| `0x0A` | 68 | 68 | 68 | 68 | 68 | 72 | 76 | 76 | 76 | 76 |
| `0x0C` | 56 | 56 | 56 | 56 | 56 | 64 | 68 | 68 | 68 | 68 |
| `0x0D` | 40 | 40 | 40 | 40 | 40 | 44 | 48 | 48 | 48 | 48 |
| `0x0E` | 60 | 60 | 60 | 60 | 60 | 68 | 68 | 68 | 68 | 68 |
| `0x0F` | 56 | 56 | 56 | 56 | 56 | 60 | 64 | 64 | 64 | 36 |
| `0x10` | 32 | 32 | 32 | 32 | 32 | 36 | 40 | 40 | 40 | 40 |
| `0x11` | 24 | 24 | 24 | 24 | 24 | 24 | 28 | 28 | 28 | 28 |
| `0x12` | 24 | 24 | 24 | 28 | 28 | 28 | 32 | 32 | 32 | 32 |
| `0x14` | 32 | 32 | 32 | 32 | 32 | 36 | 36 | 36 | 36 | 36 |
| `0x15`–`0x17` | 40 | 40 | 40 | 40 | 40 | 44 | 44 | 44 | 44 | 44 |
| `0x1B` | 56 | 56 | 56 | 56 | 56 | 60 | 60 | 60 | 60 | 60 |
| `0x20` | 40 | 40 | 40 | 40 | 40 | 40 | 80 | 80 | 80 | 80 |
| `0x22` † | 40 | 40 | 40 | 40 | 40 | 44 | 44 | 44 | 44 | 44 |
| `0x23` | 68 | 68 | 84 | 84 | 84 | 84 | 88 | 88 | 88 | 88 |
| `0x24` | 52 | 52 | 52 | 52 | 52 | 56 | 56 | 56 | 56 | 56 |
| `0x26` | 20 | 20 | 20 | 20 | 20 | 24 | 28 | 28 | 28 | 28 |
| `0x28` | 68 | 68 | 68 | 68 | 68 | 76 | 76 | 76 | 76 | 76 |
| `0x29` | 56 | 56 | 56 | 56 | 56 | 56 | 56 † | 56 † | 56 † | 56 † |
| `0x2B` | 68 | 68 | 72 | 72 | 72 | 76 | 76 | 76 | 76 | 76 |
| `0x2C` | 36 | 36 | 36 | 36 | 36 | 44 | 44 | 44 | 44 | 44 |
| `0x2D` | 64 | 64 | 64 | 64 | 64 | 72 | 72 | 72 | 72 | 72 |
| `0x2E` | 36 | 36 | 36 | 36 | 36 | 40 | 40 | 40 | 40 | 40 |
| `0x2F` | 32 | 32 | 32 | 32 | 32 | 32 | 32 | 32 | 32 | 32 |
| `0x30` | 44 | 44 | 44 | 44 | 44 | 56 | 60 | 60 | 60 | **64** |
| `0x32` | 76 | 76 | 76 | 76 | 76 | 84 | 84 | 84 | 84 | 84 |
| `0x33` | 72 | 72 | 72 | 72 | 72 | 80 | 80 | 80 | 80 | 80 |
| `0x34` | 32 | 32 | 32 | 32 | 32 | 36 | 36 | 36 | 36 | 36 |
| `0x35` | 124 | 124 | 124 | 124 | 124 | 124 | 124 | 124 | 124 | 124 |
| `0x37` | 428 | 428 | 428 | 428 | 428 | 428 | variable | variable | variable | variable |
| `0x38` | 64 | 64 | 64 | 64 | 52 | 52 | 56 | 56 | 56 | 56 |
| `0x39` | 60 | 60 | 60 | 60 | 60 | 60 | 60 | 60 | 60 | 60 |
| `0x3A` | 16 | 16 | 16 | 16 | 16 | 16 | 20 | 20 | 20 | 20 |
| `0x3E` | – | – | – | – | – | – | – | – | – | **44** |

- With these sizes and the variable rules below, a g14.04–g16.01 file frames with no gap and no resynchronisation, and its last record ends exactly at the end-of-stream word − 1. The g14.04–g16.01 cells marked † are not verified: `0x22` is not known to occur, and `0x29` is known to occur only in g14.04 drawings.
- g15.02 uses the g16.01 sizes except `0x0F` = 64 and the 68-byte `0x36` discriminator-`0x08` rows (§1.5). Its `0x1E` and `0x3E` sizes are **Unknown**.

### Variable sizes

`u8(+n)`, `u16(+n)`, `u32(+n)` are little-endian values at record offset `n`. `ceil4(x)` rounds up to a multiple of 4. Sizes are total record bytes.

| Type | Record size | Fields |
| --- | --- | --- |
| `0x03` | g14.04+: `24 + P`; g13.xx †: `16 + P` | Subtype `s` = `u8(+0x10)` (g13.xx: `+0x0C` (w3)); size `z` = `u16(+0x12)` (g13.xx: `+0x0E`); payload at `+0x18` (w6) (g13.xx: `+0x10` (w4)). `P` by subtype: `0x65` → 0; `0x64`, `0x66`, `0x67`, `0x6A` → 4; `0x69` → 8; `0x68`, `0x6B`, `0x6D`, `0x6E`, `0x6F`, `0x71`, `0x73`, `0x78` → `ceil4(z)`; `0x6C` → `4 + 4·u32(payload)`; `0x70`, `0x74` → `4 + u16(payload + 2) + 4·u16(payload)`; `0xF6` → 80; any other → `z` when `z` is 4 or 8 (other values: unsizable). |
| `0x1C` g14.04+ | `16 + h + (21 + 4·L)·36 + 40·T` | `h` = 208 (g15.00, g15.02, g16.01) or 176 (g14.04–g14.14); `T` = `u8(+0x02)`; `L` = `u16(+0x2C)` |
| `0x1C` g13.xx | `b + (F + 3·L)·28` | `b` = 84 (g13.10+) or 80; `F` = 11 (g13.10+) or 10; `L` = `u16(+0x32)`. Verified by framing from g13.0C on (§10.4) |
| `0x1D` | `24 + 256·u16(+0x14) + 56·u16(+0x16)`, plus 4 from g14.04 | |
| `0x1E` | g14.04–g15.00: `28 + ceil4(n)`. g16.01: `32 + ceil4(n)`. g13.0C–g13.15 †: `24 + ceil4(n)`. g13.00–g13.04 †: `20 + ceil4(u32(+0x10))`. | `n` = `u32(+0x14)` (w5), the text length including its closing NUL; 0 for a record without text. Text starts at `+0x1C` (w7) in g14.04–g15.00 and at `+0x20` (w8) in g16.01, and is followed only by zero padding to a multiple of 4; the record has no tail. The text is a parenthesised topology description starting `(SKIDL` (§14.4). Kind byte `u8(+0x02)` ∈ {0, 2, 3, 4}; only kind 0 carries text. |
| `0x1F` | `28 + N·S + E`, `N` = `u16(+0x1A)` | `(S, E)` = (384, 8) g14.14+; (280, 8) g14.04–g14.09; (280, 4) g13.04–g13.15 †; (240, 4) g13.00 † |
| `0x21` | `u32(+0x04)` | Smallest legal value 12 |
| `0x2A` | g14.09+: `12 + 12·n`; g13.10–g14.04: `8 + 12·n`; g13.00–g13.0C †: `8 + 36·n` | `n` = `u16(+0x02)` |
| `0x31` | g14.09+: `28 + ceil4(u16(+0x16))`; earlier: `24 + ceil4(u16(+0x16))` | |
| `0x36` | g14.09+: `36 + N·item`; g14.04: `32 + N·item`; g13.xx †: `28 + N·item` | Discriminator `u16(+0x02)`; `N` = `u32(+0x10)` (g13.xx †: `+0x0C` (w3)). Item size: table below. |
| `0x37` g14.09+ | `32 + 4·u32(+0x10)` | `+0x10` (w4) is the capacity; `u32(+0x14)` the number used (≤ capacity) |
| `0x3B` in the stream † | `1 + ceil4(15 + u32(+0x0C))`, plus 4 from g14.04 | Not known to occur |
| `0x3C` | g14.09+: `16 + 4·u32(+0x0C)`; earlier: `12 + 4·u32(+0x08)` | |
| `0x27` | Everything up to the end-of-stream word − 1 | §4.6 |

`0x36` item size by discriminator (bytes):

| Disc | g13.00–g13.04 † | g13.0C–g13.15 † | g14.04 | g14.09 | g14.14 | g15.00 | g16.01 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `0x02` | 88 | 100 | 108 | 108 | 108 | 108 | 108 |
| `0x03` | 32 | 32 | 64 | 68 | 68 | 68 | 68 |
| `0x05` | 28 | 28 | 28 | 28 | 32 | 32 | 32 |
| `0x06` | 208 | 208 | 8 | 8 | 8 | 8 | 8 |
| `0x08` | 32 | 32 | 64 | 68 | 68 | 68 | 64 |
| `0x0B` | 1016 | 1016 | 1016 | 1016 | 1016 | 1016 | 1016 |
| `0x0C` | 232 | 232 | 232 | 232 | 232 | 232 | 232 |
| `0x0D` | 200 | 200 | 200 | 200 | 200 | 200 | 200 |
| `0x0F` | 20 | 20 | 20 | 20 | 20 | 20 | 20 |
| `0x10` | 108 | 108 | 108 | 108 | 108 | 112 | 112 |
| `0x11` | 1600 | 1600 | 1600 | 1600 | 1600 | 1600 | 1600 |
| `0x12` | 1052 | 1052 | 1052 | 1052 | 1052 | 1052 | 1052 |

- g15.02 uses 68-byte discriminator-`0x08` items (§1.5).

### Types without a size rule

`0x02`, `0x0B`, `0x13`, `0x18`, `0x19`, `0x1A`, `0x25` and `0x3D` have no known size. None is known to occur.

## 4.4 Keys

### Key slot by type

| Type | Key at | Notes |
| --- | --- | --- |
| Most types | `+0x04` (w1) | |
| `0x21` | `+0x08` (w2) | `+0x04` (w1) holds the record length |
| `0x2A` | last 4 bytes of the record | `+0x04` (w1) holds other data |
| `0x35` | `+0x78` (w30) | `+0x04` (w1) is the list-18 `next` (§2.3) |
| `0x27` | none | |
| `0x3B` (attachment) | none | `+0x04` (w1) holds the payload length (§4.7) |

The key of almost every record is referenced by another record or by the header. The exceptions are `0x21` and `0x3E`, whose keys are often unreferenced. Unreferenced records are still valid: they are reached by type, not by key.

### Properties

| Property | Holds |
| --- | --- |
| No two records share a key | yes |
| No record key equals a string id | yes |
| Record keys are above the last string id | yes, except one `0x21` per `.brd` file whose id is `B + 20` (§2.3) |
| `max_key` (header) bounds the keys | **no**: larger keys usually exist (§2.5) |
| Keys are dense | **no**: there are always unused ids below `max_key` |
| File order follows key order | **no** |

Allegro renumbers keys wholesale on some saves, and DBDoctor's repair does too. Software must treat keys as opaque ids valid within one file.

## 4.5 Chains

Records refer to each other only by key; no record holds a file offset.

| Convention | Rule |
| --- | --- |
| `next` word | `+0x08` (w2) for list members; `+0x20` (w8) for `0x2B`; `+0x04` (w1) for `0x35` |
| Header-list chains | Start at the head in the header; end at the list's sentinel (§2.3) |
| Empty list | Head 0 |
| Other chains | Some sublists end by pointing back at their owner, and some chains link through fields of other types (§12) |

Keys can collide with coordinates and other data. Scanning record bodies for a key value finds false matches; follow defined pointer fields only.

## 4.6 End of the record stream and the `0x27` record

- The record stream ends at `end − 1`, where `end` is the header word `0x18C` (g14.xx) or `0x28` (g15.00, g15.02, g16.01).
- Every `.brd` file has exactly one `0x27` record, and it is the last record of the stream. Library parts have none.
- `0x27` carries no length. It runs from its type byte to `end − 1`: 4 header bytes `[0x27][0x00][0x00][0x00]` (bytes 1–3 are always 0), then `(nx + 1)·(ny + 1)` cells, each a run of u32 keys closed by a u32 0. Its length is always `4 + 4·(cells + entries)`. Cell layout and grid: §2.9, §5b.

## 4.7 Attachment chain

A chain of attachment records runs from `end − 1` to the end of the file, back to back.

| Offset | Type | Meaning |
| --- | --- | --- |
| `+0x00` | u8 | `0x3B` |
| `+0x01` | u8 | 0 |
| `+0x02` | u8 | Known values 0 (usual), 1, 2, 3, 4, 5, 9, 14, 16, 46; meaning unknown |
| `+0x03` | u8 | 0 |
| `+0x04` (w1) | u32 | Payload length `n` in bytes |
| `+0x08` (w2) | char[128] | Name, NUL-padded |
| `+0x88` (w34) | char[32] | Class, NUL-padded (may be empty) |
| `+0xA8` (w42) | u32 | Unix time (seconds) |
| `+0xAC` (w43) | u32 | 0 |
| `+0xB0` (w44) | u8 × 4 | `+0xB0` (w44), `+0xB1` = 0; `+0xB2` ∈ {0, 1}; `+0xB3` ∈ {0, 4}; meaning unknown |
| `+0xB4` (w45) | bytes | Payload, `n` bytes, zero-padded to a multiple of 4 |

- Record length = header + `ceil4(n)`. The header is 180 bytes from g14.04 on and 176 bytes before (g13.0C to g13.15): there the payload starts at `+0xB0` (w44) and the four bytes at `+0xB0` are absent. With that length the chain ends exactly at the end of the file on 129 of 143 boards from g14.04 on and on 66 of 68 earlier ones; with the other length, on none.
- In `.brd` files the chain ends exactly at the end of the file.
- A chain whose last record runs past the end of the file marks a copy cut short inside the chain: the board records before `end − 1` are whole, and the attachments from the cut on, `ALLEGRO_DESIGN_WAS_LAST_SAVED` among them, are lost. **T**: on the 13 fixture boards the chain ends exactly at the end of the file; a fixture board cut to 90% of its bytes ends 117,970 bytes before its chain does. The reader reads such a board and says it is cut short; `formatVersion` is then the release of the database family (§1.2).
- The file-size word (§2.2) gives how many bytes a cut copy lacks, wherever the cut lands. **T**: on the 14 fixture boards it equals the file length; of 262 web-sourced Allegro boards it equals the length on 233 and is less on 29, and on none is it more. A word larger than the file marks a cut copy, and the difference is what is missing, which the chain alone does not show: a cut deep in the chain leaves only the last record read to measure, and a cut on the boundary between two records leaves the chain closed. The reader takes the larger of the two shortfalls. `formatVersion` is the database family's release only when `ALLEGRO_DESIGN_WAS_LAST_SAVED` is among the records lost.
- Old library parts may add zero fill up to a 1 KiB multiple after the chain; the header word `0x20` excludes it (§2.11).
- g14.00 files also use the 176-byte header (§1.5).
- Names and payload contents: §16. Release information in two of them: §1.2.

## 4.8 Padding

- Correctly sized records leave no zero bytes between them.
- In g14.04–g16.01 there are no zero bytes between records once every record is sized by the rules of §4.3. Zero runs after a `0x36` mean a wrong discriminator item size (for example 32 instead of 28 for discriminator `0x05` at g14.09, or 64 instead of 68 for discriminator `0x08` at g15.02).
- A g16.01 file sized with 60-byte `0x30` records shows a 4-byte zero run after almost every `0x30`: the record is 64 bytes.
- Attachment payloads are padded to 4 bytes (§4.7).

## 4.9 Checking a walk

A walk that sizes every record correctly satisfies all of these:

| Check | Rule |
| --- | --- |
| End | The last record ends exactly at `end − 1`, and the byte there is `0x3B` |
| Gaps | No bytes between records |
| Count | Records, except the `0x27`, plus string entries = header `0x14` (§2.10) |
| Keys | No duplicate keys |
| Lists | Every non-empty header list ends on its sentinel; lists 9 and 18 link through `+0x20` and `+0x04`, and pair 20 is not a list (§2.3) |
| `0x27` | Its cell count equals `(nx + 1)·(ny + 1)` from the header |

A walk can pass a resynchronisation count of zero and still be wrong: a mis-sized record can swallow its neighbours, or text inside a record can parse as records. Duplicate keys and a wrong object count expose both.

## 4.10 Words shared by many types

Two words recur in many record types. They are described once here; the type sections (§5a, §5b, §6–§13) refer to them by these names.

### Display word

A u32 at `+0x10` (w4) of the types below (`+0x0C` (w3) in the 84-byte g14.04 `0x23`).

| Type | Bits 16–23 used | Other known bits |
| --- | --- | --- |
| `0x01` ARC | never | `0x100`, `0x200` (rare) |
| `0x05` CONNECT LINE | yes | `0x8000` (common), `0x80`, bits 29–30 |
| `0x0E` FILLED RECTANGLE | yes | – |
| `0x14` LINE | yes | `0x80` |
| `0x15`–`0x17` segments | never | `0x80`, `0x100`, `0x200` (rare) |
| `0x1B` NET | yes | bits 24–31 (rare) |
| `0x23` RATSNEST | yes | byte 3 = `0x25` |
| `0x24` RECTANGLE | yes | `0x100` |
| `0x28` SHAPE | yes | `0x80`, bits 29–30 (rare) |
| `0x2C` GROUP | yes | `0x80` (kind `0x20`) |
| `0x2D` SYMBOL | yes | `0x400`, `0x200` = embedded placement (§11.5), bits 24–31 (rare) |
| `0x2E` T | never | `0x100` (common) |
| `0x30` TEXT | yes | – |
| `0x32` SYMBOL PIN | yes | bits 29–30 (rare) |
| `0x33` VIA | yes | bits 29–30 (rare) |
| `0x34` VOID | never | none: 0 or `0x20` only |

Behaviour on every type:

- Bit `0x20` is the usual bit on every type except `0x2E` (usually `0x100`) and `0x2D` (usually `0x400`). On `0x0E`, `0x30` and `0x34` it is the only bit set below bit 16.
- Bits 16–23 are a byte, not independent flags (known values up to 201). They, and the rare bits 24–31, are non-zero only when bit `0x20` is set.
- **Unconfirmed:** bit `0x20` means the object has its own display colour and bits 16–23 hold its colour-wheel slot (§9.7). On `0x2C` kind `0x01` the u16 at `+0x12` is that slot.
- The other bits are type-specific. Their meaning is **Unknown**, except `0x2D` bit `0x200` (embedded placement).

### Auxiliary word

A u32 that is usually 0 in every record of a file. Some files hold values in it in many record types at once.

| Type | Offset g14.04 | Offset g14.09–g16.01 | Value when non-zero |
| --- | --- | --- | --- |
| `0x01` ARC | `+0x14` (w5) | same | key-range number |
| `0x03` ATTRIBUTE | `+0x14` (w5) | same | key-range number |
| `0x05` CONNECT LINE | `+0x14` (w5) | same | key-range number |
| `0x06` COMPONENT DEFINITION | `+0x24` (w9) | same | small integer (1 … N) |
| `0x07` COMPONENT INSTANCE | `+0x14` (w5) | same | string id, or a small integer |
| `0x08` COMPONENT PIN DEFINITION | `+0x1C` (w7) | same | key-range number |
| `0x0D` SYMFIX PIN | `+0x20` (w8) | `+0x24` (w9) | key-range number |
| `0x0E` FILLED RECTANGLE | `+0x14` (w5) | same | key-range number |
| `0x0F` FUNCTION DEFINITION | – | `+0x0C` (w3) | small integer |
| `0x10` FUNCTION INSTANCE | – | `+0x14` (w5) | string id, or a small integer |
| `0x11` FUNCTION PIN DEFINITION | – | `+0x10` (w4) | key-range number |
| `0x12` FUNCTION PIN INSTANCE | – | `+0x1C` (w7) | key-range number |
| `0x14` LINE | `+0x14` (w5) | same | key-range number |
| `0x15`–`0x17` segments | `+0x14` (w5) | same | key-range number |
| `0x1B` NET | `+0x18` (w6) | same | string id |
| `0x24` RECTANGLE | `+0x14` (w5) | same | key-range number |
| `0x26` RELATION | – | `+0x18` (w6) | key-range number |
| `0x28` SHAPE | `+0x38` (w14) | same | key-range number |
| `0x2B` SYMBOL DEFINITION | `+0x48` (w18) | same | string id |
| `0x2C` GROUP | `+0x28` (w10) | same | key-range number |
| `0x2D` SYMBOL | `+0x14` (w5) | same | string id |
| `0x2E` T | `+0x14` (w5) | same | key-range number |
| `0x30` TEXT | `+0x18` (w6) | same | key-range number |
| `0x32` SYMBOL PIN | `+0x14` (w5) | same | key-range number |
| `0x33` VIA | `+0x14` (w5) | same | key-range number |
| `0x34` VOID | `+0x14` (w5) | same | key-range number |

Behaviour:

- The words are non-zero together. A file that uses them carries non-zero values in many of these types, though not in every record; a few files carry them in only some types. Files of every family from g14.04 to g16.01 can use them. In most files every one of these words is 0 in every record.
- A **key-range number** is an integer in the range of record keys. It names records of many unrelated types, or nothing; it is usually lower than the record's own key, can exceed `max_key`, and no record points back. A string-id value names an entry of the string table, usually one per record. A small integer is below 2,000.
- On the `0x03` ATTRIBUTE the word is usually 0; every subtype carries it the same way, including `0x65`, which has no value of its own (§13.2).
- Meaning: **Unknown.** Never follow the word as a link.

The two words of `0x3E` at `+0x14` and `+0x20` (§5b.32) are not the auxiliary word: they are never 0, `+0x20` is always 1.2 × `+0x14`, and they occur only in files without the auxiliary word.

---

# 5a. Block types 0x01–0x1F

**Points that are easy to misread**

- Byte 0 is the type and byte 1 is 0 or 2 for every type in this range. Byte 1 is 2 only on `0x01`, `0x05`, `0x0E`, `0x14`, `0x15`–`0x17` and `0x1B`, and only on a small minority of those records (5a.2). What 2 means: **Unknown.**
- Every type in this range keeps its key at `+0x04` (w1), none is keyless, and no two records share a key.
- In this range there are five layouts from g14.04 on: g14.04, g14.09, g14.14, g15.00 and g16.01. g14.09 and g14.14 differ only in the `0x1F` row stride, g14.14 and g15.00 only in the `0x1C` prologue, g15.00 and g16.01 only in `0x0F` and `0x1E`. g14.04 differs from g14.09 in nine types. The g13.xx families † add further variants (5a.3).
- Byte 2 is the class and byte 3 the subclass only for `0x05`, `0x09`, `0x0A`, `0x0C`, `0x0E` and `0x14`. On `0x01` and `0x15`–`0x17` byte 2 is 0 and byte 3 holds flags; the parent record carries the layer. `0x03` uses bytes 2–3 as a property code, `0x1C` as trailer count and start layer, `0x1D`, `0x1E` and `0x1F` byte 2 as a kind (5a.2).
- `0x03` is `[0x03|code<<16][key][next][owner]`, then the subtype, which is the byte at `+0x10` alone; byte `+0x11` is a separate flag byte; the length is the u16 at `+0x12`. The word at `+0x14` is the auxiliary word (§4.10), not always 0. The value starts at `+0x18`. `0x68` is the only text subtype; `0x6B`, `0x6E`, `0x71` and `0x73` are length-counted binary.
- Records of every type in this range follow each other back to back, given the right `0x1E` size: the length is the u32 at `+0x14` in every family from g14.04 on, and the record is `0x1C + ceil4(length)` bytes (g14.04–g15.00) or `0x20 + ceil4(length)` (g16.01).

## 5a.1 Conventions

| Item | Meaning |
| --- | --- |
| `+0x14 (w5)` | Byte offset from the type byte of the record; w = 32-bit word index when aligned |
| Size | Whole record length in bytes, type byte included |
| key → T | The word holds the key of a record of type T |
| Sentinel | The reserved key that ends a header list: `B + i` for list `i`, `B` from the header (§2.3) |
| Board units | Signed 32-bit coordinate units (§6.1) |
| Angle | Millidegrees, u32 or i32, 0 ≤ value < 360000 |
| Double | 8 bytes, two little-endian u32, **high word first** (§6.3) |
| String id | Index into the string table (§3) |
| Labels | Layout families by magic (§1): g13.00, g13.04, g13.0C, g13.10, g13.15 (together g13.xx †), g14.04, g14.09, g14.14, g15.00, g15.02, g16.01 |
| g14.04+ | g14.04 and every later label |
| g14.09+ | g14.09, g14.14, g15.00, g15.02 and g16.01 |

All integers are little-endian. Every record in this range has its key at `+0x04` (w1). Columns marked † describe g13.xx families. † Not verified against real files.

## 5a.2 Rules for the whole range

### Word 0

| Byte | Content |
| --- | --- |
| `+0x00` | Type |
| `+0x01` | 0 or 2. 2 occurs only on the types in table 5a-B1. **Unknown** what it means. |
| `+0x02`, `+0x03` | Per type, see table 5a-B2 |

Table 5a-B1: families in which byte 1 = 2 occurs (– = not known to occur). Where it occurs it is uncommon.

| Type | g14.04 | g14.09 | g14.14 | g15.00 | g16.01 |
| --- | --- | --- | --- | --- | --- |
| `0x01` | – | yes | yes | yes | yes |
| `0x05` | – | yes | yes | yes | yes |
| `0x0E` | – | yes | yes | yes | yes |
| `0x14` | – | – | – | yes | yes |
| `0x15`–`0x17` | yes | yes | yes | yes | yes |
| `0x1B` | yes | yes | yes | yes | yes |

Segments and arcs with byte 1 = 2 usually belong to a `0x05` cline. The cline's own byte 1 is then 0. A cline with byte 1 = 2 normally has segments with byte 1 = 0. The value is not inherited along any link.

Table 5a-B2: bytes 2 and 3.

| Type | Byte 2 | Byte 3 |
| --- | --- | --- |
| `0x01`, `0x15`–`0x17` | 0 | Flags: `0x40` = clockwise on `0x01`. On `0x15`–`0x17` `0x40` occurs rarely, meaning unknown. No other bit is set. |
| `0x03` | Property code, u16 over bytes 2–3 (§13) | |
| `0x04`, `0x07`, `0x08`, `0x0D`, `0x0F`, `0x10`, `0x12`, `0x1B` | 0 | 0 |
| `0x05` | Class: always 6 | Subclass: 0–13 or `0xFD` |
| `0x06` | Known values: 1, 2, 3 (most common), 4; meaning unknown | 0 |
| `0x09` | Class: always 6 | Subclass: 0–13 |
| `0x0A` | Class: always 5 | Subclass: 0–13, `0xF5`–`0xFD` |
| `0x0C` | Class: 1, 4 or 7 | Subclass |
| `0x0E` | Class: 1, 4, 6, 7, 8, 9, 11, 15, 19, 20, 25, 26, 27 | Subclass |
| `0x11` | Known values: 1 (most common), 2, 5, 6, 7, 9; meaning unknown | Known values: 0, 1; meaning unknown |
| `0x14` | Class: 1, 2, 4, 5, 6, 7, 8, 9, 13, 20, 23, 25, 26, 27 | Subclass |
| `0x1C` | Trailer count T (0; rarely 1, in g16.01) | Start layer of the span, 0–12 |
| `0x1D` | Kind: always 0 | 0 |
| `0x1E` | Kind: 0, 2, 3 or 4. Text is present only when 0. | 0 |
| `0x1F` | Kind: 0 = spacing set, 1 = same-net spacing set | 0 |

Class and subclass codes are listed in §9.

### Keys, links and chains

- The key is the u32 at `+0x04` (w1) in every type of this range. Keys are unique within a file.
- A list member's `next` word is `+0x08` (w2) in every type here except `0x0D` and `0x11` (`+0x0C`, w3) and `0x0F` (`+0x30` in g14.09–g15.00, `+0x2C` in g14.04, `+0x14` in g16.01). `0x09` has no `next`.
- A chain owned by a record ends by naming its owner, never with 0. One exception: some `0x0D` pins have `next` = 0 and owner = 0 (5a.16).
- A chain on a header list ends on the list's sentinel (§2.3). Records owned by the design rather than by another record name a sentinel as their owner (`0x0E`, `0x14`, `0x03`, `0x04`).

### Header lists

| List | Types from this range |
| --- | --- |
| 0 | `0x04` whose net word is list 0's sentinel (a minority of `0x04`) |
| 1 | every `0x06` |
| 2 | `0x0C` (most of them; the rest are on list 16) |
| 3 | `0x0E` owned by the design (with `0x28`) |
| 4 | `0x14` owned by the design |
| 5 | every `0x1B` |
| 6 | every `0x1C` |
| 10 | `0x03` owned by the design (g14.04–g14.14, with `0x30`) |
| 11 | `0x0A` (most of them; the rest are on list 22) |
| 12 | every `0x1D`, `0x1E`, `0x1F` |
| 16 | `0x0C` not on list 2 |
| 22 | `0x0A` not on list 11 |
| 23 | `0x03` owned by the design (g15.00, g16.01) |

No other type of this range is ever on a header list. What separates the `0x0C` of list 2 from those of list 16, and the `0x0A` of list 11 from those of list 22: **Unknown.**

### Two words shared by many types

Many types of this range carry the **display word** (`+0x10` of `0x01`, `0x05`, `0x0E`, `0x14`, `0x15`–`0x17`, `0x1B`) and the **auxiliary word** (`0x01`, `0x03`, `0x05`, `0x06`, `0x07`, `0x08`, `0x0D`, `0x0E`, `0x0F`, `0x10`, `0x11`, `0x12`, `0x14`, `0x15`–`0x17`, `0x1B`). Both are described once, with every offset, in §4.10.

## 5a.3 Record sizes

Total bytes, type byte included. g≤12: **Unknown** for every type.

| Type | g13.00 † | g13.04 † | g13.0C † | g13.10 † | g13.15 † | g14.04 | g14.09 | g14.14 | g15.00 | g16.01 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `0x01` | 80 | 80 | 80 | 80 | 80 | 84 | 84 | 84 | 84 | 84 |
| `0x02` | – | – | – | – | – | – | – | – | – | – |
| `0x03` | 16+P | 16+P | 16+P | 16+P | 16+P | 24+P | 24+P | 24+P | 24+P | 24+P |
| `0x04` | 20 | 20 | 20 | 20 | 20 | 20 | 24 | 24 | 24 | 24 |
| `0x05` | 60 | 60 | 60 | 60 | 60 | 68 | 68 | 68 | 68 | 68 |
| `0x06` | 36 | 36 | 36 | 36 | 36 | 40 | 40 | 40 | 40 | 40 |
| `0x07` | 40 | 40 | 40 | 40 | 40 | 48 | 48 | 48 | 48 | 48 |
| `0x08` | 24 | 24 | 24 | 24 | 24 | 32 | 32 | 32 | 32 | 32 |
| `0x09` | 44 | 44 | 44 | 44 | 44 | 48 | 52 | 52 | 52 | 52 |
| `0x0A` | 68 | 68 | 68 | 68 | 68 | 72 | 76 | 76 | 76 | 76 |
| `0x0B` | – | – | – | – | – | – | – | – | – | – |
| `0x0C` | 56 | 56 | 56 | 56 | 56 | 64 | 68 | 68 | 68 | 68 |
| `0x0D` | 40 | 40 | 40 | 40 | 40 | 44 | 48 | 48 | 48 | 48 |
| `0x0E` | 60 | 60 | 60 | 60 | 60 | 68 | 68 | 68 | 68 | 68 |
| `0x0F` | 56 | 56 | 56 | 56 | 56 | 60 | 64 | 64 | 64 | 36 |
| `0x10` | 32 | 32 | 32 | 32 | 32 | 36 | 40 | 40 | 40 | 40 |
| `0x11` | 24 | 24 | 24 | 24 | 24 | 24 | 28 | 28 | 28 | 28 |
| `0x12` | 24 | 24 | 24 | 28 | 28 | 28 | 32 | 32 | 32 | 32 |
| `0x13` | – | – | – | – | – | – | – | – | – | – |
| `0x14` | 32 | 32 | 32 | 32 | 32 | 36 | 36 | 36 | 36 | 36 |
| `0x15`–`0x17` | 40 | 40 | 40 | 40 | 40 | 44 | 44 | 44 | 44 | 44 |
| `0x18`–`0x1A` | – | – | – | – | – | – | – | – | – | – |
| `0x1B` | 56 | 56 | 56 | 56 | 56 | 60 | 60 | 60 | 60 | 60 |
| `0x1C` | F1 | F1 | F1 | F2 | F2 | F3 | F3 | F3 | F4 | F4 |
| `0x1D` | 24+M | 24+M | 24+M | 24+M | 24+M | 28+M | 28+M | 28+M | 28+M | 28+M |
| `0x1E` | 20+D | 20+D | 24+D | 24+D | 24+D | 28+D | 28+D | 28+D | 28+D | 32+D |
| `0x1F` | 32+240n | 32+280n | 32+280n | 32+280n | 32+280n | 36+280n | 36+280n | 36+384n | 36+384n | 36+384n |

A dash means the size is **Unknown**. Types `0x02`, `0x0B`, `0x13`, `0x18`, `0x19` and `0x1A` are not known to occur.

g15.02 (magic `0x00150200`, §1.5) uses the g15.00 size for the types of this range known in that family, including the 64-byte `0x0F`. Its `0x1E` size is **Unknown**.

| Symbol | Rule |
| --- | --- |
| P (`0x03`) | Payload size, from the subtype at `+0x10` (g13.xx †: `+0x0C`) and the length u16 at `+0x12` (g13.xx †: `+0x0E`); table 5a-03 |
| F1 | `360 + 84·L`, L = u16 `+0x32` († for g13.00 and g13.04) |
| F2 | `392 + 84·L`, L = u16 `+0x32` |
| F3 | `192 + 36·(21 + 4·L) + 40·T`, L = u16 `+0x2C`, T = byte `+0x02` |
| F4 | `224 + 36·(21 + 4·L) + 40·T` |
| M (`0x1D`) | `56·L + 256·V`, V = u16 `+0x14`, L = u16 `+0x16` |
| D (`0x1E`) | `ceil4(u32 +0x14)`; g13.00 and g13.04 †: `ceil4(u32 +0x10)` |
| n (`0x1F`) | u16 `+0x1A` |

Where the sizes change:

| Boundary | Types |
| --- | --- |
| g13.00 → g13.04 † | `0x1F` stride 240 → 280 |
| g13.04 → g13.0C † | `0x1E` length word `+0x10` → `+0x14` |
| g13.0C → g13.10 † | `0x12` 24 → 28; `0x1C` F1 → F2 |
| g13.15 † → g14.04 | Most fixed types grow by 4 or 8; `0x03` header 16 → 24; `0x1D` gains a 4-byte tail; `0x1F` tail 4 → 8; `0x1E` gains the word at `+0x18`; `0x1C` new layout |
| g14.04 → g14.09 | `0x04`, `0x09`, `0x0A`, `0x0C`, `0x0D`, `0x0F`, `0x10`, `0x11`, `0x12` grow by 4 |
| g14.09 → g14.14 | `0x1F` stride 280 → 384 |
| g14.14 → g15.00 | `0x1C` prologue 176 → 208 bytes |
| g15.00 → g16.01 | `0x0F` 64 → 36; `0x1E` header 28 → 32 |

## 5a.4 0x01 ARC SEGMENT

One arc of a cline, line, shape or void outline. Arcs are reached through their parent's segment ring.

| Offset (g14.04+) | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x02` | same | 0 | u8 | |
| `+0x03` | same | Flags: `0x40` = clockwise | u8 | 0 or `0x40` |
| `+0x08` (w2) | same | Next in the parent's ring | key → `0x01`, `0x15`–`0x17`, or the parent | never 0 |
| `+0x0C` (w3) | same | Parent | key → `0x28`, `0x34`, `0x14` or `0x05` | always set |
| `+0x10` (w4) | ? | Display word (§4.10) | u32 | usually 0; else `0x20` |
| `+0x14` (w5) | absent | Auxiliary word (§4.10) | u32 | §4.10 |
| `+0x18` (w6) | `+0x14` | Width | i32, board units | ≥ 0; usually 0 |
| `+0x1C`, `+0x20` | `+0x18`, `+0x1C` | Start x, y | i32, board units | |
| `+0x24`, `+0x28` | `+0x20`, `+0x24` | End x, y | i32, board units | equal to the start for a full circle |
| `+0x2C` | `+0x28` | Centre x | double, board units | |
| `+0x34` | `+0x30` | Centre y | double, board units | |
| `+0x3C` | `+0x38` | Radius | double, board units | > 0 |
| `+0x44`..`+0x50` (w17–w20) | `+0x40`..`+0x4C` | Box xmin, ymin, xmax, ymax | 4 × i32, board units | sometimes all 0 |

- Start and end lie on the circle: their distance to the centre equals the radius within 2 board units (or 1e-6 of the radius), with rare exceptions.
- The arc runs from start to end clockwise when bit `0x40` is set, anticlockwise otherwise. The box agrees: when set, it matches the sweep in the flagged direction, not the opposite one.
- The box is the exact extent of the swept arc when the width is 0, and that extent grown by width/2 on every side when the width is non-zero. A box of all zeros means "not stored".

## 5a.5 0x02 OBSTACLE HOLE

Not known to occur. Size, key position and fields: **Unknown.**

## 5a.6 0x03 ATTRIBUTE

A property value attached to a record or to the design. Codes and their meanings are in §13.

| Offset (g14.04+) | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x02` | same | Property code | u16 | §13 |
| `+0x08` (w2) | same | Next attribute of the same owner; the last names the owner | key → `0x03`, or the owner | rarely names a sentinel |
| `+0x0C` (w3) | absent | Owner | key → any type; or a sentinel for design-level attributes | |
| `+0x10` | `+0x0C` | Subtype (value type) | u8 | table 5a-03 |
| `+0x11` | ? | Flags | u8 | Known values: 0 (usual), `0x04`, `0x01`, `0x10`; meaning unknown |
| `+0x12` | `+0x0E` | Length: text bytes including the NUL, 0 for scalars | u16 | |
| `+0x14` (w5) | absent | Auxiliary word (§4.10) | u32 | §4.10 |
| `+0x18` | `+0x10` | Value | per subtype | |

A few `next` and owner words name no record in the file. What they point to: **Unknown.**

Table 5a-03: subtypes. P = bytes after `+0x18` (g13.xx †: after `+0x10`).

| Subtype | P | Value | Occurs |
| --- | --- | --- | --- |
| `0x64` | 4 | i32 integer (angle, time, count) | yes |
| `0x65` | 0 | none: the record's presence is the value | yes |
| `0x66` | 4 | i32 length in board units | yes |
| `0x67` | 4 | u32; meaning unknown | rarely |
| `0x68` | ceil4(length) | NUL-terminated text | yes |
| `0x69` | 8 | 8 bytes; meaning unknown | yes |
| `0x6A` | 4 | string id | yes |
| `0x6B` | ceil4(length) | length-counted binary; meaning unknown; the record is always 480 bytes | yes |
| `0x6C` | 4 + 4·count | u32 count, then count × u32 | yes |
| `0x6D` | ceil4(length) | **Unknown** | not known to occur |
| `0x6E` | ceil4(length) | length-counted binary; meaning unknown | yes |
| `0x6F` | ceil4(length) | **Unknown** | not known to occur |
| `0x70`, `0x74` | 4 + x1 + 4·x0 | u16 x0, u16 x1, then data | yes |
| `0x71`, `0x73` | ceil4(length) | length-counted binary (not printable text); meaning unknown | yes |
| `0x78` | ceil4(length) | **Unknown** | not known to occur |
| `0xF6` | 80 | 80 bytes; meaning unknown | not known to occur |
| other | 4 or 8 when the length is 4 or 8; otherwise **Unknown** | | not known to occur |

- The subtype is one byte. Reading `+0x10` as a u16 turns some records into unknown subtypes, because `+0x11` carries flags.
- A `0x65` record has no value word: its presence is the value. Its `+0x14` is the auxiliary word like that of every other subtype (§4.10); for no property code does it consistently name one record type.

## 5a.7 0x04 BRANCH

One connected piece of a net. Heads a ring of member objects.

| Offset (g14.09+) | g14.04 | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x08` (w2) | same | Next branch of the net; the last names the net | key → `0x04` or `0x1B` | |
| `+0x0C` (w3) | same | Net | key → `0x1B`, or list 0's sentinel | sometimes the sentinel |
| `+0x10` (w4) | same | First member | key → `0x32`, `0x28`, `0x05`, `0x33` | never 0 |
| `+0x14` (w5) | absent | 0 | u32 | always 0 |

- Members link through their own `+0x08` and the last names the branch. Each member's `+0x0C` names the branch.
- A branch whose net word is list 0's sentinel is on header list 0, not on a net.
- g13.xx †: same as g14.04.

## 5a.8 0x05 CONNECT LINE (cline)

A routed trace between two objects. Same layout in g14.04 and g14.09+.

| Offset (g14.04+) | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x02` | same | Class | u8 | 6 |
| `+0x03` | same | Subclass (etch layer) | u8 | 0–13, `0xFD` |
| `+0x08` (w2) | same | Next member of the branch ring; the last names the branch | key → `0x05`, `0x33`, `0x32`, `0x28`, or the `0x04` | |
| `+0x0C` (w3) | same | Branch | key → `0x04`, or `0x2B` (rare: clines inside a symbol definition) | |
| `+0x10` (w4) | ? | Display word (§4.10) | u32 | often 0 |
| `+0x14` (w5) | ? | Auxiliary word (§4.10) | u32 | §4.10 |
| `+0x18` (w6) | absent | Next object of a via-structure chain (§11.5); the last names the instance | key → `0x33`, `0x05`, `0x2D`, or 0 | rarely non-zero; non-zero only together with `+0x1C` |
| `+0x1C` (w7) | absent | Owning via-structure instance (§11.5) | key → `0x2D`, or 0 | |
| `+0x20` (w8) | `+0x18` | End 0 header | u8, u8, u16 | Known values: 0 (almost always), `0x1FC`, `0x200`, `0x202`, `0x206`; meaning unknown |
| `+0x24` (w9) | `+0x1C` | End 0 object | key → `0x33`, `0x32`, `0x28`, `0x2E` | rarely 0 |
| `+0x28` (w10) | `+0x20` | End 0 chain: next connection at that object | key → `0x05`, `0x09`, or 0 | |
| `+0x2C` (w11) | `+0x24` | End 1 header | as end 0 | |
| `+0x30` (w12) | `+0x28` | End 1 object | as end 0 | |
| `+0x34` (w13) | `+0x2C` | End 1 chain | as end 0 | |
| `+0x38` (w14) | `+0x30` | First segment; the ring closes on the cline | key → `0x15`, `0x16`, `0x17`, `0x01` | always set |
| `+0x3C` (w15) | `+0x34` | Attribute chain | key → `0x03`, or 0 | sometimes set |
| `+0x40` (w16) | `+0x38` | Attachment | key → `0x26`, or 0 | sometimes set |

- The two end entries have the same layout as those of `0x09` (5a.12).

## 5a.9 0x06 COMPONENT DEFINITION

A part type: device and package. Same layout in g14.04 and g14.09+. g13.xx † (36 bytes): **Unknown.**

| Offset (g14.04+) | Field | Type | Values |
| --- | --- | --- | --- |
| `+0x02` | Known values: 1, 2, 3, 4; meaning unknown | u8 | |
| `+0x08` (w2) | Next on header list 1 | key → `0x06`, or list 1's sentinel | |
| `+0x0C` (w3) | Device name | string id | always set |
| `+0x10` (w4) | Package (symbol) name | string id | always set |
| `+0x14` (w5) | First instance (chain through `0x07 +0x08`) | key → `0x07` | always set |
| `+0x18` (w6) | First function (chain through `0x0F +0x30`) | key → `0x0F` | always set |
| `+0x1C` (w7) | First pin definition (chain through `0x08 +0x08`) | key → `0x08` | rarely 0 |
| `+0x20` (w8) | Attribute chain | key → `0x03` | rarely 0 |
| `+0x24` (w9) | Auxiliary word (§4.10): may be a small integer 1 … N, else 0 | u32 | |

## 5a.10 0x07 COMPONENT INSTANCE

One reference designator. Same layout in g14.04 and g14.09+.

| Offset (g14.04+) | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x08` (w2) | ? | Next instance of the definition; the last names the `0x06` | key → `0x07`, `0x06` | |
| `+0x0C` (w3) | ? | Definition | key → `0x06` | always set |
| `+0x10` (w4) | ? | 0 | u32 | always 0 |
| `+0x14` (w5) | ? | Auxiliary word (§4.10): may be a string id or a small integer, else 0 | u32 | |
| `+0x18` (w6) | ? | Placed symbol | key → `0x2D`, or 0 (unplaced) | |
| `+0x1C` (w7) | `+0x14` | Reference designator | string id | always set |
| `+0x20` (w8) | ? | First function instance | key → `0x10` | always set |
| `+0x24` (w9) | ? | Attribute chain | key → `0x03`, or 0 | usually set |
| `+0x28` (w10) | ? | Attachment | key → `0x26`, or 0 | sometimes set |
| `+0x2C` (w11) | ? | First placed pin (chain through `0x32 +0x34`) | key → `0x32` | rarely 0 |

## 5a.11 0x08 COMPONENT PIN DEFINITION

A logical pin number of a part. Same layout in g14.04 and g14.09+.

| Offset (g14.04+) | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x08` (w2) | **Unknown** | Next pin of the definition; the last names the `0x06` | key → `0x08`, `0x06` | |
| `+0x0C` (w3) | ? | Definition | key → `0x06` | always set |
| `+0x10` (w4) | `+0x08` | Pin number | string id | always set |
| `+0x14` (w5) | `+0x10` | Function pin (carries the pin name) | key → `0x11` | almost always set |
| `+0x18` (w6) | absent | 0 | u32 | always 0 |
| `+0x1C` (w7) | absent | Auxiliary word (§4.10) | u32 | §4.10 |

## 5a.12 0x09 CONNECTION

A contact between two objects. It has no `next` and is on no header list.

| Offset (g14.09+) | g14.04 | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- | --- |
| `+0x02` | same | same | Class | u8 | 6 |
| `+0x03` | same | same | Subclass | u8 | 0–13 |
| `+0x08`..`+0x18` (w2–w6) | `+0x08`..`+0x14` | `+0x08`..`+0x10` | 0 | u32 | always 0 |
| `+0x1C` (w7) | `+0x18` | `+0x14` | End 0 header | u8, u8, u16 | always 0 |
| `+0x20` (w8) | `+0x1C` | `+0x18` | End 0 object | key → `0x28`, `0x33`, `0x32`, rarely `0x0E` | never 0 |
| `+0x24` (w9) | `+0x20` | `+0x1C` | End 0 chain | key → `0x09`, `0x05`, or 0 | |
| `+0x28` (w10) | `+0x24` | `+0x20` | End 1 header | u8, u8, u16 | always 0 |
| `+0x2C` (w11) | `+0x28` | `+0x24` | End 1 object | key → `0x33`, `0x32`, `0x28`, `0x0E` | never 0 |
| `+0x30` (w12) | `+0x2C` | `+0x28` | End 1 chain | key → `0x09`, `0x05`, or 0 | |

In g14.09+ the six words `+0x08`–`+0x1C` are 0 (the last is the end 0 header). The end entries always sit in the last 24 bytes. Each object keeps the head of its connection chain (§12).

## 5a.13 0x0A DRC ERROR

A design-rule violation marker. g14.09, g14.14, g15.00 and g16.01 share one layout; g14.04 lacks the word at `+0x30`.

| Offset (g14.09+) | g14.04 | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x02` | same | Class | u8 | 5 |
| `+0x03` | same | Subclass | u8 | 0–13, `0xF5`–`0xFD` |
| `+0x08` (w2) | same | Next marker; the last names list 11's or list 22's sentinel | key → `0x0A` | |
| `+0x0C` (w3) | same | 0 | u32 | always 0 |
| `+0x10` (w4) | same | 0, or `(kind << 24) \| code`; kind 1: `code` is a property code (§15.3) | u32 | usually 0 |
| `+0x14`, `+0x18` | same | Point 1 x, y | i32, board units | |
| `+0x1C`, `+0x20` | same | Point 2 x, y | i32, board units | |
| `+0x24` (w9) | same | Constraint-set name | string id, or 0 | usually set; when set, almost always equal to a `0x1D`/`0x1F` set name (§15.3) |
| `+0x28` (w10) | same | Anchor object | key → `0x33`, `0x16`, `0x28`, `0x32` … | always set |
| `+0x2C` (w11) | same | Second object | key, or 0 | |
| `+0x30` (w12) | absent | 0 | u32 | always 0 |
| `+0x34` (w13) | `+0x30` | Check code: bits 0–15 = DRC-mode code (§22), bits 16–31 flags (§15.3) | u32 | |
| `+0x38` (w14) | `+0x34` | Known values: `0x660D0001` (most common), `0x660D0004`, `0x660D0002`, `0x110D0004`, `0x640D0004`, `0x680D0001` …; byte 0 is 1 or 2 on list 11 and 4 on list 22 (§15.3); meaning unknown | u32 | |
| `+0x3C` (w15) | `+0x38` | Known values: signed, often 0, e.g. 350, 50, 1000, −1, −10001. **Unconfirmed:** the value the DRC found (§15.3) | i32 | |
| `+0x40` (w16) | `+0x3C` | 0 | u32 | almost always 0 |
| `+0x44` (w17) | `+0x40` | Attribute chain | key → `0x03`, or 0 | sometimes set |
| `+0x48` (w18) | `+0x44` | Group or attachment | key → `0x2C` or `0x26`, or 0 | rarely set |

g13.xx † (68 bytes): **Unknown.**

## 5a.14 0x0B EXTERNAL REFERENCE

Not known to occur. Size, key position and fields: **Unknown.**

## 5a.15 0x0C FIGURE

A drill-legend glyph.

| Offset (g14.09+) | g14.04 | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x02` | same | Class | u8 | 1, 4, 7 |
| `+0x03` | same | Subclass | u8 | |
| `+0x08` (w2) | same | Next on list 2 or list 16 | key → `0x0C`, or the sentinel | |
| `+0x0C`, `+0x10` | same | 0 | u32 | always 0 |
| `+0x14` (w5) | same | Figure code (low byte) and flags (bit 8) | u32 | table 5a-0C |
| `+0x18` (w6) | same | Characters: up to 3 ASCII characters, NUL-padded (char[4]) | char[4] | always set on code-0 figures, sometimes on others; usually 1 character |
| `+0x1C` (w7) | same | 0 | u32 | always 0 |
| `+0x20`, `+0x24` | `+0x20` | 0 | u32 | always 0 |
| `+0x28`, `+0x2C` | `+0x24`, `+0x28` | Centre x, y | i32, board units | |
| `+0x30`, `+0x34` | `+0x2C`, `+0x30` | Width, height | i32, board units | > 0 always |
| `+0x38` (w14) | `+0x34` | Attachment | key → `0x26`, or 0 | sometimes set |
| `+0x3C` (w15) | `+0x38` | Octant word (§6.10): octant in bits 0–3; bits 4–7 always 0; bits 8–31 unrelated data | u32 | bits 8–31 sometimes non-zero |
| `+0x40` (w16) | `+0x3C` | Rotation | angle | Known values: 0, 90000, 169500, 190500, 270000 |

- The octant is `(rotation / 45000) mod 8` when the rotation is a multiple of 45°, else 9. This always holds. `+0x1C` is always 0.
- g13.xx † (56 bytes): **Unknown.**

Table 5a-0C: figure codes (low byte of `+0x14`).

| Code | Figure |
| --- | --- |
| 0 | The character at `+0x18` |
| 2 | Circle |
| 4 | Cross |
| 5 | Square |
| 7 | Diamond |
| 18 | Triangle |
| 3, 6, 8, 11, 12, 15, 16 | Known values (6 is common); meaning unknown |

Bit 8 (`0x100`) occurs on codes 2, 5, 6 and 11. Meaning: **Unknown.**

## 5a.16 0x0D SYMFIX PIN

A pin of a symbol definition (`0x2B`).

| Offset (g14.09+) | g14.04 | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- | --- |
| `+0x08` (w2) | same | same | Pin number | string id | always set |
| `+0x0C` (w3) | same | same | Next pin of the definition; the last names the `0x2B` | key → `0x0D`, `0x2B`, or 0 | sometimes 0 |
| `+0x10` (w4) | absent | absent | Owning definition | key → `0x2B`, or 0 | 0 exactly when `+0x0C` is 0 |
| `+0x14`, `+0x18` | `+0x10`, `+0x14` | `+0x10`, `+0x14` | x, y in the symbol's frame | i32, board units | |
| `+0x1C` (w7) | `+0x18` | `+0x18` | Padstack | key → `0x1C` (usual) or `0x2F` | always set |
| `+0x20` (w8) | `+0x1C` | ? | Attribute chain (g14.09+); 0 (g14.04) | key → `0x03`, or 0 | sometimes set |
| `+0x24` (w9) | `+0x20` | ? | Auxiliary word (§4.10) | u32 | §4.10 |
| `+0x28` (w10) | `+0x24` | ? | Octant word (§6.10): octant in bits 0–3; bits 4–7 always 0; bits 8–31 unrelated data | u32 | bits 8–31 rarely set |
| `+0x2C` (w11) | `+0x28` | `+0x24` | Rotation | angle | |

- The octant rule of 5a.15 always holds.
- Pins with `next` = 0 and owner = 0 belong to no definition chain. What they are: **Unknown.**

## 5a.17 0x0E FILLED RECTANGLE

A filled rectangle: courtyard, mask, keepout area, place bound. Same layout in g14.04 and g14.09+.

| Offset (g14.04+) | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x02`, `+0x03` | same | Class, subclass | u8 | 5a-B2 |
| `+0x08` (w2) | same | Next (list 3, or the owner's chain) | key → `0x0E`, `0x28`, `0x2D`, `0x2B`, or a sentinel | |
| `+0x0C` (w3) | same | Owner | key → `0x2D`, `0x2B`, `0x04`; or list 3's sentinel (owned by the design) | |
| `+0x10` (w4) | ? | Display word (§4.10) | u32 | usually 0 |
| `+0x14` (w5) | ? | Auxiliary word (§4.10) | u32 | §4.10 |
| `+0x18`, `+0x1C` | ? | Objects | key → `0x28`/`0x0E` and `0x2D`, or 0 | rarely set; meaning unknown |
| `+0x20` (w8) | ? | Connection chain head | key → `0x09`, or 0 | rarely set |
| `+0x24`..`+0x30` (w9–w12) | `+0x1C`..`+0x28` | x1, y1, x2, y2 before rotation | 4 × i32, board units | x1 ≤ x2 and y1 ≤ y2 always |
| `+0x34` (w13) | ? | Attribute chain | key → `0x03`, or 0 | often set |
| `+0x38` (w14) | ? | Attachment | key → `0x26`, or 0 | sometimes set |
| `+0x3C` (w15) | `+0x34` | Octant word (§6.10): octant in bits 0–3; bits 4–7 always 0; bits 8–31 unrelated data | u32 | rule of 5a.15 always holds |
| `+0x40` (w16) | `+0x38` | Rotation about (x1, y1) | angle | < 360000 always |

- The last 16 bytes are not a box: they are always the attribute chain, the attachment, the octant word and the rotation.
- Bits 4–7 of the octant word are always 0. Bits 8–31 take many distinct values and are often 0; meaning unknown.

## 5a.18 0x0F FUNCTION DEFINITION

A gate (function) of a part. Several gates of one part form a chain that closes on the `0x06`.

| Offset (g14.09, g14.14, g15.00) | g14.04 | g16.01 | Field | Type | Values |
| --- | --- | --- | --- | --- | --- |
| `+0x08` (w2) | same | same | Gate name | string id | always set |
| `+0x0C` (w3) | absent | `+0x0C` | Auxiliary word (§4.10): may be a small integer, else 0 | u32 | |
| `+0x10`..`+0x2F` | `+0x0C`..`+0x2B` | – | Device type, inline | 32 bytes, NUL-terminated, printable | |
| – | – | `+0x10` (w4) | Device type | string id | always set |
| `+0x30` (w12) | `+0x2C` | `+0x14` (w5) | Next gate of the part; the last names the `0x06` | key → `0x0F`, `0x06` | |
| `+0x34` (w13) | `+0x30` | `+0x18` (w6) | Owning part | key → `0x06` | always set |
| `+0x38` (w14) | `+0x34` | `+0x1C` (w7) | First function pin (chain through `0x11 +0x0C`) | key → `0x11` | almost always set |
| `+0x3C` (w15) | `+0x38` | `+0x20` (w8) | 0 | u32 | always 0 |

- g15.02 uses the g14.09–g15.00 layout (64 bytes).
- g13.xx † (56 bytes): **Unknown.**

## 5a.19 0x10 FUNCTION INSTANCE

One placed gate (slot) of a component.

| Offset (g14.09+) | g14.04 | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x08` (w2) | same | Next gate instance; the last names the `0x07` | key → `0x10`, `0x07` | |
| `+0x0C` (w3) | same | Component instance | key → `0x07` | always set |
| `+0x10` (w4) | same | 0 | u32 | always 0 |
| `+0x14` (w5) | absent | Auxiliary word (§4.10): may be a string id or a small integer, else 0 | u32 | |
| `+0x18` (w6) | `+0x14` | First pin binding (chain through `0x12 +0x08`) | key → `0x12` | almost always set |
| `+0x1C` (w7) | `+0x18` | Slot designator | string id | always set |
| `+0x20` (w8) | `+0x1C` | Function | key → `0x0F` | always set |
| `+0x24` (w9) | `+0x20` | Attribute chain | key → `0x03` | almost always set |

g13.xx † (32 bytes): **Unknown.**

## 5a.20 0x11 FUNCTION PIN DEFINITION

A pin name within a gate.

| Offset (g14.09+) | g14.04 | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x02` | same | Known values: 1, 2, 5, 6, 7, 9; meaning unknown | u8 | |
| `+0x03` | same | Known values: 0, 1; meaning unknown | u8 | |
| `+0x08` (w2) | same | Pin name | string id | always set |
| `+0x0C` (w3) | same | Next pin of the gate; the last names the `0x0F` | key → `0x11`, `0x0F` | |
| `+0x10` (w4) | absent | Auxiliary word (§4.10) | u32 | §4.10 |
| `+0x14` (w5) | `+0x10` | Pin definition | key → `0x08` | almost always set |
| `+0x18` (w6) | `+0x14` | 0 | u32 | always 0 |

g13.xx † (24 bytes): **Unknown.**

## 5a.21 0x12 FUNCTION PIN INSTANCE

Binds a gate pin to a placed pad.

| Offset (g14.09+) | g14.04 | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x08` (w2) | same | Next binding; the last names the `0x10` | key → `0x12`, `0x10` | |
| `+0x0C` (w3) | same | Function pin | key → `0x11` | almost always set |
| `+0x10` (w4) | same | Placed pad | key → `0x32` | almost always set |
| `+0x14`, `+0x18` | same | 0 | u32 | always 0 |
| `+0x1C` (w7) | absent | Auxiliary word (§4.10) | u32 | §4.10 |

g13.xx † (24 bytes in g13.00–g13.0C, 28 in g13.10–g13.15): **Unknown.**

## 5a.22 0x13 CLASS-CLASS ENTRY

Not known to occur. Size, key position and fields: **Unknown.**

## 5a.23 0x14 LINE

An open graphic path: silkscreen, assembly and board-geometry lines. Same layout in g14.04 and g14.09+.

| Offset (g14.04+) | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x02`, `+0x03` | same | Class, subclass | u8 | 5a-B2 |
| `+0x08` (w2) | same | Next (list 4, or the owner's chain) | key → `0x14`, or the owner, or the sentinel | |
| `+0x0C` (w3) | same | Owner | key → `0x2D`, `0x2B`; or list 4's sentinel (owned by the design) | |
| `+0x10` (w4) | ? | Display word (§4.10) | u32 | almost always 0 |
| `+0x14` (w5) | absent | Auxiliary word (§4.10) | u32 | §4.10 |
| `+0x18` (w6) | `+0x14` | First segment | key → `0x15`, `0x16`, `0x17`, `0x01` | always set |
| `+0x1C` (w7) | `+0x18` | Attribute chain | key → `0x03`, or 0 | sometimes set |
| `+0x20` (w8) | `+0x1C` | Attachment | key → `0x26`, or 0 | rarely set |

## 5a.24 0x15 HORIZONTAL, 0x16 ODD-ANGLE, 0x17 VERTICAL LINE SEGMENT

Straight segments of a cline, line, shape or void ring. One layout for all three types.

| Offset (g14.04+) | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x02` | same | 0 | u8 | always 0 |
| `+0x03` | same | Flags | u8 | 0, or rarely `0x40`; meaning unknown |
| `+0x08` (w2) | same | Next in the parent's ring; the ring closes on the parent | key → `0x01`, `0x15`–`0x17`, or the parent | never 0 |
| `+0x0C` (w3) | same | Parent | key → `0x14`, `0x28`, `0x34`, `0x05`, `0x20` | always set |
| `+0x10` (w4) | ? | Display word (§4.10) | u32 | usually 0 |
| `+0x14` (w5) | absent | Auxiliary word (§4.10) | u32 | §4.10 |
| `+0x18` (w6) | `+0x14` | Width | i32, board units | ≥ 0; usually 0 |
| `+0x1C`, `+0x20` | `+0x18`, `+0x1C` | x1, y1 | i32, board units | |
| `+0x24`, `+0x28` | `+0x20`, `+0x24` | x2, y2 | i32, board units | |

The type byte states the direction, and must match the endpoints:

| Type | Endpoints |
| --- | --- |
| `0x15` | y1 = y2 |
| `0x16` | x1 ≠ x2 and y1 ≠ y2 |
| `0x17` | x1 = x2 |
| any | both equal (a point): keeps its type |

The rule always holds in a cleanly framed file (§6.5).

## 5a.25 0x18 MEMORY HOLE, 0x19 MEMORY SHORT HOLE, 0x1A CROSSTALK RELATION

Not known to occur. Sizes, key positions and fields: **Unknown.**

## 5a.26 0x1B NET

A net. Same layout in g14.04 and g14.09+.

| Offset (g14.04+) | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x08` (w2) | same | Next net on list 5 | key → `0x1B`, or list 5's sentinel | |
| `+0x0C` (w3) | same | Name | string id | always set |
| `+0x10` (w4) | ? | Display word (§4.10) | u32 | usually 0; when non-zero, bit `0x20` is set and bits 0–15 hold nothing else |
| `+0x14` (w5) | ? | Flags | u32 | Known values: bits `0x2`, `0x80`, `0x100`, `0x200` (common), `0x800`, `0x4000`, `0x8000`, `0x10000` and others; sometimes 0; meaning unknown |
| `+0x18` (w6) | ? | Auxiliary word (§4.10): may be a string id, else 0 | u32 | |
| `+0x1C` (w7) | `+0x18` | First branch | key → `0x04`, or 0 | usually set |
| `+0x20` (w8) | ? | First ratsnest pin pair | key → `0x23`, or 0 | often set |
| `+0x24` (w9) | ? | Attribute chain | key → `0x03`, or 0 | usually set |
| `+0x28` (w10) | ? | Attachment or group | key → `0x26`, `0x2C` (rare), or 0 | |
| `+0x2C` (w11) | ? | Electrical constraint set | key → `0x1E`, or 0 | rarely set (g14.09+); always 0 in g14.04 |
| `+0x30`..`+0x38` | ? | 0 | u32 | always 0 |

## 5a.27 0x1C PAD STACK

A padstack definition. Pads and drill meaning are in §10.

### Prologue

| Offset (g14.04–g14.14) | g15.00, g16.01 | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x02` | same | Trailer count T | u8 | 0 (rarely 1, in g16.01) |
| `+0x03` | same | Start layer of the span | u8 | 0–12 (usually 0) |
| `+0x08` (w2) | same | Next on list 6 | key → `0x1C`, or the sentinel | |
| `+0x0C` (w3) | same | Name | string id | always set |
| `+0x10` (w4) | same | Second name | usually the string id of the empty string, else 0 or a non-string value; rarely a non-empty string (§10.3) | |
| `+0x14` (w5) | same | Known values: 0, or a string id; meaning unknown | u32 | |
| `+0x18` (w6) | same | Attribute chain | key → `0x03`, or 0 | usually set |
| `+0x1C` | same | Type flags, a bit field (not an enum): `0x01` partial span, `0x02` no drill and one layer, `0x04` drilled, `0x08`/`0x10` unknown, `0x20` unknown | u8 | usually `0x0A`; §10.3 |
| `+0x1D` | same | Known values: 0, 1, 4; meaning unknown. A separate byte, not part of `+0x1C` | u8 | |
| `+0x1E` | same | Attribute flags (bit field) | u8 | Known values: 0, `0x20`, `0x21`, `0x01`, `0x23`, `0x03`, `0x29`, `0x24`; §10.3 |
| `+0x1F` | same | 0 | u8 | |
| `+0x20` | same | 1; bit `0x40` set exactly when a slot holds a donut (`0x41`, §10.3); 5 rarely | u8 | |
| `+0x21` | same | Known values: 0, 1; meaning unknown | u8 | |
| `+0x24` (w9) | same | Usually 0; meaning unknown | u32 | |
| `+0x28`, `+0x2A` | same | Known values: 1 and 1 (`+0x28` is rarely 2); meaning unknown | u16, u16 | |
| `+0x2C` | same | Layer count L of the span | u16 | 0–14 |
| `+0x30` (w12) | same | Known values: 0; rarely −1000, −400, 12250; meaning unknown | i32 | |
| `+0x34`..`+0x3C` | same | 0 | u32 | |
| `+0x40` (w16) | same | Drill diameter | i32, board units | ≥ 0; usually 0 |
| `+0x44`, `+0x48` | same | Known values: usually 0, else 250–10000 board units; meaning unknown | i32 | |
| `+0x4C`, `+0x50` | same | Slot size x, y (a slot when y > 0) | i32, board units | y > 0 is rare |
| `+0x54`, `+0x58` | same | Known values: 0, or equal pairs such as 500, 750; meaning unknown | i32 | |
| `+0x5C`, `+0x60` | `+0x78`, `+0x7C` | Drill symbol width and height (§10.3); 0 when the padstack has none | i32, board units | |
| `+0x64` | `+0x80` | Drill symbol figure code (table 5a-0C) | u32 | 0, 2, 4, 5, 11, 12, 15 … |
| `+0x68` | `+0x84` | Drill symbol characters, NUL-padded | char[4] | |
| – | `+0x5C`..`+0x74` | Almost always 0; meaning unknown | | |
| – | `+0x88`..`+0xA0` | Almost always 0; known non-zero values: `+0x94/+0x98` pairs, `+0x9C` small codes, `+0xA0` ASCII; meaning unknown | | |
| `+0x6C`..`+0xBF` | `+0xA4`..`+0xDF` | 0 | | always 0 |
| `+0xC0` | `+0xE0` | Pad slots: 21 + 4·L slots of 36 bytes | | |
| after the slots | same | T trailers of 40 bytes | | Known values: words 0, 1, 3, 4 non-zero; meaning unknown |

`+0x5C`–`+0x68` (g14.04–g14.14) and `+0x78`–`+0x84` (g15.00, g15.02, g16.01) hold the drill symbol: usually present on drilled padstacks and never on undrilled ones, and almost always repeated exactly by the drill-legend figures (§10.3, §15.2).

### Pad slot (36 bytes)

| Word | Content | Values |
| --- | --- | --- |
| 0 | Figure: bits 0–7 code; bit 9 and bit 12 flags; bits 16–19 corner mask | bits 20–31 = 0 always |
| 1 | 0 | always 0 |
| 2, 3 | Width, height (board units) | |
| 4 | Corner radius; inner diameter on a donut | |
| 5, 6 | Offset x, y (board units) | |
| 7 | 0, except on figure `0x17` | |
| 8 | Key of a `0x28` outline, for figures `0x16` and `0x17`; else 0 | |

Figure codes:

| Code | Figure |
| --- | --- |
| `0x00` | None |
| `0x02` | Circle |
| `0x03` | Octagon |
| `0x05` | Square |
| `0x06` | Rectangle |
| `0x0B` | Oblong along x |
| `0x0C` | Oblong along y |
| `0x16` | Shape (outline in a `0x28`) |
| `0x17` | Occurs on thermal slots, with words 7 and 8 set; meaning unknown. **Unconfirmed:** a flash symbol. |
| `0x19` | Donut |
| `0x1B` | Rounded rectangle |
| `0x1C` | Chamfered rectangle |

Flag bits 9 (`0x200`) and 12 (`0x1000`): rarely set; meaning unknown. Corner mask bits (on `0x1B` and `0x1C`): `0x1` lower left, `0x2` lower right, `0x4` upper right, `0x8` upper left; 0 = all four. Known masks: 1, 2, 3, 4, 6, 8, 9, 12, 15.

### Slot index

| Slot | Content |
| --- | --- |
| 0 | Summary of the largest pad; figure 2 or 6 only; always present |
| 1, 2, 4–13 | Almost always empty (slot 2 rarely holds figure `0x17`; slots 5–9 rarely hold circles); meaning unknown |
| 3 | Sometimes set, usually to a circle; meaning unknown |
| 14 | Soldermask top |
| 15 | Soldermask bottom |
| 16 | Pastemask top |
| 17 | Pastemask bottom |
| 18 | **Unconfirmed:** film mask top |
| 19 | **Unconfirmed:** film mask bottom |
| 20 | Always empty |
| 21 + 4·i | Antipad on layer start + i |
| 21 + 4·i + 1 | Usually empty, rarely figure `0x17`; **Unconfirmed:** thermal relief |
| 21 + 4·i + 2 | Regular pad on layer start + i |
| 21 + 4·i + 3 | Always empty |

### g13.xx †

| Item | Value |
| --- | --- |
| Size | F1 (g13.00–g13.0C), F2 (g13.10–g13.15) |
| Drill | `+0x10` |
| Slot width, height | `+0x48`, `+0x4C` (§10.4) |
| Layer count | `+0x2E` or `+0x30` (**Unconfirmed** which) |
| Slots | 10 + 3L (g13.00–g13.0C), 11 + 3L (g13.10–g13.15); 28 bytes each, after a header of 20 words (g13.00–g13.0C) or 21 (g13.10–g13.15): §10.4 |

## 5a.28 0x1D PHYSICAL CONSTRAINTS

A physical constraint set: per-layer line widths, neck rules, differential-pair gaps and the via list (§14).

| Offset (g14.04+) | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x02` | same | Kind | u8 | 0 |
| `+0x08` (w2) | same | Next on list 12 | key → `0x1D`, `0x1F`, `0x1E`, or list 12's sentinel | |
| `+0x0C` (w3) | same | Name | string id | always set |
| `+0x10` (w4) | same | Attribute chain | key → `0x03`, or 0 | sometimes set |
| `+0x14` | same | Via count V | u16 | 1–164 |
| `+0x16` | same | Layer count L (copper layers) | u16 | equals the `0x1F` count in the same file |
| `+0x18` | same | L layer records of 56 bytes | | |
| `+0x18 + 56·L` | same | V via rows of 256 bytes | | |
| last 4 bytes | absent | Known values: usually 0, else values such as 632, −30, 477 …; meaning unknown | u32 | |

Layer record (56 bytes), in layer order:

| Offset | Field | Type | Values |
| --- | --- | --- | --- |
| +0 | Known values: 0 (usual), 50013, small values; meaning unknown | u32 | |
| +4 | MIN_LINE_WIDTH | i32, board units | |
| +8 | MIN_NECK_WIDTH | i32, board units | |
| +12 | MAXIMUM_NECK_LENGTH | i32, board units | |
| +16 | MIN_BVIA_STAGGER | i32, board units | usually 0; not a line clearance |
| +20 | MAX_BVIA_STAGGER | i32, board units | |
| +24 | ALLOW_ON_ETCH_SUBCLASS | u8 | 0 FALSE, 1 TRUE |
| +25 | TS_ALLOWED | u8 | 0 ANYWHERE, 1 NOT_ALLOWED, 2 PINS_ONLY, 3 PINS_VIAS_ONLY (known to occur: 0, 3) |
| +26 | PAD_PAD_DIRECT_CONNECT | u8 | 0 ALL_ALLOWED, 1 NOT_ALLOWED, 2 VIAS_VIAS_ONLY, 3 VIAS_PINS_ONLY, 4 MICROVIAS_MICROVIAS_ONLY, 5 MICROVIAS_MICROVIAS_COINCIDENT_ONLY, 6 MICROVIAS_PINS_ONLY |
| +27 | 0 | u8 | always 0 |
| +28 | DIFFP_PRIMARY_GAP | i32, board units | |
| +32 | DIFFP_NECK_GAP | i32, board units | |
| +36 | MAX_LINE_WIDTH | i32, board units | |
| +40 | DIFFP_MIN_SPACE | i32, board units | |
| +44 | DIFFP_COUPLED_PLUS | i32, board units | |
| +48 | DIFFP_COUPLED_MINUS | i32, board units | |
| +52 | DIFFP_MAX_VIA_GAP | i32, board units | always 0 |

`+16` is not a clearance: it is usually 0, even where the line-to-line spacing (`0x1F`) is non-zero on every layer.

Via row (256 bytes):

| Offset | Field | Values |
| --- | --- | --- |
| +0 | Usually 0; meaning unknown | u32 |
| +4 | Via padstack name, NUL-terminated, up to 252 bytes | Empty rows occur. Bytes after the NUL are sometimes not cleared. |

g13.xx †: same layout without the last 4 bytes.

## 5a.29 0x1E NET ELECTRICAL CONSTRAINTS

An electrical constraint set. Its values are the `0x03` chain at `+0x10`; a set of kind 0 may also carry topology text: a single parenthesised tree that starts `(SKIDL`, with balanced parentheses and the closing NUL counted in the length (§14.4). **Unconfirmed:** SigXplorer topology. It is not IBIS.

| Offset (g14.04, g14.09, g14.14, g15.00) | g16.01 | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- | --- |
| `+0x02` | same | same | Kind | u8 | 0, 2, 3, 4; text only when 0 |
| `+0x08` (w2) | same | same | Next on list 12 | key → `0x1E`, `0x1D`, `0x1F`, or list 12's sentinel | |
| `+0x0C` (w3) | same | same | Name | string id | always set |
| `+0x10` (w4) | same | – | Attribute chain (the set's values) | key → `0x03`, or 0 | almost always set |
| `+0x14` (w5) | same | `+0x14` (g13.0C–g13.15), `+0x10` (g13.00–g13.04) | Text length n, including the NUL; 0 = no text | u32 | usually 0 |
| `+0x18` (w6) | same | – | Known values: 0, or a small integer ≤ 10,862 (often consecutive on neighbouring records); sometimes set on records without text; on records with text, set only in g15.00 (always 0 in g14.09, g14.14 and g16.01); meaning unknown | u32 | |
| – | `+0x1C` (w7) | – | 0 | u32 | always 0 |
| `+0x1C` | `+0x20` | `+0x18` (g13.0C–g13.15), `+0x14` (g13.00–g13.04) | Text: n bytes ending in NUL, zero-padded to a multiple of 4 | ASCII | |

Size: `0x1C + ceil4(n)` (g14.04–g15.00), `0x20 + ceil4(n)` (g16.01), `0x18 + ceil4(n)` (g13.0C–g13.15 †), `0x14 + ceil4(n)` (g13.00–g13.04 †). The record has no tail after the text.

## 5a.30 0x1F NET SPACING CONSTRAINTS

A spacing constraint set: one record of spacing values per copper layer (§14).

| Offset (g14.04+) | g13.xx † | Field | Type | Values |
| --- | --- | --- | --- | --- |
| `+0x02` | same | Kind: 0 spacing, 1 same-net spacing | u8 | |
| `+0x08` (w2) | same | Next on list 12 | key → `0x1F`, `0x1D`, `0x1E`, or list 12's sentinel | |
| `+0x0C` (w3) | same | Name | string id | always set |
| `+0x10` (w4) | same | MIN_BVIA_GAP (kind 0). Kind 1: almost always set (known values: 127 µm and 74.9 µm equivalents); meaning unknown | i32, board units | |
| `+0x14` (w5) | ? | Attribute chain | key → `0x03`, or 0 | sometimes set (g14.09+); always 0 in g14.04 |
| `+0x18` | same | 0 | u16 | always 0 |
| `+0x1A` | same | Layer count n | u16 | equals the `0x1D` layer count |
| `+0x1C` | same | n layer records | stride 280 (g13.04–g14.09), 384 (g14.14+), 240 (g13.00 †) | |
| last 8 bytes | last 4 bytes | Tail: first word 0; last word 0, or `0x01000000` | u32, u32 | `0x01000000` only on kind 1, where it is usual |

Layer record: field i at `+4·i`, i32 in board units. At stride 280 indices 70–95 do not exist. Indices 90–95 are always 0.

| i | Field | i | Field |
| --- | --- | --- | --- |
| 0 | Usually 0; meaning unknown | 48 | HOLE_TO_SHAPE_SPACING |
| 1 | Known values: 0, or the raw value `0x01000000`; meaning unknown | 49 | THV_HOLE_TO_LINE_SPACING |
| 2 | THRUPIN_TO_THRUPIN_SPACING | 50 | THV_HOLE_TO_PIN_SPACING |
| 3 | THRUPIN_TO_SMDPIN_SPACING | 51 | THV_HOLE_TO_VIA_SPACING |
| 4 | THRUPIN_TO_THRUVIA_SPACING | 52 | THV_HOLE_TO_SHAPE_SPACING |
| 5 | LINE_TO_THRUPIN_SPACING | 53 | THV_HOLE_TO_PIN_HOLE_SPACING |
| 6 | THRUPIN_TO_SHAPE_SPACING | 54 | THV_HOLE_TO_THV_HOLE_SPACING |
| 7 | THRUPIN_TO_BONDPAD_SPACING | 55 | THV_HOLE_TO_BBV_HOLE_SPACING |
| 8 | SMDPIN_TO_SMDPIN_SPACING | 56 | THV_HOLE_TO_MV_HOLE_SPACING |
| 9 | SMDPIN_TO_THRUVIA_SPACING | 57 | BBV_HOLE_TO_LINE_SPACING |
| 10 | LINE_TO_SMDPIN_SPACING | 58 | BBV_HOLE_TO_PIN_SPACING |
| 11 | SHAPE_TO_SMDPIN_SPACING | 59 | BBV_HOLE_TO_VIA_SPACING |
| 12 | SMDPIN_TO_BONDPAD_SPACING | 60 | BBV_HOLE_TO_SHAPE_SPACING |
| 13 | THRUVIA_TO_THRUVIA_SPACING | 61 | BBV_HOLE_TO_PIN_HOLE_SPACING |
| 14 | LINE_TO_THRUVIA_SPACING | 62 | BBV_HOLE_TO_BBV_HOLE_SPACING |
| 15 | SHAPE_TO_THRUVIA_SPACING | 63 | BBV_HOLE_TO_MV_HOLE_SPACING |
| 16 | BONDPAD_TO_THRUVIA_SPACING | 64 | MV_HOLE_TO_LINE_SPACING |
| 17 | LINE_TO_LINE_SPACING | 65 | MV_HOLE_TO_PIN_SPACING |
| 18 | LINE_TO_SHAPE_SPACING | 66 | MV_HOLE_TO_VIA_SPACING |
| 19 | SHAPE_TO_SHAPE_SPACING | 67 | MV_HOLE_TO_SHAPE_SPACING |
| 20 | BBV_TO_BBV_SPACING | 68 | MV_HOLE_TO_PIN_HOLE_SPACING |
| 21 | BBV_TO_THRUPIN_SPACING | 69 | MV_HOLE_TO_MV_HOLE_SPACING (always 0 in g14.09) |
| 22 | BBV_TO_SMDPIN_SPACING | 70 | PIN_HOLE_TO_LINE_SPACING |
| 23 | BBV_TO_THRUVIA_SPACING | 71 | PIN_HOLE_TO_PIN_SPACING |
| 24 | BBV_TO_LINE_SPACING | 72 | PIN_HOLE_TO_VIA_SPACING |
| 25 | BBV_TO_SHAPE_SPACING | 73 | PIN_HOLE_TO_SHAPE_SPACING |
| 26 | BBV_TO_TESTPIN_SPACING | 74 | PIN_HOLE_TO_PIN_HOLE_SPACING |
| 27 | BBV_TO_TESTVIA_SPACING | 75 | BONDPAD_TO_BONDPAD_SPACING |
| 28 | BONDPAD_TO_BBV_SPACING | 76 | Known values: 0, or 5 mil (127 µm) equivalents; meaning unknown |
| 29 | TESTPIN_TO_TESTPIN_SPACING | 77 | BONDPAD_TO_BONDPAD_DIFFP_SPC |
| 30 | TESTPIN_TO_THRUPIN_SPACING | 78 | BONDPAD_TO_LINE_SPACING |
| 31 | SMDPIN_TO_TESTPIN_SPACING | 79 | BONDPAD_TO_SHAPE_SPACING |
| 32 | TESTPIN_TO_THRUVIA_SPACING | 80 | MVIA_TO_MVIA_SPACING |
| 33 | LINE_TO_TESTPIN_SPACING | 81 | MVIA_TO_THRUPIN_SPACING |
| 34 | SHAPE_TO_TESTPIN_SPACING | 82 | MVIA_TO_SMDPIN_SPACING |
| 35 | TESTPIN_TO_TESTVIA_SPACING | 83 | MVIA_TO_TESTPIN_SPACING |
| 36 | BONDPAD_TO_TESTPIN_SPACING | 84 | MVIA_TO_THRUVIA_SPACING |
| 37 | TESTVIA_TO_TESTVIA_SPACING | 85 | MVIA_TO_BBV_SPACING |
| 38 | TESTVIA_TO_THRUPIN_SPACING | 86 | MVIA_TO_TESTVIA_SPACING |
| 39 | SMDPIN_TO_TESTVIA_SPACING | 87 | MVIA_TO_LINE_SPACING |
| 40 | TESTVIA_TO_THRUVIA_SPACING | 88 | MVIA_TO_SHAPE_SPACING |
| 41 | LINE_TO_TESTVIA_SPACING | 89 | BONDPAD_TO_MVIA_SPACING |
| 42 | SHAPE_TO_TESTVIA_SPACING | 90–95 | 0 |
| 43 | BONDPAD_TO_TESTVIA_SPACING | | |
| 44 | HOLE_TO_HOLE_SPACING | | |
| 45 | HOLE_TO_PIN_SPACING | | |
| 46 | HOLE_TO_VIA_SPACING | | |
| 47 | HOLE_TO_LINE_SPACING | | |

- Same-net sets (kind 1) use the same table; each name takes the prefix `SN_`.
- Whether the stride-240 record of g13.00 † uses the same order: **Unknown.**

---

# 5b. Block types 0x20 and above

This section describes every record type from `0x20` to `0x3E`, one type at a time. Framing rules shared by all records (walking, padding, keys in general) are in §4. Types below `0x20` are in §5a.

## Points that are easy to misread

| Fact |
| --- |
| Byte 0 is the type; byte 1 is 0 or 2 for every record of type `0x20` and above, with one exception: a few `0x2C` records carry byte 1 = `0x80`. What 2 means is **Unknown.** It is not tied to a class: on `0x28` shapes it occurs on many different classes. |
| Class is in byte 2 and subclass in byte 3 only for `0x20`, `0x24`, `0x28`, `0x29`, `0x2E`, `0x30`, `0x31`, `0x32`, `0x34` and `0x3A` (and byte 2 of `0x33`). Bytes 2–3 mean something else in `0x21` (subtype, revision), `0x2A` (u16 entry count), `0x2C` (group kind, flag), `0x2D` (side, copper index), `0x36` (u16 discriminator) and `0x38` (byte 3 = film sequence). In `0x23`, `0x2B`, `0x2F`, `0x3E` and byte 3 of `0x33` they hold small values of unknown meaning. In `0x26`, `0x27`, `0x35`, `0x37`, `0x39` and `0x3C` they are constant or nearly so. |
| The key is word 1, except `0x21` (word 2), `0x2A` (last word) and `0x35` (`+0x78`, w30); `0x27` and `0x3B` have no key. Word 1 of `0x35` holds the sentinel word of header list 18. Rows of `0x36` discriminator `0x10` carry their own keys, drawn from the same key space. |
| Keys are unique for every type in this section, including `0x21` ids, `0x35`, `0x3E` and `0x36` row keys. |
| For these types the layouts change at g13.0C, g13.10, g13.15, g14.04, g14.09, g14.14, g15.00, g15.02 and g16.01. See the size table and §20. |
| `0x27` ends one byte before the header offset at `0x18C` (`0x28` in g15.00 and later). The byte at that offset − 1 is the `0x3B` tag of the first attachment. |
| No `0x21` record holds a ZIP archive, a gzip or zlib stream, or XML text. Constraint Manager XML is in the attachments `DBAttachFile` (ZIP of the constraint sets) and `CMDBbase` (ZIP, an older snapshot) (§14.12). `CMFDBAttachment` is plain XML of the Cadence material library, not Constraint Manager data; `wire_profile_definitions.xml` is plain XML (§16.7). |
| Every non-zero word at `0x42C + 8·class` is the key of a `0x2A` record. The pair layout is in §2 and §9. |
| From g14.04 an entry is three words: name string id, a second word, a third word. The second word is a flag word only in the conductor list. The third word is not always 0. Before g13.10 an entry is 36 bytes; its contents are **Unknown.**† |
| `0x8000` marks a signal conductor. A plane conductor carries `0x0100` instead. |
| Classes 5, 6, 12, 15, 18 and 19–24 share ETCH: all of them name the same `0x2A` record. |
| Films chain `0x38` → `0x39` → `0x3A`. The `0x3A` chain ends on its `0x39`, not on 0. |

## How to read this section

- **Layout families** are named by magic (§1): g≤12, g13.00, g13.04, g13.0C, g13.10, g13.15, g14.04, g14.09, g14.14, g15.00, g15.02, g16.01. A range such as "g14.09–g16.01" covers every family in between.
- **†** marks the families g≤12 and g13.00–g13.15. † Not verified against real files.
- **Offsets** are bytes from the start of the record, where the type byte is `+0x00`. Word `wN` starts at `+4N`.
- **Sizes** are whole records in bytes, type byte included.
- **Coordinates** are signed 32-bit integers in board units (§6). **Angles** are millidegrees. "Key of T" means the word holds the key of a record of type T.
- **Key-range number.** Some words hold integers in the range of record keys that resolve to records of many unrelated types, in proportion to how common each type is. They are not typed references. Most of them are the auxiliary word (§4.10).
- **Display word** and **auxiliary word**: the two words shared by many types, described once in §4.10.
- **Sentinel word.** Each header list has a sentinel word (§2). Chains on that list end on it, and records owned by the design name it as their owner. Its value is `B + i` for list `i`, where `B` is the sentinel of pair 0 and varies per file (known values 1, 101 and 4,097, §2.3). Never assume a value.

## 5b.1 Summary

| Type | Name | Occurs in | Key | Reached from | Sector-indexed (§17) |
| --- | --- | --- | --- | --- | --- |
| `0x20` | PATCH SET | g14.04–g16.01 | `+0x04` | `0x28 +0x2C` | no |
| `0x21` | PARAMETER | g14.04–g16.01 | `+0x08` | nothing | no |
| `0x22` | RATSNEST TPOINT | not known to occur | – | – | – |
| `0x23` | RATSNEST | g14.04–g16.01 | `+0x04` | `0x1B +0x20`, `0x32 +0x2C` | yes |
| `0x24` | RECTANGLE | g14.04–g16.01 | `+0x04` | list 7, `0x2B +0x3C`, `0x2D +0x38` | yes |
| `0x25` | ROOT | not known to occur | – | – | – |
| `0x26` | RELATION | g14.04–g16.01 | `+0x04` | relation slot of its member | no |
| `0x27` | SECTOR TABLE | g14.04–g16.01, board files only | none | position (last record) | – |
| `0x28` | SHAPE | g14.04–g16.01 | `+0x04` | lists 3 and 7, component chains, branches | yes |
| `0x29` | STAND-ALONE PIN | library parts | `+0x04` | list 8 | **Unconfirmed:** yes |
| `0x2A` | SUBCLASS TABLE | all | last word | header class table | no |
| `0x2B` | SYMBOL DEFINITION | g14.04–g16.01 | `+0x04` | list 9 | no |
| `0x2C` | GROUP | g14.04–g16.01 | `+0x04` | list 15 | no |
| `0x2D` | SYMBOL | g14.04–g16.01 | `+0x04` | `0x2B +0x24` | no |
| `0x2E` | T | g14.04–g16.01 | `+0x04` | branch member lists | yes |
| `0x2F` | PADSTACK REFERENCE | g14.04–g16.01 | `+0x04` | `0x0D +0x1C`, `0x33 +0x2C` | no |
| `0x30` | TEXT | g14.04–g16.01 | `+0x04` | list 10, component and pad chains | no |
| `0x31` | TEXT LINE | g14.04–g16.01 | `+0x04` | `0x30 +0x20` | yes |
| `0x32` | SYMBOL PIN | g14.04–g16.01 | `+0x04` | `0x2D +0x30`, `0x2B +0x2C`, `0x07 +0x2C` | yes |
| `0x33` | VIA | g14.04–g16.01 | `+0x04` | branch member lists, `0x2B +0x40` | yes |
| `0x34` | VOID | g14.04–g16.01 | `+0x04` | `0x28 +0x24` | no |
| `0x35` | ECL | all | `+0x78` | list 18 | no |
| `0x36` | DATABASE TABLE | all | `+0x04` | list 19 | no |
| `0x37` | DATABASE LIST | g14.04–g16.01 | `+0x04` | `0x2C +0x1C` | no |
| `0x38` | ARTWORK FILM | g14.04–g16.01 | `+0x04` | list 14 | no |
| `0x39` | ARTWORK BLOCK | g14.04–g16.01 | `+0x04` | `0x38 +0x0C` | no |
| `0x3A` | ARTWORK CLASS | g14.04–g16.01 | `+0x04` | `0x39 +0x0C` | no |
| `0x3B` | DATABASE ATTACHMENT | after the block stream only | none | position | – |
| `0x3C` | DATABASE FIXED LIST | g14.04–g16.01 | `+0x04` | `0x2C +0x1C` | no |
| `0x3D` | CROSS SECTION | not known to occur | – | – | – |
| `0x3E` | (no Cadence name known) | g16.01 | `+0x04` | `0x30 +0x3C` | no |

"Occurs in" lists the families in which the type is known to occur. The Cadence names are Allegro's own names for the types; `0x3E` has none.

## 5b.2 Record sizes

`n`, `L`, `len` and `c` are fields described in each type's section. `⌈x⌉₄` rounds up to a multiple of 4. "–" means the type has no size rule and is not known to occur.

| Type | g13.00† | g13.04† | g13.0C† | g13.10† | g13.15† | g14.04 | g14.09 | g14.14 | g15.00 | g15.02 | g16.01 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `0x20` | 40 | 40 | 40 | 40 | 40 | 40 | 80 | 80 | 80 | 80‡ | 80 |
| `0x21` | `L` | `L` | `L` | `L` | `L` | `L` | `L` | `L` | `L` | `L` | `L` |
| `0x22` | 40 | 40 | 40 | 40 | 40 | 44† | 44† | 44† | 44† | 44† | 44† |
| `0x23` | 68 | 68 | 84 | 84 | 84 | 84 | 88 | 88 | 88 | 88 | 88 |
| `0x24` | 52 | 52 | 52 | 52 | 52 | 56 | 56 | 56 | 56 | 56 | 56 |
| `0x25` | – | – | – | – | – | – | – | – | – | – | – |
| `0x26` | 20 | 20 | 20 | 20 | 20 | 24 | 28 | 28 | 28 | 28 | 28 |
| `0x27` | to end | ← | ← | ← | ← | to end | ← | ← | ← | ← | ← |
| `0x28` | 68 | 68 | 68 | 68 | 68 | 76 | 76 | 76 | 76 | 76 | 76 |
| `0x29` | 56 | 56 | 56 | 56 | 56 | 56 | 56† | 56† | 56† | 56† | 56† |
| `0x2A` | 8+36n | 8+36n | 8+36n | 8+12n | 8+12n | 8+12n | 12+12n | 12+12n | 12+12n | 12+12n | 12+12n |
| `0x2B` | 68 | 68 | 72 | 72 | 72 | 76 | 76 | 76 | 76 | 76 | 76 |
| `0x2C` | 36 | 36 | 36 | 36 | 36 | 44 | 44 | 44 | 44 | 44 | 44 |
| `0x2D` | 64 | 64 | 64 | 64 | 64 | 72 | 72 | 72 | 72 | 72 | 72 |
| `0x2E` | 36 | 36 | 36 | 36 | 36 | 40 | 40 | 40 | 40 | 40‡ | 40 |
| `0x2F` | 32 | 32 | 32 | 32 | 32 | 32 | 32 | 32 | 32 | 32‡ | 32 |
| `0x30` | 44 | 44 | 44 | 44 | 44 | 56 | 60 | 60 | 60 | 64 | 64 |
| `0x31` | 24+⌈len⌉₄ | ← | ← | ← | ← | 24+⌈len⌉₄ | 28+⌈len⌉₄ | ← | ← | ← | ← |
| `0x32` | 76 | 76 | 76 | 76 | 76 | 84 | 84 | 84 | 84 | 84 | 84 |
| `0x33` | 72 | 72 | 72 | 72 | 72 | 80 | 80 | 80 | 80 | 80 | 80 |
| `0x34` | 32 | 32 | 32 | 32 | 32 | 36 | 36 | 36 | 36 | 36 | 36 |
| `0x35` | 124 | 124 | 124 | 124 | 124 | 124 | 124 | 124 | 124 | 124 | 124 |
| `0x36` | 28+n·s | ← | ← | ← | ← | 32+n·s | 36+n·s | ← | ← | ← | ← |
| `0x37` | 428 | 428 | 428 | 428 | 428 | 428 | 32+4c | 32+4c | 32+4c | 32+4c | 32+4c |
| `0x38` | 64 | 64 | 64 | 64 | 52 | 52 | 56 | 56 | 56 | 56 | 56 |
| `0x39` | 60 | 60 | 60 | 60 | 60 | 60 | 60 | 60 | 60 | 60 | 60 |
| `0x3A` | 16 | 16 | 16 | 16 | 16 | 16 | 20 | 20 | 20 | 20 | 20 |
| `0x3B` | – | – | – | – | – | – | – | – | – | – | – |
| `0x3C` | 12+4n | ← | ← | ← | ← | 12+4n | 16+4n | ← | ← | ← | ← |
| `0x3D` | – | – | – | – | – | – | – | – | – | – | – |
| `0x3E` | – | – | – | – | – | – | – | – | – | – | 44 |

- g≤12: every size is **Unknown.**†
- † Not verified against real files. In a g14.04–g16.01 cell, † marks a type not known to occur in that family; the value continues the rule.
- ‡ The type is not known to occur in g15.02; the value is the one g15.00 and g16.01 share.
- `0x36` item sizes `s` are in the `0x36` section. `0x3B` occurs only in the attachment area after the block stream (§16).
- With these sizes and those of §5a, a g14.04–g16.01 file frames with no gap and no unsized byte (§4.3).

## 5b.3 Patterns shared by these types

**Word 0.** Byte 0 is the type. Byte 1 is 0 or 2 (see Points that are easy to misread). Bytes 2–3 per type:

| Type | Byte 2 | Byte 3 |
| --- | --- | --- |
| `0x20`, `0x24`, `0x28`, `0x30`, `0x31`, `0x34`, `0x3A` | class | subclass |
| `0x21` | subtype | per-subtype revision (see `0x21`) |
| `0x23` | Known values: 0, 1, 2, 3; meaning unknown | connected flag: 1 when both pads are on one branch (§12.9) |
| `0x26` | 0 (rarely 2) | 0 (1 on the same records) |
| `0x27` | 0 | 0 |
| `0x29` | 12 (PIN) | 0 |
| `0x2A` | u16 entry count, bytes 2–3 | (high byte of the count) |
| `0x2B` | Known values: 1, 2, 3, 4, 5, 7; meaning unknown | 0 |
| `0x2C` | group kind | 0 or 1 (see `0x2C`) |
| `0x2D` | side code | embedded copper index |
| `0x2E` | 0, or class 6 (ETCH) | 0, or subclass |
| `0x2F` | 0 | Known values: 0–9, `0xFB`, `0xFC`; meaning unknown |
| `0x32` | 12 (PIN) | subclass (0, or `0x80`) |
| `0x33` | 18 (`0x12`) | Known values: `0x10`, `0x90`, `0x00`, `0x11`, `0x80`, `0x31`, `0xC0`, `0x30`, `0x01`, `0x21`, `0xE1`; meaning unknown |
| `0x35` | 1 | 0 |
| `0x36` | u16 discriminator, bytes 2–3 | (high byte, always 0) |
| `0x37`, `0x3C` | 0 | 0 |
| `0x38` | 0 (rarely 1) | film sequence number |
| `0x39` | 0 or 1 | 0 |
| `0x3E` | 0 or 1 | 0 |

**Next and owner.** Most layered types use `+0x08` (w2) for the next record of a chain and `+0x0C` (w3) for the owner. Chains end on their owner's key. This holds for `0x20` (next only), `0x24`, `0x28`, `0x2C`, `0x2D`, `0x30`, `0x32`, `0x33`, `0x34`. The exceptions are listed per type. A record owned by the design names the sentinel word of its header list as owner.

**Attribute and relation heads.** Many types carry the head of a chain of `0x03` attributes (§13) and the head of a chain of `0x26` relations. The relation chain ends on the member record.

| Type | `0x03` chain head | `0x26` chain head |
| --- | --- | --- |
| `0x24` | `+0x28` (w10) | `+0x2C` (w11) |
| `0x28` | `+0x30` (w12), mixed with `0x30` | `+0x34` (w13) |
| `0x2B` | `+0x34` (w13), mixed with `0x30` | – |
| `0x2C` | `+0x20` (w8) | `+0x24` (w9) |
| `0x2D` | `+0x34` (w13), mixed with `0x30` | `+0x44` (w17) |
| `0x30` | `+0x28` (w10), rare (g14.09–g16.01) | `+0x24` (w9) (g14.09–g16.01); `+0x20` at g14.04 |
| `0x32` | `+0x3C` (w15), mixed with `0x30` | `+0x40` (w16) |
| `0x33` | `+0x30` (w12) | `+0x34` (w13) |
| `0x34` | `+0x1C` (w7) | – |
| §5a types | `0x07 +0x28`, `0x05 +0x40`, `0x0C +0x38`, `0x0E +0x38`, `0x14 +0x20`, `0x1B +0x28` hold `0x26` heads | |

**Octant word.** A record that stores a rotation stores an octant code in the word before it. The octant is the low 4 bits: `(angle / 45000) mod 8` when the angle is a multiple of 45°, else 9. Bits 4–7 are always 0. Bits 8–31 hold unrelated data (meaning **Unknown**); compare and write only the low 4 bits. The angle word is always in `[0, 360000)`. Pairs: `0x20 +0x20/+0x24`, `0x24 +0x30/+0x34`, `0x29 +0x30/+0x34`, `0x2D +0x18/+0x1C`, `0x30 +0x34/+0x38` (g14.09–g16.01; `+0x30/+0x34` at g14.04), `0x33 +0x38/+0x3C`. The full list, with the types of §5a, is in §6.10.

**Cached bounding box.** `0x28`, `0x32` and `0x33` end with a box `x0, y0, x1, y1` (board units) with `x0 ≤ x1` and `y0 ≤ y1`. `0x24` and `0x29` do not.

**Sector index.** Keys stored in the `0x27` sector table belong to `0x01`, `0x0A`, `0x0C`, `0x0E`, `0x15`, `0x16`, `0x17`, `0x23`, `0x24`, `0x28`, `0x2E`, `0x31`, `0x32` and `0x33`. **Unconfirmed:** `0x22` and `0x29` are indexed too; neither is known to occur in a board file.

**Values that look like memory addresses.** Some words hold 32-bit values that are neither keys, coordinates nor small numbers, and repeat across unrelated files (for example `0x497F146C`). They occur in the second word of non-conductor `0x2A` entries, in `0x23 +0x0C` on g16.01, and in octant-word upper bits. **Unconfirmed:** uninitialised memory written to disk. Do not interpret them.

---

## 5b.4 `0x20` PATCH SET

One hatch patch of a hatched `0x28` shape.

- **Size:** 40 bytes up to g14.04, 80 bytes from g14.09. The 40-byte record is the first 40 bytes of the 80-byte one.
- **Word 0:** class and subclass, equal to the owning `0x28`'s.
- **Reached from:** `0x28 +0x2C`. Patches of one shape chain through `+0x08`; the last names the shape.

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | next patch; last one names the owning shape | `0x20`, `0x28` | – |
| `+0x0C` (w3) | u32 | head of the hatch stroke chain, or 0 | `0x15`, `0x16`, `0x17` | sometimes 0 |
| `+0x10` (w4) | i32 | hatch line width, board units | – | e.g. 1000, 1270 |
| `+0x14` (w5) | i32 | hatch spacing, board units | – | – |
| `+0x18` (w6), `+0x1C` (w7) | i32 ×2 | Usually 0, else a coordinate pair; meaning unknown | – | – |
| `+0x20` (w8) | u32 | octant word (5b.3) | – | 1, 3, 9 (2 rare); bits 8–31 always 0 |
| `+0x24` (w9) | i32 | hatch angle, millidegrees | – | 45000, 135000, others |
| `+0x28`–`+0x4C` (w10–w19) | u32 ×10 | always 0 | – | – |

Strokes chain through their own `+0x08` and end on the `0x20`; each stroke names the `0x20` at its `+0x0C`.

## 5b.5 `0x21` PARAMETER

A self-sized parameter record. The subtype in byte 2 selects the layout.

- **Size:** the u32 at `+0x04`, whole record.
- **Word 0:** byte 1 = 0; byte 2 = subtype; byte 3 = revision (below).
- **Key:** `+0x08` (w2). `+0x04` is the length, not the key.
- **Reached from:** nothing. No field of any record and no header list holds a `0x21` key.

| Offset | Width | Field | Values |
| --- | --- | --- | --- |
| `+0x02` | u8 | subtype | table below |
| `+0x03` | u8 | revision | table below |
| `+0x04` (w1) | u32 | record length in bytes | ≥ 28 |
| `+0x08` (w2) | u32 | key | – |
| `+0x0C` (w3) | u32 | first payload word; meaning depends on subtype | – |

**Byte 3.** Within a subtype, each byte-3 value comes with one record length: subtype `0x0D` has 56 → 2,632, 57 → 3,208, 58 → 3,272, 60 → 3,576, 61 → 4,100 bytes; subtype `0x1E` has 9 → 112 and 10 → 124. **Unconfirmed:** byte 3 is the layout revision of the subtype.

**Subtypes.** Lengths in bytes. "Occurs in" lists the families in which the subtype is known to occur; "always" means a file of those families always carries it, "usually" that most do, "rare" that few do.

| Subtype | Byte 3 | Length | Occurs in | Content |
| --- | --- | --- | --- | --- |
| `0x02` | 11 | 196 | g14.04–g16.01 (usually) | **Unknown.** |
| `0x04` | 2 | 868 | g14.04, g14.09, g15.00 (rare) | **Unknown.** |
| `0x07` | 4, 5 | 1048 | g14.04–g16.01 (usually) | Design paths |
| `0x0B` | 2 | 1072 | g14.09–g16.01 | **Unknown.** |
| `0x0C` | 2 | 212 + 180·n | g14.04–g16.01 (always) | Physical layer configuration; `+0x0C` = copper layer count n (2–14) |
| `0x0D` | 56–61 | 2632–4100 | g14.04–g16.01 (usually) | **Unknown.** |
| `0x0E` | 10 | 2772 | g14.09–g16.01 | **Unknown.** |
| `0x10` | 5 | 116 (two per file) | g14.09–g16.01 | **Unknown.** |
| `0x12` | 6 | 56 | g15.00 (rare) | **Unknown.** |
| `0x13` | 6 | 136 | g14.09–g16.01 | **Unknown.** |
| `0x14` | 3 | 44 | g14.04–g16.01 (always) | **Unknown.** `+0x14` is sometimes 25400 |
| `0x15` | 4 | 7696 | g14.04–g16.01 (usually) | Colour palette |
| `0x16` | 9 | 676 | g14.04–g16.01 (usually) | **Unknown.** |
| `0x17` | 1 | 116 | g14.04–g16.01 (usually) | Dynamic-shape fill parameters (§8) |
| `0x19` | 4 | 284 | g14.09–g16.01 | **Unknown.** |
| `0x1A` | 3 | 84 | g14.04–g16.01 (usually) | **Unknown.** |
| `0x1E` | 9, 10 | 112 (byte 3 = 9: g14.04–g14.14), 124 (byte 3 = 10: g14.14–g16.01) | g14.04–g16.01 | **Unknown.** |
| `0x21` | 1 | 80 | g14.09–g16.01 | **Unknown.** |
| `0x22` | 2 | 792 | g14.04–g16.01 | **Unknown.** |
| `0x23` | 5 | 52 | g14.04–g16.01 | **Unknown.** |
| `0x24` | 1 | 28 | g14.04–g16.01 | **Unknown.** |
| `0x25` | 2 | 52 | g14.04–g16.01 | **Unknown.** |
| `0x26` | 1 | 32 | g14.04–g16.01 | **Unknown.** |
| `0x27` | 2 | 48 | g14.04–g16.01 | **Unknown.** |
| `0x29` | 8 | 128 | g14.04–g16.01 (always) | Grid settings |
| `0x2A` | 2 | variable (52–2936) | g14.04–g16.01 | **Unknown.** |
| `0x2B` | 3 | 48 | g14.04–g16.01 | **Unknown.** |
| `0x2C` | 1 | 28 | g14.04–g16.01 | **Unknown.** |
| `0x2F` | 2 | 152 | g14.09–g16.01 | **Unknown.** |
| `0x31` | 1 | 28 (two per file) | g14.09–g16.01 (rare) | **Unknown.** |
| `0x33` | 1 | 32 | g14.09, g15.00 (rare) | **Unknown.** |
| `0x34` | 2 | 1152 | g14.04–g16.01 (usually) | Planning constraints (§14) |
| `0x37` | 4 | 756 | g14.04–g16.01 (usually) | **Unknown.** |
| `0x38` | 4 | 1672 | g14.04–g16.01 (usually) | **Unknown.** |
| `0x39` | 2 | 7316 | g14.04–g16.01 (usually) | **Unknown.** |
| `0x3A` | 1 | 196 | g14.09–g16.01 | **Unknown.** |
| `0x3B` | 1 | 240 (1–2 per file) | g14.14–g16.01 | **Unknown.** |
| `0x3C` | 1, 2 | 126188 | g14.04–g16.01 (always from g14.09) | Main design state |
| `0x3D` | 1 | 100 | g15.00, g16.01 | **Unknown.** |

**Subtype `0x3C`, main design state (126,188 bytes):**

| Offset | Width | Field | Values |
| --- | --- | --- | --- |
| `+0x0C`–`+0x14` (w3–w5) | u32 ×3 | **Unknown.** | 0 |
| `+0x18`–`+0x2C` (w6–w11) | u32 ×6 | **Unknown.** | `0xFFFFFFFF` |
| `+0x30` (w12) | u32 | **Unknown.** | 0 |
| `+0x34` (w13) | u32 | **Unknown.** | `0xFFFFFFFF`, or 0 (usual in g14.09, common in g14.14) |
| `+0x38`–`+0xC8` | u32 ×37 | **Unknown.** | – |
| `+0xCC` | u32 × 31 × 254 | array A, one cell per (class, subclass), index `class·254 + subclass` | 0 or 1 |
| `+0x7BD4` | u32 × 93 × 254 | array B, three more (class, subclass) planes | low 16 bits: small codes (24, 0, 35, 1, 30, 54, 16, 48, 27, 3, 33, 17), sometimes with bit 15 set; bit 16 set on part of the cells; higher bits rare |

**Unconfirmed:** the array B low bits are colour-palette slots and bit 16 is visibility, as in `0x36` discriminator `0x0B`.

**Subtype `0x15`, colour wheel.** 7,696 bytes; `+0x0C`, `+0x10`, `+0x14` are always 192, 32, 8; then 274 entries of 28 bytes from `+0x18`. Entry layout and the note on entries 224–273: §9.7 (the single description).

**Unknown:** the layout of every subtype marked **Unknown.** above, and the meaning of byte 3.

## 5b.6 `0x22` RATSNEST TPOINT, `0x25` ROOT, `0x3D` CROSS SECTION

These types are not known to occur. A record of one of them cannot be sized, so a walk that meets one stops there.

- `0x22`: 40 bytes at g13.00–g13.15†, 44 bytes from g14.04† by the size rule; layout **Unknown.**
- `0x25`, `0x3D`: size and layout **Unknown.** The stack-up is held by `0x36` discriminator `0x10` and `0x21` subtype `0x0C` instead.

## 5b.7 `0x23` RATSNEST

One pin-to-pin connection to route.

- **Size:** 68 bytes at g13.00–g13.04†, 84 bytes at g13.0C–g14.04, 88 bytes from g14.09. The 84-byte record is the 88-byte record without the word at `+0x0C`: every later field sits 4 bytes earlier. In g14.04 `+0x0C` holds the display word (0 or `0x20`), `+0x10` the `0x100` word, and pads A and B are always at `+0x14` and `+0x1C`.
- **Word 0:** byte 2 known values 0, 1, 2, 3 (meaning unknown); byte 3 = connected flag (§12.9).
- **Reached from:** `0x1B +0x20` (net). The net's ratsnests chain through `+0x08` and the last one names the net. Each pad also heads a chain at `0x32 +0x2C`.

| g14.09–g16.01 | g14.04 | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- | --- |
| `+0x04` (w1) | same | u32 | key | – | – |
| `+0x08` (w2) | same | u32 | next ratsnest of the net; last names the net | `0x23`, `0x1B` | – |
| `+0x0C` (w3) | – | u32 | **Unknown.** | – | 0; in g16.01 sometimes a memory-address-like value (5b.3) |
| `+0x10` (w4) | `+0x0C` | u32 | display word (§4.10) | – | usually 0 |
| `+0x14` (w5) | `+0x10` | u32 | always has `0x100`; bit `0x20000` or `0x1000000` marks a second point pair (§12.9); `0x1`, `0x2` rare | – | – |
| `+0x18` (w6) | `+0x14` | u32 | pad A | `0x32` | – |
| `+0x1C` (w7) | `+0x18` | u32 | next ratsnest on pad A's chain, or 0 at the end | `0x23` | – |
| `+0x20` (w8) | `+0x1C` | u32 | pad B | `0x32` | – |
| `+0x24` (w9) | `+0x20` | u32 | next ratsnest on pad B's chain, or 0 | `0x23` | – |
| `+0x28`, `+0x2C` (w10, w11) | `+0x24`, `+0x28` | i32 ×2 | end A x, y (almost always inside pad A's box) | – | – |
| `+0x30`, `+0x34` (w12, w13) | `+0x2C`, `+0x30` | i32 ×2 | end B x, y | – | – |
| `+0x38`–`+0x44` (w14–w17) | `+0x34`–`+0x40` | i32 ×4 | second point pair, or 0 (usual); **Unconfirmed:** a T-point of the rat (§12.9) | – | – |
| `+0x48`–`+0x54` (w18–w21) | `+0x44`–`+0x50` | u32 ×4 | **Unknown.** | – | 0 |

A pad's chain picks `+0x1C` when the pad is pad A and `+0x24` when it is pad B, and ends with 0, never with the pad.

## 5b.8 `0x24` RECTANGLE

An unfilled rectangle (outline). `0x0E` (§5a) is the filled kind.

- **Size:** 52 bytes at g13.00–g13.15†, 56 bytes from g14.04.
- **Reached from:** list 7 (design-level rectangles), `0x2B +0x3C` and `0x2D +0x38` (component rectangles).

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | next on its chain; last names the owner | `0x24`, `0x28`, owner | – |
| `+0x0C` (w3) | u32 | owner | `0x2D`, `0x2B`, or the list-7 sentinel word | – |
| `+0x10` (w4) | u32 | display word (§4.10) | – | usually 0; else `0x20`, often with bits 16–23 |
| `+0x14` (w5) | u32 | auxiliary word (§4.10) | – | 0 unless the file uses the auxiliary word |
| `+0x18`–`+0x24` (w6–w9) | i32 ×4 | `x1, y1, x2, y2`, the box before rotation, board units | – | always ordered |
| `+0x28` (w10) | u32 | `0x03` chain head | `0x03` | usually 0 |
| `+0x2C` (w11) | u32 | `0x26` chain head | `0x26` | usually 0 |
| `+0x30` (w12) | u32 | octant word (5b.3) | – | – |
| `+0x34` (w13) | i32 | rotation about `(x1, y1)`, millidegrees | – | – |

g13.00–g13.15†: the box is at `+0x14`–`+0x20`; every other offset is **Unknown.**

## 5b.9 `0x26` RELATION

Links one member record to one `0x2C` group.

- **Size:** 20 bytes at g13.00–g13.15†, 24 bytes at g14.04, 28 bytes from g14.09.
- **Word 0:** bytes 1–3 are 0, or rarely 2/2/1.
- **Reached from:** the member's relation slot (5b.3). A member's relations chain through `+0x08`; the last one names the member.

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | next relation of the same member; last names the member | `0x26`, member | – |
| `+0x0C` (w3) | u32 | member | `0x30`, `0x28`, `0x1B`, `0x33`, `0x14`, `0x24`, `0x05`, `0x2C`, `0x2D`, `0x0E`, `0x32`, `0x0C`, `0x07`, `0x0A` | – |
| `+0x10` (w4) | u32 | group | `0x2C` (kinds `0x01`–`0x07`, `0x0C`, `0x10`, `0x15`–`0x17`, `0x1E`, `0x20`, `0x23`–`0x25`, `0x29`, `0x2A`) | – |
| `+0x14` (w5) | u32 | `0x03` chain head, or 0 | `0x03` | almost always 0 |
| `+0x18` (w6) | u32 | auxiliary word (§4.10), g14.09–g16.01 | – | 0 unless the file uses the auxiliary word |

The relation slot of `0x1B` and `0x2C` sometimes holds a `0x2C` instead of a `0x26`.

## 5b.10 `0x27` SECTOR TABLE

The spatial index of pickable objects. It is the last record of the block stream in a board file; library parts have none.

- **Size:** from the type byte up to the block-stream end word − 1. The end word is at header `0x18C` in g14.xx and at `0x28` in g15.00, g15.02 and g16.01 (§2). The byte at end − 1 is the `0x3B` tag of the first attachment.
- **Word 0:** `27 00 00 00`.
- **Key:** none.

| Offset | Width | Field |
|---|---|---|
| `+0x04` (w1) | u32 × … | cells in row-major order (`iy` outer, `ix` inner). Each cell is a run of u32 keys ended by a u32 0; an empty cell is a single 0. |

- Length = 4 + 4 × (cells + stored keys). There is no count, offset or index word.
- Every stored key belongs to a sector-indexed type (5b.3).
- **Grid:** cell width `sx`, cell height `sy`, columns − 1 `nx` and rows − 1 `ny` at header `0x2C`, `0x30`, `0x34`, `0x38` (g14.xx) or `0x50`, `0x54`, `0x58`, `0x5C` (g15.00, g15.02, g16.01). Cells = (nx + 1) × (ny + 1), always. The origin is `xmin, ymin` of the header box at `0x170` (g14.xx), `0x17C` (g15.00) or `0x19C` (g15.02, g16.01) (§2.9).
- An object is filed in every cell its box touches (§17).

## 5b.11 `0x28` SHAPE

A filled or outlined polygon: copper pour, keepout, boundary, zone outline, dynamic-shape boundary.

- **Size:** 68 bytes at g13.00–g13.15†, 76 bytes from g14.04.
- **Reached from:** list 3 (with `0x0E`), list 7, component chains (`0x2B +0x38/+0x3C/+0x40`, `0x2D +0x38/+0x3C`), net branches (copper owned by a `0x04`).

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | next on its list, chain or branch | `0x28`, `0x2D`, `0x05`, … , sentinel word | – |
| `+0x0C` (w3) | u32 | owner | `0x04` (copper), `0x2D`, `0x2B`, or a list sentinel word | – |
| `+0x10` (w4) | u32 | display word (§4.10) | – | usually 0 |
| `+0x14` (w5) | u32 | shape flags | – | table below |
| `+0x18` (w6) | u32 | next object of a via-structure chain; the last names the instance (§11.5, §12.13) | `0x28`, `0x33`, `0x05`, `0x2D` | almost always 0 |
| `+0x1C` (w7) | u32 | owning via-structure instance (§11.5) | `0x2D` | almost always 0 |
| `+0x20` (w8) | u32 | connection chain head | `0x09`, `0x05` | usually 0 |
| `+0x24` (w9) | u32 | void chain head (closes on the shape) | `0x34` | usually 0 |
| `+0x28` (w10) | u32 | first boundary segment; the ring closes on the shape | `0x01`, `0x15`, `0x16`, `0x17` | never 0 |
| `+0x2C` (w11) | u32 | hatch patch chain head | `0x20` | almost always 0 |
| `+0x30` (w12) | u32 | chain of `0x03` and `0x30` | `0x03`, `0x30` | usually 0 |
| `+0x34` (w13) | u32 | relation chain head, or a dynamic-shape group whose `+0x08` names this shape | `0x26`, `0x2C` | usually 0 |
| `+0x38` (w14) | u32 | auxiliary word (§4.10) | – | 0 unless the file uses the auxiliary word |
| `+0x3C`–`+0x48` (w15–w18) | i32 ×4 | bounding box `x0, y0, x1, y1`, board units | – | – |

Shape flags at `+0x14`:

| Mask | Meaning |
| --- | --- |
| `0x1` | filled |
| `0x2` | outline (stroked) |
| `0x100` | dynamic shape |
| `0x200`, `0x400`, `0x800`, `0x2000` | **Unknown.** Rare. |
| `0x1000` | fillet or teardrop |
| `0x4000`, `0x10000`–`0x100000` | **Unknown.** g14.09 only; rare. |

g13.00–g13.15†: connection head at `+0x18`, void head at `+0x1C`, boundary at `+0x20`; other offsets **Unknown.**

## 5b.12 `0x29` STAND-ALONE PIN

How a drawing (`.dra`) stores its pins. Not known to occur in a board file.

- **Size:** 56 bytes. **Word 0:** class 12, subclass 0; byte 1 is often 2.
- **Reached from:** list 8, chained through `+0x14` (not `+0x08`); the chain ends on the list-8 sentinel word.

| Offset | Width | Field | Refers to |
| --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – |
| `+0x08` (w2), `+0x0C` (w3) | u32 ×2 | its branch, twice | `0x04` |
| `+0x10` (w4) | u32 | 0 | – |
| `+0x14` (w5) | u32 | previous pin; the first names the sentinel word | `0x29` |
| `+0x18`, `+0x1C` (w6, w7) | i32 ×2 | x, y, board units | – |
| `+0x20` (w8) | u32 | padstack | `0x1C` |
| `+0x24` (w9) | u32 | 0 | – |
| `+0x28` (w10) | u32 | pin-number text | `0x30` |
| `+0x2C` (w11) | u32 | 0 | – |
| `+0x30` (w12) | u32 | octant word | – |
| `+0x34` (w13) | i32 | rotation, millidegrees | – |

The last 16 bytes are not a bounding box. **Unknown:** any layout in a board file.

## 5b.13 `0x2A` SUBCLASS TABLE

The subclass (layer) list of one class (§9).

- **Size:** `n` = u16 at `+0x02`.

| Family | Size | Entries start | Entry size |
| --- | --- | --- | --- |
| g13.00–g13.0C† | 8 + 36n | `+0x04` | 36; contents **Unknown.** |
| g13.10–g14.04 | 8 + 12n | `+0x04` | 12 |
| g14.09–g16.01 | 12 + 12n | `+0x08` | 12 |

- **Word 0:** byte 1 is always 0.
- **Key:** the last u32 of the record.
- **Reached from:** the header class table: each non-zero word at `0x42C + 8·class` is a `0x2A` key (§2). Classes 5, 6, 12, 15, 18, 19, 20, 21, 22, 23 and 24 all name the same record, the conductor list.

| Offset | Width | Field | Values |
| --- | --- | --- | --- |
| `+0x04` (w1), g14.09–g16.01 | u32 | **Unknown.** | usually 0; else small integers |
| entry `+0x00` | u32 | subclass name, string id (§3) | – |
| entry `+0x04` | u32 | conductor list: flags (below). Other lists: known values: usually 0, else arbitrary 32-bit values; meaning unknown | – |
| entry `+0x08` | u32 | **Unknown.** | usually 0; else values of the form `(n << 8) \| 0xF6` or `0xF7`, and others |
| last 4 bytes | u32 | key | – |

Conductor-entry flags:

| Mask | Meaning |
| --- | --- |
| `0x00000100` | plane conductor |
| `0x00000200` | **Unknown.** Occurs with planes (`0x700`) and signals (`0x8600`). |
| `0x00000400` | **Unknown.** Occurs with planes (`0x500`) and signals (`0x8400`). |
| `0x00004000` | dielectric entry: a layer of the stackup between two conductors, listed with a name and no copper |
| `0x00008000` | signal conductor |
| `0x00080000` | first conductor (top); exactly one per file |
| `0x00100000` | last conductor (bottom); exactly one per file |
| `0x00200000`, `0x00400000`, `0x00800000`, `0x02000000` | **Unknown.** |

An entry carries `0x8000` or `0x100` when it is a conductor. An entry with neither carries `0x4000` alone and is a dielectric the board names, not a copper layer. Evidence: on 212 boards with 1,303 entries, 47 entries on 4 boards carry neither flag; every one is exactly `0x4000`, no track, shape or via is on any of them, and on the two boards whose cross-section was compared the entries with `0x8000` or `0x100` number its conductor rows (8 and 4). `dune-gps-interface-board` lists 23 entries: 8 copper and 15 dielectric (`2116 HR PREGPREG 1`, `FR4 CORE 0.3 35/35 1`, …). The list need not hold every dielectric: one board lists 2 of its 3. Copper items and padstack rows index the whole list, dielectric entries included (§9.6). Bit `0x800` is not known to occur; **Unconfirmed:** it means negative artwork (§9.6).

## 5b.14 `0x2B` SYMBOL DEFINITION

A footprint definition, or a via-structure definition. The two differ by what they own.

- **Size:** 68 bytes at g13.00–g13.04†, 72 bytes at g13.0C–g13.15†, 76 bytes from g14.04.
- **Reached from:** list 9, chained through `+0x20` (not `+0x08`).

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | definition name, string id | – | – |
| `+0x0C` (w3) | u32 | **Unknown.** | – | 0 |
| `+0x10`–`+0x1C` (w4–w7) | i32 ×4 | bounding box `xmin, ymin, xmax, ymax`, board units | – | – |
| `+0x20` (w8) | u32 | next definition on list 9; last names the sentinel word | `0x2B` | – |
| `+0x24` (w9) | u32 | first instance; instances chain by `0x2D +0x08` and close on this record | `0x2D` | sometimes 0 |
| `+0x28` (w10) | u32 | footprint-pin chain, linked by `0x0D +0x0C` | `0x0D` | – |
| `+0x2C` (w11) | u32 | pad chain, linked by `0x32 +0x18`, back at `0x32 +0x1C` | `0x32` | – |
| `+0x30` (w12) | u32 | line chain | `0x14` | – |
| `+0x34` (w13) | u32 | chain of `0x03` and `0x30` | `0x03`, `0x30` | – |
| `+0x38` (w14) | u32 | bounds and masks | `0x28`, `0x0E` | – |
| `+0x3C` (w15) | u32 | assembly rectangles and shapes | `0x24`, `0x28` | – |
| `+0x40` (w16) | u32 | copper shapes, template vias, connect lines | `0x28`, `0x33`, `0x05`, `0x0E` | – |
| `+0x44` (w17) | u32 | a group, rarely (§11.3); else 0 | `0x2C` | usually 0 |
| `+0x48` (w18) | u32 | Known values: sometimes a string id, else 0; meaning unknown | – | – |

Every chain closes on the definition's key. Below g14.04 every offset is **Unknown.**†

## 5b.15 `0x2C` GROUP

A named or unnamed group: net class, differential pair, constraint region, zone, bend, and others.

- **Size:** 36 bytes at g13.00–g13.15†, 44 bytes from g14.04.
- **Word 0:** byte 1 = 0, or 2 (on kinds `0x05` and `0x06`, rarely `0x02`), or `0x80` (rarely, on kind `0x03`); byte 2 = kind; byte 3 = 1 on every group of kinds `0x02`, `0x03`, `0x04`, `0x07`, `0x10`, `0x17`, `0x1E`, `0x2A` and 0 on every other group.
- **Reached from:** list 15, which chains the top-level groups (owner = the list-15 sentinel) and holds only `0x2C` records. Groups with another owner (the last-but-one column of the kind table) are reached through that owner or through relations.

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | next on list 15; kind `0x0C` names its boundary shape; kind `0x05` names a `0x26`, `0x2C` or `0x1B` | `0x2C`, `0x28`, … | – |
| `+0x0C` (w3) | u32 | owner: list-15 sentinel word, or the boundary shape (kind `0x0C`), or a net | – | – |
| `+0x10` (w4) | u32 | display word (§4.10). Low half: `0x20` on kinds `0x01`, `0x02`, `0x03`, `0x05`, `0x15`, `0x17`, `0x1E`, `0x20`, `0x25`; `0xA0`, `0x80` on kind `0x20`. On kind `0x01` the u16 at `+0x12` is the colour-wheel slot | – | usually 0 |
| `+0x14` (w5) | u32 | **Unknown.** | – | 0, except on kinds `0x17` and `0x28` (always set), `0x07`, `0x1E`, `0x23` (usually set), `0x05` (sometimes set) and rarely `0x01`; small values such as 4, `0x10`, `0x0B`, `0x162`, `0x562` |
| `+0x18` (w6) | u32 | group name, string id; 0 for unnamed kinds | – | – |
| `+0x1C` (w7) | u32 | member container | `0x37`, `0x3C` | sometimes 0 |
| `+0x20` (w8) | u32 | `0x03` chain head | `0x03` | sometimes 0 |
| `+0x24` (w9) | u32 | relation chain head, when the group is itself a member | `0x26`, `0x2C` | usually 0 |
| `+0x28` (w10) | u32 | auxiliary word (§4.10) | – | 0 unless the file uses the auxiliary word |

Group kinds. This is the one complete kind table; §8, §12, §14, §15 and §16 refer to it. "Container" is the record at `+0x1C`; "–" means no container.

| Kind | Name at `+0x18` | Container | Members | `+0x08` / `+0x0C` when not list 15 | Meaning |
| --- | --- | --- | --- | --- | --- |
| `0x01` | yes | `0x37` | any objects: `0x33`, `0x28`, `0x05`, `0x30`, `0x2D`, `0x07`, `0x0E`, `0x14` | – | display group with its own colour (display word, §4.10) |
| `0x02` | yes | `0x37` | `0x1B` nets | – | Xnet |
| `0x03` | yes | `0x3C` | 2 members: nets or Xnets (`0x2C`) | – | differential pair |
| `0x04` | yes | `0x37` | `0x1B`, `0x2C` | – | **Unknown.** Can be a net-class member |
| `0x05` | no | `0x3C` | exactly 2 `0x32` pins | `+0x08`: a `0x26`, `0x2C` or `0x1B`; `+0x0C`: the net (usually) or a `0x2C` | pin pair |
| `0x06` | yes | `0x37` | nets, Xnets, pin pairs | – | match group |
| `0x07` | yes | `0x37` (rarely none) | `0x33`, `0x2D`, `0x05`, `0x24`, `0x30`, `0x28` | – | **Unknown.** |
| `0x0B` | no | `0x37` | `0x14` lines | both name a `0x0A` DRC ERROR | graphics of a DRC marker (g15.00 and g16.01 only) |
| `0x0C` | no | `0x37` | the `0x1B` net and the generated `0x28` fills | both name the boundary `0x28` | dynamic-shape descriptor (§8.7) |
| `0x10` | yes | `0x37` | `0x30`, `0x14`, `0x24`, `0x28`, `0x0E`, `0x0C` | – | drawing table: drill legend, cross-section chart and similar (§15.2) |
| `0x11` | yes | – (rarely `0x37`) | `0x28` | – | **Unknown.** |
| `0x15` | yes | `0x37`, or – | nets, diff pairs, Xnets, net groups, kind-`0x04` groups | – | net class (§14.11) |
| `0x16` | yes | `0x37`, or – | `0x28` shapes on class 22 | – | constraint region |
| `0x17` | yes | `0x37` | pin pairs, `0x14` | – | **Unknown.** |
| `0x1E` | yes | `0x37` | nets, Xnets, diff pairs | – | net group |
| `0x20` | yes | – (sometimes `0x37`) | `0x05` | – | **Unknown.** |
| `0x23` | no | `0x3C` | 1–3 of `0x2D`, `0x28`, `0x14`, `0x32`, `0x0C`, `0x33`, `0x24` | `+0x0C`: list-15 sentinel, or a `0x2D`/`0x2B` | **Unknown.** |
| `0x24` | no | `0x37` | kind-`0x23` groups | `+0x0C`: the parent `0x2C` | **Unknown.** |
| `0x25` | no | `0x37` | `0x2C`, `0x28` | `+0x0C`: the parent `0x2C` | **Unknown.** |
| `0x27` | no | `0x37` | one `0x28` | both name a `0x32` | **Unknown.** (g14.09 only) |
| `0x28` | yes | `0x37` | `0x1B`, `0x28` | – | **Unknown.** (g15.00 and g16.01 only) |
| `0x29` | yes | `0x37` | `0x28` outline and keepout shapes | – | rigid-flex zone (§16.4) |
| `0x2A` | yes | `0x37` | `0x28` bend area, `0x14` bend line | – | rigid-flex bend (§16.4) |

No other kind is known to occur. Kinds `0x04`, `0x07`, `0x11`, `0x17`, `0x20`, `0x23`, `0x24`, `0x25`, `0x27` and `0x28` have no known meaning.

Each group has at most one container chain (5b.26, 5b.31).

## 5b.16 `0x2D` SYMBOL

A placed footprint or via-structure instance.

- **Size:** 64 bytes at g13.00–g13.15†, 72 bytes from g14.04.
- **Word 0:** byte 2 = side code: 0 top; 1 mirrored (g14.04, g14.09, rarely g14.14); 2 mirrored embedded part (g14.09 and later); 3 mirrored (g14.14 and later); 70 (`0x46`), rare, in g15.00, meaning unknown. Any non-zero value means mirrored (§6.11, §11.5). Byte 3 = embedded part's copper index (0–9).
- **Reached from:** `0x2B +0x24`; instances chain through `+0x08` and the last names the definition.

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | next instance of the same definition; last names the definition | `0x2D`, `0x2B` | – |
| `+0x0C` (w3) | u32 | definition | `0x2B` | – |
| `+0x10` (w4) | u32 | display word (§4.10) | – | usually 0; `0x200` = embedded part (§11.5), `0x400`, `0x20` with bits 16–23 |
| `+0x14` (w5) | u32 | auxiliary word (§4.10): a string id when the file uses the auxiliary word, else 0 | – | – |
| `+0x18` (w6) | u32 | octant word (5b.3); bits 8–31 often non-zero (mostly bit 16) | – | – |
| `+0x1C` (w7) | i32 | rotation, millidegrees | – | – |
| `+0x20`, `+0x24` (w8, w9) | i32 ×2 | origin x, y, board units | – | – |
| `+0x28` (w10) | u32 | component instance | `0x07` | sometimes 0 |
| `+0x2C` (w11) | u32 | line chain | `0x14` | – |
| `+0x30` (w12) | u32 | pad chain, linked by `0x32 +0x18`, back at `0x32 +0x1C` | `0x32` | – |
| `+0x34` (w13) | u32 | chain of `0x30` and `0x03` | `0x30`, `0x03` | – |
| `+0x38` (w14) | u32 | assembly rectangles and shapes | `0x24`, `0x28` | – |
| `+0x3C` (w15) | u32 | masks, keepouts, bounds | `0x28`, `0x0E` | – |
| `+0x40` (w16) | u32 | one via (a single reference, not a chain head) | `0x33` | always 0 at g14.04; usually 0 later |
| `+0x44` (w17) | u32 | relation chain head | `0x26` | usually 0 |

g13.00–g13.15†: octant `+0x14`, rotation `+0x18`, origin `+0x1C`/`+0x20`, component `+0x0C`, lines `+0x24`, pads `+0x28`, text `+0x2C`, masks `+0x34`; others **Unknown.**

## 5b.17 `0x2E` T

A T-junction of a routed net.

- **Size:** 36 bytes at g13.00–g13.15†, 40 bytes from g14.04.
- **Word 0:** bytes 2–3 = 0, or class 6 and a subclass.
- **Reached from:** a branch's member list.

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | next member of the branch | `0x05`, `0x2E`, `0x33`, `0x32` | – |
| `+0x0C` (w3) | u32 | owning branch | `0x04` | – |
| `+0x10` (w4) | u32 | display word (§4.10) | – | often 0 or `0x100`; `0x20` rare |
| `+0x14` (w5) | u32 | auxiliary word (§4.10) | – | 0 unless the file uses the auxiliary word |
| `+0x18`, `+0x1C` (w6, w7) | i32 ×2 | x, y, board units | – | – |
| `+0x20` (w8) | u32 | connect-line chain head | `0x05` | – |
| `+0x24` (w9) | u32 | **Unknown.** | – | 0 |

## 5b.18 `0x2F` PADSTACK REFERENCE

An alias for a padstack, used by one pad or via.

- **Size:** 32 bytes. **Reached from:** `0x0D +0x1C` (§5a) and `0x33 +0x2C`.

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | padstack | `0x1C` | – |
| `+0x0C` (w3) | u32 | the pad or via using it | `0x32`, `0x33` | – |
| `+0x10` (w4) | u32 | Known values: `(n << 16) \| 1` with n small; meaning unknown | – | – |
| `+0x14` (w5) | u32 | **Unknown.** | – | almost always 0 |
| `+0x18` (w6) | u32 | **Unknown.** | – | 0 |
| `+0x1C` (w7) | u32 | Known values: `0x40`, `0x10`, 8; meaning unknown | – | – |

A pin that names a `0x2F` takes the padstack and its name from the `0x1C`.

## 5b.19 `0x30` TEXT

Text placement and style (§7). The characters are in its `0x31`.

- **Size:** 44 bytes at g13.00–g13.15†, 56 at g14.04, 60 at g14.09–g15.00, 64 at g15.02–g16.01. g14.09 inserted the word at `+0x1C`; g16.01 appended the word at `+0x3C`.
- **Reached from:** list 10 (design-level text), `0x2D +0x34`, `0x2B +0x34`, `0x32 +0x3C`, `0x28 +0x30`.

| g14.09–g16.01 | g14.04 | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- | --- |
| `+0x04` (w1) | same | u32 | key | – | – |
| `+0x08` (w2) | same | u32 | next on the owner's chain | `0x30`, `0x03`, owner | – |
| `+0x0C` (w3) | same | u32 | owner | `0x32`, `0x2D`, `0x2B`, `0x28`, list-10 sentinel word | – |
| `+0x10` (w4) | same | u32 | display word (§4.10) | – | usually 0 |
| `+0x14` | same | u8 | text block (font) number, 1-based into `0x36` discriminator `0x08` | – | – |
| `+0x15` | same | u8 | **Unknown.** | – | 0 |
| `+0x16` | same | u8 | alignment: 1 left, 2 right, 3 centre | – | – |
| `+0x17` | same | u8 | mirror byte; its coding depends on the family: g14.04 and g14.09 use 1 for mirrored, g14.14 and later bit `0x02` (values 2, 3) (§7.3) | – | 0, 1, 2, 3 |
| `+0x18` (w6) | same | u32 | auxiliary word (§4.10) | – | 0 unless the file uses the auxiliary word |
| `+0x1C` (w7) | – | u32 | **Unknown.** | – | 0 |
| `+0x20` (w8) | `+0x1C` | u32 | text line | `0x31` | – |
| `+0x24` (w9) | `+0x20` | u32 | relation chain head | `0x26` | usually 0 |
| `+0x28` (w10) | `+0x24` | u32 | `0x03` reference, rare | `0x03` | almost always 0 |
| `+0x2C`, `+0x30` (w11, w12) | `+0x28`, `+0x2C` | i32 ×2 | x, y, board units | – | – |
| `+0x34` (w13) | `+0x30` | u32 | octant word (5b.3); bit 8 sometimes set (meaning unknown) | – | – |
| `+0x38` (w14) | `+0x34` | i32 | rotation, millidegrees | – | – |
| `+0x3C` (w15), g15.02–g16.01 | – | u32 | link to a `0x3E`, or 0 | `0x3E` | almost always 0 |

g13.00–g13.15†: x, y at `+0x18`/`+0x1C`, octant `+0x20`, rotation `+0x24`. The text line is at `+0x0C` (w3) and the record has no owner word: the owner is where the `+0x08` chain ends (§7.5).

## 5b.20 `0x31` TEXT LINE

The characters of one text, with its own layer and position.

- **Size:** `len` = u16 at `+0x16`. 24 + ⌈len⌉₄ bytes up to g14.04, 28 + ⌈len⌉₄ from g14.09.
- **Word 0:** class and subclass, always equal to its `0x30`'s.
- **Reached from:** `0x30 +0x20` (g14.04: `+0x1C`).

| g14.09–g16.01 | ≤ g14.04 | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- | --- |
| `+0x04` (w1) | same | u32 | key | – | – |
| `+0x08` (w2) | same | u32 | parent text | `0x30` | – |
| `+0x0C`, `+0x10` (w3, w4) | same | i32 ×2 | origin x, y, board units; equal to the parent's x, y | – | – |
| `+0x14` | same | u16 | **Unknown.** | – | 0 |
| `+0x16` | same | u16 | string length in bytes, NUL included | – | – |
| `+0x18` (w6) | – | u32 | **Unknown.** | – | 0 |
| `+0x1C` (w7) | `+0x18` | bytes | text, ASCII (§3), NUL-terminated, zero-padded to the record end | – | – |

The sector index files a `0x31` by its origin.

## 5b.21 `0x32` SYMBOL PIN

A placed pad, or a pin prototype owned by a definition.

- **Size:** 76 bytes at g13.00–g13.15†, 84 bytes from g14.04.
- **Word 0:** class 12; subclass 0 or `0x80`.

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | next member of its branch | `0x32`, `0x33`, `0x04`, … | often 0 |
| `+0x0C` (w3) | u32 | owning branch | `0x04` | often 0 |
| `+0x10` (w4) | u32 | display word (§4.10) | – | usually 0 |
| `+0x14` (w5) | u32 | auxiliary word (§4.10) | – | 0 unless the file uses the auxiliary word |
| `+0x18` (w6) | u32 | next pad of the same footprint; last names the owner | `0x32`, owner | – |
| `+0x1C` (w7) | u32 | owner | `0x2D` (placed), `0x2B` (prototype) | – |
| `+0x20` (w8) | u32 | connection chain head | `0x09`, `0x05` | often 0 |
| `+0x24` (w9) | u32 | footprint pin | `0x0D` | – |
| `+0x28` (w10) | u32 | function pin instance | `0x12` | often 0 |
| `+0x2C` (w11) | u32 | ratsnest chain head | `0x23` | often 0 |
| `+0x30` (w12) | u32 | component pin definition | `0x08` | often 0 |
| `+0x34` (w13) | u32 | next pin of the same component; last names the component | `0x32`, `0x07` | – |
| `+0x38` (w14) | u32 | component | `0x07` | often 0 |
| `+0x3C` (w15) | u32 | chain of `0x30` (pin number) and `0x03` | `0x30`, `0x03` | – |
| `+0x40` (w16) | u32 | relation chain head | `0x26` | almost always 0 |
| `+0x44`–`+0x50` (w17–w20) | i32 ×4 | pad bounding box `x0, y0, x1, y1`, board units | – | 0 on prototypes |

g13.00–g13.15†: next pad `+0x14`, owner `+0x18`, footprint pin `+0x20`, text `+0x3C`; others **Unknown.**

## 5b.22 `0x33` VIA

A via, or a template via of a via-structure definition.

- **Size:** 72 bytes at g13.00–g13.15†, 80 bytes from g14.04.
- **Word 0:** byte 2 = 18 (`0x12`); byte 3 varies (5b.3).

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | next member of its branch | `0x33`, `0x32`, `0x05` | – |
| `+0x0C` (w3) | u32 | owner | `0x04` (via on the board), `0x2B` (template via) | – |
| `+0x10` (w4) | u32 | display word (§4.10) | – | often 0 |
| `+0x14` (w5) | u32 | auxiliary word (§4.10) | – | 0 unless the file uses the auxiliary word |
| `+0x18` (w6) | u32 | next object of a via-structure chain; the last names the instance (§11.5, §12.13) | `0x33`, `0x05`, `0x28`, `0x2D` | usually 0 |
| `+0x1C` (w7) | u32 | via-structure instance | `0x2D` | usually 0 |
| `+0x20`, `+0x24` (w8, w9) | i32 ×2 | x, y, board units | – | – |
| `+0x28` (w10) | u32 | connection chain head | `0x09`, `0x05` | – |
| `+0x2C` (w11) | u32 | padstack | `0x1C`, `0x2F` | – |
| `+0x30` (w12) | u32 | `0x03` chain head | `0x03` | usually 0 |
| `+0x34` (w13) | u32 | relation chain head | `0x26` | usually 0 |
| `+0x38` (w14) | u32 | octant word (5b.3); bits 8–31 often non-zero | – | – |
| `+0x3C` (w15) | i32 | rotation, millidegrees | – | usually 0 |
| `+0x40`–`+0x4C` (w16–w19) | i32 ×4 | box `x0, y0, x1, y1` of the pad extent, centred on x, y, board units | – | – |

g13.00–g13.15†: x, y at `+0x18`/`+0x1C`, connection head `+0x20`, padstack `+0x24`; others **Unknown.**

## 5b.23 `0x34` VOID

A hole in a shape (or in a keepout area).

- **Size:** 32 bytes at g13.00–g13.15†, 36 bytes from g14.04.
- **Word 0:** class and subclass, always equal to the owning shape's.
- **Reached from:** `0x28 +0x24`. Voids chain through `+0x08`; the last names the shape.

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | next void; last names the shape | `0x34`, `0x28` | – |
| `+0x0C` (w3) | u32 | owning shape | `0x28` | – |
| `+0x10` (w4) | u32 | display word (§4.10) | – | 0 or `0x20` only |
| `+0x14` (w5) | u32 | auxiliary word (§4.10) | – | 0 unless the file uses the auxiliary word |
| `+0x18` (w6) | u32 | first ring segment; the ring closes on the void | `0x01`, `0x15`, `0x16`, `0x17` | – |
| `+0x1C` (w7) | u32 | `0x03` chain head | `0x03` | almost always 0 |
| `+0x20` (w8) | u32 | **Unknown.** | – | 0 |

g13.00–g13.15†: ring at `+0x14`; others **Unknown.**

## 5b.24 `0x35` ECL

A fixed settings record, one per file.

- **Size:** 124 bytes in every family. **Word 0:** `35 00 01 00`.
- **Key:** `+0x78` (w30). It equals the head of header list 18. Nothing else refers to it.

| Offset | Width | Field | Values |
| --- | --- | --- | --- |
| `+0x04` (w1) | u32 | sentinel word of list 18 | 19, 119 or 4115 |
| `+0x08` (w2) | u32 | **Unknown.** | often `0x7FFFFFFF`; other values |
| `+0x0C`, `+0x38`, `+0x4C` | char[…] | three NUL-terminated ASCII file names, constant across files | – |
| `+0x20` (w8) | u32 | **Unknown.** | `0x01010101` |
| `+0x60`, `+0x70` (w24, w28) | u32 | **Unknown.** | `0x7FFF7FFF` (rarely `0xFFFFFFFF`) |
| `+0x64` (w25) | char[4] | ASCII `1.0` | – |
| `+0x6C`, `+0x74` (w27, w29) | u32 | **Unknown.** | equal to `+0x08` |
| other words | u32 | **Unknown.** | 0 |

## 5b.25 `0x36` DATABASE TABLE

A typed table of fixed-size rows. The discriminator selects the row layout.

- **Size:** header + capacity × row size.
- **Word 0:** u16 discriminator at `+0x02`.
- **Reached from:** list 19.

**Header:**

| Field | g13.00–g13.15† | g14.04 | g14.09–g16.01 | Values |
| --- | --- | --- | --- | --- |
| key | `+0x04` | `+0x04` | `+0x04` | – |
| next table on list 19; last names the sentinel word | `+0x08` | `+0x08` | `+0x08` | – |
| **Unknown.** | – | `+0x0C` | `+0x0C` | 0 |
| capacity (rows allocated) | `+0x0C` | `+0x10` | `+0x10` | – |
| rows in use | `+0x10` | `+0x14` | `+0x14` | ≤ capacity |
| highest row index (below) | `+0x14` | `+0x18` | `+0x18` | – |
| **Unknown.** | `+0x18` | `+0x1C` | `+0x1C`, `+0x20` | 0 |
| first row | `+0x1C` | `+0x20` | `+0x24` | – |

The word at `+0x18` equals rows in use − 1 (`0xFFFFFFFF` when empty) for discriminators `0x06`, `0x08`, `0x0B`, `0x0C`, `0x0D`, `0x0F`, `0x11` and usually for `0x02`/`0x05`. For `0x10` it is often larger: rows are not packed. For `0x12` it is usually 86, whatever the count. Rows past the count are usually 0; some tables keep old data.

**Row size per discriminator (bytes):**

| Disc | g13.00† | g13.04† | g13.0C† | g13.10† | g13.15† | g14.04 | g14.09 | g14.14 | g15.00 | g16.01 | Content |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `0x02` | 88 | 88 | 100 | 100 | 100 | 108 | 108 | 108 | 108 | 108 | user property dictionary |
| `0x03` | 32 | 32 | 32 | 32 | 32 | 64† | 68† | 68† | 68† | 68† | **Unknown.** Not known to occur. |
| `0x05` | 28 | 28 | 28 | 28 | 28 | 28 | 28 | 32 | 32 | 32 | **Unknown.** |
| `0x06` | 208 | 208 | 208 | 208 | 208 | 8 | 8 | 8 | 8 | 8 | analysis modes |
| `0x08` | 32 | 32 | 32 | 32 | 32 | 64 | 68 | 68 | 68 | 64 | text blocks (fonts) |
| `0x0B` | 1016 | ← | ← | ← | ← | 1016 | 1016 | 1016 | 1016 | 1016 | layer colour and visibility |
| `0x0C` | 232 | ← | ← | ← | ← | 232† | 232 | 232† | 232 | 232 | **Unknown.** |
| `0x0D` | 200 | ← | ← | ← | ← | 200† | 200 | 200† | 200 | 200 | **Unknown.** |
| `0x0F` | 20 | ← | ← | ← | ← | 20 | 20 | 20 | 20 | 20 | scoped constraint rows |
| `0x10` | 108 | ← | ← | ← | ← | 108 | 108 | 108 | 112 | 112 | cross-section (stack-up) |
| `0x11` | 1600 | ← | ← | ← | ← | 1600† | 1600 | 1600 | 1600 | 1600 | **Unknown.** |
| `0x12` | 1052 | ← | ← | ← | ← | 1052 | 1052 | 1052 | 1052 | 1052 | **Unknown.** |

Any other discriminator: **Unknown.** None is known to occur. The discriminators known in g15.02 are `0x02`, `0x06`, `0x08`, `0x0B`, `0x0F`, `0x10` and `0x12`. All but `0x08` have the same row size in g15.00 and g16.01; g15.02 `0x08` rows are 68 bytes like g15.00, not the 64-byte rows of g16.01 (§1.5).

Known capacities: `0x02` 25/50/100/200/400; `0x05` 50 (rarely 100, 200); `0x06` 1269–2602; `0x08` 32/64/128; `0x0B` 31; `0x0C`, `0x0D` 10; `0x0F` 50/100/200/400/800; `0x10` 150; `0x11` 200; `0x12` 128 (rarely 16).

**Discriminator `0x02`, user property dictionary (108-byte row):**

| Row offset | Width | Field | Values |
| --- | --- | --- | --- |
| `+0x00` | char[32] | property name, NUL-terminated | – |
| `+0x20` | u32 | **Unknown.** | `0x0101_00xx` / `0x0100_00xx`, low byte `0x07` or `0x10`–`0x14` |
| `+0x24`–`+0x28` | u32 ×2 | **Unknown.** | flag-like values |
| `+0x54` | f64 | minimum value | −DBL_MAX, or 1.0 |
| `+0x5C` | f64 | maximum value | +DBL_MAX, or 2.0, 3.0, 4.0, 100.0 |
| `+0x64` | u32 | **Unknown.** | usually 0; else small integers |
| `+0x68` | u32 | **Unknown.** | usually 1 |

Doubles are stored high word first (the high 32 bits at the lower offset). The property code of row i is 16000 + i (§13).

**Discriminator `0x05` (row 28 bytes to g14.09, 32 from g14.14):**

| Row offset | Width | Values |
| --- | --- | --- |
| `+0x00` | u32 | Known values: 6, 1, 9, 13, 12, 18, 26; meaning unknown |
| `+0x04` | u32 | Known values: 2, `0x1002`, 1, `0x1004`, `0x1008`, or a key-range number; meaning unknown |
| `+0x08` | u32 | Known values: `0x4E`, 13, 27, 48, 96, …; meaning unknown |
| `+0x0C` | u32 | g14.09: 0. From g14.14: known values 0–15; meaning unknown |
| `+0x10` | u32 | g14.09: 0. From g14.14: sometimes a string id |
| `+0x14`, `+0x18` | u32 ×2 | string ids (§3); meaning unknown |
| `+0x1C`, from g14.14 | u32 | **Unknown.** Almost always 0 |

**Discriminator `0x06`, analysis modes (8-byte row):** `+0x00` u16 property code; `+0x02` u8 = `0x11`; `+0x03` u8 mode (0 off, 1 on, 2 batch); `+0x04` u32 = 0. Code meanings: §22. The 208-byte row of g13.xx† is **Unknown.**

**Discriminator `0x08`, text blocks (§7):**

| Field | g14.04 (64) | g14.09–g15.00 (68) | g16.01 (64) |
| --- | --- | --- | --- |
| **Unknown.** | `+0x00` | `+0x00` | `+0x00` |
| character height, board units | `+0x08` | `+0x08` | `+0x08` |
| character width, board units | `+0x0C` | `+0x0C` | `+0x0C` |
| character spacing, board units | `+0x10` | `+0x10` | `+0x10` |
| **Unknown.** (1, or 45000) | `+0x14` | `+0x14` | `+0x14` |
| photoplot (stroke) width, board units | `+0x1C` | `+0x20` | `+0x1C` |
| optional ASCII name | `+0x20` | `+0x24` | `+0x20` |

**Discriminator `0x0B`, layer colour and visibility:** 31 rows of 1016 bytes = a u32 per (class, subclass), index `class·254 + subclass`. Low 15 bits = palette slot; bit 16 = visible; other high bits are display flags (§9).

**Discriminator `0x0F`, scoped constraint rows (20-byte row):**

| Row offset | Field | Refers to |
| --- | --- | --- |
| `+0x00` | row number that owns the row's properties (not a record key) | – |
| `+0x04` | first net class | `0x2C` |
| `+0x08` | second net class, or 0 | `0x2C` |
| `+0x0C` | region, or 0 | `0x2C` |
| `+0x10` | head of the row's property chain, or 0 | `0x03` |

**Discriminator `0x10`, cross-section (§9, §14):**

| Field | g14.04–g14.14 (108) | g15.00–g16.01 (112) | Values |
| --- | --- | --- | --- |
| row key: unique, never a record key, ≤ header max key | `+0x00` | `+0x00` | – |
| conductor index (ETCH subclass); `0xFF` on non-conductors | `+0x04` (u8) | `+0x04` (u8) | – |
| row kind: 0 surface, 1 conductor, 2 dielectric, 3 plane, 5 mask | `+0x05` (u8) | `+0x05` (u8) | – |
| **Unknown.** Known values: small integers below 150, often equal to the physical order (`+0x08`) (§9.8) | `+0x06` (u16) | `+0x06` (u16) | – |
| physical order | `+0x08` | `+0x08` | 1–60 |
| zone stack-up mask | `+0x0C` | `+0x0C` | – |
| etch angle, millidegrees | `+0x10` | `+0x10` | 90000, 115000 |
| **Unknown.** (1 on planes) | `+0x14` | `+0x14` | 0, 1, 2, `0x20`, `0x100` |
| layer function code | `+0x18` | `+0x18` | table below |
| **Unknown.** | `+0x1C` | `+0x1C` | 0 (rarely 50–55) |
| default trace width, board units | `+0x20` | `+0x20` | – |
| default differential-pair gap, board units | `+0x24` | `+0x24` | – |
| material name, string id | `+0x28` | `+0x28` | – |
| layer name, string id (0 on dielectrics) | `+0x2C` | `+0x2C` | – |
| thickness, f64, metres | `+0x3C` | `+0x40` | – |
| **Unknown.** f64 ×2 | `+0x44`, `+0x4C` | `+0x48`, `+0x50` | usually 0 |
| relative permittivity, f64 | `+0x54` | `+0x58` | – |
| loss tangent, f64 | `+0x5C` | `+0x60` | – |
| conductivity, f64, S/m | `+0x64` | `+0x68` | e.g. 5.96e7 |

Layer function codes:

| Code | Function | Code | Function |
| --- | --- | --- | --- |
| 1 | Conductor | 12 | Coverlay |
| 2 | Dielectric | 13 | **Unknown.** |
| 3 | Plane | 14 | **Unknown.** |
| 6 | **Unknown.** | 15 | Solder mask |
| 7 | Conductive coating | 16 | **Unknown.** |
| 8 | Non-conductive coating | 17 | **Unknown.** |
| 9 | **Unknown.** | 18 | Dielectric base |
| 10 | Conductive film | 20 | Adhesive |
| 11 | Conductive foil | 21 | Prepreg |

Code 0 also occurs, and is common.

**Unknown:** the row layouts of discriminators `0x0C`, `0x0D`, `0x11`, `0x12`; the meaning of the `0x05` row; the unknown words listed above.

## 5b.26 `0x37` DATABASE LIST

A member container of a group, with a fixed capacity.

- **Size:** 428 bytes up to g14.04 (capacity 100); 32 + 4 × capacity from g14.09.
- **Reached from:** `0x2C +0x1C`.

| g14.09–g16.01 | ≤ g14.04 | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- | --- |
| `+0x04` (w1) | same | u32 | key | – | – |
| `+0x08` (w2) | same | u32 | owning group (first container) or previous container | `0x2C`, `0x37` | – |
| `+0x0C` (w3) | same | u32 | next container, or 0 | `0x37` | usually 0 |
| `+0x10` (w4) | same | u32 | capacity | – | 100 or 4096 only (100 only at g14.04) |
| `+0x14` (w5) | same | u32 | members in use | – | ≤ capacity |
| `+0x18` (w6) | same | u32 | **Unknown.** | – | 0 |
| `+0x1C` (w7) | – | u32 | **Unknown.** | – | usually 0; else small integers ≤ 2055 |
| `+0x20` (w8) | `+0x1C` | u32 × capacity | member keys; slots past the count are 0 | `0x30`, `0x28`, `0x1B`, `0x33`, `0x14`, `0x24`, `0x05`, `0x2C`, `0x0E`, `0x2D`, `0x0C`, `0x07`, `0x32` | – |

A group with more members than one container holds uses several containers linked through `+0x0C` (forward) and `+0x08` (back). Some slots below the count are 0.

Over 20,747 records read (11,185 up to g14.04, 9,562 from g14.09), `+0x18` never holds a record key, nor does `+0x1C` from g14.09 on; in each of the 100 full containers from g14.09 on, the last slot (`+0x1C` + 4 × capacity) holds a key.

## 5b.27 `0x38` ARTWORK FILM

One artwork film (§15).

- **Size:** 64 bytes at g13.00–g13.10†, 52 at g13.15†–g14.04, 56 from g14.09 (the word at `+0x34` added, always 0).
- **Word 0:** byte 3 = film sequence number.
- **Reached from:** list 14.

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | next film; last names the sentinel word | `0x38` | – |
| `+0x0C` (w3) | u32 | film block | `0x39` | – |
| `+0x10` (w4) | u32 | film name, string id | – | – |
| `+0x14` (w5) | u32 | Known values: sometimes a string id (g14.09–g16.01), else 0; meaning unknown | – | – |
| `+0x18` (w6) | u32 | undefined line width, board units | – | e.g. 26, 1016, 1500, 1270 |
| `+0x1C`–`+0x2C` (w7–w11) | u16 pairs | Known values: usually (10, 1), (2, 3), (4, 5), (6, 7), (8, 9) in that order; meaning unknown | – | – |
| `+0x30` (w12) | u32 | **Unknown.** | – | usually `0x01E0000A` |
| `+0x34` (w13), g14.09–g16.01 | u32 | **Unknown.** | – | 0 |

## 5b.28 `0x39` ARTWORK BLOCK

Film parameters, and the head of the film's layer list.

- **Size:** 60 bytes. **Reached from:** `0x38 +0x0C`.

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | owning film | `0x38` | – |
| `+0x0C` (w3) | u32 | head of the `0x3A` chain | `0x3A` | – |
| `+0x10`–`+0x28` (w4–w10) | u32 ×7 | **Unknown.** | – | 0 |
| `+0x2C` (w11) | u32 | **Unknown.** | – | `0x10000`, `0x10100`, `0x100`, 0 |
| `+0x2E` | u8 | 0 = suppress unconnected pads | – | usually 1 |
| `+0x30` (w12) | u32 | **Unknown.** | – | `0x10100` or `0x100` |
| `+0x34` (w13) | u32 | **Unknown.** | – | 0 |
| `+0x38` (w14) | u32 | **Unknown.** | – | usually 0; else 25400, 645, 5, 2540000, 2 |

## 5b.29 `0x3A` ARTWORK CLASS

One class/subclass plotted on a film.

- **Size:** 16 bytes up to g14.04, 20 bytes from g14.09.
- **Word 0:** class and subclass.
- **Reached from:** `0x39 +0x0C`. Entries chain through `+0x08`; the last names the `0x39`.

| Offset | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- |
| `+0x04` (w1) | u32 | key | – | – |
| `+0x08` (w2) | u32 | next entry; last names the film block | `0x3A`, `0x39` | – |
| `+0x0C` (w3) | u32 | **Unknown.** | – | 0 |
| `+0x10` (w4), g14.09–g16.01 | u32 | **Unknown.** | – | 0 |

## 5b.30 `0x3B` DATABASE ATTACHMENT

Named attachments follow the block stream. They start at the block-stream end word − 1 and run to the end of the file (§16). No `0x3B` occurs inside the block stream.

## 5b.31 `0x3C` DATABASE FIXED LIST

A small member container of a group.

- **Size:** 12 + 4n bytes up to g14.04; 16 + 4n from g14.09.
- **Reached from:** `0x2C +0x1C`.

| g14.09–g16.01 | ≤ g14.04 | Width | Field | Refers to | Values |
| --- | --- | --- | --- | --- | --- |
| `+0x04` (w1) | same | u32 | key | – | – |
| `+0x08` (w2) | – | u32 | next container | – | always 0 |
| `+0x0C` (w3) | `+0x08` | u32 | member count n | – | usually 2, sometimes 3 |
| `+0x10` (w4) | `+0x0C` | u32 × n | member keys; a slot below the count can be 0 | `0x1B`, `0x32`, `0x2D`, `0x2C`, `0x28`, `0x14`, `0x0C`, `0x33`, `0x24` | – |

## 5b.32 `0x3E` (new in g16.01)

A 44-byte record that exists only in g16.01 files. Allegro's name for it is **Unknown.**

| Offset | Width | Field | Values |
| --- | --- | --- | --- |
| `+0x00` | u8 ×4 | word 0 | `3E 00 00 00` or `3E 00 01 00` |
| `+0x04` (w1) | u32 | key | unique |
| `+0x08`, `+0x0C` (w2, w3) | u32 ×2 | **Unknown.** | 0 |
| `+0x10` (w4) | u32 | name, string id | – |
| `+0x14` (w5) | u32 | Known values: round numbers from 5,000 to 40,000 (5,000, 6,000, 8,600, 10,000, 12,000, 12,700, 15,000, 18,600, 20,000, 25,000, 25,400, 25,600, 40,000); never 0. **Unconfirmed:** a length in design units | – |
| `+0x18`, `+0x1C` (w6, w7) | u32 ×2 | **Unknown.** | 0 |
| `+0x20` (w8) | u32 | always 1.2 × `+0x14`. **Unconfirmed:** a second length | – |
| `+0x24` (w9) | u32 | **Unknown.** | always 100 |
| `+0x28` (w10) | u32 | **Unknown.** | 0 |

- **Reached from:** `0x30 +0x3C`. Several texts can name one `0x3E`; many `0x3E` records are named by no text. The naming texts sit on class 1 subclasses `0xF0`/`0xF1` and on class 9 subclass `0xF7`.
- The values at `+0x14` and `+0x20` happen to fall in the key range and resolve to records of many types, which never point back; the fixed ratio and the round values show they are not references.
- **Unconfirmed:** a record that associates a text with two other objects, such as an associative dimension.
- **Unknown:** the meaning of every field except the key; what the two numbers at `+0x14` and `+0x20` measure.

## 5b.33 Remaining unknowns

1. Every size and layout for g≤12; every field layout below g14.04 not given above.†
2. The layouts of `0x22`, `0x25`, `0x3D` and of a `0x29` in a board file.
3. The meaning of byte 1 = 2, and of byte 1 = `0x80` on `0x2C`.
4. The layouts of the `0x21` subtypes marked **Unknown** and the meaning of `0x21` byte 3.
5. `0x36` discriminators `0x03`, `0x0C`, `0x0D`, `0x11`, `0x12`, and the `0x05` row.
6. Ten `0x2C` kinds (table in 5b.15).
7. The conductor flag bits `0x200`, `0x400`, `0x200000`, `0x400000`, `0x800000`, `0x2000000`.
8. Layer function codes 6, 9, 13, 14, 16, 17.
9. The meaning of the display word and the auxiliary word (§4.10), and of the `0x3E` numbers at `+0x14` and `+0x20`.
10. Everything about `0x3E` except its key and its link from `0x30`.

---

# 6. Geometry

Units and coordinates, line segments, arcs, the chains that tie them to their owners, rectangles, the double-stored rotation, and the transform from footprint to board.

## Points that are easy to misread

1. On `0x15`/`0x16`/`0x17` segments and `0x01` arcs, byte `+0x02` is always 0 and byte `+0x03` is a flag byte (bit `0x40` = clockwise on arcs). A segment or arc takes its layer from the record that owns its chain (§6.7). On `0x2D` placements, byte `+0x02` is the side byte and byte `+0x03` a layer index (§6.11).
2. The key is in word 1 for every record in this section. Words 2 and 3 hold `next` and the owner.

## 6.1 Units and scaling

### 6.1.1 The units byte

| Units byte | Meaning | mm per user unit |
| --- | --- | --- |
| `1` | mils | 0.0254 |
| `2` | inches | 25.4 |
| `3` | millimetres | 1.0 |
| `4` | centimetres | 10.0 |
| `5` | micrometres | 0.001 |

Any other value is invalid.

### 6.1.2 Where the two fields are

Absolute file offsets.

| Field | g≤12† | g13.00–g13.15† | g14.04, g14.09, g14.14 | g15.00 | g16.01 | Type |
| --- | --- | --- | --- | --- | --- | --- |
| Units byte | Unknown | `0x180` | `0x180` | `0x18C` | `0x1AC` | u8, then 3 bytes |
| Units divisor | Unknown | `0x26C` | `0x26C` | `0x26C` | `0x28C` | u32 |

g15.02 uses the g16.01 positions. g14.00 uses the g14.04 positions.

† Not verified against real files.

### 6.1.3 Scale

- Every coordinate, width, length and size is a signed 32-bit integer in **board units**.
- One board unit = (mm per user unit) / divisor, in millimetres.
- The divisor is a power of ten, for example 10, 100, 1000 or 10000. Its base-10 logarithm is the number of decimal places of the design's accuracy setting.
- Two settings can describe the same physical size with different integers. For example, millimetres / 10000 and micrometres / 10 both give 0.1 µm per unit.

Common unit settings:

| Units / divisor | One board unit |
| --- | --- |
| mm / 10000 | 0.1 µm |
| mils / 100 | 0.254 µm |
| µm / 10 | 0.1 µm |
| µm / 100 | 0.01 µm |
| µm / 1000 | 1 nm |

Other header words that hold lengths in board units (extents, sector grid) are in §2. Values stored in mils inside `0x21` blobs are described in §14.

## 6.2 Axes and angle sense

- X grows to the right, **Y grows up**. The origin is wherever the design puts it; coordinates are never re-centred.
- Angles are in **millidegrees** (1/1000 degree). Positive angles turn **counter-clockwise** in that frame: `x' = x·cos θ − y·sin θ`, `y' = x·sin θ + y·cos θ`.
- Both conventions are fixed by the records. The arc clockwise bit (§6.6) is defined in a Y-up frame. Placement rotation (§6.11) turns counter-clockwise in a Y-up frame.
- Rotations lie in `0 ≤ r < 360000`.

Winding of closed rings is in §8.4.

## 6.3 Numeric encodings

| Encoding | Used for | Rule |
| --- | --- | --- |
| i32, little-endian | coordinates, widths, sizes, lengths | board units |
| Allegro double | arc centre x, centre y, radius | 8 bytes = two little-endian u32 words, **the first word is the high half** of an IEEE-754 double. Read as a plain little-endian double it decodes as a tiny denormal. Values are in board units and may carry fractions. |
| millidegrees | rotations, angles | i32 or u32; degrees = value / 1000 |
| octant code | the second copy of a rotation | low 4 bits of a u32: `(r / 45000) mod 8` when `r` is a multiple of 45000, else `9`; bits 4–7 always 0 (§6.10) |

## 6.4 Words shared by geometry records

Most records in this section begin with the same six words:

| Offset | Content |
| --- | --- |
| `+0x00` | type byte; `+0x01` byte (§4); `+0x02`, `+0x03` (class and subclass, or the meanings given per record) |
| `+0x04` (w1) | key |
| `+0x08` (w2) | `next`: the next record of the same chain or list; the last one names the owner or a list sentinel |
| `+0x0C` (w3) | owner |
| `+0x10` (w4) | display word (§4.10) |
| `+0x14` (w5) | record-specific; on segments, arcs, `0x0E`, `0x24`, `0x34` and `0x2E` the auxiliary word (§4.10) |

The display word (`+0x10` of `0x01`, `0x05`, `0x0E`, `0x14`–`0x17`, `0x24`, `0x28`, `0x2D`, `0x2E`, `0x30`, `0x32`, `0x33`, `0x34`) and the auxiliary word (`+0x14` of the types above, `+0x38` of `0x28`, `+0x18` of `0x30`) are described once, with per-type shares, in §4.10. Neither carries geometry: do not follow the auxiliary word as a link.

## 6.5 Line segments `0x15` / `0x16` / `0x17`

| Field | g13.00–g13.15† | g14.04 to g16.01 | Type | Meaning |
| --- | --- | --- | --- | --- |
| Record size | 40 bytes | 44 bytes | | |
| Type | `+0x00` | `+0x00` | u8 | `0x15` horizontal, `0x16` odd-angle, `0x17` vertical |
| `+0x01` | `+0x01` | `+0x01` | u8 | 0 or 2 (§4) |
| Class | `+0x02` | `+0x02` | u8 | always 0: the layer comes from the owner |
| Flags | `+0x03` | `+0x03` | u8 | 0 or `0x40`. `0x40` is rare and occurs under `0x28` and `0x05` owners; meaning unknown |
| Key | `+0x04` | `+0x04` (w1) | u32 | |
| Next | `+0x08` | `+0x08` (w2) | u32 key | next element of the chain; the last one names the owner (§6.7) |
| Owner | `+0x0C` | `+0x0C` (w3) | u32 key | `0x05`, `0x14`, `0x28`, `0x34` or `0x20` |
| Display word | Unknown (`+0x10` holds one unknown word) | `+0x10` (w4) | u32 | §4.10 |
| Auxiliary word | – | `+0x14` (w5) | u32 | §4.10 |
| Width | `+0x14` | `+0x18` (w6) | i32, board units | stroke width; 0 on shape and void rings |
| x1, y1 | `+0x18`, `+0x1C` | `+0x1C` (w7), `+0x20` (w8) | i32, board units | start |
| x2, y2 | `+0x20`, `+0x24` | `+0x24` (w9), `+0x28` (w10) | i32, board units | end |

† Not verified against real files.

- **The type declares the direction.** `0x15` has `y1 = y2`, `0x17` has `x1 = x2`, `0x16` has neither. A zero-length segment keeps whichever tag it had. The rule has no exceptions. Allegro's DBDoctor reports a wrong tag as `SPMHA1-11`, which cascades into `SPMHA1-230`. When Allegro rotates a part it re-tags the affected segments.
- Width is a full i32. Widths may exceed 65,535 units. Widths are never negative.
- A segment drawn right to left has `x1 > x2`. Normalise with min/max.
- A segment stores no bounding box. Its extent is its endpoints grown by half the width.

## 6.6 Arcs `0x01`

| Field | g13.00–g13.15† | g14.04 to g16.01 | Type | Meaning |
| --- | --- | --- | --- | --- |
| Record size | 80 bytes | 84 bytes | | |
| `+0x01` | `+0x01` | `+0x01` | u8 | 0 or 2 (§4) |
| Class | `+0x02` | `+0x02` | u8 | always 0: the layer comes from the owner |
| Flags | `+0x03` | `+0x03` | u8 | bit `0x40` = clockwise. No other bit is ever set. |
| Key, next, owner | `+0x04`, `+0x08`, `+0x0C` | same (w1–w3) | u32 | as for segments |
| Display word | Unknown (`+0x10` holds one unknown word) | `+0x10` (w4) | u32 | §4.10 |
| Auxiliary word | – | `+0x14` (w5) | u32 | §4.10 |
| Width | `+0x14` | `+0x18` (w6) | i32, board units | stroke width |
| Start x, y | `+0x18`, `+0x1C` | `+0x1C` (w7), `+0x20` (w8) | i32, board units | |
| End x, y | `+0x20`, `+0x24` | `+0x24` (w9), `+0x28` (w10) | i32, board units | |
| Centre x | `+0x28` | `+0x2C` (w11–w12) | Allegro double, board units | |
| Centre y | `+0x30` | `+0x34` (w13–w14) | Allegro double, board units | |
| Radius | `+0x38` | `+0x3C` (w15–w16) | Allegro double, board units | |
| Box | `+0x40`..`+0x4F` | `+0x44`..`+0x53` (w17–w20) | 4 × i32, board units | `xmin, ymin, xmax, ymax` |

† Not verified against real files.

### 6.6.1 Reading an arc

1. Start angle `a0 = atan2(sy − cy, sx − cx)`, end angle `a1 = atan2(ey − cy, ex − cx)`.
2. The arc runs from start to end, **clockwise if bit `0x40` of `+0x03` is set, counter-clockwise otherwise**, in the Y-up frame.
3. Both endpoints lie at the stored radius from the centre, to within about 0.01 board unit. Centres and radii often carry a fraction.
4. **Full circle:** start point equals end point exactly. A full circle is always the only element of its owner's chain. Its start point is usually the point at angle 0 (centre + (r, 0)); 45°, 90°, 180° and 270° also occur. Allegro re-derives the start point of a closed arc. Both directions occur: circles that form a void are clockwise almost always, circles drawn as `0x14` lines are counter-clockwise almost always.

### 6.6.2 The box

- The box is the **tight extent of the swept arc, grown by half the width** on every side. It is not `centre ± radius`, except for a full circle. On arcs with width 0 it is the tight extent.
- An all-zero box occurs only on arcs of package-local symbol-definition geometry (a `0x14` or `0x28` owned by a `0x2B`, and voids of such shapes). Arcs of placed and board-level geometry always carry a box. A `.psm` file also leaves arc boxes zero; a `.dra` fills them.

### 6.6.3 Mirroring an arc

When Allegro moves a part to the other side, it mirrors each arc's endpoints in place (they do not swap), mirrors the centre the same way, keeps the radius and toggles bit `0x40`.

## 6.7 Chains and their owners

Every line and curve is a chain of `0x15`/`0x16`/`0x17`/`0x01` records. The owner names the first element. Each element names the next at `+0x08` and its owner at `+0x0C`. **The last element's `next` is the owner's key, not 0.**

| Owner | First-element field, g13.00–g13.15† | First-element field, g14.04 to g16.01 | Chain holds | Shape of the chain |
| --- | --- | --- | --- | --- |
| `0x05` connect line | `+0x30` | `+0x38` (w14) | routed copper of one cline | continuous; usually one segment |
| `0x14` line | `+0x14` | `+0x18` (w6) | a drawn line or polyline | continuous; sometimes closed |
| `0x28` shape | `+0x20` | `+0x28` (w10) | the outline ring | closed and continuous |
| `0x34` void | `+0x14` | `+0x18` (w6) | the void ring | closed and continuous |
| `0x20` patch set | `+0x0C` | `+0x0C` (w3) | hatch lines | independent lines; may be empty (first-element field 0) |

† Not verified against real files.

- **Continuous** means each element starts where the previous one ends (exact integers). **Closed** means the last end equals the first start.
- Every segment and arc belongs to exactly one chain.
- A ring of a filled shape has width 0 on every element (§8.4).
- Walk a chain until the owner key. Stop also at key 0, a key that resolves to nothing, a record that is not a segment or arc, or a key already seen. None of these occurs in a well-formed file, except a missing key next to damaged data.

### 6.7.1 Owner fields that matter for geometry

`0x05` CONNECT LINE (68 bytes from g14.04, 60 bytes in g13.00–g13.15†):

| Field | g13.00–g13.15† | g14.04 to g16.01 | Meaning |
| --- | --- | --- | --- |
| Class, subclass | `+0x02`, `+0x03` | same | layer of every element in the chain; class is always 6 (ETCH) |
| Owner | `+0x0C` | `+0x0C` (w3) | the `0x04` branch (net membership, §12) |
| First element | `+0x30` | `+0x38` (w14) | head of the chain |

The connection fields of `0x05` are in §12. Widths live on the elements; one cline can mix widths.

`0x14` LINE (36 bytes from g14.04, 32 bytes in g13.00–g13.15†):

| Field | g13.00–g13.15† | g14.04 to g16.01 | Meaning |
| --- | --- | --- | --- |
| Class, subclass | `+0x02`, `+0x03` | same | layer of the drawn line |
| First element | `+0x14` | `+0x18` (w6) | head of the chain |
| Attribute chain | `+0x18` | `+0x1C` (w7) | → `0x03`, or 0 |
| Relation | `+0x1C` | `+0x20` (w8) | → `0x26` RELATION, or 0 (a live bend line names its `0x26`) |

`0x2E` T (tee junction, 40 bytes from g14.04, 36 bytes in g13.00–g13.15†), g14.04 to g16.01:

| Field | Offset | Meaning |
| --- | --- | --- |
| Next | `+0x08` (w2) | next member of the branch (`0x05`, `0x2E`, `0x33`, `0x32`, `0x28`, or the `0x04`) |
| Branch | `+0x0C` (w3) | the owning `0x04` |
| Display word | `+0x10` (w4) | §4.10 (often `0x100`) |
| x, y | `+0x18` (w6), `+0x1C` (w7) | junction point, board units |
| Cline | `+0x20` (w8) | → `0x05`, the incident connect line |
| `+0x24` (w9) | | always 0 |

† Not verified against real files.

## 6.8 Rectangles `0x0E` FILLED RECTANGLE and `0x24` RECTANGLE

### 6.8.1 Layout, g14.04 to g16.01

From the corners on, every `0x24` field sits **12 bytes earlier** than the matching `0x0E` field (`0x0E` has three extra words before its corners).

| Field | `0x0E` | `0x24` | Type | Meaning |
| --- | --- | --- | --- | --- |
| Record size | 68 bytes | 56 bytes | | |
| Class, subclass | `+0x02`, `+0x03` | same | u8 | layer |
| Key, next, owner | `+0x04`, `+0x08`, `+0x0C` | same | u32 | owner: `0x2D`, `0x2B`, a `0x04` branch (`0x0E` only), or a header-list sentinel |
| Display word | `+0x10` (w4) | `+0x10` (w4) | u32 | §4.10 |
| Auxiliary word | `+0x14` (w5) | `+0x14` (w5) | u32 | §4.10 |
| Unused | `+0x18`..`+0x23` (w6–w8) | – | | usually 0; meaning unknown |
| x1, y1 | `+0x24` (w9), `+0x28` (w10) | `+0x18` (w6), `+0x1C` (w7) | i32, board units | first corner, the pivot |
| x2, y2 | `+0x2C` (w11), `+0x30` (w12) | `+0x20` (w8), `+0x24` (w9) | i32, board units | opposite corner; always `x1 ≤ x2`, `y1 ≤ y2` |
| Attribute chain | `+0x34` (w13) | `+0x28` (w10) | u32 key | → `0x03`, or 0 |
| Relation | `+0x38` (w14) | `+0x2C` (w11) | u32 key | → `0x26` RELATION, or 0 |
| Octant | `+0x3C` (w15) | `+0x30` (w12) | octant word: low 4 bits; bits 4–7 always 0 | §6.10 |
| Rotation | `+0x40` (w16) | `+0x34` (w13) | u32 millidegrees | |

### 6.8.2 g13.00–g13.15†

| Field | `0x0E` | `0x24` |
| --- | --- | --- |
| Record size | 60 bytes | 52 bytes |
| x1, y1, x2, y2 | `+0x1C`..`+0x2B` | `+0x14`..`+0x23` |
| Octant, rotation | `+0x34`, `+0x38` | Unknown |

† Not verified against real files.

### 6.8.3 Geometry

- The stored corners are **before rotation**. Draw the axis-aligned box `(x1, y1)`–`(x2, y2)`, then turn it about `(x1, y1)` by the rotation.
- `0x0E` is always filled; `0x24` is always an outline. The type decides, not the layer.
- The rotation is usually 0 or a multiple of 90000. Other multiples of 45000 are rare; free angles occur.
- **Neither record stores a bounding box.** No aligned group of four words equals the extent of the rotated rectangle, except the corner words themselves when the rotation is 0. The last 16 bytes are the attribute, relation, octant and rotation words.

## 6.9 Placement frames

| Data | Frame |
| --- | --- |
| `0x0D` footprint pin position | package-local |
| Geometry on `0x2B` symbol-definition chains (`0x14`, `0x0E`, `0x24`, `0x28`, `0x30`) | package-local |
| Geometry on `0x2D` placement chains (`0x14` art, `0x0E`/`0x24`/`0x28` areas, `0x30`/`0x31` text) | **board-absolute**: already transformed |
| `0x32` placed pad | no position of its own: it is the `0x0D` position put through the placement transform; its box (`+0x44`..`+0x53`) is board-absolute |

## 6.10 Rotation stored twice

Records with an angle store it twice: an **octant code** and the exact angle in millidegrees.

| Record | Octant | Millidegrees | g13.00–g13.15† |
| --- | --- | --- | --- |
| `0x0C` FIGURE | `+0x38` (g14.04), `+0x3C` (g14.09 to g16.01) | `+0x3C` (g14.04), `+0x40` (g14.09 to g16.01) | Unknown |
| `0x0D` SYMFIX PIN | `+0x24` (g14.04), `+0x28` (g14.09 to g16.01) | `+0x28` (g14.04), `+0x2C` (g14.09 to g16.01) | rotation `+0x24`, octant Unknown |
| `0x0E` FILLED RECTANGLE | `+0x3C` (w15) | `+0x40` (w16) | `+0x34`, `+0x38` |
| `0x20` PATCH SET | `+0x20` (w8) | `+0x24` (w9) | Unknown |
| `0x24` RECTANGLE | `+0x30` (w12) | `+0x34` (w13) | Unknown |
| `0x29` STAND-ALONE PIN (`.dra`) | `+0x30` (w12) | `+0x34` (w13) | Unknown |
| `0x2D` SYMBOL | `+0x18` (w6) | `+0x1C` (w7), i32 | `+0x14`, `+0x18` |
| `0x30` TEXT | `+0x30` (g14.04), `+0x34` (g14.09 to g16.01) | `+0x34` (g14.04), `+0x38` (g14.09 to g16.01) | `+0x20`, `+0x24` |
| `0x33` VIA | `+0x38` (w14) | `+0x3C` (w15), i32 | Unknown |
| `0x21` subtype `0x17` | `+0x54`, `+0x64` | `+0x58`, `+0x68` | §8.8 |

† Not verified against real files.

**Rule.** Octant = `(r / 45000) mod 8` when the angle `r` is a multiple of 45000, else `9`. It holds on every record of every type above.

**The octant is only the low 4 bits.** Bits 4–7 of the octant word are always 0, on every type. Bits 8–31 hold unrelated data: on `0x2D` bit 16 is often set, on `0x30` bit 8 is sometimes set, on `0x33` bits 8–31 are often non-zero; on `0x0E`, `0x24` and `0x0C` they sometimes vary without pattern; on `0x20` they are always 0. Meaning unknown. Compare only the low 4 bits; when writing an octant, change only the low 4 bits.

Allegro draws from the octant. DBDoctor reports a disagreement as `SPMHDB-226 Inconsistent rotation data` and repairs it in favour of the octant.

## 6.11 Footprint frame to board frame

### 6.11.1 `0x2D` SYMBOL fields

| Field | g13.00–g13.15† | g14.04 to g16.01 | Type | Meaning |
| --- | --- | --- | --- | --- |
| Record size | 64 bytes | 72 bytes | | |
| Side byte | `+0x02` | `+0x02` | u8 | table below |
| Layer index | `+0x03` | `+0x03` | u8 | copper layer index of a part placed on an inner layer: 0 = top, ≥ (copper layers − 1) = bottom |
| Display word | Unknown | `+0x10` (w4) | u32 | bit `0x200` = embedded; other bits §4.10 |
| Octant | `+0x14` | `+0x18` (w6) | octant word: low 4 bits; bits 4–7 always 0; bits 8–31 unrelated data | §6.10 |
| Rotation | `+0x18` | `+0x1C` (w7) | i32 millidegrees | |
| Origin x, y | `+0x1C`, `+0x20` | `+0x20` (w8), `+0x24` (w9) | i32, board units | |

† Not verified against real files.

Side byte values:

| Value | Meaning | Families |
| --- | --- | --- |
| 0 | top, not mirrored | all |
| 1 | mirrored (bottom) | g14.04, g14.09 (rarely g14.14) |
| 2 | mirrored; `+0x03` holds a layer index (1–11) and the display word has bit `0x400` or `0x200` | g14.09, g14.14, g15.00, g16.01 |
| 3 | mirrored (bottom) | g14.14, g15.00, g16.01 |
| 70 (`0x46`) | Known value; rare, with rotation 0; meaning unknown | g15.00 |

**Any non-zero side byte means mirrored** (values 1, 2 and 3). **Unconfirmed:** value 2 is a part placed face down on an inner layer.

### 6.11.2 The transform

For each pad of a placement:

1. Take the `0x0D` local position: `+0x14`/`+0x18` (g14.09 to g16.01), `+0x10`/`+0x14` (g14.04). The `0x32` reaches its `0x0D` through `+0x24` and its `0x2D` through `+0x1C` (§11).
2. If the placement is mirrored (side byte ≠ 0), negate the local x.
3. Rotate by the placement rotation θ, counter-clockwise: `rx = lx·cos θ − ly·sin θ`, `ry = lx·sin θ + ly·cos θ`. Round to board units.
4. Add the placement origin.

This reproduces the centre of the `0x32` pad box. The rotation is applied after the mirror and keeps its sign (+θ) on mirrored parts.

Pad flash rotation: placement angle + pad angle on the top; placement angle − pad angle on the bottom. Padstack shape offsets are mirrored in x, then rotated by that angle, then translated.

## 6.12 Moving a part to the other side

What Allegro itself writes when it flips a part:

| Item | Change |
| --- | --- |
| Side byte | `0 ↔ 3` (g14.14 and later; g14.04 and g14.09 files use 1 for mirrored) |
| Origin | unchanged |
| Rotation | `(360000 − r) mod 360000`; octant recomputed |
| Every owned coordinate | `x' = 2·ox − x`; y unchanged |
| Arcs | endpoints mirror in place; centre mirrors; radius kept; bit `0x40` toggles |
| `0x0E`/`0x24` rectangles | anchor moves; angle = the placement's final angle, + 90000 if the part ends on the bottom; width and height swap on any side change |
| `0x30` text | mirror byte `0 ↔ 3`; angle negated like the placement (§7.4) |
| `0x31` text line | moves with its `0x30`; takes the twin subclass too |
| `0x32` pads | no flag changes; only the box moves (`x0`/`x1` swap) |
| Layers | every side-named subclass is relabelled to its twin; a missing twin name is created |

Rectangle angle after a flip:

| Side | Placement angle | Rectangle angle |
| --- | --- | --- |
| top | 0 | 0 |
| bottom | 0 | 90000 |
| top | 270000 | 270000 |
| bottom | 90000 | 180000 |

A flip followed by an unflip restores every geometry field. Rotation and reflection compose without interacting.

## 6.13 Stored extents

| Record | Extent |
| --- | --- |
| `0x15`/`0x16`/`0x17` | none stored: endpoints ± half width |
| `0x01` | box at `+0x44` (sweep extent + half width); zero on definition geometry |
| `0x28` | box at `+0x3C`..`+0x4B`: the ring extent (+ half stroke on stroked outlines) (§8.2) |
| `0x0E`, `0x24`, `0x34`, `0x20`, `0x30` | none stored |
| `0x31` | origin only (§7.6) |
| `0x0C` | centre and size (§6.14) |
| `0x29`, `0x32`, `0x33` | last 16 bytes (§10, §11, §12) |

The sector index (`0x27`) files objects by the cells their drawn extent touches: line width, arc bulge and rendered glyphs included (§17). It indexes `0x01, 0x0A, 0x0C, 0x0E, 0x15, 0x16, 0x17, 0x23, 0x24, 0x28, 0x2E, 0x31, 0x32, 0x33`, not `0x05`, `0x14`, `0x30`, `0x34` or `0x09`. **Unconfirmed:** `0x22` and `0x29` are indexed too; neither normally appears in a `.brd` file.

## 6.14 `0x0C` FIGURE (drill-legend glyphs)

Record size: 56 bytes (g13.00–g13.15†), 64 bytes (g14.04), 68 bytes (g14.09 to g16.01). g14.04 lacks one of the two zero words at `+0x20`–`+0x27`: every field from the centre on sits 4 bytes earlier (centre `+0x24`, size `+0x2C`, relation `+0x34`, octant `+0x38`, rotation `+0x3C`). Layout, g14.09 to g16.01:

| Field | Offset | Type | Meaning |
| --- | --- | --- | --- |
| Class, subclass | `+0x02`, `+0x03` | u8 | layer |
| Next | `+0x08` (w2) | u32 | next figure, or a header-list sentinel |
| `+0x0C`, `+0x10` | (w3, w4) | | always 0 |
| Figure code | `+0x14` (w5) | u32 | table below |
| Characters | `+0x18` (w6) | char[4] | up to 3 ASCII characters, NUL-padded, drawn by code 0 (§15.2) |
| `+0x1C`..`+0x27` | (w7–w9) | | always 0 |
| Centre x, y | `+0x28` (w10), `+0x2C` (w11) | i32, board units | |
| Width, height | `+0x30` (w12), `+0x34` (w13) | i32, board units | |
| Relation | `+0x38` (w14) | u32 key | → `0x26`, or 0 |
| Octant | `+0x3C` (w15) | low 4 bits; bits 4–7 always 0; bits 8–31 unrelated data | §6.10 |
| Rotation | `+0x40` (w16) | u32 millidegrees | usually 0; the octant rule holds |

Figure codes:

| Code | Drawn as |
| --- | --- |
| 0 | the character at `+0x18`, centred, height = figure height |
| 2 | circle (width = height) |
| 4 | cross `+` |
| 5 | square |
| 7 | diamond |
| 18 | triangle |
| 3, 6, 8, 11, 12, 15, 16, `0x102`, `0x105`, `0x106`, `0x10B` | Known values; meaning unknown. A code `0x1xx` is a code below `0x100` with bit 8 added. |

A drill legend is a `0x2C` group whose members (through a `0x37`) include `0x30` texts reading `BY LAYER: a to b` and `FINISHED_SIZE`; the glyph is stamped on every via that matches.

† Not verified against real files.

## 6.15 Unknowns

- **Unknown:** every g≤12 layout.
- **Unknown:** the meaning of the display word (all bits except `0x2D` bit 9) and of the auxiliary word (§4.10).
- **Unknown:** what `0x40` in byte `+0x03` means on a segment.
- **Unknown:** what bits 8–31 of the octant words hold.
- **Unknown:** side-byte value 70 on `0x2D`, and the exact meaning of value 2.
- **Unknown:** `0x0E` words `+0x18`..`+0x23`.
- **Unknown:** figure codes 3, 6, 8, 11, 12, 15, 16 and the `0x100` variants.
- **Unknown:** how Allegro chooses the start point of a full circle when it is not at angle 0.

---

# 7. Text

The `0x30` TEXT and `0x31` TEXT LINE record pair, the style word, the text-block (font size) table, and how text extents and flips work.

## Points that are easy to misread

1. Board text does not use the string table. Each `0x31` TEXT LINE carries its own characters, NUL-terminated, padded so the record length is a multiple of 4 (§7.6). Text may contain bytes above `0x7E` and a line feed; the string table never does.
2. Byte 2 is the class and byte 3 the subclass for `0x30` and `0x31`, and **both** records of a text carry the pair. They must be equal; Allegro's DBDoctor reports `SPMHA1-127 Illegal subclass` when they differ.
3. The key is in word 1 for both records. On `0x31`, word 2 (`+0x08`) is the owning `0x30`, not a `next` link.

## 7.1 The record pair

| Record | Role | Size |
| --- | --- | --- |
| `0x30` TEXT | placement, style, layer; points at its `0x31` | 44 bytes (g13.00–g13.15†), 56 bytes (g14.04), 60 bytes (g14.09, g14.14, g15.00), 64 bytes (g16.01) |
| `0x31` TEXT LINE | the characters; its own copy of layer and position | 24 + ceil4(length) bytes (g13.00–g13.15†, g14.04), 28 + ceil4(length) bytes (g14.09 to g16.01) |

Every `0x30` points at exactly one `0x31`, and every `0x31` names exactly one `0x30`. A multi-line text is one string with line feeds in it (§7.6).

g15.02 uses the g16.01 layout for both records.

† Not verified against real files.

## 7.2 `0x30` TEXT layout

| Field | g13.00–g13.15† | g14.04 | g14.09, g14.14, g15.00 | g16.01 | Type | Meaning |
| --- | --- | --- | --- | --- | --- | --- |
| Class, subclass | `+0x02`, `+0x03` | same | same | same | u8 | layer |
| Key | `+0x04` | `+0x04` (w1) | `+0x04` (w1) | `+0x04` (w1) | u32 | |
| Next | `+0x08` | `+0x08` (w2) | `+0x08` (w2) | `+0x08` (w2) | u32 key | next record in the owner's chain (§7.5) |
| Owner | – (the end of the `Next` chain) | `+0x0C` (w3) | `+0x0C` (w3) | `+0x0C` (w3) | u32 key | §7.5 |
| Display word | Unknown | `+0x10` (w4) | `+0x10` (w4) | `+0x10` (w4) | u32 | §4.10 |
| Style word | `+0x14` | `+0x14` (w5) | `+0x14` (w5) | `+0x14` (w5) | 4 × u8 | §7.3 |
| Auxiliary word | – | `+0x18` (w6) | `+0x18` (w6) | `+0x18` (w6) | u32 | §4.10 |
| (zero) | – | – | `+0x1C` (w7) | `+0x1C` (w7) | u32 | always 0 |
| Text line | `+0x0C` | `+0x1C` (w7) | `+0x20` (w8) | `+0x20` (w8) | u32 key | → its `0x31` |
| Relation | Unknown | `+0x20` (w8) | `+0x24` (w9) | `+0x24` (w9) | u32 key | → `0x26` RELATION, or 0 |
| Attribute | – | `+0x24` (w9) | `+0x28` (w10) | `+0x28` (w10) | u32 key | usually 0; rarely names a `0x03` |
| x, y | `+0x18`, `+0x1C` | `+0x28` (w10), `+0x2C` (w11) | `+0x2C` (w11), `+0x30` (w12) | `+0x2C` (w11), `+0x30` (w12) | i32, board units | anchor (§7.4) |
| Octant | `+0x20` | `+0x30` (w12) | `+0x34` (w13) | `+0x34` (w13) | octant word: low 4 bits; bits 4–7 always 0; bits 8–31 unrelated data | §6.10 |
| Rotation | `+0x24` | `+0x34` (w13) | `+0x38` (w14) | `+0x38` (w14) | u32 millidegrees | |
| Extra | – | – | – | `+0x3C` (w15) | u32 | almost always 0; else the key of a `0x3E` record. Meaning unknown. |

† Not verified against real files, except the text line and the owner. On the four g13 fixture boards (one g13.0C, three g13.15) the word at `+0x0C` of every `0x30` is the key of a `0x31` whose parent word names that `0x30` back: 15,737 of 15,737 texts. No word of the record names the owner. Following `Next` past the `0x30` and `0x03` records of the chain ends on the owner: a `0x2D` for 7,284 texts, a `0x32` for 6,193, a `0x2B` for 1,277 and a header-list sentinel for 983.

- g14.09 added the always-zero word at `+0x1C`; every later field moved by 4 bytes. g16.01 appended one word at the end.
- Octant word: bits 4–7 are always 0; bit 8 is sometimes set (value `0x100` + octant); other bits above 7 are rare. Meaning of bits 8–31 unknown.

## 7.3 The style word `+0x14`..`+0x17`

| Byte | Meaning | Values |
| --- | --- | --- |
| `+0x14` | text block number | 1-based row number in the text-block table (§7.7). Always 1 … row count; 0 never occurs. |
| `+0x15` | Unknown | always 0 |
| `+0x16` | horizontal justification | enum below |
| `+0x17` | mirror byte | table below |

Justification (complete):

| Value | Justification |
| --- | --- |
| 1 | left |
| 2 | right |
| 3 | centre |

Vertical justification is not stored in the style word. **Unknown** whether it is stored anywhere.

Mirror byte:

| Families | Values | Mirrored text | Other values |
| --- | --- | --- | --- |
| g13.00†, g13.04†, g13.0C–g13.15 | 0, 1 | value 1 | – |
| g14.04, g14.09 | 0, 1 | value 1 | – |
| g14.14, g15.00, g15.02, g16.01 | 0, 1, 2, 3 | bit 1 set (values 2 and 3) | value 1 alone: rare, mostly on top-side layers or unowned text; meaning unknown |

† Not verified against real files.

"Mirrored" text is drawn mirror-imaged as seen from the top: text on bottom-side subclasses (`SILKSCREEN_BOTTOM`, `ASSEMBLY_BOTTOM`, `DISPLAY_BOTTOM` …) and the pin numbers of mirrored parts. Texts on bottom-side subclasses and pin numbers of mirrored parts almost always carry the mirrored value; texts on top-side subclasses almost never do. When Allegro flips a part it writes `0 ↔ 3`.

Before g14.04 the mirror byte is byte 3 of the style word too, and 1 means mirrored, as in g14.04. On the four 16.x fixture boards that ship films (one g13.0C, three g13.15) no text on a top-side layer has it set (3,477 texts) and 1,740 of the 1,746 texts on bottom-side layers do (the six without are on `BeagleBoard-xM`). The `lyr6` Gerber film of `BeagleBoard-xM` draws the text `500-5010-001 REV C1` of the `BOTTOM` layer mirror-imaged, running to the left of its anchor, and that text has the byte at 1.

Testing only `& 2` misses every mirrored text in g14.04 and g14.09. Testing only `== 1` misses every mirrored text from g14.14 on.

## 7.4 Anchor, justification and rotation

- `(x, y)` is the justification anchor. **Unconfirmed:** it lies on the text baseline, at the left end, the centre or the right end as the justification says (Allegro's DXF export places the text there).
- The `0x31` copy of `(x, y)` (§7.6) always equals the `0x30` anchor.
- Rotation: u32 millidegrees, counter-clockwise, Y up (§6.2). The octant must agree (§6.10). The rotation is usually 0 or a multiple of 90000; free angles also occur.
- The rotation pivot: **Unknown.** The anchor is the natural candidate.

## 7.5 Where texts hang

| Owner (`+0x0C`) | Reached from | Frame | Notes |
| --- | --- | --- | --- |
| `0x2D` placement | the placement's text chain (§11) | board-absolute | refdes, value and other part labels |
| `0x32` placed pad | the pad's pin-number text field (§11) | board-absolute | `PACKAGE GEOMETRY/PIN_NUMBER`; on no header list |
| `0x2B` symbol definition | the definition's text chain (§11) | package-local | template text; not drawn on the board |
| `0x28` shape | the shape's attribute chain `+0x30` (§8.2) | board | a shape label (rare) |
| a header-list sentinel | header list `FIELDS_AND_TEXT` (§2) | board | free board text |

- `next` (`+0x08`) threads the owner's chain. Texts share their chains with `0x03` attribute records. The last record's `next` is the owner (or the list sentinel).
- A pin-number text belongs to the board picture only when its pad belongs to a `0x2D`. A text owned by a pad of a `0x2B` is definition text. The pad's own chain (§11) tells the two apart: on the 12 fixture boards it ends on a `0x2D` for every pad a placement's pad chain holds (26,433 pin-number texts) and on a `0x2B` for every other pad (10,341).
- Definition text is not on the board, and the films confirm it (§24.8): of the texts of the five boards with films that lie on a film's layers, every one whose chain ends on a `0x2D`, a placed pad or a list sentinel has strokes at its place, and none of the 444 on the four g13 boards whose chain ends on a `0x2B` (202 on `CutiePi`, 31 on the evaluation module, 74 on `LAUNCHXL-CC1310`, 137 on `BeagleBoard-xM`) has. A drawing format shows both sides: `CutiePi`'s definition holds the placeholder `DESIGN BY XXX`, its placement the note `DESIGN BY Zhanghg`, and the drill film draws the second.
- A component-owned text is never on a board-wide header list.
- A text whose chain ends on the list sentinel is a text of the board itself, with no owner: notes, title blocks, labels. It is on the board and is stated. Per fixture board: `BeagleBoard-xM` 726, `BeagleBone-Black` 696, `CutiePi` 54, the CC13xx evaluation module 29, `LAUNCHXL-CC1310` 174, `reComputer Industrial J201` 465, `reComputer J202` 816, `reComputer J401` 808, `reServer Industrial J401` 487, `reServer J2032` 471, `dune-gps-interface-board` 333. So the four endings are all accounted for: a placement and a placed pad (stated), a definition and a definition's pad (templates, left out), a shape (none on the fixture boards) and the list (stated).

## 7.6 `0x31` TEXT LINE layout

| Field | g13.00–g13.15†, g14.04 | g14.09 to g16.01 | Type | Meaning |
| --- | --- | --- | --- | --- |
| Class, subclass | `+0x02`, `+0x03` | same | u8 | copy of the `0x30`'s; must be equal |
| Key | `+0x04` | `+0x04` (w1) | u32 | |
| Owner | `+0x08` | `+0x08` (w2) | u32 key | the `0x30` |
| x, y | `+0x0C`, `+0x10` | `+0x0C` (w3), `+0x10` (w4) | i32, board units | copy of the `0x30` anchor |
| (flags) | `+0x14` | `+0x14` | u16 | always 0 |
| Length | `+0x16` | `+0x16` | u16 | bytes of text **including** the NUL; 0 = empty string with no NUL |
| (zero) | – | `+0x18` (w6) | u32 | always 0 |
| Text | `+0x18` | `+0x1C` | bytes | NUL-terminated, then zero padding to a multiple of 4 |

† Not verified against real files.

- The NUL is always the last counted byte (`text[length − 1] = 0`) when the length is non-zero, and no NUL comes earlier.
- **Characters.** Usually printable 7-bit ASCII. Bytes above `0x7E` may occur; such strings are generally not valid UTF-8, so the text is in an 8-bit code page. Which code page: **Unknown.**
- **Line breaks.** A line feed (`0x0A`) inside the string separates lines. Carriage returns do not occur. One `0x31` holds all the lines.
- The `0x31` stores no bounding box.
- Allegro moves the `0x31` position with its `0x30`. DBDoctor looks a text line up by that origin and reports `SPMHA1-148` when it is left behind.

## 7.7 The text-block table: `0x36` discriminator `0x08`

Exactly one per board. The `0x36` framing is in §5b.

### 7.7.1 Header

| Field | Offset | Meaning |
| --- | --- | --- |
| Discriminator | `+0x02` | u16 = `0x0008` |
| Key | `+0x04` (w1) | |
| Next | `+0x08` (w2) | the next `0x36` |
| (zero) | `+0x0C` (w3) | always 0 |
| Capacity | `+0x10` (w4) | rows allocated; sizes the record |
| Count | `+0x14` (w5) | rows in use (≤ capacity) |
| Last index | `+0x18` (w6) | count − 1 |

Rows start at `+0x1C` (g13.00–g13.15†), `+0x20` (g14.04) or `+0x24` (g14.09 to g16.01). Record length = row start + capacity × row size.

### 7.7.2 Rows

Row size: 32 bytes (g13.00–g13.15†), 64 bytes (g14.04), 68 bytes (g14.09, g14.14, g15.00, g15.02), 64 bytes (g16.01). Offsets are from the row start.

| Content | 32-byte rows† | 64-byte rows (g14.04, g16.01) | 68-byte rows (g14.09, g14.14, g15.00) | Type |
| --- | --- | --- | --- | --- |
| Known values: usually 0, otherwise `0x80000000` or other values; meaning unknown | `+0x00` | `+0x00` | `+0x00` | u32 |
| (zero) | `+0x04` | `+0x04` | `+0x04` | u32 |
| Character height | `+0x08` | `+0x08` | `+0x08` | i32, board units |
| Character width | `+0x0C` | `+0x0C` | `+0x0C` | i32, board units |
| Character spacing | `+0x10` | `+0x10` | `+0x10` | i32, board units |
| **Unconfirmed:** line spacing | `+0x14` | `+0x14` | `+0x14` | i32, board units |
| (zero) | `+0x18` | `+0x18` | `+0x18`, `+0x1C` (rare non-zero values; meaning unknown) | u32 |
| Photo width | `+0x1C` | `+0x1C` | `+0x20` | i32, board units |
| Name | – | `+0x20`..`+0x3F` | `+0x24`..`+0x43` | 32 bytes ASCII, NUL-padded; often empty |

† Not verified against real files.

- The line-spacing word is often about 1.25 × the height; it equals Allegro's default line-space column on the default rows (for example height 25, width 16, line space 31, spacing 6 mil for block 1). Other ratios, and 0, also occur.
- Allegro's DXF export uses the height as the text height and `(width + spacing) / height` as the width factor.
- Photo width is the stroke width used when the text is photoplotted. A width of 0 is plotted with the film's undefined line width, as a line of width 0 is (§24.8).
- The 32-byte rows hold it in their last word. On `BeagleBoard-xM` the block of height 3,175 µm reads 8 mil and the block of height 838.2 µm reads 6 mil, and its films draw the texts of those blocks 203.2 and 152.4 µm wide. Over the four g13 fixture boards with films, the film draws a text's strokes (§7.8.3) with the block's width on 103,027 of 111,935 strokes; the other 8,908 belong to blocks of width 0, which the film draws with its undefined line width (25.4 µm on `CutiePi`, 20 µm on the evaluation module, 99 µm on `LAUNCHXL-CC1310`). On `BeagleBone-Black` (64-byte rows) it is all 93,431 strokes.
- The word before the last two of a 32-byte row is the line spacing of the longer rows: the evaluation module's block of height 635, width 406 and spacing 152 µm reads 787 µm there, Allegro's default block 1 (25, 16, 6 and 31 mil).
- The 32-byte rows hold the height, width and spacing at the same offsets: on the 16.x fixture boards `BeagleBoard-xM` (2,676 texts) and `CutiePi` (572 texts) the most used or third most used block reads height 25, width 16, spacing 6 mil, Allegro's default block 1.

### 7.7.3 The header copy of the count

The rows-in-use count (`+0x14`) is also stored in a header word:

| g≤12† | g13.00–g13.15† | g14.04, g14.09, g14.14 | g15.00 | g16.01 |
|---|---|---|---|---|
| Unknown | Unknown | `0x184` | `0x190` | `0x1B0` |

† Not verified against real files.

It always equals the table's rows-in-use count (g15.02 uses `0x1B0`). It is not the number of non-empty rows, which may differ. DBDoctor check `SPMHA1-126` compares a text's block number with this count. Updating the table without the header copy lets the file open but breaks text placement.

## 7.8 Fonts

Glyph shapes are not in the board file. Allegro draws every text with one stroke font, scaled by the text block. The table of that font in `src/boards/allegro/glyphs.ts` was measured from the Gerber films the fixture boards ship with: a film plots each text as straight draws of a round aperture, and the board file states where each text is and how it is set.

### 7.8.1 The lattice

- A character is drawn in a cell one character width wide and one character height tall, its origin at the left end of the baseline.
- Every stroke is a straight segment between points of a lattice of sixtieths: x from 0 to 60 sixtieths of the character width, y from −20 to 60 sixtieths of the character height. 17 characters reach below the baseline, to −20 at most: `g p q y`, `, ; _ ( )` and others. No stroke is an arc: a round letter is a polygon.
- One character, the apostrophe, has points on half steps (32.5 and 52.5); it was measured on one text, of height 3.81 mm.
- The table holds 81 characters and 711 strokes. The most strokes in one character is 27 (`8`); a space has none.

### 7.8.2 Placement

- Character `i` of a string (from 0) has its cell origin `i × (width + spacing)` along the baseline.
- The string is `n × width + (n − 1) × spacing` long. It starts at the anchor when left-aligned, is centred on it, or ends at it when right-aligned (§7.3).
- A mirrored text is the same strokes with x negated about the anchor, so it runs to the left and reads from the other side.
- The rotation turns the text about the anchor, counterclockwise.
- Every stroke of a text has the photo width of its text block (§7.7.2).

### 7.8.3 Evidence

Every text that lies on a layer a film draws is compared with the film, stroke by stroke: each line the table gives, placed by the rule above, must be a line the film's file draws, both ends within 2 µm and of the same width. `test/integration/board-render.test.ts` does this on every run, for texts on the board and off it, in copper and on drawing layers.

| Board | Allegro | Text-on-film pairs | Lines expected | Lines not on the film |
| --- | --- | --- | --- | --- |
| `BeagleBone-Black` | 17.2 | 817 | 94,099 | 0 |
| `BeagleBoard-xM` | 16.4 | 1,178 | 63,014 | 0 |
| `CutiePi` | 16.6 | 515 | 29,808 | 0 |
| `LAUNCHXL-CC1310` | 16.6 | 316 | 15,034 | 0 |
| CC13xx evaluation module | 16.6 | 84 | 4,966 | 0 |

- 2,910 pairs on 42 films, 206,921 lines, none missing. Within 1 µm, 131 of them on three films are not found: a film states its coordinates to its own last digit. One more text on a film holds `[` and `]` and is not drawn.
- The films show 83 characters in 2,756 texts, a text on several films counted once: 44 on all five boards, 73 on two or more. Eight are on one board only: `?`, `=` (`BeagleBone-Black`), `q`, `z` (`CutiePi`), `<`, `>`, `;` (`LAUNCHXL-CC1310`) and `'` (`BeagleBoard-xM`).
- The same glyphs serve 16.4, 16.6 and 17.2: no character has a second form on another board or release.
- The same test draws every text from these strokes and compares the picture with the film (§24.8).

**Open:**

- 14 printable ASCII characters have no strokes in the table. Twelve are on no film: `!`, `"`, `$`, `@`, `\`, `^`, `` ` ``, `j`, `{`, `|`, `}`, `~`. Two, `[` and `]`, are on one film in one text of height 1.27 mm, too small to measure them. A text holding any of them is stated without strokes. On the 12 fixture boards that is 209 of 58,203 texts: `@` in 203 (49 on the evaluation module, 147 on `LAUNCHXL-CC1310`, 1 on `reServer Industrial J401`, 6 on `dune-gps-interface-board`), `[` and `]` in 6 (1 on `CutiePi`, 5 on `dune-gps-interface-board`).
- Characters above `0x7E`: none is in a text of a fixture board.
- The glyphs of 17.4 and later releases are not checked: no fixture board of those releases ships films.
- Whether a text can select another font. Byte `+0x15` of the text record, beside the text block number, is 0 in every text and its meaning is not known (§5b.19).
- An attachment named `afcFontCacheAttachmentName` (§16) may be present in g14.09, g14.14 and g15.00 files and is always present in g16.01 files; g14.04 files do not have it. Its contents: **Unknown.**

## 7.9 Text extent and the sector index

- Allegro files a `0x31` into every sector cell its rendered glyphs touch, up to hundreds of cells for one string. The record holds only the origin, so the extent cannot be derived from the records.
- To move text without breaking the index, carry the old extent from the sector table (§17) and move it with the text.

## 7.10 Moving and flipping text

What Allegro writes:

| Change | Rule |
| --- | --- |
| Move or rotate | the anchor goes through the part's motion; angle += delta; octant recomputed |
| Flip | mirror byte `0 ↔ 3` (g14.14 and later); angle and octant negated like the placement (§6.12) |
| Flip | the `0x30` and the `0x31` both take the twin subclass (for example `13/251 ↔ 13/253`) |
| Any move | the `0x31` position follows the `0x30` anchor |

## 7.11 Glyph text in `0x0C` FIGURE

Drill-legend figures with code 0 draw one character (`+0x18`), centred, height = figure height, width ratio = width / height (§6.14).

## 7.12 Unknowns

- **Unknown:** the g13.00–g13.15 `0x30` layout (owner and text-line pointer collide) and every g≤12 layout.
- **Unknown:** bit 0 of the mirror byte from g14.14 on; byte `+0x15`; vertical justification; the rotation pivot.
- **Unknown:** `0x30` `+0x3C` at g16.01 (0 or a `0x3E` key); bit 8 and the other upper bits of the octant word.
- **Unknown:** text-block row word 0, the rare values in words `+0x18`/`+0x1C` of 68-byte rows, and the meaning of word `+0x14` (line spacing is unconfirmed).
- **Unknown:** the code page of bytes above `0x7E`; glyph outlines; the font-cache attachment.

---

# 8. Shapes

`0x28` SHAPE, `0x34` VOID, `0x20` PATCH SET, and the records that make a shape dynamic, connected, owned and filled.

## Points that are easy to misread

1. Classes 5, 6, 12, 15, 18 and 19–24 share the ETCH layer list, but sharing the list does not make a shape copper. Only class 6 (ETCH) and class 20 (ANTI ETCH) shapes are copper. Class 21 (BOUNDARY) shapes are the user-drawn outlines of dynamic shapes: every dynamic-shape descriptor names a class-21 shape, and its copper is a separate set of class-6 fills. Class 22 (CONSTRAINT REGION) shapes are unfilled region outlines (flags always 0). Their subclass indexes the copper list, but they hold no copper.
2. Class 10 is PACKAGE KEEPIN and class 14 ROUTE KEEPIN (§9). A board has at most one class-14 shape (the route keep-in) and at most one class-10 shape (the package keep-in).
3. Byte 2 is the class and byte 3 the subclass for `0x28`, `0x34` and `0x20`. A void and a patch set carry the same class and subclass as their shape.

## 8.1 Records involved

| Record | Role | Size, g13.00–g13.15† | Size, g14.04 | Size, g14.09 to g16.01 |
| --- | --- | --- | --- | --- |
| `0x28` SHAPE | the area: flags, ring, voids, hatch, links, box | 68 | 76 | 76 |
| `0x15`/`0x16`/`0x17`, `0x01` | ring edges (§6) | 40 / 80 | 44 / 84 | 44 / 84 |
| `0x34` VOID | one hole and its ring | 32 | 36 | 36 |
| `0x20` PATCH SET | one hatch direction and its lines | 40 | 40 | 80 |
| `0x2C` GROUP kind `0x0C` | dynamic-shape descriptor (§5b.15) | 36 | 44 | 44 |
| `0x37` DATABASE LIST | member arena of a descriptor (§5b) | 428 | 428 | variable |
| `0x26` RELATION | links a fill or net back to a descriptor (§5b) | 20 | 24 | 28 |
| `0x21` subtype `0x17` | dynamic-fill parameters (§8.8) | Unknown | 116 | 116 |
| `0x09` CONNECTION | states that a shape touches a pad, via or other copper (§12) | 44 | 48 | 52 |

Sizes in bytes. † Not verified against real files.

## 8.2 `0x28` SHAPE layout

| Field | g13.00–g13.15† | g14.04 to g16.01 | Type | Meaning |
| --- | --- | --- | --- | --- |
| Class, subclass | `+0x02`, `+0x03` | same | u8 | layer |
| Key | `+0x04` | `+0x04` (w1) | u32 | |
| Next | `+0x08` | `+0x08` (w2) | u32 key | the link of the container the shape sits in (below) |
| Owner | `+0x0C` | `+0x0C` (w3) | u32 key | a `0x04` branch (copper pour), `0x2D` or `0x2B` (component shapes), or a header-list sentinel (listed shapes) |
| Display word | Unknown | `+0x10` (w4) | u32 | §4.10 (usually 0; otherwise `0x20`, sometimes with bits 16–23) |
| Shape flags | `+0x28` (w10) | `+0x14` (w5) | u32 | §8.3 |
| Via-structure chain | Unknown | `+0x18` (w6), `+0x1C` (w7) | u32 key | next object of a via-structure instance's chain and the owning `0x2D` (§11.5, §12.13); almost always 0 |
| Connection head | `+0x18` | `+0x20` (w8) | u32 key | first `0x09` CONNECTION or `0x05` CONNECT LINE touching the shape, or 0 (§8.13) |
| First void | `+0x1C` | `+0x24` (w9) | u32 key | → `0x34` chain, or 0 (§8.5) |
| First ring element | `+0x20` | `+0x28` (w10) | u32 key | → `0x15`/`0x16`/`0x17`/`0x01` (§8.4) |
| First patch set | Unknown | `+0x2C` (w11) | u32 key | → `0x20` chain, or 0 (§8.6) |
| Attribute chain | Unknown | `+0x30` (w12) | u32 key | → `0x03` attributes, a `0x30` label text (rare), or 0 |
| Relation | Unknown | `+0x34` (w13) | u32 key | → `0x26` RELATION, a `0x2C` kind-`0x0C` descriptor, or 0 |
| Auxiliary word | Unknown | `+0x38` (w14) | u32 | §4.10 |
| Box | `+0x34`..`+0x43` | `+0x3C`..`+0x4B` (w15–w18) | 4 × i32, board units | `xmin, ymin, xmax, ymax` (below) |

† Not verified against real files.

- **The flags of a g13 shape are at `+0x28`.** On the four 16.x fixture boards (`BeagleBoard-xM`, `CutiePi`, and the two `LAUNCHXL-CC1310` boards: one g13.0C, three g13.15) all 6,124 shapes carry one of the values of §8.3 there: `0x1` on 3,278, `0x1001` on 1,839, `0x0` on 642, `0x101` on 324, `0x3001` on 41. The word at `+0x14` is 0 on 6,095 of them and a record key on the other 29, so it is not the flags.
- **`next` depends on the container.** On a copper pour it threads the branch's member list (members can be `0x28`, `0x05`, `0x32`, `0x33`, `0x2E`). On a listed shape it is the header-list link. On a component shape it is the owner's chain, which mixes `0x28`, `0x0E` and `0x24`.
- **The box** is the extent of the ring (segment endpoints and arc sweeps), almost always exact. A stroked outline's box adds half the stroke width. The box is sometimes all zero: mostly on shapes of symbol definitions (owned by a `0x2B`), and on a few board-level drawing shapes. A board-spanning pour's box says nothing about where its copper is; only the ring is geometry.
- Zero is legal in all link fields. Copying a shape without clearing its `+0x30` and `+0x34` links makes DBDoctor report `SPMHA1-62 Illegal parent identifier` against RELATION or ATTRIBUTE, and `POINTER TO RELATION INVALID`.

## 8.3 Shape flags `+0x14`

| Bit | Mask | Meaning |
| --- | --- | --- |
| 0 | `0x0001` | filled: the area is solid. |
| 1 | `0x0002` | not solid: an outline drawn with a uniform stroke, or a hatched area. Every shape with a patch set has bit 1 except some class-26 and class-1 shapes. |
| 8 | `0x0100` | dynamic: the boundary of a dynamic shape, or one of its generated fills (§8.7) |
| 9 | `0x0200` | Known value: `0x3201`, on rare class-6 fillets (g16.01); meaning unknown |
| 10 | `0x0400` | Only on dynamic boundaries. Known values: `0x501`, `0xD01`, `0xD02`, `0x1C01`; meaning unknown |
| 11 | `0x0800` | Only on dynamic boundaries. Known values: `0x901`, `0xD01`, `0xD02`, `0x1C01`; meaning unknown |
| 12 | `0x1000` | on class 6: **teardrop fillet** (§8.14). Also on some dynamic boundaries (`0x1001`) |
| 13 | `0x2000` | Only with bit 12, on some class-6 fillets. Known values: `0x3001`, `0x3201`; meaning unknown |
| 14 | `0x4000` | Rare, on class-15 shapes (g14.09). Known value: `0x4001`; meaning unknown |
| 16–20 | | Rare, on class-9 shapes (g14.09); the upper half holds a small counter. Known values: `0x10001` … `0x140001`; meaning unknown |

No other bits are known to be used.

Known values:

| Value | Where |
| --- | --- |
| `0x0` | unfilled outlines: every class-22 shape, many class-1, 4, 9, 26 and 7 shapes |
| `0x1` | solid static shapes on any class |
| `0x2` | stroked or hatched static shapes (classes 9, 7, 6, 4, 1, 26, 2) |
| `0x100` | rare, on class-21 shapes (g14.09) |
| `0x101` | solid dynamic boundary (class 21); generated fill (class 6, or class 24 without a net); a few class-23 and class-6 shapes outside any descriptor |
| `0x102` | hatched dynamic boundary (class 21); its hatched generated fills (class 6) |
| `0x501`, `0x901`, `0xD01`, `0xD02`, `0x1C01` | dynamic boundaries |
| `0x1001` | teardrop fillets (class 6); some dynamic boundaries |
| `0x3001`, `0x3201` | teardrop fillets (class 6) |
| `0x4001`, `0x10001`–`0x140001` | see the bit table |

**Unknown:** any "out of date" or "needs smoothing" flag. Generated fills only ever carry `0x101` or `0x102`; the boundary-only bits 10–12 are the only candidates.

## 8.4 The outline ring

- A shape owns one closed ring of `0x15`/`0x16`/`0x17`/`0x01` (§6.7). Every element names the shape at `+0x0C`; the last element's `next` is the shape. The ring is closed (last end = first start) and continuous.
- **Width.** Ring elements of a filled shape have width 0: a polygon edge is not a stroked line. DBDoctor rejects a stroked ring on a filled symbol shape with `SPMHDB-29: Shape segment not zero width`. Rings of shapes with bit 1 may carry one uniform width.
- Each element's type must match its direction (§6.5).
- The ring head must not name a removed element (`SPMHA1-62`).

Winding (Y up, §6.2):

| Ring | Sense |
| --- | --- |
| Generated fill (§8.7) | clockwise, almost always |
| Void of a generated fill | clockwise |
| Void of a dynamic boundary | clockwise, almost always |
| Any void | usually clockwise |
| Circular void | one full-circle arc, clockwise |
| Dynamic boundary | either sense |
| Other shapes, including outlines and keep-ins | either sense: no rule |

## 8.5 `0x34` VOID

| Field | g13.00–g13.15† | g14.04 to g16.01 | Meaning |
| --- | --- | --- | --- |
| Class, subclass | `+0x02`, `+0x03` | same | always the owning shape's |
| Key | `+0x04` | `+0x04` (w1) | |
| Next | `+0x08` | `+0x08` (w2) | next void of the same shape; the last names the shape |
| Owner | `+0x0C` | `+0x0C` (w3) | the owning `0x28` (always) |
| Display word | Unknown | `+0x10` (w4) | 0 or `0x20` only (§4.10) |
| Auxiliary word | – | `+0x14` (w5) | §4.10 |
| First ring element | `+0x14` | `+0x18` (w6) | → the void ring |
| Attribute chain | Unknown | `+0x1C` (w7) | → `0x03`, or 0 |
| (zero) | Unknown | `+0x20` (w8) | always 0 |

† Not verified against real files.

- Every void is reached from its shape's `+0x24` chain; none is an orphan.
- A void stores **no** bounding box: no group of four words equals its ring's extent.
- Voids sit on generated fills (most of them), on ordinary shapes and on dynamic boundaries. Void rings almost always have width 0.
- DBDoctor's void walker expects only `0x34` members and treats a `0x28` as the end of the list.

## 8.6 `0x20` PATCH SET (hatch)

One patch set is one family of parallel hatch lines. A crosshatch has two (typically at 45000 and 135000 millidegrees).

| Field | g14.04 (40 bytes) | g14.09 to g16.01 (80 bytes) | Type | Meaning |
| --- | --- | --- | --- | --- |
| Class, subclass | `+0x02`, `+0x03` | same | u8 | the shape's layer |
| Key | `+0x04` | `+0x04` (w1) | u32 | |
| Next | `+0x08` | `+0x08` (w2) | u32 key | next patch set; the last names the owning `0x28` |
| First hatch line | `+0x0C` | `+0x0C` (w3) | u32 key | → chain of segments/arcs that ends on this patch set; 0 when there are no lines |
| Line width | `+0x10` | `+0x10` (w4) | i32, board units | hatch stroke width |
| Spacing | `+0x14` | `+0x14` (w5) | i32, board units | line pitch |
| x, y | `+0x18`, `+0x1C` | `+0x18` (w6), `+0x1C` (w7) | i32, board units | often 0. **Unconfirmed:** hatch origin. When non-zero, usually equal to `0x21`/`0x17` `+0x6C`/`+0x70` (§8.8) |
| Octant | `+0x20` | `+0x20` (w8) | octant word: low 4 bits; bits 8–31 always 0 | §6.10 |
| Angle | `+0x24` | `+0x24` (w9) | i32 millidegrees | hatch direction |
| (zero) | – | `+0x28`..`+0x4F` (w10–w19) | | always 0 |

The g13.00–g13.15† layout: **Unknown** (40 bytes).

† Not verified against real files.

- A patch set has **no owner field**. Its shape is the record its chain ends on; the shape's `+0x2C` heads the chain.
- Hatch lines are ordinary segments and arcs with their own width; they need not touch each other.
- Angles are usually 45000 and 135000; free angles also occur.
- Patch sets occur on classes 1, 2, 4, 6, 7, 9, 21 and 26.

## 8.7 Static and dynamic shapes

| Kind | Records | Class | Flags |
| --- | --- | --- | --- |
| Static copper | `0x28` + ring (+ voids) | 6 | `0x1` |
| Teardrop fillet | `0x28` + 5-element ring, owned by a branch | 6 | `0x1001`, `0x3001` |
| Stroked or hatched static shape | `0x28` + ring (+ patch sets) | 6 and others | `0x2` |
| Dynamic boundary (the user's outline) | `0x28` + ring + voids + descriptor | 21 | `0x101` solid, `0x102` hatched, plus bits 10–12 |
| Generated fill (the copper) | `0x28` + ring + voids (+ patch sets) | 6 (24 when the shape has no net) | `0x101` solid, `0x102` hatched |

### 8.7.1 Dynamic-shape wiring

| From | Field | To |
| --- | --- | --- |
| Boundary `0x28` (class 21) | `+0x34` | its descriptor `0x2C` (g14.09 and later: almost always; g14.04: usually, otherwise a `0x26`) |
| Boundary | `+0x24` | its voids |
| Descriptor `0x2C` | `+0x02` | kind `0x0C` |
| Descriptor | `+0x08`, `+0x0C` | the boundary (both) |
| Descriptor | `+0x1C` | the member arena `0x37` |
| Arena `0x37` | `+0x08` | the descriptor |
| Arena | `+0x10`, `+0x14` | capacity, count |
| Arena | `+0x20 + 4·i` | members. g14.09 and later: the `0x1B` net first, then the generated fills; slots may be 0. g14.04: fills only, no net. |
| Generated fill `0x28` | `+0x34` | a `0x26` RELATION whose `+0x10` is the descriptor (always) |
| `0x26` relation | `+0x08`, `+0x0C`, `+0x10` | next, owner (net or fill), descriptor |

- A descriptor may own two or more fills, up to several hundred. **Unconfirmed:** each fill is one island of copper.
- Allegro regenerates fills from the boundary, its voids and the `0x21`/`0x17` parameters. Clearances and thermal reliefs appear only after Allegro's own regeneration. How thermal reliefs are stored inside a fill: **Unknown**; fills carry `0x34` voids and complex rings, and no other record type is involved.
- Boundary shapes and void parents are not in the sector index; their ring elements are. Generated filled shapes are indexed.

## 8.8 Dynamic-fill parameters: `0x21` subtype `0x17`

One record per board (sometimes absent), 116 bytes, byte `+0x02` = `0x17`, byte `+0x03` = 1. Lengths are in board units.

| Offset | Field | Known values |
| --- | --- | --- |
| `+0x04` | record length (§5b) | 116 |
| `+0x08` | id | |
| `+0x0C` | Known values: 0, `0x100`, `0x200`, `0x1000000`; meaning unknown | |
| `+0x10` | pin thermal connection | three bytes: byte 0 ∈ {`0x01`, `0x02`, `0x10`, `0x11`, `0x12`}, byte 1 ∈ {1, 2, 4}, byte 2 ∈ {1, 3, 4}; often `0x040201`. **Unconfirmed:** byte 0 = connection style (1 orthogonal, 2 full contact), bytes 1 and 2 = minimum and maximum spokes. |
| `+0x14` | length | 0, 2, 10, 50, 500, 5000; meaning unknown |
| `+0x18` | SMD pin thermal connection | as `+0x10` |
| `+0x1C` | length | as `+0x14` |
| `+0x20` | via connection | as `+0x10`; usually `0x040202` |
| `+0x24` | length | as `+0x14` |
| `+0x28` | length | usually 0, else 500–2000; meaning unknown |
| `+0x2C` | island-suppression size | often 6350 (25 mil at mm / 10000) |
| `+0x30` | line oversize | usually 0; also 50, 5000, 2 |
| `+0x34`, `+0x38` | lengths | as `+0x14` |
| `+0x3C` | (zero) | always 0 |
| `+0x40` | minimum aperture | often 1016 (4 mil); at least 3 units |
| `+0x44` | Known value: always 3; meaning unknown | |
| `+0x48` | length | often 1270 (5 mil); meaning unknown |
| `+0x4C`, `+0x50` | lengths, first direction | often 1270, 1270 |
| `+0x54`, `+0x58` | octant word (octant in bits 0–3, bits 4–7 always 0, bits 8–31 sometimes unrelated data) and angle (millidegrees), first direction; the octant rule holds | 0 / 0, 1 / 45000, 9 / free angle |
| `+0x5C`, `+0x60` | lengths, second direction | as `+0x4C`, `+0x50` |
| `+0x64`, `+0x68` | octant word and angle, second direction | 2 / 90000, 3 / 135000, 9 / free |
| `+0x6C`, `+0x70` | signed coordinate-like values; usually equal to the x, y of every `0x20` patch set when those are non-zero | |

- Allegro's own getters read `+0x40` as minimum aperture, `+0x30` as line oversize and `+0x2C` as island size.
- **Unconfirmed:** the two groups `+0x4C`–`+0x58` and `+0x5C`–`+0x68` are the default crosshatch [width, spacing, octant, angle] for two directions, matching the `0x20` fields; `+0x6C`/`+0x70` are the hatch origin.

## 8.9 Plane layers and polarity

Whether copper on a layer is drawn positive or negative, and which layers are planes, is stored with the layer, not with the shape (§9).

## 8.10 Classes that carry shapes

Classes that carry `0x28` shapes. Names are from §9.

| Class | Name | Treatment |
| --- | --- | --- |
| 9 | PACKAGE GEOMETRY | component areas: masks, bounds, bodies; `PLACE_BOUND`/`DFA_BOUND` shapes |
| 6 | ETCH | copper; subclass indexes the copper list |
| 8 | ANALYSIS | analysis areas (§9.5) |
| 1 | BOARD GEOMETRY | board outline, cutouts, soldermask and other board areas |
| 15 | ROUTE KEEPOUT | keep-out area |
| 21 | BOUNDARY | dynamic-shape boundaries; not copper |
| 4 | DRAWING FORMAT | drawing areas |
| 7 | MANUFACTURING | |
| 26 | RIGID_FLEX (§9) | rigid-flex zone outlines; a `0x2C` kind `0x29` groups them (§5b.15) |
| 11 | PACKAGE KEEPOUT | keep-out area |
| 22 | CONSTRAINT REGION | unfilled region outlines; not copper |
| 19 | VIA KEEPOUT | keep-out area |
| 27, 25, 14, 24, 23, 10, 2, 20, 17, 13 | §9 | rare. 14 and 10: at most one route keep-in and one package keep-in per board; 20 (ANTI ETCH): copper list |

Subclasses named `*SOLDERMASK*`, `*SELECTIVE_PLATING*` or `*SURFACE_FINISHES*` hold coverage areas.

## 8.11 Which net a shape belongs to

1. A copper pour's `+0x0C` names its `0x04` branch, and the branch threads its members through `next` (§12).
2. A generated fill takes the net of its descriptor's arena (§8.7.1).
3. A void takes the net of its shape; a patch set takes the net of its shape.

The layer is always the shape's own class and subclass.

## 8.12 Ownership

| Where a shape hangs | Frame | Notes |
| --- | --- | --- |
| `0x2B` symbol-definition chains | package-local | template geometry; the box may be zero |
| `0x2D` placement chains | board-absolute | component masks, bounds, bodies, keep-outs |
| header lists `SHAPES` and `RECTS_AND_SHAPES` (§2) | board | drawing, outline, soldermask and keep-out areas |
| a `0x04` branch only | board | copper pours: on no header list |

- Every component chain ends on its owner's key. The component graph and the header lists are disjoint: no record is on both.

## 8.13 Connectivity

- `+0x20` heads the shape's connection list: the first `0x09` CONNECTION or `0x05` CONNECT LINE that touches it, never another type. A connection sits on two chains at once, one per end (§12).
- **Overlap is not connection.** A pour on top of vias is still unconnected for Allegro (`SPMHUT-17`) until a `0x09` per via exists. A pour that joins two pads must merge their branches.
- DBDoctor tests geometry with point-in-ring on the ring, not on the box: a via is a point, a pour's partner is tested by its centre.
- DBDoctor also validates a shape-connection list that it builds at load from the `0x09` records naming the shape. How that list relates to `+0x20`: **Unknown.**

## 8.14 Teardrops

- A teardrop fillet is a class-6 `0x28` with bit `0x1000` (§8.3): a ring of 5 elements (rarely 4), owned by a `0x04` branch, with a connection head, typically under 2.5 mm across.
- Each fillet heads one connection. Delete a fillet together with its ring elements and that connection; deleting a shape or its ring alone breaks the hierarchy.

## 8.15 Unknowns

- **Unknown:** every g≤12 layout; the g13.00–g13.15 positions of the patch-set head, attribute chain and relation of `0x28`, the `0x20` layout, and `0x28` `+0x10`.
- **Unknown:** shape-flag bits 9, 10, 11, 13, 14 and the upper-half counter; any out-of-date flag.
- **Unknown:** the display word and the auxiliary word of `0x28` (§4.10).
- **Unknown:** how thermal reliefs and removed islands are stored; whether each fill of a descriptor is one island.
- **Unknown:** `0x21`/`0x17` fields `+0x0C`, `+0x14`/`+0x1C`/`+0x24`/`+0x34`/`+0x38`, `+0x28`, `+0x44`, `+0x48`, `+0x6C`/`+0x70`, and the exact meaning of the thermal bytes.
- **Unknown:** how DBDoctor's load-time shape-connection list relates to `+0x20`.

---

# 9. Layers

## Points that are easy to misread

- The class table starts at `0x428`. Each pair is `[built-in subclass count][0x2A key]`. Read from `0x42C`, each pair appears as `[0x2A key][next class's count]` (§2.6, 9.2).
- The first word of every layer entry is the name id. The second word is a flag word only in the ETCH list; in other lists it is mostly 0 and otherwise holds stale values. The third word is 0 in the ETCH list but encodes a layer copy in the lists of classes 2, 3, 13, 16, 17 and 25 (9.6).
- Entries before g13.10 are 36 bytes long; their fields are **Unknown.**†
- `0x8000` marks a signal conductor. A plane carries `0x0100` instead. The first conductor adds `0x80000` (TOP), the last `0x100000` (BOTTOM). Seven more bits occur (9.6).
- Classes 5, 6, 12, 15, 18 and 19–24 share the ETCH list.
- Class is in byte 2 and subclass in byte 3 on the layered record types listed in 9.1. On `0x32`, `0x33`, `0x2E`, `0x2D` and some others those bytes mean something else.
- User subclasses index the list from 0. Fixed subclasses are only the top *n* codes ending at `0xFD`, where *n* is the class's built-in count (9.4).
- Class 10 is PACKAGE KEEPIN and 14 ROUTE KEEPIN. 0 is unused, 8 is ANALYSIS, 20 ANTI ETCH, 21 BOUNDARY, 22 CONSTRAINT REGION. The names of 23, 24, 25 and 27 are **Unknown**: two candidate name sets exist and neither is confirmed (9.3).

† Not verified against real files.

---

## 9.1 Classes and subclasses

Every piece of layered geometry names a **class** (what kind of drawing it is) and a **subclass** (which layer of that class). A class/subclass pair is what Allegro shows as a layer.

| Byte | Field |
| --- | --- |
| `+0x02` | class, 0–27 |
| `+0x03` | subclass, 0–`0xFD` |

These bytes are class and subclass on the following record types: `0x05`, `0x09`, `0x0A`, `0x0C`, `0x0E`, `0x14`, `0x20`, `0x24`, `0x28`, `0x30`, `0x31`, `0x34`, `0x3A`.

They are **not** class and subclass on:

| Type | Byte `+0x02` | Byte `+0x03` |
| --- | --- | --- |
| `0x32` pin | always 12 (PIN) | flags: 0x00 or 0x80 (§12) |
| `0x33` via | always 18 (VIA CLASS) | flags: bits 0x01, 0x10, 0x20, 0x40, 0x80 (§12) |
| `0x2E` T-junction | 6 (ETCH) with byte 3 = conductor index, or 0 with byte 3 = 0 or 3 | |
| `0x2B`, `0x2C`, `0x2D`, `0x11`, `0x23` | a kind or flag byte (§5a, §5b) | |

The conductor layer of a pin or via comes from its padstack span (§10.5).

## 9.2 The class table in the header

The class table holds, for each class, the number of built-in subclasses and the key of the class's `0x2A` subclass list. Layout: §2.6.

| Offset | Type | Field |
| --- | --- | --- |
| `0x428 + 8·c` | u32 | built-in subclass count of class `c` |
| `0x42C + 8·c` | u32 | key of the class's `0x2A` list, 0 if the class has none |

- 28 classes, 0–27. The words for classes 28–31 are 0.
- Classes 5, 6, 12, 15, 18, 19, 20, 21, 22, 23 and 24 hold the same key: they share the conductor list ("ETCH list"). No other classes share a key.
- Classes 0, 10, 11 and 14 normally have no list. Class 1 and the eleven ETCH classes always have one.
- The built-in counts follow the Allegro release that wrote the file, not the layout family:

| Class | Count | Exceptions |
| --- | --- | --- |
| 0 | 0 | |
| 1 | 21 | 19 in g14.00 |
| 2, 3 | 8 | |
| 4 | 6 | |
| 5 | 9 | 8 in g14.00 |
| 6 | 3 | 1 in g14.00 |
| 7 | 14 | |
| 8 | 6 | |
| 9 | 19 | 18 in g14.00 and in g14.04 files with magic `0x001404xx` or `0x001406xx` |
| 10 | 1 | |
| 11 | 3 | |
| 12 | 6 | 8 in some g16.01 files |
| 13 | 8 | |
| 14 | 1 | |
| 15 | 4 | 1 in g14.00 and the older g14.04 files |
| 16, 17 | 8 | |
| 18 | 6 | 8 in the same g16.01 files |
| 19 | 4 | 1 in g14.00 and the older g14.04 files |
| 20 | 1 | |
| 21 | 2 | 1 in g14.00 |
| 22 | 4 | |
| 23 | 6 | |
| 24 | 0 | |
| 25 | 6 | 5 in g14.00 |
| 26 | 12 | 0 in g14.00 |
| 27 | 20 | 0 in g14.00 |

Read the counts from the file. Never hard-code them.

## 9.3 Class codes

"Fixed codes" are the codes the class's built-ins occupy with the usual counts. "Records" lists the record types that occur on the class.

| Code | Name | Built-ins | Fixed codes | ETCH list | Records |
| --- | --- | --- | --- | --- | --- |
| 0 | (none) | 0 | – | no | none |
| 1 | BOARD GEOMETRY | 21 | `0xE9`–`0xFD` | no | `0x0C 0x0E 0x14 0x20 0x24 0x28 0x30 0x31 0x34 0x3A` |
| 2 | COMPONENT VALUE | 8 | `0xF6`–`0xFD` | no | `0x14 0x20 0x28 0x30 0x31` |
| 3 | DEVICE TYPE | 8 | `0xF6`–`0xFD` | no | `0x30 0x31 0x3A` |
| 4 | DRAWING FORMAT | 6 | `0xF8`–`0xFD` | no | `0x0C 0x0E 0x14 0x20 0x24 0x28 0x30 0x31 0x34 0x3A` |
| 5 | DRC ERROR CLASS | 9 | `0xF5`–`0xFD` | yes | `0x0A` (§15.3), `0x14`, `0x3A` |
| 6 | ETCH | 3 | `0xFB`–`0xFD` | yes (the list) | `0x05 0x09 0x0E 0x14 0x20 0x28 0x30 0x31 0x34 0x3A` |
| 7 | MANUFACTURING | 14 | `0xF0`–`0xFD` | no | `0x0C 0x0E 0x14 0x20 0x24 0x28 0x30 0x31 0x34 0x3A` |
| 8 | ANALYSIS | 6 | `0xF8`–`0xFD` | no | `0x0E 0x14 0x24 0x28 0x30 0x31 0x34 0x3A` |
| 9 | PACKAGE GEOMETRY | 19 | `0xEB`–`0xFD` | no | `0x0E 0x14 0x20 0x24 0x28 0x30 0x31 0x34 0x3A` |
| 10 | PACKAGE_KEEPIN | 1 | `0xFD` | no | `0x24 0x28 0x3A` |
| 11 | PACKAGE KEEPOUT | 3 | `0xFB`–`0xFD` | no | `0x0E 0x28 0x30 0x31 0x34 0x3A` |
| 12 | PIN | 6 | `0xF8`–`0xFD` | yes | `0x32` (byte 3 not a subclass), `0x3A` |
| 13 | REF DES | 8 | `0xF6`–`0xFD` | no | `0x14 0x28 0x30 0x31 0x3A` |
| 14 | ROUTE_KEEPIN | 1 | `0xFD` | no | `0x24 0x28 0x3A` |
| 15 | ROUTE KEEPOUT | 4 | `0xFA`–`0xFD` | yes | `0x0E 0x28 0x34 0x3A` |
| 16 | TOLERANCE | 8 | `0xF6`–`0xFD` | no | `0x30 0x31` |
| 17 | USER PART NUMBER | 8 | `0xF6`–`0xFD` | no | `0x28 0x30 0x31` |
| 18 | VIA CLASS | 6 | `0xF8`–`0xFD` | yes | `0x33` (byte 3 not a subclass), `0x3A` |
| 19 | VIA KEEPOUT | 4 | `0xFA`–`0xFD` | yes | `0x0E 0x28 0x34 0x3A` |
| 20 | ANTI ETCH | 1 | `0xFD` | yes | `0x0E 0x14 0x28` |
| 21 | BOUNDARY | 2 | `0xFC`–`0xFD` | yes | `0x20 0x28 0x34 0x3A` |
| 22 | CONSTRAINT REGION | 4 | `0xFA`–`0xFD` | yes | `0x28 0x3A` |
| 23 | **Unknown** (set A: PLAN) | 6 | `0xF8`–`0xFD` | yes | `0x14 0x28 0x3A` |
| 24 | **Unknown** (set A: CAVITY) | 0 | – | yes | `0x28 0x34` |
| 25 | **Unknown** (set A: EMBEDDED_GEOMETRY) | 6 | `0xF8`–`0xFD` | no | `0x0E 0x14 0x24 0x28 0x30 0x31 0x3A` |
| 26 | RIGID_FLEX | 12 | `0xF2`–`0xFD` | no | `0x0E 0x14 0x20 0x28 0x30 0x31 0x34 0x3A` |
| 27 | **Unknown** (set A: SURFACE_FINISHES) | 20 | `0xEA`–`0xFD` | no | `0x0E 0x14 0x28 0x30 0x31 0x34 0x3A` |

**How a class name is spelled.** The file stores a class as its code; the name is Allegro's. Allegro writes a class of several words with spaces. Two kinds of file state the spelling: the header of each Gerber film Allegro plots (`G04 Layer: BOARD GEOMETRY/OUTLINE*`), and the extract file shipped with `BeagleBoard-xM` (`BeagleBoard_xM_RevC1_CCAM.CAD`), which names the class of every record. Over the fixture boards the films spell BOARD GEOMETRY (114 film layers), PIN (54), DRAWING FORMAT (45), VIA CLASS (39), ETCH (32), PACKAGE GEOMETRY (28), MANUFACTURING (20), REF DES (16), USER PART NUMBER (6), DRC ERROR CLASS (3) and DEVICE TYPE (1); the extract spells, beside those, COMPONENT VALUE, TOLERANCE, ROUTE KEEPOUT, PACKAGE KEEPOUT, VIA KEEPOUT, ANTI ETCH, BOUNDARY and CONSTRAINT REGION. Class 5 is DRC ERROR CLASS in the films. **Unconfirmed:** no film and no extract on hand spells class 8 (ANALYSIS), 10 (PACKAGE_KEEPIN), 14 (ROUTE_KEEPIN) or 26 (RIGID_FLEX); they keep these names until a file states them.

**Names of classes 23, 24, 25 and 27: Unknown.** Two name sets exist for them, and neither is confirmed. Other sections refer to these classes by number only.

| Class | Name set A (used above) | Name set B | Content |
| --- | --- | --- | --- |
| 22 | CONSTRAINT REGION | CONSTRAINTS_REGION | Same meaning. Only shapes, on ETCH layers or fixed `0xFB`/`0xFD`. |
| 23 | PLAN | CLASS_17 | Lines and shapes, almost all on fixed `0xFD`. |
| 24 | CAVITY | BOUNDARY | Shapes with voids on ETCH layers, no built-ins. Class 21 already carries the dynamic-shape boundary pattern (shapes with voids and `0x20` records on ETCH layers, beside the fills on class 6), so BOUNDARY for 24 is unlikely. |
| 25 | EMBEDDED_GEOMETRY | SURFACE_FINISHES | Package-style drawings on user subclasses only. Every user subclass of class 25 is a copy of a built-in code for one inner conductor layer (9.4), which fits embedded components. |
| 27 | SURFACE_FINISHES | SELECTIVE_PLATING | Shapes, lines and text on `0xEE`, `0xEF`, `0xF2`, `0xF4`, `0xF5`, `0xFA`–`0xFD`. The count 20 equals the 10 top/bottom finish pairs of set A. |

## 9.4 Subclass numbers

For a record of class `c` with subclass `s`, let `n` be the class's built-in count (9.2) and `L` the length of the class's `0x2A` list (9.6):

| Range | Meaning |
| --- | --- |
| `s < L` | user subclass: entry `s` of the list. For the ETCH classes, entry `s` is conductor `s`, with 0 = TOP. |
| `0xFE − n ≤ s ≤ 0xFD` | fixed (built-in) subclass. Names in 9.5. |
| anything else | a deleted subclass. Treat the record as stale. |

- Codes `0xFE` and `0xFF` never occur.
- Records that break the rule are rare. Typical cases are `0x3A` film entries that still name a deleted user subclass, and `0x09` records whose conductor index is past the end of the ETCH list.
- The class table, not a fixed threshold, separates user and fixed codes. A fixed threshold such as `0xEA` misreads class 1, whose built-ins start at `0xE9` (CUTOUT).

### Per-inner-layer copies

Some user subclasses are copies of a built-in code made for one inner conductor layer. Their list entry's third word says so (9.6):

```
third word = (k << 8) | code      k = conductor index (inner layer), code = a built-in code
```

| Class | Built-in codes copied |
| --- | --- |
| 2, 3, 13, 16, 17 | `0xF6`, `0xF7` |
| 25 | `0xF7`, `0xF8`, `0xFA`, `0xFB`, `0xFC`, `0xFD` |

The subclass name of such an entry usually contains the name of ETCH entry `k`. Otherwise the entry names a conductor index that no longer exists. What the copied codes are called: **Unknown.**

## 9.5 Fixed subclass names

Built-in subclass names are not stored in the file. These are Allegro's names.

### BOARD GEOMETRY (class 1)

| Code | Name | Code | Name | Code | Name |
| --- | --- | --- | --- | --- | --- |
| `0xE9` | CUTOUT | `0xF0` | SILKSCREEN_BOTTOM | `0xF7` | PLACE_GRID_BOTTOM |
| `0xEA` | DESIGN_OUTLINE | `0xF1` | SILKSCREEN_TOP | `0xF8` | PLACE_GRID_TOP |
| `0xEB` | WB_GUIDE_LINE | `0xF2` | SWITCH_AREA_BOTTOM | `0xF9` | DIMENSION |
| `0xEC` | OFF_GRID_AREA | `0xF3` | SWITCH_AREA_TOP | `0xFA` | TOOLING_CORNERS |
| `0xED` | SOLDERMASK_BOTTOM | `0xF4` | BOTH_ROOMS | `0xFB` | ASSEMBLY_NOTES |
| `0xEE` | SOLDERMASK_TOP | `0xF5` | BOTTOM_ROOM | `0xFC` | PLATING_BAR |
| `0xEF` | ASSEMBLY_DETAIL | `0xF6` | TOP_ROOM | `0xFD` | OUTLINE |

### COMPONENT VALUE, DEVICE TYPE, REF DES, TOLERANCE, USER PART NUMBER (classes 2, 3, 13, 16, 17)

| Code | Name |
| --- | --- |
| `0xF6`, `0xF7` | **Unknown.** Templates for the per-inner-layer copies (9.4). Never used by geometry directly. |
| `0xF8` | DISPLAY_BOTTOM |
| `0xF9` | DISPLAY_TOP |
| `0xFA` | SILKSCREEN_BOTTOM |
| `0xFB` | SILKSCREEN_TOP |
| `0xFC` | ASSEMBLY_BOTTOM |
| `0xFD` | ASSEMBLY_TOP |

### DRAWING FORMAT (class 4)

| Code | Name |
| --- | --- |
| `0xF8` | DRAWING_ORIGIN (always exactly one `0x0C` figure here, §15.2) |
| `0xF9` | REVISION_DATA |
| `0xFA` | REVISION_BLOCK |
| `0xFB` | TITLE_DATA |
| `0xFC` | TITLE_BLOCK |
| `0xFD` | OUTLINE |

### DRC ERROR CLASS, PACKAGE_KEEPIN, ROUTE_KEEPIN, ROUTE KEEPOUT, VIA KEEPOUT, ANTI ETCH (classes 5, 10, 14, 15, 19, 20)

| Code | Name |
|---|---|
| `0xFD` | ALL |

The other built-ins of classes 5, 15 and 19 have no known name. Codes in use: class 5 `0xF5`, `0xF6`, `0xF9`–`0xFC` (on DRC markers and films); class 15 `0xFB`. Names: **Unknown.**

### ETCH (class 6) and BOUNDARY (class 21)

Built-ins in use: class 6 `0xFB`, `0xFC`, `0xFD`; class 21 `0xFD`. Names: **Unknown.**

### MANUFACTURING (class 7)

| Code | Name | Code | Name |
| --- | --- | --- | --- |
| `0xF0` | XSECTION_CHART | `0xF7` | NCDRILL_FIGURE |
| `0xF1` | NO_PROBE_BOTTOM | `0xF8` | NCDRILL_LEGEND |
| `0xF2` | NO_PROBE_TOP | `0xF9` | NO_GLOSS_INTERNAL |
| `0xF3` | AUTOSILK_BOTTOM | `0xFA` | NO_GLOSS_BOTTOM |
| `0xF4` | AUTOSILK_TOP | `0xFB` | NO_GLOSS_TOP |
| `0xF5` | PROBE_BOTTOM | `0xFC` | NO_GLOSS_ALL |
| `0xF6` | PROBE_TOP | `0xFD` | PHOTOPLOT_OUTLINE |

### ANALYSIS (class 8)

| Code | Name |
| --- | --- |
| `0xF8` | PCB_TEMPERATURE |
| `0xF9` | HIGH_ISOCONTOUR |
| `0xFA` | MEDIUM3_ISOCONTOUR |
| `0xFB` | MEDIUM2_ISOCONTOUR |
| `0xFC` | MEDIUM1_ISOCONTOUR |
| `0xFD` | LOW_ISOCONTOUR |

### PACKAGE GEOMETRY (class 9)

| Code | Name | Code | Name |
| --- | --- | --- | --- |
| `0xEB` | MODEL_OUTLINE | `0xF5` | BODY_CENTER |
| `0xEC` | PASTEMASK_BOTTOM | `0xF6` | SILKSCREEN_BOTTOM |
| `0xED` | PASTEMASK_TOP | `0xF7` | SILKSCREEN_TOP |
| `0xEE` | DFA_BOUND_BOTTOM | `0xF8` | PAD_STACK_NAME |
| `0xEF` | DFA_BOUND_TOP | `0xF9` | PIN_NUMBER |
| `0xF0` | MODULES | `0xFA` | PLACE_BOUND_BOTTOM |
| `0xF1` | DISPLAY_BOTTOM | `0xFB` | PLACE_BOUND_TOP |
| `0xF2` | DISPLAY_TOP | `0xFC` | ASSEMBLY_BOTTOM |
| `0xF3` | SOLDERMASK_BOTTOM | `0xFD` | ASSEMBLY_TOP |
| `0xF4` | SOLDERMASK_TOP | | |

### PACKAGE KEEPOUT (class 11)

| Code | Name |
| --- | --- |
| `0xFB` | BOTTOM |
| `0xFC` | TOP |
| `0xFD` | ALL |

### PIN, VIA CLASS (classes 12, 18)

| Code | Name |
| --- | --- |
| `0xF8` | FILMMASKBOTTOM |
| `0xF9` | FILMMASKTOP |
| `0xFA` | PASTEMASK_BOTTOM |
| `0xFB` | PASTEMASK_TOP |
| `0xFC` | SOLDERMASK_BOTTOM |
| `0xFD` | SOLDERMASK_TOP |

g16.01 files with 8 built-ins in these classes add `0xF6` and `0xF7`. Names: **Unknown.**

### CONSTRAINT REGION (class 22)

| Code | Name |
| --- | --- |
| `0xFA` | INNER_PLANE_LAYERS |
| `0xFB` | INNER_SIGNAL_LAYERS |
| `0xFC` | OUTER_LAYERS |
| `0xFD` | ALL |

### Class 23 (name Unknown)

Built-in names if class 23 is PLAN (name set A). **Unconfirmed.**

| Code | Name |
| --- | --- |
| `0xF8` | DENSITY_VERY_LOW |
| `0xF9` | DENSITY_LOW |
| `0xFA` | DENSITY_MEDIUM |
| `0xFB` | DENSITY_HIGH |
| `0xFC` | DENSITY_VERY_HIGH |
| `0xFD` | ALL |

### RIGID_FLEX (class 26)

| Code | Name | Code | Name |
| --- | --- | --- | --- |
| `0xF2` | STIFFENER_METAL_BOTTOM | `0xF8` | COVERLAY_BOTTOM |
| `0xF3` | STIFFENER_METAL_TOP | `0xF9` | COVERLAY_TOP |
| `0xF4` | STIFFENER_BOTTOM | `0xFA` | TRANSITION_ZONE |
| `0xF5` | STIFFENER_TOP | `0xFB` | BEND_LINE |
| `0xF6` | EMI_SHIELD_BOTTOM | `0xFC` | BEND_AREA |
| `0xF7` | EMI_SHIELD_TOP | `0xFD` | ZONE_OUTLINE |

### Class 27 (name Unknown)

Built-in names if class 27 is SURFACE_FINISHES (name set A). **Unconfirmed.** The count of 20 built-ins fits these 10 top/bottom pairs.

| Code | Name | Code | Name |
| --- | --- | --- | --- |
| `0xEA` | SILVER_INK_BOTTOM | `0xF4` | OSP_BOTTOM |
| `0xEB` | SILVER_INK_TOP | `0xF5` | OSP_TOP |
| `0xEC` | CARBON_BOTTOM | `0xF6` | IMMERSION_SILVER_BOTTOM |
| `0xED` | CARBON_TOP | `0xF7` | IMMERSION_SILVER_TOP |
| `0xEE` | TIN_PLATE_BOTTOM | `0xF8` | IMMERSION_TIN_BOTTOM |
| `0xEF` | TIN_PLATE_TOP | `0xF9` | IMMERSION_TIN_TOP |
| `0xF0` | GOLD_SOFT_BOTTOM | `0xFA` | ENEPIG_BOTTOM |
| `0xF1` | GOLD_SOFT_TOP | `0xFB` | ENEPIG_TOP |
| `0xF2` | GOLD_HARD_BOTTOM | `0xFC` | ENIG_BOTTOM |
| `0xF3` | GOLD_HARD_TOP | `0xFD` | ENIG_TOP |

### Classes 24 and 25

Class 24 has no built-ins. The six built-ins of class 25 have no known names: **Unknown.**

## 9.6 `0x2A` SUBCLASS TABLE

One record per subclass list. It is reached only from the class table (9.2); it is on no header list.

### Record

| Field | g14.09–g16.01 | g13.10–g14.04 (g13.10, g13.15 †) | g13.00–g13.0C † |
| --- | --- | --- | --- |
| type `0x2A` | `+0x00` | `+0x00` | `+0x00` |
| u8, always 0 | `+0x01` | `+0x01` | `+0x01` |
| u16 entry count `n` | `+0x02` | `+0x02` | `+0x02` |
| u32 (see below) | `+0x04` (w1) | – | – |
| first entry | `+0x08` | `+0x04` | `+0x04` |
| entry size | 12 | 12 | 36 |
| key | last 4 bytes | last 4 bytes | last 4 bytes |
| record size, bytes | 12 + 12·n | 8 + 12·n | 8 + 36·n |

† Not verified against real files.

- The key sits in the **last** word, not at `+0x04`.
- Word `+0x04` (g14.09+): Known values: usually 0; otherwise non-zero numbers that repeat on several lists of one file; meaning unknown.
- The 36-byte entry of g13.00–g13.0C: **Unknown.**†

### Entry (g13.10 and later, 12 bytes)

| Entry offset | Type | Field |
| --- | --- | --- |
| `+0x00` | u32 | subclass name, string id (§3) |
| `+0x04` | u32 | ETCH list: flags (below). Other lists: unused (see note) |
| `+0x08` | u32 | ETCH list: 0. Classes 2, 3, 13, 16, 17, 25: per-inner-layer copy, `(k << 8) \| code` (9.4), or 0. Other classes: unused |

Note on unused words: in non-ETCH lists the second word is usually 0; otherwise it holds arbitrary 32-bit values with no bit pattern. Classes 1, 4, 7 and 9 may also carry such values in the third word, sometimes ASCII fragments. Treat them as stale memory, not data. One exception: class 8 lists often carry `0x8000` in the second word; meaning unknown.

### ETCH list

Entry `i` describes conductor `i`, from TOP (0) to BOTTOM (`n − 1`). The ETCH list is also the conductor order of the cross-section (9.8).

| Bit | Meaning |
| --- | --- |
| `0x00000100` | plane conductor (cross-section row type 3) |
| `0x00000200` | the layer suppresses unconnected pads (below). Inner layers only. |
| `0x00000400` | **Unknown.** Inner layers only. Set on every layer that has `0x200`; alone it suppresses no pad (below). |
| `0x00000800` | on a plane conductor (`0x100`): the plane is drawn in the negative (below). On a signal conductor (`0x8800`): **Unverified** |
| `0x00004000` | **Unknown.** Rare. The entry has neither `0x8000` nor `0x0100` and no conductor row in the cross-section. |
| `0x00008000` | signal conductor (cross-section row type 1) |
| `0x00080000` | first conductor (TOP); always set on the first entry |
| `0x00100000` | last conductor (BOTTOM); always set on the last entry |
| `0x00200000` | **Unknown** |
| `0x00400000` | **Unknown** |

**Negative planes (`0x800`).** A plane entry (`0x100`) with bit `0x800` is drawn in the negative: its shape is the plane's extent, and each hole through it takes its padstack's antipad, or its thermal where the plane is of its net. The Parallella board (`parallella_layout.brd`, whose IPC-2581 export is the fixture `parallella-RevB.xml`) has the bit on six layers, `L2_GND`, `L4_GND`, `L6_PWR`, `L7_PWR`, `L9_GND` and `L11_GND`, and the export states exactly those six layers as negative; the other six copper layers have neither. Of the antipad figures both files state for one padstack and layer, 102 of 102 agree in shape and size (12 of them ovals the export writes with the long side as width, as §10 notes). In the corpus, 45 boards have the bit on 106 layers. On 32 of them, revisions of one design, it is also set on a signal conductor (`0x8800`), a routed layer: what it means there is **Unverified**, and the reader reads that layer as positive.

**Suppressed unconnected pads (`0x200`).** On an inner layer with bit `0x200`, the pad of a pin or via is absent when the schema's test leaves it out (§24.2): the layer is not the first or last of its padstack, no track or shape of its net reaches it, and its padstack has `+0x21` = 0 (§10.3). The evidence is the voids Allegro cuts in a dynamic shape around the holes of other nets, which clear every pad the layer has by the shape-to-pin spacing and clear a hole with no pad by the hole spacing. Measured on 26 Allegro boards (the five Seeed carrier boards of the fixtures and 21 others), over each round void centred on a hole of another net, on inner layers, where the pad is at least 20 µm wider than the hole: of the pads the test leaves out, 67,920 of 67,920 via voids and 4,556 of 4,556 pin voids lie at one of the board's one to three hole clearances from the hole (for example `reServer J2032`: 102 µm on all 2,958), and 7,371 of them are smaller than the pad they would hold; of the pads it keeps, 10,989 of 10,989 via voids and 1,010 of 1,046 pin voids lie at the pad clearance from the pad, and none is smaller than the pad. Ten boards have `0x400` without `0x200` on their inner layers; on two of them that have shapes (11,387 voids), every pad is kept. No board has `0x200` without `0x400`, and no fixture board with Gerber films has either bit. **Unverified:** on a film: none of the 38 boards with the bits ships one.
| `0x00800000` | **Unknown.** Rare. |
| `0x02000000` | **Unknown** |

- Exactly one of `0x8000` and `0x0100` is set on every entry that has a conductor row in the cross-section, and it matches the row type.
- An entry without a conductor row carries neither bit. Of 144 boards read (g14.04 to g16.01), 140 have one entry per conductor or plane row: all 595 conductor entries carry `0x8000` and not `0x0100`, and all 279 plane entries the reverse. The other 4 have a longer list, whose 47 extra entries carry neither bit; on 3 of them (one design saved by three releases) the list length equals the conductor, plane and dielectric rows together, and the extra entries name the dielectric layers in stackup order. A reader that counts copper layers must skip entries with neither bit, and must still index the whole list by subclass.
- TOP is `0x00088000` (or `0x00080100` when TOP is a plane); BOTTOM is `0x00108000`.
- An ETCH list with all flags 0 makes DBDoctor fail its orphan check.

### Growing a list

Adding a user subclass appends one 12-byte entry (flags 0), raises the count at `+0x02` and grows the record by 12 bytes. Allegro's own edit does exactly this. A class without a list gets a new `0x2A` with count 1, and its key goes into the class table.

## 9.7 Subclass registry and display state

### `0x21` subtype `0x3C`: registry

One 126,188-byte `0x21` record per board in g14.09–g16.01; optional in g14.04. Layout of the record header: §5b.

| Offset | Size | Content |
| --- | --- | --- |
| `+0xCC` | 31 × 254 u32 | plane A: one cell per (class, subclass), index `class·254 + subclass` |
| `+0x7BD4` | 31 × 254 u32 | plane B1 |
| `+0xF6DC` | 31 × 254 u32 | plane B2 |
| `+0x171E4` | 31 × 254 u32 | plane B3 |

- **Plane A** is the registry of (class, subclass) pairs in use. Cells hold 0 or 1. Every pair that carries geometry has 1, with rare exceptions on user subclasses of classes 4 and 7. Cells are also 1 for pairs that exist without geometry. Allegro sets the cell when it first puts geometry on a pair. A writer must set it too.
- **Planes B1–B3**: low 16 bits a colour code (often `0x18`, frequently with bit 15 set: `0x8018`); bit 16 a flag. B1 and B3 are always identical; B2 differs from them only in bit 16. **Unconfirmed:** bit 16 = visible. The low 16 bits: **Unknown.**

### `0x36` discriminator `0x0B`: colour and visibility

A `0x36` table (§5b) with 31 items of 1,016 bytes (254 u32 each), 31,532 bytes in all. Cells start at `+0x24` (g14.09–g16.01) or `+0x20` (g14.04); cell `class·254 + subclass`.

| Bits | Meaning |
| --- | --- |
| 0–14 | colour-wheel slot (usually up to 192; values up to 700 also occur, in g15.00) |
| 15 | **Unknown** |
| 16 | visible. Usually agrees with plane B2 bit 16. |
| 17 | **Unknown** (can be set on TOP) |
| 18 | set on every cell of a pair that carries geometry, and on most other non-zero cells. **Unconfirmed:** "pair defined". |
| 20–24, 8–10 | rare. **Unknown.** |

**Unconfirmed:** bit 16 here and bit 16 of the `0x21/0x3C` B planes are the same visibility state. B2 often differs from B1 and B3 in bit 16, so the planes are not plain copies.

### `0x21` subtype `0x15`: colour wheel

One 7,696-byte record per board (rarely absent). Header words `+0x0C`, `+0x10`, `+0x14` are always 192, 32, 8. From `+0x18` (w6), 274 entries of 28 bytes (7,696 = 24 + 274 × 28):

| Entry offset | Type | Field |
| --- | --- | --- |
| `+0x00` | u32 | index = the entry number |
| `+0x04` | u32 | index again (almost always equal to `+0x00`) |
| `+0x08` | u16 | flags: 1 |
| `+0x0A` | u16 × 3 | red, green, blue (0–255) |
| `+0x10` | char[12] | name, NUL-padded: entry 0 `Background`; entries 1–192 `COLOR_1` … `COLOR_192` unless renamed |

- **Where the pattern ends.** Entries 0–223 always follow this layout: index = entry number, flags 1, a printable name, colour values ≤ 255. Entries 224–273 never do: most are all zero, and the rest hold values that do not fit the layout. Their content: **Unknown.**
- The wheel is a shared palette. Layer colours are slots into it (`0x36/0x0B` bits 0–14), and so are, **Unconfirmed**, bits 16–23 of the display word (§4.10).

## 9.8 Cross-section (stackup)

The stackup is a `0x36` table with discriminator `0x10`, one per board. Type `0x3D` CROSS SECTION is not used.

### Table header

| Offset | Type | Field | g14.04 | g14.09–g16.01 |
| --- | --- | --- | --- | --- |
| `+0x02` | u16 | discriminator `0x10` | ✓ | ✓ |
| `+0x04` (w1) | u32 | key | ✓ | ✓ |
| `+0x08` (w2) | u32 | next on header list 19 | ✓ | ✓ |
| `+0x0C` (w3) | u32 | 0 | ✓ | ✓ |
| `+0x10` (w4) | u32 | slot capacity: always 150 | ✓ | ✓ |
| `+0x14` (w5) | u32 | number of slots in use | ✓ | ✓ |
| `+0x18` (w6) | u32 | highest slot index in use | ✓ | ✓ |
| `+0x1C` (w7) | u32 | 0 | ✓ | ✓ |
| `+0x20` (w8) | u32 | 0 | – | ✓ |
| – | – | first slot | `+0x20` | `+0x24` |

| Family | Slot size | Record size, bytes |
| --- | --- | --- |
| g13.00–g13.15 † | 108 | 28 + 150·108 |
| g14.04 | 108 | 16,232 |
| g14.09, g14.14 | 108 | 16,236 |
| g15.00, g15.02, g16.01 | 112 | 16,836 |

† Not verified against real files.

- The 112-byte slot is verified on all 54 g15.00 to g16.01 boards read: every row gives a thickness below 10 mm, and on 5 of the 6 boards whose embedded Constraint Manager stackup has the same number of rows, every row's thickness equals it (22 of 28 boards for the 108-byte slot). An embedded archive can be older than the board ([cadence-constraint-manager.md](cadence-constraint-manager.md)).
- **Slots are not contiguous.** Empty slots often sit between used ones. Read all 150 slots and skip the all-zero ones. `+0x18` is never below the highest used slot; `+0x14` usually equals the count of non-empty slots and may be smaller (freed slots keep old bytes).
- Physical order comes from the position field, not from the slot index. Slot 0 is always the top AIR row.

### Row (one slot)

g15.00, g15.02 and g16.01 use the 112-byte layout. Earlier families drop 4 bytes from the unused block: every field from the thickness on sits 4 bytes earlier.

| Row offset (112-byte) | Row offset (108-byte) | Type | Field | Units |
| --- | --- | --- | --- | --- |
| `+0x00` | `+0x00` | u32 | row key (allocated like a record key) | |
| `+0x04` | `+0x04` | u8 | conductor index = ETCH subclass for row types 1 and 3; 255 otherwise | |
| `+0x05` | `+0x05` | u8 | row type (below) | |
| `+0x06` | `+0x06` | u16 | Known values: small integers below 150, often equal to the position; meaning unknown | |
| `+0x08` | `+0x08` | u32 | position: 0 = top AIR, then 1, 2, … downwards | |
| `+0x0C` | `+0x0C` | u32 | stackup membership: bit *k* set = the row belongs to stackup *k* | bit mask |
| `+0x10` | `+0x10` | u32 | etch angle (usually 90,000 on conductors, sometimes 115,000; 0 elsewhere) | 0.001° |
| `+0x14` | `+0x14` | u32 | shield word: 1 on planes; other known values 2, 32, 256, meaning unknown | |
| `+0x18` | `+0x18` | u32 | layer function (below) | |
| `+0x1C` | `+0x1C` | u32 | Known values: almost always 0; `0x32`–`0x37` on some conductor rows; meaning unknown | |
| `+0x20` | `+0x20` | u32 | default trace width (conductors) | design units |
| `+0x24` | `+0x24` | u32 | default differential-pair gap (conductors) | design units |
| `+0x28` | `+0x28` | u32 | material name, string id | |
| `+0x2C` | `+0x2C` | u32 | layer name, string id. 0 on conductor rows (their names are the ETCH list entries); set on every type-5 row: all 22 solder mask rows read name `SOLDERMASK_TOP` or `SOLDERMASK_BOTTOM`, and none of the 2,078 rows of functions 0 to 3, 17 and 21 holds a string here | |
| `+0x30`–`+0x3F` | `+0x30`–`+0x3B` | | Known values: almost always 0; meaning unknown | |
| `+0x40` | `+0x3C` | f64 | thickness | metres |
| `+0x48` | `+0x44` | f64, f64 | Known values: 0, or two values of 1–100 µm, usually equal; meaning unknown | metres |
| `+0x58` | `+0x54` | f64 | relative permittivity (Dk) | |
| `+0x60` | `+0x5C` | f64 | loss tangent | |
| `+0x68` | `+0x64` | f64 | conductivity | S/m |

Every f64 is stored with its two 32-bit halves swapped: the high word first, then the low word.

Typical values:

| Row type | Thickness | Dk | Loss tangent | Conductivity |
| --- | --- | --- | --- | --- |
| 0 AIR | 0 | 1 | 0 | 0 |
| 1 conductor | 1–100 µm | 1–5 | 0 (some up to 0.1) | ≈ 5.8 × 10⁷ |
| 2 dielectric | 1 µm – 5 mm | 3–5, sometimes higher | 0–0.1 | 0 |
| 3 plane | 1–100 µm | 0–5 | 0–0.1 | ≈ 5.8 × 10⁷ |
| 5 other named layer | 1 µm – 1 mm | 1–7 | 0–0.1 | 0, or conductive for metal coatings |

### Row type (`+0x05`)

| Code | Meaning |
| --- | --- |
| 0 | surrounding AIR (top and bottom rows) |
| 1 | conductor, signal |
| 2 | dielectric |
| 3 | conductor, plane |
| 5 | other named layer (masks, coatings, coverlay, stiffener, adhesive …) |

Codes 4 and 6 and above do not occur. Their meaning: **Unknown.**

### Layer function (`+0x18`)

| Code | Function | Row types |
| --- | --- | --- |
| 0 | none (AIR) | 0 |
| 1 | conductor | 1 (rarely 2) |
| 2 | dielectric | 2 |
| 3 | plane | 3 |
| 6 | **Unknown** | 5 |
| 7 | conductive coating | 5 |
| 8 | non-conductive coating | 5 |
| 9 | **Unknown** | 5 |
| 10 | conductive film | 5 |
| 11 | conductive foil | 5 |
| 12 | coverlay | 5 |
| 13 | **Unknown** | 5 |
| 14 | **Unknown** | 5 |
| 15 | solder mask | 5 |
| 16 | **Unknown** | 5 |
| 17 | **Unconfirmed:** dielectric core. 16 rows read, each with an FR-4 material, on boards whose prepreg rows use 21 | 2 |
| 18 | dielectric base | 2, 5 |
| 20 | adhesive | 2, 5 |
| 21 | prepreg | 2, 5 |

### Planes and polarity

- A plane row has type 3, shield word 1, function 3, and its ETCH entry has `0x0100` instead of `0x8000`.
- A plane drawn in the negative has ETCH flag `0x0800` beside `0x0100` (9.6).
- Header word F (§2.5: `0x25C` in g14.xx and g15.00, `0x27C` in g15.02 and g16.01): usually `0x00020000` plus 0–`0x12`, in every family; sometimes 0. Its bit `0x20000` is set when a negative plane is written, and it stays set when the plane returns to positive. Since it is also set when no plane is negative, it is not a polarity indicator. Meaning of the word: **Unknown.**

### Stackups (rigid-flex zones)

- The two AIR rows of a stackup carry the same membership mask.
- Header `0x10A8 + 8·k`, k = 0–31 (g15.00, g15.02, g16.01): string id of the name of stackup *k* (§2). Stackup 0 is the base stack.
- A rigid-flex zone is a `0x2C` group of kind `0x29`. Its stackup id is property `0x037D` on the group (no property = 0). The layers of a zone are the rows whose membership mask has bit *id* set (§5b, §13).
- The highest mask bit + 1 often equals the number of named stackups; masks may also name stackups that have no name.

### Other records sized by the conductor count

| Record | Per-conductor block | Count field |
| --- | --- | --- |
| `0x2A` ETCH list | 12 bytes | u16 `+0x02` |
| `0x21` subtype `0x0C` | 180 bytes after a 208-byte header, 4-byte tail (record = 212 + 180·n) | u32 `+0x0C` = n, the ETCH count |
| `0x1D` PHYSICAL CONSTRAINTS | 56 bytes | §14 |
| `0x1F` NET SPACING CONSTRAINTS | 280 or 384 bytes | u16 `+0x1A` = n (§10.9, §14) |

The content of the 180-byte `0x21/0x0C` block: **Unknown.**

### Header flags B

Flags B (§2.5: `0x16C` in g14.xx, `0x178` in g15.00, `0x198` in g15.02 and g16.01) holds the number of decimal places in byte 2. Known values of the whole word, in every family: `0x40100` (usual), `0x40102`, `0x40000`, `0x40002`, `0x20002`, `0x10100` and others. Allegro sets bit `0x2` when a stackup is edited. Meaning of the other bits: **Unknown.**

## 9.9 Unknowns

- Names of classes 23, 24, 25, 27, of the built-ins of classes 5, 6, 15, 19, 21, 24, 25, and of codes `0xF6`/`0xF7` in the text classes and in classes 12/18 on newer files.
- The 36-byte `0x2A` entry before g13.10.†
- `0x2A` byte `+0x01` (always 0) and word `+0x04`.
- ETCH flag bits `0x200`, `0x400`, `0x200000`, `0x400000`, `0x800000`, `0x2000000`.
- Registry planes B: the low 16 bits. Palette bits 15, 17, 18, 20–24, 8–10. Colour-wheel entries 224–273 and the header words 192, 32, 8.
- Cross-section: `+0x06`, `+0x1C`, `+0x30`–`+0x3F`, the f64 pair at `+0x48`, shield values other than 1, row types 4 and 6+, functions 6, 9, 13, 14, 16, 17.
- `0x21/0x0C` per-conductor block. Header word F and most bits of flags B (§2.5).

† Not verified against real files.

---

# 10. Padstacks

## Points that are easy to misread

- The padstack-adjacent record `0x1F` (with `0x36` discriminator-`0x05` rows, §4.3) splits the magics `0x001409xx` and up in two. `0x001409xx`, `0x00140Exx`, `0x001411xx` and `0x001412xx` (g14.09) use a 280-byte per-layer stride; `0x001414xx`, `0x001415xx` and `0x001417xx` (g14.14) use 384 bytes (10.9). Allegro 17.4 wrote files of both kinds (§1).
- For `0x1C`, byte 1 is always 0. Byte 2 is the trailer count and byte 3 the first conductor of the span (10.2, 10.5).

---

## 10.1 Records and how they point at each other

| Record | Name | Role | Padstack pointer |
| --- | --- | --- | --- |
| `0x1C` | PAD STACK | the padstack definition | itself; on header list 6 |
| `0x2F` | PADSTACK REFERENCE | a per-object reference to a `0x1C` (10.11) | `+0x08` (w2) → `0x1C` |
| `0x0D` | SYMFIX PIN | a footprint pin | `+0x1C` (w7) in g14.09–g16.01, `+0x18` (w6) in g14.04 → `0x1C` or `0x2F` |
| `0x32` | SYMBOL PIN | a placed pin | `+0x24` (w9) → its `0x0D`, or 0 |
| `0x33` | VIA | a via | `+0x2C` (w11) → `0x1C` or `0x2F` |
| `0x29` | STAND-ALONE PIN | a pin in a `.dra` | `+0x20` (w8) → `0x1C` |

| Pointer | Targets |
| --- | --- |
| `0x0D` padstack | usually `0x1C`; sometimes `0x2F` |
| `0x33` padstack | usually `0x1C`; sometimes `0x2F` |
| `0x32` pin definition | usually `0x0D`; sometimes 0 |

- Resolve `0x2F` for vias as well as pins.
- A `0x32` with 0 at `+0x24` has no footprint pin.
- Header list 6 chains every `0x1C` of the design through `+0x08` and ends on the list-6 sentinel (§2.3). A design without padstacks has an empty list 6.
- In a `.psm` the `0x0D` has no padstack key. A `0x03` property with id 80, owned by the pin, holds the padstack name as an inline string (§13).

## 10.2 `0x1C` record size

| Family | Record size, bytes |
| --- | --- |
| g13.00 †, g13.04 †, g13.0C | 80 + (10 + 3·L)·28 |
| g13.10, g13.15 | 84 + (11 + 3·L)·28 |
| g14.04, g14.09, g14.14 | 16 + 176 + (21 + 4·L)·36 + T·40 |
| g15.00, g15.02, g16.01 | 16 + 208 + (21 + 4·L)·36 + T·40 |

† Not verified against real files.

| Field | g14.04–g16.01 | g13.xx † |
| --- | --- | --- |
| L = layer count | u16 at `+0x2C` (w11) | u16 at `+0x32` (upper half of w12) |
| T = trailer count | u8 at `+0x02` | none seen |

- Byte `+0x01` is always 0. Byte `+0x02` is usually 0. When it is 1 (known in g16.01), the record carries one 40-byte trailer.
- first + L never exceeds the ETCH length (10.5). L above 256 means the record is not a padstack.

## 10.3 `0x1C` prologue, g14.04 to g16.01

All fields up to `+0x58` sit at the same offset in every family. g15.00 inserts 28 bytes at `+0x5C` and 4 more bytes in the zero tail, so the drill symbol moves.

| Offset | Type | Field | Units |
| --- | --- | --- | --- |
| `+0x01` | u8 | 0 | |
| `+0x02` | u8 | trailer count T (10.2) | |
| `+0x03` | u8 | start conductor of the span: index into the ETCH list, 0 = TOP (10.5) | |
| `+0x04` (w1) | u32 | key | |
| `+0x08` (w2) | u32 | next on header list 6 | |
| `+0x0C` (w3) | u32 | padstack name, string id (§3) | |
| `+0x10` (w4) | u32 | second name: usually the id of an empty string; otherwise 0 or a non-string value; rarely a non-empty string | |
| `+0x14` (w5) | u32 | Known values: 0, or a string id; meaning unknown | |
| `+0x18` (w6) | u32 | head of the padstack's property chain: key of a `0x03`, or 0 (§13) | |
| `+0x1C` | u8 | type flags (below) | |
| `+0x1D` | u8 | Known values: 0, 1, 4; meaning unknown | |
| `+0x1E` | u8 | attribute flags (below) | |
| `+0x1F` | u8 | 0 | |
| `+0x20` | u8 | 1; bit `0x40` set exactly when a slot holds a donut | |
| `+0x21` | u8 | 1: the padstack keeps its unconnected pads on a layer that suppresses them (§9.6); 0: it does not. Known values: 1, 0 | |
| `+0x24` (w9) | u32 | Known values: usually 0; otherwise numbers that look like keys but do not resolve; meaning unknown | |
| `+0x28` | u16 | usually 1, rarely 2. **Unconfirmed:** drill rows | |
| `+0x2A` | u16 | 1. **Unconfirmed:** drill columns | |
| `+0x2C` (w11) | u16 | layer count L (10.2) | |
| `+0x30` (w12) | i32 | Known values: 0, or small negative or positive values on some drilled padstacks. **Unconfirmed:** drill offset X | design units |
| `+0x34` (w13) | i32 | as `+0x30`. **Unconfirmed:** drill offset Y | design units |
| `+0x38` (w14) | i32 | 0. **Unconfirmed:** drill column spacing | design units |
| `+0x3C` (w15) | i32 | 0; non-zero exactly when `+0x28` = 2. **Unconfirmed:** drill row spacing | design units |
| `+0x40` (w16) | i32 | drill diameter; 0 = no hole. For a slot, the smaller slot dimension | design units |
| `+0x44` (w17) | i32 | non-zero only on drilled padstacks. **Unconfirmed:** drill tolerance + | design units |
| `+0x48` (w18) | i32 | as `+0x44`. **Unconfirmed:** drill tolerance − | design units |
| `+0x4C` (w19) | i32 | slot size X | design units |
| `+0x50` (w20) | i32 | slot size Y; the hole is a slot when this is > 0 | design units |
| `+0x54` (w21) | i32 | non-zero only on slots; equal to `+0x58`. **Unconfirmed:** slot tolerance | design units |
| `+0x58` (w22) | i32 | as `+0x54` | design units |
| drill symbol | | 4 words, see below | |
| rest of prologue | | 0, except the g15.00 words listed below | |
| slots | | from `+0xC0` (g14.04–g14.14) or `+0xE0` (g15.00, g15.02, g16.01), 36 bytes each (10.6) | |

### Drill symbol

The symbol drawn for this hole in drill drawings and in the drill legend (§15.2).

| Field | g14.04–g14.14 | g15.00, g15.02, g16.01 | Type | Units |
| --- | --- | --- | --- | --- |
| width | `+0x5C` (w23) | `+0x78` (w30) | i32 | design units |
| height | `+0x60` (w24) | `+0x7C` (w31) | i32 | design units |
| figure code | `+0x64` (w25) | `+0x80` (w32) | u32 | 10.6 code table |
| characters | `+0x68` (w26) | `+0x84` (w33) | char[4] | up to 4 ASCII characters, NUL-padded |

- Usually present on drilled padstacks; never on undrilled ones.
- The drill-legend figures (§15.2) repeat these four values. A legend figure normally matches a padstack symbol in the same design exactly.
- Known figure codes: 0 (characters only), 2, 3, 4, 5, 6, 7, 11, 12, 15, 16, 18.

### Words added in g15.00

| Offset | Known values |
| --- | --- |
| `+0x5C`–`+0x74` (w23–w29) | almost always 0; otherwise small dimensions |
| `+0x88` (w34) | usually 0 |
| `+0x94`, `+0x98` (w37, w38) | a width and height pair on the records where `+0x88` is non-zero |
| `+0x9C` (w39) | a figure code on those records |
| `+0xA0` (w40) | 0–4 ASCII characters on those records |

**Unconfirmed:** `+0x94`–`+0xA0` is a second drill symbol (for example for a back-drill). Meaning of `+0x5C`–`+0x74` and `+0x88`: **Unknown.**

### Type flags (`+0x1C`)

A bit field, not an enum. Known values: `0x0A` (most common), `0x00`, `0x11`, `0x04`, `0x15`, `0x02`, `0x24`, `0x28`, `0x0C`, `0x0D`, `0x05`, `0x10`, `0x19`, `0x01`, `0x1A`, `0x12`, `0x1E`, `0x14`, `0x06`, `0x30`, `0x09`.

| Bit | Meaning |
| --- | --- |
| `0x01` | the span is partial (blind or buried): a record with this bit has start > 0 or L below the ETCH length. A drilled partial-span record rarely lacks it |
| `0x02` | no drill, one layer (surface-mount pad): a record with this bit has L = 1 and almost never has a hole |
| `0x04` | drilled: a record with this bit almost always has a hole |
| `0x08` | **Unknown.** Set on most surface-mount pads (`0x0A`) and on some drilled ones |
| `0x10` | **Unknown.** Set on most blind and buried via padstacks |
| `0x20` | **Unknown.** It is not the plating flag: on BeagleBone Black RevC it is set on 7 of the 90 holes the board's IPC-2581 export calls plated and on none of the 26 it calls non-plated. Drilled records with this bit lack a pad larger than the hole far more often than other drilled records |
| `0x40`, `0x80` | never set |

Read the byte bit by bit; no value is an enum. `0x11` = `0x10` + `0x01`: a partial-span (blind or buried) padstack.

### Attribute flags (`+0x1E`)

Known values: `0x00` (most common), `0x20`, `0x21`, `0x01`, `0x23`, `0x03`, `0x29`, `0x24`.

| Bit | Meaning |
| --- | --- |
| `0x01` | drilled (almost always agrees with `+0x40` ≠ 0) |
| `0x02` | **Unknown.** Mostly on slotted and mounting-hole padstacks |
| `0x04`, `0x08` | **Unknown.** Rare |
| `0x20` | plated hole. On BeagleBone Black RevC it is set on all 90 holes the board's IPC-2581 export calls plated and clear on all 26 it calls non-plated (116 of 116). It is also set on many undrilled padstacks, where it says nothing about a hole |

## 10.4 `0x1C` before g14.04

| Field | g13.0C | g13.10, g13.15 |
| --- | --- | --- |
| drill diameter | `+0x10` (w4) | same |
| layer count L | u16 `+0x32` (upper half of w12) | same |
| header | 80 bytes (20 words) | 84 bytes (21 words) |
| fixed slots | 10 | 11 |
| per-layer slots | 3 per copper layer, in the order antipad, thermal relief, pad | same |
| slot | 28 bytes (7 words): word 0 the flash name (string id, figure `0x17`), word 1 the figure code, word 2 the width, word 3 the height, words 4 and 5 the offset X and Y from the pin origin, word 6 the key of the `0x28` SHAPE holding the outline (figures `0x16` and `0x17`) | same |
| slot (oblong hole) | width `+0x48` (w18), height `+0x4C` (w19); a height of 0 means no slot (two padstacks of `CutiePi` with no hole have a width set and a height of 0) | same |
| record size | 80 + (10 + 3·L)·28 | 84 + (11 + 3·L)·28 |

- The size is verified by framing: 5,195 `0x1C` records on 75 boards (6 g13.0C, 10 g13.10, 59 g13.15) walk to the exact end of the record stream with no key repeated.
- The drill, the layer count and the per-layer pad figures are verified by the layout comparison of §23.1 on the 16.x boards.
- **The slot words.** The figure codes are those of §10.6; rounded and chamfered rectangles and donuts do not occur on the four 16.x fixture boards that ship films. Word 6 resolves to a `0x28` on every slot with figure `0x16` (587) or `0x17` (251) of those boards. Words 4 and 5 are set on 19 slots. Read this way, the copper films those pads are on agree with the document with no differing pixel (§24.8); read as circles, rectangles and oblongs only, with no offset, the top films of `CutiePi`, the evaluation module and `LAUNCHXL-CC1310` and the `lyr6` film of `BeagleBoard-xM` have 1,022, 22,316, 105,591 and 494 pixels more than the document.
- **The fixed slots**, each decided by the Gerber films of §24.8, drawn as pads:

| Fixed slot | Content | Films that decide it |
| --- | --- | --- |
| 0 | summary figure, always set | |
| 1 | SOLDERMASK_TOP | the soldermask films of all four 16.x fixture boards (g13.0C and g13.15): no differing pixel |
| 2, 3, 4 | **Unknown.** Slot 3 often holds figure `0x17`; slots 2 and 4 are set on drilled padstacks | |
| 5 | SOLDERMASK_BOTTOM | the same films |
| 6 | PASTEMASK_TOP | the paste films of `CutiePi` (g13.15) and `BeagleBoard-xM` (g13.0C): no differing pixel |
| 7 | PASTEMASK_BOTTOM, g13.10 and later | no fixture board sets it. One g13.15 board outside the fixtures sets it on one padstack and ships its bottom paste film: with the slot the film is reproduced with no differing pixel, without it 9.5% of the film is missing. **Unconfirmed** for g13.10: across the wider set of boards the slot is set on 7 padstacks of 4 g13.15 boards and 4 padstacks of 4 g13.10 boards, and that one film is the only bottom paste film among them |
| 8 | FILMMASKTOP, g13.10 and later | the two `LAUNCHXL-CC1310` boards plot `PIN/FILMMASKTOP` and `PIN/FILMMASKBOTTOM` as their paste films: all four agree with no differing pixel |
| 9, 10 | **Unknown.** Slot 9 is set on no g13.10 or g13.15 fixture board, slot 10 on no board | |

- In g13.0C slots 7, 8 and 9 are **Unknown**: `BeagleBoard-xM` sets slot 8 on 3 padstacks and no film of it draws them. Which of the 11 slots g13.10 added is not known; slots 0 to 6 are the same in both.
- A single-sided padstack uses the top slots; mounted on the bottom, they are its bottom figures (§24.4).
- **The slot hole.** With header words 18 and 19 read as the width and height of an oblong hole, the document states as many round holes as the drill files on all four boards (§24.8); read as round holes, the padstacks with those words set give 10, 2 and 6 holes more than the drill files of `CutiePi`, `LAUNCHXL-CC1310` and `BeagleBoard-xM`.
- Plating, the drill symbol and the padstack's properties before g14.04: **Unknown.**
- g13.00 and g13.04 †: read as g13.0C. Not verified: the one board of each family on hand does not frame.

## 10.5 Span: which conductors a padstack covers

| Item | Field |
| --- | --- |
| first conductor | `+0x03`, index into the ETCH list (§9.6) |
| number of conductors | L, `+0x2C` |
| last conductor | first + L − 1 |
| partial span | type flag `0x01` |

- first + L never exceeds the ETCH length.
- A through padstack has first = 0 and L = ETCH length. Some drilled padstacks without flag `0x01` have L different from the ETCH length.
- A surface-mount padstack has L = 1. If its only layer is an inner one, the padstack belongs to an embedded component and sits on that layer.
- L may be 0. Such a padstack may still have a hole.
- The per-layer slots of 10.6 are for conductors first, first + 1, … in order. The padstack decides the span, not the via.

## 10.6 Slots

### Slot layout (36 bytes, g14.04 and later)

| Slot offset | Type | Field | Units |
| --- | --- | --- | --- |
| `+0x00` (w0) | u32 | bits 0–7: figure code; bit 9 and bit 12: flags (below); bits 16–19: corner mask; bits 20–31: 0 | |
| `+0x04` (w1) | u32 | 0 | |
| `+0x08` (w2) | i32 | width (for figure `0x16`, the outline's bounding-box width) | design units |
| `+0x0C` (w3) | i32 | height | design units |
| `+0x10` (w4) | i32 | corner radius (`0x1B`), chamfer size (`0x1C`), inner diameter (`0x19`) | design units |
| `+0x14` (w5) | i32 | offset X from the pin origin | design units |
| `+0x18` (w6) | i32 | offset Y | design units |
| `+0x1C` (w7) | u32 | figure `0x17`: string id (name of the flash). Otherwise 0 | |
| `+0x20` (w8) | u32 | figures `0x16` and `0x17`: key of the `0x28` SHAPE holding the outline. Otherwise 0 | |

- A slot with figure 0 is empty. An empty slot may still carry an offset.
- There is no per-slot rotation; pad rotation comes from the pin (§11).

### Figure codes

| Code | Figure | Size words |
| --- | --- | --- |
| `0x00` | none | |
| `0x02` | circle | width = diameter |
| `0x03` | octagon | width, height |
| `0x05` | square | width (height = width) |
| `0x06` | rectangle | width, height |
| `0x0B` | oblong, long in X | width, height |
| `0x0C` | oblong, long in Y | width, height |
| `0x16` | custom shape (outline in the `0x28` at w8) | bounding box |
| `0x17` | **Unknown name.** An outline in the `0x28` at w8, named by the string at w7; used in fixed slot 2 and per-layer sub-slot 1. **Unconfirmed:** a flash (thermal-relief symbol). | |
| `0x19` | donut | width = outer diameter, w4 = inner diameter (always smaller) |
| `0x1B` | rounded rectangle | width, height, w4 = radius |
| `0x1C` | chamfered rectangle | width, height, w4 = chamfer |

Flag bits on the figure word: `0x0200` (rare; known on `0x02`) and `0x1000` (alone or on `0x02`, `0x05`, `0x06`, `0x0B`, `0x16`). Meaning: **Unknown.**

### Corner mask (bits 16–19, figures `0x1B` and `0x1C` only)

| Bit | Corner |
| --- | --- |
| `0x1` | lower left |
| `0x2` | lower right |
| `0x4` | upper right |
| `0x8` | upper left |

- The mask is never 0.
- `0x1B` masks: 6 and 15 most often, then 9, 12, 3, and rarely 2, 4, 8. Masks 3 and 12 usually come with radius = half the short side.
- `0x1C` masks: 2, 8, 4, 3, 6, 12, 1, 9. Never 15.
- The mask applies in the padstack's own frame; the pin rotation turns it with the pad.

### Slot index

21 fixed slots, then 4 slots per conductor of the span.

| Slot | Content |
| --- | --- |
| 0 | summary: a circle (`0x02`) or a rectangle (`0x06`) enclosing the largest pad; always set |
| 1 | **Unknown.** Rarely set |
| 2 | **Unknown.** Rarely set; often holds figure `0x17` |
| 3 | **Unknown.** Only on drilled padstacks, and usually set on them; its shape follows the pad shape; its smallest dimension scales with the drill, often 2 × the drill |
| 4–11 | **Unknown.** Rarely set |
| 12, 13 | never used |
| 14 | SOLDERMASK_TOP |
| 15 | SOLDERMASK_BOTTOM |
| 16 | PASTEMASK_TOP |
| 17 | PASTEMASK_BOTTOM |
| 18 | FILMMASKTOP (Unconfirmed) |
| 19 | FILMMASKBOTTOM (Unconfirmed) |
| 20 | **Unknown.** Rarely set |
| 21 + 4·i | per conductor first + i: antipad; sometimes set |
| 21 + 4·i + 1 | per conductor: **Unknown.** **Unconfirmed:** thermal relief (holds `0x17`, `0x02`, `0x06`, `0x05`); sometimes set |
| 21 + 4·i + 2 | per conductor: regular pad; almost always set |
| 21 + 4·i + 3 | per conductor: **Unknown.** Rarely set |

- Slots 14–19 follow the PIN subclass codes: slot = 14 + (`0xFD` − subclass), so `0xFD` SOLDERMASK_TOP → 14 down to `0xF8` FILMMASKBOTTOM → 19 (§9.5). Single-layer pads use the top slots only.
- Antipad and the next sub-slot are often set together.

## 10.7 Custom outlines

For figures `0x16` and `0x17`, w8 holds the key of a `0x28` SHAPE whose segment ring (§8) is the outline. w8 always resolves to a `0x28` on such a slot.

| File | Outline record | Owner |
| --- | --- | --- |
| `.brd` | `0x28`, class 6 (ETCH), subclass 0, with its segment ring | a `0x2B` symbol definition named `<padstack>_<layer>_pad` or `_antipad`; `0x2B` byte `+0x02` = 4, `0x2B +0x40` → the shape; the `0x2B` is on header list 9 |
| `.pad` | `0x28`, class 9, subclass `0xFB`, arcs as `0x01` | the `0x1C` |

A `.dra` that embeds a shaped padstack carries a copy of the `0x28` and points w8 at the copy.

## 10.8 Drill

| Item | Field |
| --- | --- |
| diameter | `+0x40`; 0 = no hole |
| slot | `+0x4C` (X), `+0x50` (Y); a slot when Y > 0. Then X > 0 and `+0x40` = min(X, Y) |
| plating | attribute flag `0x20` (`+0x1E`) set = plated (10.3) |
| drill symbol | 10.3 |
| tolerances, offsets, rows/columns | **Unconfirmed** fields in 10.3 |
| back-drill | **Unknown** (see the g15.00 words in 10.3) |
| plating thickness | **Unknown** |

## 10.9 `0x1F` is not a padstack record

`0x1F` NET SPACING CONSTRAINTS holds per-layer spacing rules (§14). Only its size matters here, because it tells g14.09 from g14.14.

| Field | Offset |
| --- | --- |
| subtype: 0 = spacing set, 1 = same-net spacing set | `+0x02` |
| constraint-set name, string id | `+0x0C` (w3) |
| per-layer row count = number of conductors | u16 `+0x1A` |
| rows | from `+0x1C` |

| Family | Row stride | Tail | Record size, bytes |
| --- | --- | --- | --- |
| g13.00 † | 240 | 4 | 28 + 240·n + 4 |
| g13.04–g13.15 † | 280 | 4 | 28 + 280·n + 4 |
| g14.04, g14.09 | 280 | 8 | 28 + 280·n + 8 |
| g14.14, g15.00, g15.02, g16.01 | 384 | 8 | 28 + 384·n + 8 |

† Not verified against real files.

The row count always equals the ETCH length, and the record length divides exactly by the row stride.

## 10.10 Thermal-relief parameters of dynamic shapes

Thermal reliefs that dynamic shapes cut around pins and vias are global settings, not padstack data. They live in the 116-byte `0x21` record with subtype `0x17` (usually one per design), described once in §8.8: pin, SMD-pin and via thermal words at `+0x10`, `+0x18`, `+0x20` (typically `0x00040201`, and `0x00040202` for vias; **Unconfirmed:** byte 0 the connection style, bytes 1 and 2 the minimum and maximum spoke counts), island-suppression size at `+0x2C`, line oversize at `+0x30` and minimum aperture at `+0x40`. Which field selects the Gerber format: **Unknown.**

## 10.11 `0x2F` PADSTACK REFERENCE

32 bytes in every family. One per pin or via whose padstack is referenced through it.

| Offset | Type | Field |
| --- | --- | --- |
| `+0x03` | u8 | a conductor index, or `0xFC`/`0xFB` |
| `+0x04` (w1) | u32 | key |
| `+0x08` (w2) | u32 | the `0x1C` |
| `+0x0C` (w3) | u32 | the owning `0x32` or `0x33`. That object's padstack pointer (via `+0x2C`, or the pin's `0x0D`) always names this `0x2F` |
| `+0x10` | u16 | usually equals the target `0x1C`'s L |
| `+0x12` | u16 | Known values: small integers (0–12); meaning unknown |
| `+0x14` (w5) | u32 | Known values: usually 0; meaning unknown |
| `+0x18` (w6) | u32 | 0 |
| `+0x1C` (w7) | u32 | flags: `0x40`, `0x10`, or `0x08` (exactly when `+0x03` ≥ `0xFB`) |

Meaning of the reference, beyond the two pointers: **Unknown.**

## 10.12 The standalone `.pad` file

A `.pad` is the same container with file role 4 (§1, §2). It holds one `0x1C` and a two-entry conductor list `BEGIN LAYER` (flags `0x00088000`) and `END LAYER` (`0x00108000`), which classes 5, 6, 12, 15 and 18–24 share as they share the ETCH list on a board. Per-layer slots therefore count from the begin layer, as a board padstack counts from `+0x03`.

| Item | Value |
| --- | --- |
| string table | at the `.pad` position given in §2, starting with an empty entry |
| record order | `0x1C`, `0x2A`, three `0x03` (modify time, user name, a u32 0), then attachments |
| attachments | `_QuickViewText` (plain-text summary of the pads), `_QuickViewJson` (a ZIP of JSON naming each pad's class, subclass and subclass number), `NEW_DB_FEATURES`, `ALLEGRO_DESIGN_WAS_LAST_SAVED` |
| list 6 | sentinel 7, head = the padstack key |

## 10.13 Unknowns

- Type flags `0x08`, `0x10`, `0x20` and byte `+0x1D`; attribute flags `0x02`, `0x04`, `0x08`, `0x20`; `+0x21`; `+0x14`, `+0x24`.
- The **Unconfirmed** drill fields of 10.3 (offsets, tolerances, rows and columns, slot tolerances).
- g15.00 words `+0x5C`–`+0x74`, `+0x88`, and the second symbol group `+0x94`–`+0xA0`.
- Fixed slots 1–11 and 20; per-layer sub-slots 1 and 3; the name of figure `0x17`; figure-word flags `0x0200` and `0x1000`.
- Trailer content (40 bytes per T; the words at trailer `+0x00`, `+0x04`, `+0x0C`, `+0x10` may be non-zero).
- `0x2F` beyond its two pointers.
- Before g14.04 (§10.4): fixed slots 2 to 4, 9 and 10, slots 7 to 9 of g13.0C, and the whole layout of g13.00 and g13.04.†
- Back-drill and plating thickness.

† Not verified against real files.

---

# 11. Components

**Points that are easy to misread**

- For the component records, byte 2 of word 0 is the class and byte 3 the subclass only on `0x32` (class 12, PIN). On `0x2D` byte `+0x02` is the side code and byte `+0x03` the embedded-layer index. On `0x2B` byte `+0x02` is the symbol kind. On `0x06` and `0x11` byte `+0x02` is a small code of unknown meaning. On `0x03` bytes `+0x02..+0x03` are the property code (§13).
- Every component chain ends on its owner's key, never on 0. Two pin chains do not use word 2 at all: the footprint-pin chain links through `0x0D +0x0C` and the pad chains through `0x32 +0x18` and `0x32 +0x34`.

This section covers the footprint side (symbol definitions, placed symbols, footprint pins, placed pads) and the logical side (devices, components, gates, pins). Offsets are bytes from the start of the record; the type byte is `+0x00`. Coordinates are signed 32-bit integers in design units (§2.8). Angles are in millidegrees.

## 11.1 Records and sizes

Whole-record sizes in bytes, type byte included.

| Type | Name | g≤12 † | g13.00–g13.15 † | g14.04 | g14.09–g15.02 | g16.01 |
| --- | --- | --- | --- | --- | --- | --- |
| `0x06` | COMPONENT DEFINITION (device) | Unknown | 36 | 40 | 40 | 40 |
| `0x07` | COMPONENT INSTANCE (refdes) | Unknown | 40 | 48 | 48 | 48 |
| `0x08` | COMPONENT PIN DEFINITION | Unknown | 24 | 32 | 32 | 32 |
| `0x0D` | SYMFIX PIN (footprint pin) | Unknown | 40 | 44 | 48 | 48 |
| `0x0F` | FUNCTION DEFINITION (gate) | Unknown | 56 | 60 | 64 | 36 |
| `0x10` | FUNCTION INSTANCE | Unknown | 32 | 36 | 40 | 40 |
| `0x11` | FUNCTION PIN DEFINITION | Unknown | 24 | 24 | 28 | 28 |
| `0x12` | FUNCTION PIN INSTANCE | Unknown | 24 (g13.00–g13.0C), 28 (g13.10, g13.15) | 28 | 32 | 32 |
| `0x29` | STAND-ALONE PIN (`.dra` only) | Unknown | 56 | 56 | 56 | 56 |
| `0x2B` | SYMBOL DEFINITION | Unknown | 68 (g13.00, g13.04), 72 (g13.0C–g13.15) | 76 | 76 | 76 |
| `0x2D` | SYMBOL (placed instance) | Unknown | 64 | 72 | 72 | 72 |
| `0x32` | SYMBOL PIN (placed pad) | Unknown | 76 | 84 | 84 | 84 |

† Not verified against real files.

g15.02 uses the g14.09–g15.00 record sizes, including a 64-byte `0x0F` (§1).

## 11.2 How the records connect

| Record | Role | Main links |
| --- | --- | --- |
| `0x2B` | footprint, mechanical, format or shape symbol | instances `0x2D`, footprint pins `0x0D`, definition pads `0x32`, geometry, attributes |
| `0x2D` | one placed symbol | its `0x2B`, its component `0x07`, placed pads `0x32`, geometry, texts |
| `0x0D` | one pin of a footprint | its `0x2B`, padstack `0x1C`/`0x2F`, local position |
| `0x32` | one pad of a definition or of a placement | owner `0x2B`/`0x2D`, footprint pin `0x0D`, net branch `0x04`, connections (§12), ratsnest `0x23`, logical pin `0x08`, component `0x07` |
| `0x06` | device (part) | components `0x07`, gates `0x0F`, pin definitions `0x08`, attributes |
| `0x07` | component (refdes) | device `0x06`, placed symbol `0x2D`, gate instances `0x10`, pads `0x32` |
| `0x08` | logical pin number | device `0x06`, pin name `0x11` |
| `0x0F` | gate | device `0x06`, pin names `0x11` |
| `0x10` | gate instance (slot) | component `0x07`, gate `0x0F`, pin bindings `0x12` |
| `0x11` | pin name | gate `0x0F`, pin definition `0x08` |
| `0x12` | binding of a pin name to a pad | pin name `0x11`, pad `0x32` |

The `0x2B` definitions form header list 9, chained through `+0x20`. The `0x06` devices form header list 1, chained through `+0x08` (§2.3). Everything else in this section hangs off those two lists.

## 11.3 `0x2B` SYMBOL DEFINITION

The layout is the same from g14.04 to g16.01.

| Offset | Type | Field | Target |
| --- | --- | --- | --- |
| `+0x02` | u8 | symbol kind (11.4) | – |
| `+0x08` (w2) | u32 | name | string id |
| `+0x0C` (w3) | u32 | always 0 | – |
| `+0x10` (w4) … `+0x1C` (w7) | i32 ×4 | bounding box x min, y min, x max, y max | – |
| `+0x20` (w8) | u32 | next definition on header list 9; the last one holds the list's sentinel | `0x2B` |
| `+0x24` (w9) | u32 | first instance; chain through `0x2D +0x08` | `0x2D` |
| `+0x28` (w10) | u32 | first footprint pin; chain through `0x0D +0x0C` | `0x0D` |
| `+0x2C` (w11) | u32 | first definition pad; chain through `0x32 +0x18` | `0x32` |
| `+0x30` (w12) | u32 | line art | `0x14` |
| `+0x34` (w13) | u32 | attributes and texts, one mixed chain | `0x03`, `0x30` |
| `+0x38` (w14) | u32 | areas: bounds, masks, keepouts | `0x28`, `0x0E` |
| `+0x3C` (w15) | u32 | assembly bodies | `0x24`, `0x28` |
| `+0x40` (w16) | u32 | copper: one shape on kinds 4 and 7; template vias and clines on via-structure definitions | `0x28`, `0x33`, `0x05` |
| `+0x44` (w17) | u32 | usually 0; rarely a group | `0x2C` |
| `+0x48` (w18) | u32 | auxiliary word (§4.10): 0, or a string id unique per definition in files that carry auxiliary words; meaning unknown | – |

Every chain closes on the definition's own key. All chain heads except `+0x34` are 0 when empty.

## 11.4 Symbol kinds (`0x2B +0x02`)

| Kind | Content | Instances |
| --- | --- | --- |
| 1 | footprint pins always; line art, attributes, areas | almost always carry a component `0x07` and pads |
| 2 | usually footprint pins; sometimes template vias in `+0x40` | almost never a component; often attributes; most carry a via-structure chain at `0x2D +0x40` (never in g14.04) |
| 3 | no pins; line art and text | no component |
| 4 | no pins; one `0x28` in `+0x40`; attributes | never placed |
| 5 | no chain heads set | no component; line art; almost always a relation `0x26` at `+0x44` |
| 7 | as kind 4 | never placed |

Kinds 0 and 6 do not occur. **Unconfirmed:** 1 package symbol, 2 mechanical symbol, 3 format symbol, 4 shape symbol, 7 flash symbol. The meaning of kind 5 is **Unknown.**

A via structure has no kind of its own. Its definition is a kind-2 symbol whose `+0x40` chain holds `0x33` template vias (g14.09 and later).

## 11.5 `0x2D` SYMBOL (placed instance)

| Offset g14.04–g16.01 | g13.00–g13.15 † | Type | Field | Target |
| --- | --- | --- | --- | --- |
| `+0x02` | `+0x02` | u8 | side code (below) | – |
| `+0x03` | `+0x03` | u8 | embedded layer index (below) | – |
| `+0x08` (w2) | `+0x08` | u32 | next instance of the same definition; the last names the `0x2B` | `0x2D`, `0x2B` |
| `+0x0C` (w3) | – | u32 | owning definition | `0x2B` |
| `+0x10` (w4) | Unknown | u32 | flags (below) | – |
| `+0x14` (w5) | Unknown | u32 | auxiliary word (§4.10): 0, or a string id unique per instance in files that carry auxiliary words; not the refdes; meaning unknown | – |
| `+0x18` (w6) | `+0x14` | u32 | octant word (11.6): octant in bits 0–3; bits 4–7 always 0; bits 8–31 unrelated data (often non-zero, mostly bit 16) | – |
| `+0x1C` (w7) | `+0x18` | i32 | rotation, millidegrees, 0 ≤ r < 360000 | – |
| `+0x20` (w8), `+0x24` (w9) | `+0x1C`, `+0x20` | i32 | origin x, y | – |
| `+0x28` (w10) | `+0x0C` | u32 | component; 0 on symbols without a refdes | `0x07` |
| `+0x2C` (w11) | `+0x24` | u32 | line art | `0x14` |
| `+0x30` (w12) | `+0x28` | u32 | first placed pad; chain through `0x32 +0x18` | `0x32` |
| `+0x34` (w13) | `+0x2C` | u32 | texts and attributes, one mixed chain | `0x30`, `0x03` |
| `+0x38` (w14) | Unknown | u32 | assembly bodies | `0x24`, `0x28` |
| `+0x3C` (w15) | `+0x34` | u32 | areas | `0x28`, `0x0E` |
| `+0x40` (w16) | Unknown | u32 | first object of the via-structure chain (below); never set in g14.04 | `0x33`, `0x05`, `0x28` |
| `+0x44` (w17) | Unknown | u32 | relation | `0x26` (usually), `0x2C` |

† Not verified against real files.

The `0x07` named at `+0x28` always names this instance back at its `+0x18`.

Each instance chain holds the same kinds of records as one definition chain: definition `+0x30` ↔ instance `+0x2C`, `+0x2C` ↔ `+0x30`, `+0x34` ↔ `+0x34`, `+0x3C` ↔ `+0x38`, `+0x38` ↔ `+0x3C`. Instance geometry is in board coordinates; definition geometry is relative to the symbol origin.

### Side code (`+0x02`)

| Value | Meaning | Families |
| --- | --- | --- |
| 0 | top, not mirrored | every family |
| 1 | bottom, mirrored | g14.04, g14.09 (all bottom parts); rarely g14.14 |
| 2 | embedded part facing down, mirrored; `+0x03` is always non-zero | g14.09 and later |
| 3 | bottom, mirrored | g14.14, g15.00, g16.01 |
| 70 (`0x46`) | Known on rare kind-2 instances whose pads sit at the origin; meaning unknown | g15.00 |

Treat any non-zero value as mirrored. The pads of instances with side 1, 2 or 3 are mirrored (11.8), and the mirror byte of their texts (`0x30 +0x17`, §7) usually follows the side code: 0 for side 0, 1 for side 1, 3 for side 3.

### Flags (`+0x10`) and embedded placement

| Bit | Meaning |
| --- | --- |
| `0x00000020` | the display-word bit (§4.10); bits 16–23 non-zero only with it. **Unconfirmed:** own colour and its colour-wheel slot |
| `0x00000200` | embedded placement; `+0x03` is non-zero whenever it is set |
| `0x00000400` | Known on most embedded parts facing down (side 2), on some other embedded parts, and on some side-0 instances with `+0x03` = 0; meaning unknown |
| `0x20000000` | Rare; meaning unknown |

Embedded parts: `+0x03` holds the copper layer index and is non-zero only when `0x200` or `0x400` is set.

Lock state and placed/unplaced status: **Unknown.** No word of `0x2B` or `0x2D` is known to hold them. An unplaced footprint shows up as a `0x2B` with no `0x2D`.

### The via-structure chain (`+0x40`)

`+0x40` heads a chain of board objects owned by this instance: vias (`0x33`), clines (`0x05`) and rarely shapes (`0x28`). Each member links to the next at its `+0x18` and names the instance at its `+0x1C`; the last member's `+0x18` names the instance. The members are also ordinary branch members of their nets (§12.3). The first via usually sits at the instance origin. This chain is found almost only on kind-2 instances.

## 11.6 Rotation stored twice

Rotated objects store an octant code and an exact angle.

| Record | Octant word | Millidegrees |
| --- | --- | --- |
| `0x2D` | `+0x18` (w6) | `+0x1C` |
| `0x0D` g14.04 | `+0x24` | `+0x28` |
| `0x0D` g14.09–g16.01 | `+0x28` | `+0x2C` |
| `0x30` text | §7 | §7 |
| `0x0E`, `0x24` | §6 | §6 |

Rule: octant = (r / 45000) mod 8 when r is a multiple of 45000, else 9. The octant is the **low 4 bits** of its word; bits 4–7 are always 0 and bits 8–31 hold unrelated data (§6.10). With that reading the rule always holds for instances and footprint pins. Allegro's DBDoctor reports `SPMHDB-226` when the two disagree and repairs the angle in favour of the octant.

## 11.7 `0x0D` SYMFIX PIN (footprint pin)

One per footprint pin, on the `0x2B +0x28` chain.

| Field | g13.00–g13.15 † | g14.04 | g14.09–g16.01 | Type | Target |
| --- | --- | --- | --- | --- | --- |
| pin number | `+0x08` | `+0x08` (w2) | `+0x08` (w2) | u32 | string id |
| next pin; the last names the `0x2B` | Unknown | `+0x0C` (w3) | `+0x0C` (w3) | u32 | `0x0D`, `0x2B` |
| owning definition | – | – | `+0x10` (w4) | u32 | `0x2B` |
| x, y relative to the symbol origin | `+0x10`, `+0x14` | `+0x10` (w4), `+0x14` (w5) | `+0x14` (w5), `+0x18` (w6) | i32 | – |
| padstack | `+0x18` | `+0x18` (w6) | `+0x1C` (w7) | u32 | `0x1C` (usually) or `0x2F` |
| attribute chain | Unknown | `+0x1C` (w7) | `+0x20` (w8) | u32 | `0x03` |
| auxiliary word (§4.10) | Unknown | `+0x20` (w8) | `+0x24` (w9) | u32 | – |
| octant word: octant in bits 0–3, bits 4–7 always 0 | Unknown | `+0x24` (w9) | `+0x28` (w10) | u32 | – |
| rotation, millidegrees | `+0x24` | `+0x28` (w10) | `+0x2C` (w11) | i32 | – |

† Not verified against real files.

In a `.brd` the padstack word always holds a key and the attribute chain is almost always empty. In a `.psm` (g14.04) the padstack word is 0 and the attribute chain holds the property naming the padstack (code `0x0050`, §13). `.brd` files bind the padstack by key; symbol files bind it by name.

## 11.8 `0x32` SYMBOL PIN (placed pad)

One per pad of a definition (owner `0x2B`) and one per pad of a placement (owner `0x2D`). A placed pad is on three lists: its instance's pad chain (`+0x18`), its component's pin chain (`+0x34`) and its net branch's member list (`+0x08`).

| Field | g13.00–g13.15 † | g14.04–g16.01 | Type | Target |
| --- | --- | --- | --- | --- |
| class (always 12, PIN) | `+0x02` | `+0x02` | u8 | – |
| Known values: 0, rarely 0x80; meaning unknown | `+0x03` | `+0x03` | u8 | – |
| Known values: 0, sometimes 2; meaning unknown | `+0x01` | `+0x01` | u8 | – |
| next branch member; the last names the branch | `+0x08` | `+0x08` (w2) | u32 | §12.3 |
| branch | `+0x0C` | `+0x0C` (w3) | u32 | `0x04` |
| display word (§4.10) | Unknown | `+0x10` (w4) | u32 | – |
| auxiliary word (§4.10) | Unknown | `+0x14` (w5) | u32 | – |
| next pad of the owner; the last names the owner | `+0x14` | `+0x18` (w6) | u32 | `0x32`, owner |
| owner | `+0x18` | `+0x1C` (w7) | u32 | `0x2D`, `0x2B` |
| connection list head (§12.7) | Unknown | `+0x20` (w8) | u32 | `0x09`, `0x05` |
| footprint pin | `+0x20` | `+0x24` (w9) | u32 | `0x0D` |
| pin binding | Unknown | `+0x28` (w10) | u32 | `0x12` |
| ratsnest list head (§12.9) | Unknown | `+0x2C` (w11) | u32 | `0x23` |
| logical pin | `+0x2C` | `+0x30` (w12) | u32 | `0x08` |
| next pin of the component; the last names the component | Unknown | `+0x34` (w13) | u32 | `0x32`, `0x07` |
| component | Unknown | `+0x38` (w14) | u32 | `0x07` |
| pin-number text and attributes, one mixed chain | Unknown | `+0x3C` (w15) | u32 | `0x30`, `0x03` |
| relation | Unknown | `+0x40` (w16) | u32 | `0x26` |
| cached bounding box x0, y0, x1, y1, board coordinates | last 16 bytes | `+0x44` (w17) … `+0x50` (w20) | i32 ×4 | – |

† Not verified against real files.

In a `.psm` the definition pads use only `+0x04`, `+0x18`, `+0x1C`, `+0x24` and `+0x3C`.

Some pads have owner 0, no footprint pin and no connections, but sit on a branch. Their role is **Unknown.**

### Computing a placed pad

1. Take the footprint pin's local (x, y).
2. If the instance's side code is non-zero, negate x.
3. Rotate counter-clockwise by the instance angle `0x2D +0x1C`.
4. Add the instance origin `0x2D +0x20`, `+0x24`.

The result usually equals the centre of the pad's cached box within 2 design units; the exceptions are pads whose box is not centred on the pad origin. The pad's own angle is the instance angle plus the footprint-pin angle on top, minus it on the bottom. The pad's layer comes from its padstack (§10) and the instance side.

## 11.9 The logical side

### `0x06` COMPONENT DEFINITION (device)

Same layout g14.04–g16.01.

| Offset | Type | Field | Target |
| --- | --- | --- | --- |
| `+0x02` | u8 | Known values: 1, 2, 3, 4 (3 most common, 4 rare); value 3 is mostly 2-pin devices; meaning unknown | – |
| `+0x08` (w2) | u32 | next device on header list 1; the last holds the list's sentinel | `0x06` |
| `+0x0C` (w3) | u32 | device name | string id |
| `+0x10` (w4) | u32 | package (symbol) name | string id |
| `+0x14` (w5) | u32 | first component; chain through `0x07 +0x08` | `0x07` |
| `+0x18` (w6) | u32 | first gate; chain through the gate's next word | `0x0F` |
| `+0x1C` (w7) | u32 | first pin definition; chain through `0x08 +0x08` | `0x08` |
| `+0x20` (w8) | u32 | attributes (value, part number, device class …, §13) | `0x03` |
| `+0x24` (w9) | u32 | auxiliary word (§4.10): a small integer 1 … N in files that carry auxiliary words | – |

### `0x07` COMPONENT INSTANCE (refdes)

Same layout g14.04–g16.01.

| Offset | Type | Field | Target |
| --- | --- | --- | --- |
| `+0x08` (w2) | u32 | next component of the device; the last names the `0x06` | `0x07`, `0x06` |
| `+0x0C` (w3) | u32 | device | `0x06` |
| `+0x10` (w4) | u32 | always 0 | – |
| `+0x14` (w5) | u32 | auxiliary word (§4.10): a string id or a small integer | – |
| `+0x18` (w6) | u32 | placed symbol | `0x2D` |
| `+0x1C` (w7) | u32 | reference designator | string id |
| `+0x20` (w8) | u32 | first gate instance; chain through `0x10 +0x08` | `0x10` |
| `+0x24` (w9) | u32 | attributes | `0x03` |
| `+0x28` (w10) | u32 | relation (rare) | `0x26` |
| `+0x2C` (w11) | u32 | first pad; chain through `0x32 +0x34` | `0x32` |

### `0x08` COMPONENT PIN DEFINITION

Same layout g14.04–g16.01.

| Offset | Type | Field | Target |
| --- | --- | --- | --- |
| `+0x08` (w2) | u32 | next pin definition; the last names the `0x06` | `0x08`, `0x06` |
| `+0x0C` (w3) | u32 | device | `0x06` |
| `+0x10` (w4) | u32 | logical pin number | string id |
| `+0x14` (w5) | u32 | pin name | `0x11` |
| `+0x18` (w6) | u32 | always 0 | – |
| `+0x1C` (w7) | u32 | auxiliary word (§4.10) | – |

### `0x0F` FUNCTION DEFINITION (gate)

| Field | g14.04 | g14.09–g15.02 | g16.01 | Type | Target |
| --- | --- | --- | --- | --- | --- |
| gate name | `+0x08` (w2) | `+0x08` (w2) | `+0x08` (w2) | u32 | string id |
| auxiliary word (§4.10): a small integer | – | `+0x0C` (w3) | `+0x0C` (w3) | u32 | – |
| device type | `+0x0C`..`+0x2B`, 32 bytes inline ASCII | `+0x10`..`+0x2F`, 32 bytes inline ASCII | `+0x10` (w4), string id | – | – |
| next gate of the device; the last names the `0x06` | `+0x2C` (w11) | `+0x30` (w12) | `+0x14` (w5) | u32 | `0x0F`, `0x06` |
| device | `+0x30` (w12) | `+0x34` (w13) | `+0x18` (w6) | u32 | `0x06` |
| first pin name; chain through `0x11 +0x0C` | `+0x34` (w13) | `+0x38` (w14) | `+0x1C` (w7) | u32 | `0x11` |
| always 0 | `+0x38` | `+0x3C` | `+0x20` | u32 | – |

### `0x10` FUNCTION INSTANCE (gate instance)

| Field | g14.04 | g14.09–g16.01 | Type | Target |
| --- | --- | --- | --- | --- |
| next gate instance; the last names the `0x07` | `+0x08` (w2) | `+0x08` (w2) | u32 | `0x10`, `0x07` |
| component | `+0x0C` (w3) | `+0x0C` (w3) | u32 | `0x07` |
| always 0 | `+0x10` (w4) | `+0x10` (w4) | u32 | – |
| auxiliary word (§4.10): a string id or a small integer | – | `+0x14` (w5) | u32 | – |
| first pin binding; chain through `0x12 +0x08` | `+0x14` (w5) | `+0x18` (w6) | u32 | `0x12` |
| slot name | `+0x18` (w6) | `+0x1C` (w7) | u32 | string id |
| gate | `+0x1C` (w7) | `+0x20` (w8) | u32 | `0x0F` |
| attributes | `+0x20` (w8) | `+0x24` (w9) | u32 | `0x03` |

### `0x11` FUNCTION PIN DEFINITION (pin name)

| Field | g14.04 | g14.09–g16.01 | Type | Target |
| --- | --- | --- | --- | --- |
| Known values: 1 (most common), 7, 5, 6, 2, 8, 9; byte `+0x03` is sometimes 1; meaning unknown. **Unconfirmed:** pin use code | `+0x02` | `+0x02` | u8 | – |
| pin name | `+0x08` (w2) | `+0x08` (w2) | u32 | string id |
| next pin name; the last names the `0x0F` | `+0x0C` (w3) | `+0x0C` (w3) | u32 | `0x11`, `0x0F` |
| auxiliary word (§4.10) | – | `+0x10` (w4) | u32 | – |
| pin definition | `+0x10` (w4) | `+0x14` (w5) | u32 | `0x08` |
| always 0 | `+0x14` | `+0x18` | u32 | – |

### `0x12` FUNCTION PIN INSTANCE (pin binding)

| Field | g13.00–g13.0C † | g13.10–g13.15 † | g14.04 | g14.09–g16.01 | Type | Target |
| --- | --- | --- | --- | --- | --- | --- |
| next binding; the last names the `0x10` | Unknown | Unknown | `+0x08` (w2) | `+0x08` (w2) | u32 | `0x12`, `0x10` |
| pin name | Unknown | Unknown | `+0x0C` (w3) | `+0x0C` (w3) | u32 | `0x11` |
| pad | Unknown | Unknown | `+0x10` (w4) | `+0x10` (w4) | u32 | `0x32` |
| always 0 | – | – | `+0x14`, `+0x18` | `+0x14`, `+0x18` | u32 | – |
| auxiliary word (§4.10) | – | – | – | `+0x1C` (w7) | u32 | – |

† Not verified against real files.

There is exactly one `0x12` per pad on a component pin chain. The pad names its binding back at `0x32 +0x28`.

## 11.10 Chains

Every chain below ends on the owner's key.

| Owner | Head | Members | Link word in the member | Member's owner word |
| --- | --- | --- | --- | --- |
| `0x2B` | `+0x24` | `0x2D` | `+0x08` | `+0x0C` |
| `0x2B` | `+0x28` | `0x0D` | `+0x0C` | `+0x10` (g14.09–g16.01) |
| `0x2B` | `+0x2C` | `0x32` | `+0x18` | `+0x1C` |
| `0x2B` | `+0x30` | `0x14` | `+0x08` | `+0x0C` |
| `0x2B` | `+0x34` | `0x03`, `0x30` | `+0x08` | `+0x0C` |
| `0x2B` | `+0x38` | `0x28`, `0x0E` | `+0x08` | `+0x0C` |
| `0x2B` | `+0x3C` | `0x24`, `0x28` | `+0x08` | `+0x0C` |
| `0x2B` | `+0x40` | `0x28`, `0x33`, `0x05` | `+0x08` | `+0x0C` |
| `0x2D` | `+0x2C` | `0x14` | `+0x08` | `+0x0C` |
| `0x2D` | `+0x30` | `0x32` | `+0x18` | `+0x1C` |
| `0x2D` | `+0x34` | `0x30`, `0x03` | `+0x08` | `+0x0C` |
| `0x2D` | `+0x38` | `0x24`, `0x28` | `+0x08` | `+0x0C` |
| `0x2D` | `+0x3C` | `0x28`, `0x0E` | `+0x08` | `+0x0C` |
| `0x2D` | `+0x40` | `0x33`, `0x05`, `0x28` | `+0x18` | `+0x1C` |
| `0x2D` | `+0x44` | `0x26` | `+0x08` | `+0x0C` |
| `0x06` | `+0x14` | `0x07` | `+0x08` | `+0x0C` |
| `0x06` | `+0x18` | `0x0F` | next gate word (11.9) | device word (11.9) |
| `0x06` | `+0x1C` | `0x08` | `+0x08` | `+0x0C` |
| `0x06` | `+0x20` | `0x03` | `+0x08` | `+0x0C` |
| `0x07` | `+0x20` | `0x10` | `+0x08` | `+0x0C` |
| `0x07` | `+0x24` | `0x03` | `+0x08` | `+0x0C` |
| `0x07` | `+0x2C` | `0x32` | `+0x34` | `+0x38` |
| `0x0F` | pin-name head (11.9) | `0x11` | `+0x0C` | – |
| `0x10` | binding head (11.9) | `0x12` | `+0x08` | – |
| `0x10` | attribute head (11.9) | `0x03` | `+0x08` | `+0x0C` |
| `0x32` | `+0x3C` | `0x30`, `0x03` | `+0x08` | `+0x0C` |

- A head is 0 when its chain is empty.
- Apart from a placed pad (on its instance's pad chain and its component's pin chain), no record is on two of these chains.
- Keys usually fall along a chain (the newest record is the head), but not always. The `0x2D` instance chain mostly rises.

## 11.11 Pin names, gates and slots

| Item | Path |
| --- | --- |
| Logical pin number of a pad | `0x32 +0x30` → `0x08 +0x10` |
| Pin name of a pad | `0x32 +0x30` → `0x08 +0x14` → `0x11 +0x08`; or `0x32 +0x28` → `0x12 +0x0C` → `0x11 +0x08` |
| Gate of a pin name | the `0x0F` whose pin-name chain holds the `0x11` |
| Gate instance of a pad | the `0x10` whose binding chain holds the pad's `0x12` |
| Gates of a device | `0x06 +0x18` and the gate chain |
| Footprint pin number of a pad | `0x32 +0x24` → `0x0D +0x08` |

Pin use, pin swap codes and gate swap codes: **Unknown.** The `0x11 +0x02` code may be the pin use (**Unconfirmed**).

## 11.12 Auxiliary words

The extra word that some files carry in many record types at once (`0x06 +0x24`, `0x07 +0x14`, `0x08 +0x1C`, `0x0D +0x24` (g14.04: `+0x20`), `0x0F +0x0C`, `0x10 +0x14`, `0x11 +0x10`, `0x12 +0x1C`, `0x2B +0x48`, `0x2D +0x14`, `0x32 +0x14`, and the types of §12 and §13) is the auxiliary word. It is described once, with its value kinds, in §4.10. Meaning: **Unknown.**

## 11.13 Library parts

| Fact | Detail |
| --- | --- |
| Container | `.dra`, `.psm` and `.pad` use the g14.04 record sizes (a `.pad` may also be g15.00) |
| `.psm` | One kind-1 `0x2B` with `0x0D` and `0x32` pins and no `0x2D`. The pins bind their padstack by name (code `0x0050` on the `0x0D` attribute chain). |
| `.dra` | No `0x2B`, `0x0D` or `0x32`. Pins are `0x29` records held by `0x04` records whose net word is the sentinel of header list 0. |
| Design owner | Design-level properties of library parts are owned by the sentinel of header list 10 (§13.4). |

## 11.14 Unknown

- The meaning of `0x2B` kinds 2, 3, 4, 5 and 7 (only kind 1 is tied to packages by its components).
- Lock and placed/unplaced status.
- `0x2D` side code 70 (`0x46`); display-word bits `0x400` and `0x20000000`; bits 8–31 of the octant word.
- `0x06 +0x02`, `0x11 +0x02` (pin use is a candidate).
- `0x32` bytes `+0x01`, `+0x03`; pads with no owner.
- The display word and the auxiliary word (§4.10).
- Every g≤12 and g13.00–g13.15 layout in this section †.

† Not verified against real files.

---

# 12. Connectivity

**Points that are easy to misread**

- Byte 2 of word 0 is the class and byte 3 the subclass on `0x05` and `0x09`, and on the `0x2E` T when it has a layer. On `0x33` byte 2 is always 18 (VIA CLASS) and byte 3 holds flags (§9.1). On the `0x23` ratsnest byte `+0x03` is a connected flag, and `0x04`, `0x1B` carry no class at all.
- Connectivity uses three list shapes: circular member lists that close on their branch, connection lists that end in **0**, and chains that end on their owner. One record can be on several lists through different words.

Connectivity in the file is by reference: which pads, vias, shapes and clines are joined is stated by `0x04` branches, `0x05` clines and `0x09` connections, not by geometry. Offsets are bytes from the start of the record; the type byte is `+0x00`. Coordinates are in design units (§2.8).

## 12.1 The records

| Type | Name | Role | Size g13.00–g13.15 † | g14.04 | g14.09–g16.01 |
| --- | --- | --- | --- | --- | --- |
| `0x1B` | NET | named net; heads its branches, its ratsnest and its properties | 56 | 60 | 60 |
| `0x04` | BRANCH | one group of a net's objects; heads a circular member list | 20 | 20 | 24 |
| `0x05` | CONNECT LINE (cline) | a routed trace made of segments; names its two end objects | 60 | 68 | 68 |
| `0x09` | CONNECTION | joins two copper objects | 44 | 48 | 52 |
| `0x22` | RATSNEST TPOINT | not known to occur (12.10) | 40 | 44 | 44 |
| `0x23` | RATSNEST | one pin pair of a net, with cached end points | 68 (g13.00, g13.04), 84 (g13.0C–g13.15) | 84 | 88 |
| `0x2E` | T | junction where clines meet | 36 | 40 | 40 |
| `0x32` | SYMBOL PIN | pad (§11.8) | 76 | 84 | 84 |
| `0x33` | VIA | via | 72 | 80 | 80 |
| `0x28` | SHAPE | copper shape (§8) | 68 | 76 | 76 |
| `0x0E` | FILLED RECTANGLE | copper rectangle (§6) | 60 | 68 | 68 |
| `0x2C` | GROUP | xnets, differential pairs, classes, regions (12.12) | 36 | 44 | 44 |

† Not verified against real files. g≤12 sizes: **Unknown.**

## 12.2 `0x1B` NET

| Field | g13.00–g13.15 † | g14.04–g16.01 | Type | Target |
| --- | --- | --- | --- | --- |
| Known values: 0, rarely 2; meaning unknown | `+0x01` | `+0x01` | u8 | – |
| next net on header list 5; the last holds the list's sentinel | `+0x08` | `+0x08` (w2) | u32 | `0x1B` |
| name | `+0x0C` | `+0x0C` (w3) | u32 | string id |
| display word (below, §4.10) | Unknown | `+0x10` (w4) | u32 | – |
| flags (below) | Unknown | `+0x14` (w5) | u32 | – |
| auxiliary word (§4.10): a string id in some files, else 0 | Unknown | `+0x18` (w6) | u32 | – |
| first branch; chain through `0x04 +0x08`, closes on the net | `+0x18` | `+0x1C` (w7) | u32 | `0x04` |
| first ratsnest pair; chain through `0x23 +0x08`, closes on the net | Unknown | `+0x20` (w8) | u32 | `0x23` |
| properties (§13) | Unknown | `+0x24` (w9) | u32 | `0x03` |
| relation or group membership | Unknown | `+0x28` (w10) | u32 | `0x26`, `0x2C` |
| electrical constraint set (rare) | Unknown | `+0x2C` (w11) | u32 | `0x1E` |
| always 0 | – | `+0x30`..`+0x38` | u32 | – |

† Not verified against real files.

A net with no branch has `+0x1C` = 0. A net with no pin pairs has `+0x20` = 0.

### Display word (`+0x10`)

`+0x10` of `0x1B` is the display word shared by many types (§4.10): usually 0; when non-zero, bit `0x20` is set and bits 16–23 usually hold a byte (**Unconfirmed:** own colour and its colour-wheel slot). The same word sits at `+0x10` of `0x05`, `0x23` (g14.04: `+0x0C`), `0x2D`, `0x32` and `0x33`.

### Flags (`+0x14`)

Known bits, most common first: `0x200`, `0x2`, `0x80`, `0x10000`, `0x100`; rarer: `0x4000`, `0x800`, `0x8000`, `0x200000`, `0x80000`, `0x4`, `0x1000`, `0x2000`, `0x20000`. g16.01 adds `0x1` and `0x40000`. Meaning: **Unknown.**

## 12.3 `0x04` BRANCH and member lists

| Field | g13.00–g13.15, g14.04 (20 bytes) | g14.09–g16.01 (24 bytes) | Type | Target |
| --- | --- | --- | --- | --- |
| bytes `+0x01..+0x03` | always 0 | always 0 | u8 | – |
| next branch of the net; the last names the net | `+0x08` | `+0x08` (w2) | u32 | `0x04`, `0x1B` |
| net | `+0x0C` | `+0x0C` (w3) | u32 | `0x1B`, or the sentinel of header list 0 |
| first member | `+0x10` | `+0x10` (w4) | u32 | member |
| always 0 | – | `+0x14` (w5) | u32 | – |

Rules for member lists:

| Rule | Detail |
| --- | --- |
| Linking | Each member's `+0x08` names the next member. The last member's `+0x08` names the branch: the list is circular. |
| Back pointer | Each member's `+0x0C` names its branch. |
| Member types | `0x33` vias (most common), `0x05` clines, `0x32` pads, `0x28` shapes, `0x2E` Ts, `0x0E` rectangles (rare). |
| One list each | Every member is on exactly one member list. |
| No empty branch | No branch has `+0x10` = 0. A branch never names itself. |
| Branches per net | Most nets with branches have one; some have many. |
| Pins per branch | Usually 1 or 2; sometimes more. |

Branches whose net word holds the sentinel of header list 0 (101, 4097 or 1, §2.3) are not on any net. They are on header list 0 and hold unconnected vias and clines (known in g14.09, g14.14, g15.00 and g16.01). In `.dra` files the `0x04` records on that list hold the stand-alone pins (`0x29`).

Allegro's DBDoctor expects one branch per connected piece of a net: a branch holding one disconnected object is legal, and its repair adds a branch rather than copper.

## 12.4 How each object reaches its net

| Object | Word | Path |
| --- | --- | --- |
| `0x32` pad | `+0x0C` | → `0x04 +0x0C` → `0x1B` |
| `0x33` via | `+0x0C` | → `0x04` → `0x1B`. A template via of a via-structure definition names the `0x2B` instead and has no net. |
| `0x05` cline | `+0x0C` | → `0x04` → `0x1B` |
| `0x2E` T | `+0x0C` | → `0x04` → `0x1B` |
| `0x28` copper shape | `+0x0C` | → `0x04` → `0x1B`. Only some shapes name a branch; the others name their owning `0x2D` or `0x2B`, or hold a list sentinel (§8). |
| `0x0E` copper rectangle | `+0x0C` | → `0x04` when it is a branch member |
| `0x09` connection | – | none; its net is that of its end objects |
| `0x23` ratsnest | `+0x08` chain | the chain closes on the `0x1B` |
| segments `0x15`–`0x17`, `0x01` | `+0x0C` | → parent `0x05` or `0x28` (§6) |

## 12.5 `0x05` CONNECT LINE (cline)

| Field | g13.00–g13.15 † | g14.04–g16.01 | Type | Target |
| --- | --- | --- | --- | --- |
| class 6 (ETCH), layer subclass | `+0x02`, `+0x03` | `+0x02`, `+0x03` | u8 | – |
| next branch member | `+0x08` | `+0x08` (w2) | u32 | member, `0x04` |
| branch | `+0x0C` | `+0x0C` (w3) | u32 | `0x04` |
| display word (§4.10); also `0x8000` (often) and `0x80` (rare) | Unknown | `+0x10` (w4) | u32 | – |
| auxiliary word (§4.10) | Unknown | `+0x14` (w5) | u32 | – |
| via-structure chain: next object, owning instance (§11.5) | Unknown | `+0x18` (w6), `+0x1C` (w7) | u32 | `0x33`/`0x05`/`0x2D`, `0x2D` |
| entry 0 header: usually 0; rarely `0x1FC` | Unknown | `+0x20` (w8) | u32 | – |
| end object 0 | `+0x1C` | `+0x24` (w9) | u32 | `0x33`, `0x32`, `0x28`, `0x2E`, `0x0E` |
| next connection on end 0's list | `+0x20` | `+0x28` (w10) | u32 | `0x09`, `0x05`, 0 |
| entry 1 header: usually 0; `0x200`/`0x202` on the clines whose entry 0 header is `0x1FC` | Unknown | `+0x2C` (w11) | u32 | – |
| end object 1 | `+0x28` | `+0x30` (w12) | u32 | as end 0 |
| next connection on end 1's list | `+0x2C` | `+0x34` (w13) | u32 | `0x09`, `0x05`, 0 |
| first segment; the segment ring closes on the cline | `+0x30` | `+0x38` (w14) | u32 | `0x15`, `0x16`, `0x17`, `0x01` |
| properties | Unknown | `+0x3C` (w15) | u32 | `0x03` |
| relation chain head, or 0 (usually 0) | Unknown | `+0x40` (w16) | u32 | `0x26` |

† Not verified against real files.

A cline never names another cline as an end. End types: vias, pads, shapes, Ts and, rarely, rectangles.

## 12.6 `0x09` CONNECTION

A connection joins two copper objects and sits on the connection list of each.

| Field | g13.00–g13.15 † | g14.04 | g14.09–g16.01 | Type | Target |
| --- | --- | --- | --- | --- | --- |
| class 6 (ETCH), layer subclass | `+0x02`, `+0x03` | `+0x02`, `+0x03` | `+0x02`, `+0x03` | u8 | – |
| always 0 | Unknown | `+0x08`..`+0x18` | `+0x08`..`+0x1C` | u32 | – |
| end object 0 | `+0x18` | `+0x1C` (w7) | `+0x20` (w8) | u32 | `0x33`, `0x28`, `0x32`, `0x0E` |
| next connection on end 0's list | `+0x1C` | `+0x20` (w8) | `+0x24` (w9) | u32 | `0x09`, `0x05`, 0 |
| always 0 | Unknown | `+0x24` | `+0x28` | u32 | – |
| end object 1 | `+0x24` | `+0x28` (w10) | `+0x2C` (w11) | u32 | as end 0 |
| next connection on end 1's list | `+0x28` | `+0x2C` (w11) | `+0x30` (w12) | u32 | `0x09`, `0x05`, 0 |

† Not verified against real files.

End types: mostly vias and shapes; sometimes pads; rarely rectangles. A `0x09` is not a branch member (`+0x08` and `+0x0C` are 0). DBDoctor checks that the two objects of a connection really meet.

## 12.7 Connection lists on pads, vias, shapes, Ts and rectangles

| Object | Head word g14.04–g16.01 | g13.00–g13.15 † |
| --- | --- | --- |
| `0x32` pad | `+0x20` (w8) | Unknown |
| `0x28` shape | `+0x20` (w8) | `+0x18` |
| `0x0E` rectangle | `+0x20` (w8) | Unknown |
| `0x33` via | `+0x28` (w10) | `+0x20` |
| `0x2E` T | `+0x20` (w8); holds clines only | Unknown |

† Not verified against real files.

Rules:

1. A non-zero head names a `0x09` or a `0x05`.
2. To step along an object's list, take the node's entry whose end word names the object, and follow that entry's chain word. Never assume entry 0.
3. The list ends at **0**, not at the object.
4. Every end of every `0x09` and `0x05` is on its object's list (a cline whose two ends name the same shape appears once).
5. A head is 0 when the object has no connection (common for pads and shapes; rare for vias).

Do not find connections by scanning for a matching key: coordinates in bounding boxes collide with real keys.

## 12.8 `0x2E` T

| Offset g14.04–g16.01 | Type | Field | Target |
| --- | --- | --- | --- |
| `+0x02`, `+0x03` | u8 | class 6 (ETCH) and layer subclass, or 0/0 | – |
| `+0x08` (w2) | u32 | next branch member | member, `0x04` |
| `+0x0C` (w3) | u32 | branch | `0x04` |
| `+0x10` (w4) | u32 | display word (§4.10). Known values: 0, `0x100` (common), `0x20`, `0x120`; meaning unknown | – |
| `+0x14` (w5) | u32 | auxiliary word (§4.10) | – |
| `+0x18` (w6), `+0x1C` (w7) | i32 | junction x, y | – |
| `+0x20` (w8) | u32 | connection list head; holds only clines (2 or more per T) | `0x05` |
| `+0x24` (w9) | u32 | always 0 | – |

A T is a branch member. It needs no `0x09`.

## 12.9 `0x23` RATSNEST

One pin pair of a net. Each pair is on three lists: the net's chain and the ratsnest list of each of its two pads.

| Field | g14.04 (84 bytes) | g14.09–g16.01 (88 bytes) | Type | Target |
| --- | --- | --- | --- | --- |
| Known values: 0, 1, 2, 3 (1 most common); meaning unknown | `+0x02` | `+0x02` | u8 | – |
| connected: 1 when both pads are on one branch, 0 when not | `+0x03` | `+0x03` | u8 | – |
| next pair of the net; the last names the `0x1B` | `+0x08` (w2) | `+0x08` (w2) | u32 | `0x23`, `0x1B` |
| 0 (g16.01 sometimes holds memory-address-like values) | – | `+0x0C` (w3) | u32 | – |
| display word (§4.10) | `+0x0C` (w3) | `+0x10` (w4) | u32 | – |
| `0x100`; bits `0x20000` or `0x1000000` mark a second point pair; `0x1`, `0x2` rare | `+0x10` (w4) | `+0x14` (w5) | u32 | – |
| pad A | `+0x14` (w5) | `+0x18` (w6) | u32 | `0x32` |
| next pair on pad A's list | `+0x18` (w6) | `+0x1C` (w7) | u32 | `0x23`, 0 |
| pad B | `+0x1C` (w7) | `+0x20` (w8) | u32 | `0x32` |
| next pair on pad B's list | `+0x20` (w8) | `+0x24` (w9) | u32 | `0x23`, 0 |
| end A x, y | `+0x24`, `+0x28` | `+0x28` (w10), `+0x2C` (w11) | i32 | – |
| end B x, y | `+0x2C`, `+0x30` | `+0x30` (w12), `+0x34` (w13) | i32 | – |
| second point pair, or 0 | `+0x34`..`+0x40` | `+0x38`..`+0x44` | i32 ×4 | – |
| always 0 | `+0x44`..`+0x50` | `+0x48`..`+0x54` | u32 | – |

g13.00–g13.15 layouts: **Unknown** †.

† Not verified against real files.

- A pad's own list starts at `0x32 +0x2C`. To step along it, follow the pair's "next on pad A" word if pad A is this pad, else the "next on pad B" word. The list ends at 0, never at the pad, in g14.04 as in later families.
- The connected flag at `+0x03` agrees with the branch test (both pads on one branch).
- The end points are cached pad positions: almost always inside the pad's box, usually within 2 design units of its centre.
- The second point pair is rare. It is present exactly when bit `0x20000` or `0x1000000` is set. **Unconfirmed:** a T-point of the rat. Its exact meaning is **Unknown.**
- Not every net has pairs.
- DBDoctor builds a net's pin roster from this chain and compares it with the routed connectivity; it reports `SPMHDB-43 Ratsnest lines are out of date` when they disagree.

## 12.10 `0x22` RATSNEST TPOINT

`0x22` records are not known to occur. Its layout is **Unknown.** DBDoctor's net schedule accepts only `0x22` and `0x32` entries.

## 12.11 The net schedule

DBDoctor builds a schedule for each net at load: an indexed sequence of the net's pins, where one null entry separates groups (connected pieces) and two nulls end it. It marks visited entries with bit `0x2000` and clears the mark in the same pass. The schedule and the `0x2000` mark are never stored: no flag word of a stored `0x32` has `0x2000` set.

## 12.12 `0x2C` GROUP kinds

Byte `+0x02` of a `0x2C` is its kind. The complete kind table, with containers and members, is in §5b.15. The kinds that matter for connectivity:

| Kind | Meaning | Members |
| --- | --- | --- |
| `0x02` | Xnet | nets, in a `0x37` |
| `0x03` | differential pair | 2 nets or Xnets, in a `0x3C` |
| `0x05` | pin pair | exactly 2 `0x32` pins, in a `0x3C`; `+0x0C` names the net |
| `0x06` | match group | nets, Xnets, pin pairs, in a `0x37` |
| `0x0C` | dynamic-shape descriptor | the net and its generated fills, in a `0x37` |
| `0x15` | net class; domain flags in property `0x01A2` (2 physical, 4 spacing, 8 electrical) | nets and groups, in a `0x37` |
| `0x1E` | net group | nets, Xnets, diff pairs, in a `0x37` |

Record fields: §5b.15. `+0x28` (w10) is the auxiliary word (§4.10).

How Allegro forms an xnet (through series parts) is **Unknown**; the file stores the result as a kind-`0x02` group of nets. Modules (design reuse) and test points have no record of their own that is known: **Unknown.**

## 12.13 Edges added to objects by via structures

Vias, clines and shapes placed by a via-structure instance carry two more words (§11.5): `+0x18` next object of the instance (the last names the `0x2D`) and `+0x1C` the owning `0x2D`. They are zero on all other objects.

| Object | Words |
| --- | --- |
| `0x33` | `+0x18`, `+0x1C` |
| `0x05` | `+0x18`, `+0x1C` |
| `0x28` | `+0x18`, `+0x1C` |

`0x33` also heads a property chain at `+0x30` and names a relation at `+0x34`. Its padstack is at `+0x2C` (§10).

## 12.14 Pointer summary

| From | Word g14.09–g16.01 | g14.04 if different | To |
| --- | --- | --- | --- |
| `0x1B` | `+0x08` | | `0x1B` (header list 5) |
| `0x1B` | `+0x1C` | | `0x04` |
| `0x1B` | `+0x20` | | `0x23` |
| `0x1B` | `+0x24` | | `0x03` |
| `0x1B` | `+0x28` | | `0x26`, `0x2C` |
| `0x04` | `+0x08` | | `0x04` / net |
| `0x04` | `+0x0C` | | `0x1B` / list-0 sentinel |
| `0x04` | `+0x10` | | `0x33`, `0x05`, `0x32`, `0x28`, `0x2E`, `0x0E` |
| member | `+0x08` | | member / branch |
| member | `+0x0C` | | `0x04` |
| `0x05` | `+0x24`, `+0x30` | | ends |
| `0x05` | `+0x28`, `+0x34` | | `0x09`, `0x05` |
| `0x05` | `+0x38` | | segment |
| `0x05` | `+0x3C` | | `0x03` |
| `0x05` | `+0x40` | | `0x26` |
| `0x09` | `+0x20`, `+0x2C` | `+0x1C`, `+0x28` | ends |
| `0x09` | `+0x24`, `+0x30` | `+0x20`, `+0x2C` | `0x09`, `0x05` |
| `0x32`, `0x28`, `0x0E`, `0x2E` | `+0x20` | | `0x09`, `0x05` |
| `0x33` | `+0x28` | | `0x09`, `0x05` |
| `0x32` | `+0x2C` | | `0x23` |
| `0x23` | `+0x08` | | `0x23` / net |
| `0x23` | `+0x18`, `+0x20` | `+0x14`, `+0x1C` | `0x32` |
| `0x23` | `+0x1C`, `+0x24` | `+0x18`, `+0x20` | `0x23` |
| `0x2E` | `+0x20` | | `0x05` |
| `0x2C` | `+0x1C`, `+0x20`, `+0x24` | | `0x37`/`0x3C`, `0x03`, `0x26` |

## 12.15 Unknown

- The layout of `0x22`.
- `0x1B +0x14` flags; `0x1B` byte `+0x01`.
- `0x05 +0x20`/`+0x2C` values `0x1FC`, `0x200`, `0x202`; display-word bits `0x8000`, `0x80` on clines.
- `0x23` byte `+0x02`; the second point pair; `+0x14` bits.
- `0x2E +0x10`.
- `0x2C` kinds marked Unknown.
- The display word and the auxiliary word (§4.10).
- Every g≤12 and g13.00–g13.15 layout †.

† Not verified against real files.

---

# 13. Properties

**Points that are easy to misread**

- From g14.04 on, `0x03` is `[0x03 | code<<16][key][next][owner]`, then the subtype, which is the byte at `+0x10`; the byte at `+0x11` is a separate flag byte (0x04, 0x01 or 0x10 on some codes), not part of the subtype; the u16 at `+0x12` is the length; then word 5 and the value. Word 5 (`+0x14`) is the auxiliary word (§4.10): usually 0, and non-zero almost only in files that carry auxiliary words; no subtype stores its value there, and subtype 0x65 has no value at all. 0x68 is the only text subtype; 0x6B, 0x6E, 0x71 and 0x73 are length-counted binary. The chain can run through `0x30` texts before it reaches the owner. Before g14.04 the layout is **Unknown** †.
- On `0x03`, bytes 2 and 3 of word 0 are one u16, the property code.

† Not verified against real files.

A property is an `0x03` ATTRIBUTE record. It carries a code, a value type (subtype), a value, and links to the object it belongs to. Built-in codes have fixed numbers and no name in the file. User-defined codes start at 16000 and are named in a dictionary table. Offsets are bytes from the start of the record; the type byte is `+0x00`.

## 13.1 Record layout

| Offset g14.04–g16.01 | g13.00–g13.15 † | Type | Field |
| --- | --- | --- | --- |
| `+0x00` | `+0x00` | u8 | type `0x03` |
| `+0x01` | `+0x01` | u8 | always 0 |
| `+0x02` | `+0x02` | u16 | property code |
| `+0x04` (w1) | `+0x04` | u32 | key |
| `+0x08` (w2) | `+0x08` | u32 | chain: the previous property of the same owner; the oldest names the owner (13.3) |
| `+0x0C` (w3) | – | u32 | owner (13.3) |
| `+0x10` | `+0x0C` | u8 | subtype (13.2) |
| `+0x11` | `+0x0D` | u8 | Known values: 0; 0x04 on some codes (13.2); 0x01 and 0x10 rarely; meaning unknown |
| `+0x12` | `+0x0E` | u16 | length of a text or binary value in bytes (text: NUL included); 0 for fixed-size values |
| `+0x14` (w5) | – | u32 | auxiliary word (§4.10): usually 0; often non-zero in files that carry auxiliary words, rarely elsewhere |
| `+0x18` (w6) | `+0x10` | – | value, per subtype |

† Not verified against real files.

Record size = 24 + payload (13.2) from g14.04 on. Before g14.04 the header is 16 bytes †.

## 13.2 Subtypes

| Subtype | Payload bytes | Value |
| --- | --- | --- |
| `0x64` | 4 | signed or unsigned integer: counts, enumerations, millidegrees, Unix timestamps |
| `0x65` | 0 | none: the property's presence is the value |
| `0x66` | 4 | signed length in design units (§2.8) |
| `0x67` | 4 | Known values: `0x0D000001`, `0x0D000000` (code `0x015C`); meaning unknown |
| `0x68` | ceil4(length) | NUL-terminated text; `length` counts the NUL; NUL padding to 4 bytes |
| `0x69` | 8 | two u32 words. **Unconfirmed:** an IEEE double stored high word first (for example `0x41A22AE1 00000000` = 152,400,000.0 and `0x3F50624D …` ≈ 0.001) |
| `0x6A` | 4 | string-table id (§3) |
| `0x6B` | ceil4(length) | length-counted binary; meaning unknown |
| `0x6C` | 4 + 4·n | u32 n, then n u32 values; meaning unknown |
| `0x6E` | ceil4(length) | length-counted binary; meaning unknown |
| `0x70` | 4 + x1 + 4·x0 | u16 x0, u16 x1, then data; meaning unknown. Code `0x0026` on vias and pads uses it. |
| `0x71` | ceil4(length) | length-counted binary, not printable text; the last counted byte is almost always 0; meaning unknown |
| `0x73` | ceil4(length) | length-counted binary; meaning unknown |
| `0x74` | 4 + x1 + 4·x0 | as `0x70`; meaning unknown |

Subtypes `0x6D`, `0x6F`, `0x72`, `0x75`–`0x78` and `0xF6` are not known to occur. A file that contains one cannot be sized from this table.

Flag byte (`+0x11`) 0x04 occurs on codes `0x001A`, `0x0027`, `0x0037`, `0x003D`, `0x0052`, `0x0055`, `0x0078`, `0x00EA`, `0x0147`, `0x016B` and several user codes, usually on every record of the code. 0x01 occurs with subtype 0x6A on code `0x0063`; 0x10 with subtype 0x64 on code `0x0078`. Meaning: **Unknown.**

Do not read an integer value as a string id, even when a string with that id exists.

## 13.3 How properties hang off their owner

Each owner has a head word. The head names the newest property; each property's `+0x08` names the previous one; the oldest names the owner. Some owners mix `0x30` texts into the same chain. Every property's `+0x0C` names the owner, and following `+0x08` (through any `0x30`) always ends on that same owner.

| Owner | Head word | Mixed with |
| --- | --- | --- |
| design (13.4) | header word `0x90` (g14.04–g14.14 and library parts), `0x11C` (g15.00–g16.01) | `0x30` texts of header list 10 (g14.04–g14.14 only) |
| `0x06` device | `+0x20` | – |
| `0x07` component | `+0x24` | – |
| `0x10` gate instance | `+0x20` (g14.04), `+0x24` (g14.09–g16.01) | – |
| `0x2B` symbol definition | `+0x34` | `0x30` |
| `0x2D` placed symbol | `+0x34` | `0x30` |
| `0x0D` footprint pin | `+0x1C` (g14.04), `+0x20` (g14.09–g16.01) | – |
| `0x32` pad | `+0x3C` | `0x30` |
| `0x1B` net | `+0x24` | – |
| `0x2C` group | `+0x20` | – |
| `0x05` cline | `+0x3C` | – |
| `0x33` via | `+0x30` | – |
| `0x28` shape | `+0x30` | `0x30` |
| `0x0E` filled rectangle | `+0x34` | – |
| `0x14` line | `+0x1C` | – |
| `0x1E` electrical constraint set | `+0x10` (the head's owner word names the set) | – |
| `0x1C` padstack | `+0x18` | – |
| scoped owner (13.6) | – | – |

† Not verified against real files.

Other owners, with the head word given in their own sections: `0x0A` `+0x44` (g14.04: `+0x40`, §5a), `0x1D` `+0x10` and `0x1F` `+0x14` (§14), `0x24` `+0x28`, `0x26` `+0x14`, `0x30` `+0x28` (g14.04: `+0x24`) and `0x34` `+0x1C` (§5b).

## 13.4 Design-level properties

Design-level properties are owned by a value that is not a record key: the sentinel of a header list (§2.3).

| Files | Owner value | Header word with the owner | Header word with the newest property |
| --- | --- | --- | --- |
| g14.04, g14.09, g14.14 `.brd`; `.dra`, `.psm`; g14.04 `.pad` | sentinel of list 10 (`B + 10`: 111, 11 or 4,107) | `0x8C` | `0x90` |
| g15.00, g15.02, g16.01 `.brd`; g15.00 `.pad` | sentinel of list 23 (`B + 23`: 124, 4,120 or 24) | `0x118` | `0x11C` |

A file has exactly one design chain. On g14.04–g14.14 list 10 also carries free texts (`0x30`), so the chain runs through them.

## 13.5 User-defined properties

| Fact | Detail |
| --- | --- |
| Code | 16000 + n, where n is a row of the dictionary |
| Dictionary | the `0x36` table with discriminator 0x02 (§5b); at most one per file |
| Capacity | u32 at `+0x10`; sizes the table (25, 50 or 100) |
| Count | u32 at `+0x14`; named rows ≤ count ≤ capacity |
| Rows | start at `+0x24` (g14.09–g16.01) or `+0x20` (g14.04); 108 bytes each |
| Row `+0x00` | name, NUL-terminated, 32 bytes |
| Resolution | a user code usually names a named row below the count. It may name a named row between count and capacity, and user-code records may occur in a file with no dictionary |

The value of a user property is an ordinary `0x03` record of any subtype.

## 13.6 Scoped owners

Some properties are owned by an id that is not a record key and not the design owner. That id is the first word of a 20-byte row of a `0x36` table with discriminator 0x0F (§5b, §14). Code `0x01A1` is often owned this way; codes `0x01A0`, `0x01D5`, `0x01D8`, `0x01DA`, `0x01DB`, `0x01E1`, `0x01F0` rarely.

## 13.7 Named codes

Names in this table are Allegro property names. "Owners" are the known owner types (13.8).

| Code | Name | Subtype | Owners |
| --- | --- | --- | --- |
| `0x0002` | VALUE | `0x68` | `0x06` |
| `0x0005` | PART NUMBER | `0x68` | `0x06` |
| `0x0018` | alternate footprint list | `0x68` | `0x06` |
| `0x0027` | VOLTAGE | `0x68` | `0x1B` |
| `0x0049` | PROPAGATION_DELAY | `0x6A` | `0x1B`, `0x2C`, `0x1E` |
| `0x005C` | MIN_NECK_WIDTH | `0x66` | `0x2C`, `0x1B`, `0x1E` |
| `0x0063` | RELATIVE_PROPAGATION_DELAY | `0x6A` | `0x26`, `0x2C`, `0x1E` |
| `0x0065` | DIFFP_PRIMARY_GAP | `0x66` | `0x2C`, `0x1E` |
| `0x006F` | DIFFP_PHASE_TOL | `0x68` | `0x2C`, `0x1E` |
| `0x0079` | MAX_VIA_COUNT | `0x64` | `0x1E` |
| `0x007A` | DIFFERENTIAL_PAIR | `0x68` | `0x1B` |
| `0x00C4` | device class | `0x68` | `0x06` |
| `0x0119` | DFA_DEV_CLASS | `0x68` | `0x2B` (`.brd`), design (symbol files) |
| `0x011E` | TOTAL_ETCH_LENGTH (text `MIN:MAX`) | `0x68` | `0x2C`, `0x1B`, `0x1E` |
| `0x014A` | last-modified time, Unix seconds | `0x64` | `0x2B`, design |
| `0x0168` | DYN_FIXED_THERM_WIDTH | `0x66` | design, `0x2C` |
| `0x01D3` | SMDPIN_TO_SMDPIN_SPACING | `0x66` | `0x2C`, `0x1B` |
| `0x01D5` | LINE_TO_SMDPIN_SPACING | `0x66` | `0x2C`, `0x1B` |
| `0x01D8` | LINE_TO_THRUVIA_SPACING | `0x66` | `0x2C`, `0x1B` |
| `0x01DA` | LINE_TO_LINE_SPACING | `0x66` | `0x1B`, `0x2C` |
| `0x01DB` | LINE_TO_SHAPE_SPACING | `0x66` | `0x2C`, `0x1B` |
| `0x01E1` | BBV_TO_LINE_SPACING | `0x66` | `0x1B`, `0x2C` |
| `0x01F0` | LINE_TO_TESTVIA_SPACING | `0x66` | `0x2C`, `0x1B` |
| `0x01FB` | MAXIMUM_NECK_LENGTH | `0x66` | `0x2C`, `0x1B` |
| `0x0228` | SN_SHAPE_TO_SMDPIN_SPACING | `0x66` | `0x2C`, `0x1B` |
| `0x0250` | MECH_PIN_TO_MECH_PIN_SPACING | `0x66` | design, `0x2D`, `0x2B` |
| `0x0261` | MECH_PIN_TO_CONDUCTOR_SPACING | `0x66` | design, `0x2D`, `0x2B` |
| `0x026D` | MVIA_TO_LINE_SPACING | `0x66` | `0x1B`, `0x2C` |
| `0x02DC` | last-modified user login | `0x68` | design |
| `0x02F8` | MIN_METAL_SPACING | `0x66` | design |
| `0x0354` | MINIMUM_LINE_TO_LINE_ANGLE | `0x64` | design |
| `0x0355` | MINIMUM_LINE_TO_SHAPE_ANGLE | `0x64` | design |
| `0x0356` | MINIMUM_LINE_TO_PAD_ANGLE | `0x64` | design |
| `0x0357` | MINIMUM_SHAPE_EDGE_ANGLE | `0x64` | design |
| `0x0389` | CDS_DI_CONTROL_MASK | `0x64` | design |
| `0x0752` | PAD_CLINE_TOUCH_CONNECTIONS | `0x65` | Unknown |
| `0x0794` | DFF_MAX_VIA_ALGN_TOL | `0x66` | design |
| `0x08C8` | MAX_RSS_FIBERWEAVE_ANGLE | `0x64` | design |
| `0x08C9` | MAX_RSS_FIBERWEAVE_IGNORE_LEN | `0x66` | design |
| `0x08D0` | DP_PHASE_TUNE_LEN_TOL | `0x66` | design |
| `0x08D1` | DP_PHASE_TUNE_SPC_TOL | `0x66` | design |
| `0x08D2` | DP_PHASE_TUNE_ANG_TOL | `0x64` | design |

Codes with a known role but no known Allegro name:

| Code | Role | Subtype | Owners |
| --- | --- | --- | --- |
| `0x0037` | path text with `:` separators; every net and gate instance | `0x68` (flag byte 0x04) | `0x10`, `0x1B`, `0x2C` |
| `0x004D` | padstack file path | `0x68` | `0x1C`, `0x2B` |
| `0x0050` | padstack name of a footprint pin (symbol files) | `0x68` | `0x0D` |
| `0x0077` | electrical constraint-set name | `0x6A` | `0x2C`, `0x1B` |
| `0x0088` | an upper-case identifier ending in a number; very common | `0x68` | `0x14`, `0x33`, `0x28` |
| `0x010F` | minimum height | `0x66` | `0x28`, `0x0E` |
| `0x0110` | maximum height (package height on place-bound areas) | `0x66` | `0x28`, `0x0E` |
| `0x0157`, `0x0159`, `0x078C` | design options; present = on | `0x65` | design |
| `0x01A0` | physical constraint-set name | `0x6A` | `0x1B`, `0x2C` |
| `0x01A1` | spacing constraint-set name | `0x6A` | scoped, `0x2C`, `0x1B` |
| `0x01A2` | net-class domains: 2 physical, 4 spacing, 8 electrical | `0x64` | `0x2C` |
| `0x0293` | keepout category text | `0x68` | `0x28`, `0x14`, `0x2D` |
| `0x0296` | object name | `0x68` | `0x33`, `0x28`, `0x07` |
| `0x0345` | 3D model: file name followed by seven comma-separated numbers | `0x68` | `0x2B` |
| `0x034F` | bend parameters (`TYPE=…, INNER_RADIUS=…`) | `0x68` | `0x14` |
| `0x037D` | rigid-flex zone stack-up id | `0x64` | `0x2C` |

`0x0752` and `0x01A9` (a property DBDoctor removes from pins) are not known to occur.

## 13.8 Built-in codes

The known built-in codes. In the Subtype column, `0x4nn`, `0x1nn` and `0x10nn` mean subtype `0xnn` with flag byte `+0x11` = 0x04, 0x01 or 0x10; a code with more than one entry may use any of them. "Owners" lists the known owner types, commonest first; "design" is the design owner (13.4); "scoped" an owner of 13.6.

| Code | Subtype | Owners |
| --- | --- | --- |
| `0x0000` | 0x65 | 0x05 |
| `0x0001` | 0x65 | 0x05 |
| `0x0002` | 0x68 | 0x06 |
| `0x0003` | 0x68 | 0x06 |
| `0x0005` | 0x68 | 0x06 |
| `0x0007` | 0x64 | 0x2C |
| `0x0008` | 0x66 | 0x2C |
| `0x000A` | 0x66 | 0x2C |
| `0x000B` | 0x66 | 0x2C |
| `0x000C` | 0x64 | 0x2C |
| `0x000D` | 0x64 | 0x2C |
| `0x000E` | 0x64 | 0x2C |
| `0x0010` | 0x64 | design |
| `0x0016` | 0x69 | design |
| `0x0017` | 0x68 | 0x06 |
| `0x0018` | 0x68 | 0x06 |
| `0x001A` | 0x468,0x68 | 0x10, 0x07 |
| `0x001B` | 0x65 | 0x1B |
| `0x0020` | 0x465 | 0x10 |
| `0x0025` | 0x65 | 0x28 |
| `0x0026` | 0x70 | 0x33, 0x32, scoped |
| `0x0027` | 0x68,0x468 | 0x1B, 0x07 |
| `0x0028` | 0x65 | 0x28 |
| `0x0029` | 0x465 | 0x10 |
| `0x002B` | 0x65 | 0x1B |
| `0x002D` | 0x70 | 0x32 |
| `0x0037` | 0x468,0x68 | 0x10, 0x1B, 0x2C |
| `0x003A` | 0x68 | 0x1E |
| `0x003C` | 0x66 | 0x1E |
| `0x003D` | 0x46A,0x6A | 0x1B |
| `0x003F` | 0x65 | 0x14, 0x28, 0x33 |
| `0x0044` | 0x65 | 0x1B |
| `0x0046` | 0x70 | 0x32 |
| `0x0048` | 0x70 | 0x32 |
| `0x0049` | 0x6A | 0x1B, 0x2C, 0x1E |
| `0x004A` | 0x65 | 0x1B |
| `0x004C` | 0x65 | 0x32, 0x33 |
| `0x004D` | 0x68 | 0x1C, 0x2B |
| `0x004E` | 0x68 | 0x2B |
| `0x004F` | 0x68 | 0x2B |
| `0x0050` | 0x68 | 0x0D |
| `0x0051` | 0x68 | 0x32 |
| `0x0052` | 0x468,0x68 | design |
| `0x0055` | 0x66,0x466 | 0x1B, 0x2C, 0x1E |
| `0x0056` | 0x65 | 0x1B |
| `0x0057` | 0x64 | 0x1B, 0x2C |
| `0x0058` | 0x66 | 0x1B |
| `0x0059` | 0x65 | 0x2D |
| `0x005B` | 0x68 | 0x1B, 0x2C |
| `0x005C` | 0x66 | 0x2C, 0x1B, 0x1E |
| `0x005D` | 0x64 | 0x1B |
| `0x005E` | 0x66 | 0x1B, 0x2C |
| `0x005F` | 0x66 | 0x1B |
| `0x0060` | 0x66 | design |
| `0x0061` | 0x66 | design |
| `0x0062` | 0x68 | 0x1E |
| `0x0063` | 0x6A,0x16A | 0x26, 0x2C, 0x1E |
| `0x0065` | 0x66 | 0x2C, 0x1E |
| `0x0066` | 0x66 | 0x2C, 0x1E |
| `0x0067` | 0x65 | design |
| `0x0068` | 0x66 | 0x2C, 0x1E |
| `0x0069` | 0x66 | 0x2C, 0x1E |
| `0x006C` | 0x66 | 0x2C, 0x1E, 0x1B |
| `0x006D` | 0x64 | 0x2C, 0x1E |
| `0x006F` | 0x68 | 0x2C, 0x1E, scoped |
| `0x0075` | 0x65 | design |
| `0x0077` | 0x6A | 0x2C, 0x1B |
| `0x0078` | 0x64,0x1064,0x464 | 0x1B, 0x1E, 0x2C |
| `0x0079` | 0x64 | 0x1E |
| `0x007A` | 0x68 | 0x1B |
| `0x007B` | 0x65 | 0x1B |
| `0x007C` | 0x66 | 0x2C, 0x1E |
| `0x007E` | 0x68 | 0x0A |
| `0x007F` | 0x68,0x468 | 0x07, 0x06 |
| `0x0080` | 0x65 | design |
| `0x0083` | 0x64 | 0x2C |
| `0x0084` | 0x64 | 0x2C |
| `0x0085` | 0x64 | 0x2C |
| `0x0086` | 0x66 | 0x2C |
| `0x0087` | 0x68 | design |
| `0x0088` | 0x68 | 0x14, 0x33, 0x28 |
| `0x008B` | 0x70 | 0x33, 0x32 |
| `0x008C` | 0x66 | 0x05, 0x0E, 0x28 |
| `0x008E` | 0x64 | 0x2C |
| `0x008F` | 0x64 | 0x2C |
| `0x0090` | 0x64 | 0x2C |
| `0x0091` | 0x66 | 0x2C |
| `0x00AE` | 0x64 | design |
| `0x00AF` | 0x64 | design |
| `0x00B0` | 0x64 | design |
| `0x00BB` | 0x66 | 0x2C |
| `0x00BF` | 0x66 | design |
| `0x00C0` | 0x68 | 0x06 |
| `0x00C1` | 0x68 | 0x06 |
| `0x00C2` | 0x68 | 0x06 |
| `0x00C3` | 0x68 | 0x06 |
| `0x00C4` | 0x68 | 0x06 |
| `0x00C8` | 0x68 | 0x33 |
| `0x00CA` | 0x68 | 0x07 |
| `0x00CD` | 0x68 | design |
| `0x00D3` | 0x68 | 0x1E |
| `0x00D9` | 0x66 | 0x2C |
| `0x00DD` | 0x65 | 0x33, 0x32 |
| `0x00E6` | 0x64 | 0x1B |
| `0x00E9` | 0x68 | 0x28, 0x2D, scoped |
| `0x00EA` | 0x468 | 0x10 |
| `0x00F6` | 0x64 | 0x2C |
| `0x00F8` | 0x64 | 0x2C |
| `0x00FA` | 0x64 | 0x2C |
| `0x00FD` | 0x68 | 0x05 |
| `0x0100` | 0x68 | 0x32, 0x28, 0x33 |
| `0x0103` | 0x64 | 0x07 |
| `0x010A` | 0x66 | 0x2C, scoped |
| `0x010B` | 0x66 | 0x2C, scoped |
| `0x010C` | 0x64 | 0x2C, scoped |
| `0x010D` | 0x68 | 0x2C, scoped |
| `0x010E` | 0x64 | 0x2C, scoped |
| `0x010F` | 0x66 | 0x28, 0x0E, scoped |
| `0x0110` | 0x66 | 0x28, 0x0E, 0x06 |
| `0x0111` | 0x65 | 0x2D, 0x2C, 0x2B |
| `0x0112` | 0x66 | design |
| `0x0116` | 0x66 | design |
| `0x0117` | 0x66 | design |
| `0x0118` | 0x68 | design |
| `0x0119` | 0x68 | 0x2B, design |
| `0x011D` | 0x68 | design |
| `0x011E` | 0x68 | 0x2C, 0x1B, 0x1E |
| `0x0122` | 0x64 | 0x2C |
| `0x0124` | 0x66 | 0x2C |
| `0x0125` | 0x66 | 0x2C |
| `0x0126` | 0x66 | 0x2C |
| `0x012B` | 0x66 | 0x2C |
| `0x012C` | 0x65 | 0x2D, 0x2B, design |
| `0x012D` | 0x64 | 0x1B |
| `0x0132` | 0x68 | 0x1B, 0x2C, design |
| `0x0135` | 0x65 | design |
| `0x0136` | 0x65 | design |
| `0x0137` | 0x66 | design |
| `0x0138` | 0x66 | design |
| `0x0139` | 0x65 | 0x34 |
| `0x0147` | 0x464 | 0x10 |
| `0x0149` | 0x64 | 0x2C |
| `0x014A` | 0x64 | 0x2B, design |
| `0x0151` | 0x68 | 0x32 |
| `0x0153` | 0x65 | 0x28, 0x0E |
| `0x0154` | 0x65 | 0x33 |
| `0x0155` | 0x65 | 0x28 |
| `0x0157` | 0x65 | design |
| `0x0158` | 0x69 | design |
| `0x0159` | 0x65 | design |
| `0x015A` | 0x69 | design |
| `0x015B` | 0x65 | 0x28 |
| `0x015C` | 0x67 | 0x1B |
| `0x0164` | 0x64 | 0x2D, 0x2B |
| `0x0165` | 0x65 | 0x2C |
| `0x0168` | 0x66 | design, 0x2C |
| `0x0169` | 0x65 | 0x28 |
| `0x016A` | 0x65 | 0x28, 0x24 |
| `0x016B` | 0x468 | 0x32, scoped |
| `0x0173` | 0x66 | 0x1B, 0x2C |
| `0x0179` | 0x65 | 0x32 |
| `0x0183` | 0x68 | 0x14, 0x0A, 0x33 |
| `0x0189` | 0x66 | design |
| `0x018A` | 0x66 | design |
| `0x018B` | 0x68 | design |
| `0x018F` | 0x68 | design |
| `0x0190` | 0x68 | 0x05 |
| `0x0191` | 0x68 | 0x07 |
| `0x0199` | 0x65 | 0x2D |
| `0x019C` | 0x468 | 0x10 |
| `0x01A0` | 0x6A | 0x1B, 0x2C, scoped |
| `0x01A1` | 0x6A | scoped, 0x2C, 0x1B |
| `0x01A2` | 0x64 | 0x2C, scoped |
| `0x01AA` | 0x64 | 0x1B |
| `0x01AB` | 0x65 | design |
| `0x01AE` | 0x69 | design |
| `0x01AF` | 0x68 | 0x0A |
| `0x01B6` | 0x65 | 0x32 |
| `0x01B9` | 0x69 | 0x2D |
| `0x01BD` | 0x65 | 0x28 |
| `0x01C0` | 0x68 | 0x1B |
| `0x01C9` | 0x6B | 0x2C |
| `0x01CD` | 0x6A | 0x28 |
| `0x01CE` | 0x66 | 0x1B, 0x2C |
| `0x01CF` | 0x66 | 0x2C, 0x1B |
| `0x01D0` | 0x66 | 0x1B, 0x2C |
| `0x01D1` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01D2` | 0x66 | 0x1B, 0x2C, scoped |
| `0x01D3` | 0x66 | 0x2C, 0x1B |
| `0x01D4` | 0x66 | 0x2C, 0x1B |
| `0x01D5` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01D6` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01D7` | 0x66 | 0x1B, 0x2C |
| `0x01D8` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01D9` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01DA` | 0x66 | 0x1B, 0x2C, scoped |
| `0x01DB` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01DC` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01DD` | 0x66 | 0x1B, 0x2C, 0x16 |
| `0x01DE` | 0x66 | 0x1B, 0x2C |
| `0x01DF` | 0x66 | 0x1B, 0x2C |
| `0x01E0` | 0x66 | 0x1B, 0x2C |
| `0x01E1` | 0x66 | 0x1B, 0x2C, scoped |
| `0x01E2` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01E3` | 0x66 | 0x1B, 0x2C |
| `0x01E4` | 0x66 | 0x1B, 0x2C |
| `0x01E5` | 0x66 | 0x1B, 0x2C |
| `0x01E6` | 0x66 | 0x1B, 0x2C |
| `0x01E7` | 0x66 | 0x2C, 0x1B |
| `0x01E8` | 0x66 | 0x1B, 0x2C |
| `0x01E9` | 0x66 | 0x1B, 0x2C |
| `0x01EA` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01EB` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01EC` | 0x66 | 0x1B, 0x2C |
| `0x01ED` | 0x66 | 0x1B, 0x2C |
| `0x01EE` | 0x66 | 0x2C, 0x1B |
| `0x01EF` | 0x66 | 0x1B, 0x2C |
| `0x01F0` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01F1` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01F2` | 0x66 | 0x2C |
| `0x01F3` | 0x66 | 0x1B, 0x2C |
| `0x01F4` | 0x66 | 0x2C, 0x1B |
| `0x01F5` | 0x66 | 0x1B, 0x2C |
| `0x01F6` | 0x66 | 0x2C, 0x1B, scoped |
| `0x01F7` | 0x66 | 0x1B, 0x2C, scoped |
| `0x01F8` | 0x66 | 0x1B, 0x2C |
| `0x01F9` | 0x66 | 0x1B, 0x2C |
| `0x01FA` | 0x66 | 0x1B, 0x2C |
| `0x01FB` | 0x66 | 0x2C, 0x1B |
| `0x01FD` | 0x64 | 0x1B, 0x2C |
| `0x01FE` | 0x65 | 0x28, 0x05 |
| `0x01FF` | 0x6E | 0x2C |
| `0x0200` | 0x65 | 0x33, 0x05 |
| `0x0205` | 0x66 | design |
| `0x0206` | 0x66 | design |
| `0x0207` | 0x66 | design |
| `0x0208` | 0x66 | design |
| `0x0209` | 0x66 | design |
| `0x020A` | 0x66 | design |
| `0x0219` | 0x65,0x465 | 0x07, 0x10 |
| `0x021C` | 0x68 | 0x05 |
| `0x0221` | 0x66 | 0x1B, 0x2C |
| `0x0222` | 0x66 | 0x2C |
| `0x0223` | 0x66 | 0x2C |
| `0x0224` | 0x66 | 0x1B |
| `0x0225` | 0x66 | 0x2C, 0x1B |
| `0x0226` | 0x66 | 0x1B, 0x2C |
| `0x0227` | 0x66 | 0x2C, 0x1B |
| `0x0228` | 0x66 | 0x2C, 0x1B |
| `0x0229` | 0x66 | 0x2C |
| `0x022A` | 0x66 | 0x2C, 0x1B |
| `0x022B` | 0x66 | 0x1B, 0x2C |
| `0x022C` | 0x66 | 0x2C, 0x1B |
| `0x022D` | 0x66 | 0x2C, 0x1B |
| `0x022E` | 0x66 | 0x1B |
| `0x022F` | 0x66 | 0x1B, 0x2C |
| `0x0230` | 0x66 | 0x1B |
| `0x0231` | 0x66 | 0x1B, 0x2C |
| `0x0232` | 0x66 | 0x1B, 0x2C |
| `0x0233` | 0x66 | 0x1B, 0x2C |
| `0x0234` | 0x66 | 0x1B, 0x2C |
| `0x0235` | 0x66 | 0x1B |
| `0x0236` | 0x66 | 0x1B, 0x2C |
| `0x0239` | 0x66 | 0x1B, 0x2C |
| `0x023A` | 0x66 | 0x2C |
| `0x023C` | 0x66 | 0x2C |
| `0x023D` | 0x66 | 0x1B |
| `0x0240` | 0x66 | 0x1B, 0x2C |
| `0x0241` | 0x66 | 0x2C |
| `0x0242` | 0x66 | 0x2C |
| `0x0243` | 0x66 | 0x1B |
| `0x0245` | 0x66 | 0x1B, 0x2C |
| `0x0246` | 0x66 | 0x2C |
| `0x0248` | 0x66 | 0x2C, 0x1B |
| `0x0249` | 0x66 | 0x1B |
| `0x024A` | 0x66 | 0x1B, 0x2C |
| `0x024E` | 0x64 | 0x32 |
| `0x024F` | 0x64 | 0x32 |
| `0x0250` | 0x66 | design, 0x2D, 0x2B |
| `0x0251` | 0x66 | 0x2C, 0x1B |
| `0x0252` | 0x66 | 0x2C, 0x1B |
| `0x0253` | 0x66 | 0x2C, 0x1B, scoped |
| `0x0254` | 0x66 | 0x2C, 0x1B |
| `0x0255` | 0x66 | 0x2C, 0x1B |
| `0x0256` | 0x66 | 0x2C |
| `0x0257` | 0x66 | 0x2C, 0x1B |
| `0x0258` | 0x66 | 0x2C, 0x1B |
| `0x0259` | 0x66 | 0x2C, 0x1B |
| `0x025A` | 0x66 | 0x2C, 0x1B |
| `0x025B` | 0x65 | 0x28, 0x0E |
| `0x025F` | 0x6A | 0x2C, 0x1B, design |
| `0x0261` | 0x66 | design, 0x2D, 0x2B |
| `0x0263` | 0x71 | 0x1B, 0x2C, scoped |
| `0x0268` | 0x66 | 0x1B, 0x2C |
| `0x0269` | 0x66 | 0x2C, 0x1B |
| `0x026A` | 0x66 | 0x2C, 0x1B |
| `0x026B` | 0x66 | 0x1B, 0x2C |
| `0x026C` | 0x66 | 0x1B, 0x2C |
| `0x026D` | 0x66 | 0x1B, 0x2C, scoped |
| `0x026E` | 0x66 | 0x2C, 0x1B, scoped |
| `0x026F` | 0x66 | 0x1B, 0x2C |
| `0x0270` | 0x66 | 0x1B, 0x2C |
| `0x0271` | 0x66 | 0x1B, 0x2C |
| `0x0272` | 0x66 | 0x1B |
| `0x0273` | 0x66 | 0x1B |
| `0x0274` | 0x66 | 0x2C |
| `0x0275` | 0x66 | 0x1B |
| `0x0276` | 0x66 | 0x1B |
| `0x0277` | 0x66 | 0x2C, 0x1B |
| `0x0278` | 0x66 | 0x1B |
| `0x0279` | 0x66 | 0x1B |
| `0x027A` | 0x66 | 0x1B |
| `0x027B` | 0x66 | 0x1B |
| `0x0281` | 0x65 | design |
| `0x0282` | 0x68 | 0x32 |
| `0x0283` | 0x65 | 0x1B |
| `0x0286` | 0x68 | design |
| `0x0287` | 0x68 | design |
| `0x0288` | 0x6E | design |
| `0x028D` | 0x65 | 0x2C |
| `0x0290` | 0x68 | 0x33 |
| `0x0291` | 0x65 | 0x32, 0x1B, 0x33 |
| `0x0293` | 0x68 | 0x28, 0x14, 0x2D |
| `0x0294` | 0x65 | 0x28, 0x0E |
| `0x0296` | 0x68 | 0x33, 0x28, 0x07 |
| `0x0299` | 0x66 | design |
| `0x02DA` | 0x65 | 0x2D |
| `0x02DB` | 0x64 | design |
| `0x02DC` | 0x68 | design |
| `0x02DD` | 0x66 | design |
| `0x02E1` | 0x65 | 0x1B |
| `0x02E2` | 0x66 | 0x2C, 0x1E |
| `0x02E6` | 0x65 | 0x33, 0x1B, scoped |
| `0x02E7` | 0x68 | 0x2C, 0x1E |
| `0x02EE` | 0x65 | 0x28, 0x0E |
| `0x02F0` | 0x65 | 0x28 |
| `0x02F2` | 0x64 | 0x14, 0x2D |
| `0x02F3` | 0x73 | 0x2C |
| `0x02F4` | 0x6C | 0x2C |
| `0x02F6` | 0x65 | 0x28, 0x0E |
| `0x02F8` | 0x66 | design |
| `0x02FA` | 0x68 | 0x0A |
| `0x02FC` | 0x66 | 0x2C |
| `0x02FE` | 0x65 | 0x1B |
| `0x02FF` | 0x65 | design |
| `0x0300` | 0x68 | design |
| `0x0301` | 0x68 | design |
| `0x0302` | 0x64 | 0x2C |
| `0x0303` | 0x64 | 0x07 |
| `0x0304` | 0x65 | design |
| `0x031B` | 0x6C | design |
| `0x031C` | 0x66 | design |
| `0x031D` | 0x68 | design |
| `0x031E` | 0x65 | 0x28 |
| `0x0326` | 0x6E | 0x2D |
| `0x032A` | 0x68 | design |
| `0x032B` | 0x69 | design |
| `0x032C` | 0x64 | design |
| `0x0345` | 0x68 | 0x2B |
| `0x0346` | 0x68 | 0x2B |
| `0x0347` | 0x68 | 0x2C |
| `0x0348` | 0x64 | 0x2C |
| `0x034E` | 0x68 | design |
| `0x034F` | 0x68 | 0x14 |
| `0x0351` | 0x65 | design |
| `0x0354` | 0x64 | design |
| `0x0355` | 0x64 | design |
| `0x0356` | 0x64 | design |
| `0x0357` | 0x64 | design |
| `0x035B` | 0x68 | 0x2B |
| `0x035C` | 0x68 | 0x2B |
| `0x035D` | 0x68 | 0x2B, design |
| `0x0361` | 0x68 | 0x06 |
| `0x0368` | 0x74 | 0x32, scoped |
| `0x0369` | 0x74 | 0x32 |
| `0x036A` | 0x74 | 0x33, 0x32 |
| `0x036E` | 0x64 | 0x32 |
| `0x036F` | 0x64 | 0x32 |
| `0x0370` | 0x65 | 0x28, 0x0E |
| `0x0371` | 0x65 | 0x2D |
| `0x0375` | 0x68 | design |
| `0x0376` | 0x6C | design |
| `0x0377` | 0x65 | 0x32 |
| `0x037B` | 0x68 | 0x32 |
| `0x037D` | 0x64 | 0x2C |
| `0x037E` | 0x6A | 0x2C |
| `0x0382` | 0x64 | 0x28 |
| `0x0383` | 0x67 | 0x0A |
| `0x0389` | 0x64,0x464 | design |
| `0x038A` | 0x64 | 0x33, 0x05 |
| `0x038B` | 0x65 | 0x0D |
| `0x038C` | 0x64 | 0x1E, scoped |
| `0x0394` | 0x68 | design |
| `0x0395` | 0x68 | design |
| `0x0396` | 0x68 | scoped |
| `0x039C` | 0x66 | 0x1E, scoped |
| `0x039D` | 0x66 | 0x1E |
| `0x03A0` | 0x66 | 0x1E |
| `0x03A7` | 0x66 | 0x1E |
| `0x03AC` | 0x66 | 0x1E |
| `0x03AE` | 0x66 | 0x1E |
| `0x03AF` | 0x66 | 0x1E |
| `0x03B0` | 0x66 | 0x1E |
| `0x03B1` | 0x66 | 0x1E |
| `0x03B4` | 0x66 | 0x1E |
| `0x03BB` | 0x66 | 0x1E |
| `0x03C0` | 0x66 | 0x1E |
| `0x03C2` | 0x66 | 0x1E |
| `0x03C3` | 0x66 | 0x1E |
| `0x03C5` | 0x66 | 0x1E |
| `0x03C6` | 0x66 | 0x1E |
| `0x03C7` | 0x66 | 0x1E |
| `0x03C8` | 0x66 | 0x1E |
| `0x03C9` | 0x66 | 0x1E |
| `0x03CA` | 0x66 | 0x1E |
| `0x03CB` | 0x66 | 0x1E |
| `0x03CD` | 0x66 | 0x1E |
| `0x03CE` | 0x66 | 0x1E |
| `0x03D6` | 0x66 | 0x1E |
| `0x03DD` | 0x66 | 0x1E |
| `0x03DF` | 0x66 | 0x1E |
| `0x03E0` | 0x66 | 0x1E |
| `0x0419` | 0x66 | 0x1E |
| `0x041A` | 0x66 | 0x1E |
| `0x041B` | 0x66 | 0x1E |
| `0x0421` | 0x66 | 0x1E |
| `0x0425` | 0x64 | 0x1E |
| `0x0426` | 0x64 | 0x1E |
| `0x0427` | 0x64 | 0x1E |
| `0x0429` | 0x66 | 0x1E |
| `0x042A` | 0x66 | 0x1E |
| `0x043B` | 0x66 | 0x1E |
| `0x0441` | 0x66 | 0x1E |
| `0x0443` | 0x66 | 0x1E |
| `0x045A` | 0x66 | 0x1E |
| `0x0520` | 0x66 | 0x1E |
| `0x0521` | 0x66 | 0x1E |
| `0x0522` | 0x66 | 0x1E |
| `0x052D` | 0x66 | 0x1E |
| `0x052E` | 0x66 | 0x1E |
| `0x052F` | 0x66 | 0x1E |
| `0x0530` | 0x66 | 0x1E |
| `0x0532` | 0x66 | 0x1E |
| `0x0534` | 0x66 | 0x1E |
| `0x0536` | 0x66 | 0x1E |
| `0x053A` | 0x66 | 0x1E |
| `0x053B` | 0x66 | 0x1E |
| `0x053C` | 0x66 | 0x1E |
| `0x053E` | 0x66 | 0x1E |
| `0x0540` | 0x66 | 0x1E |
| `0x0542` | 0x66 | 0x1E |
| `0x0546` | 0x66 | 0x1E |
| `0x0547` | 0x66 | 0x1E |
| `0x0549` | 0x66 | 0x1E |
| `0x054B` | 0x66 | 0x1E |
| `0x054D` | 0x66 | 0x1E |
| `0x0564` | 0x66 | 0x1E |
| `0x0565` | 0x66 | 0x1E |
| `0x056C` | 0x66 | 0x1E |
| `0x058A` | 0x66 | 0x1E |
| `0x0591` | 0x66 | 0x1E |
| `0x0592` | 0x66 | 0x1E |
| `0x059A` | 0x66 | 0x1E |
| `0x059B` | 0x66 | 0x1E |
| `0x059C` | 0x66 | 0x1E |
| `0x059D` | 0x66 | 0x1E |
| `0x059E` | 0x64 | 0x1E |
| `0x059F` | 0x64 | 0x1E |
| `0x05A0` | 0x64 | 0x1E |
| `0x05A1` | 0x66 | 0x1E |
| `0x05A3` | 0x66 | 0x1E |
| `0x05A4` | 0x66 | 0x1E |
| `0x05A6` | 0x64 | 0x1E |
| `0x05AC` | 0x66 | 0x1E |
| `0x05AD` | 0x66 | 0x1E |
| `0x05AE` | 0x66 | 0x1E |
| `0x05AF` | 0x66 | 0x1E |
| `0x05BE` | 0x66 | 0x1E |
| `0x05C3` | 0x66 | 0x1E |
| `0x05C4` | 0x66 | 0x1E |
| `0x05C5` | 0x66 | 0x1E |
| `0x05C6` | 0x66 | 0x1E |
| `0x05E1` | 0x66 | 0x1E |
| `0x05E2` | 0x66 | 0x1E |
| `0x05E3` | 0x66 | 0x1E |
| `0x05E4` | 0x66 | 0x1E |
| `0x05E5` | 0x65 | 0x2B |
| `0x05E6` | 0x65 | 0x2D |
| `0x061F` | 0x66 | design |
| `0x0621` | 0x65 | design |
| `0x062B` | 0x6C | design |
| `0x062F` | 0x66 | 0x1E |
| `0x0630` | 0x66 | 0x1E |
| `0x0631` | 0x66 | 0x1E |
| `0x0632` | 0x66 | 0x1E |
| `0x0633` | 0x66 | 0x1E |
| `0x0634` | 0x66 | 0x1E |
| `0x0635` | 0x66 | 0x1E |
| `0x0636` | 0x66 | 0x1E |
| `0x0637` | 0x66 | 0x1E |
| `0x0638` | 0x66 | 0x1E |
| `0x0639` | 0x66 | 0x1E |
| `0x063A` | 0x66 | 0x1E |
| `0x063B` | 0x66 | 0x1E |
| `0x063C` | 0x66 | 0x1E |
| `0x063D` | 0x66 | 0x1E |
| `0x063E` | 0x66 | 0x1E |
| `0x063F` | 0x65 | design |
| `0x0640` | 0x6A | 0x2C |
| `0x0665` | 0x66 | 0x1E |
| `0x0666` | 0x66 | 0x1E |
| `0x0667` | 0x66 | 0x1E |
| `0x0668` | 0x65 | 0x2D |
| `0x06A7` | 0x66 | 0x1E |
| `0x06BC` | 0x68 | 0x1E, scoped |
| `0x06CB` | 0x66 | 0x1E |
| `0x06CC` | 0x66 | 0x1E |
| `0x06E9` | 0x64 | 0x1E, scoped |
| `0x06F0` | 0x468 | 0x10 |
| `0x06F8` | 0x66 | 0x1E |
| `0x06FA` | 0x66 | 0x1E |
| `0x06FD` | 0x66 | 0x1E |
| `0x06FE` | 0x66 | 0x1E |
| `0x0709` | 0x66 | 0x1E |
| `0x0713` | 0x64 | 0x1E |
| `0x0715` | 0x66 | 0x1E |
| `0x071A` | 0x66 | 0x1E |
| `0x071B` | 0x66 | 0x1E |
| `0x071C` | 0x64 | 0x1E |
| `0x071D` | 0x66 | 0x1E |
| `0x071E` | 0x64 | 0x1E |
| `0x071F` | 0x64 | design |
| `0x0721` | 0x64 | design |
| `0x0738` | 0x64 | design |
| `0x073A` | 0x468 | 0x32 |
| `0x073B` | 0x468 | 0x10 |
| `0x073C` | 0x468 | 0x10 |
| `0x073D` | 0x468 | 0x10 |
| `0x075F` | 0x65 | design |
| `0x0768` | 0x64 | design |
| `0x076C` | 0x69 | design |
| `0x0772` | 0x64 | design |
| `0x0782` | 0x68 | design |
| `0x078C` | 0x65 | design |
| `0x078D` | 0x65 | design |
| `0x0794` | 0x66 | design |
| `0x0798` | 0x65 | 0x28 |
| `0x079E` | 0x66 | 0x1E |
| `0x079F` | 0x66 | 0x1E |
| `0x07A6` | 0x64 | 0x1E |
| `0x07A7` | 0x64 | 0x1E |
| `0x07A8` | 0x65 | design |
| `0x07AE` | 0x66 | 0x1B |
| `0x07B6` | 0x65 | design |
| `0x07B7` | 0x65 | 0x2C |
| `0x07B8` | 0x66 | 0x2C |
| `0x07BA` | 0x66 | 0x2C |
| `0x07BC` | 0x66 | 0x1B |
| `0x07BD` | 0x66 | 0x1B |
| `0x07BE` | 0x66 | 0x1B |
| `0x07C0` | 0x66 | 0x2C |
| `0x07C2` | 0x66 | 0x2C |
| `0x07C4` | 0x66 | 0x2C |
| `0x07CB` | 0x66 | 0x2C |
| `0x07CC` | 0x66 | 0x2C |
| `0x07CD` | 0x66 | 0x1B |
| `0x07CE` | 0x66 | 0x1B |
| `0x07D0` | 0x66 | 0x2C |
| `0x07D2` | 0x66 | 0x2C |
| `0x07D4` | 0x66 | 0x2C |
| `0x07DB` | 0x66 | 0x2C |
| `0x07DC` | 0x66 | 0x1B |
| `0x07E0` | 0x66 | 0x2C |
| `0x07E7` | 0x66 | 0x1B |
| `0x07E8` | 0x66 | 0x1B |
| `0x07EA` | 0x66 | 0x2C |
| `0x07EF` | 0x66 | 0x1E |
| `0x07F0` | 0x66 | 0x1E |
| `0x07F1` | 0x66 | 0x1E |
| `0x07F2` | 0x66 | 0x1E |
| `0x07F5` | 0x66 | 0x1E |
| `0x0809` | 0x65 | design |
| `0x0817` | 0x65 | design |
| `0x0818` | 0x65 | design |
| `0x08B0` | 0x64 | 0x1B |
| `0x08B1` | 0x64 | 0x2D |
| `0x08C0` | 0x66 | design |
| `0x08C8` | 0x64 | design |
| `0x08C9` | 0x66 | design |
| `0x08D0` | 0x66 | design |
| `0x08D1` | 0x66 | design |
| `0x08D2` | 0x64 | design |

## 13.9 Unknown

- The `0x03` layout before g14.04 †.
- The meaning of the flag byte `+0x11` values 0x04, 0x01, 0x10.
- Subtypes `0x67`, `0x69` (a double is likely), `0x6B`, `0x6C`, `0x6E`, `0x70`, `0x71`, `0x73`, `0x74`: the structure of their values.
- Names of all codes not in 13.7.
- Where built-in property definitions (names, types) live: the file holds none.
- Dictionary row fields after the name (`+0x20`..`+0x6B`).

† Not verified against real files.

---

# 14. Constraints

Where a `.brd` keeps its design rules: constraint sets, the property records that hold rule values and set assignments, the objects that rules attach to, class-to-class rules, and the Constraint Manager XML copies in the attachment tail. Lengths are signed 32-bit integers in board units (§2).

**Points that are easy to misread**

| Fact |
| --- |
| No `0x21` record contains a ZIP, gzip, zlib or XML signature. Rules live in binary records `0x1D`, `0x1F`, `0x1E`, `0x03`, `0x2C` and `0x36`. Constraint Manager XML exists only in the attachments `DBAttachFile` and `CMDBbase` (14.12). |
| `0x03` is `[0x03 \| code<<16][key][previous][owner]`, then a byte at `+0x10` (the value form), a separate flag byte at `+0x11`, the u16 length at `+0x12`, word 5 and the value. `+0x08` (w2) is the previous property of the owner's chain, and the chain ends on the owner. `+0x14` (w5) is the auxiliary word (§4.10): usually 0, and non-zero almost only in files that use that word (14.6). |
| `0x68` is inline text, one of 18 value forms (14.6). Constraint-set references use form `0x6A`: a string id that names the set. |

## 14.1 Where constraint data lives

| Data | Record | Present |
| --- | --- | --- |
| Physical constraint sets | `0x1D` PHYSICAL CONSTRAINTS (14.2) | always |
| Spacing and same-net spacing sets | `0x1F` NET SPACING CONSTRAINTS, subtype 0 / 1 (14.3) | always |
| Electrical constraint sets | `0x1E` NET ELECTRICAL CONSTRAINTS (14.4) | often |
| Rule values, set assignments, design options | `0x03` properties owned by sets, nets, groups, rows or the design (14.6, 14.7) | always |
| Objects rules attach to | `0x2C` GROUP: net class, net group, diff pair, Xnet, match group, pin pair, region (14.11) | whenever the design has groups |
| Class-to-class and class-in-region rules | `0x36` DATABASE TABLE discriminator `0x0F` (14.11) | table always; rows sometimes |
| DRC analysis modes | `0x36` discriminator `0x06` (14.8, §22) | always |
| User property names | `0x36` discriminator `0x02` (14.9) | usually |
| Planning settings | `0x21` subtype `0x34` (14.10) | usually |
| Constraint Manager XML copies | attachments `DBAttachFile`, `CMDBbase` (14.12) | `DBAttachFile` usually; `CMDBbase` sometimes |

Header list 12 (§2) chains all `0x1D`, `0x1F` and `0x1E` records of the file through their `+0x08` (w2) words, ending on the list's sentinel.

## 14.2 `0x1D` PHYSICAL CONSTRAINTS

### Record (g14.04–g16.01)

| Offset | Type | Field |
| --- | --- | --- |
| `+0x00` (w0) | u8 | type `0x1D` |
| `+0x01`–`+0x03` | u8 × 3 | 0 |
| `+0x04` (w1) | u32 | key |
| `+0x08` (w2) | u32 | next record on header list 12 (a `0x1D`, `0x1F` or `0x1E`), or the list's sentinel |
| `+0x0C` (w3) | u32 | set name, string id |
| `+0x10` (w4) | u32 | head of the set's own `0x03` property chain, or 0 (usually 0) |
| `+0x14` (w5) | u16 | via-row count *V* |
| `+0x16` | u16 | layer-row count *L*: the number of ETCH subclasses (§9) |
| `+0x18` (w6) | 56 × *L* | layer rows; row *i* is the *i*-th ETCH subclass |
| `+0x18` + 56·*L* | 256 × *V* | via rows |
| end − 4 | u32 | **Unknown.** Known values: usually 0; also 632, 537, −30 and others; meaning unknown |

Record length = 24 + 56·*L* + 256·*V* + 4 bytes in g14.04–g16.01. † In g13.xx the trailing word is absent (length 24 + 56·*L* + 256·*V*).

† Not verified against real files.

### Layer row (56 bytes)

Offsets are from the start of the row.

| Row offset | Type | Field | Unit | Notes |
| --- | --- | --- | --- | --- |
| `+0x00` | u32 | **Unknown.** | – | Known values: usually 0; other values coincide with keys of unrelated record types or with string ids; meaning unknown |
| `+0x04` | i32 | `MIN_LINE_WIDTH` | board units | |
| `+0x08` | i32 | `MIN_NECK_WIDTH` | board units | |
| `+0x0C` | i32 | `MAXIMUM_NECK_LENGTH` | board units | |
| `+0x10` | i32 | `MIN_BVIA_STAGGER` | board units | usually 0; may be negative, e.g. −1 mm |
| `+0x14` | i32 | `MAX_BVIA_STAGGER` | board units | may be negative, e.g. −1 mm |
| `+0x18` | u8 | `ALLOW_ON_ETCH_SUBCLASS` | enum | 0, 1 (below) |
| `+0x19` | u8 | `TS_ALLOWED` | enum | 0–3 (below) |
| `+0x1A` | u8 | `PAD_PAD_DIRECT_CONNECT` | enum | 0–6 (below) |
| `+0x1B` | u8 | reserved | – | always 0 |
| `+0x1C` | i32 | `DIFFP_PRIMARY_GAP` | board units | |
| `+0x20` | i32 | `DIFFP_NECK_GAP` | board units | |
| `+0x24` | i32 | `MAX_LINE_WIDTH` | board units | |
| `+0x28` | i32 | `DIFFP_MIN_SPACE` | board units | |
| `+0x2C` | i32 | `DIFFP_COUPLED_PLUS` | board units | |
| `+0x30` | i32 | `DIFFP_COUPLED_MINUS` | board units | |
| `+0x34` | i32 | `DIFFP_MAX_VIA_GAP` | board units | Known value: 0 |

Negative stagger values: meaning unknown.

| Field | Value | Meaning |
| --- | --- | --- |
| `ALLOW_ON_ETCH_SUBCLASS` | 0 | FALSE |
| | 1 | TRUE |
| `TS_ALLOWED` | 0 | ANYWHERE |
| | 1 | NOT_ALLOWED |
| | 2 | PINS_ONLY |
| | 3 | PINS_VIAS_ONLY |
| `PAD_PAD_DIRECT_CONNECT` | 0 | ALL_ALLOWED |
| | 1 | NOT_ALLOWED |
| | 2 | VIAS_VIAS_ONLY |
| | 3 | VIAS_PINS_ONLY |
| | 4 | MICROVIAS_MICROVIAS_ONLY |
| | 5 | MICROVIAS_MICROVIAS_COINCIDENT_ONLY |
| | 6 | MICROVIAS_PINS_ONLY |

### Via row (256 bytes)

| Row offset | Type | Field |
| --- | --- | --- |
| `+0x00` | u32 | **Unknown.** Known values: usually 0; otherwise numbers such as 564, 486, 632, `0x00200020`; meaning unknown |
| `+0x04` | char[252] | padstack name, NUL-terminated; empty = unused row |

- The list ends at the first empty row. Rows after it can still hold names, left from an earlier state: 339 of 546 sets read have one. On each of the 107 such sets whose board embeds a Constraint Manager set of the same name, the embedded `VIA_LIST` equals the rows before the first empty one.
- Bytes after the NUL are not always cleared. Read up to the NUL only.
- A via-row name need not match a padstack stored in the file: named rows often name padstacks the file does not contain.

## 14.3 `0x1F` NET SPACING CONSTRAINTS

### Record

| Offset | Type | Field |
| --- | --- | --- |
| `+0x00` (w0) | u8 | type `0x1F` |
| `+0x02` | u8 | subtype: 0 = spacing set, 1 = same-net spacing set |
| `+0x04` (w1) | u32 | key |
| `+0x08` (w2) | u32 | next record on header list 12, or the list's sentinel |
| `+0x0C` (w3) | u32 | set name, string id |
| `+0x10` (w4) | i32 | `MIN_BVIA_GAP`, one value for every layer, board units. Spacing sets: usually 0; may be negative, e.g. −1 mm. Same-net sets: usually non-zero; its meaning for same-net sets is unknown. |
| `+0x14` (w5) | u32 | head of the set's own `0x03` property chain, or 0 |
| `+0x18` (w6) | u16 | always 0 |
| `+0x1A` | u16 | layer-row count *L* = number of ETCH subclasses |
| `+0x1C` (w7) | stride × *L* | layer rows |
| end − 8 | u32 × 2 | **Unknown.** Spacing sets: (0, 0). Same-net sets: usually (0, `0x01000000`), else (0, 0). |

Record length = 28 + stride·*L* + 4 × (trailing words) bytes.

| Family | Layer-row stride | Fields per row | Trailing words |
| --- | --- | --- | --- |
| g≤12 † | – | – | – |
| g13.00 † | 240 | 60 | 1 |
| g13.04, g13.0C, g13.10, g13.15 † | 280 | 70 | 1 |
| g14.04, g14.09 | 280 | 70 | 2 |
| g14.14, g15.00, g15.02, g16.01 | 384 | 96 | 2 |

† Not verified against real files.

The stride is one of the two record sizes that separate g14.09 from g14.14 (§18 item 2).

### Layer-row fields

Field *i* is the i32 at `+0x1C + stride·layer + 4·i`, in board units. Shorter rows hold a prefix of the 96-field list. The same grid serves both subtypes.

| Index | Row offset | Name | 240-byte row † | 280-byte row | 384-byte row |
| --- | --- | --- | --- | --- | --- |
| 0 | `+0x000` | **Unknown.** | ✓ | ✓ | ✓ |
| 1 | `+0x004` | **Unknown.** | ✓ | ✓ | ✓ |
| 2 | `+0x008` | `THRUPIN_TO_THRUPIN_SPACING` | ✓ | ✓ | ✓ |
| 3 | `+0x00C` | `THRUPIN_TO_SMDPIN_SPACING` | ✓ | ✓ | ✓ |
| 4 | `+0x010` | `THRUPIN_TO_THRUVIA_SPACING` | ✓ | ✓ | ✓ |
| 5 | `+0x014` | `LINE_TO_THRUPIN_SPACING` | ✓ | ✓ | ✓ |
| 6 | `+0x018` | `THRUPIN_TO_SHAPE_SPACING` | ✓ | ✓ | ✓ |
| 7 | `+0x01C` | `THRUPIN_TO_BONDPAD_SPACING` | ✓ | ✓ | ✓ |
| 8 | `+0x020` | `SMDPIN_TO_SMDPIN_SPACING` | ✓ | ✓ | ✓ |
| 9 | `+0x024` | `SMDPIN_TO_THRUVIA_SPACING` | ✓ | ✓ | ✓ |
| 10 | `+0x028` | `LINE_TO_SMDPIN_SPACING` | ✓ | ✓ | ✓ |
| 11 | `+0x02C` | `SHAPE_TO_SMDPIN_SPACING` | ✓ | ✓ | ✓ |
| 12 | `+0x030` | `SMDPIN_TO_BONDPAD_SPACING` | ✓ | ✓ | ✓ |
| 13 | `+0x034` | `THRUVIA_TO_THRUVIA_SPACING` | ✓ | ✓ | ✓ |
| 14 | `+0x038` | `LINE_TO_THRUVIA_SPACING` | ✓ | ✓ | ✓ |
| 15 | `+0x03C` | `SHAPE_TO_THRUVIA_SPACING` | ✓ | ✓ | ✓ |
| 16 | `+0x040` | `BONDPAD_TO_THRUVIA_SPACING` | ✓ | ✓ | ✓ |
| 17 | `+0x044` | `LINE_TO_LINE_SPACING` | ✓ | ✓ | ✓ |
| 18 | `+0x048` | `LINE_TO_SHAPE_SPACING` | ✓ | ✓ | ✓ |
| 19 | `+0x04C` | `SHAPE_TO_SHAPE_SPACING` | ✓ | ✓ | ✓ |
| 20 | `+0x050` | `BBV_TO_BBV_SPACING` | ✓ | ✓ | ✓ |
| 21 | `+0x054` | `BBV_TO_THRUPIN_SPACING` | ✓ | ✓ | ✓ |
| 22 | `+0x058` | `BBV_TO_SMDPIN_SPACING` | ✓ | ✓ | ✓ |
| 23 | `+0x05C` | `BBV_TO_THRUVIA_SPACING` | ✓ | ✓ | ✓ |
| 24 | `+0x060` | `BBV_TO_LINE_SPACING` | ✓ | ✓ | ✓ |
| 25 | `+0x064` | `BBV_TO_SHAPE_SPACING` | ✓ | ✓ | ✓ |
| 26 | `+0x068` | `BBV_TO_TESTPIN_SPACING` | ✓ | ✓ | ✓ |
| 27 | `+0x06C` | `BBV_TO_TESTVIA_SPACING` | ✓ | ✓ | ✓ |
| 28 | `+0x070` | `BONDPAD_TO_BBV_SPACING` | ✓ | ✓ | ✓ |
| 29 | `+0x074` | `TESTPIN_TO_TESTPIN_SPACING` | ✓ | ✓ | ✓ |
| 30 | `+0x078` | `TESTPIN_TO_THRUPIN_SPACING` | ✓ | ✓ | ✓ |
| 31 | `+0x07C` | `SMDPIN_TO_TESTPIN_SPACING` | ✓ | ✓ | ✓ |
| 32 | `+0x080` | `TESTPIN_TO_THRUVIA_SPACING` | ✓ | ✓ | ✓ |
| 33 | `+0x084` | `LINE_TO_TESTPIN_SPACING` | ✓ | ✓ | ✓ |
| 34 | `+0x088` | `SHAPE_TO_TESTPIN_SPACING` | ✓ | ✓ | ✓ |
| 35 | `+0x08C` | `TESTPIN_TO_TESTVIA_SPACING` | ✓ | ✓ | ✓ |
| 36 | `+0x090` | `BONDPAD_TO_TESTPIN_SPACING` | ✓ | ✓ | ✓ |
| 37 | `+0x094` | `TESTVIA_TO_TESTVIA_SPACING` | ✓ | ✓ | ✓ |
| 38 | `+0x098` | `TESTVIA_TO_THRUPIN_SPACING` | ✓ | ✓ | ✓ |
| 39 | `+0x09C` | `SMDPIN_TO_TESTVIA_SPACING` | ✓ | ✓ | ✓ |
| 40 | `+0x0A0` | `TESTVIA_TO_THRUVIA_SPACING` | ✓ | ✓ | ✓ |
| 41 | `+0x0A4` | `LINE_TO_TESTVIA_SPACING` | ✓ | ✓ | ✓ |
| 42 | `+0x0A8` | `SHAPE_TO_TESTVIA_SPACING` | ✓ | ✓ | ✓ |
| 43 | `+0x0AC` | `BONDPAD_TO_TESTVIA_SPACING` | ✓ | ✓ | ✓ |
| 44 | `+0x0B0` | `HOLE_TO_HOLE_SPACING` | ✓ | ✓ | ✓ |
| 45 | `+0x0B4` | `HOLE_TO_PIN_SPACING` | ✓ | ✓ | ✓ |
| 46 | `+0x0B8` | `HOLE_TO_VIA_SPACING` | ✓ | ✓ | ✓ |
| 47 | `+0x0BC` | `HOLE_TO_LINE_SPACING` | ✓ | ✓ | ✓ |
| 48 | `+0x0C0` | `HOLE_TO_SHAPE_SPACING` | ✓ | ✓ | ✓ |
| 49 | `+0x0C4` | `THV_HOLE_TO_LINE_SPACING` | ✓ | ✓ | ✓ |
| 50 | `+0x0C8` | `THV_HOLE_TO_PIN_SPACING` | ✓ | ✓ | ✓ |
| 51 | `+0x0CC` | `THV_HOLE_TO_VIA_SPACING` | ✓ | ✓ | ✓ |
| 52 | `+0x0D0` | `THV_HOLE_TO_SHAPE_SPACING` | ✓ | ✓ | ✓ |
| 53 | `+0x0D4` | `THV_HOLE_TO_PIN_HOLE_SPACING` | ✓ | ✓ | ✓ |
| 54 | `+0x0D8` | `THV_HOLE_TO_THV_HOLE_SPACING` | ✓ | ✓ | ✓ |
| 55 | `+0x0DC` | `THV_HOLE_TO_BBV_HOLE_SPACING` | ✓ | ✓ | ✓ |
| 56 | `+0x0E0` | `THV_HOLE_TO_MV_HOLE_SPACING` | ✓ | ✓ | ✓ |
| 57 | `+0x0E4` | `BBV_HOLE_TO_LINE_SPACING` | ✓ | ✓ | ✓ |
| 58 | `+0x0E8` | `BBV_HOLE_TO_PIN_SPACING` | ✓ | ✓ | ✓ |
| 59 | `+0x0EC` | `BBV_HOLE_TO_VIA_SPACING` | ✓ | ✓ | ✓ |
| 60 | `+0x0F0` | `BBV_HOLE_TO_SHAPE_SPACING` | – | ✓ | ✓ |
| 61 | `+0x0F4` | `BBV_HOLE_TO_PIN_HOLE_SPACING` | – | ✓ | ✓ |
| 62 | `+0x0F8` | `BBV_HOLE_TO_BBV_HOLE_SPACING` | – | ✓ | ✓ |
| 63 | `+0x0FC` | `BBV_HOLE_TO_MV_HOLE_SPACING` | – | ✓ | ✓ |
| 64 | `+0x100` | `MV_HOLE_TO_LINE_SPACING` | – | ✓ | ✓ |
| 65 | `+0x104` | `MV_HOLE_TO_PIN_SPACING` | – | ✓ | ✓ |
| 66 | `+0x108` | `MV_HOLE_TO_VIA_SPACING` | – | ✓ | ✓ |
| 67 | `+0x10C` | `MV_HOLE_TO_SHAPE_SPACING` | – | ✓ | ✓ |
| 68 | `+0x110` | `MV_HOLE_TO_PIN_HOLE_SPACING` | – | ✓ | ✓ |
| 69 | `+0x114` | `MV_HOLE_TO_MV_HOLE_SPACING` | – | ✓ | ✓ |
| 70 | `+0x118` | `PIN_HOLE_TO_LINE_SPACING` | – | – | ✓ |
| 71 | `+0x11C` | `PIN_HOLE_TO_PIN_SPACING` | – | – | ✓ |
| 72 | `+0x120` | `PIN_HOLE_TO_VIA_SPACING` | – | – | ✓ |
| 73 | `+0x124` | `PIN_HOLE_TO_SHAPE_SPACING` | – | – | ✓ |
| 74 | `+0x128` | `PIN_HOLE_TO_PIN_HOLE_SPACING` | – | – | ✓ |
| 75 | `+0x12C` | `BONDPAD_TO_BONDPAD_SPACING` | – | – | ✓ |
| 76 | `+0x130` | **Unknown.** | – | – | ✓ |
| 77 | `+0x134` | `BONDPAD_TO_BONDPAD_DIFFP_SPC` | – | – | ✓ |
| 78 | `+0x138` | `BONDPAD_TO_LINE_SPACING` | – | – | ✓ |
| 79 | `+0x13C` | `BONDPAD_TO_SHAPE_SPACING` | – | – | ✓ |
| 80 | `+0x140` | `MVIA_TO_MVIA_SPACING` | – | – | ✓ |
| 81 | `+0x144` | `MVIA_TO_THRUPIN_SPACING` | – | – | ✓ |
| 82 | `+0x148` | `MVIA_TO_SMDPIN_SPACING` | – | – | ✓ |
| 83 | `+0x14C` | `MVIA_TO_TESTPIN_SPACING` | – | – | ✓ |
| 84 | `+0x150` | `MVIA_TO_THRUVIA_SPACING` | – | – | ✓ |
| 85 | `+0x154` | `MVIA_TO_BBV_SPACING` | – | – | ✓ |
| 86 | `+0x158` | `MVIA_TO_TESTVIA_SPACING` | – | – | ✓ |
| 87 | `+0x15C` | `MVIA_TO_LINE_SPACING` | – | – | ✓ |
| 88 | `+0x160` | `MVIA_TO_SHAPE_SPACING` | – | – | ✓ |
| 89 | `+0x164` | `BONDPAD_TO_MVIA_SPACING` | – | – | ✓ |
| 90 | `+0x168` | **Unknown.** | – | – | ✓ |
| 91 | `+0x16C` | **Unknown.** | – | – | ✓ |
| 92 | `+0x170` | **Unknown.** | – | – | ✓ |
| 93 | `+0x174` | **Unknown.** | – | – | ✓ |
| 94 | `+0x178` | **Unknown.** | – | – | ✓ |
| 95 | `+0x17C` | **Unknown.** | – | – | ✓ |

Unknown fields, known values:

| Index | Known values; meaning unknown |
| --- | --- |
| 0 | usually 0; otherwise small integers (the spacing and same-net set of one name often hold consecutive numbers) or string ids |
| 1 | spacing sets: always 0. Same-net sets: usually `0x01000000`, else 0 |
| 76 | usually 1,270 µm; also 0, 127 mm, 500 µm |
| 90–95 | always 0 |

Negative values may occur in many named fields (for example −1 mm, −1 µm, −100 µm): meaning unknown.

## 14.4 `0x1E` NET ELECTRICAL CONSTRAINTS

An electrical constraint set. Its rule values are `0x03` properties it owns; its payload is the set's topology as text.

### Record

| Offset | g14.04–g15.00 | g16.01 | Type | Field |
| --- | --- | --- | --- | --- |
| `+0x00` (w0) | ✓ | ✓ | u8 | type `0x1E` |
| `+0x02` | ✓ | ✓ | u8 | kind. Known values: 0 (the only kind that carries text), 2, 3, 4. Meaning unknown. |
| `+0x04` (w1) | ✓ | ✓ | u32 | key |
| `+0x08` (w2) | ✓ | ✓ | u32 | next record on header list 12, or the list's sentinel |
| `+0x0C` (w3) | ✓ | ✓ | u32 | set name, string id |
| `+0x10` (w4) | ✓ | ✓ | u32 | head of the set's `0x03` property chain, or 0 |
| `+0x14` (w5) | ✓ | ✓ | u32 | text length in bytes, including the terminating NUL; 0 = no text |
| `+0x18` (w6) | ✓ | ✓ | u32 | **Unknown.** Known values: usually 0; otherwise small integers that rise by 1 from one record to the next, sometimes equal to a string id; meaning unknown |
| `+0x1C` (w7) | – (text starts here) | ✓ | u32 | g16.01: always 0 |
| `+0x1C` / `+0x20` | ✓ | ✓ | char[] | topology text, then zero padding to a multiple of 4 |

Record length = `0x1C + ceil4(length)` (g14.04–g15.00) or `0x20 + ceil4(length)` (g16.01). † In g13.00 and g13.04 the length word is at `+0x10` (w4) and the record is `0x14 + ceil4(length)`; in g13.0C–g13.15 it is at `+0x14` and the record is `0x18 + ceil4(length)`.

† Not verified against real files.

### Topology text

- Present on some sets, only of kind 0. The length word counts the closing NUL; the text holds no earlier NUL and is followed only by zero padding.
- Printable ASCII, a single parenthesised tree that starts `(SKIDL` and ends `)` plus NUL. Parentheses balance. It is not an IBIS file.
- **Unconfirmed:** the grammar is SigXplorer's topology (`.top`) format. Its top-level forms are `Circuits`, `Parts`, `Nodes`, `Ports`, `Stimuli`, `Notes`, `Constraints`, `MeasurementSets` and `VectorSets`. Parts carry IBIS buffer kinds (`IbisInput`, `IbisIO`, …), terms and properties; traces carry `impedance`, `propDelay`, `velocity`, `traceGeometry`.

## 14.5 `0x13` CLASS-CLASS ENTRY and `0x1A` CROSSTALK RELATION

Allegro's element table names both types, but neither is known to occur in a `.brd` file. Class-to-class rules are stored as `0x36` discriminator `0x0F` rows (14.11).

**Unknown.** The layout and size of both types.

## 14.6 `0x03` properties as rule values

### Record (g14.04–g16.01)

| Offset | Type | Field |
| --- | --- | --- |
| `+0x00` (w0) | u8 | type `0x03` |
| `+0x02` | u16 | property code (14.7) |
| `+0x04` (w1) | u32 | key |
| `+0x08` (w2) | u32 | previous property in the owner's chain. Following it through `0x03` records usually reaches the owner; otherwise the chain passes through a `0x30` TEXT that displays the value (owners `0x2B`, `0x32`, `0x2D`, `0x28`). |
| `+0x0C` (w3) | u32 | owner key: a record, a `0x36`/`0x0F` row id, or the design owner (14.7) |
| `+0x10` | u8 | value form (table below) |
| `+0x11` | u8 | flags. Known values: 0; `0x04` (on forms `0x64`, `0x65`, `0x66`, `0x68`, `0x6A`); `0x01` (on `0x6A`); `0x10` (on `0x64`). Meaning unknown. |
| `+0x12` | u16 | value length in bytes for text forms, including the NUL; 0 for fixed forms |
| `+0x14` (w5) | u32 | auxiliary word (§4.10): usually 0; in files that use it, a key-range number naming records of many types; meaning unknown. Subtype `0x65` has no value; its `+0x14` is the same word |
| `+0x18` (w6) | | value |

† g13.xx: no owner word and no `+0x14` word; form at `+0x0C`, length at `+0x0E`, value from `+0x10`.

† Not verified against real files.

### Value forms

| Form | Value bytes from `+0x18` | Meaning |
| --- | --- | --- |
| `0x64` | 4 | integer |
| `0x65` | 0 | presence: the property is set |
| `0x66` | 4 | length, i32 in board units |
| `0x67` | 4 | **Unknown.** |
| `0x68` | ceil4(length) | inline text, NUL-terminated |
| `0x69` | 8 | **Unknown.** |
| `0x6A` | 4 | string id (constraint-set references); other uses unknown |
| `0x6B` | ceil4(length) | **Unknown.** |
| `0x6C` | 4 + 4·*n*, *n* = u32 at `+0x18` | **Unknown.** |
| `0x6D` | ceil4(length) | **Unknown.** |
| `0x6E` | ceil4(length) | **Unknown.** |
| `0x6F` | ceil4(length) | **Unknown.** |
| `0x70` | 4 + *b* + 4·*a*; *a* = u16 at `+0x18`, *b* = u16 at `+0x1A` | **Unknown.** |
| `0x71` | ceil4(length) | **Unknown.** |
| `0x73` | ceil4(length) | **Unknown.** |
| `0x74` | as `0x70` | **Unknown.** |
| `0x78` | ceil4(length) | **Unknown.** |
| `0xF6` | 80 | **Unknown.** |

Any other form: 4 or 8 value bytes when the length word says so. A numeric value (`0x64`, `0x66`) can equal a string id by chance; decide by the form, never by the string table.

## 14.7 Property codes for rules

Property codes and DRC mode codes (§22) are separate numbering spaces that overlap: `0x0049` is `PROPAGATION_DELAY` here and `BONDPAD_TO_LINE_SPACING` as a mode.

### Set references and net-class domains

| Code | Name | Form | Value | Owners |
| --- | --- | --- | --- | --- |
| `0x01A0` | PhysicalCSet | `0x6A` | string id of a `0x1D` set name | nets, net classes, diff pairs, regions, Xnets, `0x0F` rows |
| `0x01A1` | SpacingCSet | `0x6A` | string id of a `0x1F` set name | `0x0F` rows, net classes, nets, regions, diff pairs |
| `0x0077` | ElectricalCSet | `0x6A` | string id of a `0x1E` set name | diff pairs, nets, Xnets, net classes, `0x04` groups |
| `0x01A2` | net-class domains | `0x64` | bit 1 (2) physical, bit 2 (4) spacing, bit 3 (8) electrical | net classes |

A set reference normally names an existing set of the right type; one that does not is ignored (14.11).

### Lengths (form `0x66`, board units)

| Code | Name | Code | Name |
| --- | --- | --- | --- |
| `0x01DB` | LINE_TO_SHAPE_SPACING | `0x01D3` | SMDPIN_TO_SMDPIN_SPACING |
| `0x01D5` | LINE_TO_SMDPIN_SPACING | `0x0250` | MECH_PIN_TO_MECH_PIN_SPACING |
| `0x01DA` | LINE_TO_LINE_SPACING | `0x0261` | MECH_PIN_TO_CONDUCTOR_SPACING |
| `0x01D8` | LINE_TO_THRUVIA_SPACING | `0x02F8` | MIN_METAL_SPACING |
| `0x01E1` | BBV_TO_LINE_SPACING | `0x08D1` | DP_PHASE_TUNE_SPC_TOL |
| `0x01F0` | LINE_TO_TESTVIA_SPACING | `0x08D0` | DP_PHASE_TUNE_LEN_TOL |
| `0x026D` | MVIA_TO_LINE_SPACING | `0x08C9` | MAX_RSS_FIBERWEAVE_IGNORE_LEN |
| `0x005C` | MIN_NECK_WIDTH | `0x0168` | DYN_FIXED_THERM_WIDTH |
| `0x01FB` | MAXIMUM_NECK_LENGTH | `0x0794` | DFF_MAX_VIA_ALGN_TOL |
| `0x0228` | SN_SHAPE_TO_SMDPIN_SPACING | `0x0065` | DIFFP_PRIMARY_GAP |

These codes always use form `0x66`. Owners: nets, net classes, regions, diff pairs, Xnets, `0x0F` rows; `0x0250`, `0x0261`, `0x02F8`, `0x0794`, `0x08C9`–`0x08D1` and `0x0168` also on the design.

### Angles (form `0x64`, millidegrees)

| Code | Name |
| --- | --- |
| `0x0354` | MINIMUM_LINE_TO_LINE_ANGLE |
| `0x0355` | MINIMUM_LINE_TO_SHAPE_ANGLE |
| `0x0356` | MINIMUM_LINE_TO_PAD_ANGLE |
| `0x0357` | MINIMUM_SHAPE_EDGE_ANGLE |
| `0x08D2` | DP_PHASE_TUNE_ANG_TOL |
| `0x08C8` | MAX_RSS_FIBERWEAVE_ANGLE |

### Scalars and text

| Code | Name | Form | Remarks |
| --- | --- | --- | --- |
| `0x0049` | PROPAGATION_DELAY | `0x6A` | value word meaning unknown |
| `0x0063` | RELATIVE_PROPAGATION_DELAY | `0x6A` (flag `0x01` on some) | owners: match groups, `0x26` relations, `0x1E` sets; value word meaning unknown |
| `0x007A` | DIFFERENTIAL_PAIR | `0x68` | on nets: the partner net |
| `0x0079` | MAX_VIA_COUNT | `0x64` | |
| `0x0389` | CDS_DI_CONTROL_MASK | `0x64` | design |
| `0x006F` | DIFFP_PHASE_TOL | `0x68` | text with unit, e.g. `0.33 mm` |
| `0x0027` | VOLTAGE | `0x68` | on nets |
| `0x011E` | TOTAL_ETCH_LENGTH | `0x68` | composite, below |
| `0x0037` | (cross-reference path) | `0x68` + flag `0x04` | on nets and `0x10` FUNCTION INSTANCE records |
| `0x0263` | **Unknown.** | `0x71` | on nets, diff pairs, Xnets |
| `0x02FE` | **Unknown.** | `0x65` | on nets |

### Composite text values

The text is colon-separated. Each field takes the listed number of parts.

| Code | Leading owner name | Fields (parts) | Empty parts allowed |
| --- | --- | --- | --- |
| `0x0049` | no | PATH_TYPE (2), MIN (1), MAX (1) | no |
| `0x0063` | yes: the owning group's name | SCOPE (1), PATH_TYPE (2), CNS (2) | no |
| `0x011E` | no | MIN (1), MAX (1) | yes |

`0x011E` parts carry a unit suffix: `mil`/`mils` (× 0.0254 mm), `mm`, `in`/`inch` (× 25.4 mm), `um` (× 0.001 mm); a bare number is mm.

### Design-level options

Design-level properties hang off the **design owner**, a key no record holds: the sentinel of header list 23 in g15.00, g15.02 and g16.01 (sentinel word at `0x118`, chain head at `0x11C`), and the sentinel of header list 10 in g14.04–g14.14 (sentinel word at `0x8C`, chain head at `0x90`) (§2.3, §13.4). The design-level codes usually have that owner; they can also sit on symbols.

| Code | Name | Form |
| --- | --- | --- |
| `0x0157` | pin delay enabled | `0x65` (present = on) |
| `0x0159` | via vertical length enabled | `0x65` |
| `0x078C` | soldermask overlap enabled | `0x65` |
| `0x0752` | PAD_CLINE_TOUCH_CONNECTIONS | `0x65` |
| 16000 + *n* | user property *n* of the dictionary (14.9) | text |

## 14.8 DRC analysis modes

`0x36` discriminator `0x06` holds one 8-byte item per DRC check: mode code, a flag byte, and the mode (0 off, 1 on, 2 batch). Layout and the code table are in §22.

## 14.9 User property dictionary (`0x36` discriminator `0x02`)

| Offset | Type | Field |
| --- | --- | --- |
| `+0x08` (w2) | u32 | next on header list 19 |
| `+0x10` (w4) | u32 | capacity (entries allocated; sizes the record) |
| `+0x14` (w5) | u32 | entries in use |
| `+0x18` (w6) | u32 | usually the last index (entries − 1); sometimes a larger value |
| `+0x24` (w9) | 108 × capacity | entries (g14.09–g16.01); `+0x20` in g14.04 |

Entry (108 bytes from g14.04; † 88 bytes in g13.00–g13.04, 100 in g13.0C–g13.15):

| Entry offset | Type | Field | Known values |
| --- | --- | --- | --- |
| `+0x00` | char[32] | property name, NUL-terminated | usually printable |
| `+0x20` | u32 | **Unknown.** | usually `0x01010014`; also `0x01010010`, `0x01000014`, `0x01010012`, `0x01010007`, 0 |
| `+0x24`, `+0x28` | u32 | **Unknown.** | flag-like values; often 0 |
| `+0x2C`–`+0x50` | u32 × 10 | **Unknown.** | usually 0; small integers or flag-like values otherwise |
| `+0x54` | f64 (halves swapped) | lower limit | usually −DBL_MAX, else 0 |
| `+0x5C` | f64 (halves swapped) | upper limit | usually +DBL_MAX, else 0 |
| `+0x64` | u32 | **Unknown.** | usually 0, small integers otherwise |
| `+0x68` | u32 | **Unknown.** | usually 1, else 0 |

The property code of entry *n* is 16000 + *n*.

† Not verified against real files.

## 14.10 Planning settings (`0x21` subtype `0x34`)

At most one record per design (usually present), 1,152 bytes, `+0x03` = 2. Width-multiple fields are i32:

| Value | Meaning |
| --- | --- |
| −2,147,483,648 | not set |
| −2,147,483,647 | `NL` (no limit) |
| ≥ 0 | absolute length, board units |
| < 0 | (−value / 100) × trace width |

| Offset | Field | Encoding | Usual value |
| --- | --- | --- | --- |
| `+0x10` (w4) | flags | bit 0 `PLAN_BUNDLE_SPACING` (0 Default, 1 MinDRC); bit 2 transition count set (clear = `NL`); bit 3 `PLAN_LAYER_MATCH` | 0 |
| `+0x14` (w5) | `PLAN_MAX_TRANSITION_COUNT` | u32 | 0 |
| `+0xAA` | `PLAN_ELONGATION_PATTERN` | u16: 1 TROMBONE, 2 ACCORDION | 2 |
| `+0xB0` | `PLAN_CORNER_TYPE` | u16: 0 = 90°, 1 = 45° | 1 |
| `+0xB8` (w46) | `PLAN_CORNER_LEN` | width multiple | −100 |
| `+0xD8` (w54) | `PLAN_MIN_WRAP_GAP` | width multiple | −300 |
| `+0xF8` (w62) | `PLAN_MIN_AMPLITUDE` | width multiple | −300, or `NL` |
| `+0x118` (w70) | `PLAN_MAX_AMPLITUDE` | width multiple | −4,000, or `NL` |
| `+0x138` | `PLAN_TR_CORNER_TYPE` | u16: 0 = 90°, 1 = 45° | 1 |
| `+0x13E` | `PLAN_TR_MAX_LEVELS` | u16 | 1 |
| `+0x140` (w80) | `PLAN_TR_CORNER_LEN` | width multiple | −100 |
| `+0x160` (w88) | `PLAN_TR_MIN_WRAP_GAP` | width multiple | −300 |
| `+0x180` (w96) | `PLAN_TR_MIN_AMPLITUDE` | width multiple | −300 |
| `+0x3BC` (w239) | **Unknown.** | length, board units | 2.54 mm |

**Unknown.** The other bytes of the record.

## 14.11 How rules attach to objects

### Owners

| Owner | Record | Remarks |
| --- | --- | --- |
| Net | `0x1B` | |
| Net class | `0x2C` kind `0x15` | members: nets, diff pairs, Xnets, net groups, kind `0x04` groups |
| Net group | `0x2C` kind `0x1E` | members: nets, Xnets, diff pairs |
| Differential pair | `0x2C` kind `0x03` | always exactly 2 members (nets or Xnets), in a `0x3C` list. `0x26` records link the same members to the pair: on 4,072 of 4,072 pairs with a list, the list's keys equal the linked keys. 1,950 of 6,147 pairs read have no list |
| Xnet | `0x2C` kind `0x02` | members: nets, in a `0x37` list |
| Match group | `0x2C` kind `0x06` | members: nets, Xnets and pin pairs |
| Pin pair | `0x2C` kind `0x05` | always exactly 2 members, both `0x32` pins; no name; `+0x0C` names the net |
| Region | `0x2C` kind `0x16` | members: `0x28` shapes on class 22 (§9) |
| Constraint set | `0x1D`, `0x1F`, `0x1E` | its own chain head (14.2–14.4) |
| Class-to-class row | `0x36` disc `0x0F` row id | below |
| Design | design owner (14.7) | |

`0x2C` fields and the complete group-kind table are in §5b.15. A group's name is the string id at `+0x18` (w6); its property chain head is `+0x20` (w8); its first member list is `+0x1C` (w7).

### Class-to-class and class-in-region rows (`0x36` discriminator `0x0F`)

| Offset | Type | Field |
| --- | --- | --- |
| `+0x10` (w4) | u32 | capacity (rows allocated; sizes the record) |
| `+0x14` (w5) | u32 | rows in use |
| `+0x24` (w9) | 20 × capacity | rows (g14.09–g16.01); `+0x20` in g14.04. Unused rows are zero. |

| Row offset | Type | Field |
| --- | --- | --- |
| `+0x00` | u32 | row id: owner key of the row's `0x03` properties; no record holds it |
| `+0x04` | u32 | net class (`0x2C` kind `0x15`) |
| `+0x08` | u32 | second net class, or 0 |
| `+0x0C` | u32 | region (`0x2C` kind `0x16`), or 0 |
| `+0x10` | u32 | head of the row's `0x03` property chain, or 0 |

| Row shape | Meaning |
| --- | --- |
| class, class, 0 | class-to-class rule |
| class, class, region | class-to-class rule inside a region |
| class, 0, region | class rule inside a region |

The rows' properties are usually `0x01A1` SpacingCSet references; `0x01A0` references and length overrides also occur.

### Which set a net uses

A net takes a set from a reference on itself first, then from the groups that contain it. A value that names no existing set is ignored.

**Unknown.** The full precedence between net class, net group, diff pair, Xnet, region and class-to-class rows.

## 14.12 Constraint Manager XML in the attachment tail

| Attachment | Encoding | Content |
| --- | --- | --- |
| `DBAttachFile` | ZIP | Constraint Manager database format: `FileType.txt`, `FormatVersion.txt`, `Header.xml`, `userPropertyDefinitions.xml`, `objects/Design.xml`, `objects/GenericLayer.xml`, `objects/PhysicalCSet.xml`, `objects/SpacingCSet.xml`, `objects/SameNetSpacingCSet.xml`; sometimes `uiCustomization/*.xml` (worksheet layouts). A file can carry two `DBAttachFile` sections. |
| `CMDBbase` | ZIP, stored | same format: `objects/Net.xml`, `Pin.xml`, `Gate.xml`, `Xnet.xml`, `NetClass.xml`, `DiffPair.xml`, and sometimes the constraint sets, `Region.xml`, `Stackup.xml`, plus a nested `Attachments/cmdbview.dat/…` copy |

The XML files share one schema: every XML member of both archives has the root element `root`, which holds `<o N="name">` objects, each with `<a N="attribute">` children that hold `<v>` values.

**The binary records are authoritative.**

- `DBAttachFile` mirrors the constraint sets: its PhysicalCSet, SpacingCSet and SameNetSpacingCSet objects correspond to the `0x1D`, `0x1F` subtype 0 and `0x1F` subtype 1 records. Counts and names usually agree with the binary records but can differ.
- `CMDBbase` usually disagrees with the binary records (net-class names, Xnet counts, net counts). It is an older snapshot.
- `CMFDBAttachment` (plain XML, usually present) is not Constraint Manager data. Its root element is `Cadence_Material_Lib`: the Cadence material library used by the cross-section editor (`Material`, `Dielectric`, `Metal`, `Thermal` elements).

**Unknown.** When Allegro writes `CMDBbase`, and whether Allegro reads `DBAttachFile` back or only writes it.

---

# 15. Manufacturing

## Points that are easy to misread

- Films are `0x38` → `0x39` → `0x3A` chains, with these details. The films are on header list 14 and chain through `0x38 +0x08`. `0x38 +0x0C` names the film's single `0x39`; `0x39 +0x08` names the film back; `0x39 +0x0C` names the first `0x3A`. The `0x3A` entries chain through `+0x08`, and the **last one names its own `0x39`**, not 0 (15.1).
- Header lists are `[sentinel][head]` pairs (§2.3). The chains used here end on the sentinel: films (list 14), figures (lists 2 and 16) and DRC markers (lists 11 and 22). DRC markers use two lists; byte 0 of `+0x38` in each marker matches the list (15.3), but what selects the list is **Unknown.**

---

## 15.1 Artwork films: `0x38`, `0x39`, `0x3A`

A film is one `0x38` ARTWORK FILM, one `0x39` ARTWORK BLOCK holding its parameters, and a chain of `0x3A` ARTWORK CLASS records, one per class/subclass plotted on the film.

### Sizes

| Type | g13.00–g13.10 † | g13.15 † | g14.04 | g14.09–g16.01 |
| --- | --- | --- | --- | --- |
| `0x38` | 64 | 52 | 52 | 56 |
| `0x39` | 60 | 60 | 60 | 60 |
| `0x3A` | 16 | 16 | 16 | 20 |

† Not verified against real files.

### Chain

```
header list 14 ──> 0x38 ──+0x08──> 0x38 ──> … ──> sentinel of list 14
                    │+0x0C
                    v
                   0x39 (+0x08 → the 0x38)
                    │+0x0C
                    v
                   0x3A ──+0x08──> 0x3A ──> … ──> the 0x39's own key
```

- The list-14 chain reaches every `0x38` and ends on the list's sentinel (§2.3), and every `0x3A` is reached exactly once.
- A film with no entries has `0x39 +0x0C` = 0.
- A design without films has head 0 on list 14.

### `0x38` ARTWORK FILM

The fields are the same in g14.04 and g14.09–g16.01. g14.09 adds the zero word `+0x34`.

| Offset | Type | Field | Units |
| --- | --- | --- | --- |
| `+0x01` | u8 | 0 | |
| `+0x02` | u8 | 0 (rarely 1) | |
| `+0x03` | u8 | film sequence number (not always unique) | |
| `+0x04` (w1) | u32 | key | |
| `+0x08` (w2) | u32 | next film, or the list-14 sentinel | |
| `+0x0C` (w3) | u32 | key of the film's `0x39` | |
| `+0x10` (w4) | u32 | film name, string id (§3). In the 64-byte record before g13.15: the name itself, 20 bytes, NUL-padded | |
| `+0x14` (w5) | u32 | Known values: 0, or a string id; meaning unknown | |
| `+0x18` (w6) | u32 | undefined line width | design units |
| `+0x1C`–`+0x31` | u16 × 11 | Known value: the sequence 10, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10; meaning unknown | |
| `+0x32` | u8 | flags (below) | |
| `+0x33` | u8 | flags (below) | |
| `+0x34` (w13) | u32 | 0 (g14.09 and later only) | |

Film flags:

| Byte | Bit | Meaning |
| --- | --- | --- |
| `+0x32` | `0x01` | **Unknown.** Usually on films of inner conductors. **Unconfirmed:** negative plot. The bit is clear on all 60 film records of the four fixture boards from 16.6 on that ship Gerbers, plane layers included, and each of their 52 Gerber files states `Mode: Positive` |
| `+0x32` | `0x02` | **Unknown.** Usually on films of outer conductors |
| `+0x32` | `0x04` | **Unknown.** Only on films without conductor layers |
| `+0x32` | `0x20`, `0x40`, `0x80` | **Unknown.** The usual default (`0xE0`) |
| `+0x33` | `0x01` | **Unknown.** Default |
| `+0x33` | `0x04` | **Unknown** |
| `+0x33` | `0x08` | **Unknown** |
| `+0x33` | `0x10` | **Unknown** |

Allegro's film form also holds mirror, rotation, offset, plot mode, full-contact thermal reliefs, missing-aperture drawing, aperture rotation, shape-fill suppression and vector-based pad behaviour. Which bits or fields store them: **Unknown.**

### `0x39` ARTWORK BLOCK

| Offset | Type | Field | Units |
| --- | --- | --- | --- |
| `+0x02` | u8 | Known values: 0 (usual), 1; meaning unknown | |
| `+0x04` (w1) | u32 | key | |
| `+0x08` (w2) | u32 | the owning `0x38` | |
| `+0x0C` (w3) | u32 | first `0x3A`, or 0 | |
| `+0x10`–`+0x2C` | | 0 | |
| `+0x2D` | u8 | Known values: 0 (usual), 1; meaning unknown | |
| `+0x2E` | u8 | suppress unconnected pads: 0 = suppress, non-zero = keep (usually 1) | |
| `+0x31` | u8 | Known values: 1 (usual), 0; meaning unknown | |
| `+0x32` | u8 | Known values: 1 (usual), 0; meaning unknown | |
| `+0x34` | u32 | 0 | |
| `+0x38` (w14) | u32 | shape bounding box (often 0; otherwise usually 100 mil, Allegro's default) | design units |

All bytes not listed are 0.

**Suppressed pads, on the shipped films.** Of the 76 film records of the five fixture boards that ship Gerber films, six have `+0x2E` = 0: `lyr2` and `lyr5` of `BeagleBone-Black`, and `xM_RevC1_lyr2` to `xM_RevC1_lyr5` of `BeagleBoard-xM`. The other 70 have 1. Six of the 68 shipped Gerber films leave pads out, and they are the films of those six records (§24.8). Each of the six draws one copper layer. A film with the byte at 0 leaves out a pad of a pin or via on a copper layer when all three hold:

- the layer is neither the first nor the last copper layer the padstack has a pad on (the three microvias of `BeagleBoard-xM` that end on `LYR3-SIG` with nothing connected there are plotted);
- no track of the pad's net has a vertex on the pad;
- no shape of the pad's net touches the pad.

With that rule the six films are reproduced with no differing pixel. On them the rule leaves out 5,604 pads and keeps 2,116: 5,550 left out are on a net and 54 are on no net (7 on each film of `BeagleBone-Black`, 10 on each film of `BeagleBoard-xM`); 1,761 are kept for a track or shape of their net and 355 as the end of their padstack (174 on `xM_RevC1_lyr2`, 181 on `xM_RevC1_lyr3`). A pad on no net is left out like any other: nothing of a net can touch it, and all 54 are absent from the films. The test that measured this takes a track vertex to be on a pad when it lies within half the pad's larger dimension of the pad's centre, and a shape to touch a pad when the pad's centre or one of eight points on its rim is inside the shape and outside its voids.

**Over every fixture board.** The eleven fixture boards hold 193 film records: `BeagleBoard-xM` 16, `BeagleBone-Black` 15, `CutiePi` 15, the CC13xx evaluation module 14, `LAUNCHXL-CC1310` 16, `reComputer Industrial J201` 20, `reComputer J202` 20, `reComputer J401` 20, `reServer Industrial J401` 20, `reServer J2032` 18, `dune-gps-interface-board` 19. The six records above are the only ones with `+0x2E` = 0, so every record with the byte at 0 has a shipped film that proves its meaning, and none is without one: 4 of 4 on `BeagleBoard-xM`, 2 of 2 on `BeagleBone-Black`, none on the other nine boards.

**A film is not a layer.** A film lists classes and subclasses, and a layer could be on several films or on none. On the fixture boards no film lists two copper layers, and each of the 64 copper layers is listed by a film. Two copper layers of `dune-gps-interface-board` are each listed by two films, and both films of each have the byte at 1. No copper layer is on films that disagree. **Unverified:** what a layer is when its films disagree, or when no film lists it; no fixture board has either case, and the reader then states nothing for the layer (§24.2).

**Other places a pad is left off.** Allegro also suppresses unconnected pads by a setting of each layer, ETCH bit `0x200` (§9.6), with an option of each padstack to keep them, `0x1C` byte `+0x21` (§10.3); the shapes of 26 boards prove both. Whether a film then also leaves the pad out: **Unknown.**

### `0x3A` ARTWORK CLASS

| Offset | Type | Field |
| --- | --- | --- |
| `+0x02` | u8 | class (§9.3) |
| `+0x03` | u8 | subclass (§9.4) |
| `+0x04` (w1) | u32 | key |
| `+0x08` (w2) | u32 | next `0x3A`; the last entry holds the key of its `0x39` |
| `+0x0C` (w3) | u32 | 0 |
| `+0x10` (w4) | u32 | 0 (g14.09 and later only) |

A `0x3A` can name a user subclass that no longer exists (subclass ≥ list length). Skip such entries.

## 15.2 Figures: `0x0C` FIGURE

A figure is a drill symbol or a marker drawn on a manufacturing or drawing layer.

### Where figures live

Every figure is on exactly one of two header lists (§2.3); both chains end on their sentinels:

| List | Figures |
| --- | --- |
| 2 | free-standing figures: one DRAWING FORMAT/DRAWING_ORIGIN marker per design (class 4, subclass `0xF8`), and other markers on BOARD GEOMETRY, DRAWING FORMAT and MANUFACTURING layers |
| 16 | drill-legend figures |

### Record

| g14.09–g16.01 | g14.04 | Type | Field | Units |
| --- | --- | --- | --- | --- |
| `+0x02` | `+0x02` | u8 | class: known values 7, 1, 4 | |
| `+0x03` | `+0x03` | u8 | subclass | |
| `+0x04` (w1) | `+0x04` | u32 | key | |
| `+0x08` (w2) | `+0x08` | u32 | next figure on list 2 or 16, or the sentinel | |
| `+0x0C`, `+0x10` | `+0x0C`, `+0x10` | u32 | 0 | |
| `+0x14` (w5) | `+0x14` | u32 | figure code: bits 0–7 a shape (below), bit 8 a flag | |
| `+0x18` (w6) | `+0x18` | char[4] | characters, NUL-padded | |
| `+0x1C`–`+0x27` | `+0x1C`–`+0x23` | | 0 | |
| `+0x28` (w10) | `+0x24` | i32 | centre X | design units |
| `+0x2C` (w11) | `+0x28` | i32 | centre Y | design units |
| `+0x30` (w12) | `+0x2C` | i32 | width | design units |
| `+0x34` (w13) | `+0x30` | i32 | height | design units |
| `+0x38` (w14) | `+0x34` | u32 | key of the `0x26` RELATION that ties the figure to its legend group (legend figures), else 0 | |
| `+0x3C` (w15) | `+0x38` | u32 | octant word: the octant of the rotation in the low 4 bits; bits 4–7 always 0; bits 8–31 unrelated data (the large values on legend figures) (§6.10) | |
| `+0x40` (w16) | `+0x3C` | u32 | rotation, millidegrees: 0, 90,000, 180,000, 270,000 and others. The octant rule holds | 0.001° |
| g13.xx † | | | layout **Unknown** (record 56 bytes) | |

† Not verified against real files.

### Figure codes

The padstack drill symbol (§10.3) uses the same codes.

| Code | Shape | Notes |
| --- | --- | --- |
| 0 | none: draw the characters only | |
| 2 | circle | width = height |
| 3 | **Unconfirmed:** octagon (the padstack code for an octagon) | width = height |
| 4 | cross (+): a horizontal and a vertical centre line | width = height |
| 5 | square | width = height |
| 6 | **Unconfirmed:** rectangle (the padstack code for a rectangle) | width ≠ height, almost always |
| 7 | diamond: the outline through the four edge midpoints | |
| 8 | **Unknown** | |
| 11 | **Unconfirmed:** oblong, long in X (padstack code `0x0B`) | width ≠ height |
| 12 | **Unconfirmed:** oblong, long in Y (padstack code `0x0C`) | |
| 15 | **Unknown.** **Unconfirmed:** hexagon | width = height |
| 16 | **Unknown.** **Unconfirmed:** hexagon (second orientation) | |
| 18 | triangle: both bottom corners and the top centre | width = height |

- Bit 8 (`0x100`) occurs with shapes 2, 5, 6 and 11. Meaning: **Unknown.**
- A figure with code 0 shows its characters, centred, with height = `+0x34` and width ratio = width / height.
- Shapes are drawn with the given width and height around the centre.

### Drill legend

- A drill legend is a `0x2C` GROUP of kind `0x10` (§5b). A legend group's name usually begins `DRILL_LEGEND`.
- The group's member lists (`0x37`, reached from group `+0x1C`) contain the legend's figures and the `0x30` text of the legend table.
- Each legend figure points to its group through the `0x26` at figure `+0x38`.
- A legend figure repeats a padstack's drill symbol: code, width, height and characters usually equal those of a `0x1C` in the same file (§10.3). That ties each legend row to its holes without parsing the table text.
- The table text includes the line `BY LAYER: <start> to <end>` and a column headed `FINISHED_SIZE`; the figure's row gives the drill size.
- Subclasses: legend figures sit on MANUFACTURING user subclasses (often named `NCLEGEND-<a>-<b>`), not on the fixed NCDRILL_FIGURE (`0xF7`) and NCDRILL_LEGEND (`0xF8`). Those two fixed subclasses normally appear only in film entries.

## 15.3 DRC markers: `0x0A` DRC ERROR

### Where they live

| Header list | Flag byte `+0x38` (g14.09+) |
| --- | --- |
| 11 | 1 or 2 |
| 22 | 4 |

- Every marker is on exactly one of the two lists; both chains end on their sentinels.
- A design can use list 11, list 22 or both. A design with no markers has both heads 0.
- List heads: list 11 at `0x98` (g14.xx) / `0xBC` (g15.00, g15.02, g16.01); list 22 at `0xF0` / `0x114` (§2.3).
- What decides the list: **Unknown.** **Unconfirmed:** list 22 holds waived markers.
- Markers are derived data. Allegro's batch DRC creates them; DBDoctor's repair does not. After a geometry edit, stale markers stay until the next DRC run (§17).

### Size

| g13.00–g13.15 † | g14.04 | g14.09–g16.01 |
|---|---|---|
| 68 | 72 | 76 |

† Not verified against real files.

### Record

| g14.09–g16.01 | g14.04 | Type | Field | Units |
| --- | --- | --- | --- | --- |
| `+0x02` | `+0x02` | u8 | class 5 (DRC ERROR CLASS) | |
| `+0x03` | `+0x03` | u8 | subclass: a conductor index, or fixed `0xF5`, `0xF9`–`0xFD` (§9.5) | |
| `+0x04` (w1) | `+0x04` | u32 | key | |
| `+0x08` (w2) | `+0x08` | u32 | next marker, or the list sentinel | |
| `+0x0C` (w3) | `+0x0C` | u32 | 0 | |
| `+0x10` (w4) | `+0x10` | u32 | usually 0, or `(kind << 24) \| code`. Kind 1: `code` is a `0x03` property code (§13) that occurs in the same file (for example `0x010F`, `0x005C`, `0x0261`); **Unconfirmed:** the property whose rule the marker reports. Kind 14: **Unknown** | |
| `+0x14` (w5) | `+0x14` | i32 | point 1 X: the marker position | design units |
| `+0x18` (w6) | `+0x18` | i32 | point 1 Y | design units |
| `+0x1C` (w7) | `+0x1C` | i32 | point 2 X (sometimes equal to point 1) | design units |
| `+0x20` (w8) | `+0x20` | i32 | point 2 Y | design units |
| `+0x24` (w9) | `+0x24` | u32 | constraint-set name, string id (usually equal to a `0x1D`/`0x1F` set name), or 0 | |
| `+0x28` (w10) | `+0x28` | u32 | object A: the object the marker is raised against | |
| `+0x2C` (w11) | `+0x2C` | u32 | object B: the other object, or 0 | |
| `+0x30` (w12) | – | u32 | 0 | |
| `+0x34` (w13) | `+0x30` | u32 | check code: bits 0–15 = DRC-mode code (§22), bits 16–31 = flags | |
| `+0x38` (w14) | `+0x34` | u32 | byte 0: 1 or 2 (list 11) or 4 (list 22); byte 1: 0; byte 2: `0x0D`; byte 3: `0x66` (usual), `0x11`, `0x64`, `0x10`, `0x68`, `0x19` | |
| `+0x3C` (w15) | `+0x38` | u32 | Known values: a design-unit magnitude, 0, `0xFFFFFFFF`. **Unconfirmed:** the actual value DRC found | design units |
| `+0x40` (w16) | `+0x3C` | u32 | 0 | |
| `+0x44` (w17) | `+0x40` | u32 | head of the marker's property chain (`0x03`), or 0 | |
| `+0x48` (w18) | `+0x44` | u32 | a `0x2C` group or `0x26` relation, or 0 (usual) | |

The g14.04 column follows from a one-word shift. † In g14.04, `+0x10` and `+0x24` rest on that shift alone.

Objects A and B can be: `0x33` vias, `0x15`/`0x16`/`0x17` segments, `0x01` arcs, `0x28` shapes, `0x32` pins, `0x0E` filled rectangles, `0x2C` groups, `0x24` rectangles, `0x05` connect lines, `0x1B` nets, `0x31` text lines. B is sometimes 0. Moving object A moves the marker; Allegro files each marker in the sector table as the single point `+0x14`/`+0x18` (§16).

### Check codes

The check code identifies the DRC mode that raised the marker; the mode numbers are those of §22. The object types agree with the mode name. Some codes and the objects they name:

| Code | DRC mode | Objects (A/B) |
| --- | --- | --- |
| `0x0000` | PACKAGE_PACKAGE | shape/shape |
| `0x0001` | PACKAGE_KEEPIN | shape/shape |
| `0x0002` | PACKAGE_TO_KEEPOUT_SPACING | shape/shape |
| `0x000A` | SMDPIN_TO_SMDPIN_SPACING | pin/pin |
| `0x000C` | LINE_TO_SMDPIN_SPACING | pin/segment |
| `0x0016` | LINE_TO_LINE_SPACING | segment/segment |
| `0x0018` | **Unknown** | segment/shape |
| `0x001D` | BBV_TO_BBV_SPACING | via/via |
| `0x0021` | BBV_TO_LINE_SPACING | segment/via |
| `0x0025` | **Unknown** | shape/via |
| `0x0026` | **Unknown** | via/shape |
| `0x00AA` | MVIA_TO_MVIA_SPACING | via/via |
| `0x00AC` | MVIA_TO_SMDPIN_SPACING | pin/via |
| `0x00AF` | MVIA_TO_LINE_SPACING | via/segment |
| `0x00B4` | **Unknown** | via/shape |
| `0x00B6` | **Unknown** | via/shape |
| `0x00D4` | SN_LINE_TO_LINE_SPACING | segment/segment |
| `0x0259` | **Unknown** | segment/none |
| `0x0277` | MAX_LINE_WIDTH | segment/none |
| `0x0A4E` | DFA_PKG_TO_PKG_SPACING | shape/shape |

- Codes known to occur that are not in §22: `0x000F`, `0x0013`, `0x0014`, `0x0015`, `0x0018`, `0x0019`, `0x001B`, `0x001C`, `0x0024`, `0x0025`, `0x0026`, `0x004B`, `0x004C`, `0x00B4`, `0x00B5`, `0x00B6`, `0x0153`, `0x0154`, `0x019A`, `0x021F`, `0x0221`, `0x0259`, `0x025A`, `0x025D`, `0x0265`, `0x02BF`, `0x02C0`, `0x02C1`, `0x02C5`, `0x02EE`, `0x02EF`, `0x02F0`, `0x02FB`, `0x02FD`, `0x02FE`, `0x0300`, `0x0310`. Names: **Unknown.**
- Known flag bits in bits 16–31: `0x0001`, `0x0004`, `0x0010`, `0x0020`, `0x0100`, `0x0200`, `0x0400`, `0x0800`, `0x1000`, `0x8000` (alone and combined). Meaning: **Unknown.**
- The actual and required values: **Unknown**, except the **Unconfirmed** `+0x3C`.

### DBDoctor messages

DBDoctor reports problems as message ids `SPMH<family>-<number>`. An id corresponds to the negative integer `−(family × 1,000,000 + number)`; the message texts are not stored in the board.

| Family number | Prefix |
| --- | --- |
| 3 | `SPMHA1` |
| 11 | `SPMHDB` |
| 34 | `SPMHUT` |

Messages tied to the file format:

| Id | Text or meaning |
| --- | --- |
| `SPMHA1-11` | Bad segments declaration |
| `SPMHA1-17` | Illegal BRANCH identifier |
| `SPMHA1-62` | Illegal parent identifier |
| `SPMHA1-91` | raised for a fillet |
| `SPMHA1-108` | Illegal line segment end points |
| `SPMHA1-127` | Illegal subclass |
| `SPMHA1-148` | No such obstacle |
| `SPMHA1-230` | `POINTER TO %s INVALID`: non-recoverable corruption |
| `SPMHDB-32` | pad not on subclass |
| `SPMHDB-42` | run batch DRC to regenerate DRC errors |
| `SPMHDB-43` | ratsnest lines are out of date |
| `SPMHDB-170` | Illegal constraint set name identifier |
| `SPMHDB-226` | Inconsistent rotation data |
| `SPMHDB-271` | Illegal connection, element must be on same layer |
| `SPMHDB-391` | fillet shape was deleted due to a change in connectivity |
| `SPMHUT-17` | schedule contains an illegal disconnected branch |
| `SPMHUT-18` | schedule entry is not `0x22`/`0x32`, or already has `0x2000` set |

- When DBDoctor finds errors it attaches its log to the design as the `DBDOCTOR_ATTACHMENT` attachment (§16). The payload is often empty (a lone NUL or nothing), otherwise plain text. Message ids known to appear in it: `SPMHUT-144`, `SPMHA1-97`, `SPMHDB-224`, `SPMHDB-42`, `SPMHDB-191`, `SPMHUT-1`. DBDoctor messages and DRC markers are separate: either can be present without the other.
- Allegro runs a partial consistency check on every save and writes `<name>.SAV` when it fails.

## 15.4 Other manufacturing data

| Item | Where |
| --- | --- |
| Drill symbols of padstacks | `0x1C` (§10.3) |
| NC drill parameters (format, units, zero suppression, offsets) | **Unknown** |
| Artwork (photoplot) control parameters beyond the per-film fields | **Unknown** |
| NC route path | user subclass on BOARD GEOMETRY (named `NCROUTE_PATH` in Allegro's templates); ordinary geometry |
| Dimensions | no dimension object is known; dimension drawings are ordinary geometry on BOARD GEOMETRY/DIMENSION (`0xF9`). Their structure: **Unknown** |
| Cross-section chart | ordinary geometry on MANUFACTURING/XSECTION_CHART (`0xF0`) and a `0x2C` table group named `XSECTION_TABLE`; content beyond that **Unknown**. The stackup itself: §9.8 |
| Photoplot outline | geometry on MANUFACTURING/PHOTOPLOT_OUTLINE (`0xFD`) |
| Dynamic-shape thermal and fill parameters | `0x21` subtype `0x17` (§8.8) |
| Plated-hole display | g16.01 header word `0x11AC`, bit `0x400`: Allegro toggles it with the plated-holes display setting and changes nothing else. Usually set |
| Drawing extents | not stored: the rectangle at header `0x638` is not a bounding box (§2.7, §17); compute extents from the geometry |
| Manufacturing attachments (`CMFDBAttachment`, `DFA_DBAttachFile`, `DFACSET_DBAttachFile`, `StepOutConfiguration`, `STEP3D_*`, `idx_*`, `MARKUP_DB_JSON`) | §16 |

## 15.5 Unknowns

- Film flags at `0x38 +0x32` and `+0x33`; `0x38 +0x14` and the constant u16 run; `0x39 +0x02`, `+0x2D`, `+0x31`, `+0x32`; which fields hold mirror, rotation, offset and plot mode. The film fields before g14.04 other than the name and the suppressed-pads byte.†
- Figure codes 8, 15 and 16 and the `0x100` bit; bits 8–31 of the figure octant word; the figure layout before g14.04.†
- DRC: what puts a marker on list 22; check codes absent from §22; the flag bits of the check code; `+0x38` bytes 0 (1 vs 2) and 3; `+0x3C`; kind 14 in `+0x10`; the layout before g14.04.†
- NC drill and artwork control parameters; dimension objects; the `DBDOCTOR_ATTACHMENT` log format beyond plain text.

† Not verified against real files.

---

# 16. Everything else

Content that is not geometry, text, shapes, layers, padstacks, components, connectivity, properties, constraints or manufacturing data: groups, parameter blocks, colours, rigid-flex zones and bends, 3D models, design settings, and the attachment tail.

**Points that are easy to misread**

| Fact |
| --- |
| No `0x21` payload holds ZIP, gzip, zlib or XML data. `0x21` records are fixed-layout parameter blocks (16.2). Constraint Manager XML sits in the attachments `DBAttachFile` and `CMDBbase` (§14.12). |
| On `0x2C` GROUP byte 2 of a record is the group kind (16.1), and on `0x21` it is the subtype (16.2). |

## 16.1 `0x2C` GROUP

A named or anonymous collection of objects: 44 bytes from g14.04 (36 bytes in g13.xx †). Top-level groups are chained on header list 15. The record layout and the complete kind table (containers, members, meanings) are in §5b.15; `+0x10` is the display word and `+0x28` the auxiliary word (§4.10).

† Not verified against real files.

Facts about groups that §5b.15 does not repeat:

- Member lists: a `0x37` holds the occupied count at `+0x14` (w5), the capacity at `+0x10` (w4) and member keys from `+0x20` (w8); a `0x3C` holds the count at `+0x0C` (w3) and keys from `+0x10` (w4) in g14.09–g16.01 (`+0x08` and `+0x0C` in g14.04). Slots below the count can be 0 in both (§5b.26, §5b.31).
- Names, where a kind has them: kind `0x01` user names and names made by tools (MCAD keepout import, cross-section generator); kind `0x10` usually `DRILL_LEGEND_n_n` and `XSECTION_TABLE`; kind `0x20` `TOP` or `BOTTOM`; kind `0x29` usually `ZONE_n`, other `ZONE…` names, or `NX:…` names; kind `0x2A` usually `NX:BEND_n` or `BEND_n`.
- Properties known on the unknown kinds: kind `0x07` always carries codes `0x010A`–`0x010E`; kind `0x17` carries `0x01C9`, `0x01FF`, `0x0302`; kind `0x23` carries `0x02F3`, `0x02F4`. Meanings unknown.

## 16.2 `0x21` PARAMETER

A block of fixed-layout settings. The record length is the u32 at `+0x04` (w1); the key is at `+0x08` (w2); `+0x02` is the subtype and selects the layout; `+0x03` is a per-subtype byte.

### Subtypes

Most subtypes occur at most once per file.

| Subtype | Known `+0x03` values |
| --- | --- |
| `0x02` | `0x0B` |
| `0x04` | `0x02` |
| `0x07` | `0x04`, `0x05` |
| `0x0B` | `0x02` |
| `0x0C` | `0x02` |
| `0x0D` | `0x38`, `0x39`, `0x3A`, `0x3C`, `0x3D` |
| `0x0E` | `0x0A` |
| `0x10` | `0x05` |
| `0x12` | `0x06` |
| `0x13` | `0x06` |
| `0x14` | `0x03` |
| `0x15` | `0x04` |
| `0x16` | `0x09` |
| `0x17` | `0x01` |
| `0x19` | `0x04` |
| `0x1A` | `0x03` |
| `0x1E` | `0x09`, `0x0A` |
| `0x21` | `0x01` |
| `0x22` | `0x02` |
| `0x23` | `0x05` |
| `0x24` | `0x01` |
| `0x25` | `0x02` |
| `0x26` | `0x01` |
| `0x27` | `0x02` |
| `0x29` | `0x08` |
| `0x2A` | `0x02` |
| `0x2B` | `0x03` |
| `0x2C` | `0x01` |
| `0x2F` | `0x02` |
| `0x31` | `0x01` |
| `0x33` | `0x01` |
| `0x34` | `0x02` |
| `0x37` | `0x04` |
| `0x38` | `0x04` |
| `0x39` | `0x02` |
| `0x3A` | `0x01` |
| `0x3B` | `0x01` |
| `0x3C` | `0x01`, `0x02` |
| `0x3D` | `0x01` |

**Unconfirmed:** subtype `0x3B` first appears in g14.14 and `0x3D` in g15.00.

Known contents:

| Subtype | Length (bytes) | Content |
| --- | --- | --- |
| `0x07` | 1,048 | design paths (text) |
| `0x0C` | 212 + 180 × *L* | physical layer configuration: *L* = the ETCH subclass count, stored at `+0x0C` (w3) |
| `0x14` | 44 | grid-related: `+0x14` (w5) is usually 25,400 board units (100 mil at 0.1 µm per unit) |
| `0x15` | 7,696 | colour wheel (16.3) |
| `0x17` | 116 | dynamic-shape fill parameters (below) |
| `0x29` | 128 | grid settings (below) |
| `0x34` | 1,152 | planning settings (§14.10) |
| `0x3C` | 126,188 | main design state (below) |

**Unknown.** The content of every other subtype.

### Subtype `0x3C`: main design state (126,188 bytes)

| Offset | Size | Content |
| --- | --- | --- |
| `+0x0C` (w3) | 11 × u32 | **Unknown.** Usually `0xFFFFFFFF`. |
| `+0x38` (w14) | 37 × u32 | **Unknown.** |
| `+0xCC` (w51) | 31 × 254 × u32 | array A: subclass registry, cell = `class × 254 + subclass` |
| `+0x7BD4` | 3 × 31 × 254 × u32 | array B: three display planes, same indexing |

- Array A cells hold 0 or 1. A class/subclass pair used by geometry is normally registered (1) (§17).
- Array B cells: low 16 bits = a code (non-zero in every used cell); bit 16 sometimes set (**Unconfirmed:** layer visible, §9.7); higher bits rarely set. **Unknown.** What the three planes distinguish.

### Subtype `0x17`: dynamic-shape fill parameters

116 bytes, usually present. The single description of its fields is §8.8.

### Subtypes `0x29` and `0x14`: grids

`0x29` (128 bytes, always present):

| Offset | Usual value (0.1 µm units) |
| --- | --- |
| `+0x10`, `+0x14`, `+0x18` (w4–w6) | 6,350 (25 mil) |
| `+0x1C` (w7) | 1,270 (5 mil) |
| `+0x20` (w8) | 254 (1 mil) |
| `+0x24` (w9) | 1,270 |
| `+0x28` (w10) | 254 |
| `+0x50` (w20) | 6,350 |
| `+0x54`–`+0x64` (w21–w25) | 25,400 (100 mil) |
| `+0x68`–`+0x70` (w26–w28) | 400, 762 or 50 |
| `+0x74`–`+0x7C` (w29–w31) | 6,350 |
| `+0x2C`–`+0x4C` | flag-like packed bytes |

**Unknown.** Which grid each word is (the Define Grid form has x/y spacing and offset for the non-etch grid and for each etch layer).

## 16.3 Colours and visibility

### Colour wheel (`0x21` subtype `0x15`)

7,696 bytes, usually present: 274 entries of 28 bytes from `+0x18` (w6). Entry layout, names and the end of the entry pattern: §9.7.

### Layer colour and visibility (`0x36` discriminator `0x0B`)

Exactly one table per file, 31 items of 1,016 bytes: a u32 per class and subclass, index `class × 254 + subclass`.

| Bits | Meaning |
| --- | --- |
| 0–14 | colour-wheel slot |
| 15 | **Unknown.** |
| 16 | visible |
| 17 | **Unknown.** |
| 18 | **Unconfirmed:** the pair is defined (§9.7) |
| 8–11, 20–25 | **Unknown.** Rarely set |

**Unconfirmed:** visibility is stored twice, in bit 16 here and in bit 16 of the three `0x21`/`0x3C` array-B planes (§9.7). **Unconfirmed:** an object's own colour is in its display word (§4.10), for example on `0x1B` NET and on `0x2C` kind `0x01`.

## 16.4 Rigid-flex

| Structure | Storage |
| --- | --- |
| Zone | `0x2C` kind `0x29`; property `0x037D` (form `0x64`) = the zone's stack-up id; no property = id 0 |
| Zone outline and zone keepouts | `0x28` shapes on class 26 (§9); outline subclass `0xFD` |
| Bend | `0x2C` kind `0x2A` with the bend area (`0x28`) and bend line (`0x14` on class 26, subclass `0xFB`) |
| Bend name and parameters | properties `0x0296` (text, `NX:` prefix = from MCAD, `ALG:` = from Allegro) and `0x034F` (text `TYPE=…, INNER_SIDE=…, HAND=…, INNER_ANGLE=…, INNER_RADIUS=…, OFFSET=…`) on the bend line (`0x14`) |
| Stack-up names | header `0x10A8 + 8·i`, *i* < 32 (g15.00, g16.01): word 0 = string id of stack-up *i*'s name, 0 if unused |
| Zone layer masks | cross-section rows (`0x36` discriminator `0x10`, §9): one u32 per row, bit *n* set = stack-up *n* includes the layer |

Header `0x10AC + 8·i` (word 1 of each slot): Known values: usually 0, otherwise small integers up to 28; meaning unknown.

**Unknown.** Where g14.xx files keep stack-up names.

## 16.5 3D models

| Item | Storage |
| --- | --- |
| Footprint → model file | property `0x0345` (form `0x68`) on a `0x2B` SYMBOL DEFINITION: text whose first comma-separated item is the model file name |
| Tessellated model | attachment `STEP3D_<model>`: a zlib stream of facet XML, one per model shown in Allegro's 3D canvas |
| Solid model | attachments `3D:<model>/ACIS` and `3D:<model>/HOOPS` (short text payloads), and model-named sections holding zlib data |
| 3D canvas state | `3DSelectState`, `3DVisibilityState` (XML-like text), `THREEDCSET_DBAttachFile` (text), `3DX_APPEARANCE`, `3DX_BENDS`, `3DX_LAYERS_APPEARANCE`, `3DX_DRC_SUBCLASSES`, `3DX_CUT_PLANES` (JSON) (16.7) |

Footprints with no `STEP3D_` section were never shown in the 3D canvas; their only model data is the solid.

## 16.6 Design settings

| Setting | Where |
| --- | --- |
| Units and accuracy | header (§2) |
| Grids | `0x21` subtypes `0x29`, `0x14` (16.2) and header words `0x65C`–`0x688` (§2) |
| Dynamic-shape fill defaults | `0x21` subtype `0x17` (§8.8) |
| Planning | `0x21` subtype `0x34` (§14.10) |
| DRC analysis modes | §22 |
| Layer colours and visibility | 16.3 |
| Design-level options | `0x03` properties on the design owner (§14.7) |
| Feature flags | attachment `NEW_DB_FEATURES` (below) |
| Last save | attachment `ALLEGRO_DESIGN_WAS_LAST_SAVED`: text naming the program, release and date of the last save |

`NEW_DB_FEATURES` is NUL-terminated text: either a lone NUL or one line per database feature the design uses, `<id>:<feature name>:<number>:<message>.` followed by a newline. The message says that the feature is not supported. **Unconfirmed:** an older release shows these messages when it opens the file. Known features:

| Id | Feature |
| --- | --- |
| 1 | Symbol Auto Route/Via Keepouts |
| 9 | Dynamic shape layer parameters |
| 11 | DRC fillet line spacing |
| 12 | DRC uvia to pin connection |
| 13 | Shape layer based degassing parameters |
| 14 | Expanded hole-to-hole DRC spacing constraints |
| 15 | DFM Assignment table with region |
| 16 | Design objects with Mirrored Layers state |
| 18 | Nested zones |

## 16.7 The attachment tail

Header layout and encodings: §19.2. Sections that can occur (names built from models, users or other variable parts are shown as patterns):

| Section | Encoding | Content |
| --- | --- | --- |
| `ALLEGRO_DESIGN_WAS_LAST_SAVED` | text | program, release and date of the last save (16.6) |
| `DFACSET_DBAttachFile` | – | – |
| `CMFDBAttachment` | XML | Cadence material library for the cross-section editor (§14.12) |
| `NEW_DB_FEATURES` | text | database features the design uses (16.6) |
| `3DSelectState` | XML-like text | 3D canvas state (16.5) |
| `_QuickViewText` | text | one-line summary of extents, units and accuracy |
| `_QuickViewJson` | ZIP, one member with a temporary file name (`#T<letters and digits>.tmp`) | JSON preview: `design.comps[]` (drawing primitives: `type`, `class`, `subclass`, `color` {r,g,b,a}, `bgcolor`, `points[]` {x,y}, `endpts[]`, `start`, `end`, `radius`, `clockwise`, `width`, `orientation`, `text`) and `text.comps[]` (`name`, `type`, `units`, `accuracy`, `layers`). Coordinates in board units. |
| `CVLayerSettings` | XML | layer colour and visibility view: `ColorVisibility`, `Layers`, `LayerStackUp`, `Class`, `Subclass`, `Layer` |
| `DBAttachFile` | ZIP | Constraint Manager constraint sets (§14.12) |
| `STEP3D_<model>` | zlib | tessellated 3D model (16.5) |
| `THREEDCSET_DBAttachFile` | text | 3D canvas state (16.5) |
| `idx_information` | ZIP | one member `idx_design_info.txt` |
| `idx_filter_config` | – | – |
| `QBR_DBAttachFile` | – | – |
| `MARKUP_DB_JSON` | ZIP | markup (class `_MARKUP`) |
| `idx_baseline` | ZIP | IDX (ECAD/MCAD exchange) baseline |
| `DESIGN_WORKFLOW_SETTINGS` | ZIP | one member with a temporary file name |
| `DFA_DBAttachFile` | – | – |
| `3DVisibilityState` | XML-like text | 3D canvas state (16.5) |
| `StepOutConfiguration` | ZIP | one member, `StepOutConfiguration.txt` (sometimes stored under a full path) |
| `DBDOCTOR_ATTACHMENT` | text | DBDoctor log (§19.3); often empty |
| `idx_incrementTranctionIDs` | ZIP | – |
| `3D:<model>/ACIS` | text | short solid-model payload (16.5) |
| `3D:<model>/HOOPS` | text | short solid-model payload (16.5) |
| `wire_profile_definitions.xml` | XML | – |
| `afcFontCacheAttachmentName` | – | – |
| `ECADMCAD_COLLABORATION_CFG` | – | – |
| `<model-named>` | zlib | solid-model data (16.5) |
| `CMDBbase` | ZIP | Constraint Manager object snapshot (§14.12) |
| `_QuickViewGraph` | – | only in g14.04–g14.14 |
| `vseAutoRouteParams` | – | – |
| `muserver_opts` | – | – |
| `ViaArrayParams` | – | – |
| `IPC2581SPEC_DEFCFG` | – | – |
| `spParamData` | – | – |
| `LG??_<name>`, including `LG??_default` | – | layer-group presets |
| `DEFAULT_<name>` | – | – |
| `PARTITION_HISTORY` | – | – |
| `WFM_HEADER` | – | – |
| `DB_WRITE_LOCK_ATTACHMENT` | – | – |
| `SI_IGNORED_AUDIT_ERRORS` | – | – |
| `MASTER_DESIGN_NOTES` | – | – |
| `AlignFormData` | – | – |
| `AlignSelectFilter` | – | – |
| `dal<Form>` | text | form presets |
| `tbx_*` | – | toolbox settings |
| `3DX_*` | JSON | 3D canvas state (16.5) |
| `CDSDefault*` | – | named after default buffer models |
| `qmenu_*` | – | – |

**Unknown.** The content of the sections marked –; keep them as opaque bytes.

## 16.8 History, undo and the key allocator

- No record type stores free slots: `0x18` MEMORY HOLE and `0x19` MEMORY SHORT HOLE never occur. Allegro compacts the database on save.
- No journal, undo stream or revision history is known in the file. DRAWING FORMAT subclasses `REVISION_DATA` and `REVISION_BLOCK` (§9) are drawing layers, not history.
- The section timestamps (§19.2) and `ALLEGRO_DESIGN_WAS_LAST_SAVED` are the only dates.
- **Unknown.** Where Allegro keeps its key allocator. The header key count is not the largest key (§2.5, §18 item 14).

## 16.9 Other non-geometry records

| Type | Name | Remarks |
| --- | --- | --- |
| `0x0A` | DRC ERROR | a stored DRC finding, on header lists 11 and 22 (§5a, §15.3) |
| `0x0C` | FIGURE | drill-legend symbols (§15) |
| `0x35` | ECL | one per file, 124 bytes, key at `+0x78` (§5b) |
| `0x3E` | – | g16.01 only, 44 bytes (§5b). **Unknown.** Meaning |

---

# 17. Cached versus live

Which stored values are copies derived from other data, and which are the state itself. A read-only reader can ignore a copy, but it must know which copy Allegro trusts when two disagree.

**Points that are easy to misread**

| Fact |
|---|
| `0x27` is the SECTOR TABLE, a stored spatial index of object keys. It ends one byte before the value of the header word at `0x18C` (`0x28` in g15.00+) (§4.6). A stale entry is an error for Allegro, not a harmless cache miss (17.1). |

## 17.1 Classification

Allegro and DBDoctor behaviour is stated where it is known.

| Value | Where | Kind | Allegro behaviour |
| --- | --- | --- | --- |
| Segment type | type byte `0x15` / `0x16` / `0x17` | declaration that must match the end points; always does in a sound file | a mismatch is DBDoctor error `SPMHA1-11` |
| Text-line position and layer | `0x31` TEXT LINE `+0x0C`, `+0x10` and bytes 2–3 | copy of the owning `0x30` TEXT position and layer; always agrees in a sound file | Allegro moves both; DBDoctor finds a text line by this position (`SPMHA1-148` if stale) and checks the layer (`SPMHA1-127`) |
| Rotation octant | word before the millidegree angle: `0x2D` `+0x18`, `0x30` `+0x34` (`+0x30` in g14.04), `0x0E` `+0x3C` | second copy of the rotation: `degrees / 45` for an exact multiple of 45°, else 9, in the low 4 bits; bits 4–7 are 0 | Allegro draws from the octant. DBDoctor reports a disagreement (`SPMHDB-226`) and repairs it in favour of the octant |
| Ratsnest end points | `0x23` RATSNEST `+0x28`/`+0x2C` (pin A) and `+0x30`/`+0x34` (pin B), g14.09–g16.01 | approximate copy of the two pad centres: usually within 1 µm of the centre of the pad's box, but can be far from it | Allegro moves them with the part; DBDoctor removes ratsnest lines it finds corrupt |
| Drawing rectangle | header `0x638`–`0x647` | stored rectangle; usually does not contain all of the geometry | **Unknown.** When Allegro updates it |
| Extents / sector origin | header `0x170` (g14.xx), `0x17C` (g15.00), `0x19C` (g16.01) | stored rectangle; often does not contain all of the geometry; never equal to the `0x638` rectangle | in every family its first two words are the sector-grid origin (§2.9) |
| Sector table | `0x27` record, last in the block stream | stored spatial index: per cell, the keys of the objects that touch it; always present in a `.brd`, with `(nx + 1)·(ny + 1)` cells | Allegro retunes the grid on open and save by default (environment variables `db_no_sector_retune_on_open`, `db_no_sector_retune_on_save`). A stale position gives `SPMHA1-148`; a key of a deleted object makes DBDoctor stop with an illegal-pointer error. Allegro does not rebuild a missing table for a `.brd`. |
| Cached object boxes | last 16 bytes of `0x28`, `0x29`, `0x32`, `0x33` | copy of the object's extent, board coordinates | used for picking; loose for large pads, so not a containment test |
| `file_size` | header `0x020` | bookkeeping: equals the file length | checked on open; a mismatch is reported as a truncated file |
| Object count | header `0x014` | bookkeeping: records except the `0x27`, plus string-table entries; always exact (§2.10) | must be updated on every insert or delete (§2.10) |
| Subclass registry | `0x21` subtype `0x3C` array A (§16.2) | registry of the class/subclass pairs in use: cells are 0 or 1, and a pair used by geometry is normally registered | DBDoctor reports an object on an unregistered subclass |
| Layer visibility | `0x36` disc `0x0B` bit 16 (**Unconfirmed:** also `0x21`/`0x3C` array B bit 16, §9.7) | user setting | the state itself |
| Layer colours | `0x36` disc `0x0B` | the state itself; exactly one table per file | – |
| DRC markers | `0x0A` DRC ERROR on header lists 11 and 22 | results of the last DRC run | regenerated only by a DRC run, not on open |
| Dynamic-shape fills | `0x28` shapes owned by a `0x2C` kind `0x0C` descriptor | generated from the boundary shape and the fill parameters (`0x21` subtype `0x17`) | Allegro regenerates fills when the shape is updated; the file holds the last result |
| `0x09` CONNECTION | stored | claims that two objects touch | DBDoctor checks that the objects really meet |
| Constraint-set XML | attachment `DBAttachFile` | copy of the binary constraint sets; names usually agree with them | binary records win (§14.12) |
| Constraint snapshot | attachment `CMDBbase` | older snapshot of constraint objects; usually disagrees with the binary records | binary records win (§14.12) |
| Preview | attachments `_QuickViewJson`, `_QuickViewText` | thumbnail of the design | Allegro updates them when it saves; DBDoctor leaves attachments untouched |
| 3D facets | attachment `STEP3D_<model>` | tessellation of the embedded model | written by Allegro's 3D canvas; absent for parts never shown in 3D |
| ECAD/MCAD baseline | attachment `idx_baseline` | snapshot of the last agreed IDX exchange | old on purpose |

Values that are not stored at all: the shape connection chain (built at load from the `0x09` records), the net schedule, and the visited mark `0x2000` in object headers (scratch, never written).

**Unknown.** Whether etch lengths, delays or unrouted counts are stored anywhere.

## 17.2 What a reader should use

| Need | Use | Do not use |
| --- | --- | --- |
| Where an object is | its own coordinates or outline | the cached box or the `0x27` cells |
| What a pad connects to | `0x09` / `0x05` end references (§12) | coordinate coincidence |
| Rotation | the millidegree angle; the two copies agree in a sound file, and Allegro draws the octant if they ever disagree | – |
| Unrouted connections | `0x23` pin references | the `0x23` end points (they can stray from the pad centre) |
| Drawing extents | the geometry itself | the rectangles at `0x638` and `0x170`/`0x17C`/`0x19C` |
| Copper area of a pour | the generated fills, as fresh as the last update | – |
| DRC state | `0x0A` markers as "the last DRC run" | – |
| Constraint rules | the binary records (§14) | `CMDBbase`; `DBAttachFile` only as a cross-check |
| A thumbnail | `_QuickViewJson` (§16.7), knowing it may lag edits | – |

---

# 18. Pitfalls

Facts about the format that careful software still gets wrong. Each item states the fact on the first line and what it means for software on the second.

**Points that are easy to misread**

| Fact |
| --- |
| The magic names a database generation and layout family, not a release (items 1–3, §1). |
| Header lists are `[sentinel][head]` pairs, with sentinel `B + i` and `B` varying per file (known values 1, 101, 4,097) (items 11–12). |
| Records run back to back from the first 4-byte boundary after the string table to the end-of-stream word − 1, with no padding; the attachment chain follows (items 8, 28). |
| The key is word 1, except `0x21` (word 2), `0x2A` (last word) and `0x35` (`+0x78`, w30); `0x27` and `0x3B` are keyless. The sentinels are reserved ids that no record holds, except `B + 20`, which is the id of one `0x21` (item 27, §2.3). |
| Keys are unique. A duplicate means the framing is wrong (item 28). |
| `0x27` ends one byte before the value of the header word at `0x18C` (`0x28` in g15.00 and later); the byte there is the `0x3B` of the first attachment (§4.6). |
| No `0x21` holds ZIP, zlib or XML data. Constraint Manager XML is in the `DBAttachFile` ZIP attachment, with a stale copy in `CMDBbase`; `CMFDBAttachment` is the Cadence material library (item 66). |

† Not verified against real files.

## Versions and the header

1. **A magic names a layout family, not a release.** `magic & 0xFFFFFF00` selects the family (§1.1); 17.4 writes both g14.09 and g14.14, and 23.1 and 25.1 both write g15.00.
   Consequence: map the magic through the table of §1.1; never compare ranges, and never infer the layout from the release that wrote the file.
2. **g14.09 and g14.14 differ in two record sizes only:** the `0x1F` layer-row stride (280 or 384 bytes) and the `0x36` discriminator-`0x05` row (28 or 32 bytes). Nothing in the header separates them.
   Consequence: a magic with an unlisted third byte must be framed both ways (§1.4); the right family frames the whole stream.
3. **g15.02 (`0x00150200`) mixes families:** the g16.01 header and `0x30` size (64), but the g15.00 `0x0F` (64 bytes) and `0x36` discriminator-`0x08` rows (68 bytes).
   Consequence: do not derive record sizes from the header layout; use the per-family size tables (§4.3, §1.5).
4. **g14.00 (`0x00140000`) has no known record layout.** Its list sentinels, string ids and `max_key` are pointer-like, and its attachment header is 176 bytes.
   Consequence: identify and reject it; no sizing rule frames it.
5. **Magic `0x00141705` is g14.14.** Files with it frame cleanly with the g14.14 rules.
   Consequence: include `0x17` in the g14.14 row of the magic table.
6. **There are three header layouts:** g14 (lists at `0x3C`, 23 pairs), g15 (lists at `0x60`, 24 pairs) and g16 (lists at `0x60`, 28 pairs, every later field `0x20` bytes further on) (§2).
   Consequence: read every header word from its family's column; the same offset means different things in different layouts.
7. **The sector grid is in the header in every family:** cell size, `nx`, `ny` at `0x2C`–`0x38` in g14.xx and at `0x50`–`0x5C` in g15.00–g16.01, origin at the header box `xmin, ymin`. The `0x27` always has `(nx + 1)·(ny + 1)` cells.
   Consequence: in g14.xx the words at `0x34` and `0x38` are the grid, not the string count and table length they are in g15.00 and later.
8. **The first record starts at the first 4-byte boundary after the string table.** `0x1200 + u32@0x38` gives the same offset only in g15.00, g15.02 and g16.01.
   Consequence: in g14.xx use `0x1200 + u32@0x198`, or walk the table; `0x38` there points into the sector grid.
9. **The string table position depends on the file role:** `0x1200` in `.brd` and `.dra`, `0x5F8` in `.psm` and `.pad`, where an uncounted empty id-0 entry comes first (§3.1).
   Consequence: choose the start from the role word at `0x08` and skip the extra entry in symbol and padstack files.
10. **The number of reserved ids follows the release that wrote the file** (23, 24 or 28), not the number of list pairs (§3.3).
    Consequence: the first string id is `B + R`; do not compute it from the pair count.
11. **List sentinels are `B + i`, with `B` read from pair 0** (known values 1, 101, 4,097), not `i + 1`.
    Consequence: read each sentinel from the header; software that assumes `i + 1` misses the end of every list whenever `B` is not 1.
12. **Every non-empty header list ends on its own sentinel.** Lists 9 and 18 link through `0x2B +0x20` and `0x35 +0x04` instead of `+0x08`; pair 20 is not a list (its first word is the id of a `0x21`).
    Consequence: follow the right link word per type, stop at the sentinel, and never treat pair 20 as a chain.
13. **Design-level properties are owned by a list sentinel:** list 10 in g14.xx (owner word `0x8C`, head `0x90`), list 23 in g15.00, g15.02 and g16.01 (`0x118`, `0x11C`) (§13.4).
    Consequence: look for the design chain in the family's list; in g14.xx it also carries the free texts (`0x30`) of list 10.
14. **`max_key` is not the largest key:** larger keys usually exist, and it is never itself a key (§2.5).
    Consequence: do not size key tables from it, and do not allocate new keys just above it.
15. **The stored rectangles are not bounding boxes.** The one at `0x638` usually does not contain every segment end point; the header box (`0x170` / `0x17C` / `0x19C`) often does not either.
    Consequence: compute extents from the geometry; use the header box only as the sector-grid origin.
16. **The text-block word in the header** (`0x184` / `0x190` / `0x1B0`) equals the rows-in-use count of the `0x36` discriminator-`0x08` table, not the number of non-empty rows (§7.7.3).
    Consequence: when adding a text block, update both counts.
17. **The object count (`0x14`), file size (`0x20`) and end-of-stream word are always exact** (§2.10).
    Consequence: an editor must update all three on every insert or delete.
18. **Built-in subclass counts follow the release that wrote the file, not the family** (§9.2).
    Consequence: read them from `0x428 + 8·class`; never hard-code them.

## Framing

 1. **There is no generic length field.** Only `0x21` (`+0x04`) and the attachments carry a length; every other size follows from the type and the family (§4.3).
    Consequence: an unknown type cannot be skipped; stop, or search forward with the checks of §4.9.
 2. **`0x1E`: the length word is the u32 at `+0x14` (w5) in every family**, and the record is header + `ceil4(length)` with no tail: header `0x1C` bytes in g14.04–g15.00, `0x20` in g15.02 and g16.01.
    Consequence: reading the length at `+0x18`, or adding a tail, derails the walk into the text and invents records from ASCII (`'('` as `0x28`, `'0'` as `0x30`).
 3. **The `0x1E` text is a parenthesised topology tree starting `(SKIDL`,** with balanced parentheses and the closing NUL counted in the length. Only kind 0 carries it (kinds 0, 2, 3, 4 occur). **Unconfirmed:** SigXplorer topology. It is not IBIS.
    Consequence: treat it as text owned by the set; do not parse it as an IBIS file.
 4. **`0x36` discriminator-`0x05` rows are 28 bytes up to g14.09 and 32 bytes from g14.14.**
    Consequence: 32-byte rows at g14.09 leave zero runs and phantom records after the table; 28 at g14.14 cuts the next record.
 5. **`0x30` TEXT is 64 bytes in g15.02 and g16.01** (60 in g14.09–g15.00, 56 in g14.04), and g16.01 adds the 44-byte type `0x3E`.
    Consequence: a 60-byte rule on g16.01 looks like 4 bytes of padding after every text until the extra word is non-zero.
 6. **Records can shrink:** `0x0F` is 64 bytes in g14.09–g15.00 and g15.02, 36 in g16.01, where the inline device-type text becomes a string id.
    Consequence: never assume sizes only grow with the family.
 7. **`0x37` is sized by its capacity** (`+0x10`: 100 or 4,096) from g14.09 on: `32 + 4·capacity`. `+0x14` is the count in use. In g14.04 it is a fixed 428 bytes.
    Consequence: sizing by the count cuts the record short.
 8. **`0x36` row sizes change per discriminator and family:** `0x08` 64 (g14.04), 68 (g14.09–g15.00, g15.02), 64 (g16.01); `0x10` 108 then 112 from g15.00; `0x06` 8 from g14.04 (208 before †) (§4.3).
    Consequence: size a `0x36` from the discriminator and the family together.
 9. **Key slots differ by type:** `0x21` at `+0x08` (its `+0x04` is the length), `0x2A` in its last 4 bytes, `0x35` at `+0x78`; `0x27` has none.
    Consequence: reading `+0x04` as the key of `0x21` creates false key collisions.
10. **Files of every family except g14.00 frame exactly with the rules of §4 and §5:** no gap, no resynchronisation, the last record ending at end-of-stream − 1, object count exact, keys unique.
    Consequence: a zero resynchronisation count is not proof; check the end position, the object count and duplicate keys too (§4.9). A mis-sized record can swallow the rest of the stream silently.
11. **Types `0x02`, `0x0B`, `0x13`, `0x18`, `0x19`, `0x1A`, `0x22`, `0x25`, `0x3D` and an in-stream `0x3B` are not known to occur.**
    Consequence: stop cleanly if one appears; it cannot be sized.
12. **A fixed-size record that is 90 % or more printable ASCII is a phantom** made from text read as records.
    Consequence: treat it as proof that an earlier record was mis-sized.

## Words shared by many types

 1. **The display word** is `+0x10` of `0x01`, `0x05`, `0x0E`, `0x14`–`0x17`, `0x1B`, `0x23`, `0x24`, `0x28`, `0x2C`, `0x2D`, `0x2E`, `0x30`, `0x32`, `0x33`, `0x34`: bit `0x20` plus a byte in bits 16–23 that is set only with bit `0x20` (§4.10).
    Consequence: read it with one routine for all types and copy it unchanged; only `0x2D` bit `0x200` (embedded) has a known meaning.
 2. **The auxiliary word is usually 0 throughout a file;** in files that use it, it is non-zero in many types at once and holds key-range numbers, string ids or small integers (§4.10).
    Consequence: never follow it as a link, and never use a non-zero value as a sign of anything.
 3. **The octant is only the low 4 bits of the octant word.** Bits 4–7 are always 0; bits 8–31 hold unrelated data (often non-zero on vias and placements) (§6.10).
    Consequence: compare and write only the low 4 bits; comparing whole words reports false disagreements.
 4. **Rotation is stored twice,** as the octant and as millidegrees; the two copies always agree, and Allegro draws from the octant.
    Consequence: when writing an angle, write both; DBDoctor repairs a disagreement in favour of the octant (`SPMHDB-226`).
 5. **`0x0C` FIGURE stores its rotation in millidegrees at `+0x40` and the octant in the low 4 bits of `+0x3C`** (g14.04: `+0x3C` and `+0x38`); `+0x1C` is always 0 and `+0x18` holds up to 3 characters (char[4]).
    Consequence: read figures with the same rotation rules as every other rotated record.

## Chains and references

 1. **Never find references by scanning for a word equal to a key.** Coordinates, lengths and the auxiliary word collide with keys all the time.
    Consequence: follow fields of known type only.
 2. **Lists end in three ways:** connection lists and `0x23` pad lists end on 0, branch member lists close on the branch, and other owned chains end on their owner.
    Consequence: a walker needs the end rule of each list; a null-terminated walk overruns owner-terminated chains.
 3. **`0x23` RATSNEST is 84 bytes in g14.04:** the 88-byte record without the word at `+0x0C`, every later field 4 bytes earlier.
    Consequence: read g14.04 pads at `+0x14` and `+0x1C`, not `+0x18` and `+0x20`.
 4. **`0x2C` `+0x08` is not always "next":** kind `0x0C` names its boundary shape, kind `0x0B` a `0x0A`, kind `0x27` a `0x32`, kind `0x05` a `0x26`, `0x2C` or `0x1B` (§5b.15).
    Consequence: interpret `+0x08` and `+0x0C` by the kind; walk list 15 from its head and stop at its sentinel.
 5. **Group containers depend on the kind:** Xnets (`0x02`) use `0x37`; diff pairs (`0x03`), pin pairs (`0x05`) and kind `0x23` use `0x3C`; some net classes and regions have none (§5b.15).
    Consequence: follow `+0x1C` by the type of the record it names, not by the kind.
 6. **Member slots below the count can be 0** in both `0x37` and `0x3C`.
    Consequence: skip zero slots instead of stopping at the first one.
 7. **`0x05 +0x18`/`+0x1C` and the same words of `0x33` and `0x28` are a via-structure chain** (next object, owning `0x2D`), not end references (§11.5).
    Consequence: do not mistake them for connectivity.

## Geometry

 1. **The segment type declares the direction:** `0x15` horizontal, `0x17` vertical, `0x16` neither; this always holds.
    Consequence: a writer that moves endpoints must re-tag the segment; DBDoctor reports a wrong tag as `SPMHA1-11`.
 2. **`0x0E` and `0x24` differ by 12 bytes** and store their corners before rotation; neither stores a bounding box.
    Consequence: rotate the box about `(x1, y1)` yourself; read the last 16 bytes as attribute, relation, octant and rotation.
 3. **Allegro doubles are stored high word first** (§6.3).
    Consequence: a plain little-endian read of an arc centre gives a tiny denormal.
 4. **Placed pads store no position;** the pad is the footprint-pin position put through the placement transform. The cached boxes of `0x28`, `0x32` and `0x33` can be loose.
    Consequence: compute pad positions (§6.11); never use a cached box as a containment test.
 5. **Any non-zero `0x2D` side byte means mirrored.** Known values: 0, 1, 2, 3 and 70; 1 in g14.04 and g14.09, 3 from g14.14, 2 for embedded parts.
    Consequence: test `!= 0`, not `== 3`.
 6. **The text mirror byte (`0x30 +0x17`) depends on the family:** 1 means mirrored in g14.04 and g14.09; from g14.14 bit `0x02` does (values 2 and 3).
    Consequence: testing only `& 2` misses every mirrored text before g14.14; testing only `== 1` misses them after.
 7. **Overlap is not connection.** A pour over a via is connected only when a `0x09` names both (§12).
    Consequence: derive connectivity from `0x04`, `0x05` and `0x09`, not from geometry.

## Padstacks

 1. **`0x1C +0x1C` is a bit field, not an enum:** `0x01` partial span, `0x02` no drill and one layer, `0x04` drilled, `0x08`, `0x10` and `0x20` unknown. `+0x1D` is a separate byte, and plating is bit `0x20` of `+0x1E` (§10.3).
    Consequence: do not read it as a u16 type code ("40 = non-plated", "17 = blind/buried").
 2. **The `0x1C` prologue grows from 176 to 208 bytes at g15.00,** moving the drill symbol from `+0x5C` to `+0x78` and the slots from `+0xC0` to `+0xE0`.
    Consequence: size and read padstacks per family.
 3. **A padstack's span is `+0x03` (first conductor) and `+0x2C` (L);** a pin or via takes its layers from its padstack, through a `0x2F` where present.
    Consequence: resolve `0x2F` references for vias as well as pins.

## Properties and constraints

 1. **The `0x03` subtype is the byte at `+0x10`;** `+0x11` is a separate flag byte, and `+0x14` is the auxiliary word, not a value. Subtype `0x65` has no value at all.
    Consequence: reading `+0x10` as a u16 turns many records into unknown subtypes.
 2. **`0x68` is the only text subtype;** `0x6B`, `0x6E`, `0x71` and `0x73` are length-counted binary (§13.2).
    Consequence: do not decode those values as strings.
 3. **A numeric property value can equal a string id by chance.**
    Consequence: decide by the subtype, never by trying the string table.
 4. **DRC mode codes and property codes are separate code spaces that overlap** (`0x0049`) (§22).
    Consequence: look a code up in the table of its own space.
 5. **Line-to-line spacing is in `0x1F`, not `0x1D`;** `0x1D` layer-row `+16` is `MIN_BVIA_STAGGER` (§14.2).
    Consequence: take spacing rules from `0x1F` only.
 6. **Constraint-set references are stored by name:** codes `0x01A0`, `0x01A1`, `0x0077` hold a string id naming a `0x1D`, `0x1F` or `0x1E` (§14.7).
    Consequence: resolve the set by name, not by key.
 7. **`0x1D` via rows can keep stale bytes after the padstack name's NUL.**
    Consequence: read the name up to the NUL only, and never compare via rows byte for byte.
 8. **The names of classes 23, 24, 25 and 27 are Unknown;** two candidate name sets exist (§9.3).
    Consequence: refer to these classes by number.

## Colours and display

 1. **The layer colour word (`0x36` discriminator `0x0B`)** holds the colour-wheel slot in bits 0–14 and visibility in bit 16; bits 15 and 17 are **Unknown** and bit 18 is **Unconfirmed** "pair defined" (§9.7).
    Consequence: mask the slot with `0x7FFF`.
 2. **The colour wheel has 274 entries of 28 bytes from `+0x18`,** but only entries 0–223 follow the entry layout; 224–273 are mostly zero (§9.7).
    Consequence: read the palette from entries 0–223.
 3. **ETCH flag `0x0800` marks a negative plane** (§9.6); on a signal conductor its meaning is unverified.
    Consequence: read it on plane entries only.

## Attachments

 1. **The attachment header is 180 bytes** (176 on g14.00 and before g14.04), followed by the payload padded to 4 bytes (§4.7).
    Consequence: parse the attachment chain with its own rule, not as records.
 2. **Each ZIP attachment is a complete archive.**
    Consequence: cut the payload out by its length before opening it; a ZIP tool pointed at the whole file finds only the last archive.
 3. **`CMFDBAttachment` is the Cadence material library** (plain XML, root `Cadence_Material_Lib`). Constraint Manager XML is in `DBAttachFile` (ZIP, members rooted at `root`); `CMDBbase` (ZIP) is a stale snapshot (§14.12).
    Consequence: take rules from the binary records, which are authoritative; use `DBAttachFile` only as a cross-check.
 4. **`_QuickViewJson` is not reproducible:** its single member has a temporary file name and a DOS timestamp.
    Consequence: two saves of the same design differ there; exclude it from file comparisons.
 5. **Library parts may end in zero fill up to a 1 KiB multiple after the attachment chain;** the file-size word excludes it (§2.11).
    Consequence: do not report the fill as damage or as an extra attachment.
 6. **`STEP3D_<model>` payloads are zlib streams;** `3D:<model>/ACIS` and `/HOOPS` are short text sections (§16.5).
    Consequence: inflate before reading; keep unknown sections as opaque bytes.

## Damaged and derived data

 1. **Allegro checks the database on every save** and writes `<name>.SAV` when the check fails (§19.3).
    Consequence: a `.SAV` next to a `.brd` is a sign of damage at save time.
 2. **A DBDoctor repair renumbers every key** (§19.3).
    Consequence: a repaired file cannot be compared with its source key by key.
 3. **DRC markers (`0x0A`) and dynamic-shape fills are derived data** that stay stale until the next DRC run or shape update (§17).
    Consequence: report them as "the last result", not as the current state.

---

# 19. What a complete reader also needs

This section covers what a reader needs besides the record layouts: the sibling file types that share the container, the attachment tail, Allegro's own validation, and how to tell a damaged file from a sound one.

**Points that are easy to misread**

| Fact |
| --- |
| The block stream ends at `block_0x27_end − 1` (header word, §2). From there to end of file is a chain of attachments with a 180-byte header of their own (19.2). The byte at `block_0x27_end − 1` is `0x3B`, and the attachment chain ends exactly at end of file (library files may add zero fill, 19.1). |
| The string table is at `0x1200` only in `.brd` and `.dra` files. `.psm` and `.pad` files start it at `0x5F8` with an empty id-0 entry; the counted entries start at `0x600` (19.1, §3.1). |

## 19.1 Sibling formats: `.dra`, `.psm`, `.pad`

All four file types use one container: the same magic numbers, the same record framing (§4), the same string-table entry format (§3) and the same attachment tail. The file role word at `0x008` tells them apart.

| | `.brd` | `.dra` | `.psm` | `.pad` |
| --- | --- | --- | --- | --- |
| Role word at `0x008` | 1 | 2 | 3 | 4 |
| What it holds | a board | an editable footprint drawing | the compiled footprint that boards place | one padstack |
| Header layout | per family (§2) | described here for the g14.04 layout | described here for the g14.04 layout | described here for the g14.04 and g15.00 layouts |
| String table | `0x1200` | `0x1200` | `0x5F8` (counted entries from `0x600`) | `0x5F8` (counted entries from `0x600`) |
| Bytes `0x0508`–`0x05F7` | header data | header data | zero (reserved) | zero (reserved) |
| `0x27` SECTOR TABLE | present, last record | absent | absent | absent |
| Typical records | everything | `0x29` stand-alone pins (usually), `0x1C`, `0x1D`/`0x1F` constraint sets, `0x21`, `0x14`, `0x30`, `0x36` | `0x2B`, `0x0D`, `0x32`, `0x14`, `0x30`, `0x36`; no `0x1D`/`0x1F`/`0x21` | one `0x1C`, one `0x2A`, a few `0x03` |
| Coordinates | board origin | symbol origin, no nets | symbol origin | padstack origin |
| Attachments | many (§16.7) | `_QuickViewText`, `_QuickViewJson`, `3DSelectState`, `DFACSET_DBAttachFile`, usually `CMFDBAttachment`, `NEW_DB_FEATURES`, `ALLEGRO_DESIGN_WAS_LAST_SAVED` | the same set as `.dra` | `_QuickViewText`, `_QuickViewJson`, then `_QuickViewGraph` or `NEW_DB_FEATURES` and `ALLEGRO_DESIGN_WAS_LAST_SAVED` |
| After the attachment chain | nothing | nothing, or zero fill | nothing, or zero fill | nothing, or zero fill |

- `.psm` and `.pad` files start the string table with an empty entry of id 0 at `0x05F8`, so their table effectively starts 8 bytes early and holds one entry more than the count word says. Read entries while ids increase and text is printable.
- Zero fill: a library file may be padded with zeros after the attachment chain, up to a multiple of 1,024 bytes. The `file_size` word at `0x020` then holds the length without the fill; otherwise it equals the file length.
- g14.04 library files can carry the magics `0x00140400`, `0x00140500` and `0x00140502`.
- A g14.04 `.pad` file can store ±100,000,000 in the header extents at `0x170`, meaning "not set".

**Unknown.** Whether Allegro rebuilds a missing `0x27` for `.psm` and `.pad` files. Allegro rebuilds it for drawings (`.dra`) and never for boards.

## 19.2 The attachment tail

### Location

The tail starts at `block_0x27_end − 1` and runs to end of file. Records follow each other with no gap. Each record is padded to a multiple of 4 bytes.

### Record header (180 bytes)

| Offset | Type | Field | Known values |
| --- | --- | --- | --- |
| `+0x00` (w0) | u8 | tag `0x3B` | always |
| `+0x01` | u8 | – | always 0 |
| `+0x02` | u8 | flag | usually 0; 1 on `ALLEGRO_DESIGN_WAS_LAST_SAVED`, `NEW_DB_FEATURES`, `tbx_*`, `3DX_*`; 2, 4 or 5 on some named presets. Meaning unknown. |
| `+0x03` | u8 | – | always 0 |
| `+0x04` (w1) | u32 | payload length in bytes, without padding | |
| `+0x08` (w2) | char[128] | section name, NUL-terminated | |
| `+0x88` (w34) | char[32] | section class: `_QUICKVIEWS`, `_MARKUP` or empty | `_QUICKVIEWS` on `_QuickViewJson` and `_QuickViewText`; `_MARKUP` on `MARKUP_DB_JSON`; other values on user presets |
| `+0xA8` (w42) | u32 | Unix timestamp (seconds), the time the section was written | |
| `+0xAC` (w43) | u32 | – | always 0 |
| `+0xB0` (w44) | u32 | flags | 0 on text sections; bit 16 (`0x00010000`) on zlib and other binary sections (`STEP3D_*`, `DBAttachFile`, `CMDBbase`); bit 26 (`0x04000000`) on most ZIP sections (`_QuickViewJson`, `idx_*`, `StepOutConfiguration`); both on `3D:<model>/…`, `MARKUP_DB_JSON`, `DESIGN_WORKFLOW_SETTINGS`. Meaning unknown. |
| `+0xB4` (w45) | bytes | payload, then zero padding to a multiple of 4 | |

### Payload encodings

The section name decides the encoding:

| Encoding | Sections |
| --- | --- |
| ZIP archive | `_QuickViewJson`, `DBAttachFile`, `CMDBbase`, `MARKUP_DB_JSON`, `idx_baseline`, `idx_information`, `idx_incrementTranctionIDs`, `DESIGN_WORKFLOW_SETTINGS`, `StepOutConfiguration` |
| zlib stream | `STEP3D_<model>` and other model-named sections |
| XML text | `CMFDBAttachment`, `CVLayerSettings`, `wire_profile_definitions.xml` |
| JSON text | `3DX_APPEARANCE`, `3DX_BENDS`, `3DX_LAYERS_APPEARANCE`, `3DX_DRC_SUBCLASSES` |
| plain text | `ALLEGRO_DESIGN_WAS_LAST_SAVED`, `NEW_DB_FEATURES`, `_QuickViewText`, `DBDOCTOR_ATTACHMENT`, the `dal*` form presets, `3D:<model>/ACIS`, `3D:<model>/HOOPS`, and most others |

Each ZIP payload is a complete archive with its own end-of-central-directory record. Cut each payload out by its length before opening it: a ZIP reader pointed at the whole file finds only the last archive. §16.7 lists the sections and what each holds.

## 19.3 Allegro's own validation

| Mechanism | What it does |
| --- | --- |
| Save-time check | Allegro runs a partial database consistency check on every save. The environment variable `dbsave_full_check` forces a full check (`set dbsave_full_check = 1`, or `= N` for every Nth save). When the check finds errors, Allegro also writes `<name>.SAV`. |
| DBDoctor | Cadence's database checker and repairer. `dbdoctor -check_only <board>` only checks. `dbdoctor <board>` repairs and keeps the original as `<board>.brd.orig`. `-no_backup -outfile <out>` writes elsewhere. |
| `DBDOCTOR_ATTACHMENT` | DBDoctor attaches its log (`dbdoctor.log`) to the design. Often empty; otherwise plain text. |
| Error identifiers | DBDoctor messages carry ids `SPMHA1-n`, `SPMHDB-n`, `SPMHUT-n`. The id corresponds to the integer −(family × 1,000,000 + n), with family 3 = `SPMHA1`, 11 = `SPMHDB`, 34 = `SPMHUT`. |

DBDoctor behaviour worth knowing when it is used as a reference:

- A repair renumbers every key and object, so a repaired file cannot be compared with its source key by key.
- A repair is not idempotent; a second run can find more.
- A reference cycle in a member list makes DBDoctor hang rather than report.
- DBDoctor 23.1 cannot open g16.01 files (`error in open drawing = 32000016`).
- DBDoctor resolves a disagreement between the two rotation copies in favour of the octant code (§17).

## 19.4 How to detect a damaged file

Every check below holds for a sound file of every family except g14.00, unless the row says otherwise. A file that fails one is damaged, truncated, or of a revision not described here.

| # | Check |
| --- | --- |
| 1 | Magic is one of the known values (§1.1). g14.00 files carry a known magic but have no known record layout (§1.5). |
| 2 | `0x018` holds `0x000A0D0A` (`"\n\r\n\0"`). A file sent through a text-mode transfer loses or changes these bytes. |
| 3 | `file_size` at `0x020` equals the file length, in every family. Allegro refuses a board whose length disagrees and reports it as truncated. |
| 4 | String table: ids strictly ascending, each entry NUL-terminated, padding bytes zero; the first record starts at the first 4-byte boundary after the table. |
| 5 | Every record can be sized, and each record starts where the previous one ends. |
| 6 | The last record is the `0x27` SECTOR TABLE and the stream ends at `block_0x27_end − 1`, where the byte is `0x3B`. |
| 7 | The attachment chain ends exactly at end of file. Library files may end in zero fill instead (19.1). |
| 8 | No two records share a key (`0x21` keyed by `+0x08`, `0x35` by `+0x78`). |
| 9 | Records except the `0x27`, plus string entries, equal the object count at `0x014` (§2.10). |
| 10 | Every non-empty header list ends on its list's sentinel word (§2.3); lists 9 and 18 link through `0x2B +0x20` and `0x35 +0x04`, and pair 20 is not a list. |
| 11 | The `0x27` holds exactly `(nx + 1)·(ny + 1)` cells (§2.9). |
| 12 | Each `0x31` TEXT LINE repeats its `0x30` TEXT position and layer. |
| 13 | Each line segment's type matches its geometry (§6.5). |
| 14 | No fixed-size record is mostly printable ASCII. A fixed-size record that is ≥ 90 % printable is a phantom made from a text payload, the sign of a mis-sized record before it. |

A walk that stops early can look clean. A mis-sized record can claim a huge length and swallow the rest of the stream without any later error. Always compare where the walk ended with `block_0x27_end − 1`.

## 19.5 Robust reading

- Read every multi-byte value little-endian. **Unknown.** Whether any family stores big-endian files.
- Size records from the family rules in §4 and §5, never from a scan for plausible type bytes. Coordinates and lengths routinely look like keys and type bytes.
- Treat a type byte above `0x3E` inside the stream as damage. g16.01 adds type `0x3E` (§5b).
- Attachment payloads are written by different Allegro subsystems and change between releases. Keep unknown sections as opaque bytes.

---

# 20. Version change log

**Points that are easy to misread**

- The generations are databases, not releases. This specification names layout families by generation and revision (g13.00 … g16.01, §1.1), and record layouts change at g13.04, g13.0C, g13.10, g13.15, g14.04, g14.09, g14.14, g15.00, g15.02 and g16.01 (§20.2).
- `0x1409`–`0x1412` form layout family g14.09; `0x1414`, `0x1415` and `0x1417` form g14.14, which sizes `0x1F` rows and `0x36` discriminator-`0x05` rows differently (§20.2).

How to read the log:

- One row per layout change. "Family" is the first label where the change applies; it holds for every later label unless a later row changes it again. Families in order: g13.00, g13.04, g13.0C, g13.10, g13.15, g14.04, g14.09, g14.14, g15.00, g15.02, g16.01. g15.02 is listed separately because it takes the g16.01 header with mostly g15.00 records (§1.5).
- Record offsets count from the type byte (`+0x00`); header offsets are absolute. Sizes are total record bytes, type byte included.
- † in the last column: the row involves a layout of g≤12 or g13.xx, or a record type that is not verified. Rows at g14.04 compare against the g13.15 layout, so they carry †; their g14.04 side is verified.

† Not verified against real files.

## 20.1 Magic to label

| Magic (`& 0xFFFFFF00`) | Label |
| --- | --- |
| generation ≤ `0x12` | g≤12 † |
| `0x00130000` | g13.00 † |
| `0x00130400` | g13.04 † |
| `0x00130C00` | g13.0C † |
| `0x00131000` | g13.10 † |
| `0x00131500` | g13.15 † |
| `0x00140000` | g14.00 (layout unknown, §1.5) |
| `0x00140400`, `0x00140500`, `0x00140600`, `0x00140700` † | g14.04 |
| `0x00140900`, `0x00140E00` †, `0x00141100`, `0x00141200` | g14.09 |
| `0x00141400`, `0x00141500`, `0x00141700` | g14.14 |
| `0x00150000` | g15.00 |
| `0x00150200` | g15.02 |
| `0x00160100` | g16.01 |

## 20.2 Changes by family

| Area or type | What changes | Family | † |
| --- | --- | --- | --- |
| Header | The g14 header layout is assumed for every g13.xx label (§2) | g13.00 | † |
| `0x1F` | Layer-row stride 240 → 280 bytes | g13.04 | † |
| `0x1E` | Length word `+0x10` (w4) → `+0x14` (w5); text `+0x14` → `+0x18`; record `20 + ceil4(n)` → `24 + ceil4(n)` | g13.0C | † |
| `0x23` | 68 → 84 bytes | g13.0C | † |
| `0x2B` | 68 → 72 bytes | g13.0C | † |
| `0x36` disc `0x02` | Row 88 → 100 bytes | g13.0C | † |
| `0x12` | 24 → 28 bytes | g13.10 | † |
| `0x1C` | Header 80 → 84 bytes; fixed slots 10 → 11 | g13.10 | – |
| `0x2A` | Entries 36 → 12 bytes (record `8 + 36n` → `8 + 12n`) | g13.10 | † |
| `0x38` | 64 → 52 bytes | g13.15 | † |
| Header | g14 layout: list table at `0x3C` (23 pairs), version string `0xF8`, `max_key` `0x138`, flags B `0x16C`, header box `0x170`, units `0x180`, text-block count `0x184`, end-of-stream word `0x18C`, string count `0x194`, string bytes `0x198`, divisor `0x26C` | g14.04 | † |
| Header | Sector grid `sx`, `sy`, `nx`, `ny` at `0x2C`–`0x38`; origin = header box `xmin, ymin` at `0x170` | g14.04 | † |
| Header | Word `0x10` = 9 (`.brd`, `.dra`) or 3 (`.psm`, `.pad`); word `0x1C` = `0x02000000` | g14.04 | † |
| Header lists | Design-property chain on list 10 (owner word `0x8C`, head `0x90`), shared with free texts `0x30` | g14.04 | † |
| Most fixed types | Grow by 4 or 8 bytes: `0x01` 80 → 84, `0x05` 60 → 68, `0x06` 36 → 40, `0x07` 40 → 48, `0x08` 24 → 32, `0x09` 44 → 48, `0x0A` 68 → 72, `0x0C` 56 → 64, `0x0D` 40 → 44, `0x0E` 60 → 68, `0x0F` 56 → 60, `0x10` 32 → 36, `0x14` 32 → 36, `0x15`–`0x17` 40 → 44, `0x1B` 56 → 60, `0x24` 52 → 56, `0x26` 20 → 24, `0x28` 68 → 76, `0x2B` 72 → 76, `0x2C` 36 → 44, `0x2D` 64 → 72, `0x2E` 36 → 40, `0x30` 44 → 56, `0x32` 76 → 84, `0x33` 72 → 80, `0x34` 32 → 36; `0x22` 40 → 44 † | g14.04 | † |
| Display and auxiliary words | `+0x10` display word and the auxiliary word (§4.10) appear in the grown types | g14.04 | † |
| `0x01` | Width `+0x14` → `+0x18`; start `+0x18`/`+0x1C` → `+0x1C`/`+0x20`; end `+0x20`/`+0x24` → `+0x24`/`+0x28`; centre `+0x28`/`+0x30` → `+0x2C`/`+0x34`; radius `+0x38` → `+0x3C`; box `+0x40` → `+0x44` | g14.04 | † |
| `0x03` | Header 16 → 24 bytes: owner word `+0x0C` and auxiliary word `+0x14` added; subtype `+0x0C` → `+0x10`; length `+0x0E` → `+0x12`; value `+0x10` → `+0x18` | g14.04 | † |
| `0x05` | Via-structure words `+0x18`/`+0x1C` added; end entries `+0x18`… → `+0x20`…; first segment `+0x30` → `+0x38`; attributes `+0x34` → `+0x3C`; relation `+0x38` → `+0x40` | g14.04 | † |
| `0x07` | Refdes string id `+0x14` → `+0x1C` | g14.04 | † |
| `0x08` | Pin number `+0x08` → `+0x10`; function pin `+0x10` → `+0x14`; zero word `+0x18` and auxiliary word `+0x1C` added | g14.04 | † |
| `0x0D` | Rotation `+0x24` → `+0x28`; attribute chain `+0x1C` (0 in g14.04), auxiliary word `+0x20`, octant word `+0x24` | g14.04 | † |
| `0x0E` | Corners `+0x1C` → `+0x24`; octant `+0x34` → `+0x3C`; rotation `+0x38` → `+0x40` | g14.04 | † |
| `0x14` | First segment `+0x14` → `+0x18`; attributes `+0x18` → `+0x1C`; relation `+0x1C` → `+0x20` | g14.04 | † |
| `0x15`–`0x17` | Width `+0x14` → `+0x18`; end points from `+0x18` → `+0x1C` | g14.04 | † |
| `0x1C` | New layout: 21 fixed + 4 per layer slots of 36 bytes, 40-byte trailers; layer count `+0x32` → `+0x2C`; prologue 176 bytes, slots from `+0xC0`, drill symbol at `+0x5C`; type flags byte `+0x1C`, separate byte `+0x1D` | g14.04 | † |
| `0x1D` | 4-byte tail added: `24 + 56L + 256V` → `28 + 56L + 256V` | g14.04 | † |
| `0x1E` | Header 24 → 28 bytes: word `+0x18` added, text `+0x18` → `+0x1C`; record `28 + ceil4(u32 +0x14)`, no tail | g14.04 | † |
| `0x1F` | Tail 4 → 8 bytes; attribute chain `+0x14` present but 0 | g14.04 | † |
| `0x24` | Corners `+0x14` → `+0x18`; octant `+0x30`, rotation `+0x34` | g14.04 | † |
| `0x28` | Connection head `+0x18` → `+0x20`; voids `+0x1C` → `+0x24`; ring `+0x20` → `+0x28`; box `+0x34` → `+0x3C`; via-structure words `+0x18`/`+0x1C` | g14.04 | † |
| `0x2D` | Octant `+0x14` → `+0x18`; rotation `+0x18` → `+0x1C`; origin `+0x1C`/`+0x20` → `+0x20`/`+0x24`; component `+0x0C` → `+0x28`; lines `+0x24` → `+0x2C`; pads `+0x28` → `+0x30`; texts `+0x2C` → `+0x34`; areas `+0x34` → `+0x3C`; assembly `+0x38` and via `+0x40` (0 in g14.04) | g14.04 | † |
| `0x2D` side byte | 1 = mirrored | g14.04 | – |
| `0x30` | Text-line pointer `+0x0C` → `+0x1C`; x, y `+0x18`/`+0x1C` → `+0x28`/`+0x2C`; octant `+0x20` → `+0x30`; rotation `+0x24` → `+0x34`; relation `+0x20` | g14.04 | † |
| `0x30` mirror byte | 1 = mirrored | g14.04 | – |
| `0x32` | Next pad `+0x14` → `+0x18`; owner `+0x18` → `+0x1C`; footprint pin `+0x20` → `+0x24`; logical pin `+0x2C` → `+0x30` | g14.04 | † |
| `0x33` | x, y `+0x18`/`+0x1C` → `+0x20`/`+0x24`; connection head `+0x20` → `+0x28`; padstack `+0x24` → `+0x2C` | g14.04 | † |
| `0x34` | First ring element `+0x14` → `+0x18` | g14.04 | † |
| `0x36` | Header 28 → 32 bytes: zero word `+0x0C` added; capacity `+0x0C` → `+0x10`; count `+0x10` → `+0x14`; rows `+0x1C` → `+0x20` | g14.04 | † |
| `0x36` disc `0x02` | Row 100 → 108 bytes | g14.04 | † |
| `0x36` disc `0x03` | Row 32 → 64 bytes | g14.04 | † |
| `0x36` disc `0x06` | Row 208 → 8 bytes | g14.04 | † |
| `0x36` disc `0x08` | Row 32 → 64 bytes: photoplot width `+0x1C`, name `+0x20` | g14.04 | † |
| `0x3B` in the stream | 4-byte tail | g14.04 | † |
| Header | Word `0x1C` `0x02000000` → `0x04000000` | g14.09 | – |
| `0x04` | 20 → 24 bytes: zero word `+0x14` appended | g14.09 | – |
| `0x09` | 48 → 52 bytes: one more zero word; end entries `+0x1C`… → `+0x20`… | g14.09 | – |
| `0x0A` | 72 → 76 bytes: zero word `+0x30` inserted; fields from `+0x30` move 4 later | g14.09 | – |
| `0x0C` | 64 → 68 bytes: one more zero word in `+0x1C`–`+0x27`; centre `+0x24` → `+0x28`; size `+0x2C` → `+0x30`; relation `+0x34` → `+0x38`; octant `+0x38` → `+0x3C`; rotation `+0x3C` → `+0x40` | g14.09 | – |
| `0x0D` | 44 → 48 bytes: owner `+0x10` inserted; x, y `+0x10`/`+0x14` → `+0x14`/`+0x18`; padstack `+0x18` → `+0x1C`; attributes `+0x1C` → `+0x20`; auxiliary word `+0x20` → `+0x24`; octant `+0x24` → `+0x28`; rotation `+0x28` → `+0x2C` | g14.09 | – |
| `0x0F` | 60 → 64 bytes: auxiliary word `+0x0C` inserted; device type `+0x0C` → `+0x10`; next `+0x2C` → `+0x30`; owner `+0x30` → `+0x34`; first pin `+0x34` → `+0x38` | g14.09 | – |
| `0x10` | 36 → 40 bytes: auxiliary word `+0x14` inserted; later fields 4 later | g14.09 | – |
| `0x11` | 24 → 28 bytes: auxiliary word `+0x10` inserted; pin definition `+0x10` → `+0x14` | g14.09 | – |
| `0x12` | 28 → 32 bytes: auxiliary word `+0x1C` appended | g14.09 | – |
| `0x1B` | Electrical set `+0x2C` used (0 in g14.04) | g14.09 | – |
| `0x1F` | Attribute chain `+0x14` used (0 in g14.04) | g14.09 | – |
| `0x20` | 40 → 80 bytes: ten zero words appended | g14.09 | – |
| `0x23` | 84 → 88 bytes: word `+0x0C` inserted; display word `+0x0C` → `+0x10`; later fields 4 later | g14.09 | – |
| `0x26` | 24 → 28 bytes: auxiliary word `+0x18` appended | g14.09 | – |
| `0x2A` | Head 8 → 12 bytes: word `+0x04` inserted; entries `+0x04` → `+0x08` | g14.09 | – |
| `0x2D` side byte | 2 = mirrored embedded part | g14.09 | – |
| `0x30` | 56 → 60 bytes: zero word `+0x1C` inserted; text line `+0x1C` → `+0x20`; relation `+0x20` → `+0x24`; x, y → `+0x2C`/`+0x30`; octant `+0x30` → `+0x34`; rotation `+0x34` → `+0x38` | g14.09 | – |
| `0x31` | Fixed part 24 → 28: zero word `+0x18` inserted; text `+0x18` → `+0x1C` | g14.09 | – |
| `0x36` | Header 32 → 36 bytes: zero word `+0x20`; rows `+0x20` → `+0x24` | g14.09 | – |
| `0x36` disc `0x03` | Row 64 → 68 bytes | g14.09 | † |
| `0x36` disc `0x08` | Row 64 → 68 bytes: photoplot width `+0x1C` → `+0x20`; name `+0x20` → `+0x24` | g14.09 | – |
| `0x37` | Fixed 428 bytes (capacity 100) → `32 + 4·capacity`, capacity 100 or 4,096; word `+0x1C` inserted; members `+0x1C` → `+0x20` | g14.09 | – |
| `0x38` | 52 → 56 bytes: zero word `+0x34` appended | g14.09 | – |
| `0x3A` | 16 → 20 bytes: zero word `+0x10` appended | g14.09 | – |
| `0x3C` | Next-container word `+0x08` inserted: count `+0x08` → `+0x0C`, members `+0x0C` → `+0x10`; `12 + 4n` → `16 + 4n` | g14.09 | – |
| `0x1F` | Layer-row stride 280 → 384 bytes | g14.14 | – |
| `0x36` disc `0x05` | Row 28 → 32 bytes | g14.14 | – |
| `0x2D` side byte | Mirrored parts take 3 instead of 1 (1 may still occur in g14.14) | g14.14 | – |
| `0x30` mirror byte | Mirrored text has bit `0x02` (values 2 and 3) instead of value 1 | g14.14 | – |
| Header | g15 layout: list table at `0x60` (24 pairs); version string `0x124`; end-of-stream word `0x28`; string count `0x34`, string bytes `0x38`; sector grid `0x50`–`0x5C` (`0x2C` = 0); settings words from `0x160` (`max_key` `0x164`, flags B `0x178`, header box `0x17C`, units `0x18C`, text-block count `0x190`); the eight zero words and word C (`0x188`) of g14 are gone | g15.00 | – |
| Header | Word `0x10` = `0x00MM0001`; word `0x1C` = `0x01000000` | g15.00 | – |
| Header lists | Design-property chain moves to list 23 (owner word `0x118`, head `0x11C`); list 10 holds `0x30` only | g15.00 | – |
| `0x1C` | Prologue 176 → 208 bytes: 28 bytes inserted at `+0x5C` and 4 in the zero tail; drill symbol `+0x5C` → `+0x78`; slots `+0xC0` → `+0xE0`; new words `+0x88`–`+0xA0` (**Unconfirmed:** a second drill symbol) | g15.00 | – |
| `0x36` disc `0x10` | Row 108 → 112 bytes: thickness `+0x3C` → `+0x40`, permittivity `+0x54` → `+0x58`, loss tangent `+0x5C` → `+0x60`, conductivity `+0x64` → `+0x68` | g15.00 | – |
| Header | g16 layout: 28 list pairs (`0x60`–`0x13F`), word after the table `0x140`; every field from the version string to `0x290` moves `0x20` later (version string `0x144`, `max_key` `0x184`, flags B `0x198`, header box `0x19C`, units `0x1AC`, text-block count `0x1B0`, divisor `0x28C`); word `0x3C` = `0x01180000` (g15.02) or `0x01190000` (g16.01) | g15.02 | – |
| `0x30` | 60 → 64 bytes: link to a `0x3E` appended at `+0x3C` | g15.02 | – |
| `0x1E` | Header 28 → 32 bytes: zero word `+0x1C` added, text `+0x1C` → `+0x20`; record `32 + ceil4(u32 +0x14)`. g15.02: **Unknown** | g16.01 | – |
| `0x0F` | 64 → 36 bytes: inline 32-byte device type → string id at `+0x10`; next `+0x30` → `+0x14`; owner `+0x34` → `+0x18`; first pin `+0x38` → `+0x1C` (g15.02 keeps 64) | g16.01 | – |
| `0x36` disc `0x08` | Row 68 → 64 bytes: photoplot width `+0x20` → `+0x1C`; name `+0x24` → `+0x20` (g15.02 keeps 68) | g16.01 | – |
| `0x3E` | New type: 44 bytes, key at `+0x04`, linked from `0x30 +0x3C` | g16.01 | – |

Types with no layout change from g14.04 to g16.01: `0x21` (self-sized), `0x27` (to end of stream), `0x29`, `0x2F`, `0x35`, `0x39`, and `0x36` discriminators `0x0B`, `0x0C`, `0x0D`, `0x0F`, `0x11`, `0x12`.

## 20.3 Changes that follow the writer, not the family

These vary between files of one family and are not selected by the magic.

| Item | Rule | Section |
| --- | --- | --- |
| Reserved ids `R` | 23 (written by 17.2, 17.4, 22.1), 24 (23.1, also in g14.14 files), 28 (25.1, also in g15.00 files) | §3.3 |
| Sentinel base `B` | 1, 101 or 4,097 per file; what selects it: **Unknown** | §2.3 |
| Built-in subclass counts | Follow the release that wrote the file (class 9: 18 in older g14.04 files; classes 15 and 19: 1; classes 12 and 18: 8 in some g16.01 files) | §2.6, §9.2 |
| Writer tag `BB` | Low byte of the magic: `0x00`, `0x02` or `0x05` in generation `0x14`; ignored for layout | §1.1 |
| `0x21` byte 3 | Per-subtype revision; one length per value (subtype `0x1E`: 112 or 124 bytes, both in g14.14) | §5b.5 |
| Auxiliary word | Non-zero in some files of every family, 0 in the others | §4.10 |

## 20.4 Open at specific labels

| Item | Label |
| --- | --- |
| Record layout | g14.00 |
| Every layout | g≤12 † |
| Every field layout not given in §5a and §5b | g13.xx † |
| `0x1E`, `0x3E` sizes | g15.02 |

---

# 21. Examples: a blank board, annotated

Annotated hex dumps of a blank g16.01 board, decoded field by field with the tables of §2–§16. The board frames exactly with the sizes of §4.3: no gap, no unsized byte, and the last record ends at the end-of-stream word − 1. Units: mil, divisor 100.

**Reading the dumps.** Offsets are record-relative: the type byte is `+0x0000`. Lines follow `xxd`: offset, 16 bytes in pairs, then the printable bytes. Records over 256 bytes show the first 128 and the last 32 bytes, marked as truncated; the tables still decode the fields that lie beyond, with their raw bytes. Every string payload (names, text, file names, inline names) is replaced by `..` in the hex and by `<redacted N bytes>`; runs of printable bytes outside named text fields are redacted the same way. Numbers, keys, flags and coordinates are as stored.

**Reading the tables.** One row per field. Raw bytes are in file order (little-endian). Coordinates are given in design units and in the board's user unit (§2.8). For each key the table gives the type of the record that holds that key in the same file, the header list whose sentinel it is, or "no record with this key". The auxiliary word and other "key-range numbers" (§4.10) are resolved the same way, but they are not links. The display word and the auxiliary word are named as in §4.10. Bytes that no section describes are listed as **Unknown.**

## 21.1 File header

The first 0x200 bytes, the layer map at `0x428`, and a table of the words §2 documents up to `0x11FF`. Offsets in this section are absolute. The version string (§1.2) is redacted. Empty header lists are left out of the table.

Units: code 1 (mil), divisor 100; so 1 design unit = 0.000254 mm. List base B = 1.

First 0x200 bytes:

```
+0000: 0001 1600 0300 0000 0100 0000 0300 0000  ................
+0010: 0100 1600 2f00 0000 0a0d 0a00 0000 0001  ..../...........
+0020: 9489 0300 0000 0000 596e 0300 0000 0000  ........Yn......
+0030: 1900 0000 0a00 0000 8000 0000 0000 1901  ................
+0040: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0050: 3075 0000 3075 0000 4700 0000 3800 0000  0u..0u..G...8...
+0060: 0100 0000 0000 0000 0200 0000 0000 0000  ................
+0070: 0300 0000 4900 0000 0400 0000 0000 0000  ....I...........
+0080: 0500 0000 0000 0000 0600 0000 0000 0000  ................
+0090: 0700 0000 0000 0000 0800 0000 0000 0000  ................
+00a0: 0900 0000 0000 0000 0a00 0000 0000 0000  ................
+00b0: 0b00 0000 0000 0000 0c00 0000 0000 0000  ................
+00c0: 0d00 0000 3600 0000 0e00 0000 0000 0000  ....6...........
+00d0: 0f00 0000 0000 0000 1000 0000 0000 0000  ................
+00e0: 1100 0000 0000 0000 1200 0000 0000 0000  ................
+00f0: 1300 0000 4a00 0000 1400 0000 4800 0000  ....J.......H...
+0100: 1500 0000 4e00 0000 1600 0000 0000 0000  ....N...........
+0110: 1700 0000 0000 0000 1800 0000 5100 0000  ............Q...
+0120: 1900 0000 0000 0000 1a00 0000 0000 0000  ................
+0130: 1b00 0000 0000 0000 1c00 0000 0000 0000  ................
+0140: 0100 0000 .... .... .... .... .... ....  ....              <redacted 12 bytes>
+0150..+017f: <redacted 48 bytes>
+0180: 0200 0000 2c00 0000 0000 0000 0000 0000  ....,...........
+0190: 0000 0000 3100 0000 0000 0200 7a69 ffff  ....1.......zi..
+01a0: edfc ffff 200b 2000 a0f0 1900 0100 0000  .... . .........
+01b0: 1000 0000 0100 0000 0000 0000 0000 0000  ................
+01c0: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+01d0: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+01e0: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+01f0: 0000 0000 0000 0000 0000 0000 0000 0000  ................
```

Layer map, `0x428`–`0x507` (§2.6):

```
+0420:                     0000 0000 0000 0000          ........
+0430: 1500 0000 3200 0000 0800 0000 0000 0000  ....2...........
+0440: 0800 0000 0000 0000 0600 0000 0000 0000  ................
+0450: 0900 0000 2f00 0000 0300 0000 2f00 0000  ..../......./...
+0460: 0e00 0000 0000 0000 0600 0000 0000 0000  ................
+0470: 1300 0000 0000 0000 0100 0000 0000 0000  ................
+0480: 0300 0000 0000 0000 0600 0000 2f00 0000  ............/...
+0490: 0800 0000 0000 0000 0100 0000 0000 0000  ................
+04a0: 0400 0000 2f00 0000 0800 0000 0000 0000  ..../...........
+04b0: 0800 0000 0000 0000 0600 0000 2f00 0000  ............/...
+04c0: 0400 0000 2f00 0000 0100 0000 2f00 0000  ..../......./...
+04d0: 0200 0000 2f00 0000 0400 0000 2f00 0000  ..../......./...
+04e0: 0600 0000 2f00 0000 0000 0000 2f00 0000  ..../......./...
+04f0: 0600 0000 0000 0000 0c00 0000 0000 0000  ................
+0500: 1400 0000 0000 0000                      ........        
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `0x000` | 00 01 16 00 | 0x00160100 (1442048) | Magic (§1.1) |
| `0x004` | 03 00 00 00 | 0x00000003 (3) | Always 3. **Unknown.** |
| `0x008` | 01 00 00 00 | 0x00000001 (1) | File role (§1.7): 1 = board |
| `0x00C` | 03 00 00 00 | 0x00000003 (3) | Always 3. **Unknown.** |
| `0x010` | 01 00 16 00 | 0x00160001 (1441793) | g14.xx: 9 in board files; g15.00+: `0x00MM0001` (§1.2) |
| `0x014` | 2f 00 00 00 | 0x0000002F (47) | Object count: records except the `0x27`, plus string-table entries (§2.10) |
| `0x018` | 0a 0d 0a 00 | 0x000A0D0A (658698) | Always `0x000A0D0A` |
| `0x01C` | 00 00 00 01 | 0x01000000 (16777216) | Known values per family (§2.2). **Unknown.** |
| `0x020` | 94 89 03 00 | 0x00038994 (231828) | File size in bytes |
| `0x024` | 00 00 00 00 | 0x00000000 (0) | g14.xx: pointer-like; g15.00+: 0. **Unknown.** |
| `0x028` | 59 6e 03 00 | 0x00036E59 (224857) | End of record stream + 1 (§2.9) |
| `0x02C` | 00 00 00 00 | 0x00000000 (0) | 0 |
| `0x030` | 19 00 00 00 | 0x00000019 (25) | Multiples of 25. **Unknown.** |
| `0x034` | 0a 00 00 00 | 0x0000000A (10) | String count (§3) |
| `0x038` | 80 00 00 00 | 0x00000080 (128) | String-table byte length (§3) |
| `0x03C` | 00 00 19 01 | 0x01190000 (18415616) | g16.01: `0x01190000`; g15.00: 0. **Unknown.** |
| `0x040` | `00` × 16 | 0 | 0 |
| `0x050` | 30 75 00 00 | 0x00007530 (30000) = 300.00 mil = 7.6200 mm | Sector cell width sx |
| `0x054` | 30 75 00 00 | 0x00007530 (30000) = 300.00 mil = 7.6200 mm | Sector cell height sy |
| `0x058` | 47 00 00 00 | 0x00000047 (71) | Sector columns − 1 (nx) |
| `0x05C` | 38 00 00 00 | 0x00000038 (56) | Sector rows − 1 (ny) |
| `0x060` | 01 00 00 00 | 0x00000001 (1) → sentinel of list 0 | List 0 sentinel (B + 0) |
| `0x064` | 00 00 00 00 | 0x00000000 (0) | List 0 head |
| `0x070` | 03 00 00 00 | 0x00000003 (3) → sentinel of list 2 | List 2 sentinel (B + 2) |
| `0x074` | 49 00 00 00 | 0x00000049 (73) → `0x0C` | List 2 head |
| `0x0C0` | 0d 00 00 00 | 0x0000000D (13) → sentinel of list 12 | List 12 sentinel (B + 12) |
| `0x0C4` | 36 00 00 00 | 0x00000036 (54) → `0x1D` | List 12 head |
| `0x0F0` | 13 00 00 00 | 0x00000013 (19) → sentinel of list 18 | List 18 sentinel (B + 18) |
| `0x0F4` | 4a 00 00 00 | 0x0000004A (74) → `0x35` | List 18 head |
| `0x0F8` | 14 00 00 00 | 0x00000014 (20) → sentinel of list 19 | List 19 sentinel (B + 19) |
| `0x0FC` | 48 00 00 00 | 0x00000048 (72) → `0x36` | List 19 head |
| `0x100` | 15 00 00 00 | 0x00000015 (21) → `0x21` | List 20 sentinel (B + 20) |
| `0x104` | 4e 00 00 00 | 0x0000004E (78) → no record with this key | List 20 head |
| `0x118` | 18 00 00 00 | 0x00000018 (24) → sentinel of list 23 | List 23 sentinel (B + 23) |
| `0x11C` | 51 00 00 00 | 0x00000051 (81) → `0x03` | List 23 head |
| `0x140` | 01 00 00 00 | 0x00000001 (1) | Word after the list table. **Unknown.** |
| `0x144` | <redacted 60 bytes> | <redacted 60 bytes> | Version string (§1.2) |
| `0x180` | 02 00 00 00 | 0x00000002 (2) | Flags A. **Unknown.** |
| `0x184` | 2c 00 00 00 | 0x0000002C (44) | max_key (§2.5; not an upper bound) |
| `0x188` | 00 00 00 00 | 0x00000000 (0) | Class-10 shape (`0x28`/`0x24`), or 0 |
| `0x18C` | 00 00 00 00 | 0x00000000 (0) | Class-14 shape, or 0 |
| `0x190` | 00 00 00 00 | 0x00000000 (0) | Class-1 shape, or 0 |
| `0x194` | 31 00 00 00 | 0x00000031 (49) → `0x21` | `0x21` reference. **Unknown.** |
| `0x198` | 00 00 02 00 | 0x00020000 (131072) | Flags B: byte 2 = decimal places = log10(divisor); other bits **Unknown.** |
| `0x19C` | 7a 69 ff ff | 0xFFFF697A (-38534) = -385.34 mil = -9.7876 mm | Header box xmin (sector-grid origin x) |
| `0x1A0` | ed fc ff ff | 0xFFFFFCED (-787) = -7.87 mil = -0.1999 mm | Header box ymin (origin y) |
| `0x1A4` | 20 0b 20 00 | 0x00200B20 (2100000) = 21000.00 mil = 533.4000 mm | Header box xmax |
| `0x1A8` | a0 f0 19 00 | 0x0019F0A0 (1700000) = 17000.00 mil = 431.8000 mm | Header box ymax |
| `0x1AC` | 01 | 0x01 (1) | Units code (§2.8) |
| `0x1AD` | 00 | 0x00 (0) | Usually `0x0F` (§2.5) |
| `0x1AE` | 00 00 | 0x0000 (0) | 0 |
| `0x1B0` | 10 00 00 00 | 0x00000010 (16) | Text blocks in use: the rows-in-use count of the `0x36` discriminator-`0x08` table (§2.5, §7.7) |
| `0x1B4` | 01 00 00 00 | 0x00000001 (1) | Flags D: bit 0 always set. **Unknown.** |
| `0x250` | 00 02 00 00 | 0x00000200 (512) | Flags E. **Unknown.** |
| `0x27C` | 00 00 00 00 | 0x00000000 (0) | Word F. **Unknown.** |
| `0x280` | ff 00 00 00 | 0x000000FF (255) | Word G. **Unknown.** |
| `0x284` | 00 00 c4 ff | 0xFFC40000 (4291035136) | Word H. **Unknown.** |
| `0x288` | 01 00 00 00 | 0x00000001 (1) | Word I: always 1. **Unknown.** |
| `0x28C` | 64 00 00 00 | 0x00000064 (100) | Units divisor: design units per user unit |
| `0x290` | 00 00 00 00 | 0x00000000 (0) | Flags J. **Unknown.** |
| `0x430` | 15 00 00 00 | 0x00000015 (21) | Class 1: built-in subclass count |
| `0x434` | 32 00 00 00 | 0x00000032 (50) → `0x2A` | Class 1: `0x2A` subclass list, or 0 |
| `0x438` | 08 00 00 00 | 0x00000008 (8) | Class 2: built-in subclass count |
| `0x43C` | 00 00 00 00 | 0x00000000 (0) | Class 2: `0x2A` subclass list, or 0 |
| `0x440` | 08 00 00 00 | 0x00000008 (8) | Class 3: built-in subclass count |
| `0x444` | 00 00 00 00 | 0x00000000 (0) | Class 3: `0x2A` subclass list, or 0 |
| `0x448` | 06 00 00 00 | 0x00000006 (6) | Class 4: built-in subclass count |
| `0x44C` | 00 00 00 00 | 0x00000000 (0) | Class 4: `0x2A` subclass list, or 0 |
| `0x450` | 09 00 00 00 | 0x00000009 (9) | Class 5: built-in subclass count |
| `0x454` | 2f 00 00 00 | 0x0000002F (47) → `0x2A` | Class 5: `0x2A` subclass list, or 0 |
| `0x458` | 03 00 00 00 | 0x00000003 (3) | Class 6: built-in subclass count |
| `0x45C` | 2f 00 00 00 | 0x0000002F (47) → `0x2A` | Class 6: `0x2A` subclass list, or 0 |
| `0x460` | 0e 00 00 00 | 0x0000000E (14) | Class 7: built-in subclass count |
| `0x464` | 00 00 00 00 | 0x00000000 (0) | Class 7: `0x2A` subclass list, or 0 |
| `0x468` | 06 00 00 00 | 0x00000006 (6) | Class 8: built-in subclass count |
| `0x46C` | 00 00 00 00 | 0x00000000 (0) | Class 8: `0x2A` subclass list, or 0 |
| `0x470` | 13 00 00 00 | 0x00000013 (19) | Class 9: built-in subclass count |
| `0x474` | 00 00 00 00 | 0x00000000 (0) | Class 9: `0x2A` subclass list, or 0 |
| `0x478` | 01 00 00 00 | 0x00000001 (1) | Class 10: built-in subclass count |
| `0x47C` | 00 00 00 00 | 0x00000000 (0) | Class 10: `0x2A` subclass list, or 0 |
| `0x480` | 03 00 00 00 | 0x00000003 (3) | Class 11: built-in subclass count |
| `0x484` | 00 00 00 00 | 0x00000000 (0) | Class 11: `0x2A` subclass list, or 0 |
| `0x488` | 06 00 00 00 | 0x00000006 (6) | Class 12: built-in subclass count |
| `0x48C` | 2f 00 00 00 | 0x0000002F (47) → `0x2A` | Class 12: `0x2A` subclass list, or 0 |
| `0x490` | 08 00 00 00 | 0x00000008 (8) | Class 13: built-in subclass count |
| `0x494` | 00 00 00 00 | 0x00000000 (0) | Class 13: `0x2A` subclass list, or 0 |
| `0x498` | 01 00 00 00 | 0x00000001 (1) | Class 14: built-in subclass count |
| `0x49C` | 00 00 00 00 | 0x00000000 (0) | Class 14: `0x2A` subclass list, or 0 |
| `0x4A0` | 04 00 00 00 | 0x00000004 (4) | Class 15: built-in subclass count |
| `0x4A4` | 2f 00 00 00 | 0x0000002F (47) → `0x2A` | Class 15: `0x2A` subclass list, or 0 |
| `0x4A8` | 08 00 00 00 | 0x00000008 (8) | Class 16: built-in subclass count |
| `0x4AC` | 00 00 00 00 | 0x00000000 (0) | Class 16: `0x2A` subclass list, or 0 |
| `0x4B0` | 08 00 00 00 | 0x00000008 (8) | Class 17: built-in subclass count |
| `0x4B4` | 00 00 00 00 | 0x00000000 (0) | Class 17: `0x2A` subclass list, or 0 |
| `0x4B8` | 06 00 00 00 | 0x00000006 (6) | Class 18: built-in subclass count |
| `0x4BC` | 2f 00 00 00 | 0x0000002F (47) → `0x2A` | Class 18: `0x2A` subclass list, or 0 |
| `0x4C0` | 04 00 00 00 | 0x00000004 (4) | Class 19: built-in subclass count |
| `0x4C4` | 2f 00 00 00 | 0x0000002F (47) → `0x2A` | Class 19: `0x2A` subclass list, or 0 |
| `0x4C8` | 01 00 00 00 | 0x00000001 (1) | Class 20: built-in subclass count |
| `0x4CC` | 2f 00 00 00 | 0x0000002F (47) → `0x2A` | Class 20: `0x2A` subclass list, or 0 |
| `0x4D0` | 02 00 00 00 | 0x00000002 (2) | Class 21: built-in subclass count |
| `0x4D4` | 2f 00 00 00 | 0x0000002F (47) → `0x2A` | Class 21: `0x2A` subclass list, or 0 |
| `0x4D8` | 04 00 00 00 | 0x00000004 (4) | Class 22: built-in subclass count |
| `0x4DC` | 2f 00 00 00 | 0x0000002F (47) → `0x2A` | Class 22: `0x2A` subclass list, or 0 |
| `0x4E0` | 06 00 00 00 | 0x00000006 (6) | Class 23: built-in subclass count |
| `0x4E4` | 2f 00 00 00 | 0x0000002F (47) → `0x2A` | Class 23: `0x2A` subclass list, or 0 |
| `0x4E8` | 00 00 00 00 | 0x00000000 (0) | Class 24: built-in subclass count |
| `0x4EC` | 2f 00 00 00 | 0x0000002F (47) → `0x2A` | Class 24: `0x2A` subclass list, or 0 |
| `0x4F0` | 06 00 00 00 | 0x00000006 (6) | Class 25: built-in subclass count |
| `0x4F4` | 00 00 00 00 | 0x00000000 (0) | Class 25: `0x2A` subclass list, or 0 |
| `0x4F8` | 0c 00 00 00 | 0x0000000C (12) | Class 26: built-in subclass count |
| `0x4FC` | 00 00 00 00 | 0x00000000 (0) | Class 26: `0x2A` subclass list, or 0 |
| `0x500` | 14 00 00 00 | 0x00000014 (20) | Class 27: built-in subclass count |
| `0x504` | 00 00 00 00 | 0x00000000 (0) | Class 27: `0x2A` subclass list, or 0 |
| `0x634` | f5 01 00 00 | 0x000001F5 (501) | Known values: `0x1F5`, `0x101F5`, 0. **Unknown.** |
| `0x638` | 7a 69 ff ff | 0xFFFF697A (-38534) = -385.34 mil = -9.7876 mm | Stored rectangle xmin (not a bounding box, §2.7) |
| `0x63C` | ed fc ff ff | 0xFFFFFCED (-787) = -7.87 mil = -0.1999 mm | Stored rectangle ymin |
| `0x640` | a9 7b 33 00 | 0x00337BA9 (3373993) = 33739.93 mil = 856.9942 mm | Stored rectangle xmax |
| `0x644` | a0 f0 19 00 | 0x0019F0A0 (1700000) = 17000.00 mil = 431.8000 mm | Stored rectangle ymax |
| `0x684` | 10 27 00 00 | 0x00002710 (10000) = 100.00 mil = 2.5400 mm | Grid spacing x |
| `0x688` | 10 27 00 00 | 0x00002710 (10000) = 100.00 mil = 2.5400 mm | Grid spacing y |
| `0x10A8` | 22 00 00 00 | 0x00000022 (34): string id, 7-byte text (redacted) | Cross-section name slot 0: string id |
| `0x10AC` | 00 00 00 00 | 0x00000000 (0) | Slot 0: small integer. **Unknown.** |
| `0x10B0` | 00 00 00 00 | 0 | Cross-section name slot 1: string id |
| `0x10B4` | 00 00 00 00 | 0x00000000 (0) | Slot 1: small integer. **Unknown.** |
| `0x10B8` | 00 00 00 00 | 0 | Cross-section name slot 2: string id |
| `0x10BC` | 00 00 00 00 | 0x00000000 (0) | Slot 2: small integer. **Unknown.** |
| `0x11AC` | 00 c0 00 00 | 0x0000C000 (49152) | Display flags: bit `0x400` = plated holes visible; others **Unknown.** |

Lists with head 0 (empty), omitted from the table: 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 21, 22, 24, 25, 26, 27. Their sentinels are B + i as for every list. Pair 20's first word is the id of a `0x21` record (§2.3).

Three words differ from the usual values: byte 1 of the units word (`0x1AD`) is 0, not the usual `0x0F` (§2.5); Flags A (`0x180`) is 2 and Flags E (`0x250`) is `0x200`, values not in §2.5's lists. `max_key` is 44 although keys up to 81 are in use, as §2.5 allows. List 20's second word (78) names no record (§2.3).

## 21.2 String table

The table starts at `0x1200`; header `0x34` = 10 entries, `0x38` = 128 bytes (§3.1). Each entry is `[u32 id][text][NUL][zero pad to 4]` (§3.2).

Entry 0: file offset `0x1200`, 8 bytes.

```
+0000: 1d00 0000 .... ..00                      ....   .          <redacted 3 bytes>
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 1d 00 00 00 | 0x0000001D (29) | String id. The first id is B + R (§3.3): B = 1, so R = 28. |
| `+0x04` | <redacted 3 bytes> | <redacted 3 bytes> | Text, 3 bytes |
| `+0x07` | 00 | 0 | NUL terminator |

Entry 1: file offset `0x1208`, 12 bytes.

```
+0000: 1e00 0000 .... .... .... 0000            ....      ..      <redacted 6 bytes>
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 1e 00 00 00 | 0x0000001E (30) | String id. Previous id + 1. |
| `+0x04` | <redacted 6 bytes> | <redacted 6 bytes> | Text, 6 bytes |
| `+0x0A` | 00 | 0 | NUL terminator |
| `+0x0B` | `00` × 1 | 0 | Zero padding to a multiple of 4 |

## 21.3 `0x03` ATTRIBUTE

Same layout g14.04–g16.01 (§5a.6). The record shown carries a numeric value; text subtypes have the same header and a redacted text payload.

Field tables: §5a, §13, §14.6.

**A blank g16.01 board**: record of 28 bytes at file offset `0x3237C`, one of 20 `0x03` records in that file. Units: mil, divisor 100.

```
+0000: 0300 6102 3b00 0000 3a00 0000 1800 0000  ..a.;...:.......
+0010: 6600 0000 0000 0000 2003 0000            f....... ...    
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 03 | 0x03 (3) | Type |
| `+0x01` | 00 | 0x00 (0) | Byte 1: 0 or 2 (§4.2). What 2 means: **Unknown.** |
| `+0x02` | 61 02 | 0x0261 (609) | Property code (§13) |
| `+0x04` (w1) | 3b 00 00 00 | 0x0000003B (59) | Key |
| `+0x08` (w2) | 3a 00 00 00 | 0x0000003A (58) → `0x03` | Next attribute of the same owner; the last names the owner (§5a.6, §14.6) |
| `+0x0C` (w3) | 18 00 00 00 | 0x00000018 (24) → sentinel of list 23 | Owner (any type, or a sentinel for design-level attributes) |
| `+0x10` (w4) | 66 | 0x66 (102) | Subtype (value form), table 5a-03 |
| `+0x11` | 00 | 0x00 (0) | Flags. Known values: 0, `0x04`, `0x01`, `0x10`. **Unknown.** |
| `+0x12` | 00 00 | 0x0000 (0) | Length: text bytes including the NUL; 0 for scalars |
| `+0x14` (w5) | 00 00 00 00 | 0x00000000 (0) | Auxiliary word (§4.10): 0, or a key-range number in files that use it. Never a link. **Unknown.** |
| `+0x18` (w6) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | Value: i32 length in board units |

## 21.4 `0x1D` PHYSICAL CONSTRAINTS

Same layout g14.04–g16.01 (§5a.28, §14.2).

Field tables: §5a, §14.2.

**A blank g16.01 board**: record of 396 bytes at file offset `0x23260`, one of 1 `0x1D` records in that file. Units: mil, divisor 100.

Record of 396 bytes; truncated: first 128 and last 32 bytes shown.

```
+0000: 1d00 0000 3600 0000 3500 0000 2500 0000  ....6...5...%...
+0010: 0000 0000 0100 0200 0000 0000 f401 0000  ................
+0020: f401 0000 0000 0000 f401 0000 0000 0000  ................
+0030: 0100 0000 0000 0000 0000 0000 0000 0000  ................
+0040: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0050: 0000 0000 f401 0000 f401 0000 0000 0000  ................
+0060: f401 0000 0000 0000 0100 0000 0000 0000  ................
+0070: 0000 0000 0000 0000 0000 0000 0000 0000  ................
…
+0160:                               0000 0000              ....
+0170: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0180: 0000 0000 0000 0000 0000 0000            ............    
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 1d | 0x1D (29) | Type |
| `+0x01` | 00 | 0x00 (0) | Byte 1: 0 or 2 (§4.2). What 2 means: **Unknown.** |
| `+0x02` | 00 | 0x00 (0) | Kind: 0 |
| `+0x03` | 00 | 0x00 (0) | 0 |
| `+0x04` (w1) | 36 00 00 00 | 0x00000036 (54) | Key |
| `+0x08` (w2) | 35 00 00 00 | 0x00000035 (53) → `0x1F` | Next on header list 12 |
| `+0x0C` (w3) | 25 00 00 00 | 0x00000025 (37): string id, 7-byte text (redacted) | Set name |
| `+0x10` (w4) | 00 00 00 00 | 0x00000000 (0) | Attribute chain |
| `+0x14` (w5) | 01 00 | 0x0001 (1) | Via-row count V |
| `+0x16` | 02 00 | 0x0002 (2) | Layer-row count L (ETCH count) |
| `+0x18` (w6) | 00 00 00 00 | 0x00000000 (0) | layer row 0: usually 0. **Unknown.** |
| `+0x1C` (w7) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0: MIN_LINE_WIDTH |
| `+0x20` (w8) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0: MIN_NECK_WIDTH |
| `+0x24` (w9) | 00 00 00 00 | 0 | layer row 0: MAXIMUM_NECK_LENGTH |
| `+0x28` (w10) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0: MIN_BVIA_STAGGER |
| `+0x2C` (w11) | 00 00 00 00 | 0 | layer row 0: MAX_BVIA_STAGGER |
| `+0x30` (w12) | 01 | 0x01 (1) | layer row 0: ALLOW_ON_ETCH_SUBCLASS (0 FALSE, 1 TRUE) |
| `+0x31` | 00 | 0x00 (0) | layer row 0: TS_ALLOWED (0 ANYWHERE … 3 PINS_VIAS_ONLY) |
| `+0x32` | 00 | 0x00 (0) | layer row 0: PAD_PAD_DIRECT_CONNECT (0 ALL_ALLOWED … 6) |
| `+0x33` | 00 | 0x00 (0) | layer row 0: 0 (reserved) |
| `+0x34` (w13) | 00 00 00 00 | 0 | layer row 0: DIFFP_PRIMARY_GAP |
| `+0x38` (w14) | 00 00 00 00 | 0 | layer row 0: DIFFP_NECK_GAP |
| `+0x3C` (w15) | 00 00 00 00 | 0 | layer row 0: MAX_LINE_WIDTH |
| `+0x40` (w16) | 00 00 00 00 | 0 | layer row 0: DIFFP_MIN_SPACE |
| `+0x44` (w17) | 00 00 00 00 | 0 | layer row 0: DIFFP_COUPLED_PLUS |
| `+0x48` (w18) | 00 00 00 00 | 0 | layer row 0: DIFFP_COUPLED_MINUS |
| `+0x4C` (w19) | 00 00 00 00 | 0 | layer row 0: DIFFP_MAX_VIA_GAP |
| `+0x50` (w20) | 00 00 00 00 | 0x00000000 (0) | layer row 1: usually 0. **Unknown.** |
| `+0x54` (w21) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 1: MIN_LINE_WIDTH |
| `+0x58` (w22) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 1: MIN_NECK_WIDTH |
| `+0x5C` (w23) | 00 00 00 00 | 0 | layer row 1: MAXIMUM_NECK_LENGTH |
| `+0x60` (w24) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 1: MIN_BVIA_STAGGER |
| `+0x64` (w25) | 00 00 00 00 | 0 | layer row 1: MAX_BVIA_STAGGER |
| `+0x68` (w26) | 01 | 0x01 (1) | layer row 1: ALLOW_ON_ETCH_SUBCLASS (0 FALSE, 1 TRUE) |
| `+0x69` | 00 | 0x00 (0) | layer row 1: TS_ALLOWED (0 ANYWHERE … 3 PINS_VIAS_ONLY) |
| `+0x6A` | 00 | 0x00 (0) | layer row 1: PAD_PAD_DIRECT_CONNECT (0 ALL_ALLOWED … 6) |
| `+0x6B` | 00 | 0x00 (0) | layer row 1: 0 (reserved) |
| `+0x6C` (w27) | 00 00 00 00 | 0 | layer row 1: DIFFP_PRIMARY_GAP |
| `+0x70` (w28) | 00 00 00 00 | 0 | layer row 1: DIFFP_NECK_GAP |
| `+0x74` (w29) | 00 00 00 00 | 0 | layer row 1: MAX_LINE_WIDTH |
| `+0x78` (w30) | 00 00 00 00 | 0 | layer row 1: DIFFP_MIN_SPACE |
| `+0x7C` (w31) | 00 00 00 00 | 0 | layer row 1: DIFFP_COUPLED_PLUS |
| `+0x80` (w32) | 00 00 00 00 | 0 | layer row 1: DIFFP_COUPLED_MINUS |
| `+0x84` (w33) | 00 00 00 00 | 0 | layer row 1: DIFFP_MAX_VIA_GAP |
| `+0x88` (w34) | 00 00 00 00 | 0x00000000 (0) | via row 0: usually 0. **Unknown.** |
| `+0x8C` (w35) | `00` × 252 | empty (all zero) | via row 0: padstack name, NUL-terminated |
| `+0x188` (w98) | 00 00 00 00 | 0x00000000 (0) | Last word. Known values: usually 0; also small positive and negative integers. **Unknown.** |

L = 2, V = 1: size = 24 + 56·2 + 256·1 + 4 = 396.

## 21.5 `0x1F` NET SPACING CONSTRAINTS

The layer-row stride is 280 up to g14.09 and 384 from g14.14 (§5a.30, §14.3).

Field tables: §5a, §14.3.

**A blank g16.01 board**: record of 804 bytes at file offset `0x23710`, one of 2 `0x1F` records in that file. Units: mil, divisor 100.

Record of 804 bytes; truncated: first 128 and last 32 bytes shown.

```
+0000: 1f00 0000 3400 0000 0d00 0000 2500 0000  ....4.......%...
+0010: f401 0000 0000 0000 0000 0200 0000 0000  ................
+0020: 0000 0000 f401 0000 f401 0000 f401 0000  ................
+0030: f401 0000 f401 0000 f401 0000 f401 0000  ................
+0040: f401 0000 f401 0000 f401 0000 f401 0000  ................
+0050: f401 0000 f401 0000 f401 0000 f401 0000  ................
+0060: f401 0000 f401 0000 f401 0000 f401 0000  ................
+0070: f401 0000 f401 0000 f401 0000 f401 0000  ................
…
+0300:           0000 0000 0000 0000 0000 0000      ............
+0310: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0320: 0000 0000                                ....            
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 1f | 0x1F (31) | Type |
| `+0x01` | 00 | 0x00 (0) | Byte 1: 0 or 2 (§4.2). What 2 means: **Unknown.** |
| `+0x02` | 00 | 0x00 (0) | Kind: 0 spacing, 1 same-net spacing |
| `+0x03` | 00 | 0x00 (0) | 0 |
| `+0x04` (w1) | 34 00 00 00 | 0x00000034 (52) | Key |
| `+0x08` (w2) | 0d 00 00 00 | 0x0000000D (13) → sentinel of list 12 | Next on header list 12 |
| `+0x0C` (w3) | 25 00 00 00 | 0x00000025 (37): string id, 7-byte text (redacted) | Set name |
| `+0x10` (w4) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | MIN_BVIA_GAP (kind 0); kind 1: **Unknown.** |
| `+0x14` (w5) | 00 00 00 00 | 0x00000000 (0) | Attribute chain |
| `+0x18` (w6) | 00 00 | 0x0000 (0) | 0 |
| `+0x1A` | 02 00 | 0x0002 (2) | Layer count n |
| `+0x1C` (w7) | 00 00 00 00 | 0x00000000 (0) | layer row 0, index 0: usually 0. **Unknown.** |
| `+0x20` (w8) | 00 00 00 00 | 0x00000000 (0) | layer row 0, index 1: Known values: 0, `0x01000000`. **Unknown.** |
| `+0x24` (w9) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 2: THRUPIN_TO_THRUPIN_SPACING |
| `+0x28` (w10) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 3: THRUPIN_TO_SMDPIN_SPACING |
| `+0x2C` (w11) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 4: THRUPIN_TO_THRUVIA_SPACING |
| `+0x30` (w12) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 5: LINE_TO_THRUPIN_SPACING |
| `+0x34` (w13) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 6: THRUPIN_TO_SHAPE_SPACING |
| `+0x38` (w14) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 7: THRUPIN_TO_BONDPAD_SPACING |
| `+0x3C` (w15) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 8: SMDPIN_TO_SMDPIN_SPACING |
| `+0x40` (w16) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 9: SMDPIN_TO_THRUVIA_SPACING |
| `+0x44` (w17) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 10: LINE_TO_SMDPIN_SPACING |
| `+0x48` (w18) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 11: SHAPE_TO_SMDPIN_SPACING |
| `+0x4C` (w19) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 12: SMDPIN_TO_BONDPAD_SPACING |
| `+0x50` (w20) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 13: THRUVIA_TO_THRUVIA_SPACING |
| `+0x54` (w21) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 14: LINE_TO_THRUVIA_SPACING |
| `+0x58` (w22) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 15: SHAPE_TO_THRUVIA_SPACING |
| `+0x5C` (w23) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 16: BONDPAD_TO_THRUVIA_SPACING |
| `+0x60` (w24) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 17: LINE_TO_LINE_SPACING |
| `+0x64` (w25) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 18: LINE_TO_SHAPE_SPACING |
| `+0x68` (w26) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 19: SHAPE_TO_SHAPE_SPACING |
| `+0x6C` (w27) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 20: BBV_TO_BBV_SPACING |
| `+0x70` (w28) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 21: BBV_TO_THRUPIN_SPACING |
| `+0x74` (w29) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 22: BBV_TO_SMDPIN_SPACING |
| `+0x78` (w30) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 23: BBV_TO_THRUVIA_SPACING |
| `+0x7C` (w31) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 24: BBV_TO_LINE_SPACING |
| `+0x80` (w32) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 25: BBV_TO_SHAPE_SPACING |
| `+0x84` (w33) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 26: BBV_TO_TESTPIN_SPACING |
| `+0x88` (w34) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 27: BBV_TO_TESTVIA_SPACING |
| `+0x8C` (w35) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 28: BONDPAD_TO_BBV_SPACING |
| `+0x90` (w36) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 29: TESTPIN_TO_TESTPIN_SPACING |
| `+0x94` (w37) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 30: TESTPIN_TO_THRUPIN_SPACING |
| `+0x98` (w38) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 31: SMDPIN_TO_TESTPIN_SPACING |
| `+0x9C` (w39) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 32: TESTPIN_TO_THRUVIA_SPACING |
| `+0xA0` (w40) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 33: LINE_TO_TESTPIN_SPACING |
| `+0xA4` (w41) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 34: SHAPE_TO_TESTPIN_SPACING |
| `+0xA8` (w42) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 35: TESTPIN_TO_TESTVIA_SPACING |
| `+0xAC` (w43) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 36: BONDPAD_TO_TESTPIN_SPACING |
| `+0xB0` (w44) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 37: TESTVIA_TO_TESTVIA_SPACING |
| `+0xB4` (w45) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 38: TESTVIA_TO_THRUPIN_SPACING |
| `+0xB8` (w46) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 39: SMDPIN_TO_TESTVIA_SPACING |
| `+0xBC` (w47) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 40: TESTVIA_TO_THRUVIA_SPACING |
| `+0xC0` (w48) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 41: LINE_TO_TESTVIA_SPACING |
| `+0xC4` (w49) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 42: SHAPE_TO_TESTVIA_SPACING |
| `+0xC8` (w50) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 43: BONDPAD_TO_TESTVIA_SPACING |
| `+0xCC` (w51) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 44: HOLE_TO_HOLE_SPACING |
| `+0xD0` (w52) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 45: HOLE_TO_PIN_SPACING |
| `+0xD4` (w53) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 46: HOLE_TO_VIA_SPACING |
| `+0xD8` (w54) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 47: HOLE_TO_LINE_SPACING |
| `+0xDC` (w55) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 48: HOLE_TO_SHAPE_SPACING |
| `+0xE0` (w56) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 49: THV_HOLE_TO_LINE_SPACING |
| `+0xE4` (w57) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 50: THV_HOLE_TO_PIN_SPACING |
| `+0xE8` (w58) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 51: THV_HOLE_TO_VIA_SPACING |
| `+0xEC` (w59) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 52: THV_HOLE_TO_SHAPE_SPACING |
| `+0xF0` (w60) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 53: THV_HOLE_TO_PIN_HOLE_SPACING |
| `+0xF4` (w61) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 54: THV_HOLE_TO_THV_HOLE_SPACING |
| `+0xF8` (w62) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 55: THV_HOLE_TO_BBV_HOLE_SPACING |
| `+0xFC` (w63) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 56: THV_HOLE_TO_MV_HOLE_SPACING |
| `+0x100` (w64) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 57: BBV_HOLE_TO_LINE_SPACING |
| `+0x104` (w65) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 58: BBV_HOLE_TO_PIN_SPACING |
| `+0x108` (w66) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 59: BBV_HOLE_TO_VIA_SPACING |
| `+0x10C` (w67) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 60: BBV_HOLE_TO_SHAPE_SPACING |
| `+0x110` (w68) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 61: BBV_HOLE_TO_PIN_HOLE_SPACING |
| `+0x114` (w69) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 62: BBV_HOLE_TO_BBV_HOLE_SPACING |
| `+0x118` (w70) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 63: BBV_HOLE_TO_MV_HOLE_SPACING |
| `+0x11C` (w71) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 64: MV_HOLE_TO_LINE_SPACING |
| `+0x120` (w72) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 65: MV_HOLE_TO_PIN_SPACING |
| `+0x124` (w73) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 66: MV_HOLE_TO_VIA_SPACING |
| `+0x128` (w74) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 67: MV_HOLE_TO_SHAPE_SPACING |
| `+0x12C` (w75) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 68: MV_HOLE_TO_PIN_HOLE_SPACING |
| `+0x130` (w76) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 69: MV_HOLE_TO_MV_HOLE_SPACING |
| `+0x134` (w77) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 70: PIN_HOLE_TO_LINE_SPACING |
| `+0x138` (w78) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 71: PIN_HOLE_TO_PIN_SPACING |
| `+0x13C` (w79) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 72: PIN_HOLE_TO_VIA_SPACING |
| `+0x140` (w80) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 73: PIN_HOLE_TO_SHAPE_SPACING |
| `+0x144` (w81) | 20 03 00 00 | 0x00000320 (800) = 8.00 mil = 0.2032 mm | layer row 0, index 74: PIN_HOLE_TO_PIN_HOLE_SPACING |
| `+0x148` (w82) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 75: BONDPAD_TO_BONDPAD_SPACING |
| `+0x14C` (w83) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 76: Known values: 0, or the equivalent of 5 mil. **Unknown.** |
| `+0x150` (w84) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 77: BONDPAD_TO_BONDPAD_DIFFP_SPC |
| `+0x154` (w85) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 78: BONDPAD_TO_LINE_SPACING |
| `+0x158` (w86) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 79: BONDPAD_TO_SHAPE_SPACING |
| `+0x15C` (w87) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 80: MVIA_TO_MVIA_SPACING |
| `+0x160` (w88) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 81: MVIA_TO_THRUPIN_SPACING |
| `+0x164` (w89) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 82: MVIA_TO_SMDPIN_SPACING |
| `+0x168` (w90) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 83: MVIA_TO_TESTPIN_SPACING |
| `+0x16C` (w91) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 84: MVIA_TO_THRUVIA_SPACING |
| `+0x170` (w92) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 85: MVIA_TO_BBV_SPACING |
| `+0x174` (w93) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 86: MVIA_TO_TESTVIA_SPACING |
| `+0x178` (w94) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 87: MVIA_TO_LINE_SPACING |
| `+0x17C` (w95) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 88: MVIA_TO_SHAPE_SPACING |
| `+0x180` (w96) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | layer row 0, index 89: BONDPAD_TO_MVIA_SPACING |
| `+0x304` (w193) | `00` × 24 | 0 | Layer-row fields not listed above (row 0 zeros, rows 1 and later) |
| `+0x31C` (w199) | 00 00 00 00 | 0x00000000 (0) | Tail word 0: 0 |
| `+0x320` (w200) | 00 00 00 00 | 0x00000000 (0) | Tail word 1: 0, or `0x01000000` (kind 1) |

n = 2, stride 384: size = 28 + 384·2 + 8 = 804. Only the non-zero fields of layer row 0 are listed (plus indices 0, 1 and 17); row 1 follows at `+0x1C + 384·1`.

## 21.6 `0x21` PARAMETER, subtype `0x0C`

Physical layer configuration: 212 + 180·n bytes (§5b.5, §9.8).

Field tables: §5b.

**A blank g16.01 board**: record of 572 bytes at file offset `0x4338`, one of 5 `0x21` records in that file. Units: mil, divisor 100.

Record of 572 bytes; truncated: first 128 and last 32 bytes shown.

```
+0000: 2100 0c02 3c02 0000 2e00 0000 0200 0000  !...<...........
+0010: 0000 0000 0000 0000 0000 0000 0100 0100  ................
+0020: 1027 0000 0000 0000 0000 0000 0000 0000  .'..............
+0030: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0040: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0050: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0060: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0070: 1027 0000 0000 0000 0000 0000 0000 0000  .'..............
…
+0210:                               0000 0000              ....
+0220: 0000 0000 0000 0000 c409 0000 c409 0000  ................
+0230: 0000 0000 0000 0000 3100 0000            ........1...    
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 21 | 0x21 (33) | Type |
| `+0x01` | 00 | 0x00 (0) | Byte 1: 0 or 2 (§4.2). What 2 means: **Unknown.** |
| `+0x02` | 0c | 0x0C (12) | Subtype |
| `+0x03` | 02 | 0x02 (2) | Revision. **Unconfirmed:** layout revision of the subtype |
| `+0x04` (w1) | 3c 02 00 00 | 0x0000023C (572) | Record length in bytes |
| `+0x08` (w2) | 2e 00 00 00 | 0x0000002E (46) | Key (id) |
| `+0x0C` (w3) | 02 00 00 00 | 0x00000002 (2) | Copper (ETCH) layer count n |
| `+0x10` (w4) | 112 bytes, see the dump | 6 non-zero bytes | Payload bytes not listed above. **Unknown.** |
| `+0x21C` (w135) | 32 bytes, see the dump | 5 non-zero bytes | Payload bytes not listed above. **Unknown.** |

Size = 212 + 180·2 = 572. The 180-byte per-conductor blocks and the rest of the 208-byte header: **Unknown.**

## 21.7 `0x21` PARAMETER, subtype `0x15`

Colour wheel, 7,696 bytes (§9.7, §16.3).

Field tables: §5b.

**A blank g16.01 board**: record of 7696 bytes at file offset `0x1280`, one of 5 `0x21` records in that file. Units: mil, divisor 100.

Record of 7696 bytes; truncated: first 128 and last 32 bytes shown.

```
+0000: 2100 1504 101e 0000 4d00 0000 c000 0000  !.......M.......
+0010: 2000 0000 0800 0000 0000 0000 0000 0000   ...............
+0020: 0100 0000 0000 0000 .... .... .... ....  ........          <redacted 8 bytes>
+0030: .... .... 0100 0000 0100 0000 0100 ff00      ............  <redacted 4 bytes>
+0040: 0000 0000 .... .... .... .... .... ....  ....              <redacted 12 bytes>
+0050: 0200 0000 0200 0000 0100 0000 0000 0000  ................
+0060: .... .... .... ..00 0000 0000 0300 0000         .........  <redacted 7 bytes>
+0070: 0300 0000 0100 6100 5100 4300 .... ....  ......a.Q.C.      <redacted 4 bytes>
…
+1df0: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+1e00: 0000 0000 0000 0000 0000 0000 0000 0000  ................
```

224 further run(s) of printable bytes outside any named text field are redacted as well.

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 21 | 0x21 (33) | Type |
| `+0x01` | 00 | 0x00 (0) | Byte 1: 0 or 2 (§4.2). What 2 means: **Unknown.** |
| `+0x02` | 15 | 0x15 (21) | Subtype |
| `+0x03` | 04 | 0x04 (4) | Revision. **Unconfirmed:** layout revision of the subtype |
| `+0x04` (w1) | 10 1e 00 00 | 0x00001E10 (7696) | Record length in bytes |
| `+0x08` (w2) | 4d 00 00 00 | 0x0000004D (77) | Key (id) |
| `+0x0C` (w3) | c0 00 00 00 | 0x000000C0 (192) | Header word: always 192 (§9.7) |
| `+0x10` (w4) | 20 00 00 00 | 0x00000020 (32) | Header word: 32 |
| `+0x14` (w5) | 08 00 00 00 | 0x00000008 (8) | Header word: 8 |
| `+0x18` (w6) | 00 00 00 00 | 0x00000000 (0) | entry 0: index = the entry number |
| `+0x1C` (w7) | 00 00 00 00 | 0x00000000 (0) | entry 0: index again |
| `+0x20` (w8) | 01 00 | 0x0001 (1) | entry 0: flags: 1 |
| `+0x22` | 00 00 | 0x0000 (0) | entry 0: red (0–255) |
| `+0x24` (w9) | 00 00 | 0x0000 (0) | entry 0: green |
| `+0x26` | 00 00 | 0x0000 (0) | entry 0: blue |
| `+0x28` (w10) | <redacted 12 bytes> | <redacted 12 bytes> | entry 0: name, NUL-padded |
| `+0x34` (w13) | 01 00 00 00 | 0x00000001 (1) | entry 1: index = the entry number |
| `+0x38` (w14) | 01 00 00 00 | 0x00000001 (1) | entry 1: index again |
| `+0x3C` (w15) | 01 00 | 0x0001 (1) | entry 1: flags: 1 |
| `+0x3E` | ff 00 | 0x00FF (255) | entry 1: red (0–255) |
| `+0x40` (w16) | 00 00 | 0x0000 (0) | entry 1: green |
| `+0x42` | 00 00 | 0x0000 (0) | entry 1: blue |
| `+0x44` (w17) | <redacted 12 bytes> | <redacted 12 bytes> | entry 1: name, NUL-padded |
| `+0x50` (w20) | 16 bytes, see the dump | 3 non-zero bytes | Payload bytes not listed above. **Unknown.** |
| `+0x60` (w24) | <redacted 7 bytes> | <redacted 7 bytes> | printable bytes in this field, redacted |
| `+0x67` | 21 bytes, see the dump | 6 non-zero bytes | Payload bytes not listed above. **Unknown.** |
| `+0x7C` (w31) | <redacted 7 bytes> | <redacted 7 bytes> | printable bytes in this field, redacted |
| `+0x1DF0` (w1916) | `00` × 32 | 0 | Payload bytes not listed above. **Unknown.** |

274 entries of 28 bytes from `+0x18` (7,696 = 24 + 274 × 28, §9.7). Entries 0–223 follow the layout above; the content of entries 224–273 is **Unknown.**

## 21.8 `0x21` PARAMETER, subtype `0x3C`

Main design state, 126,188 bytes (§5b.5, §9.7, §16.2). Only the first 128 and last 32 bytes are dumped.

Field tables: §5b.

**A blank g16.01 board**: record of 126188 bytes at file offset `0x4574`, one of 5 `0x21` records in that file. Units: mil, divisor 100.

Record of 126188 bytes; truncated: first 128 and last 32 bytes shown.

```
+0000: 2100 3c02 ecec 0100 1500 0000 0000 0000  !.<.............
+0010: 0000 0000 0000 0000 ffff ffff ffff ffff  ................
+0020: ffff ffff ffff ffff ffff ffff ffff ffff  ................
+0030: 0000 0000 ffff ffff 0000 0000 0000 0000  ................
+0040: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0050: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0060: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0070: 0000 0000 0000 0000 0000 0000 0000 0000  ................
…
+1ecc0:                               1800 0000              ....
+1ecd0: 1800 0000 1800 0000 1800 0000 1800 0000  ................
+1ece0: 1800 0000 1800 0000 1800 0000            ............    
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 21 | 0x21 (33) | Type |
| `+0x01` | 00 | 0x00 (0) | Byte 1: 0 or 2 (§4.2). What 2 means: **Unknown.** |
| `+0x02` | 3c | 0x3C (60) | Subtype |
| `+0x03` | 02 | 0x02 (2) | Revision. **Unconfirmed:** layout revision of the subtype |
| `+0x04` (w1) | ec ec 01 00 | 0x0001ECEC (126188) | Record length in bytes |
| `+0x08` (w2) | 15 00 00 00 | 0x00000015 (21) | Key (id) |
| `+0x0C` (w3) | 00 00 00 00 | 0x00000000 (0) | **Unknown.** (§5b: 0 for w3–w5, `0xFFFFFFFF` for w6–w11, 0 for w12, `0xFFFFFFFF` for w13) |
| `+0x10` (w4) | 00 00 00 00 | 0x00000000 (0) | **Unknown.** (§5b: 0 for w3–w5, `0xFFFFFFFF` for w6–w11, 0 for w12, `0xFFFFFFFF` for w13) |
| `+0x14` (w5) | 00 00 00 00 | 0x00000000 (0) | **Unknown.** (§5b: 0 for w3–w5, `0xFFFFFFFF` for w6–w11, 0 for w12, `0xFFFFFFFF` for w13) |
| `+0x18` (w6) | ff ff ff ff | 0xFFFFFFFF (4294967295) | **Unknown.** (§5b: 0 for w3–w5, `0xFFFFFFFF` for w6–w11, 0 for w12, `0xFFFFFFFF` for w13) |
| `+0x1C` (w7) | ff ff ff ff | 0xFFFFFFFF (4294967295) | **Unknown.** (§5b: 0 for w3–w5, `0xFFFFFFFF` for w6–w11, 0 for w12, `0xFFFFFFFF` for w13) |
| `+0x20` (w8) | ff ff ff ff | 0xFFFFFFFF (4294967295) | **Unknown.** (§5b: 0 for w3–w5, `0xFFFFFFFF` for w6–w11, 0 for w12, `0xFFFFFFFF` for w13) |
| `+0x24` (w9) | ff ff ff ff | 0xFFFFFFFF (4294967295) | **Unknown.** (§5b: 0 for w3–w5, `0xFFFFFFFF` for w6–w11, 0 for w12, `0xFFFFFFFF` for w13) |
| `+0x28` (w10) | ff ff ff ff | 0xFFFFFFFF (4294967295) | **Unknown.** (§5b: 0 for w3–w5, `0xFFFFFFFF` for w6–w11, 0 for w12, `0xFFFFFFFF` for w13) |
| `+0x2C` (w11) | ff ff ff ff | 0xFFFFFFFF (4294967295) | **Unknown.** (§5b: 0 for w3–w5, `0xFFFFFFFF` for w6–w11, 0 for w12, `0xFFFFFFFF` for w13) |
| `+0x30` (w12) | 00 00 00 00 | 0x00000000 (0) | **Unknown.** (§5b: 0 for w3–w5, `0xFFFFFFFF` for w6–w11, 0 for w12, `0xFFFFFFFF` for w13) |
| `+0x34` (w13) | ff ff ff ff | 0xFFFFFFFF (4294967295) | **Unknown.** (§5b: 0 for w3–w5, `0xFFFFFFFF` for w6–w11, 0 for w12, `0xFFFFFFFF` for w13) |
| `+0x38` (w14) | 00 00 00 00 | 0x00000000 (0) | First of 37 words. **Unknown.** |
| `+0x3C` (w15) | `00` × 68 | 0 | Payload bytes not listed above. **Unknown.** |
| `+0xCC` (w51) | 00 00 00 00 | 0x00000000 (0) | Array A (registry) cell (class 0, subclass 0): 0 or 1 |
| `+0x86C` (w539) | 00 00 00 00 | 0x00000000 (0) | Array A cell (class 1, subclass `0xEA`) |
| `+0x7BD4` (w7925) | 18 00 05 00 | 0x00050018 (327704) | Array B plane B1 cell (class 0, subclass 0): low 16 bits colour code, bit 16 flag |
| `+0xF6DC` (w15799) | 18 00 05 00 | 0x00050018 (327704) | Plane B2 cell (class 0, subclass 0) |
| `+0x171E4` (w23673) | 18 00 05 00 | 0x00050018 (327704) | Plane B3 cell (class 0, subclass 0) |
| `+0x1ECCC` (w31539) | 32 bytes, see the dump | 8 non-zero bytes | Payload bytes not listed above. **Unknown.** |

Cell index = class·254 + subclass, u32 per cell; array A at `+0xCC` (31 × 254), array B at `+0x7BD4` (three planes of 31 × 254, §9.7). The payload is not reproduced beyond the cells listed.

## 21.9 `0x2A` SUBCLASS TABLE

Entries start at `+0x08` from g14.09 and at `+0x04` in g14.04 (§5b.13, §9.6). The key is the last word.

Field tables: §5b, §9.6.

**A blank g16.01 board**: record of 36 bytes at file offset `0x2B560`, one of 2 `0x2A` records in that file. Units: mil, divisor 100.

```
+0000: 2a00 0200 0000 0000 1d00 0000 0080 0800  *...............
+0010: 0000 0000 1e00 0000 0080 1000 0000 0000  ................
+0020: 2f00 0000                                /...            
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 2a | 0x2A (42) | Type |
| `+0x01` | 00 | 0x00 (0) | Byte 1: 0 or 2 (§4.2). What 2 means: **Unknown.** |
| `+0x02` | 02 00 | 0x0002 (2) | Entry count n |
| `+0x04` (w1) | 00 00 00 00 | 0x00000000 (0) | Usually 0, else a small integer. **Unknown.** |
| `+0x08` (w2) | 1d 00 00 00 | 0x0000001D (29): string id, 3-byte text (redacted) | entry 0: subclass name |
| `+0x0C` (w3) | 00 80 08 00 | 0x00088000 (557056) | entry 0: conductor flags: signal, first (TOP) |
| `+0x10` (w4) | 00 00 00 00 | 0x00000000 (0) | entry 0: third word (0 on the ETCH list) |
| `+0x14` (w5) | 1e 00 00 00 | 0x0000001E (30): string id, 6-byte text (redacted) | entry 1: subclass name |
| `+0x18` (w6) | 00 80 10 00 | 0x00108000 (1081344) | entry 1: conductor flags: signal, last (BOTTOM) |
| `+0x1C` (w7) | 00 00 00 00 | 0x00000000 (0) | entry 1: third word (0 on the ETCH list) |
| `+0x20` (w8) | 2f 00 00 00 | 0x0000002F (47) | Key (last word) |

n = 2: size = 12 + 12·2 = 36.

## 21.10 `0x35` ECL

124 bytes in every family (§5b.24). The three file names and the version text are redacted.

Field tables: §5b.

**A blank g16.01 board**: record of 124 bytes at file offset `0x32D40`, one of 1 `0x35` records in that file. Units: mil, divisor 100.

```
+0000: 3500 0100 1300 0000 ffff ff7f .... ....  5...........      <redacted 4 bytes>
+0010..+001f: <redacted 16 bytes>
+0020: 0101 0101 0000 0000 0000 0000 0000 0000  ................
+0030: 0000 0000 0000 0000 .... .... .... ....  ........          <redacted 8 bytes>
+0040..+005f: <redacted 32 bytes>
+0060: ff7f ff7f .... .... 0000 0000 ffff ff7f  ....    ........  <redacted 4 bytes>
+0070: ff7f ff7f ffff ff7f 4a00 0000            ........J...    
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 35 | 0x35 (53) | Type |
| `+0x01` | 00 | 0x00 (0) | Byte 1: 0 or 2 (§4.2). What 2 means: **Unknown.** |
| `+0x02` | 01 | 0x01 (1) | 1 |
| `+0x03` | 00 | 0x00 (0) | 0 |
| `+0x04` (w1) | 13 00 00 00 | 0x00000013 (19) → sentinel of list 18 | Sentinel word of list 18 (the list's `next`) |
| `+0x08` (w2) | ff ff ff 7f | 0x7FFFFFFF (2147483647) | Often `0x7FFFFFFF`. **Unknown.** |
| `+0x0C` (w3) | <redacted 20 bytes> | <redacted 20 bytes> | File name 1 (ASCII) |
| `+0x20` (w8) | 01 01 01 01 | 0x01010101 (16843009) | `0x01010101`. **Unknown.** |
| `+0x24` (w9) | `00` × 20 | 0 | 0 |
| `+0x38` (w14) | <redacted 20 bytes> | <redacted 20 bytes> | File name 2 (ASCII) |
| `+0x4C` (w19) | <redacted 20 bytes> | <redacted 20 bytes> | File name 3 (ASCII) |
| `+0x60` (w24) | ff 7f ff 7f | 0x7FFF7FFF (2147450879) | `0x7FFF7FFF`. **Unknown.** |
| `+0x64` (w25) | <redacted 4 bytes> | <redacted 4 bytes> | ASCII version text |
| `+0x68` (w26) | 00 00 00 00 | 0x00000000 (0) | 0 |
| `+0x6C` (w27) | ff ff ff 7f | 0x7FFFFFFF (2147483647) | Equal to `+0x08`. **Unknown.** |
| `+0x70` (w28) | ff 7f ff 7f | 0x7FFF7FFF (2147450879) | `0x7FFF7FFF`. **Unknown.** |
| `+0x74` (w29) | ff ff ff 7f | 0x7FFFFFFF (2147483647) | Equal to `+0x08`. **Unknown.** |
| `+0x78` (w30) | 4a 00 00 00 | 0x0000004A (74) | Key (equals the head of header list 18) |

## 21.11 `0x36` DATABASE TABLE, discriminator `0x06` (analysis modes)

8-byte rows from g14.04 (§5b.25, §22). In g14.04 the table header is 4 bytes shorter and the rows start at `+0x20`.

Field tables: §5b.

**A blank g16.01 board**: record of 11180 bytes at file offset `0x2F760`, one of 5 `0x36` records in that file. Units: mil, divisor 100.

Record of 11180 bytes; truncated: first 128 and last 32 bytes shown.

```
+0000: 3600 0600 3300 0000 3000 0000 0000 0000  6...3...0.......
+0010: 7105 0000 4105 0000 4005 0000 0000 0000  q...A...@.......
+0020: 0000 0000 0000 1101 0000 0000 0100 1101  ................
+0030: 0000 0000 0200 1101 0000 0000 2f01 1101  ............/...
+0040: 0000 0000 0300 1101 0000 0000 0400 1101  ................
+0050: 0000 0000 0500 1101 0000 0000 0600 1101  ................
+0060: 0000 0000 0700 1101 0000 0000 0800 1100  ................
+0070: 0000 0000 0900 1100 0000 0000 0a00 1101  ................
…
+2b80:                               0000 0000              ....
+2b90: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+2ba0: 0000 0000 0000 0000 0000 0000            ............    
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 36 | 0x36 (54) | Type |
| `+0x01` | 00 | 0x00 (0) | Byte 1: 0 or 2 (§4.2). What 2 means: **Unknown.** |
| `+0x02` | 06 00 | 0x0006 (6) | Discriminator `0x06`: analysis modes |
| `+0x04` (w1) | 33 00 00 00 | 0x00000033 (51) | Key |
| `+0x08` (w2) | 30 00 00 00 | 0x00000030 (48) → `0x36` | Next table on list 19; the last names the sentinel |
| `+0x0C` (w3) | 00 00 00 00 | 0x00000000 (0) | 0. **Unknown.** |
| `+0x10` (w4) | 71 05 00 00 | 0x00000571 (1393) | Capacity (rows allocated) |
| `+0x14` (w5) | 41 05 00 00 | 0x00000541 (1345) | Rows in use |
| `+0x18` (w6) | 40 05 00 00 | 0x00000540 (1344) | Highest row index |
| `+0x1C` (w7) | 00 00 00 00 | 0x00000000 (0) | 0. **Unknown.** |
| `+0x20` (w8) | 00 00 00 00 | 0x00000000 (0) | 0. **Unknown.** |
| `+0x24` (w9) | 00 00 | 0x0000 (0) | row 0: mode code (§22.3) |
| `+0x26` | 11 | 0x11 (17) | row 0: `0x11` |
| `+0x27` | 01 | 0x01 (1) | row 0: mode (0 off, 1 on, 2 batch) |
| `+0x28` (w10) | 00 00 00 00 | 0x00000000 (0) | row 0: 0 |
| `+0x2C` (w11) | 01 00 | 0x0001 (1) | row 1: mode code (§22.3) |
| `+0x2E` | 11 | 0x11 (17) | row 1: `0x11` |
| `+0x2F` | 01 | 0x01 (1) | row 1: mode (0 off, 1 on, 2 batch) |
| `+0x30` (w12) | 00 00 00 00 | 0x00000000 (0) | row 1: 0 |
| `+0x34` (w13) | 02 00 | 0x0002 (2) | row 2: mode code (§22.3) |
| `+0x36` | 11 | 0x11 (17) | row 2: `0x11` |
| `+0x37` | 01 | 0x01 (1) | row 2: mode (0 off, 1 on, 2 batch) |
| `+0x38` (w14) | 00 00 00 00 | 0x00000000 (0) | row 2: 0 |
| `+0x3C` (w15) | 2f 01 | 0x012F (303) | row 3: mode code (§22.3) |
| `+0x3E` | 11 | 0x11 (17) | row 3: `0x11` |
| `+0x3F` | 01 | 0x01 (1) | row 3: mode (0 off, 1 on, 2 batch) |
| `+0x40` (w16) | 00 00 00 00 | 0x00000000 (0) | row 3: 0 |
| `+0x44` (w17) | 60 bytes, see the dump | 22 non-zero bytes | Rows or row bytes not listed above |
| `+0x2B8C` (w2787) | `00` × 32 | 0 | Rows or row bytes not listed above |

Capacity 1393 × 8-byte rows from `+0x24`: size = 0x24 + 1393·8 = 11180.

## 21.12 `0x36` DATABASE TABLE, discriminator `0x08` (text blocks (fonts))

64-byte rows in g14.04 and g16.01, 68 in g14.09–g15.00 (§5b.25, §7.7).

Field tables: §5b.

**A blank g16.01 board**: record of 1060 bytes at file offset `0x328D8`, one of 5 `0x36` records in that file. Units: mil, divisor 100.

Record of 1060 bytes; truncated: first 128 and last 32 bytes shown.

```
+0000: 3600 0800 4800 0000 4700 0000 0000 0000  6...H...G.......
+0010: 1000 0000 1000 0000 0f00 0000 0000 0000  ................
+0020: 0000 0000 0000 0000 0000 0000 c409 0000  ................
+0030: 4006 0000 5802 0000 1c0c 0000 0000 0000  @...X...........
+0040: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0050: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0060: 0000 0000 0000 0000 0000 0000 1c0c 0000  ................
+0070: fc08 0000 2003 0000 3c0f 0000 0000 0000  .... ...<.......
…
+0400:           0000 0000 0000 0000 0000 0000      ............
+0410: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0420: 0000 0000                                ....            
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 36 | 0x36 (54) | Type |
| `+0x01` | 00 | 0x00 (0) | Byte 1: 0 or 2 (§4.2). What 2 means: **Unknown.** |
| `+0x02` | 08 00 | 0x0008 (8) | Discriminator `0x08`: text blocks (fonts) |
| `+0x04` (w1) | 48 00 00 00 | 0x00000048 (72) | Key |
| `+0x08` (w2) | 47 00 00 00 | 0x00000047 (71) → `0x36` | Next table on list 19; the last names the sentinel |
| `+0x0C` (w3) | 00 00 00 00 | 0x00000000 (0) | 0. **Unknown.** |
| `+0x10` (w4) | 10 00 00 00 | 0x00000010 (16) | Capacity (rows allocated) |
| `+0x14` (w5) | 10 00 00 00 | 0x00000010 (16) | Rows in use |
| `+0x18` (w6) | 0f 00 00 00 | 0x0000000F (15) | Highest row index |
| `+0x1C` (w7) | 00 00 00 00 | 0x00000000 (0) | 0. **Unknown.** |
| `+0x20` (w8) | 00 00 00 00 | 0x00000000 (0) | 0. **Unknown.** |
| `+0x24` (w9) | 00 00 00 00 | 0x00000000 (0) | row 0: **Unknown.** |
| `+0x28` (w10) | 00 00 00 00 | 0x00000000 (0) | row 0: 0 |
| `+0x2C` (w11) | c4 09 00 00 | 0x000009C4 (2500) = 25.00 mil = 0.6350 mm | row 0: character height |
| `+0x30` (w12) | 40 06 00 00 | 0x00000640 (1600) = 16.00 mil = 0.4064 mm | row 0: character width |
| `+0x34` (w13) | 58 02 00 00 | 0x00000258 (600) = 6.00 mil = 0.1524 mm | row 0: character spacing |
| `+0x38` (w14) | 1c 0c 00 00 | 0x00000C1C (3100) = 31.00 mil = 0.7874 mm | row 0: **Unconfirmed:** line spacing |
| `+0x3C` (w15) | 00 00 00 00 | 0x00000000 (0) | row 0: 0 |
| `+0x40` (w16) | 00 00 00 00 | 0 | row 0: photoplot (stroke) width |
| `+0x44` (w17) | `00` × 32 | empty (all zero) | row 0: optional name |
| `+0x64` (w25) | 28 bytes, see the dump | 8 non-zero bytes | Rows or row bytes not listed above |
| `+0x404` (w257) | `00` × 32 | 0 | Rows or row bytes not listed above |

Capacity 16 × 64-byte rows from `+0x24`: size = 0x24 + 16·64 = 1060.

## 21.13 `0x36` DATABASE TABLE, discriminator `0x0B` (layer colour and visibility)

31 rows of 1,016 bytes: one u32 per (class, subclass) (§9.7, §16.3).

Field tables: §5b.

**A blank g16.01 board**: record of 31532 bytes at file offset `0x23A34`, one of 5 `0x36` records in that file. Units: mil, divisor 100.

Record of 31532 bytes; truncated: first 128 and last 32 bytes shown.

```
+0000: 3600 0b00 2d00 0000 1400 0000 0000 0000  6...-...........
+0010: 1f00 0000 1f00 0000 1e00 0000 0000 0000  ................
+0020: 0000 0000 1800 0500 1800 0500 1800 0500  ................
+0030: 1800 0500 1800 0500 1800 0500 1800 0500  ................
+0040: 1800 0500 1800 0500 1800 0500 1800 0500  ................
+0050: 1800 0500 1800 0500 1800 0500 1800 0500  ................
+0060: 1800 0500 1800 0500 1800 0500 1800 0500  ................
+0070: 1800 0500 1800 0500 1800 0500 1800 0500  ................
…
+7b00:                               1800 0000              ....
+7b10: 1800 0000 1800 0000 1800 0000 1800 0000  ................
+7b20: 1800 0000 1800 0000 1800 0000            ............    
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 36 | 0x36 (54) | Type |
| `+0x01` | 00 | 0x00 (0) | Byte 1: 0 or 2 (§4.2). What 2 means: **Unknown.** |
| `+0x02` | 0b 00 | 0x000B (11) | Discriminator `0x0B`: layer colour and visibility |
| `+0x04` (w1) | 2d 00 00 00 | 0x0000002D (45) | Key |
| `+0x08` (w2) | 14 00 00 00 | 0x00000014 (20) → sentinel of list 19 | Next table on list 19; the last names the sentinel |
| `+0x0C` (w3) | 00 00 00 00 | 0x00000000 (0) | 0. **Unknown.** |
| `+0x10` (w4) | 1f 00 00 00 | 0x0000001F (31) | Capacity (rows allocated) |
| `+0x14` (w5) | 1f 00 00 00 | 0x0000001F (31) | Rows in use |
| `+0x18` (w6) | 1e 00 00 00 | 0x0000001E (30) | Highest row index |
| `+0x1C` (w7) | 00 00 00 00 | 0x00000000 (0) | 0. **Unknown.** |
| `+0x20` (w8) | 00 00 00 00 | 0x00000000 (0) | 0. **Unknown.** |
| `+0x24` (w9) | 18 00 05 00 | 0x00050018 (327704) | cell (class 0, subclass `0x00`): bits 0–14 palette slot, bit 16 visible, bit 18 **Unconfirmed:** pair defined |
| `+0x28` (w10) | 88 bytes, see the dump | 44 non-zero bytes | Rows or row bytes not listed above |
| `+0x7C4` (w497) | 18 00 07 00 | 0x00070018 (458776) | cell (class 1, subclass `0xEA`): bits 0–14 palette slot, bit 16 visible, bit 18 **Unconfirmed:** pair defined |
| `+0x17F4` (w1533) | 39 00 07 00 | 0x00070039 (458809) | cell (class 6, subclass `0x00`): bits 0–14 palette slot, bit 16 visible, bit 18 **Unconfirmed:** pair defined |
| `+0x7B0C` (w7875) | 32 bytes, see the dump | 8 non-zero bytes | Rows or row bytes not listed above |

Capacity 31 × 1016-byte rows from `+0x24`: size = 0x24 + 31·1016 = 31532.
Cells are u32, index class·254 + subclass; only a few cells are listed.

## 21.14 `0x36` DATABASE TABLE, discriminator `0x10` (cross-section (stack-up))

108-byte rows up to g14.14, 112 from g15.00 (§5b.25, §9.8).

Field tables: §5b.

**A blank g16.01 board**: record of 16836 bytes at file offset `0x2B584`, one of 5 `0x36` records in that file. Units: mil, divisor 100.

Record of 16836 bytes; truncated: first 128 and last 32 bytes shown.

```
+0000: 3600 1000 3000 0000 2d00 0000 0000 0000  6...0...-.......
+0010: 9600 0000 0500 0000 0400 0000 0000 0000  ................
+0020: 0000 0000 2700 0000 ff00 0000 0000 0000  ....'...........
+0030: 0100 0000 0000 0000 0000 0000 0000 0000  ................
+0040: 0000 0000 0000 0000 0000 0000 1f00 0000  ................
+0050: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0060: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+0070: 0000 0000 0000 0000 0000 0000 0000 f03f  ...............?
…
+41a0:           0000 0000 0000 0000 0000 0000      ............
+41b0: 0000 0000 0000 0000 0000 0000 0000 0000  ................
+41c0: 0000 0000                                ....            
```

| Offset | Raw bytes | Value | Field and meaning |
| --- | --- | --- | --- |
| `+0x00` (w0) | 36 | 0x36 (54) | Type |
| `+0x01` | 00 | 0x00 (0) | Byte 1: 0 or 2 (§4.2). What 2 means: **Unknown.** |
| `+0x02` | 10 00 | 0x0010 (16) | Discriminator `0x10`: cross-section (stack-up) |
| `+0x04` (w1) | 30 00 00 00 | 0x00000030 (48) | Key |
| `+0x08` (w2) | 2d 00 00 00 | 0x0000002D (45) → `0x36` | Next table on list 19; the last names the sentinel |
| `+0x0C` (w3) | 00 00 00 00 | 0x00000000 (0) | 0. **Unknown.** |
| `+0x10` (w4) | 96 00 00 00 | 0x00000096 (150) | Capacity (rows allocated) |
| `+0x14` (w5) | 05 00 00 00 | 0x00000005 (5) | Rows in use |
| `+0x18` (w6) | 04 00 00 00 | 0x00000004 (4) | Highest row index |
| `+0x1C` (w7) | 00 00 00 00 | 0x00000000 (0) | 0. **Unknown.** |
| `+0x20` (w8) | 00 00 00 00 | 0x00000000 (0) | 0. **Unknown.** |
| `+0x24` (w9) | 92 bytes, see the dump | 6 non-zero bytes | Rows or row bytes not listed above |
| `+0x94` (w37) | 28 00 00 00 | 0x00000028 (40) | row 1: row key (never a record key) |
| `+0x98` (w38) | 00 | 0x00 (0) | row 1: conductor index (ETCH subclass), 255 on non-conductors |
| `+0x99` | 01 | 0x01 (1) | row 1: row kind: 0 AIR, 1 conductor, 2 dielectric, 3 plane, 5 other named layer |
| `+0x9A` | 01 00 | 0x0001 (1) | row 1: small integer, often equal to the position. **Unknown.** |
| `+0x9C` (w39) | 01 00 00 00 | 0x00000001 (1) | row 1: position (0 = top AIR) |
| `+0xA0` (w40) | 01 00 00 00 | 0x00000001 (1) | row 1: stack-up membership mask |
| `+0xA4` (w41) | 90 5f 01 00 | 0x00015F90 (90000) = 90° | row 1: etch angle |
| `+0xA8` (w42) | 00 00 00 00 | 0x00000000 (0) | row 1: shield word, 1 on planes |
| `+0xAC` (w43) | 01 00 00 00 | 0x00000001 (1) | row 1: layer function code |
| `+0xB0` (w44) | 00 00 00 00 | 0x00000000 (0) | row 1: **Unknown.** |
| `+0xB4` (w45) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | row 1: default trace width |
| `+0xB8` (w46) | f4 01 00 00 | 0x000001F4 (500) = 5.00 mil = 0.1270 mm | row 1: default differential-pair gap |
| `+0xBC` (w47) | 20 00 00 00 | 0x00000020 (32): string id, 6-byte text (redacted) | row 1: material name |
| `+0xC0` (w48) | 00 00 00 00 | 0 | row 1: layer name (0 on conductors) |
| `+0xC4` (w49) | `00` × 16 | 0 | row 1: **Unknown.** |
| `+0xD4` (w53) | e9 f5 ff 3e b4 40 a2 a6 | 3.048e-05 | row 1: thickness, metres |
| `+0xDC` (w55) | 00 00 00 00 00 00 00 00 | 0 | row 1: **Unknown.** |
| `+0xE4` (w57) | 00 00 00 00 00 00 00 00 | 0 | row 1: **Unknown.** |
| `+0xEC` (w59) | 00 00 f0 3f 00 00 00 00 | 1 | row 1: relative permittivity |
| `+0xF4` (w61) | 00 00 00 00 00 00 00 00 | 0 | row 1: loss tangent |
| `+0xFC` (w63) | 64 6b 8c 41 00 00 00 00 | 5.96e+07 | row 1: conductivity, S/m |
| `+0x41A4` (w4201) | `00` × 32 | 0 | Rows or row bytes not listed above |

Capacity 150 × 112-byte rows from `+0x24`: size = 0x24 + 150·112 = 16836.

## 21.15 Types without an example

These record types, `0x21` subtypes and `0x36` discriminators have no dump in this section. Their layouts are in the sections listed.

| Type | Allegro name | Section |
| --- | --- | --- |
| `0x01` | ARC SEGMENT | §5a.4 |
| `0x02` | OBSTACLE HOLE | §5a.5 |
| `0x04` | BRANCH | §5a.7 |
| `0x05` | CONNECT LINE | §5a.8 |
| `0x06` | COMPONENT DEFINITION | §5a.9 |
| `0x07` | COMPONENT INSTANCE | §5a.10 |
| `0x08` | COMPONENT PIN DEFINITION | §5a.11 |
| `0x09` | CONNECTION | §5a.12 |
| `0x0A` | DRC ERROR | §5a.13 |
| `0x0B` | EXTERNAL REFERENCE | §5a.14 |
| `0x0C` | FIGURE | §5a.15 |
| `0x0D` | SYMFIX PIN | §5a.16 |
| `0x0E` | FILLED RECTANGLE | §5a.17 |
| `0x0F` | FUNCTION DEFINITION | §5a.18 |
| `0x10` | FUNCTION INSTANCE | §5a.19 |
| `0x11` | FUNCTION PIN DEFINITION | §5a.20 |
| `0x12` | FUNCTION PIN INSTANCE | §5a.21 |
| `0x13` | CLASS-CLASS ENTRY | §5a.22 |
| `0x14` | LINE | §5a.23 |
| `0x15`, `0x16`, `0x17` | HORIZONTAL, ODD-ANGLE, VERTICAL LINE SEGMENT | §5a.24 |
| `0x18`, `0x19`, `0x1A` | MEMORY HOLE, MEMORY SHORT HOLE, CROSSTALK RELATION | §5a.25 |
| `0x1B` | NET | §5a.26 |
| `0x1C` | PAD STACK | §5a.27 |
| `0x1E` | NET ELECTRICAL CONSTRAINTS | §5a.29 |
| `0x20` | PATCH SET | §5b.4 |
| `0x21` | PARAMETER, subtypes other than `0x0C`, `0x15`, `0x3C` | §5b.5 |
| `0x22`, `0x25`, `0x3D` | RATSNEST TPOINT, ROOT, CROSS SECTION | §5b.6 |
| `0x23` | RATSNEST | §5b.7 |
| `0x24` | RECTANGLE | §5b.8 |
| `0x26` | RELATION | §5b.9 |
| `0x27` | SECTOR TABLE | §5b.10 |
| `0x28` | SHAPE | §5b.11 |
| `0x29` | STAND-ALONE PIN | §5b.12 |
| `0x2B` | SYMBOL DEFINITION | §5b.14 |
| `0x2C` | GROUP | §5b.15 |
| `0x2D` | SYMBOL | §5b.16 |
| `0x2E` | T | §5b.17 |
| `0x2F` | PADSTACK REFERENCE | §5b.18 |
| `0x30` | TEXT | §5b.19 |
| `0x31` | TEXT LINE | §5b.20 |
| `0x32` | SYMBOL PIN | §5b.21 |
| `0x33` | VIA | §5b.22 |
| `0x34` | VOID | §5b.23 |
| `0x36` | DATABASE TABLE, discriminators `0x02`, `0x03`, `0x05`, `0x0C`, `0x0D`, `0x0F`, `0x11`, `0x12` | §5b.25 |
| `0x37` | DATABASE LIST | §5b.26 |
| `0x38` | ARTWORK FILM | §5b.27 |
| `0x39` | ARTWORK BLOCK | §5b.28 |
| `0x3A` | ARTWORK CLASS | §5b.29 |
| `0x3B` | DATABASE ATTACHMENT | §5b.30, §4.7 |
| `0x3C` | DATABASE FIXED LIST | §5b.31 |
| `0x3E` | (no Cadence name known) | §5b.32 |

---

# 22. DRC analysis modes

Allegro stores the on/off state of every DRC check (the analysis modes of Constraint Manager) in one `0x36` DATABASE TABLE with discriminator `0x06` (§5b). A board file carries exactly one such table.

## 22.1 Table record

| Offset | Type | Field |
| --- | --- | --- |
| `+0x00` (w0) | u8 | type `0x36` |
| `+0x02` | u16 | discriminator `0x0006` |
| `+0x04` (w1) | u32 | key |
| `+0x08` (w2) | u32 | next on header list 19 |
| `+0x10` (w4) | u32 | capacity: item slots allocated; sizes the record |
| `+0x14` (w5) | u32 | items in use |
| `+0x18` (w6) | u32 | items in use − 1 |
| `+0x20` (w8) | 8 × capacity | items, g14.04 |
| `+0x24` (w9) | 8 × capacity | items, g14.09–g16.01 |

Record length = `0x20` (g14.04) or `0x24` (g14.09–g16.01) + 8 × capacity. Slots after the used items are zero. † Before g14.04 each item is 208 bytes; its layout is unknown.

† Not verified against real files.

## 22.2 Item (8 bytes)

| Item offset | Type | Field | Values |
| --- | --- | --- | --- |
| `+0x00` | u16 | mode code (§22.3) | |
| `+0x02` | u8 | **Unknown.** | Known values: `0x11` (almost always), `0x12`, `0x22`, `0x21`, `0x00` (on code `0x0000` only). Codes with `0x12`, `0x21` or `0x22` are all outside §22.3. Meaning unknown. |
| `+0x03` | u8 | mode: 0 = off, 1 = on, 2 = batch | |
| `+0x04` | u32 | reserved | always 0 |

- A table usually lists each code once; one code may be listed twice.
- Some checks are stored under two or three codes (rows with several codes in §22.3). All codes of such a check are present and carry the same mode.
- Mode codes are not property codes. The two numbering spaces overlap: `0x0049` is `BONDPAD_TO_LINE_SPACING` here and `PROPAGATION_DELAY` as a property (§14.7).

## 22.3 Mode codes

Known mode codes with their Constraint Manager names. A table may omit some of them.

| Code(s) | Name |
| --- | --- |
| `0x0317` | `ADJACENT_LAYER_METAL_SPACING` |
| `0x03DA` | `ADRC_OBJECT_EXPOSURE_CAVITY` |
| `0x0261` | `ALLOW_ON_ETCH_SUBCLASS` |
| `0x001D` | `BBV_TO_BBV_SPACING` |
| `0x0021` | `BBV_TO_LINE_SPACING` |
| `0x0023` | `BBV_TO_SHAPE_SPACING` |
| `0x001F` | `BBV_TO_SMDPIN_SPACING` |
| `0x0027` | `BBV_TO_TESTPIN_SPACING` |
| `0x0028` | `BBV_TO_TESTVIA_SPACING` |
| `0x001E` | `BBV_TO_THRUPIN_SPACING` |
| `0x0020` | `BBV_TO_THRUVIA_SPACING` |
| `0x004E` | `BONDPAD_TO_BBV_SPACING` |
| `0x006C` | `BONDPAD_TO_BONDPAD_DIFFP_SPC` |
| `0x0048` | `BONDPAD_TO_BONDPAD_SPACING` |
| `0x0049` | `BONDPAD_TO_LINE_SPACING` |
| `0x00B3` | `BONDPAD_TO_MVIA_SPACING` |
| `0x004A` | `BONDPAD_TO_SHAPE_SPACING` |
| `0x004F` | `BONDPAD_TO_TESTPIN_SPACING` |
| `0x0050` | `BONDPAD_TO_TESTVIA_SPACING` |
| `0x0047` | `BONDPAD_TO_THRUVIA_SPACING` |
| `0x09C8` | `DFA_CAVITY_TO_ONL` |
| `0x0A08` | `DFA_COMPBODY_FINGER_CONN` |
| `0x0A10` | `DFA_COMPPIN_COMPPIN_DIS` |
| `0x0A11` | `DFA_COMPPIN_COMPPIN_IO` |
| `0x0B69` | `DFA_COMP_COMP_RATIO` |
| `0x0A13` | `DFA_COMP_PIN_COMPBODYOTHER` |
| `0x0A07` | `DFA_COMP_SMDPIN_COMPBODY` |
| `0x0A06` | `DFA_COMP_THPIN_COMPBODY` |
| `0x0A4F` | `DFA_COMP_TO_COMP_HGT` |
| `0x09C5` | `DFA_COMP_TO_CO_OLN` |
| `0x0A14` | `DFA_COMP_TO_HOLE` |
| `0x0A0C` | `DFA_COMP_TO_MECHOLE` |
| `0x0A0A` | `DFA_COMP_TO_MNTHOLE` |
| `0x09C4` | `DFA_COMP_TO_OLN` |
| `0x0A15` | `DFA_COMP_TO_SLT_HOLE` |
| `0x0A0B` | `DFA_COMP_TO_TOOLING_HOLE` |
| `0x09C7` | `DFA_HIGHPNCOMP_TO_OLN` |
| `0x0A6A` | `DFA_HOLEDIA_TO_MAXPRESSFITPIN` |
| `0x0A67` | `DFA_HOLEDIA_TO_MINPRESSFITPIN` |
| `0x0A69` | `DFA_HOLE_DIA_TO_MAX_NPL_THPIN` |
| `0x0A68` | `DFA_HOLE_DIA_TO_MAX_PL_THPIN` |
| `0x0A66` | `DFA_HOLE_DIA_TO_MIN_NPL_THPIN` |
| `0x0A65` | `DFA_HOLE_DIA_TO_MIN_PL_THPIN` |
| `0x0AE4` | `DFA_HOLE_TO_CAVITY` |
| `0x0A0E` | `DFA_LVIA_UNDER_COM` |
| `0x0B6A` | `DFA_MAX_COMP_HT` |
| `0x0A62` | `DFA_MAX_SMDPINEXT_SAME_COMP` |
| `0x0A64` | `DFA_MAX_SMDPININT_SAME_COMP` |
| `0x0B2A` | `DFA_MIN_COMPFID_CNT` |
| `0x0B2B` | `DFA_MIN_COMPFID_SIZE` |
| `0x0A17` | `DFA_MIN_COMPFID_TO_COMP` |
| `0x0A18` | `DFA_MIN_COMPFID_TO_COPPER` |
| `0x0B26` | `DFA_MIN_GLBFID_CNT` |
| `0x0B27` | `DFA_MIN_GLBFID_SIZE` |
| `0x0B28` | `DFA_MIN_GLBFID_TO_COMP` |
| `0x0B29` | `DFA_MIN_GLBFID_TO_COPPER` |
| `0x0A61` | `DFA_MIN_SMDPINEXT_SAME_COMP` |
| `0x0A63` | `DFA_MIN_SMDPININT_SAME_COMP` |
| `0x0AA3` | `DFA_PASTEMASK_MISSING_SMD` |
| `0x0A12` | `DFA_PASTEMSK_TO_PASTEMSK` |
| `0x0AA0` | `DFA_PASTEM_RATIO_SMD` |
| `0x0AA4` | `DFA_PASTMASK_MISSING_SMASK` |
| `0x0AA6` | `DFA_PASTMASK_ON_TSTPNT` |
| `0x09CA` | `DFA_PASTMASK_TO_CUTOUT` |
| `0x09C9` | `DFA_PASTMASK_TO_OLN` |
| `0x0A1A` | `DFA_PASTMASK_TO_OTHRMSK` |
| `0x0A16` | `DFA_PASTMASK_TO_VIA` |
| `0x0A4E` | `DFA_PKG_TO_PKG_SPACING` |
| `0x0AA5` | `DFA_PMSK_SMSK_OPENING_RAT` |
| `0x0A5C` | `DFA_SMDPIN_PASTEMASK_TO_PAD` |
| `0x0A6D` | `DFA_SMD_BALLDIATOMAXMASKPADDIA` |
| `0x0A6C` | `DFA_SMD_BALLDIA_TO_MAX_PAD_DIA` |
| `0x0A6B` | `DFA_SMD_BALLDIA_TO_MIN_PADDIA` |
| `0x0A73` | `DFA_SMD_MAX_SIDE` |
| `0x0A72` | `DFA_SMD_MAX_SIZE_HEEL` |
| `0x0A71` | `DFA_SMD_MAX_SIZE_TOE` |
| `0x0A70` | `DFA_SMD_MIN_SIDE` |
| `0x0A6F` | `DFA_SMD_MIN_SIZE_HEEL` |
| `0x0A6E` | `DFA_SMD_MIN_SIZE_TOE` |
| `0x0A5A` | `DFA_THPIN_UNDERCMP_EMB` |
| `0x0A59` | `DFA_THPIN_UNDERCMP_OS` |
| `0x09C6` | `DFA_TLLCOMP_TO_CON_ONL` |
| `0x0A19` | `DFA_TOMBSTONE_DISCRETE` |
| `0x0A0D` | `DFA_TRC_UNDER_COMP` |
| `0x0A0F` | `DFA_VIA_UNDER_COM` |
| `0x0B6B` | `DFA_WS_COMP_ORIENT` |
| `0x0B6C` | `DFA_WS_PIN_TO_BKPIN` |
| `0x057D` | `DFFHLS_MICROVIA_ASPECT_RATIO` |
| `0x057A` | `DFFHLS_PTH_ASPECT_RATIO` |
| `0x057B` | `DFFHLS_SKIP_VIA` |
| `0x0579` | `DFFHLS_VIA_ASPECT_RATIO` |
| `0x04F4` | `DFF_AR_BBVIAHL_TOPD` |
| `0x04F5` | `DFF_AR_BBVIAHL_TO_ANTIPD` |
| `0x04F3` | `DFF_AR_BBVIAHL_TO_MSK` |
| `0x04F6` | `DFF_AR_BBVIAHL_TO_THRML` |
| `0x054E` | `DFF_AR_BBVIAPD_MSNGMSK` |
| `0x04F2` | `DFF_AR_BBVIAPD_TO_MSK` |
| `0x054C` | `DFF_AR_BBVIAPD_TO_THRML` |
| `0x0541` | `DFF_AR_FDCL_MISSING_MSK` |
| `0x0543` | `DFF_AR_FDCL_TO_ANTIPD` |
| `0x0542` | `DFF_AR_FDCL_TO_MSK` |
| `0x0554` | `DFF_AR_MDPPD_TO_MSK` |
| `0x0532` | `DFF_AR_NPHL_TOPD` |
| `0x0533` | `DFF_AR_NPHL_TO_ANTIPD` |
| `0x0531` | `DFF_AR_NPHL_TO_MSK` |
| `0x0534` | `DFF_AR_NPHL_TO_THRML` |
| `0x050D` | `DFF_AR_NPMECHHL_TOPD` |
| `0x050E` | `DFF_AR_NPMECHHL_TO_ANTIPD` |
| `0x050C` | `DFF_AR_NPMECHHL_TO_MSK` |
| `0x050F` | `DFF_AR_NPMECHHL_TO_THRML` |
| `0x052A` | `DFF_AR_NPMECHPD_MSNGMSK` |
| `0x050B` | `DFF_AR_NPMECHPD_TO_MSK` |
| `0x0521` | `DFF_AR_NPMNTHL_TOPD` |
| `0x0522` | `DFF_AR_NPMNTHL_TO_ANTIPD` |
| `0x0520` | `DFF_AR_NPMNTHL_TO_MSK` |
| `0x0523` | `DFF_AR_NPMNTHL_TO_THRML` |
| `0x052E` | `DFF_AR_NPMNTPD_MSNGMSK` |
| `0x051F` | `DFF_AR_NPMNTPD_TO_MSK` |
| `0x0530` | `DFF_AR_NPPD_TO_MSK` |
| `0x0503` | `DFF_AR_NPSLTHL_TOPD` |
| `0x0504` | `DFF_AR_NPSLTHL_TO_ANTIPD` |
| `0x0502` | `DFF_AR_NPSLTHL_TO_MSK` |
| `0x0505` | `DFF_AR_NPSLTHL_TO_THRML` |
| `0x0528` | `DFF_AR_NPSLTPD_MSNGMSK` |
| `0x0501` | `DFF_AR_NPSLTPD_TO_MSK` |
| `0x0517` | `DFF_AR_NPTOOLHL_TOPD` |
| `0x0518` | `DFF_AR_NPTOOLHL_TO_ANTIPD` |
| `0x0516` | `DFF_AR_NPTOOLHL_TO_MSK` |
| `0x0519` | `DFF_AR_NPTOOLHL_TO_THRML` |
| `0x052C` | `DFF_AR_NPTOOLPD_MSNGMSK` |
| `0x0515` | `DFF_AR_NPTOOLPD_TO_MSK` |
| `0x052F` | `DFF_AR_NP_MISSING_MSK` |
| `0x0508` | `DFF_AR_PMECHHL_TOPD` |
| `0x0509` | `DFF_AR_PMECHHL_TO_ANTIPD` |
| `0x0507` | `DFF_AR_PMECHHL_TO_MSK` |
| `0x050A` | `DFF_AR_PMECHHL_TO_THRML` |
| `0x0529` | `DFF_AR_PMECHPD_MSNGMSK` |
| `0x0506` | `DFF_AR_PMECHPD_TO_MSK` |
| `0x0547` | `DFF_AR_PMECHPD_TO_THRML` |
| `0x051C` | `DFF_AR_PMNTHL_TOPD` |
| `0x051D` | `DFF_AR_PMNTHL_TO_ANTIPD` |
| `0x051B` | `DFF_AR_PMNTHL_TO_MSK` |
| `0x051E` | `DFF_AR_PMNTHL_TO_THRML` |
| `0x052D` | `DFF_AR_PMNTPD_MSNGMSK` |
| `0x051A` | `DFF_AR_PMNTPD_TO_MSK` |
| `0x0549` | `DFF_AR_PMNTPD_TO_THRML` |
| `0x0538` | `DFF_AR_PNHL_TOPD` |
| `0x0539` | `DFF_AR_PNHL_TO_ANTIPD` |
| `0x0537` | `DFF_AR_PNHL_TO_MSK` |
| `0x053A` | `DFF_AR_PNHL_TO_THRML` |
| `0x0536` | `DFF_AR_PNPD_TO_MSK` |
| `0x0544` | `DFF_AR_PNPD_TO_THRML` |
| `0x0535` | `DFF_AR_PN_MISSNG_MSK` |
| `0x04FE` | `DFF_AR_PSLTHL_TOPD` |
| `0x04FF` | `DFF_AR_PSLTHL_TO_ANTIPD` |
| `0x04FD` | `DFF_AR_PSLTHL_TO_MSK` |
| `0x0500` | `DFF_AR_PSLTHL_TO_THRML` |
| `0x0527` | `DFF_AR_PSLTPD_MSNGMSK` |
| `0x04FC` | `DFF_AR_PSLTPD_TO_MSK` |
| `0x0546` | `DFF_AR_PSLTPD_TO_THRML` |
| `0x0512` | `DFF_AR_PTOOLHL_TOPD` |
| `0x0513` | `DFF_AR_PTOOLHL_TO_ANTIPD` |
| `0x0511` | `DFF_AR_PTOOLHL_TO_MSK` |
| `0x0514` | `DFF_AR_PTOOLHL_TO_THRML` |
| `0x052B` | `DFF_AR_PTOOLPD_MSNGMSK` |
| `0x0510` | `DFF_AR_PTOOLPD_TO_MSK` |
| `0x0548` | `DFF_AR_PTOOLPD_TO_THRML` |
| `0x04EB` | `DFF_AR_SMDPNPD_TO_ANTIPD` |
| `0x04EC` | `DFF_AR_SMDPNPD_TO_THRML` |
| `0x0525` | `DFF_AR_SMDPN_MSNGMSK` |
| `0x04EA` | `DFF_AR_SMDPN_TO_MSK` |
| `0x04E6` | `DFF_AR_THHL_TOPD` |
| `0x04E7` | `DFF_AR_THHL_TO_ANTIPD` |
| `0x04E5` | `DFF_AR_THHL_TO_MSK` |
| `0x04E8` | `DFF_AR_THHL_TO_THRML` |
| `0x04E4` | `DFF_AR_THPD_TO_MSK` |
| `0x0545` | `DFF_AR_THPD_TO_THRML` |
| `0x0550` | `DFF_AR_THRPN_BDRL_ANTPD` |
| `0x0552` | `DFF_AR_THRPN_BDRL_MSK` |
| `0x0551` | `DFF_AR_THRVIA_BDRL_ANTPD` |
| `0x0553` | `DFF_AR_THRVIA_BDRL_MSK` |
| `0x053F` | `DFF_AR_THVIAHL_TOPD` |
| `0x0540` | `DFF_AR_THVIAHL_TO_ANTIPD` |
| `0x053E` | `DFF_AR_THVIAHL_TO_MSK` |
| `0x0524` | `DFF_AR_THVIAHL_TO_THRML` |
| `0x053C` | `DFF_AR_THVIAPD_MSNGMSK` |
| `0x053D` | `DFF_AR_THVIAPD_TO_MSK` |
| `0x054B` | `DFF_AR_THVIAPD_TO_THRML` |
| `0x04E9` | `DFF_AR_TH_BACKDRILL_TOPD` |
| `0x054F` | `DFF_AR_TH_BACKDRILL_TOVIA` |
| `0x04E3` | `DFF_AR_TH_MISSNG_MSK` |
| `0x04F9` | `DFF_AR_UVIAHL_TOPD` |
| `0x04FA` | `DFF_AR_UVIAHL_TO_ANTIPD` |
| `0x04F8` | `DFF_AR_UVIAHL_TO_MSK` |
| `0x04FB` | `DFF_AR_UVIAHL_TO_THRML` |
| `0x0526` | `DFF_AR_UVIAPD_MSNGMSK` |
| `0x04F7` | `DFF_AR_UVIAPD_TO_MSK` |
| `0x054D` | `DFF_AR_UVIAPD_TO_THRML` |
| `0x04EF` | `DFF_AR_VIAHL_TOPD` |
| `0x04F0` | `DFF_AR_VIAHL_TO_ANTIPD` |
| `0x04EE` | `DFF_AR_VIAHL_TO_MSK` |
| `0x04F1` | `DFF_AR_VIAHL_TO_THRML` |
| `0x053B` | `DFF_AR_VIAPD_MSNGMSK` |
| `0x04ED` | `DFF_AR_VIAPD_TO_MSK` |
| `0x054A` | `DFF_AR_VIAPD_TO_THRML` |
| `0x05EB` | `DFF_CF_ACID_TRAP_ANGLE` |
| `0x05EC` | `DFF_CF_ACID_TRAP_AREA` |
| `0x05E9` | `DFF_CF_ANTENNA_TRACES` |
| `0x05EA` | `DFF_CF_ANTENNA_VIA` |
| `0x05ED` | `DFF_CF_ISOLATED_THRML` |
| `0x05F5` | `DFF_CF_ISOLATED_THRML_NEG` |
| `0x05E3` | `DFF_CF_LINE_TOPD_RATIO_SMD` |
| `0x05FA` | `DFF_CF_LINE_TOPD_RATIO_TH` |
| `0x05E1` | `DFF_CF_LINE_WIDTH_RATIO` |
| `0x05E6` | `DFF_CF_MAXSOLIDFILLSHPS` |
| `0x05EF` | `DFF_CF_MAXSPOKE_WID` |
| `0x05F7` | `DFF_CF_MAXSPOKE_WID_NEG` |
| `0x0602` | `DFF_CF_MAXVIA_DIELSPAN` |
| `0x05F1` | `DFF_CF_MINAIRGAP` |
| `0x05F9` | `DFF_CF_MINAIRGAP_NEG` |
| `0x05E5` | `DFF_CF_MINRADIUSTRCCRNRS` |
| `0x05EE` | `DFF_CF_MINSPOKE_CNT` |
| `0x05F6` | `DFF_CF_MINSPOKE_CNT_NEG` |
| `0x05F0` | `DFF_CF_MINSPOKE_WID` |
| `0x05F8` | `DFF_CF_MINSPOKE_WID_NEG` |
| `0x0603` | `DFF_CF_MIN_ACUTE_ANGLE` |
| `0x05DD` | `DFF_CF_MIN_LINE_WIDTH` |
| `0x0601` | `DFF_CF_MIN_LIN_LIN_ACTANG` |
| `0x05FF` | `DFF_CF_MIN_LIN_PAD_ACTANG` |
| `0x0600` | `DFF_CF_MIN_LIN_SHP_ACTANG` |
| `0x05FE` | `DFF_CF_MIN_SHP_SHP_ACTANG` |
| `0x05E8` | `DFF_CF_MISSNGPD_FILLETS` |
| `0x05F4` | `DFF_CF_MISSNGT_FILLETS` |
| `0x05E7` | `DFF_CF_MISSNG_TRCTAPERS` |
| `0x05F2` | `DFF_CF_PLATING_IN_PIN` |
| `0x05F3` | `DFF_CF_PLATING_IN_VIA` |
| `0x05FD` | `DFF_CF_SHAPE_WIDTH_NEG` |
| `0x05FC` | `DFF_CF_SHPILND_OVRSIZE_NEG` |
| `0x05E4` | `DFF_CF_SHP_TOPD_RATIO` |
| `0x05DF` | `DFF_CF_SHP_WIDTH` |
| `0x05DE` | `DFF_CF_TEXT_LINE_WIDTH` |
| `0x05E2` | `DFF_CF_TEXT_LNEWDTHRATIO` |
| `0x05E0` | `DFF_CF_VOID_OPENNG` |
| `0x05FB` | `DFF_CF_VOID_SLIVER` |
| `0x0829` | `DFF_CS_ANTIPD_TO_THERMAL` |
| `0x0752` | `DFF_CS_BBVIAHL_TO_BBVIAHL` |
| `0x0830` | `DFF_CS_BBVIAHL_TO_BBVIAHLSTG` |
| `0x07B7` | `DFF_CS_BBVIAHL_TO_LINE` |
| `0x0757` | `DFF_CS_BBVIAHL_TO_NPMECHL` |
| `0x075B` | `DFF_CS_BBVIAHL_TO_NPMNTHL` |
| `0x0755` | `DFF_CS_BBVIAHL_TO_NPSLTHL` |
| `0x0759` | `DFF_CS_BBVIAHL_TO_NPTLHL` |
| `0x075C` | `DFF_CS_BBVIAHL_TO_NSG` |
| `0x07D6` | `DFF_CS_BBVIAHL_TO_NSS` |
| `0x0756` | `DFF_CS_BBVIAHL_TO_PMECHHL` |
| `0x075A` | `DFF_CS_BBVIAHL_TO_PMNTHL` |
| `0x0754` | `DFF_CS_BBVIAHL_TO_PSLTHL` |
| `0x0758` | `DFF_CS_BBVIAHL_TO_PTOOLHL` |
| `0x075D` | `DFF_CS_BBVIAHL_TO_TEXT` |
| `0x0753` | `DFF_CS_BBVIAHL_TO_UVIAHL` |
| `0x06C2` | `DFF_CS_BBVIAPD_TO_BBVIAHL` |
| `0x06B9` | `DFF_CS_BBVIAPD_TO_BBVIAPD` |
| `0x06BF` | `DFF_CS_BBVIAPD_TO_FDCLPD` |
| `0x07AE` | `DFF_CS_BBVIAPD_TO_LINE` |
| `0x06BC` | `DFF_CS_BBVIAPD_TO_MEHLPD` |
| `0x06BE` | `DFF_CS_BBVIAPD_TO_MNTHLPD` |
| `0x06C7` | `DFF_CS_BBVIAPD_TO_NPMECHL` |
| `0x06CB` | `DFF_CS_BBVIAPD_TO_NPMNTHL` |
| `0x06C5` | `DFF_CS_BBVIAPD_TO_NPSLTHL` |
| `0x06C9` | `DFF_CS_BBVIAPD_TO_NPTLHL` |
| `0x06CC` | `DFF_CS_BBVIAPD_TO_NSG` |
| `0x07D1` | `DFF_CS_BBVIAPD_TO_NSS` |
| `0x06C6` | `DFF_CS_BBVIAPD_TO_PMECHHL` |
| `0x06CA` | `DFF_CS_BBVIAPD_TO_PMNTHL` |
| `0x06C4` | `DFF_CS_BBVIAPD_TO_PSLTHL` |
| `0x06C8` | `DFF_CS_BBVIAPD_TO_PTOOLHL` |
| `0x06BB` | `DFF_CS_BBVIAPD_TO_SLTPD` |
| `0x06CD` | `DFF_CS_BBVIAPD_TO_TEXT` |
| `0x06C0` | `DFF_CS_BBVIAPD_TO_THPNHL` |
| `0x06BD` | `DFF_CS_BBVIAPD_TO_TLHLPD` |
| `0x06C3` | `DFF_CS_BBVIAPD_TO_UVIAHL` |
| `0x06BA` | `DFF_CS_BBVIAPD_TO_UVIAPD` |
| `0x06C1` | `DFF_CS_BBVIAPD_TO_VIAHL` |
| `0x07FB` | `DFF_CS_BDLPNHL_BBVIAHL` |
| `0x07F1` | `DFF_CS_BDLPNHL_BBVIAPAD` |
| `0x080F` | `DFF_CS_BDLPNHL_BDLPIN` |
| `0x0810` | `DFF_CS_BDLPNHL_BDLVIA` |
| `0x07F5` | `DFF_CS_BDLPNHL_FIDUCIAL` |
| `0x0812` | `DFF_CS_BDLPNHL_LINE` |
| `0x07E9` | `DFF_CS_BDLPNHL_MCHLPAD` |
| `0x0801` | `DFF_CS_BDLPNHL_MECHL` |
| `0x0805` | `DFF_CS_BDLPNHL_MNTHL` |
| `0x07ED` | `DFF_CS_BDLPNHL_MNTHL_PAD` |
| `0x07FD` | `DFF_CS_BDLPNHL_MVIAHL` |
| `0x07F3` | `DFF_CS_BDLPNHL_MVIAPAD` |
| `0x0809` | `DFF_CS_BDLPNHL_NPTMECHL` |
| `0x080D` | `DFF_CS_BDLPNHL_NPTMNTHL` |
| `0x080B` | `DFF_CS_BDLPNHL_NPTOOHL` |
| `0x0807` | `DFF_CS_BDLPNHL_NPTSLTHL` |
| `0x0814` | `DFF_CS_BDLPNHL_NSS` |
| `0x0819` | `DFF_CS_BDLPNHL_SHP` |
| `0x07E7` | `DFF_CS_BDLPNHL_SLPAD` |
| `0x07FF` | `DFF_CS_BDLPNHL_SLTHL` |
| `0x07E5` | `DFF_CS_BDLPNHL_SMDPIN` |
| `0x07E3` | `DFF_CS_BDLPNHL_THPIN` |
| `0x07F7` | `DFF_CS_BDLPNHL_THPINHL` |
| `0x07F9` | `DFF_CS_BDLPNHL_THVIAHL` |
| `0x07EF` | `DFF_CS_BDLPNHL_THVIAPAD` |
| `0x0803` | `DFF_CS_BDLPNHL_TOOLHL` |
| `0x07EB` | `DFF_CS_BDLPNHL_TOOLHLPAD` |
| `0x0818` | `DFF_CS_BDLPNHL_TRC` |
| `0x0813` | `DFF_CS_BDLPNHL_TXT` |
| `0x07FC` | `DFF_CS_BDLVIAHL_BBVIAHL` |
| `0x07F2` | `DFF_CS_BDLVIAHL_BBVIAPAD` |
| `0x0811` | `DFF_CS_BDLVIAHL_BDLVIA` |
| `0x07F6` | `DFF_CS_BDLVIAHL_FIDUCIAL` |
| `0x0815` | `DFF_CS_BDLVIAHL_LINE` |
| `0x07EA` | `DFF_CS_BDLVIAHL_MCHLPAD` |
| `0x0802` | `DFF_CS_BDLVIAHL_MECHL` |
| `0x0806` | `DFF_CS_BDLVIAHL_MNTHL` |
| `0x07EE` | `DFF_CS_BDLVIAHL_MNTHL_PAD` |
| `0x07FE` | `DFF_CS_BDLVIAHL_MVIAHL` |
| `0x07F4` | `DFF_CS_BDLVIAHL_MVIAPAD` |
| `0x080A` | `DFF_CS_BDLVIAHL_NPTMECHL` |
| `0x080E` | `DFF_CS_BDLVIAHL_NPTMNTHL` |
| `0x080C` | `DFF_CS_BDLVIAHL_NPTOOHL` |
| `0x0808` | `DFF_CS_BDLVIAHL_NPTSLTHL` |
| `0x0817` | `DFF_CS_BDLVIAHL_NSS` |
| `0x081B` | `DFF_CS_BDLVIAHL_SHP` |
| `0x07E8` | `DFF_CS_BDLVIAHL_SLPAD` |
| `0x0800` | `DFF_CS_BDLVIAHL_SLTHL` |
| `0x07E6` | `DFF_CS_BDLVIAHL_SMDPIN` |
| `0x07E4` | `DFF_CS_BDLVIAHL_THPIN` |
| `0x07F8` | `DFF_CS_BDLVIAHL_THPINHL` |
| `0x07FA` | `DFF_CS_BDLVIAHL_THVIAHL` |
| `0x07F0` | `DFF_CS_BDLVIAHL_THVIAPAD` |
| `0x0804` | `DFF_CS_BDLVIAHL_TOOLHL` |
| `0x07EC` | `DFF_CS_BDLVIAHL_TOOLHLPAD` |
| `0x081A` | `DFF_CS_BDLVIAHL_TRC` |
| `0x0816` | `DFF_CS_BDLVIAHL_TXT` |
| `0x072B` | `DFF_CS_FDCLPD_TO_BBVIAHL` |
| `0x0728` | `DFF_CS_FDCLPD_TO_FDCLPD` |
| `0x07B4` | `DFF_CS_FDCLPD_TO_LINE` |
| `0x0730` | `DFF_CS_FDCLPD_TO_NPMECHHL` |
| `0x0734` | `DFF_CS_FDCLPD_TO_NPMNTHL` |
| `0x072E` | `DFF_CS_FDCLPD_TO_NPSLTHL` |
| `0x0732` | `DFF_CS_FDCLPD_TO_NPTOOLHL` |
| `0x0735` | `DFF_CS_FDCLPD_TO_NSG` |
| `0x07D3` | `DFF_CS_FDCLPD_TO_NSS` |
| `0x072F` | `DFF_CS_FDCLPD_TO_PMECHHL` |
| `0x0733` | `DFF_CS_FDCLPD_TO_PMNTHL` |
| `0x072D` | `DFF_CS_FDCLPD_TO_PSLTHL` |
| `0x0731` | `DFF_CS_FDCLPD_TO_PTOOLHL` |
| `0x0736` | `DFF_CS_FDCLPD_TO_TEXT` |
| `0x0729` | `DFF_CS_FDCLPD_TO_THPNHL` |
| `0x072C` | `DFF_CS_FDCLPD_TO_UVIAHL` |
| `0x072A` | `DFF_CS_FDCLPD_TO_VIAHL` |
| `0x079D` | `DFF_CS_LINE_TO_LINE` |
| `0x07E0` | `DFF_CS_LINE_TO_NSS` |
| `0x079E` | `DFF_CS_LINE_TO_TEXT` |
| `0x06F8` | `DFF_CS_MECHHLPD_TO_FDCLPD` |
| `0x07B1` | `DFF_CS_MECHHLPD_TO_LINE` |
| `0x0705` | `DFF_CS_MECHHLPD_TO_NSG` |
| `0x07CD` | `DFF_CS_MECHHLPD_TO_NSS` |
| `0x0703` | `DFF_CS_MECHHLPD_TO_PMNTHL` |
| `0x06FD` | `DFF_CS_MECHHLPD_TO_PSLTHL` |
| `0x0706` | `DFF_CS_MECHHLPD_TO_TEXT` |
| `0x06F9` | `DFF_CS_MECHHLPD_TO_THPNHL` |
| `0x06FC` | `DFF_CS_MECHHLPD_TO_UVIAHL` |
| `0x06FA` | `DFF_CS_MECHHLPD_TO_VIAHL` |
| `0x06FB` | `DFF_CS_MECHLPD_TO_BBVIAHL` |
| `0x06F5` | `DFF_CS_MECHLPD_TO_MECHLPD` |
| `0x06F7` | `DFF_CS_MECHLPD_TO_MNTHLPD` |
| `0x0700` | `DFF_CS_MECHLPD_TO_NPMECHL` |
| `0x0704` | `DFF_CS_MECHLPD_TO_NPMNTHL` |
| `0x06FE` | `DFF_CS_MECHLPD_TO_NPSLTHL` |
| `0x0702` | `DFF_CS_MECHLPD_TO_NPTLHL` |
| `0x06FF` | `DFF_CS_MECHLPD_TO_PMECHL` |
| `0x0701` | `DFF_CS_MECHLPD_TO_PTLHL` |
| `0x06F6` | `DFF_CS_MECHLPD_TO_TLHLPD` |
| `0x071C` | `DFF_CS_MNTHLPD_TO_BBVIAHL` |
| `0x0719` | `DFF_CS_MNTHLPD_TO_FDCLPD` |
| `0x07B3` | `DFF_CS_MNTHLPD_TO_LINE` |
| `0x0718` | `DFF_CS_MNTHLPD_TO_MNTHLPD` |
| `0x0721` | `DFF_CS_MNTHLPD_TO_NPMECHL` |
| `0x0725` | `DFF_CS_MNTHLPD_TO_NPMNTHL` |
| `0x071F` | `DFF_CS_MNTHLPD_TO_NPSLTHL` |
| `0x0723` | `DFF_CS_MNTHLPD_TO_NPTLHL` |
| `0x0726` | `DFF_CS_MNTHLPD_TO_NSG` |
| `0x07CF` | `DFF_CS_MNTHLPD_TO_NSS` |
| `0x0720` | `DFF_CS_MNTHLPD_TO_PMECHHL` |
| `0x0724` | `DFF_CS_MNTHLPD_TO_PMNTHL` |
| `0x071E` | `DFF_CS_MNTHLPD_TO_PSLTHL` |
| `0x0722` | `DFF_CS_MNTHLPD_TO_PTOOLHL` |
| `0x0727` | `DFF_CS_MNTHLPD_TO_TEXT` |
| `0x071A` | `DFF_CS_MNTHLPD_TO_THPNHL` |
| `0x071D` | `DFF_CS_MNTHLPD_TO_UVIAHL` |
| `0x071B` | `DFF_CS_MNTHLPD_TO_VIAHL` |
| `0x07A8` | `DFF_CS_NONPLHL_TO_NONPLHL` |
| `0x07C5` | `DFF_CS_NONPLHL_TO_NSG` |
| `0x07BC` | `DFF_CS_NPMECHHL_TO_LINE` |
| `0x0789` | `DFF_CS_NPMECHHL_TO_NSG` |
| `0x07DD` | `DFF_CS_NPMECHHL_TO_NSS` |
| `0x0787` | `DFF_CS_NPMECHHL_TO_PMNTHL` |
| `0x078A` | `DFF_CS_NPMECHHL_TO_TEXT` |
| `0x0784` | `DFF_CS_NPMECHL_TO_NPMECHL` |
| `0x0788` | `DFF_CS_NPMECHL_TO_NPMNTHL` |
| `0x0786` | `DFF_CS_NPMECHL_TO_NPTLHL` |
| `0x0785` | `DFF_CS_NPMECHL_TO_PTLHL` |
| `0x07C0` | `DFF_CS_NPMNTHL_TO_LINE` |
| `0x079A` | `DFF_CS_NPMNTHL_TO_NPMNTHL` |
| `0x079B` | `DFF_CS_NPMNTHL_TO_NSG` |
| `0x07DF` | `DFF_CS_NPMNTHL_TO_NSS` |
| `0x079C` | `DFF_CS_NPMNTHL_TO_TEXT` |
| `0x07BA` | `DFF_CS_NPSLTHL_TO_LINE` |
| `0x0775` | `DFF_CS_NPSLTHL_TO_NPMECHL` |
| `0x0779` | `DFF_CS_NPSLTHL_TO_NPMNTHL` |
| `0x0773` | `DFF_CS_NPSLTHL_TO_NPSLTHL` |
| `0x0777` | `DFF_CS_NPSLTHL_TO_NPTOOLHL` |
| `0x077A` | `DFF_CS_NPSLTHL_TO_NSG` |
| `0x07DC` | `DFF_CS_NPSLTHL_TO_NSS` |
| `0x0774` | `DFF_CS_NPSLTHL_TO_PMECHHL` |
| `0x0778` | `DFF_CS_NPSLTHL_TO_PMNTHL` |
| `0x0776` | `DFF_CS_NPSLTHL_TO_PTOOLHL` |
| `0x077B` | `DFF_CS_NPSLTHL_TO_TEXT` |
| `0x0793` | `DFF_CS_NPTLHL_TO_NPMNTHL` |
| `0x0791` | `DFF_CS_NPTLHL_TO_NPTLHL` |
| `0x07BE` | `DFF_CS_NPTOOLHL_TO_LINE` |
| `0x0794` | `DFF_CS_NPTOOLHL_TO_NSG` |
| `0x07DE` | `DFF_CS_NPTOOLHL_TO_NSS` |
| `0x0792` | `DFF_CS_NPTOOLHL_TO_PMNTHL` |
| `0x0795` | `DFF_CS_NPTOOLHL_TO_TEXT` |
| `0x0822` | `DFF_CS_NSG_NPL_MECHHL` |
| `0x0821` | `DFF_CS_NSG_PL_MECHHL` |
| `0x07C6` | `DFF_CS_NSG_TO_NSG` |
| `0x07E2` | `DFF_CS_NSS_TO_NSS` |
| `0x081E` | `DFF_CS_PIN_NPL_MECHHL` |
| `0x081D` | `DFF_CS_PIN_PL_MECHHL` |
| `0x07BB` | `DFF_CS_PMECHHL_TO_LINE` |
| `0x077D` | `DFF_CS_PMECHHL_TO_NPMECHHL` |
| `0x0781` | `DFF_CS_PMECHHL_TO_NPMNTHL` |
| `0x077F` | `DFF_CS_PMECHHL_TO_NPTOOLHL` |
| `0x0782` | `DFF_CS_PMECHHL_TO_NSG` |
| `0x07D9` | `DFF_CS_PMECHHL_TO_NSS` |
| `0x077C` | `DFF_CS_PMECHHL_TO_PMECHHL` |
| `0x0780` | `DFF_CS_PMECHHL_TO_PMNTHL` |
| `0x077E` | `DFF_CS_PMECHHL_TO_PTOOLHL` |
| `0x0783` | `DFF_CS_PMECHHL_TO_TEXT` |
| `0x07BF` | `DFF_CS_PMNTHL_TO_LINE` |
| `0x0797` | `DFF_CS_PMNTHL_TO_NPMNTHL` |
| `0x0798` | `DFF_CS_PMNTHL_TO_NSG` |
| `0x07DB` | `DFF_CS_PMNTHL_TO_NSS` |
| `0x0796` | `DFF_CS_PMNTHL_TO_PMNTHL` |
| `0x0799` | `DFF_CS_PMNTHL_TO_TEXT` |
| `0x07A3` | `DFF_CS_PNPD_TO_NONPLHL` |
| `0x07C3` | `DFF_CS_PNPD_TO_NSG` |
| `0x07A1` | `DFF_CS_PNPD_TO_PNPD` |
| `0x07A2` | `DFF_CS_PNPD_TO_VIAPD` |
| `0x07B9` | `DFF_CS_PSLTHL_TO_LINE` |
| `0x076C` | `DFF_CS_PSLTHL_TO_NPMECHHL` |
| `0x0770` | `DFF_CS_PSLTHL_TO_NPMNTHL` |
| `0x076A` | `DFF_CS_PSLTHL_TO_NPSLTHL` |
| `0x076E` | `DFF_CS_PSLTHL_TO_NPTOOLHL` |
| `0x0771` | `DFF_CS_PSLTHL_TO_NSG` |
| `0x07D8` | `DFF_CS_PSLTHL_TO_NSS` |
| `0x076B` | `DFF_CS_PSLTHL_TO_PMECHHL` |
| `0x076F` | `DFF_CS_PSLTHL_TO_PMNTHL` |
| `0x0769` | `DFF_CS_PSLTHL_TO_PSLTHL` |
| `0x076D` | `DFF_CS_PSLTHL_TO_PTOOLHL` |
| `0x0772` | `DFF_CS_PSLTHL_TO_TEXT` |
| `0x078C` | `DFF_CS_PTLHL_TO_NPTLHL` |
| `0x07BD` | `DFF_CS_PTOOLHL_TO_LINE` |
| `0x078E` | `DFF_CS_PTOOLHL_TO_NPMNTHL` |
| `0x078F` | `DFF_CS_PTOOLHL_TO_NSG` |
| `0x07DA` | `DFF_CS_PTOOLHL_TO_NSS` |
| `0x078D` | `DFF_CS_PTOOLHL_TO_PMNTHL` |
| `0x078B` | `DFF_CS_PTOOLHL_TO_PTOOLHL` |
| `0x0790` | `DFF_CS_PTOOLHL_TO_TEXT` |
| `0x0668` | `DFF_CS_SHP_TO_BBVIAHL` |
| `0x065F` | `DFF_CS_SHP_TO_BBVIAPD` |
| `0x0665` | `DFF_CS_SHP_TO_FDCLPD` |
| `0x07C2` | `DFF_CS_SHP_TO_LINE` |
| `0x0662` | `DFF_CS_SHP_TO_MECHHLPD` |
| `0x0664` | `DFF_CS_SHP_TO_MNTHLPD` |
| `0x07AA` | `DFF_CS_SHP_TO_NONPLHL` |
| `0x066D` | `DFF_CS_SHP_TO_NPMECHHL` |
| `0x0671` | `DFF_CS_SHP_TO_NPMNTHL` |
| `0x066B` | `DFF_CS_SHP_TO_NPSLTHL` |
| `0x066F` | `DFF_CS_SHP_TO_NPTOOLHL` |
| `0x0672` | `DFF_CS_SHP_TO_NSG` |
| `0x07C9` | `DFF_CS_SHP_TO_NSS` |
| `0x066C` | `DFF_CS_SHP_TO_PMECHHL` |
| `0x0670` | `DFF_CS_SHP_TO_PMNTHL` |
| `0x07A0` | `DFF_CS_SHP_TO_PNPD` |
| `0x066A` | `DFF_CS_SHP_TO_PSLTHL` |
| `0x066E` | `DFF_CS_SHP_TO_PTOOLHL` |
| `0x065B` | `DFF_CS_SHP_TO_SHP` |
| `0x0661` | `DFF_CS_SHP_TO_SLTPD` |
| `0x065D` | `DFF_CS_SHP_TO_SMDPNPD` |
| `0x0673` | `DFF_CS_SHP_TO_TEXT` |
| `0x0666` | `DFF_CS_SHP_TO_THPNHL` |
| `0x065C` | `DFF_CS_SHP_TO_THPNPD` |
| `0x0667` | `DFF_CS_SHP_TO_THVIAHL` |
| `0x0663` | `DFF_CS_SHP_TO_TOOLHLPD` |
| `0x0669` | `DFF_CS_SHP_TO_UVIAHL` |
| `0x0660` | `DFF_CS_SHP_TO_UVIAPD` |
| `0x065E` | `DFF_CS_SHP_TO_VIAPD` |
| `0x07A5` | `DFF_CS_SHP_TO_VIAPDPRIM` |
| `0x0824` | `DFF_CS_SI_CROSSLAYER_UVIA` |
| `0x0823` | `DFF_CS_SI_SAMELAYER_UVIA` |
| `0x06E9` | `DFF_CS_SLTPD_TO_BBVIAHL` |
| `0x06E6` | `DFF_CS_SLTPD_TO_FDCLPD` |
| `0x07B0` | `DFF_CS_SLTPD_TO_LINE` |
| `0x06E3` | `DFF_CS_SLTPD_TO_MECHHLPD` |
| `0x06E5` | `DFF_CS_SLTPD_TO_MNTHLPD` |
| `0x06EE` | `DFF_CS_SLTPD_TO_NPMECHHL` |
| `0x06F2` | `DFF_CS_SLTPD_TO_NPMNTHL` |
| `0x06EC` | `DFF_CS_SLTPD_TO_NPSLTHL` |
| `0x06F0` | `DFF_CS_SLTPD_TO_NPTOOLHL` |
| `0x06F3` | `DFF_CS_SLTPD_TO_NSG` |
| `0x06ED` | `DFF_CS_SLTPD_TO_PMECHHL` |
| `0x06F1` | `DFF_CS_SLTPD_TO_PMNTHL` |
| `0x06EB` | `DFF_CS_SLTPD_TO_PSLTHL` |
| `0x06EF` | `DFF_CS_SLTPD_TO_PTOOLHL` |
| `0x06E2` | `DFF_CS_SLTPD_TO_SLTPD` |
| `0x06E7` | `DFF_CS_SLTPD_TO_THPNHL` |
| `0x06E4` | `DFF_CS_SLTPD_TO_TOOLHLPD` |
| `0x06EA` | `DFF_CS_SLTPD_TO_UVIAHL` |
| `0x06E8` | `DFF_CS_SLTPD_TO_VIAHL` |
| `0x07CC` | `DFF_CS_SLT_PAD_TO_NSS` |
| `0x06F4` | `DFF_CS_SLT_PAD_TO_TEXT` |
| `0x0697` | `DFF_CS_SMDPNPD_TO_BBVIAHL` |
| `0x068E` | `DFF_CS_SMDPNPD_TO_BBVIAPD` |
| `0x0694` | `DFF_CS_SMDPNPD_TO_FDCLPD` |
| `0x07AC` | `DFF_CS_SMDPNPD_TO_LINE` |
| `0x0691` | `DFF_CS_SMDPNPD_TO_MECHLPD` |
| `0x0693` | `DFF_CS_SMDPNPD_TO_MNTHLPD` |
| `0x069C` | `DFF_CS_SMDPNPD_TO_NPMECHL` |
| `0x06A0` | `DFF_CS_SMDPNPD_TO_NPMNTHL` |
| `0x069A` | `DFF_CS_SMDPNPD_TO_NPSLTHL` |
| `0x069E` | `DFF_CS_SMDPNPD_TO_NPTLHL` |
| `0x06A1` | `DFF_CS_SMDPNPD_TO_NSG` |
| `0x07CB` | `DFF_CS_SMDPNPD_TO_NSS` |
| `0x069B` | `DFF_CS_SMDPNPD_TO_PMECHHL` |
| `0x069F` | `DFF_CS_SMDPNPD_TO_PMNTHL` |
| `0x0699` | `DFF_CS_SMDPNPD_TO_PSLTHL` |
| `0x069D` | `DFF_CS_SMDPNPD_TO_PTOOLHL` |
| `0x0690` | `DFF_CS_SMDPNPD_TO_SLTPD` |
| `0x068C` | `DFF_CS_SMDPNPD_TO_SMDPNPD` |
| `0x06A2` | `DFF_CS_SMDPNPD_TO_TEXT` |
| `0x0695` | `DFF_CS_SMDPNPD_TO_THPNHL` |
| `0x0692` | `DFF_CS_SMDPNPD_TO_TLHLPD` |
| `0x0698` | `DFF_CS_SMDPNPD_TO_UVIAHL` |
| `0x068F` | `DFF_CS_SMDPNPD_TO_UVIAPD` |
| `0x0696` | `DFF_CS_SMDPNPD_TO_VIAHL` |
| `0x068D` | `DFF_CS_SMDPNPD_TO_VIAPD` |
| `0x082F` | `DFF_CS_SNET_BBVIAHL_BBVIAHL` |
| `0x082E` | `DFF_CS_SNET_BBVIA_BBVIA` |
| `0x082D` | `DFF_CS_SNET_THVIAHL_THVIAHL` |
| `0x082C` | `DFF_CS_SNET_THVIA_THVIA` |
| `0x0828` | `DFF_CS_SNET_UVIAHL_UVIAHL` |
| `0x0827` | `DFF_CS_SNET_UVIA_UVIA` |
| `0x07E1` | `DFF_CS_TEXT_TO_NSS` |
| `0x07C7` | `DFF_CS_TEXT_TO_TEXT` |
| `0x0739` | `DFF_CS_THPNHL_TO_BBVIAHL` |
| `0x07B5` | `DFF_CS_THPNHL_TO_LINE` |
| `0x073E` | `DFF_CS_THPNHL_TO_NPMECHHL` |
| `0x0742` | `DFF_CS_THPNHL_TO_NPMNTHL` |
| `0x073C` | `DFF_CS_THPNHL_TO_NPSLTHL` |
| `0x0740` | `DFF_CS_THPNHL_TO_NPTOOLHL` |
| `0x0743` | `DFF_CS_THPNHL_TO_NSG` |
| `0x07D4` | `DFF_CS_THPNHL_TO_NSS` |
| `0x073D` | `DFF_CS_THPNHL_TO_PMECHHL` |
| `0x0741` | `DFF_CS_THPNHL_TO_PMNTHL` |
| `0x073B` | `DFF_CS_THPNHL_TO_PSLTHL` |
| `0x073F` | `DFF_CS_THPNHL_TO_PTOOLHL` |
| `0x0744` | `DFF_CS_THPNHL_TO_TEXT` |
| `0x0737` | `DFF_CS_THPNHL_TO_THPNHL` |
| `0x073A` | `DFF_CS_THPNHL_TO_UVIAHL` |
| `0x0738` | `DFF_CS_THPNHL_TO_VIAHL` |
| `0x0680` | `DFF_CS_THPNPD_TO_BBVIAHL` |
| `0x0677` | `DFF_CS_THPNPD_TO_BBVIAPD` |
| `0x067D` | `DFF_CS_THPNPD_TO_FDCLPD` |
| `0x07AB` | `DFF_CS_THPNPD_TO_LINE` |
| `0x067A` | `DFF_CS_THPNPD_TO_MECHHLPD` |
| `0x067C` | `DFF_CS_THPNPD_TO_MNTHLPD` |
| `0x0685` | `DFF_CS_THPNPD_TO_NPMECHHL` |
| `0x0689` | `DFF_CS_THPNPD_TO_NPMNTHL` |
| `0x0683` | `DFF_CS_THPNPD_TO_NPSLTHL` |
| `0x0687` | `DFF_CS_THPNPD_TO_NPTOOLHL` |
| `0x068A` | `DFF_CS_THPNPD_TO_NSG` |
| `0x07CA` | `DFF_CS_THPNPD_TO_NSS` |
| `0x0684` | `DFF_CS_THPNPD_TO_PMECHHL` |
| `0x0688` | `DFF_CS_THPNPD_TO_PMNTHL` |
| `0x0682` | `DFF_CS_THPNPD_TO_PSLTHL` |
| `0x0686` | `DFF_CS_THPNPD_TO_PTOOLHL` |
| `0x0679` | `DFF_CS_THPNPD_TO_SLTPD` |
| `0x0675` | `DFF_CS_THPNPD_TO_SMDPNPD` |
| `0x068B` | `DFF_CS_THPNPD_TO_TEXT` |
| `0x067E` | `DFF_CS_THPNPD_TO_THPNHL` |
| `0x0674` | `DFF_CS_THPNPD_TO_THPNPD` |
| `0x067B` | `DFF_CS_THPNPD_TO_TOOLHLPD` |
| `0x0681` | `DFF_CS_THPNPD_TO_UVIAHL` |
| `0x0678` | `DFF_CS_THPNPD_TO_UVIAPD` |
| `0x067F` | `DFF_CS_THPNPD_TO_VIAHL` |
| `0x0676` | `DFF_CS_THPNPD_TO_VIAPD` |
| `0x070C` | `DFF_CS_TLHLPD_TO_BBVIAHL` |
| `0x0708` | `DFF_CS_TLHLPD_TO_MNTHLPD` |
| `0x0711` | `DFF_CS_TLHLPD_TO_NPMECHL` |
| `0x0715` | `DFF_CS_TLHLPD_TO_NPMNTHL` |
| `0x070F` | `DFF_CS_TLHLPD_TO_NPSLTHL` |
| `0x0713` | `DFF_CS_TLHLPD_TO_NPTLHL` |
| `0x0710` | `DFF_CS_TLHLPD_TO_PMECHL` |
| `0x0712` | `DFF_CS_TLHLPD_TO_PTLHL` |
| `0x0707` | `DFF_CS_TLHLPD_TO_TLHLPD` |
| `0x0709` | `DFF_CS_TOOLHLPD_TO_FDCLPD` |
| `0x07B2` | `DFF_CS_TOOLHLPD_TO_LINE` |
| `0x0716` | `DFF_CS_TOOLHLPD_TO_NSG` |
| `0x07CE` | `DFF_CS_TOOLHLPD_TO_NSS` |
| `0x0714` | `DFF_CS_TOOLHLPD_TO_PMNTHL` |
| `0x070E` | `DFF_CS_TOOLHLPD_TO_PSLTHL` |
| `0x0717` | `DFF_CS_TOOLHLPD_TO_TEXT` |
| `0x070A` | `DFF_CS_TOOLHLPD_TO_THPNHL` |
| `0x070D` | `DFF_CS_TOOLHLPD_TO_UVIAHL` |
| `0x070B` | `DFF_CS_TOOLHLPD_TO_VIAHL` |
| `0x064F` | `DFF_CS_TRCTO_BBVIAHL` |
| `0x0646` | `DFF_CS_TRCTO_BBVIAPD` |
| `0x064C` | `DFF_CS_TRCTO_FDCLPD` |
| `0x07C1` | `DFF_CS_TRCTO_LINE` |
| `0x0649` | `DFF_CS_TRCTO_MECHHLPD` |
| `0x064B` | `DFF_CS_TRCTO_MNTHLPD` |
| `0x07A9` | `DFF_CS_TRCTO_NONPLHL` |
| `0x0654` | `DFF_CS_TRCTO_NPMECHHL` |
| `0x0658` | `DFF_CS_TRCTO_NPMNTHL` |
| `0x0652` | `DFF_CS_TRCTO_NPSLTHL` |
| `0x0656` | `DFF_CS_TRCTO_NPTOOLHL` |
| `0x0659` | `DFF_CS_TRCTO_NSG` |
| `0x07C8` | `DFF_CS_TRCTO_NSS` |
| `0x0653` | `DFF_CS_TRCTO_PMECHHL` |
| `0x0657` | `DFF_CS_TRCTO_PMNTHL` |
| `0x079F` | `DFF_CS_TRCTO_PNPD` |
| `0x0651` | `DFF_CS_TRCTO_PSLTHL` |
| `0x0655` | `DFF_CS_TRCTO_PTOOLHL` |
| `0x0642` | `DFF_CS_TRCTO_SHP` |
| `0x0648` | `DFF_CS_TRCTO_SLTPD` |
| `0x0644` | `DFF_CS_TRCTO_SMDPNPD` |
| `0x065A` | `DFF_CS_TRCTO_TEXT` |
| `0x064D` | `DFF_CS_TRCTO_THPNHL` |
| `0x0643` | `DFF_CS_TRCTO_THPNPD` |
| `0x064A` | `DFF_CS_TRCTO_TOOLHLPD` |
| `0x0641` | `DFF_CS_TRCTO_TRACE` |
| `0x0650` | `DFF_CS_TRCTO_UVIAHL` |
| `0x0647` | `DFF_CS_TRCTO_UVIAPD` |
| `0x064E` | `DFF_CS_TRCTO_VIAHL` |
| `0x0645` | `DFF_CS_TRCTO_VIAPD` |
| `0x07A4` | `DFF_CS_TRCTO_VIAPDPRIM` |
| `0x07B8` | `DFF_CS_UVIAHL_TO_LINE` |
| `0x0762` | `DFF_CS_UVIAHL_TO_NPMECHHL` |
| `0x0766` | `DFF_CS_UVIAHL_TO_NPMNTHL` |
| `0x0760` | `DFF_CS_UVIAHL_TO_NPSLTHL` |
| `0x0764` | `DFF_CS_UVIAHL_TO_NPTOOLHL` |
| `0x0767` | `DFF_CS_UVIAHL_TO_NSG` |
| `0x07D7` | `DFF_CS_UVIAHL_TO_NSS` |
| `0x0761` | `DFF_CS_UVIAHL_TO_PMECHHL` |
| `0x0765` | `DFF_CS_UVIAHL_TO_PMNTHL` |
| `0x075F` | `DFF_CS_UVIAHL_TO_PSLTHL` |
| `0x0763` | `DFF_CS_UVIAHL_TO_PTOOLHL` |
| `0x0768` | `DFF_CS_UVIAHL_TO_TEXT` |
| `0x075E` | `DFF_CS_UVIAHL_TO_UVIAHL` |
| `0x081C` | `DFF_CS_UVIAHL_TO_UVIAHLSTG` |
| `0x06D6` | `DFF_CS_UVIAPD_TO_BBVIAHL` |
| `0x06D3` | `DFF_CS_UVIAPD_TO_FDCLPD` |
| `0x07AF` | `DFF_CS_UVIAPD_TO_LINE` |
| `0x06D0` | `DFF_CS_UVIAPD_TO_MECHHLPD` |
| `0x06D2` | `DFF_CS_UVIAPD_TO_MNTHLPD` |
| `0x06DB` | `DFF_CS_UVIAPD_TO_NPMECHHL` |
| `0x06DF` | `DFF_CS_UVIAPD_TO_NPMNTHL` |
| `0x06D9` | `DFF_CS_UVIAPD_TO_NPSLTHL` |
| `0x06DD` | `DFF_CS_UVIAPD_TO_NPTOOLHL` |
| `0x06E0` | `DFF_CS_UVIAPD_TO_NSG` |
| `0x07D2` | `DFF_CS_UVIAPD_TO_NSS` |
| `0x06DA` | `DFF_CS_UVIAPD_TO_PMECHHL` |
| `0x06DE` | `DFF_CS_UVIAPD_TO_PMNTHL` |
| `0x06D8` | `DFF_CS_UVIAPD_TO_PSLTHL` |
| `0x06DC` | `DFF_CS_UVIAPD_TO_PTOOLHL` |
| `0x06CF` | `DFF_CS_UVIAPD_TO_SLTPD` |
| `0x06E1` | `DFF_CS_UVIAPD_TO_TEXT` |
| `0x06D4` | `DFF_CS_UVIAPD_TO_THPNHL` |
| `0x06D1` | `DFF_CS_UVIAPD_TO_TOOLHLPD` |
| `0x06D7` | `DFF_CS_UVIAPD_TO_UVIAHL` |
| `0x06CE` | `DFF_CS_UVIAPD_TO_UVIAPD` |
| `0x06D5` | `DFF_CS_UVIAPD_TO_VIAHL` |
| `0x0746` | `DFF_CS_VIAHL_TO_BBVIAHL` |
| `0x0831` | `DFF_CS_VIAHL_TO_HLSMNET` |
| `0x07B6` | `DFF_CS_VIAHL_TO_LINE` |
| `0x074B` | `DFF_CS_VIAHL_TO_NPMECHHL` |
| `0x074F` | `DFF_CS_VIAHL_TO_NPMNTHL` |
| `0x0749` | `DFF_CS_VIAHL_TO_NPSLTHL` |
| `0x074D` | `DFF_CS_VIAHL_TO_NPTOOLHL` |
| `0x0750` | `DFF_CS_VIAHL_TO_NSG` |
| `0x07D5` | `DFF_CS_VIAHL_TO_NSS` |
| `0x074A` | `DFF_CS_VIAHL_TO_PMECHHL` |
| `0x074E` | `DFF_CS_VIAHL_TO_PMNTHL` |
| `0x0748` | `DFF_CS_VIAHL_TO_PSLTHL` |
| `0x074C` | `DFF_CS_VIAHL_TO_PTOOLHL` |
| `0x0751` | `DFF_CS_VIAHL_TO_TEXT` |
| `0x0747` | `DFF_CS_VIAHL_TO_UVIAHL` |
| `0x0745` | `DFF_CS_VIAHL_TO_VIAHL` |
| `0x0820` | `DFF_CS_VIAPD_NPL_MECHHL` |
| `0x081F` | `DFF_CS_VIAPD_PL_MECHHL` |
| `0x06AD` | `DFF_CS_VIAPD_TO_BBVIAHL` |
| `0x06A4` | `DFF_CS_VIAPD_TO_BBVIAPD` |
| `0x06AA` | `DFF_CS_VIAPD_TO_FDCLPD` |
| `0x07AD` | `DFF_CS_VIAPD_TO_LINE` |
| `0x06A7` | `DFF_CS_VIAPD_TO_MECHHLPD` |
| `0x06A9` | `DFF_CS_VIAPD_TO_MNTHLPD` |
| `0x07A7` | `DFF_CS_VIAPD_TO_NONPLHL` |
| `0x06B2` | `DFF_CS_VIAPD_TO_NPMECHHL` |
| `0x06B6` | `DFF_CS_VIAPD_TO_NPMNTHL` |
| `0x06B0` | `DFF_CS_VIAPD_TO_NPSLTHL` |
| `0x06B4` | `DFF_CS_VIAPD_TO_NPTOOLHL` |
| `0x06B7` | `DFF_CS_VIAPD_TO_NSG` |
| `0x07D0` | `DFF_CS_VIAPD_TO_NSS` |
| `0x06B1` | `DFF_CS_VIAPD_TO_PMECHHL` |
| `0x06B5` | `DFF_CS_VIAPD_TO_PMNTHL` |
| `0x06AF` | `DFF_CS_VIAPD_TO_PSLTHL` |
| `0x06B3` | `DFF_CS_VIAPD_TO_PTOOLHL` |
| `0x06A6` | `DFF_CS_VIAPD_TO_SLTPD` |
| `0x06B8` | `DFF_CS_VIAPD_TO_TEXT` |
| `0x06AB` | `DFF_CS_VIAPD_TO_THPNHL` |
| `0x06A8` | `DFF_CS_VIAPD_TO_TOOLHLPD` |
| `0x06AE` | `DFF_CS_VIAPD_TO_UVIAHL` |
| `0x06A5` | `DFF_CS_VIAPD_TO_UVIAPD` |
| `0x06AC` | `DFF_CS_VIAPD_TO_VIAHL` |
| `0x06A3` | `DFF_CS_VIAPD_TO_VIAPD` |
| `0x07C4` | `DFF_CS_VIAPRIM_TO_NSG` |
| `0x07A6` | `DFF_CS_VIAPRIM_TO_VIAPRIM` |
| `0x0825` | `DFF_CS_WIDE_METAL_TO_STANDARD` |
| `0x0826` | `DFF_CS_WIDE_METAL_TO_WIDE` |
| `0x057C` | `DFF_HL_MAXSTACKED_COUNT` |
| `0x057E` | `DFF_HL_MXSTKUVIACORE_CNT` |
| `0x057F` | `DFF_HL_MXSTKUVIA_CNT` |
| `0x0580` | `DFF_HL_UVIASCORE_ALGN` |
| `0x0581` | `DFF_HL_UVIAS_ALGN` |
| `0x0487` | `DFF_MASK_PARTCOV_VIA` |
| `0x0488` | `DFF_MASK_TO_PINPD` |
| `0x0486` | `DFF_MASK_TO_SHAPE` |
| `0x0485` | `DFF_MASK_TO_TRACE` |
| `0x0489` | `DFF_MASK_TO_VIAPD` |
| `0x0483` | `DFF_MSK_EXPOSED_ETCH` |
| `0x0484` | `DFF_MSK_EXPOSED_ETCH_AREA` |
| `0x0480` | `DFF_MSK_ISLANDS` |
| `0x0482` | `DFF_MSK_SHPS` |
| `0x047F` | `DFF_MSK_SLIVERS` |
| `0x0481` | `DFF_MSK_SLIVERS_ANGLE` |
| `0x048B` | `DFF_MSK_SNVMSK_SMDMSK_OVRLP` |
| `0x048A` | `DFF_MSK_VIPMSK_SMDMSK_OVRLP` |
| `0x0408` | `DFF_OLN_BDLPNHL` |
| `0x0409` | `DFF_OLN_BDLVIAHL` |
| `0x043B` | `DFF_OLN_CO_BDLPINHL` |
| `0x043C` | `DFF_OLN_CO_BDLVIAHL` |
| `0x0421` | `DFF_OLN_CO_TO_BBVIA` |
| `0x041B` | `DFF_OLN_CO_TO_CO` |
| `0x0427` | `DFF_OLN_CO_TO_FDCL` |
| `0x0430` | `DFF_OLN_CO_TO_LINE` |
| `0x0424` | `DFF_OLN_CO_TO_MECHLPD` |
| `0x0426` | `DFF_OLN_CO_TO_MNTHLPD` |
| `0x0431` | `DFF_OLN_CO_TO_NPH` |
| `0x0429` | `DFF_OLN_CO_TO_NPMECHHL` |
| `0x042B` | `DFF_OLN_CO_TO_NPMNTHL` |
| `0x0428` | `DFF_OLN_CO_TO_NPSLTHL` |
| `0x042A` | `DFF_OLN_CO_TO_NPTOOLHL` |
| `0x042C` | `DFF_OLN_CO_TO_NSG` |
| `0x0432` | `DFF_OLN_CO_TO_NSS` |
| `0x042F` | `DFF_OLN_CO_TO_PP` |
| `0x041D` | `DFF_OLN_CO_TO_SHP` |
| `0x0423` | `DFF_OLN_CO_TO_SLTPD` |
| `0x041F` | `DFF_OLN_CO_TO_SMDPN` |
| `0x042D` | `DFF_OLN_CO_TO_TEXT` |
| `0x0437` | `DFF_OLN_CO_TO_THRPIN_HOLE` |
| `0x0438` | `DFF_OLN_CO_TO_THRVIA_HOLE` |
| `0x042E` | `DFF_OLN_CO_TO_THVIAPAD` |
| `0x0425` | `DFF_OLN_CO_TO_TOOLHLPD` |
| `0x041E` | `DFF_OLN_CO_TO_TPINPD` |
| `0x041C` | `DFF_OLN_CO_TO_TRACE` |
| `0x0422` | `DFF_OLN_CO_TO_UVIAPD` |
| `0x0420` | `DFF_OLN_CO_TO_VIAPD` |
| `0x03EE` | `DFF_OLN_TO_BBVIAPD` |
| `0x0406` | `DFF_OLN_TO_BBVIA_HOLE` |
| `0x041A` | `DFF_OLN_TO_CO` |
| `0x0439` | `DFF_OLN_TO_CO_BBVIA_HOLE` |
| `0x043A` | `DFF_OLN_TO_CO_MICROVIA_HOLE` |
| `0x0434` | `DFF_OLN_TO_CO_PMECHHL` |
| `0x0436` | `DFF_OLN_TO_CO_PMNTHL` |
| `0x0433` | `DFF_OLN_TO_CO_PSLTHL` |
| `0x0435` | `DFF_OLN_TO_CO_PTOOLHL` |
| `0x03F4` | `DFF_OLN_TO_FDCL` |
| `0x03FD` | `DFF_OLN_TO_LINE` |
| `0x03F1` | `DFF_OLN_TO_MECHLPD` |
| `0x0407` | `DFF_OLN_TO_MICROVIA_HOLE` |
| `0x03F3` | `DFF_OLN_TO_MNTHLPD` |
| `0x03FC` | `DFF_OLN_TO_NPH` |
| `0x03F6` | `DFF_OLN_TO_NPMECHHL` |
| `0x03F8` | `DFF_OLN_TO_NPMNTHL` |
| `0x03F5` | `DFF_OLN_TO_NPSLTHL` |
| `0x03F7` | `DFF_OLN_TO_NPTOOLHL` |
| `0x03F9` | `DFF_OLN_TO_NSG` |
| `0x03FF` | `DFF_OLN_TO_NSS` |
| `0x0403` | `DFF_OLN_TO_PL_MOUNTHL` |
| `0x0401` | `DFF_OLN_TO_PMECHHL` |
| `0x03FB` | `DFF_OLN_TO_PP` |
| `0x0400` | `DFF_OLN_TO_PSLTHL` |
| `0x0402` | `DFF_OLN_TO_PTOOLHL` |
| `0x03EA` | `DFF_OLN_TO_SHP` |
| `0x03F0` | `DFF_OLN_TO_SLTPD` |
| `0x03EC` | `DFF_OLN_TO_SMDPN` |
| `0x03FE` | `DFF_OLN_TO_TEXT` |
| `0x03EB` | `DFF_OLN_TO_THPNPD` |
| `0x0404` | `DFF_OLN_TO_THRPIN_HOLE` |
| `0x03FA` | `DFF_OLN_TO_THRUVIA_PAD` |
| `0x0405` | `DFF_OLN_TO_THRVIA_HOLE` |
| `0x03F2` | `DFF_OLN_TO_TOOLHLPD` |
| `0x03E9` | `DFF_OLN_TO_TRACE` |
| `0x03EF` | `DFF_OLN_TO_UVIAPD` |
| `0x03ED` | `DFF_OLN_TO_VIAPD` |
| `0x0909` | `DFF_SLKSCR_BBVIAHL` |
| `0x0900` | `DFF_SLKSCR_BBVIAPD` |
| `0x0914` | `DFF_SLKSCR_CHAR_WDTH` |
| `0x0906` | `DFF_SLKSCR_FDCLPD` |
| `0x0913` | `DFF_SLKSCR_LNEARCSHPWDTH` |
| `0x0915` | `DFF_SLKSCR_LNE_ARC_LEN` |
| `0x090C` | `DFF_SLKSCR_MECHHL` |
| `0x0903` | `DFF_SLKSCR_MECHHLPD` |
| `0x090E` | `DFF_SLKSCR_MNTHL` |
| `0x0905` | `DFF_SLKSCR_MNTHLPD` |
| `0x0912` | `DFF_SLKSCR_MSK` |
| `0x0910` | `DFF_SLKSCR_NPLHLE` |
| `0x090F` | `DFF_SLKSCR_PNPD` |
| `0x090B` | `DFF_SLKSCR_SLTHL` |
| `0x0902` | `DFF_SLKSCR_SLTPD` |
| `0x08FE` | `DFF_SLKSCR_SMDPNPD` |
| `0x0916` | `DFF_SLKSCR_TEXT_OVERLAP` |
| `0x0907` | `DFF_SLKSCR_THPNHL` |
| `0x08FD` | `DFF_SLKSCR_THPNPD` |
| `0x0911` | `DFF_SLKSCR_THVIAPD` |
| `0x090D` | `DFF_SLKSCR_TOOLHL` |
| `0x0904` | `DFF_SLKSCR_TOOLHLPD` |
| `0x0918` | `DFF_SLKSCR_TXT_TO_LINE` |
| `0x0919` | `DFF_SLKSCR_TXT_TO_SHAPE` |
| `0x091A` | `DFF_SLKSCR_TXT_TO_TXT` |
| `0x0917` | `DFF_SLKSCR_TXT_UNDER_COMP` |
| `0x090A` | `DFF_SLKSCR_UVIAHL` |
| `0x0901` | `DFF_SLKSCR_UVIAPD` |
| `0x0908` | `DFF_SLKSCR_VIAHL` |
| `0x08FF` | `DFF_SLKSCR_VIAPD` |
| `0x0992` | `DFF_ZERO_LN_WID` |
| `0x0C49` | `DFT_MSK_TP_MSNGMSK` |
| `0x0C1C` | `DFT_PR_CLASS` |
| `0x0C1E` | `DFT_PR_MAXBDSIZ` |
| `0x0C1D` | `DFT_PR_MINPDSIZ` |
| `0x0C20` | `DFT_PR_TP_ON_BKDRLPN` |
| `0x0C21` | `DFT_PR_TP_ON_BKDRLVIA` |
| `0x0C1F` | `DFT_PR_TP_ON_LPNHL` |
| `0x0BC7` | `DFT_SPC_TP_BBVIAPD` |
| `0x0BD1` | `DFT_SPC_TP_BKDRLPNHL` |
| `0x0BD2` | `DFT_SPC_TP_BKDRLVIAHL` |
| `0x0BC5` | `DFT_SPC_TP_FIDPNPD` |
| `0x0BCC` | `DFT_SPC_TP_LNPHL` |
| `0x0BCA` | `DFT_SPC_TP_LPNHL` |
| `0x0BC2` | `DFT_SPC_TP_MECHPNPD` |
| `0x0BC4` | `DFT_SPC_TP_MNTPNPD` |
| `0x0BC9` | `DFT_SPC_TP_NPHL` |
| `0x0BCE` | `DFT_SPC_TP_NPMECHHL` |
| `0x0BD0` | `DFT_SPC_TP_NPMOUNTHL` |
| `0x0BCD` | `DFT_SPC_TP_NPSLTHL` |
| `0x0BCF` | `DFT_SPC_TP_NPTOOLHL` |
| `0x0BBA` | `DFT_SPC_TP_PKG` |
| `0x0BBC` | `DFT_SPC_TP_PKGHT` |
| `0x0BBB` | `DFT_SPC_TP_PKGTAL` |
| `0x0BBD` | `DFT_SPC_TP_PNPD` |
| `0x0BC1` | `DFT_SPC_TP_SLTPNPD` |
| `0x0BC0` | `DFT_SPC_TP_SMDPNPD` |
| `0x0BBF` | `DFT_SPC_TP_THPNPD` |
| `0x0BCB` | `DFT_SPC_TP_THRUPNHL` |
| `0x0BC6` | `DFT_SPC_TP_THVIAPD` |
| `0x0BC3` | `DFT_SPC_TP_TOOLPNPD` |
| `0x0BB8` | `DFT_SPC_TP_TP` |
| `0x0BB9` | `DFT_SPC_TP_TPPRB` |
| `0x0BD3` | `DFT_SPC_TP_UN_PKG` |
| `0x0BC8` | `DFT_SPC_TP_UVIAPD` |
| `0x0BBE` | `DFT_SPC_TP_VIAPD` |
| `0x0C45` | `DFT_TP_TO_COUT` |
| `0x0C44` | `DFT_TP_TO_OLN` |
| `0x0C4A` | `DFT_TP_TO_SS` |
| `0x0217` | `DIFFP_PRIMARY_GAP` |
| `0x030D` | `DUP_DRILL_HOLE` |
| `0x0302` | `ETCH_TURN_UNDER_PAD` |
| `0x00A0` | `HOLE_TO_HOLE_SPACING` |
| `0x009E` | `HOLE_TO_LINE_SPACING` |
| `0x009C` | `HOLE_TO_PIN_SPACING` |
| `0x009F` | `HOLE_TO_SHAPE_SPACING` |
| `0x009D` | `HOLE_TO_VIA_SPACING` |
| `0x020A` | `IMPEDANCE` |
| `0x0222` | `LAYER_SET_GROUP` |
| `0x0016` | `LINE_TO_LINE_SPACING` |
| `0x0017` | `LINE_TO_SHAPE_SPACING` |
| `0x000C` | `LINE_TO_SMDPIN_SPACING` |
| `0x002E` | `LINE_TO_TESTPIN_SPACING` |
| `0x0037` | `LINE_TO_TESTVIA_SPACING` |
| `0x0006` | `LINE_TO_THRUPIN_SPACING` |
| `0x0011` | `LINE_TO_THRUVIA_SPACING` |
| `0x0223` | `MATCH_VIA_COUNT` |
| `0x0312` | `MAXIMUM_CAVITY_COMPONENT_COUNT` |
| `0x0311` | `MAXIMUM_CAVITY_SIZE` |
| `0x025C` | `MAX_BVIA_STAGGER` |
| `0x01F6` | `MAX_CROSSTALK` |
| `0x020D` | `MAX_EXPOSED_LENGTH` |
| `0x022D`, `0x0233` | `MAX_IGNORED_REFERENCE_PATH_LENGTH` |
| `0x0277` | `MAX_LINE_WIDTH` |
| `0x0209` | `MAX_PARALLELISM` |
| `0x01F7` | `MAX_PEAK_CROSSTALK` |
| `0x0208` | `MAX_STUB_LENGTH` |
| `0x0207` | `MAX_VIA_COUNT` |
| `0x02FF` | `MECH_PIN_TO_CONDUCTOR_SPACING` |
| `0x02FC` | `MECH_PIN_TO_MECH_PIN_SPACING` |
| `0x0316` | `MINIMUM_LINE_TO_LINE_ANGLE` |
| `0x0314` | `MINIMUM_LINE_TO_PAD_ANGLE` |
| `0x0315` | `MINIMUM_LINE_TO_SHAPE_ANGLE` |
| `0x0313` | `MINIMUM_SHAPE_EDGE_ANGLE` |
| `0x012C` | `MIN_BVIA_GAP` |
| `0x025B` | `MIN_BVIA_STAGGER` |
| `0x0258` | `MIN_LINE_WIDTH` |
| `0x030B` | `MIN_METAL_SPACING` |
| `0x00AE` | `MVIA_TO_BBV_SPACING` |
| `0x00AF` | `MVIA_TO_LINE_SPACING` |
| `0x00AA` | `MVIA_TO_MVIA_SPACING` |
| `0x00B0` | `MVIA_TO_SHAPE_SPACING` |
| `0x00AC` | `MVIA_TO_SMDPIN_SPACING` |
| `0x00B1` | `MVIA_TO_TESTPIN_SPACING` |
| `0x00B2` | `MVIA_TO_TESTVIA_SPACING` |
| `0x00AB` | `MVIA_TO_THRUPIN_SPACING` |
| `0x00AD` | `MVIA_TO_THRUVIA_SPACING` |
| `0x0306`, `0x0307`, `0x0308`, `0x0309`, `0x030A` | `NEGATIVE_PLANE_SLIVER_SPACING` |
| `0x0001` | `PACKAGE_KEEPIN` |
| `0x0000` | `PACKAGE_PACKAGE` |
| `0x030F` | `PACKAGE_TO_CAVITY_SPACING` |
| `0x0002` | `PACKAGE_TO_KEEPOUT_SPACING` |
| `0x030E` | `PACKAGE_TO_LAYER_SPACING` |
| `0x028A` | `PAD_PAD_DIRECT_CONNECT` |
| `0x02B3`, `0x02B4`, `0x02B5`, `0x02B6`, `0x02B7`, `0x02B8` | `PASTEMASK_SPACING` |
| `0x0009`, `0x000F`, `0x0032` | `PIN_TO_ROUTE_KEEPOUT` |
| `0x0204` | `PROPAGATION_DELAY` |
| `0x0203` | `RELATIVE_PROPAGATION_DELAY` |
| `0x012F` | `ROOM_TYPE` |
| `0x02BC` | `SHAPE_ISLAND_OVERSIZE` |
| `0x001A` | `SHAPE_TO_SHAPE_SPACING` |
| `0x000D` | `SHAPE_TO_SMDPIN_SPACING` |
| `0x0030` | `SHAPE_TO_TESTPIN_SPACING` |
| `0x0039` | `SHAPE_TO_TESTVIA_SPACING` |
| `0x0012` | `SHAPE_TO_THRUVIA_SPACING` |
| `0x0046` | `SMDPIN_TO_BONDPAD_SPACING` |
| `0x000A` | `SMDPIN_TO_SMDPIN_SPACING` |
| `0x002B` | `SMDPIN_TO_TESTPIN_SPACING` |
| `0x0035` | `SMDPIN_TO_TESTVIA_SPACING` |
| `0x000B` | `SMDPIN_TO_THRUVIA_SPACING` |
| `0x00D7` | `SN_BBV_TO_BBV_SPACING` |
| `0x00DB` | `SN_BBV_TO_LINE_SPACING` |
| `0x00DC` | `SN_BBV_TO_SHAPE_SPACING` |
| `0x00D9` | `SN_BBV_TO_SMDPIN_SPACING` |
| `0x00DD` | `SN_BBV_TO_TESTPIN_SPACING` |
| `0x00DE` | `SN_BBV_TO_TESTVIA_SPACING` |
| `0x00D8` | `SN_BBV_TO_THRUPIN_SPACING` |
| `0x00DA` | `SN_BBV_TO_THRUVIA_SPACING` |
| `0x00FA` | `SN_BONDPAD_TO_BBV_SPACING` |
| `0x00F7` | `SN_BONDPAD_TO_BONDPAD_SPACING` |
| `0x00F8` | `SN_BONDPAD_TO_LINE_SPACING` |
| `0x0117` | `SN_BONDPAD_TO_MVIA_SPACING` |
| `0x00F9` | `SN_BONDPAD_TO_SHAPE_SPACING` |
| `0x00FB` | `SN_BONDPAD_TO_TESTPIN_SPACING` |
| `0x00FC` | `SN_BONDPAD_TO_TESTVIA_SPACING` |
| `0x00F6` | `SN_BONDPAD_TO_THRUVIA_SPACING` |
| `0x0108` | `SN_HOLE_TO_HOLE_SPACING` |
| `0x0106` | `SN_HOLE_TO_LINE_SPACING` |
| `0x0104` | `SN_HOLE_TO_PIN_SPACING` |
| `0x0107` | `SN_HOLE_TO_SHAPE_SPACING` |
| `0x0105` | `SN_HOLE_TO_VIA_SPACING` |
| `0x00D4` | `SN_LINE_TO_LINE_SPACING` |
| `0x00D5` | `SN_LINE_TO_SHAPE_SPACING` |
| `0x00CF` | `SN_LINE_TO_SMDPIN_SPACING` |
| `0x00E4` | `SN_LINE_TO_TESTPIN_SPACING` |
| `0x00EA` | `SN_LINE_TO_TESTVIA_SPACING` |
| `0x00CB` | `SN_LINE_TO_THRUPIN_SPACING` |
| `0x00D2` | `SN_LINE_TO_THRUVIA_SPACING` |
| `0x0112` | `SN_MVIA_TO_BBV_SPACING` |
| `0x0113` | `SN_MVIA_TO_LINE_SPACING` |
| `0x010E` | `SN_MVIA_TO_MVIA_SPACING` |
| `0x0114` | `SN_MVIA_TO_SHAPE_SPACING` |
| `0x0110` | `SN_MVIA_TO_SMDPIN_SPACING` |
| `0x0115` | `SN_MVIA_TO_TESTPIN_SPACING` |
| `0x0116` | `SN_MVIA_TO_TESTVIA_SPACING` |
| `0x010F` | `SN_MVIA_TO_THRUPIN_SPACING` |
| `0x0111` | `SN_MVIA_TO_THRUVIA_SPACING` |
| `0x00D6` | `SN_SHAPE_TO_SHAPE_SPACING` |
| `0x00D0` | `SN_SHAPE_TO_SMDPIN_SPACING` |
| `0x00E5` | `SN_SHAPE_TO_TESTPIN_SPACING` |
| `0x00EB` | `SN_SHAPE_TO_TESTVIA_SPACING` |
| `0x00D3` | `SN_SHAPE_TO_THRUVIA_SPACING` |
| `0x00F5` | `SN_SMDPIN_TO_BONDPAD_SPACING` |
| `0x00CD` | `SN_SMDPIN_TO_SMDPIN_SPACING` |
| `0x00E1` | `SN_SMDPIN_TO_TESTPIN_SPACING` |
| `0x00E8` | `SN_SMDPIN_TO_TESTVIA_SPACING` |
| `0x00CE` | `SN_SMDPIN_TO_THRUVIA_SPACING` |
| `0x00DF` | `SN_TESTPIN_TO_TESTPIN_SPACING` |
| `0x00E3` | `SN_TESTPIN_TO_TESTVIA_SPACING` |
| `0x00E0` | `SN_TESTPIN_TO_THRUPIN_SPACING` |
| `0x00E2` | `SN_TESTPIN_TO_THRUVIA_SPACING` |
| `0x00E6` | `SN_TESTVIA_TO_TESTVIA_SPACING` |
| `0x00E7` | `SN_TESTVIA_TO_THRUPIN_SPACING` |
| `0x00E9` | `SN_TESTVIA_TO_THRUVIA_SPACING` |
| `0x00F4` | `SN_THRUPIN_TO_BONDPAD_SPACING` |
| `0x00CC` | `SN_THRUPIN_TO_SHAPE_SPACING` |
| `0x00C9` | `SN_THRUPIN_TO_SMDPIN_SPACING` |
| `0x00C8` | `SN_THRUPIN_TO_THRUPIN_SPACING` |
| `0x00CA` | `SN_THRUPIN_TO_THRUVIA_SPACING` |
| `0x00D1` | `SN_THRUVIA_TO_THRUVIA_SPACING` |
| `0x02BD`, `0x02BE` | `SOLDERMASK_ALIGNMENT` |
| `0x02EE`, `0x02EF`, `0x02F0` | `SOLDERMASK_CLINE_SPACING` |
| `0x02F1` | `SOLDERMASK_SHAPE_SPACING` |
| `0x02BF`, `0x02C0`, `0x02C1` | `SOLDERMASK_SPACING` |
| `0x0029` | `TESTPIN_TO_TESTPIN_SPACING` |
| `0x002D` | `TESTPIN_TO_TESTVIA_SPACING` |
| `0x002A` | `TESTPIN_TO_THRUPIN_SPACING` |
| `0x002C` | `TESTPIN_TO_THRUVIA_SPACING` |
| `0x02C4` | `TESTPOINT_ALLOW_UNDER` |
| `0x0033` | `TESTVIA_TO_TESTVIA_SPACING` |
| `0x0034` | `TESTVIA_TO_THRUPIN_SPACING` |
| `0x0036` | `TESTVIA_TO_THRUVIA_SPACING` |
| `0x0045` | `THRUPIN_TO_BONDPAD_SPACING` |
| `0x0007` | `THRUPIN_TO_SHAPE_SPACING` |
| `0x0004` | `THRUPIN_TO_SMDPIN_SPACING` |
| `0x0003` | `THRUPIN_TO_THRUPIN_SPACING` |
| `0x0005` | `THRUPIN_TO_THRUVIA_SPACING` |
| `0x0010` | `THRUVIA_TO_THRUVIA_SPACING` |
| `0x0215` | `TOTAL_ETCH_LENGTH` |
| `0x02C3` | `TPLOC_CMP_SPACING` |
| `0x02C2` | `TPPAD_CMP_SPACING` |
| `0x0262` | `TS_ALLOWED` |
| `0x0303` | `VIA_AT_SMD` |
| `0x0304` | `VIA_AT_SMD_FIT` |
| `0x0305` | `VIA_AT_SMD_THRU` |
| `0x0269` | `VIA_LIST` |

## 22.4 Codes without a known name

Tables also hold the codes below, which have no name in §22.3. Their items use the same layout. **Unknown.** Their names. The codes:

`0x0008`, `0x000E`, `0x0013`–`0x0015`, `0x0018`–`0x0019`, `0x001B`–`0x001C`, `0x0024`–`0x0026`, `0x0031`, `0x003A`–`0x003C`, `0x004B`–`0x004D`, `0x0069`–`0x006B`, `0x0096`–`0x009B`, `0x00B4`–`0x00B6`, `0x012D`, `0x014A`–`0x0163`, `0x0168`–`0x016D`, `0x0190`–`0x01A6`, `0x01A8`–`0x01AA`, `0x01F5`, `0x01FA`–`0x01FE`, `0x0200`, `0x0205`–`0x0206`, `0x020B`–`0x020C`, `0x020E`–`0x0214`, `0x0219`, `0x021B`–`0x0221`, `0x0224`–`0x022C`, `0x022E`–`0x0232`, `0x0234`–`0x023C`, `0x0259`–`0x025A`, `0x025D`–`0x025F`, `0x0263`–`0x0268`, `0x026A`–`0x026D`, `0x028B`–`0x028D`, `0x02B9`–`0x02BB`, `0x02C5`, `0x02F2`–`0x02F3`, `0x02FB`, `0x02FD`–`0x02FE`, `0x0300`–`0x0301`, `0x030C`, `0x0310`, `0x0384`–`0x0393`, `0x0395`–`0x03D9`, `0x03DB`, `0x082A`–`0x082B`, `0x0A09`, `0x0A1B`–`0x0A1C`, `0x0A5B`, `0x0A5D`–`0x0A60`, `0x0AE3`, `0x0AE5`–`0x0AEA`, `0x0B31`–`0x0B35`, `0x0B40`–`0x0B48`, `0x0B5E`–`0x0B63`, `0x0C80`–`0x0C81`.

---

# 23. Verification evidence and additions

This section holds the verification evidence behind the sections above, with 16.x layouts and property codes. Each item names the section it belongs to.

## 23.1 Verification evidence

**Layout geometry (§7, §8, §11).** Checked against KiCad 10's Allegro importer, run as a separate program, on ten public boards (one 16.4, three 16.6, one 17.2, five 17.4) and 61 further boards (five 16.4, seven 16.5, thirty 16.6, twelve 17.2, six 17.4, one 23.1). On every board, every named component's position and side, every pad's position, size and net, every track segment, every arc (centre and direction) and every via (position, drill, net) agree. The only differences are KiCad's own: it names nets and parts it cannot resolve (Net_<n>, UNK...), lists mounting-hole pads under other pin names, and drops the routing of one net on the 23.1 board. On BeagleBone Black RevC (17.2), the components, their values and device types, and the TOP and BOTTOM routing of the nets checked also agree with the board's IPC-2581 export. Arc centres and directions were checked on 16.5, 17.4 and 23.1 boards.

**Framing (§1.1, §1.4, §4.3, §5a.3).** Walking 222 distinct board files block by block covered every family from g13.0C to g16.01 (Allegro 16.4 to 25.1), among them 4 g14.14, 19 g15.00, 20 g15.02 and 10 g16.01 boards. Every walk ends exactly at the end of the block stream, no key repeats, and on every 17.2 and later board the block and string count equals the header object count. The one g13.00 board seen (16.0) does not frame. g13.00 and g13.04 sizes stay unverified; g13.0C, g13.10 and g13.15 sizes are verified (§4.3).

**16.x offsets (§5a to §12, g13 columns).** Every 16.x offset below agrees with the † g13 columns and is verified by the KiCad comparison:
- 0x2D: side `+0x02`, component `+0x0C`, rotation `+0x18`, x,y `+0x1C`/`+0x20`, first pad `+0x28`.
- 0x32: next pad `+0x14`, 0x0D `+0x20`.
- 0x0D: x,y `+0x10`/`+0x14`, padstack `+0x18`, rotation `+0x24`.
- 0x1B: first branch `+0x18`. 0x05: first segment `+0x30`.
- Segments: width `+0x14`, endpoints `+0x18`..`+0x24`. 0x01: centre `+0x28`/`+0x30`.
- 0x33: x,y `+0x18`/`+0x1C`, padstack `+0x24`.
- 0x14: first segment `+0x14`. 0x24: corners `+0x14`..`+0x23`. 0x0E: corners `+0x1C`..`+0x2B`, rotation `+0x38`.
- 0x28: flags `+0x14`, first void `+0x1C`, ring `+0x20`. 0x34: ring `+0x14`.
- 0x30: block byte `+0x14`, rotation `+0x24`. 0x31: owner `+0x08`, anchor `+0x0C`/`+0x10`, length `+0x16`, text `+0x18`. Text-block rows: 32 bytes from `+0x1C`, height at row `+0x08`.
- 0x2B: name word 2, next definition word 8, first 0x2D instance word 9 (as g14.04+).
- 0x06: device type word 3, first 0x03 field word 8 (as g14.04+).
- 0x07: next instance of the same part word 2 (the chain ends at the 0x06), refdes string id word 5.
- 16.x footprint pins are reached through a placed instance's pads.

**0x03 on g13 (§13.1).** The g13.xx layout ([0x03|code<<16][key][next], then [subtype|length<<16] and the value; owner and auxiliary words added from g14.04) is confirmed on 16.x boards: part values (code 2 on 0x06) read correctly.

**Text (§7.4).** On BeagleBone Black RevC (17.2) all 694 board texts, and on CC13xxEM (16.6) all 29, agree with KiCad's import in string, position, rotation, height and justification. KiCad anchors text 0.45 of its height higher than the stored anchor.

**Padstacks (§10.3, §10.6).** Plating is byte `+0x1E` (byte 2 of word 7), bit `0x20` set = plated hole. On BeagleBone Black every padstack's drill and plating (116 holes) and its regular, antipad and thermal figure on every layer (2,280 figures) equal the PadStackDefs of the board's IPC-2581 export; this also confirms per-layer sub-slot 1 as the thermal relief. The bit names every non-plated padstack across the files examined by name (MTG, NPTH, NP...). The IPC-2581 export writes ovals with the long side as width.

**Shapes (§8.11, §8.12).** Dynamic fills (flags 0x101) and teardrops (0x1001, 0x3001) are owned (word 3) by their net's 0x04 branch, like static pours, so every copper shape is reached from its net. A shape's area is its ring's area less its voids; an arc adds the circular segment between its chord and its sweep. On BeagleBone Black's TOP and BOTTOM layers every net's shape area agrees within 0.5% with the IPC-2581 copper contours (407 net and layer pairs, 886.9 mm² in all).

**Cross-section (§9.8).** The thickness of every layer equals the embedded Constraint Manager XML on twelve 17.2 boards; the 17.4 header (extra zero word, rows from `+0x24`) was observed on six boards. Tentative: the two doubles after the thickness (`+0x44` in a 108-byte row) are the thickness tolerances.

**0x1D (§14.2).** The ALLOW_ON_ETCH_SUBCLASS and PAD_PAD_DIRECT_CONNECT bytes were verified on 744 layer records, where TS_ALLOWED was ANYWHERE on all of them. The eleven length slots were verified on every layer of three boards. The set's property chain head (w4) holds the 0x037 schematic-path field.

**0x2C (§5b.15, §14.11).** Kind 0x04 with byte 3 = 1 (u16 subtype 0x0104) is a Bus (observed; Constraint Manager XML has a matching Bus object). Other kinds include drill legends, wire profiles and room-like objects. Net-class members through 0x37 were verified on four boards, diff-pair members through 0x26 on three. The names of kinds 0x06, 0x15, 0x16, 0x02 and 0x03 were verified against the XML.

**Films and DRC (§15.1, §15.3).** Films (0x38, 0x39, 0x3A) read correctly on 16.x boards too. About 8% of DRC markers seen carry a check code with no known name. Example: a PACKAGE_PACKAGE marker sits on the edge of one part's place bound inside another's.

## 23.2 Additions

**End of stream (§2.9, §4.6).** The end-of-stream word (0x18C; 0x28 from g15.00) is 0 when the file holds no attachments; the stream then runs to the end of the file.

**Unknown revision byte (§1.4).** An alternative rule that worked on every file seen: read a revision byte outside the table with the first family of its generation that frames the file exactly.

**0x2A (§9.6).** g13.0C (16.4) entry, 36 bytes: a 32-byte inline subclass name, then a flags word. From g13.10 (16.5) the entry is [name string id][flags][0]. ETCH entries without bit 0x8000 are the planes; the IPC-2581 export calls them PLANE.

**Placement (§11.5).** A bottom-side part's rotation as IPC-2581 reports it is 360 minus the stored rotation.

**Board outline (§8.10, §2.5).** The outline is drawn on BOARD GEOMETRY (class 1) by 0x14 lines, 0x28 shapes and 0x24 rectangles: DESIGN_OUTLINE (0xEA) when present, else OUTLINE (0xFD). BOARD GEOMETRY 0xEF holds regions that split the board, not its edge. Board-level pieces are owned by the header-list sentinel (list 4 for lines, list 7 for shapes and rectangles). A board without board-level pieces draws its outline through a mechanical symbol: a placed footprint without a refdes. Footprints with a refdes (connectors) also draw outline pieces; those are not the board edge. Pieces join end to end into contours, reversing a piece and its arc's direction where needed. The largest is the edge, even when open, since some boards leave a gap where a connector draws a notch; other closed contours are cutouts, mounting holes and panel rails. Verified: BeagleBone Black RevC matches its IPC-2581 Profile point for point with arc centres and directions; CC13xxEM matches KiCad's Edge.Cuts; on 63 of 68 boards with parts an outline is found and holds every part but the odd overhanging connector, and the other five draw none.

**0x1E (§14).** On the boards read, every 0x1E named an electrical constraint set and carried its delay and diff-pair rules.

## 23.3 Property codes (§14.7)

**How the codes were named.** From boards that embed their Constraint Manager database. Values: a code's values single out one XML attribute on every object that holds both, across boards. Order: the XML lists an object's attributes in the order of its 0x03 chain, first to last or reversed (most electrical sets); an object edited after creation can differ. A chain counts as lined up with its XML when both hold the same number of attributes (set assignments and the schematic path are references in the XML and are left out), at least three already named codes sit at their own names, and every value is equal position by position. Each unnamed code in such a chain takes the name at its position; a name is kept only when every lined-up chain gives the same one.

**Codes not in §14.7** (code, name, form, evidence):

```text
0x03A TOPOLOGY_TEMPLATE_REVISION 0x68 VERIFIED
0x03C STUB_LENGTH 0x66 VERIFIED (order on 9 electrical sets; values on 12 of 13 sets, 5 boards)
0x055 MIN_LINE_WIDTH 0x66 (unverified)
0x058 MIN_BVIA_GAP 0x66 VERIFIED (values on 7 regions, 4 boards)
0x05B VIA_LIST 0x68 OBSERVED
0x066 DIFFP_NECK_GAP 0x66 HEURISTIC (one match)
0x068 DIFFP_COUPLED_PLUS 0x66 HEURISTIC (plus and minus held equal values)
0x069 DIFFP_COUPLED_MINUS 0x66 HEURISTIC
0x06A MIN_NOISE_MARGIN 0x68, two values with units, high then low (XML writes numbers without units) VERIFIED (order on 3 electrical sets, 2 boards)
0x06C DIFFP_MIN_SPACE 0x66 VERIFIED (values on one electrical set and one net of a fixture board, §24.7)
0x06D DIFFP_GATHER_CONTROL 0x64: 0 INCLUDE, 1 IGNORE. VERIFIED (values on 67 objects; order on 44 objects, 12 boards)
0x070 MIN_FIRST_SWITCH 0x68, pin:pin:value:value with units (XML MIN_FIRST_SWITCH_CNS) VERIFIED (order, 3 sets, 2 boards)
0x071 MAX_FINAL_SETTLE 0x68, as 0x070 (XML MAX_FINAL_SETTLE_CNS) VERIFIED (order, 3 sets, 2 boards)
0x078 RATSNEST_SCHEDULE 0x64: 0 MIN_TREE, 1 MIN_DAISY_CHAIN, 5 TEMPLATE, 6 POWER_AND_GROUND; 2-4 unseen, following Allegro's order (min spanning tree, min daisy chain, source-load daisy chain, star, far-end cluster, template, power and ground). VERIFIED (values on 827 of 832 sets, Xnets and nets; order on 572 objects, 12 boards; two Xnets on one board read 0 where the archive says MIN_DAISY_CHAIN)
0x07C DIFFP_UNCOUPLED_LENGTH 0x66 VERIFIED (value on one electrical set, one board; no fixture archive states it, §24.7)
0x0D3 IMPEDANCE_RULE 0x68, pin:pin:target:tolerance (XML splits it into IMPEDANCE_RULE_CNS and IMPEDANCE_RULE_CNS_TOL) HEURISTIC (one set)
0x0E6 NET_SCHEDULE 0x64: 0 DO_NOT_VERIFY, 1 VERIFY. VERIFIED (values on 34 objects, 5 boards; order on 15)
0x173 MAX_LINE_WIDTH 0x66 (unverified)
0x25F SAME_NET_SPACING_CONSTRAINT_SET 0x6A, on regions. VERIFIED (equals the region's <r K="46"> reference on 2 regions, 2 boards)
0x62D CDS_SKILL_DEFINED 0x65 presence (XML writes 1). VERIFIED (on all 450 diff pairs, net classes and physical sets that carry it; order on 388)
```

**Details for codes §14.7 already has.** 0x049 is `pin:pin:min:max`, with `AD:AR` meaning all drivers and receivers. 0x063 is `group:scope:pin:pin:delta:tolerance`. 0x05C verified on 3 objects, 3 boards. 0x1FB verified on 2 nets and 1 Xnet, 3 boards; an override on nets, Xnets and net classes. 0x1A0 and 0x1A1 verified. 0x077 observed; **Unconfirmed:** net schedule.

**Spacing code blocks** (0x66 lengths on regions, Xnets, nets, net classes):

```text
0x1CE-0x1DC through pin, SMD pin, through via, line, shape: each kind with itself and the kinds after it
0x1DD-0x1E4 blind/buried via with itself, the five kinds above, test pin, test via
0x1E5-0x1F1 test pin, then test via, each with itself, the other kinds, shape last
0x1F2-0x1FA bond pad
0x220-0x24C same-net (SN_) rules = codes of 0x1CE-0x1FA plus 0x52 (0x22D SN_LINE_TO_SHAPE_SPACING = 0x1DB + 0x52)
0x251-0x255 hole
0x268-0x271 microvia
0x272-0x27B same-net microvia = codes of 0x268-0x271 plus 0x0A (0x278 SN_MVIA_TO_SHAPE_SPACING = 0x26E + 0x0A)
```

**Spacing codes not in §14.7** (all names end in _SPACING; unmarked ones are named by order):

```text
0x1CE THRUPIN_TO_THRUPIN (order); 0x1D0 THRUPIN_TO_THRUVIA (order); 0x1D1 LINE_TO_THRUPIN (order); 0x1D2 THRUPIN_TO_SHAPE (values, order); 0x1D4 SMDPIN_TO_THRUVIA (order); 0x1D6 SHAPE_TO_SMDPIN (values, order); 0x1D7 THRUVIA_TO_THRUVIA (order); 0x1D9 SHAPE_TO_THRUVIA (order); 0x1DC SHAPE_TO_SHAPE (values, order); 0x1DD BBV_TO_BBV (values, order); 0x1DE BBV_TO_THRUPIN; 0x1DF BBV_TO_SMDPIN; 0x1E0 BBV_TO_THRUVIA; 0x1E2 BBV_TO_SHAPE; 0x1E3 BBV_TO_TESTPIN; 0x1E4 BBV_TO_TESTVIA; 0x1E5 TESTPIN_TO_TESTPIN; 0x1E6 TESTPIN_TO_THRUPIN; 0x1E7 SMDPIN_TO_TESTPIN; 0x1E8 TESTPIN_TO_THRUVIA; 0x1E9 TESTPIN_TO_TESTVIA; 0x1EA LINE_TO_TESTPIN; 0x1EB SHAPE_TO_TESTPIN; 0x1EC TESTVIA_TO_TESTVIA; 0x1ED TESTVIA_TO_THRUPIN; 0x1EE SMDPIN_TO_TESTVIA; 0x1EF TESTVIA_TO_THRUVIA; 0x1F1 SHAPE_TO_TESTVIA (values, order); 0x1F5 BONDPAD_TO_THRUVIA; 0x1F6 BONDPAD_TO_LINE; 0x1F7 BONDPAD_TO_SHAPE (values, order); 0x1F8 BONDPAD_TO_BBV; 0x1F9 BONDPAD_TO_TESTPIN; 0x1FA BONDPAD_TO_TESTVIA; 0x22D SN_LINE_TO_SHAPE (values, one region); 0x253 HOLE_TO_LINE (values, order); 0x268 MVIA_TO_MVIA; 0x269 MVIA_TO_THRUPIN; 0x26A MVIA_TO_SMDPIN; 0x26B MVIA_TO_THRUVIA; 0x26C MVIA_TO_BBV (values, order); 0x26E MVIA_TO_SHAPE; 0x26F MVIA_TO_TESTPIN; 0x270 MVIA_TO_TESTVIA; 0x271 BONDPAD_TO_MVIA; 0x278 SN_MVIA_TO_SHAPE (values, order).
```

**Evidence for spacing codes §14.7 names.** 0x1D3, 0x1D5 and 0x1E1 named by values and order; 0x1D8, 0x1DB and 0x1F0 by order; 0x1DA LINE_TO_LINE heuristic (it sits at its name in every lined-up chain); 0x26D by order, and it differs from the archive on one region. The ordering chains were Xnets and regions on 5 boards; each spacing name agrees in value with the XML on 4 to 32 objects.

**Codes still unnamed, with what is known:**

```text
0x1CF regions: layout gives THRUPIN_TO_SMDPIN_SPACING
0x1F2-0x1F4 regions: BONDPAD_TO_BONDPAD, SMDPIN_TO_BONDPAD, THRUPIN_TO_BONDPAD in unknown order
0x225, 0x228 regions: +0x52 rule gives SN_SMDPIN_TO_SMDPIN, SN_SHAPE_TO_SMDPIN
0x227, 0x22C regions: SN_LINE_TO_SMDPIN at 0x227 and SN_LINE_TO_LINE at 0x22C (reverse order of their one object, and the +0x52 rule)
0x22F-0x236, 0x24A regions, net classes: SN_BBV_TO_BBV..SN_BBV_TO_TESTVIA and SN_BONDPAD_TO_BBV by the +0x52 rule
0x251, 0x252, 0x254, 0x255 regions: with 0x253, HOLE_TO_HOLE, HOLE_TO_PIN, HOLE_TO_VIA, HOLE_TO_SHAPE in unknown order
0x272-0x277, 0x279-0x27B regions: SN_MVIA_TO_MVIA..SN_BONDPAD_TO_MVIA by the +0x0A rule
0x1FD regions: integer, no XML counterpart
0x28D diff pairs: presence flag, no XML counterpart
0x38C, 0x425, 0x426 electrical sets: integers, no XML counterpart
0x39C, 0x39D, 0x3A0, 0x3B0, 0x3B1, 0x3B4, 0x3CE, 0x41B, 0x42A, 0x443, 0x45A, 0x6CB, 0x6CC, 0x6F1 electrical sets: lengths; their sets have no XML counterpart on the boards read
```

## 23.4 Constraint Manager archives and XML (§14.12)

The archive and XML format is in [cadence-constraint-manager.md](cadence-constraint-manager.md).

---

# 24. The board as a Universal Board

How the reader states an Allegro board in the terms of the [Universal Board schema](schemas/universal-board.md). Each rule gives the evidence it rests on. The fixture boards are the twelve `.brd` files under `test/fixtures/cadence` (eleven distinct boards: 16.4, 16.6, 17.2, 17.4 and 23.1).

## 24.1 Lengths and angles

- A length is the file's integer count of database units times the unit, in micrometres, with floating-point noise below a picometre removed. Nothing is rounded to a coarser step: a board in 0.01 mil units has coordinates such as `97964.752`.
- A component's `rotation` is the angle its `0x2D` holds (§11), unchanged, on both sides of the board.

## 24.2 Layers

- **Copper** layers are the entries of the ETCH list with a conductor or plane flag (§9.6), named as the list names them. `plane` follows the plane flag.
- **`unconnectedPads`.** A copper layer states `unconnectedPads: false` when its ETCH entry has bit `0x200` (§9.6), from g14.04 on (no 16.x board sets the bit, and its padstacks' `+0x21` is not decoded), and when a film lists `ETCH/` and its name and every film that does has byte `+0x2E` of its `0x39` at 0 (§15.1). A padstack whose `+0x21` is 1 (§10.3) states `unconnectedPads: true`, from g14.04 on; on the 16.x boards the byte is not decoded and no fixture board needs it. The 20 inner copper layers of the five Seeed fixture boards state it from the ETCH bit. Six layers of the fixture boards state it from their films: `LYR2-GND`, `LYR3-SIG`, `LYR4-SIG` and `LYR5-PWR` of `BeagleBoard-xM`, `LYR2_GND` and `LYR5_PWR` of `BeagleBone-Black`. The other copper layers do not: none has the ETCH bit, and each is on a film with the byte at 1 or on no film. The key removes nothing: the padstacks, pins and vias of the board are stated in full. This is a fact of the board's films, which another file of the same board need not hold: the IPC-2581 export of `BeagleBone-Black`, which holds the two outer copper layers of the board, says of no layer that its pads are left out.
- **The stackup** comes from the cross-section (§14), when the board has one whose conductor and plane rows are as many as the copper layers. Its `SURFACE` rows (air) are left out. Every other row that is not copper is a `dielectric` with the thickness, material, dielectric constant and loss tangent the row states. A cross-section row has no name. A row between two copper layers takes the name the ETCH list gives a non-copper entry at that place, where the board lists its dielectrics there (`dune-gps-interface-board`: 15 named dielectrics). Any other row is named `dielectric 1`, `dielectric 2`, … from the top. A board with no usable cross-section (every 16.x board) lists the ETCH list's entries alone, with no thickness.
- The two cross-section rows of `dune-gps-interface-board` with material `SOLDERMASK`, outside the outer copper layers, have a row type this reader does not name. They are `dielectric` layers with that material. **Unknown:** the type code of a soldermask row.
- **Every other layer** is named `CLASS/SUBCLASS`, as Allegro shows it. Only the layers something is drawn on are listed, and the counterpart of each, in the order of the class and subclass lists (§9). Type: a subclass with `SOLDERMASK` in its name is `soldermask`, `PASTEMASK` is `paste`, `SILKSCREEN` or `AUTOSILK` is `silkscreen`; `BOARD GEOMETRY/OUTLINE`, `DESIGN_OUTLINE` and `CUTOUT` are `outline`; any other is `drawing`.
- **`opposite`.** Copper layer k of n is the opposite of layer n + 1 − k. A subclass named after a copper layer has the same counterpart within its class. A subclass whose name ends in `TOP` or `BOTTOM` has the subclass with the other ending, when the class has it.

## 24.3 Components, footprints and the placement rule

- A component is a placed symbol with a reference designator. Its footprint is its symbol definition (`0x2B`), and the footprint's pads are the definition's pins.
- **Evidence for the placement rule.** Each footprint pad, placed by the schema's rule (mirror left to right on the bottom, replace each layer by its opposite, turn by `rotation`), was compared with the `<Pad>` Allegro's own IPC-2581 export of `BeagleBone-Black` states for the same pin and layer: all 1,903 pads on the two outer layers agree in position, layer and padstack, 775 of them on the bottom. `src/boards/allegro/document.test.ts` repeats the comparison.
- **A placed copy can differ from its definition.** A placed symbol owns its own copies of the definition's lines and shapes, in board coordinates, and the two are not always equal. On `BeagleBone-Black` the definitions draw 1,428 of their silkscreen lines 127 µm wide (counted once per placed copy), while 1,793 of the 1,817 silkscreen lines the placed copies own have width 0; and the copies own 2,427 `MANUFACTURING/AUTOSILK_*` lines no definition has. So the placed copies are what the board draws.
- **Footprint drawings.** A line or shape of a definition is a drawing of the footprint when every placed copy of that footprint draws it where the placement rule puts it: same layer (its opposite on the bottom), same width, same points to within one database unit. A closed path may start at another corner or run the other way, and a circle may start at another point. Everything else a placed copy draws is a board drawing at its real position. On the eleven boards, 96,438 of the 103,054 lines and shapes that placed symbols own are stated by their footprint; the rest are board drawings.
- **Texts.** Every text is a board drawing at its real position, also a text a placed symbol owns (its reference designator, value or device type label). A footprint's drawings hold no text: 64,267 texts on the eleven boards.
- **A symbol with no reference designator** (a mounting hole, a fiducial, a logo) is not a component. Its pads are vias under the net they are on (the empty name for none), and its drawings are board drawings: 30 such pads on the eleven boards. Seven of them are on the bottom side; a padstack that does not read the same from both sides gets a second entry, `<name> (mirrored)`, with every layer replaced by its opposite and every figure mirrored.
- A definition no component uses, and a padstack nothing on the board uses, are left out.
- **Unknown:** how an embedded component that faces down (side code 2, §11) is to be mirrored. No fixture board has one.

## 24.4 Padstacks

- A pad figure (§10.6) is stated as: circle → `circle`; square and rectangle → `rectangle`; oblong → `oval`; rounded rectangle with all four corners rounded → `roundrect`; a rounded rectangle with some corners, a chamfered rectangle, a custom shape and a flash → `polygon`; a donut → a round `polygon` with a round void.
- **Unconfirmed:** an octagon is drawn as a regular octagon in its box. No fixture board has an octagon or a donut figure.
- The soldermask and pastemask figures (fixed slots 14 to 17; §10.4 before g14.04) are pads on `PIN/SOLDERMASK_TOP`, `PIN/SOLDERMASK_BOTTOM`, `PIN/PASTEMASK_TOP` and `PIN/PASTEMASK_BOTTOM` for a padstack a pin uses, and on the same subclasses of `VIA CLASS` for a padstack a via uses. A padstack both use has the figure on both. Allegro keeps the two apart: the soldermask films of `BeagleBone-Black` and the top soldermask film of the CC13xx evaluation module list `PIN/SOLDERMASK_TOP` and no `VIA CLASS/SOLDERMASK_TOP`, and leave the vias covered (831 and 21 vias whose padstack has a soldermask figure) while opening the pins; the evaluation module's bottom film lists both and opens both. Padstacks keyed on `VIA CLASS` on the fixture boards with films: 3 on `BeagleBone-Black`, 4 on `BeagleBoard-xM`, 1 on `LAUNCHXL-CC1310`, 2 on the evaluation module, none on `CutiePi`; no padstack of those boards has a mask figure and is used by both a pin and a via.
- From g13.10 to g13.15 the figure of fixed slot 8 is a pad on `PIN/FILMMASKTOP` (§10.4), a layer of type `drawing`. From g14.04 the film-mask slots are not read (§10.6).
- A plane whose ETCH entry has `0x800` (§9.6) is stated as `negative`, and each padstack states its `antipads` and `thermals` on the negative layers only, from its per-layer figures (§10.6). All 68 Gerber films the five boards with Gerbers ship state `Mode: Positive`, the films of their plane layers included, and none of those boards has the bit. A padstack mounted from the bottom has its antipads and thermals turned with its pads.
- A slotted hole is a `slot` with no `drill`. `plated: false` follows the plating flag (§10.3).
- **16.x boards.** A 16.x board's padstacks state no plating (§10.4): every hole is read as plated.

## 24.5 Copper

- A net's tracks, vias and shapes are the items of its branches (§12). A solid shape is a pour with its voids. A shape that is not solid is a track along its outline, with the outline's width, and its hatch lines (§8.6) as further tracks. No fixture board has a hatched copper shape, so the hatch lines are **Unconfirmed** as tracks.
- Copper of the nets with no name is under the empty name.
- A track or via that a `0x2B` definition owns is a template, not copper of the board: each placed copy is on its net. `BeagleBone-Black` has 100 such vias and 96 such tracks, and its track and via counts without them equal KiCad's reading of the board (§23.1).

## 24.6 Drawings

- A line is a stroked path with the width of its first segment. A solid shape or filled rectangle is an area with its voids. A shape or rectangle that is not solid is a stroked path along its outline.
- On an `outline` layer every closed figure is an area: a board edge drawn as separate lines is joined end to end first. Pieces that do not close stay lines.
- A text states its block's character height, width and spacing and its photoplot width as `lineWidth` (§7.7). `shapes` is the lines that draw it, from the stroke font of §7.8, each `lineWidth` wide. A text holding a character the table lacks has no `shapes`, never a part of them. A text of a block whose photoplot width is 0 states `lineWidth` 0 and strokes of width 0, as the file does: the width such a text is plotted with is a setting of each film, not of the board, and only the film comparison of §24.8 takes it, from the film's header (8,908 of the 206,921 lines compared there).

## 24.7 Rules

`rules` comes from the constraint blocks of the board file (§14), decoded from g14.04. A 16.x board has no `rules`. Evidence is the seven fixture boards with a decoded database.

- **A constraint set is resolved, and its name is not kept.** An object's values are its sets', then its own, which override them: 10 objects set a value their set also sets (the buses `FMC[0..110]` and `CLK_TO_SFP[0..11]` of `dune-gps-interface-board`, line width 0.2032 over their set's 0.3302; 8 nets of `BeagleBone-Black`). Every `PHYSICAL_CONSTRAINT_SET` (631) and `ELECTRICAL_CONSTRAINT_SET` (104) reference names a set the board holds.
- **`defaults`** is the physical set named `DEFAULT`; all seven boards have one.
- **Rule values.** `MIN_LINE_WIDTH` is `minTrackWidth`, `MAX_LINE_WIDTH` is `maxTrackWidth`, `DIFFP_PRIMARY_GAP` is `diffPairGap`, `DIFFP_MIN_SPACE` is `minDiffPairGap`, `DIFFP_UNCOUPLED_LENGTH` is `maxUncoupledLength`, `MIN_NECK_WIDTH` is `minNeckWidth`, `MAXIMUM_NECK_LENGTH` is `maxNeckLength`, `DIFFP_NECK_GAP` is `diffPairNeckGap`: one number, or a map by copper layer where the values differ. A list holds one value per entry of the conductor list (§5b.13), its dielectric entries included: `dune-gps-interface-board`'s set `PCS1` gives 23 values for its 23 entries, and the one that differs (0.1524 against 0.3302) is entry 6, the inner signal layer `SIG`. The other six boards list only copper, 6 values for 6 layers. The value at a dielectric entry is not stated. For these eight a value of 0 is a rule not set and is left out; a value kept in `properties` keeps its text, a zero included. `VIA_LIST` is `viaPadstacks`, its names separated by `:`; each padstack it names is stated in `padstacks`. A name the board defines no padstack for is left out: 1 of the 40 names (`24C12D` on `reServer J2032`). An `IMPEDANCE_RULE` of the form `ALL:ALL:<n> Ohm:<tolerance>` gives `impedance`, and its text stays in `properties` for the tolerance, which is in percent on all 8 values.
- **The limits of a differential pair.** `DIFFP_MIN_SPACE` is the least spacing Allegro allows between the two lines of a pair, and `DIFFP_UNCOUPLED_LENGTH` the most length it allows them to run uncoupled. A physical set holds the first by layer (§14.2), and an electrical set, a net or a pair holds either as a field (§23.3). Evidence is the eight fixture boards with a decoded database, the seven above and `allegro-pc069c` (24.1).
  - `DIFFP_MIN_SPACE` equals the value the board's embedded Constraint Manager archive states in all 36 comparisons, an object that holds one in both, on 7 boards: 31 physical sets (the 3 of `allegro-pc069c` against each of its two archives), one electrical set and one net. 11 of the 36 are set, on 3 boards (`reServer J2032`, `dune-gps-interface-board`, `allegro-pc069c`); the other 25 are 0 on both sides. 165 more values have no archive value to compare, 161 of them set: the 160 nets and the electrical set of `dune-gps-interface-board`. On the 8 objects that set both, the minimum spacing is at most the primary gap on every layer, 36 layer values.
  - `DIFFP_UNCOUPLED_LENGTH` is on 43 of the 65 pairs of `dune-gps-interface-board`, 0.5080 mm (20 mil) on each, and on no other fixture board. No fixture archive states it. One further board examined does state it in its archive, on one electrical set, and the board holds the same value.
  - **Unverified:** no fixture object gets either value from two sources (345 values), so which of an electrical set, a physical set and the object itself governs is taken from the rule above and not shown for these two. No object holds an uncoupled length of 0; one would be left out as a rule not set.
  - **Where a line narrows.** `MIN_NECK_WIDTH` is the width a line may narrow to, `MAXIMUM_NECK_LENGTH` the longest stretch it may stay that narrow, and `DIFFP_NECK_GAP` the gap of a pair along such a stretch. A physical set holds all three by layer (§14.2). Each equals the value the embedded archive states for the same set in every comparison: 35, 34 and 34 on the 7 boards, of which 35, 16 and 11 are set. The test of `src/service/tools/board-rules.test.ts` repeats the comparison on the 18 physical sets of four fixture boards: 54 values, 33 of them set, each within 0.0001 mm of the archive's value in mils, with as many distinct values by layer as the archive has by kind of layer. `reServer J2032`'s set `85_OHM_DIFF` gives a neck length of 20000 mil on the signal layers and 6.5 mil on the two plane layers, and a neck gap of 6.5 mil on the plane layers alone, in the archive and in the board.
  - **Unverified:** a neck value an object holds itself has no archive value to compare, because the archives of these boards state sets only. That is `MIN_NECK_WIDTH` on 176 nets and one bus (`BeagleBone-Black`, `dune-gps-interface-board`), and `DIFFP_NECK_GAP` on the one electrical set of `dune-gps-interface-board` (0.3429 mm, which its 65 pairs take). The name of that electrical set's field, code `0x66`, is the heuristic one of §23.3. `MAXIMUM_NECK_LENGTH` is also on 4 constraint regions, which the document does not state (area rules, counted in the board's note). A neck value of 0 is left out as a rule not set, as for the other lengths: 21 of the 54 set values compared are 0 on both sides, and no vendor output on these boards says what Allegro does with a zero.
  - **Stated as properties, under Allegro's names:** `DIFFP_COUPLED_PLUS` and `DIFFP_COUPLED_MINUS` (how far the gap may exceed or fall short of the primary gap and the pair still count as coupled). Each equals the archive's value in every comparison, 34 and 34 on the same 7 boards, of which 1 and 0 are set. Allegro has no width limit of a pair apart from the line widths of its physical set, and no greatest gap: `minDiffPairWidth`, `maxDiffPairWidth` and `maxDiffPairGap` are not stated for an Allegro board.
- **`properties`** holds every other named value under Allegro's own property name, as its text. A length the reader converts is written in millimetres (`0.1270 mm`); a delay or a length Allegro stores as text keeps its own unit (`1930 mil`, `1 ps`).
- **`nets`**: a net's own values. A bus or an Xnet with values is stated on each of its nets. **`netClasses`**, **`matchGroups`**: the members, an Xnet listed as its nets.
- **`diffPairs`**: all 662 pairs have two members, 12 of them Xnets, each listed as its nets. The file orders the two either way round: by name, the positive net is first on 296 pairs and the negative on 344. `positive` is the member the names mark so: compared without a trailing `_<digits>`, the two names differ in one character that is `P`/`N`, `+`/`-` or `P`/`M`, or one is the other with an `N` put in (`DDR_CLK`, `DDR_CLKN`). The names of the other 22 pairs do not say (all are generated names such as `N717833`); their first member is written as `positive`.
- Every net a rule names is a net of the board: 1,828 names on the seven boards.

Left out, and counted by the reader so a tool can say so:

- **Constraint regions** (area rules): 4 on two boards.
- **Spacing sets.** `SPACING_CONSTRAINT_SET` and `SAME_NET_SPACING_CONSTRAINT_SET` name a set on 121 objects: 113 counted here, and 8 on the constraint regions, which are counted as area rules. The reader does not read the spacing sets (§14.3), so the name stays in the object's `properties`.
- **Class-to-class rules** (§14.5): not read.
- **Values under a code with no name** (§14): dropped.

**Open:**

- Whether the file records which member of a pair is positive. No field read so far does.
- `dune-gps-interface-board`'s physical set `PCS1` is used by no object the reader decodes, so its values reach no rule.
- `BeagleBone-Black`'s one match group (`EMMC`) and 5 of the 16 net classes (`POE` twice, `CLS2`, `CSI0`, `CLK`) list no members in the blocks read. Whether they are empty in the design or their members sit in a block the reader does not read is not known.
- The order between an electrical set and a physical set, and between a bus or Xnet and its net: no object on the seven boards takes the same value from two of them, so no file shows which wins. The reader lets the physical set override the electrical one and the net override its bus or Xnet.

## 24.8 Checked against the Gerber films

Five fixture boards ship the Gerber films Allegro plotted from them: `BeagleBone-Black` (13 films), `CutiePi` (13, in two folders), the CC13xx evaluation module of `LAUNCHXL-CC1310` (13, in two folders), `LAUNCHXL-CC1310` (13) and `BeagleBoard-xM` (16), 68 films. `beaglebone-black-beagleboard` holds a second copy of the `BeagleBone-Black` board and films. `test/integration/board-render.test.ts` draws each film twice on one grid of 25 µm pixels, from the document and from the Gerber file, and counts the pixels one picture fills with no filled pixel of the other within one pixel. So two pictures that agree do so to within 25 to 50 µm: a figure 25 µm larger on each side, or a film shifted by 25 µm, can pass, and a shift of 50 µm fails.

**Each set is its board's.** Every film names its board file as `Layout Name`. The drill files state as many round holes as the document has drilled pads and vias on all five: 991 on `BeagleBone-Black`, 1,162 on `CutiePi`, 262 on the evaluation module, 613 on `LAUNCHXL-CC1310` and 1,646 on `BeagleBoard-xM`. A slotted hole is not a round hole: the drill files leave out the 10, 2 and 6 pads of slotted padstacks on `CutiePi`, `LAUNCHXL-CC1310` and `BeagleBoard-xM` (§10.4).

**What a film draws.** The header of a film lists its classes and subclasses. `ETCH/X` is the tracks, shapes and drawings of copper layer `X`; `PIN/X` the pads of placed components; `VIA CLASS/X` the pads of vias; any other `CLASS/SUBCLASS` the drawings of that layer. On a copper layer the document states `unconnectedPads: false` for (§24.2), the test leaves out the pads the schema's test names, and takes that from the document alone: the six films of those layers have no differing pixel. A closed figure on an outline layer is plotted as the line around it. A line of width 0 is plotted with the film's undefined line width, and left out when that width is 0 (films `L2` and `L3` of the evaluation module). The pad of a symbol with no reference designator is a via on no net in the document (§24.3), which cannot tell it from a real via on no net; the test draws such a pad on both `PIN` and `VIA CLASS` films, from the figure its padstack has on that class's layer (§24.4), and every film agrees with that. One film, `assembly_bot_mir` of the evaluation module, carries the instruction to mirror the image (`MIA1B0`); its coordinates are the board's own and agree with the document unmirrored, its 5 texts included.

**Result.** No film has a pixel that the document draws and the Gerber does not. 63 films have no differing pixel either way: all 26 copper films, all 20 mask and paste films, all 16 silkscreen and assembly films and the `fab2` drawing of `BeagleBoard-xM`. The other five are drill drawings (`fab` of `BeagleBone-Black`, `fab1` of `BeagleBoard-xM`, `drill` of the three others): they hold drill symbols and the drill chart, where the document states each hole and not the figure drawn for it, and the test holds each to the count of pixels measured.

**Layers a film lists that the document has no layer for.** The document lists only layers something is drawn on (§24.2). On films that agree: `BOARD GEOMETRY/PLATING_BAR` (`BeagleBone-Black`, `BeagleBoard-xM`), `DRC ERROR CLASS/LYR2-GND`, `LYR3-SIG` and `LYR4-SIG` (`BeagleBoard-xM`), `DEVICE TYPE/SILKSCREEN_TOP` and `DRAWING FORMAT/ANTENNA_GROUND` (`LAUNCHXL-CC1310`), `BOARD GEOMETRY/SOLDERMASK_*` and `PACKAGE GEOMETRY/SOLDERMASK_*` (`CutiePi`). On a drill drawing, where what the layer holds is not told apart from the gap: `MANUFACTURING/NCLEGEND-1-2` (evaluation module).

**Text is drawn.** A text is drawn from its `shapes` (§7.8) and compared like any line. With the texts drawn, the same 63 films have no differing pixel either way, the 16 silkscreen and assembly films included; before, a box around every text was ignored, up to 82% of what such a film draws. Of the pixels the two pictures fill, 2,457,930 lie on a drawn text, and none of them differs. The picture ends 1 mm outside the board outline, so a note beyond it is not in the picture. The test therefore also looks up each line of each text among the lines the film's file draws, wherever it lies (§7.8.3): 206,921 lines on 42 films, 141,011 of them with an end off the picture, and every one is a draw of its film, both ends within 2 µm and of the same width. One text on a film has no `shapes` (`[XX]` on the drill drawing of `CutiePi`), and a box around it is still ignored. Texts per board: `BeagleBoard-xM` 7,394, `BeagleBone-Black` 4,548, `CutiePi` 2,662, `LAUNCHXL-CC1310` 1,763, the evaluation module 457.

**Texts of definitions are not stated.** A text record owned by a symbol definition, or by a pad no placement holds, is a template and not an object of the board (§7.5), and no film draws one. Text records per board, all of them and those of placed objects: `BeagleBoard-xM` 9,126 and 7,394, `BeagleBone-Black` 5,510 and 4,548, `CutiePi` 3,560 and 2,662, `LAUNCHXL-CC1310` 2,385 and 1,763, the evaluation module 635 and 457, `reComputer Industrial J201` 8,145 and 6,883, `reComputer J202` 5,959 and 5,014, `reComputer J401` 6,194 and 5,265, `reServer Industrial J401` 10,519 and 9,086, `reServer J2032` 6,086 and 5,126, `dune-gps-interface-board` 6,148 and 5,457. Every stated text on a film's layers has strokes at its place on the film: 2,911 of 2,911. On the drill film of `CutiePi` 171 of the 172 notes of `BOARD GEOMETRY/DIMENSION` are drawn stroke for stroke where the document states them; the last holds `[` and `]`.

**Not covered.** The five Jetson carrier boards and `dune-gps-interface-board` ship no films.
