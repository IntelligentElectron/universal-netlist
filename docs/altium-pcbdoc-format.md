# Altium `.PcbDoc` file format

A specification of the binary PCB document that Altium Designer writes. Altium does not publish this format. Schematic documents (`.SchDoc`) and projects (`.PrjPcb`) are specified in [altium-format.md](altium-format.md).

## How to read this document

| Marker | Meaning |
| --- | --- |
| plain statement | A fact. |
| **Unknown.** | Not known. The text says exactly what is missing. |
| **Unconfirmed:** | A likely reading that is not proven. |
| Known values: …; meaning unknown | Values that occur, whose meaning is not known. |
| † | Not verified against real files. |

- **Evidence:** counts are over 218 distinct binary `.PcbDoc` boards, written by 14 Altium release levels from Winter 09 to Release 24.4 (§3). "Every board" means all 218.
- **Byte order:** little-endian.
- **Offsets:** hex, counted from the first byte of the block or stream that holds the field.
- **Coordinates and lengths in binary records:** signed 32-bit counts of 1/10,000 mil (2.54 nm). Microns are the count × 0.00254.
- **Lengths in text records:** a decimal number followed by `mil`, as in `3236.2205mil`. Microns are the number × 25.4.
- **Angles in binary records:** 64-bit floats, degrees, counterclockwise.

## 1. The container

A binary `.PcbDoc` is a Microsoft compound file (OLE2 structured storage). Its first eight bytes are `D0 CF 11 E0 A1 B1 1A E1`.

Each kind of object has one storage at the top level of the compound file, named after the kind, such as `Tracks6` or `Nets6`. A storage holds two streams:

| Stream | Contents |
| --- | --- |
| `Header` | Four bytes: a u32 record count. 9,983 Header streams on the 218 boards, every one 4 bytes long. |
| `Data` | The records, back to back, with no padding and no terminator. |

A compound file limits a name to 31 characters, and Altium cuts a longer storage name to fit: the storage for `TSilkToSolderMaskClearanceViolation` is `TSilkToSolderMaskClearanceViola`.

Two streams sit at the top level with no storage: `FileHeader` and `FileHeaderSix` (§3).

The `Models` storage also holds one stream per embedded 3D model, named `0`, `1`, and so on (§2).

### The ASCII variant

Altium can also save a board as text ("PCB ASCII File"). That file is not a compound file: it is lines of `|KEY=VALUE` records and its first record is `|RECORD=Board`. An ASCII export carries the same objects as the binary file, with every field named. This specification covers the binary file.

| First bytes | The file is |
| --- | --- |
| `D0 CF 11 E0 A1 B1 1A E1` | A compound file: a binary PcbDoc when it holds a `Board6` storage. |
| `\|RECORD=Board` | An ASCII PcbDoc. |

A compound file with no `Board6` storage is another kind of Altium document; a `.SchDoc` is one.

## 2. Stream inventory

Every storage name seen at the top level of the 218 boards. "Boards" is how many boards have the storage; "With data" is how many have a non-empty `Data` stream. Framing: **text** is the text-record encoding of §4, **primitive** the binary primitive framing of §5, and the type byte and block count are given for the latter.

| Storage | Boards | With data | Framing | Contents |
| --- | --- | --- | --- | --- |
| `Advanced Placer Options6` | 218 | 218 | text, one record | Placer settings |
| `Arcs6` | 218 | 201 | primitive, type 1, 1 block | Arcs |
| `Board6` | 218 | 218 | text, one record | Board settings, outline, layer stack |
| `BoardRegions` | 205 | 205 | primitive, type 11, 1 block | The board's own region |
| `Classes6` | 218 | 218 | text | Object classes |
| `ComponentBodies6` | 218 | 197 | primitive, type 12, 1 block | 3D body outlines |
| `Components6` | 218 | 203 | text | Placed components |
| `Connections6` | 218 | 59 | length-prefixed binary records | Unrouted connections |
| `ConstraintManager` | 85 | 85 | length-prefixed text | **Unknown.** |
| `Coordinates6` | 218 | 0 | | Empty on every board |
| `CustomMaskShapes` | 1 | 1 | text | **Unknown.** |
| `CustomShapes` | 2 | 2 | text | **Unknown.** |
| `Design Rule Checker Options6` | 218 | 218 | text, one record | Which rule kinds the DRC runs |
| `DifferentialPairs6` | 218 | 73 | text | Differential pairs |
| `Dimensions6` | 218 | 48 | text, each record preceded by a u16 | Dimensions |
| `DrillManager` | 12 | 12 | **Unknown.** | **Unknown.** |
| `EmbeddedBoards6` | 218 | 11 | text | Embedded board arrays |
| `EmbeddedFonts6` | 218 | 190 | **Unknown.** | Embedded TrueType fonts |
| `Embeddeds6` | 218 | 0 | | Empty on every board |
| `ExtendedPrimitiveInformation` | 209 | 42 | text | Per-primitive extra settings |
| `FileVersionInfo` | 218 | 218 | text, one record | Release names (§3) |
| `Fills6` | 218 | 103 | primitive, type 6, 1 block | Fills |
| `FromTos6` | 218 | 4 | text | From-tos |
| `LayerKindMapping` | 126 | 126 | **Unknown.** | **Unknown.** |
| `LettersGeometry` | 8 | 8 | **Unknown.** | **Unknown.** It holds a second stream, `PrimIndexes`. |
| `Models` | 218 | 181 | text, plus one stream per model | Embedded 3D models |
| `ModelsNoEmbed` | 218 | 0 | | Empty on every board |
| `Nets6` | 218 | 202 | text | Nets |
| `PadViaCacheLibraryLinksSection` | 1 | 1 | **Unknown.** | **Unknown.** |
| `PadViaLibrary` | 196 | 196 | **Unknown.** | Pad and via templates |
| `PadViaLibraryCache` | 196 | 196 | **Unknown.** | **Unknown.** |
| `PadViaLibraryLinks` | 196 | 2 | text | **Unknown.** |
| `Pads6` | 218 | 208 | primitive, type 2, 6 blocks | Pads |
| `Pin Swap Options6` | 218 | 218 | text, one record | Pin swap settings |
| `PinPairsSection` | 202 | 0 | | Empty on every board |
| `Polygons6` | 218 | 170 | text | Polygon pours and split planes |
| `PrimitiveGuids` | 16 | 16 | **Unknown.** | **Unknown.** |
| `PrimitiveParameters` | 159 | 136 | text | Component parameters. Its Header counts parameter groups, not records. |
| `Regions6` | 218 | 192 | primitive, type 11, 1 block | Regions |
| `Rules6` | 218 | 218 | text, each record preceded by a u16 | Design rules |
| `ShapeBasedComponentBodies6` | 218 | 197 | primitive, type 12, 1 block | 3D body outlines |
| `ShapeBasedRegions6` | 218 | 192 | primitive, type 11, 1 block | Regions |
| `SignalClasses` | 202 | 202 | text | xSignal classes |
| `SmartUnions` | 208 | 66 | text | Unions |
| `Texts` | 218 | 218 | **Unknown.** | **Unknown.** |
| `Texts6` | 218 | 210 | primitive, type 5, 2 blocks | Texts |
| `Textures` | 218 | 0 | | Empty on every board |
| `Tracks6` | 218 | 215 | primitive, type 4, 1 block | Tracks |
| `UnionFeatures` | 9 | 9 | **Unknown.** | **Unknown.** |
| `UnionNames` | 196 | 196 | **Unknown.** | **Unknown.** |
| `UniqueIDPrimitiveInformation` | 202 | 194 | text | Unique ids of primitives |
| `ViaInstancing` | 1 | 1 | **Unknown.** | **Unknown.** |
| `ViaStructureManager` | 1 | 1 | text | **Unknown.** |
| `ViaStructures` | 1 | 1 | text | **Unknown.** |
| `Vias6` | 218 | 170 | primitive, type 3, 1 block | Vias |
| `Violations6` | 8 | 5 | **Unknown.** | An older store of DRC violations |
| `WaivedViolations` | 132 | 11 | text | Waived DRC violations |
| `WideStrings6` | 218 | 210 | u32 index, u32 byte length, UTF-16LE text | Unicode strings of texts |
| violation storages | 215 | 215 | text | One storage per violation type (below) |

`Regions6` and `ShapeBasedRegions6` hold the same number of records on every board (107,918 records in each, over 192 boards), and so do `ComponentBodies6` and `ShapeBasedComponentBodies6` (62,141 records in each, over 197 boards).

### Violation storages

The last DRC run is kept in one storage per violation type, named `T` + the type + `Violation` and cut to 31 characters. 22 names occur:

| Storage | Boards |
| --- | --- |
| `TBoardOutlineClearanceViolation` | 11 |
| `TClearanceViolation` | 15 |
| `TComponentClearanceViolation` | 5 |
| `TDiffPairsViolation` | 1 |
| `TDisconnectedSubnetsViolation` | 18 |
| `THoleToHoleViolation` | 2 |
| `TMatchedNetLengthsViolation` | 1 |
| `TMaxMinComponentHeightViolation` | 2 |
| `TMaxMinPadRndHoleSizeViolation` | 22 |
| `TMaxWidthTrackViolation` | 3 |
| `TMinSolderMaskSliverViolation` | 31 |
| `TMinWidthStubFillViolation` | 1 |
| `TMinWidthStubTrackViolation` | 3 |
| `TMinimumAnnularRingViolation` | 1 |
| `TModifiedPolygonViolation` | 5 |
| `TNetAntennaeViolation` | 7 |
| `TRoomConfinementViolation` | 2 |
| `TRoutingViaStyleViolation` | 12 |
| `TShortCircuitViolation` | 9 |
| `TSilkToSilkClearanceViolation` | 38 |
| `TSilkToSolderMaskClearanceViola` | 18 |
| `TTPUViolation_MissingSingleTP` | 8 |

### Embedded 3D models

`Models/Data` is a text-record stream with one record per model: `NAME` (the model's file name), `ID`, `CHECKSUM`, `EMBED`, `MODELSOURCE`, `ROTX`, `ROTY`, `ROTZ`, `DZ`. The stream `Models/<n>` holds the file of record `n`, counted from 0, compressed with zlib. On the 181 boards that embed models, the number of model streams equals the number of records (5,700 models), every model stream starts with a zlib header, and two records of one board share a `CHECKSUM` exactly when their streams hold the same bytes.

## 3. Version identification

### FileHeader and FileHeaderSix

`FileHeaderSix` opens with a u32 `19`, a u8 `19` and the 19 characters `PCB 6.0 Binary File`, on every board. Three lengths occur:

| Length | Boards | After the name |
| --- | --- | --- |
| 24 | 16 | Nothing |
| 32 | 71 | An f64, `5.01` |
| 75 | 131 | The f64 `5.01`, then a u32 `38`, a u8 `38` and a 38-character GUID in braces, different on every board |

`FileHeader` is 24 bytes on every board and names an older format: a u32 `19`, then on 8 boards a u8 `19` and `PCB 5.0 Binary File`, and on 210 boards the first ten characters of that name in UTF-16LE.

### Board6 VERSION

The `Board6` record carries `VERSION`: `5.01` on 139 boards, `5,01` on 63 and `5.00` on 16. The decimal separator follows the locale of the machine that saved the file, so a reader accepts a comma wherever a text record holds a number.

### FileVersionInfo

`FileVersionInfo/Data` is one text record. `COUNT` is the number of entries, and each entry `n` has `VERn`, `FWDMSGn` and `BKMSGn`. Each value is a comma-separated list of decimal character codes: `54,46,51` spells `6.3`.

`VERn` is the name of an Altium release and `FWDMSGn` a message about a change that release made, such as a caution that polygons re-pour differently. `VER0` is `6.3` on every board.

The entries come in two runs.

- **The fixed run** is the same list on every board, cut at the release that saved the file. It is in release order: `6.3`, `6.6`, `6.8` … `Winter 09` … `Release 10` … `Release 17.1`, `Release 20.0`. Its length by the release that ends it:

  | Last name of the fixed run | Entries | Boards |
  | --- | --- | --- |
  | Winter 09 | 15 | 8 |
  | Release 10 update 1 | 22 | 1 |
  | Altium Designer update 19 | 24 | 1 |
  | Release 13 | 25 | 3 |
  | Release 14 | 26 | 3 |
  | Release 15 | 27 | 11 |
  | Release 16.0 | 29 | 32 |
  | Release 17.0 | 31 | 27 |
  | Release 17.1 | 33 | 46 |
  | Release 20.0 | 34 | 86 |

- **The GUID run** follows on 57 boards: one to four entries that also carry `GUIDn`, and on 39 boards `ISDYNAMICn=TRUE`. Their names are `Release 19.0`, `Release 20.0`, `Release 22.0`, `Release 22.2`, `Release 22.6`, `Release 23.6` and `Release 24.4`, in release order within the run. The run restarts the order: on 21 boards it opens with `Release 19.0` after a fixed run that ends in `Release 20.0`, and on 6 boards it follows a fixed run that ends in `Release 17.1`. Which entries are present differs between boards saved by one release. **Unconfirmed:** each GUID entry marks a feature the board uses.

The newest release a file names is therefore the highest-numbered `Release` in the list when the last name is a `Release`, and the last name otherwise. By that reading the 218 boards are: Winter 09 (8), Release 10 update 1 (1), Altium Designer update 19 (1), Release 13 (3), Release 14 (3), Release 15 (11), Release 16.0 (32), Release 17.0 (27), Release 17.1 (40), Release 19.0 (6), Release 20.0 (57), Release 22.2 (1), Release 23.6 (24), Release 24.4 (4). The release names in §3's length table and elsewhere in this document use this reading.

### Record lengths by release

A primitive's main block (§5) grew as releases added fields. New fields are appended, so a field keeps its offset in every length. Lengths of the main block in bytes, with the number of boards that hold a record of that length and the releases that wrote them:

| Stream | Length | Boards | Releases |
| --- | --- | --- | --- |
| `Tracks6` | 41 | 8 | Winter 09 |
| | 45 | 76 | Release 10 update 1 to Release 17.0 |
| | 49 | 131 | Release 17.1 to Release 24.4 |
| `Arcs6` | 52 | 7 | Winter 09 |
| | 56 | 74 | Release 10 update 1 to Release 17.0 |
| | 60 | 120 | Release 17.1 to Release 24.4 |
| `Fills6` | 42 | 2 | Winter 09 |
| | 46 | 32 | Altium Designer update 19 to Release 17.0 |
| | 50 | 69 | Release 17.1 to Release 24.4 |
| `Texts6` | 226 | 7 | Winter 09 |
| | 230 | 11 | Release 10 update 1 to Release 15 |
| | 232 | 36 | Release 15, Release 16.0 |
| | 240 | 72 | Release 17.0 to Release 19.0 |
| | 244 | 1 | Release 20.0 |
| | 252 | 83 | Release 20.0 to Release 24.4 |
| `Vias6` | 203 | 6 | Winter 09 |
| | 209 | 4 | Release 10 update 1 to Release 13 |
| | 246, 291 | 5 each | Release 15 |
| | 299, 308 | 30, 3 | Release 16.0 |
| | 300, 309 | 26, 1 | Release 17.0, Release 17.1 |
| | 316, 325 | 33, 11 | Release 17.1, Release 19.0 |
| | 320 | 1 | Release 20.0 |
| | 321 | 59 | Release 20.0 to Release 24.4 |
| | 330 | 2 | Release 23.6 |
| | 573, 582, 591, 600, 609 | 1 each | Release 20.0 |
| `Pads6` (block 5) | 114 | 7 | Winter 09 |
| | 120 | 7 | Release 10 update 1 to Release 14 |
| | 125, 158 | 5 each | Release 15 |
| | 170 | 31 | Release 16.0 |
| | 171 | 31 | Release 17.0, Release 17.1 |
| | 180 | 40 | Release 17.1, Release 19.0 |
| | 184, 185, 186 | 1, 18, 3 | Release 20.0 |
| | 194 | 48 | Release 20.0, Release 23.6 |
| | 202 | 12 | Release 20.0 to Release 24.4 |
| | 207 | 1 | Release 19.0 |
| | 227 | 1 | Release 20.0 |
| | 228 | 3 | Release 20.0, Release 23.6 |
| | 236 | 2 | Release 23.6 |

One board can hold records of more than one length in a stream.

## 4. Text records

A text record is a u32 byte length followed by that many bytes of text. The text is a list of `KEY=VALUE` pairs separated by `|`, and it ends in one zero byte, which the length counts.

- The text opens with `|` in every stream except three: `Models` (5,506 of 5,700 records open with the first key), `Polygons6` (12 of 2,101) and `ConstraintManager` (all 85).
- 5 of 41,843 `Components6` records end without the zero byte. A reader takes the length as given and drops any trailing zero bytes.
- The top byte of the length is zero on every record.
- Keys are upper case in every record of every text stream.
- A record can write a key more than once. The `Board6` record is several `RECORD=Board` runs joined into one record, and it repeats `LAYER` with different values on every board, `LOCKED` on 8 and `SPLITLINECOUNT` on 204. `Components6` (464 records), `PrimitiveParameters` (8,564), `WaivedViolations` (14) and `Dimensions6` (1) repeat `UNICODE` with different values. Violation records repeat position keys with equal values.
- In `Rules6` and `Dimensions6`, a u16 precedes each record's length. In `Rules6` it is the rule kind's number.
- A storage's `Header` count equals the number of records in its `Data` in every text stream except `PrimitiveParameters`. One board is the exception: its three options storages each hold one record under a `Header` count of 0.
- Bytes above `0x7F` occur in values. Most such records are not valid UTF-8 (**Unconfirmed:** they are text in the Windows code page of the machine that saved the file); in `Components6` and `PrimitiveParameters` some are valid UTF-8 (107 of 856 and 353 of 36,569 records with such bytes). No record carries a `%UTF8%` key, which the schematic format uses for this.

### Boilerplate keys

Records of the object streams can open with seven keys that describe a drawn primitive and carry no data for these objects: `SELECTION`, `LAYER`, `LOCKED`, `POLYGONOUTLINE`, `USERROUTED`, `KEEPOUT`, `UNIONINDEX`. Whether they are written depends on the release, and both forms occur within one stream across boards:

| Stream | Records with the seven keys | Without |
| --- | --- | --- |
| `Board6` | 132 | 86 |
| `Nets6` | 17,508 | 14,953 |
| `Classes6` | 3,680 | 2,897 |
| `Rules6` | 6,221 | 3,921 |
| `Polygons6` | 1,517 | 584 |
| `DifferentialPairs6` | 1,147 | 369 |
| `Dimensions6` | 250 | 45 |
| violation storages | 2,741 | 8,264 |
| `Components6` | 0 | 41,843 |

## 5. Binary primitive records

A primitive record is one type byte followed by a fixed number of blocks. Each block is a u32 byte length followed by that many bytes. The type byte and the number of blocks are fixed per stream (§2). On every board, each primitive stream walks from its first byte to its last with this framing, every record carries its stream's type byte, and the number of records equals the stream's `Header` count: 1,257,773 tracks, 163,965 pads, 124,510 texts, 107,918 regions, 86,200 vias, 62,141 component bodies, 57,675 arcs and 2,434 fills.

| Stream | Blocks |
| --- | --- |
| `Pads6` | 1: the designator. 2 to 4, and 6: later sections. 5: the main block. |
| `Texts6` | 1: the main block. 2: the text. |
| every other primitive stream | 1: the main block. |

### The common header

Every primitive's main block opens with the same 13 bytes.

| Offset | Size | Field |
| --- | --- | --- |
| `+0x00` | u8 | Layer number |
| `+0x01` | u16 | Flags. **Unknown.** The meaning of each bit. |
| `+0x03` | u16 | Net: an index into `Nets6`, `0xFFFF` for none. Every one of the 819,803 indexes is inside the stream. |
| `+0x05` | u16 | Polygon: an index into `Polygons6`, `0xFFFF` for none. 53,706 records carry an index inside the stream; 329 tracks and 154 arcs carry one past its end. **Unknown.** What those name. |
| `+0x07` | u16 | Component: an index into `Components6`, `0xFFFF` for a free primitive. Every one of the 972,832 indexes is inside the stream. |
| `+0x09` | 4 bytes | `FF FF FF FF` on every record of every primitive stream (1,862,957 records) |

## Open questions

- The framing and contents of the storages marked **Unknown.** in §2.
- The flag bits of the common header, and the polygon indexes past the end of `Polygons6` (§5).
- What the GUID entries of `FileVersionInfo` mark (§3).
- The code page of bytes above `0x7F`, and what the repeated `UNICODE` key carries (§4).
