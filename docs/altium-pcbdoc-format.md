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
| `ExtendedPrimitiveInformation` | 209 | 42 | text | The mask and paste openings of tracks, arcs, fills and regions (§14) |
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
| `+0x01` | u8 | Flags. Bit 2 (value 4) is clear on a locked primitive and set on every other. Bits 5 and 6 (32, 64) are set where a via or pad is tented on the top and on the bottom. **Unknown.** The other bits. |
| `+0x02` | u8 | `2` on a keepout: a figure that keeps copper out and is no copper itself. `0` on every other record. |
| `+0x03` | u16 | Net: an index into `Nets6`, `0xFFFF` for none. Every one of the 819,803 indexes is inside the stream. |
| `+0x05` | u16 | Polygon: an index into `Polygons6`, `0xFFFF` for none. 53,706 records carry an index inside the stream; 329 tracks and 154 arcs carry one past its end. **Unknown.** What those name. |
| `+0x07` | u16 | Component: an index into `Components6`, `0xFFFF` for a free primitive. Every one of the 972,832 indexes is inside the stream. |
| `+0x09` | 4 bytes | `FF FF FF FF` on every record of every primitive stream (1,862,957 records) |

- **Flags against the export.** The two fixture boards that hold Altium's ASCII export (§6) export 78,030 tracks, arcs, fills, vias and pads in the order of the binary streams. Bit 2 is clear exactly where the export states `LOCKED=TRUE` on all of them, and bits 5 and 6 are `TENTINGTOP` and `TENTINGBOTTOM` on the 3,647 vias and 32 pads that state them.
- **The keepout byte** is `2` on 38,446 records (37,938 tracks, 184 arcs, 31 fills and 293 regions) and `0` on every other, the 78,030 exported ones included. 8 arcs and 38 regions on copper layers of five fixture boards carry it, and none of them is on those boards' copper films (§10).

## 6. Layers

### Layer numbers

A layer is a number from 1 to 82. The byte at `+0x00` of a primitive's common header (§5) is this number, and the `Board6` record names every one of them in `LAYERnNAME` on every board. The standard name is the name Altium gives the layer in a new board. The count is the number of boards whose `LAYERnNAME` is that name; 31 to 40 boards of the oldest releases write it without spaces and hyphens (`TopOverlay`, `MidLayer1`, `KeepOutLayer`), and those are counted.

| Number | Standard name | Boards that name it so |
| --- | --- | --- |
| 1 | Top Layer | 155 |
| 2 to 31 | Mid-Layer 1 to Mid-Layer 30 | 144 to 218 |
| 32 | Bottom Layer | 156 |
| 33, 34 | Top Overlay, Bottom Overlay | 216, 214 |
| 35, 36 | Top Paste, Bottom Paste | 216, 216 |
| 37, 38 | Top Solder, Bottom Solder | 212, 208 |
| 39 to 54 | Internal Plane 1 to Internal Plane 16 | 188 to 218 |
| 55 | Drill Guide | 218 |
| 56 | Keep-Out Layer | 217 |
| 57 to 72 | Mechanical 1 to Mechanical 16 | 162 to 207 |
| 73 | Drill Drawing | 218 |
| 74 | Multi-Layer | 218 |
| 75 to 82 | Connections, Background, DRC Error Markers, Selections, Visible Grid 1, Visible Grid 2, Pad Holes, Via Holes | 182 each; the other 36 write `ConnectLayer`, `BackGroundLayer`, `DRCErrorLayer`, `HighlightLayer`, `GridColor1`, `GridColor10`, `PadHoleLayer`, `ViaHoleLayer` |

The layer byte of every primitive record is a number from 1 to 74 (2,032,880 records over the 11 primitive storages).

- **The display name** of a layer is its `LAYERnNAME`. Within a copper stack no two layers share a name on any board. On 35 boards two of the layers 1 to 74 share a name: a layer in the stack and one outside it, or two mechanical layers. Among the layers a board uses (its copper stack, layers 33 to 38, 55, 56, 73 and its enabled mechanical layers) 2 boards repeat a name, 3 names in all.
- **`MECHPAIRkL1` and `MECHPAIRkL2`**, k from 0, are layer tokens that name the two mechanical layers of a pair: one for the top side and one for the bottom. 73 boards state pairs.
- A value that ends a line of the `Board6` record keeps the line break: the last `MECHPAIRkL2` of all 73 boards ends in a carriage return, which is no part of the token.
- **`LAYERnMECHENABLED`** (`TRUE` or `FALSE`) says whether mechanical layer n (57 to 72) is in use. 614,419 primitives lie on an enabled mechanical layer and 750 on one that is switched off. Of the 12 groups of mechanical layers that share a name on one board, 9 have a single layer in use.

### Mechanical layers past 16

A board holds mechanical layers past the sixteenth, and the layer byte has no number for them.

- **`LAYERV7_kLAYERID`, `LAYERV7_kNAME` and `LAYERV7_kMECHENABLED`**, k from 0, describe them: 210 boards carry such groups, 19,242 in all, and every one's id is `0x0102` in its upper 16 bits and the layer's number, past 16, in its lower 16. The other 8 boards have none.
- **A primitive on such a layer** has a layer byte of 72, the byte of mechanical 16, and names its layer by a u32 id of the same form: at `+0x29` of a track, `+0x34` of an arc, `+0x2A` of a fill and `+0xE2` of a text's main block, in records long enough to hold it. On every primitive with a mechanical layer byte that holds the id (417,764 tracks, 20,772 arcs, 81 fills, 27,658 texts) the id names the layer of the byte, except 3,860 tracks, 90 arcs, 3 fills and 5,604 texts whose byte is 72 and whose id names a layer from 17 to 31. All 7,735 pads on a mechanical layer hold the id of their byte's layer at `+0x72` of block 4.
- **A region** on such a layer has a layer byte of 72 and `V7_LAYER=MECHANICALn` with n past 16: 39 regions, on layers 20, 21, 22 and 26. The other 100 regions with a byte of 72 state `MECHANICAL16`.
- 16 boards hold figures on such layers, 36 layers in all. Each is described by a `LAYERV7` group and is switched on.
- **`MECHPAIRkL1` and `MECHPAIRkL2`** name them as `MECHANICALn`: 33 boards pair a layer past 16.
- **Against the films:** the nRF52840 development board pairs mechanical 16, "Top Via Capping", with 17, and 15 with 18. Eight tracks and one arc of two bottom-side footprints have a byte of 72 and the id of layer 18, the layer a mirrored footprint's figures on layer 15 land on. The board's `GM16` film, mechanical 16, draws none of them: it holds two texts and nothing else. No film of the set draws layer 18.

### The copper stack

The copper layers of a board, top to bottom, are a chain: it starts at layer 1 and follows `LAYERnNEXT` until the value is 0.

- The chain ends at layer 32 on every board, and `LAYERnPREV` gives the same chain backwards on every board.
- The chain holds 2 layers on 139 boards, 4 on 34, 6 on 11, 8 on 28, 10 on 1, 12 on 4 and 14 on 1. Between layers 1 and 32 it holds mid layers (2 to 31) and internal planes (39 to 54), in any order.
- A mid layer or plane outside the chain is still named, and 1,132 of them carry non-zero links. They hold nothing: all 843,040 primitives on layers 1 to 32 and all 1,207 on layers 39 to 54 lie on a layer of the chain.

### The stackup

The `Board6` record states the board's physical stack twice.

**`V9_STACK_LAYERk_`**, k from 0, lists every layer of the stack from the top of the board to the bottom: 202 boards. `LAYERID` is a u32 with the kind in its upper 16 bits.

| Upper 16 bits | Lower 16 bits | Layer | Entries |
| --- | --- | --- | --- |
| `0x0100` | 1 to 31, `0xFFFF` | The signal layer of that number; `0xFFFF` is the bottom layer, 32 | 713 |
| `0x0101` | 1 to 16 | Internal plane n, layer 38 + n | 27 |
| `0x0103` | 6, 7 | Top and bottom overlay | 182 each |
| `0x0103` | 8, 9 | Top and bottom paste | 202 each |
| `0x0103` | 10, 11 | Top and bottom solder | 182 each |
| `0x0104` | a number | A dielectric, which has no layer number | 546 |

- **A copper entry** carries `NAME` and `COPTHICK`, a length in mils. On all 202 boards the copper entries, in order, are the copper chain above, and on all 740 the name and the thickness are the layer's `LAYERnNAME` and `LAYERnCOPTHICK`.
- **A dielectric entry** carries `NAME`, `DIELHEIGHT` (mils), `DIELCONST`, `DIELMATERIAL` and `DIELTYPE` (0 on 117, 1 on 234, 2 on 195), and on 19 boards `DIELLOSSTANGENT` (55 entries). 164 materials are empty and 4 heights are zero.
- **A solder entry** carries the same keys with `DIELTYPE=3`. Overlay and paste entries carry none of them.
- **The order** is the same on every board: paste, overlay and solder of the top side, then copper and dielectric in turn, then solder, overlay and paste of the bottom side. 20 boards list paste alone outside the copper. Between two copper layers lie one or more dielectrics (6 dielectrics follow another), and one board lists a dielectric outside each outer copper layer.
- **Against Altium's ODB++ export:** three fixture boards ship the ODB++ job Altium wrote for them.
  - The daisy-chain board's matrix lists the same rows in the same order, its dielectric rows name the entries' materials (`PP-006`, `FR-4`, `PP-006`), and the nine physical rows' attributes are the entries' values: thickness to the micrometre (`.copper_weight` for copper, `.layer_dielectric` for the others), `.dielectric_constant` and `.loss_tangent`. The two rows of `DIELTYPE` 2 are `DIELECTRIC_TYPE=PREPREG` and the row of type 0 states no type.
  - The Infinity ESC's job, in inches, gives each copper layer the height of what lies under it: 0.0126, 0.005 and 0.01 inch are the three dielectrics' heights and 0.0004 inch the bottom solder's.
- **Substacks.** `V9_SUBSTACKj_` describes the board's substacks: one on 195 boards, two on 4, three on 1 and four on 2, the rigid and flexible parts of one board. The list above is the master stack of them all. **Unknown.** Which entries belong to which substack.
- **`DIELTYPE`** 1 is a core and 2 a prepreg. The daisy-chain job names both rows of type 2 `PREPREG` and gives the row of type 0 no type. The boards' own names agree: of the entries whose name or material says which they are, all 31 that say core are type 1 and all 42 that say prepreg are type 2. No shipped output names a row of type 1.

**The older keys.** All 218 boards also state, on each copper layer n, `LAYERnCOPTHICK` and the dielectric under it: `LAYERnDIELHEIGHT`, `LAYERnDIELCONST`, `LAYERnDIELMATERIAL`, `LAYERnDIELTYPE`; and the two masks in `TOPHEIGHT`, `TOPCONST`, `TOPMATERIAL`, `TOPTYPE` and their `BOTTOM` forms.

- On the 202 boards with the list, the dielectric entry right under a copper layer has that layer's `LAYERnDIELHEIGHT` on 535 of 539. The other 4 are the gaps the list fills with two or three dielectrics, and there the older key holds the sum of their heights (2.559 and 2.559 mil against 5.118; 4.5827, 27.5591 and 4.5827 against 36.7245). The older keys hold one dielectric per gap; the document follows the list wherever a board has it.
- On the 182 boards with solder entries `TOPTYPE` and `BOTTOMTYPE` are 3 and the height, constant and material are the entry's, all 364. On the 20 boards without them both types are 0.
- The 16 boards without the list are of `VERSION` 5.00. Their stack is the copper chain with the dielectric of each layer but the last under it, and a mask where the type is 3 (14 boards). These dielectrics have no name.

### Layer tokens

A text record names a layer by a token.

| Token | Layer number | Evidence |
| --- | --- | --- |
| `TOP` | 1 | export, polygons |
| `MID1` to `MID30` | 2 to 31 | export (`MID1` to `MID7`, `MID9`), polygons (`MID1` to `MID12`) |
| `BOTTOM` | 32 | export, polygons |
| `TOPOVERLAY`, `BOTTOMOVERLAY` | 33, 34 | export, polygons |
| `TOPPASTE`, `BOTTOMPASTE` | 35, 36 | † |
| `TOPSOLDER` | 37 | export |
| `BOTTOMSOLDER` | 38 | † |
| `PLANE1` to `PLANE16` | 39 to 54 | † |
| `DRILLGUIDE` | 55 | † |
| `MECHANICAL1` to `MECHANICAL16` | 57 to 72 | export (1, 13, 14, 15), polygons (5, 6) |
| `DRILLDRAWING` | 73 | export |
| `MULTILAYER` | 74 | export |
| `UNKNOWN` | no layer | 2,320 values |

- **Export:** the LimeSDR-USB 1v4 fixture holds Altium's ASCII export of its board. The export lists the tracks, arcs, pads, vias, texts and fills in the order of the binary streams, and the `LAYER` token of each of the 41,928 exported primitives names the layer byte of the binary primitive at the same position.
- **Polygons:** a `Polygons6` record names its layer in `LAYER`. All 27,085 tracks, arcs and regions that carry a polygon index (§5) lie on the layer their polygon's token names.
- The tokens marked † occur in text records (`TOPPASTE` 55 times, `BOTTOMPASTE` 21, `BOTTOMSOLDER` 737, `PLANEn` 118, `DRILLGUIDE` 31) and no primitive has been matched against them yet.
- `MECHANICAL17` and later name the mechanical layers past 16 (above). `CONNECT` occurs on 77 regions. **Unknown.** The layer it names.

## 7. The board record: `Board6`

`Board6` holds one record on every board (§4). It carries the board origin, the layer names and stack (§6), and the board shape.

### The origin

`ORIGINX` and `ORIGINY` are the board origin, as lengths in `mil`. Every board writes both; they are non-zero on 119 boards. Altium shows positions relative to the origin, and its outputs use the same frame: on four fixture boards with a non-zero origin or a shape that starts off it, the board shape minus the origin has the extent of a Gerber file Altium plotted for the board.

| Fixture board | Origin | Shape minus origin, microns | Gerber extent, microns |
| --- | --- | --- | --- |
| temperatureSensor | 984.252 mil, 984.252 mil | 0 to 80000 by 0 to 46000 | `.GKO` 0.0 to 80000.1 by 0.0 to 45999.9 |
| nRF52840 Development Kit, 400236 | 5830.25 mil, 6874.528 mil | 0 to 136525 by 0 to 63500 | `.GM1` 0.0 to 136525.0 by 0.0 to 63500.0 |
| nRF52840 Development Kit, 400148 | 3040.4069 mil, 3144.126 mil | -10607 to 10607 by 0 to 58845 | `.GM1` -10607.0 to 10607.0 by 0.0 to 58846.7 |
| aberrant-sound-module, `PCB/main_board` | 50000 mil, 50000 mil | -51000 to 51000 by 0 to 125000 | `.GM15` -51000.7 to 51000.7 by 0.0 to 125001.0 |

### The board shape

The board shape is a list of vertices numbered from 0. Vertex n is `KINDn`, `VXn`, `VYn`, `CXn`, `CYn`, `SAn`, `EAn` and `Rn`. The list ends at the first n with no `VXn`.

| Key | Value |
| --- | --- |
| `VXn`, `VYn` | The vertex, as lengths in `mil` |
| `KINDn` | `0`: a straight line runs from this vertex to the next. `1`: an arc does. |
| `CXn`, `CYn`, `Rn` | The arc's centre and radius. `0mil` on a line vertex, except `Rn` on 20 of them. |
| `SAn`, `EAn` | The arc's start and end angle in degrees, written as ` 9.00000000000000E+0001`. The arc runs counterclockwise from `SAn` to `EAn`. |

- Every board has a shape, and its last vertex repeats its first. The 218 shapes hold 3,408 vertices: 2,620 line vertices and 788 arc vertices. No last vertex is an arc vertex.
- **An arc's direction of travel** is the one that starts at its own vertex. The point of the circle at `SAn` lies on vertex n and the point at `EAn` on vertex n+1 when the list travels the arc counterclockwise (348 arcs); the two are exchanged when it travels the arc clockwise (405 arcs). 34 arcs are shorter than the tolerance of the comparison and fit both ways. The two ends lie within 0.5 microns of the vertices on 782 of these 787 arcs and within 4.6 microns on all of them.
- One arc vertex is followed by a vertex at its own position, so neither end of its arc lies on the next vertex; the same list repeats four other vertices. **Unknown.** What Altium draws for it.

## 8. `Nets6`

One text record per net; a primitive names its net by the record's index (§5). `NAME` is the net's name. Every one of the 32,461 records has a name, and no board holds two nets with one name.

## 9. `Components6`

One text record per placed component; a primitive names its component by the record's index (§5). 203 boards hold 41,843 components.

| Key | Value |
| --- | --- |
| `X`, `Y` | The component's position, as lengths in `mil`. On every record. |
| `LAYER` | The layer token of the component's side (§6): `TOP` on 25,072 records, `BOTTOM` on 16,748, and `MID1`, `MID4`, `TOPOVERLAY`, `BOTTOMOVERLAY` or `DRILLGUIDE` on 23. |
| `PATTERN` | The footprint's name. On every record. |
| `ROTATION` | Degrees counterclockwise, written as ` 2.70000000000000E+0002`. On every record. A component on the bottom side is its footprint flipped top to bottom (y to -y) and then turned by this angle, both as seen from above the board (below). |
| `SOURCEDESIGNATOR` | The designator of the schematic part. Absent on 1,227 records. The designator the board shows is the component's designator text (below). |
| `COMPONENTKIND` | The component's kind. `4` is a net tie, a part whose copper joins the nets on its pins on purpose: on the fixture boards every part with it is one (`NT1` of the two LimeSDR boards, `NT300` to `NT302` of the EPS board, the shorted solder bridges `SB` of the nRF52840 kit, `NT1` of the NFC-WISP board), and the reader states its footprint's `netTies` as one group of all its pins. Open: `3`, which Altium's list of kinds names the net tie listed in the bill of materials; the reader reads it alike, and no fixture has it. Absent on most records, `0` on the others. |

- 22,862 of the `TOP` components have a pad on layer 1, 2,083 have pads on layer 74 only, and 2 have pads on layer 32 only. 16,093 of the `BOTTOM` components have a pad on layer 32, 643 have pads on layer 74 only, and 4 have pads on layer 3 only. All 9 components on `MID1` or `MID4` have their pads on layer 2 or 5.
- The fixture board whose ASCII export is held beside it (§6) has 858 components and 627 nets in both files.
- A component's parameters are held in `PrimitiveParameters` (below), and its comment in its comment text (§16).

### A component's parameters: `PrimitiveParameters`

The stream is a run of groups. A group is a text record with `PRIMITIVEID`, `VARIANTGUID` and `COUNT`, often with `ID` and `APPURTENANCE` as well, followed by `COUNT` parameter records, each with `NAME`, `VALUE` and usually `ISIMPORTED`. `PRIMITIVEID` is the `UNIQUEID` of the component's `Components6` record, and the storage's `Header` counts groups.

- 10 of the 19 fixture board files hold `PrimitiveParameters` (one of them empty), with 31,073 records: 4,988 groups and 26,085 parameter records. No record lies outside a group, and every group's `PRIMITIVEID` is the `UNIQUEID` of one component of its board. Where a group has `ID` (4,711 groups) it is `Component#n`, `n` that component's index in `Components6`.
- A group of the part's own parameters has no `APPURTENANCE` and an empty `VARIANTGUID`: 1,960 groups with 25,659 parameters, at most one group per component, and no name twice within one. The names are the schematic part's parameter names (`Manufacturer`, `Manufacturer Part Number`, `Value`, `Tolerance`).
- A group with `APPURTENANCE=Footprint` (1,345 groups) holds no parameter. A group with `APPURTENANCE=System` (1,683 groups) holds 426 parameters, all named `Component.VaultGUID`, `Component.ItemGUID` or `Component.RevisionGUID`: the ids of the library item the part was placed from. Both kinds write `VARIANTGUID` equal to `APPURTENANCE`.
- 438 part parameters have an empty `VALUE`.
- A record whose code page cannot hold a character of its name or value writes `UNICODE=EXISTS` and repeats the string under `UNICODE__NAME` or `UNICODE__VALUE` as comma-separated UTF-16 code units (§4). Of the 1,211 such strings in the fixtures, 770 spell what `NAME` or `VALUE` reads as, and 441 differ. Of these, 94 hold a character the code page wrote otherwise or left out (a Greek mu written as the micro sign, `Ω` written as `?`, a `™` left out), and 347 hold the UTF-8 bytes of a character read as Windows-1252 characters (`Â±` for `±`), where `VALUE`, read as UTF-8, gives the character. The reader states the `UNICODE__` string, as stored. **Unconfirmed:** that Altium shows that string, mangled characters included; no output of Altium for these boards shows a parameter.
- The parameters agree with the schematic of the same project. On the STM32 fixture, the 18 board components that have a `Manufacturer Part Number` have the one their schematic part has. On the solar car BMS fixture, 794 components agree with the schematic part of their designator on `Manufacturer Part Number` and `Value`; the 16 that disagree have, on the board, the part number that their own `SOURCELIBREFERENCE` and footprint name: that board was not updated from its schematic for those parts.
- **Unknown.** Whether a board with variants writes a group whose `VARIANTGUID` is a variant's GUID; no fixture board has variants.

### A component on the bottom side

The primitives of a component are stored where they lie on the board, so a footprint is what is left when the component's placement is undone. Undone as "flipped top to bottom, then turned by `ROTATION`", a bottom-side component gives the footprint that the top-side components with the same `PATTERN` give.

- 12,446 bottom-side components with two or more pads have a top-side component with the same `PATTERN` on their board. 12,113 of them give the footprint of one of those top-side components: the same pin at the same place within a micrometre, with the same turn and the same pad figures. That holds at every angle: 5,899 placed at 0 or 180 degrees, 5,972 at 90 or 270 and 242 at another angle.
- Of the other 333, about 190 carry a pad with another figure or hole than the top-side components of the name have, about 150 have a pad placed a micrometre or more elsewhere, and one gives a top-side footprint turned half way round. A footprint name does not fix a footprint on the top side either (§12).
- A pad on the bottom side is turned the same way: its figure flipped top to bottom, then turned by the pad's own angle (§12).

### The designator a component shows

A component's designator is the string of its designator text: the `Texts6` record whose component index (§5) is the component and whose byte at `+0x29` of block 0 is non-zero. Block 1 holds the string, a length byte and that many characters.

- Every one of the 41,843 components has exactly one such text.
- On the fixture board with an ASCII export, the 858 strings are the 858 `TEXT` values of the export's text records marked `DESIGNATOR=True`.
- The string differs from `SOURCEDESIGNATOR` on 8,817 components of 62 boards (designs whose sheets are repeated, where the schematic part is `R1` and the board shows `R1A`).
- The string is empty on 47 components, all on one board; each of the 47 has a `SOURCEDESIGNATOR`. No component lacks both. **Unknown.** What Altium shows for those 47; no output of Altium accompanies that board.
- 2 boards show one designator on two components (2 designators, 4 components, logo footprints).
- `PATTERN` is never empty.

### Components off the top and bottom layers

23 components name a layer other than `TOP` and `BOTTOM`.

| `LAYER` | Components | Boards | Pads |
| --- | --- | --- | --- |
| `MID1`, `MID4` | 9 | 9 | Every pad on that same layer. 4 are the net tie of the four revisions of one fixture board, whose ASCII export states `LAYER=MID1` for it. |
| `TOPOVERLAY` | 4 | 2 | None: logos. |
| `BOTTOMOVERLAY` | 5 | 2 | None: logos. |
| `DRILLGUIDE` | 5 | 5 | None: a shield can, one on each of 5 revisions of one board. |

- The pick-and-place files Altium wrote for 4 of the 5 boards with a `DRILLGUIDE` component list it with the layer `DrillGuide`: Altium gives the component no side. It has no pads, so no copper and no net depends on its side.
- The pick-and-place file of the fixture board leaves the `MID1` net tie out.

## 10. Tracks, arcs and fills

One block each, opening with the common header (§5).

| Stream | Offset | Size | Field |
| --- | --- | --- | --- |
| `Tracks6` | `+0x0D`, `+0x11` | i32, i32 | One end, x and y |
| | `+0x15`, `+0x19` | i32, i32 | The other end |
| | `+0x1D` | i32 | Width |
| `Arcs6` | `+0x0D`, `+0x11` | i32, i32 | Centre |
| | `+0x15` | i32 | Radius |
| | `+0x19`, `+0x21` | f64, f64 | Start and end angle. The arc runs counterclockwise from start to end. |
| | `+0x29` | i32 | Width |
| `Fills6` | `+0x0D`, `+0x11` | i32, i32 | One corner |
| | `+0x15`, `+0x19` | i32, i32 | The opposite corner |
| | `+0x1D` | f64 | Rotation |

- **Against the export:** on the two exported fixture boards every one of these fields is the export's value: 63,524 tracks (`X1`, `Y1`, `X2`, `Y2`, `WIDTH`), 2,170 arcs (`LOCATION.X`, `LOCATION.Y`, `RADIUS`, `STARTANGLE`, `ENDANGLE`, `WIDTH`) and 6 fills (`X1`, `Y1`, `X2`, `Y2`, `ROTATION`), with each one's net and component index.
- **A full circle** is an arc whose angles are 360 degrees apart: 20,112 of the 57,675 arcs.
- **A fill** is the rectangle between its two corners. 1,581 of the 2,434 fills are rotated. **Unconfirmed:** the rectangle turns about its centre.
- 401 tracks have a width of 0 or less.
- **Against the films:** eight fixture boards ship Gerber files Altium plotted. Their 58 copper films (`GTL`, `GBL` and `G1` to `G10`) were drawn from the tracks, arcs, fills, regions, pads and vias read as this document states, and compared with the films on a grid of 25 micrometres. No film lacks anything the records state. What the films hold beyond them is one pad of 50 pixels on the `G4` film of four boards; the text on copper they held is stated now (§16).
- **Two more fixture boards** ship films (§15). The Infinity ESC's `GTL` and `GBL` differ from the document by no pixel. On NFC-WISP `GTL` differs by none, `G1` holds 44 pixels of one pad the film draws and the document does not, and `GBL` differs by 53 pixels, the pad of §15.
- **A film `Gn`** is the n-th mid layer of the copper stack counted from the top (§6), whatever its layer number: on the LimeSDR-USB boards the stack runs through layers 1, 2, 3, 4, 5, 10, 11, 6, 7, 8, 9, 32, and `G5` is layer 10.
- **Mechanical and keep-out films.** A film `GMn` is mechanical layer n and `GKO` the keep-out layer. The ten boards ship 29 of them, compared the same way inside the board's outline, each layer drawn with its tracks, arcs, fills, regions, texts and the pads on it. 25 differ by no pixel outside the boxes of the texts stated without lines (§16), one of them empty like its layer. The nRF52840 development board's `GM16` holds two TrueType texts and nothing else, as the layer does (§6). Three differ only where a text is set in a frame (§16): 9 pixels on the NFC antenna's `GM4`, 2,529 on `GM15` of each LimeSDR-USB 1v2 board.
- **A pad on a mechanical layer** is drawn on that layer's film as on a copper film. The `GM14` film of the LimeSDR-USB 1v4 board, its bottom assembly layer, holds 435 flashes: each is one of the 435 pads that footprints hold on mechanical layer 14, round figures of 0.2, 0.254, 0.5 and 0.508 mm that mark pin 1 and the like.
- What a mechanical film holds outside the board's outline (a title block, notes, tables) is outside the comparison.

## 11. Vias

One block, opening with the common header. The layer byte is 74 on all 86,200 vias.

| Offset | Size | Field |
| --- | --- | --- |
| `+0x0D`, `+0x11` | i32, i32 | Position |
| `+0x15` | i32 | Pad diameter |
| `+0x19` | i32 | Hole diameter |
| `+0x1D`, `+0x1E` | u8, u8 | The first and last layer number of the span: 1 and 32 on 83,576 vias, another pair on 2,624 |
| `+0x1F` | 19 bytes | The plane values in force for the via (§15) |
| `+0x36` | i32 | Solder mask expansion: how far the mask opening reaches beyond the pad (§14) |
| `+0x4A` | u8 | Diameter mode: `0` on 84,329 vias, `1` on 26, `2` on 1,845 |
| `+0x4B` | 32 × i32 | A diameter for each of the layers 1 to 32 |
| `+0xD1` | 32 × u8 | For each of the layers 1 to 32, `1` where the via has no pad on that layer |

- The block is 203 to 609 bytes long; the fields from `+0x4A` are read where the block is long enough to hold them.
- **Against the export:** position, diameter, hole and span are the export's `X`, `Y`, `DIAMETER`, `HOLESIZE`, `STARTLAYER` and `ENDLAYER` on all 4,209 exported vias. All of them run from top to bottom and have mode 0.
- **Removed pads:** the export of one fixture board lists the layers a via has no pad on (`REMOVEDPADS`), and the bytes at `+0xD1` are that list on all 2,099 of its vias. The inner-layer films of the four LimeSDR-USB boards show a via's pad on exactly the other layers.
- **Unconfirmed:** in mode 1 the top, mid and bottom diameters are the entries of layers 1, 2 and 32, and in mode 2 each layer has its own entry. With mode 0 all 32 entries equal the diameter at `+0x15` on 84,075 vias and differ from it on 254. No via in a mode other than 0 has a vendor output beside it.

## 12. Pads

Six blocks. Block 1 is the pad's name, a length byte and that many characters. Block 5 is the main block and opens with the common header. Block 6 is the extension block: empty on 135,064 pads and 596 bytes or longer on 28,901. Blocks 2 to 4 are 1, 5 and 1 bytes long on every pad. **Unknown.** What they carry.

The main block:

| Offset | Size | Field |
| --- | --- | --- |
| `+0x0D`, `+0x11` | i32, i32 | Position: the centre of the hole |
| `+0x15`, `+0x19` | i32, i32 | Width and height on the top layer |
| `+0x1D`, `+0x21` | i32, i32 | Width and height on the mid layers |
| `+0x25`, `+0x29` | i32, i32 | Width and height on the bottom layer |
| `+0x2D` | i32 | Hole diameter; 0 for a pad with no hole |
| `+0x31`, `+0x32`, `+0x33` | u8 × 3 | Shape on the top, mid and bottom layers: `1` round (77,168 pads), `2` rectangle (86,700), `3` octagon (90). 7 pads mix two shapes. |
| `+0x34` | f64 | Rotation |
| `+0x43` | 19 bytes | The plane values in force for the pad (§15) |
| `+0x3C` | u8 | Non-zero for a plated hole |
| `+0x3E` | u8 | Figure mode: `0` one figure on every layer (163,797 pads), `1` a top, a mid and a bottom figure (160), `2` a figure for each layer (8) |
| `+0x56` | i32 | Paste expansion: how far the paste reaches beyond the pad; negative for a smaller one (§14) |
| `+0x5A` | i32 | Solder mask expansion: how far the mask opening reaches beyond the pad (§14) |
| `+0x65`, `+0x66` | u8, u8 | How the paste and the solder mask opening is given: `1` by a rule, `2` by the pad's own value |

The extension block:

| Offset | Size | Field |
| --- | --- | --- |
| `+0x000`, `+0x074` | 29 × i32 each | Width and height on each of the layers 2 to 30 |
| `+0x0E8` | 29 × u8 | Shape on each of the layers 2 to 30 |
| `+0x106` | u8 | Hole shape: `0` round, `1` square, `2` slot |
| `+0x107` | i32 | Slot length; the slot's width is the hole diameter |
| `+0x10B` | f64 | Slot rotation |
| `+0x113`, `+0x193` | 32 × i32 each | For each of the layers 1 to 32, how far the figure's centre lies from the hole, x and y |
| `+0x214` | 32 × u8 | For each of the layers 1 to 32, `9` where the figure is a rounded rectangle |
| `+0x234` | 32 × u8 | For each of the layers 1 to 32, the corner radius of a rounded rectangle, in percent of half its shorter side |

- **Against the export:** on all 8,121 exported pads the name, position, hole, top size, rotation, plated flag, net and component are the export's `NAME`, `X`, `Y`, `HOLESIZE`, `XSIZE`, `YSIZE`, `ROTATION`, `PLATED`, `NET` and `COMPONENT`. The top shape is the export's on all of them: 3,533 round, 1,982 rectangles and 2,606 rounded rectangles, whose corner percent is `TOPLAYERCRPCT`. The hole shape is `HOLETYPE` (8,071 round, 24 square, 26 slots), slot length and rotation are `HOLEWIDTH` and `HOLEROTATION` on the 50 pads that are not round, and the two opening modes are `PASTEMASKEXPANSIONMODE` and `SOLDERMASKEXPANSIONMODE` (`Rule` and `Manual`).
- **A rounded rectangle** has `1` in the main block's shape byte and `9` in the extension block: 26,733 pads.
- **A pad on layer 74** has its figure on every copper layer; all 16,584 pads with a hole lie on it, and 190 pads without one. A pad on another layer has its figure on that layer alone.
- **A pad on the bottom side** shows its figure flipped top to bottom and then turned by its rotation, as seen from above the board. The bottom films agree with pads drawn so, and a bottom-side component's pads then have the figures and turns of its top-side copies (§9).
- **Slots:** 903 pads have a slot. Its rotation is 0 on 715, 90 on 164, 270 on 18 and 45 or 315 on 6. **Unconfirmed:** the rotation is counted in the pad's own frame, before the pad's rotation; the films compared hold copper alone, so no slot is on them.
- 276 pads have a figure off its hole, by the same distance on every layer. 197 pads have a hole and a top size of zero. 185 pads have no name, 58 of them a component's pad on a net.
- All 160 pads in figure mode 1 and all 8 in mode 2 are outside the exported boards. **Unconfirmed:** the reading of the mid and per-layer figures for them. **Unconfirmed:** how far an octagon's corners are cut; none is exported or on a film.
- **Instances of one footprint differ by the grid's rounding.** Altium stores each placed point, and the component's own position, rounded to the 2.54 nm grid, so a point seen from its component is up to one unit off along each axis, and two components of one footprint differ by up to two. Compared exactly, the 4,660 footprint names of the 218 boards give 13,633 distinct footprints. For each one after the first of its name, the largest difference along an axis from the nearest earlier one, where both sit at quarter turns:

  | Units apart | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | Footprints | 3,619 | 1,946 | 307 | 66 | 23 | 31 | 14 | 23 | 24 | 141 | 24 | 51 |

  The counts fall away over the first four units and are level from the fifth on, with 141 at ten units, a thousandth of a mil. 206 more lie between 12 and 400 units (a micrometre), 1,017 further apart, and 742 hold another set of pads or figures. Where a component is turned to another angle the same fall ends at 5 units, since a turn spreads the rounding over both axes: 265, 151, 55, 38, 22, then 1 to 4 for each further unit.
- **One footprint** is therefore every instance of a name that agrees to within 4 units (10.16 nm) along each axis, or 4√2 units (14.37 nm) where one of the two is turned off the quarter turns. One rounding of a point and of its component's position accounts for 2 units. **Unconfirmed:** what accounts for the third and fourth; a second rounding of each, as when a placed component is moved by a distance off the grid, would. Compared so, the 4,660 names give 6,887 footprints: 3,786 names give one, 482 two, 305 three to five and 87 six or more.

## 13. Regions

A region is a filled outline with holes. Two storages hold the regions, `Regions6` and `ShapeBasedRegions6`, with the same number of records on every board. `ShapeBasedRegions6` states the arcs of an outline, and every one of its 107,918 records ends where the layout below ends.

| Offset | Size | Field |
| --- | --- | --- |
| `+0x00` | 13 bytes | The common header (§5) |
| `+0x0E` | u16 | The number of holes |
| `+0x12` | u32 | The length of the properties text |
| `+0x16` | text | Properties, as a text record (§4) |
| then | u32 | The number of outline vertices, n |
| then | (n + 1) × 37 bytes | The outline's vertices; the last repeats the first |
| then, for each hole | u32, then that many pairs of f64 | The hole's points, x and y |

An outline vertex:

| Offset | Size | Field |
| --- | --- | --- |
| `+0x00` | u8 | Non-zero where an arc runs from this vertex to the next |
| `+0x01`, `+0x05` | i32, i32 | The vertex |
| `+0x09`, `+0x0D` | i32, i32 | The arc's centre |
| `+0x11` | i32 | The arc's radius |
| `+0x15`, `+0x1D` | f64, f64 | The arc's start and end angle |

- **An arc's direction of travel** is the one that starts at its own vertex, as on the board shape (§7): counterclockwise where the point of the circle at the start angle lies on the vertex, clockwise where the point at the end angle does. 5 arcs fit neither way.
- **An outline of one vertex:** 234 regions, in both storages, 3 of them of kind 1. A single point encloses nothing. No region has an outline of two vertices.
- **`KIND`** is `0` on 85,297 regions, a filled figure; `1` on 22,569, a cutout of the pours around it; `2` on 52, all of one board. **Unknown.** What kind 2 is.
- **`ISBOARDCUTOUT=TRUE`** marks a hole through the board: 195 regions, each also `KEEPOUT=TRUE` with a keepout byte (§5) of 0.
- **`V7_LAYER`** is a layer token. 170 regions lack it, the 195 board cutouts state `MULTILAYER` on layer 56, and 77 regions state `CONNECT` on layer 1 or 32. On the other 107,476 it is the token of the layer byte's layer, with `KEEPOUT` for layer 56.
- **A pour's regions** carry the index of their polygon and no net of their own: 26,621 regions. The net is the `NET` of the `Polygons6` record. 464 tracks carry a polygon index the same way: the lines of a hatched pour.

## 14. Mask and paste openings

A pad and a via carry the expansion in force for them, whether a rule or their own value set it (§11, §12). A track, arc, fill or region asks for an opening through a record of `ExtendedPrimitiveInformation`, a stream of text records (§4):

| Key | Value |
| --- | --- |
| `PRIMITIVEOBJECTID` | `Region`, `Track`, `Arc` or `Fill`: the stream the figure is in |
| `PRIMITIVEINDEX` | The figure's index in that stream, counted from 0 |
| `TYPE` | `Mask` on every record |
| `SOLDERMASKEXPANSIONMODE`, `PASTEMASKEXPANSIONMODE` | `None`, `Rule` or `Manual` |
| `SOLDERMASKEXPANSION_MANUAL`, `PASTEMASKEXPANSION_MANUAL` | The expansion of a `Manual` opening |

- **The records:** 588 on 42 boards: 520 regions, 36 fills, 29 tracks and 3 arcs. Every index is inside its stream and no figure has two records. The solder mode is `Manual` on 335, `Rule` on 252 and `None` on 1; the paste mode is `None` on 483, `Rule` on 102 and `Manual` on 3.
- **Against the export:** on the two exported fixture boards the value at a pad's `+0x5A` is the export's `CSE` and the one at `+0x56` its `CPE` on all 8,121 pads, and the value at a via's `+0x36` is `CSE` on all 4,209 vias. The export lists no region.
- **A pad's mask opening** is its figure with the solder expansion added on every side, on each side of the board the pad has copper on and is not tented on (§5). A rounded rectangle keeps the centres of its corners, so their radius grows by the expansion. **Unconfirmed:** the opening over an octagon; none is on a mask film.
- **A pad's paste** is its figure with the paste expansion added, for a pad on the top or the bottom layer. A pad on layer 74 has none.
- **A via's mask opening** is a circle of its diameter plus twice the expansion, on each outer layer its span reaches and it is not tented on.
- **From the hole:** a `SolderMaskExpansion` rule with `SOLDERMASKFROMHOLE=TRUE` measures the expansion from the edge of the hole, and the opening is a circle of the hole plus twice the expansion. No byte of the via record states it; the rule does. 4 boards hold such a rule, 3 with the scope `IsVia` and 1 with `All`. On the Infinity ESC board the rule is `IsVia` at 4 mil: its 626 vias have a hole of 8 mil and a pad of 20 mil, and both mask films flash each one as a circle of 12 mil. The reader takes a via's opening from the hole where the first enabled rule by priority whose scope is other than `IsPad` has the scope `IsVia` or `All`, says `TRUE`, and states the expansion the via carries. **Unconfirmed:** whether a pad takes the setting from an `All` rule, and whether a via whose expansion is its own value (`Manual`) takes it. No board with a mask film shows either; the reader opens both from the copper.
- **A round pad of no size** opens the mask by a circle of twice its expansion: 5 mounting holes of one fixture board, each a 0.1 mm flash on both mask films.
- **A figure's opening** is the figure grown by the expansion: a line is that much wider on each side, and an area reaches that far beyond its edge, with round corners. It is on the mask or the paste of the figure's side.
- **A keepout's opening is not plotted.** Two fixture boards hold keepout regions with a record, each beside a copper region of nearly the same outline; the mask films open the copper region's outline and not the keepout's.
- **`Rule`** takes the expansion of the board's `SolderMaskExpansion` or `PasteMaskExpansion` rule (`Rules6`: `RULEKIND`, `ENABLED`, `PRIORITY`, `SCOPE1EXPRESSION`, `EXPANSION`). 34 of the 42 boards have one enabled solder rule, over every object (`All`). One fixture board has two, `isVia` at 4 mil with priority 1 and `All` at 3 mil with priority 2, and its mask film opens a region in `Rule` mode by 3 mil. **Unconfirmed:** which rule decides where one has another query; 24 openings of two boards depend on it or sit off the outer copper layers.
- **Against the films:** the eight fixture boards that ship Gerber files (§10) ship 16 solder mask films (`GTS`, `GBS`) and 14 paste films (`GTP`, `GBP`). Drawn from the pads, vias and figures read as this section states and compared on a grid of 25 micrometres, none of the 30 films differs from the document by a pixel. Three of them are empty, as the document's layer is. The two boards of §15 add 4 mask and 4 paste films: six agree to the pixel, and the bottom mask and paste films of NFC-WISP differ by the one pad §15 describes.

## 15. Internal planes

An internal plane (layers 39 to 54, §6) is copper everywhere except where something removes it. 17 boards have planes in their copper stack, 29 planes in all.

**The areas.** Each plane has one `Polygons6` record or more with `POLYGONTYPE=Split Plane`, `LAYER=PLANEn`, a `NET` index and the vertices `VXn`, `VYn`. An area's outline runs along the edge of the board pullback and of the lines that split the plane. No area of the 29 planes has an arc vertex. An area that lies inside another is cut out of it, with a line along its edge as wide as the narrowest line the plane draws: the area's stored edge lies within about 1.5 µm of the edge of the split line that bounds it (fmc-dio, plane `PLANE2`, two `LVDS_REF` areas inside a `P3V3` area), so the cut alone leaves a strip of the outer area, about 1.5 µm wide, touching the inner one where the split line separates them. No fixture with a plane film has a nested area: unverified against a film. 3 planes have an area on no net.

**What is drawn on the layer.** A track, arc, fill or region on a plane layer removes copper: the split lines, the pullback along the board edge, and drawn cutouts. All 1,207 primitives on layers 39 to 54 are of this kind. A region marked as a board cutout (§13) removes copper from every plane.

**The copper of an area.** An area is the plane's region, and what the layer draws inside it is copper removed from it, so the document's pour is the area less every line and area the layer draws: a line as the area its round pen covers, an arc as the band its pen covers. Each piece left is a pour under the area's net, and what was drawn stays on the layer as a drawing. The antipad and the thermal of a hole are on its padstack and are not taken out.

- **NFC-WISP**: the area is 1,942.1 mm² and the layer draws a rectangle and lines inside it; the pour is 1,850.3 mm². The ODB++ job written from the same layout leaves 1,850.6 mm² of copper on that plane (`docs/odbpp-format.md` §13).
- **Infinity ESC**: the ground plane's area is 1,797.2 mm² and its pour 1,791.0 mm²; the job leaves 1,791.1 mm². The five areas of the split plane are five pours under the same five nets as before, their sizes unchanged.
- On the 19 boards with planes among the fixtures and the collection, 32 planes, the pours come to 158 and no subtraction failed; the slowest of those boards reads in 0.9 s. A subtraction that fails leaves the area whole, and the board's note counts it.
- **Open:** 86 of the 158 pours, on 3 boards, are strips and corners less than 5 micrometres wide, 1.46 mm² of 218,465.5 mm² in all: copper left between an area's outline and the edge of a line beside it, or between two lines that almost meet. The file states them, and a film on a grid of 25 micrometres cannot show whether the board has copper there. They are stated as pours under the area's net.

**The plane values of a hole.** A via (`+0x1F`) and a pad (main block, `+0x43`) carry 19 bytes:

| Offset | Size | Field |
| --- | --- | --- |
| `+0` | u8 | Connect style: `0` not connected, `1` thermal relief, `2` direct |
| `+1` | i32 | Relief conductor width: the width of a spoke |
| `+5` | u16 | Relief entries: the number of spokes; 4 on every hole of the 17 boards |
| `+7` | i32 | Relief air gap: the width of the ring the relief removes |
| `+11` | i32 | Relief expansion: how far copper reaches from the hole's edge before the ring |
| `+15` | i32 | Plane clearance: how far the copper of another net keeps from the hole's edge |

- **Against the rules:** on three boards examined the values equal the board's `PlaneClearance` and `PlaneConnect` rules for every hole, as the mask and paste expansions do (§14).
- **A hole off the plane's net** has an antipad: a circle of the hole plus twice the clearance, removed from the plane.
- **A hole on the net of the area around it** with style 2 has nothing: the copper reaches the hole. With style 1 it has a thermal relief: a ring from the hole plus twice the expansion to the hole plus twice the expansion and the air gap, crossed by four spokes of the conductor width at 45, 135, 225 and 315 degrees.
- **A hole whose centre lies on a drawn figure of the plane** (a split line) is held by no area and has the antipad.
- **A via whose span ends before the plane** has nothing on it.
- **Holes through a plane, by case**, on the 17 boards (and on the two with plane films), where "on a net" says the hole carries a net, the plane's or another: round, direct, on a net 11,371 (648); round, relief, on a net 1,143 (153); round, not connected, on no net 286 (1); round, direct, on no net 14 (0); round, relief, on no net 7 (0); a slot or a square hole, direct 8 (0), relief 8 (0). `docs/decision-tables/altium-plane-holes/` has every case.

**Against the films.** A plane film (`GPn`, the n-th plane of the stack from the top) draws the removed copper. Two fixture boards ship them:

- **Infinity ESC**, two planes, one whole on one net and one split among five nets by five areas: `GP1` and `GP2` drawn from the document as this section states differ from the films by no pixel on a grid of 25 micrometres. Its antipads are flashes of the hole plus twice the clearance, and every hole on a net is connected directly. Tested by geometry, each of the 283 holes on the five nets of the split plane lies inside an area of its own net and inside no other; of the 366 other holes 21 lie in no area.
- **NFC-WISP**, one plane and one mid layer: `GP1` differs by no pixel. all 153 holes through the plane have style 1. The 30 on the plane's net are flashed as Gerber's thermal primitive with the diameters, gap and rotation above, 120 on other nets as antipads, and 3 lie in no area.
- **LimeSDR-XTRX rev5**, checked on a local copy and not a fixture: its blind and buried vias leave nothing on a plane their span does not reach, and 47 vias of the surrounding net whose centres sit on a split line are flashed as antipads. `GP1` and `GP3` differ by no pixel; `GP2` differs by 166 pixels, one via at the very edge of a split line.

**One pad of NFC-WISP the outputs hold differently.** A square pad turned 45 degrees on the bottom side is 0.43 mm in the board with a mask expansion of 3 mil. The Gerber bottom copper film and the ODB++ job beside it both draw it 0.52 mm, and the bottom mask and paste films leave it out. The outputs were made from another state of that pad. The render test pins the pixels it accounts for.

- **Unknown.** The antipad and relief of a slot or a square hole through a plane: 16 holes on 4 boards, none on a board with a plane film. The reader states none and counts them.
- **Unknown.** What a plane does at a hole on its net with style 0, and a relief of other than four spokes. No board has either.
- **Unknown.** What a figure on layer 74 or a keepout does to a plane. No board has either on a plane.
- **Unconfirmed:** the spokes turn with the pad. The document states the relief in the padstack, so a pad turned by other than a quarter turn has its spokes turned with it. Every relief on a film belongs to a hole turned by a multiple of 90 degrees, where both readings draw the same figure.

## 16. Texts

A `Texts6` record (§5) is two blocks: the main block and the string. Offsets are decimal, in the main block; lengths are in the file's unit.

| Offset | Size | Field |
| --- | --- | --- |
| 0 | 13 | The common header (§5): layer, flags, net, polygon, component |
| 13 | i32 × 2 | The text's point, x and y |
| 21 | i32 | Height |
| 25 | u16 | Stroke font: 1 Default, 2 Sans Serif, 3 Serif |
| 27 | f64 | Rotation in degrees, counter-clockwise; 360 occurs and is 0 |
| 35 | u8 | Mirrored |
| 36 | i32 | Stroke width |
| 40 | u8 | The text is its component's comment |
| 41 | u8 | The text is its component's designator (§9) |
| 43 | u8 | How the text is drawn: 0 with a stroke font, 1 with a TrueType font |
| 44 | u8 | Bold |
| 45 | u8 | Italic |
| 46 | 64 | The TrueType font's name, UTF-16, zero-ended |
| 110 | u8 | Inverted |
| 111 | i32 | The border of an inverted text |
| 115 | u32 | The text's index in `WideStrings6` |
| 123 | u8 | The inverted text uses a frame |
| 124 | i32 × 2 | The frame's width and height |
| 132 | u8 | Justification in the frame, 1 to 9 |
| 133 | i32 | Offset of the text from the frame |
| 230 | u8 | The text is set in a frame, which places and wraps it |

The string block is a length byte and that many bytes of one code page, so it holds 255 bytes at most. `WideStrings6` holds the whole string in UTF-16 under the index at `+115`.

- **Export:** on the LimeSDR-USB 1v4s fixture the fields above equal the `X`, `Y`, `HEIGHT`, `FONT`, `ROTATION`, `MIRROR`, `WIDTH`, `COMMENT`, `DESIGNATOR`, `USETTFONTS`, `BOLD`, `ITALIC`, `FONTNAME`, `INVERTED`, `MULTILINE` and frame values of Altium's ASCII export on 2,925 of the 2,939 text records, paired by point, height and string, since the export lists texts in another order.
- **How a text is drawn:** over the 124,510 texts of 218 boards the bytes at `+43` and `+160` hold the same value on every text (0 on 119,893, 1 on 4,617). The byte at `+45` differs from them on 4,418 texts, so it is the italic switch. Every text the films draw as strokes has 0 at `+43`. No text of a third kind (a barcode) occurs.
- **Fonts:** 112,147 stroke texts use the Default font (207 boards), 7,746 Sans Serif (30 boards), none Serif. 4,617 texts on 98 boards are TrueType. A stroke text's name field still holds a font name, `Arial` on most; it says nothing about a stroke text.
- **The string:** the Unicode string under the text's index equals the string block on 101,824 texts, is the same text with characters the code page lacks on 249, and is the whole of a string the block cuts at 255 bytes on 47. 22,350 texts have no Unicode string, on boards whose `WideStrings6` holds fewer strings than the board has texts. A text whose string block is empty is empty: on 40 such texts the index names a one-character string that is not the text's.
- **Inverted:** 1,257 texts have the byte at `+110` set, 1,256 of them TrueType. **Unknown.** What Altium draws for them. The document states such a text without lines.
- **Layers:** 53,609 texts are on the top overlay, 36,328 on the bottom overlay, 33,262 on mechanical layers, 272 on copper, 988 on layer 73.

### A component's texts

Each component has one designator text and one comment text (41,843 of each). `NAMEON` and `COMMENTON` of the component (§9) say whether each is drawn.

- **Against the films:** on the overlay and copper films of the ten fixture boards with Gerber files, 3,323 of the 3,324 designator texts of a component with `NAMEON=TRUE` are drawn, stroke for stroke, and 0 of the 566 with `NAMEON=FALSE`. The one missing is R2 of NFC-WISP, the part whose pad the outputs hold in another state (§15): its film draws the designator 0.15 mm from where the board holds it.
- 1 of 1 comment text with `COMMENTON=TRUE` is drawn and 0 of 4,004 with `COMMENTON=FALSE`.

### Special strings

A string that begins with a dot names a value Altium fills in when it draws the text. 19,783 texts are `.Designator` (in either case), 4 `.Comment`, 68 some other name.

- **`.Designator`** texts are free texts that belong to a component, neither its designator text nor its comment text, on mechanical layers. The assembly films of five fixture boards (`GM7` and `GM8` of the nRF52840 development board, `GM14` and `GM15` of the four LimeSDR-USB boards) draw the component's designator, the string of its designator text, at the point of every single-line one, whether the component's `NAMEON` is `TRUE` or `FALSE`: on the nRF52840 board's `GM7` 159 with `TRUE` and 171 with `FALSE`, on LimeSDR-USB 1v4 `GM14` 450 and 122, on its `GM15` 269 and 4. Drawn from the document, those films lack no pixel of these texts. So `NAMEON` switches the designator text and no other.
- The reader takes every string that begins with a dot and a letter as such a name. The 37 it states on 218 boards carry 22 names, each a special string or a parameter of the project (`.PCB_TITLE`, `.Print_Date`, `.VariantName`, `.legend`); no literal text begins that way.
- **Unknown.** What Altium draws for any other name. The fixture boards hold `.PCBNumber`, `.PCBRevision` and `.ProductName`, each in a TrueType font, and no film settles their values.

### The Default stroke font

Altium plots a stroke text as line draws of a round aperture of the stroke width. With each draw brought into the text's frame (the point subtracted, the rotation undone, x negated for a mirrored text, divided by the height it is drawn at), every end of every stroke lies on a whole sixth of that height, x from 0 to 5/6 and y from -2/6 to 7/6. All strokes are straight. A single-line text starts at its point with its baseline through the point, and a capital is one drawn height tall.

- **The height drawn** is 0.999677 of the height the record states: the lines of a text are the table's, scaled by that factor about the text's point, the same along the text and across it. Measured as the slope of each film draw's end against the table's, from the text's point, per board: temperatureSensor -323.7 ± 1.5 parts per million, Infinity ESC -324.3 ± 0.6, NFC-WISP -323.5 ± 0.5, the four LimeSDR-USB boards -323.2 to -323.5 ± 0.1 each and -323.26 together. The films of the nRF52840 development board and the aberrant sound module round to 2.54 µm and fit -277 ± 9 and -311 ± 4. Split by rotation, mirror, height and stroke width, the fits run from -320.2 to -324.6, so the factor is stated to one part per million and no further. With it, every line is a draw of its film to one step of the film's coordinates: 191,732 lines on 38 films of nine boards, the largest offset 0.082 µm on the 0.1 µm films, 0.194 µm on the 0.254 µm films and 1.79 µm on the 2.54 µm films (`test/integration/board-render.test.ts`). The 13 lines of the designator of R2 on NFC-WISP are the exception: its outputs place that text elsewhere.
- **Unknown.** Where the factor comes from. No vendor statement gives it. It does not move with the stroke width (ratios of width to height from 0.167 to 0.273), the height, the rotation or the mirror, so the pen does not enter the height. Many ratios of whole numbers fall inside the fits (3093/3094 and its neighbours) and none is singled out, and no conversion between mils, millimetres and the file's unit gives it.

- **The table:** 74 characters were measured, each as the strokes most of its occurrences share: the space and `# % ( ) + , - . / 0-9 : = > A-Z _ a-z` without `j` and `q`. `src/boards/altium/glyphs.ts` holds them.
- **The advance** to the next character is one height, and 5/6 of it after `1 I i l t f ( ) . : >`. `%` occurs only at the end of a line, so its advance is unknown.
- **Fit:** 4,083 single-line texts of the fixture films are drawn stroke for stroke by the table: 3,323 designators, 759 free texts and 1 comment.
- **Occurrences** of each character in those texts: space 763, `#` 8, `%` 8, `(` 40, `)` 44, `+` 14, `,` 11, `-` 64, `.` 110, `/` 54, `0` 595, `1` 1,716, `2` 1,288, `3` 1,048, `4` 752, `5` 671, `6` 592, `7` 572, `8` 519, `9` 517, `:` 148, `=` 26, `>` 4, `A` 260, `B` 135, `C` 1,622, `D` 224, `E` 200, `F` 342, `G` 141, `H` 33, `I` 253, `J` 99, `K` 26, `L` 201, `M` 293, `N` 382, `O` 116, `P` 225, `Q` 17, `R` 1,378, `S` 230, `T` 318, `U` 80, `V` 70, `W` 56, `X` 80, `Y` 58, `Z` 1, `_` 76, `a` 186, `b` 48, `c` 139, `d` 69, `e` 237, `f` 32, `g` 58, `h` 79, `i` 266, `k` 56, `l` 155, `m` 208, `n` 220, `o` 278, `p` 118, `r` 179, `s` 173, `t` 242, `u` 54, `v` 3, `w` 14, `x` 2, `y` 45, `z` 23.
- **Coverage:** of the stroke texts in the Default font outside a frame on 218 boards, 1,611 hold a character the table lacks. The most frequent are `±` 258, `µ` 242, `Ω` 234, `}` 213, `*` 183, `j` 172, `@` 117, `'` 99.
- **Against the films, pixel by pixel:** the top and bottom overlay films of the ten boards were added to the comparison of §10, 20 films. A text the document states without lines is left out of both pictures with a box along its line. 9 films then differ by no pixel, one is empty, 9 differ only by what texts set in a frame draw outside that box (with the frames left out as well, by no pixel), and the bottom overlay of NFC-WISP differs by the designator of R2 alone. The copper films differ by no pixel where text on copper was their gap.

### A text in a frame

7,848 texts are set in a frame (`+230`): the frame's width and height at `+124`, one of nine justifications at `+132`. The string may hold line breaks, and the frame wraps a line longer than its width.

- **Observed:** with justification 2 a line starts one stroke width from the frame's left edge; with 5 it is centred; the lines are centred vertically by their extent including descenders. That places 609 of the 764 lines of framed texts on the fixture films.
- **Unknown.** The other justifications, the pitch between lines, and where a line wraps. Two long lines of one framed note on the `GM1` film of two LimeSDR-USB boards differ from the table by one stroke of a `.`.

## 17. Rules, net classes and differential pairs

**Net classes and pair classes.** `Classes6` holds one text record per class: `NAME`, `KIND`, `SUPERCLASS` and the members `M0`, `M1` and on. `KIND` 0 is a class of nets and 6 a class of differential pairs. A record with `SUPERCLASS=TRUE` is a class Altium keeps itself (`All Nets`, `All Differential Pairs`). Of the 8,874 members of the net classes on the 218 boards, 8,588 name a net of the board; the others name a net the board no longer has.

**Differential pairs.** `DifferentialPairs6` holds one text record per pair: `NAME`, `POSITIVENETNAME` and `NEGATIVENETNAME`. On all 1,516 pairs both names are nets of the board.

**Rules.** `Rules6` holds one text record per rule (§4): `RULEKIND`, `NAME`, `ENABLED`, `PRIORITY`, `SCOPE1EXPRESSION`, `SCOPE2EXPRESSION` and the keys of its kind. Lengths are text in mils. The lowest `PRIORITY` number governs where two rules of a kind reach one object, as for the mask rules (§14). The 218 boards hold 1,292 enabled rules of the five kinds below and 8,702 of other kinds.

| `RULEKIND` | Enabled | Keys |
| --- | --- | --- |
| `Width` | 319 | `MINLIMIT`, `MAXLIMIT`, `PREFEREDWIDTH`, and by layer `MINWIDTH`, `MAXWIDTH`, `PREFWIDTH` |
| `Clearance` | 456 | `GAP`, between the objects of the two scopes |
| `DiffPairsRouting` | 355 | The gap: `MINLIMIT`, `MAXLIMIT`, `MOSTFREQGAP`, and by layer `MINGAP` on 5, `MAXGAP` on 7 and `PREFGAP` on 37. The width by layer: `MINWIDTH`, `MAXWIDTH`, `PREFWIDTH`. `MAXUNCOUPLEDLENGTH`. |
| `Length` | 3 | `MINLIMIT`, `MAXLIMIT` |
| `MatchedLengths` | 159 | `TOLERANCE`; with `USEDELAYUNITS=TRUE` (11) the tolerance is a time |

- **A value by layer** is keyed `TOPLAYER_`, `MIDLAYERn_` for layer n + 1 and `BOTTOMLAYER_` before its word. A rule carries layer keys for layers outside the board's stack too.
- **A scope** is a query. `All` is every object. `InNetClass('X')`, `InNet('X')`, `InDifferentialPair('X')` and `InDifferentialPairClass('X')` name a class, a net or a pair, with or without a space before the parenthesis, in any letter case, alone, in parentheses or joined by `or`. `InNetClass('All Nets')` is every net. Other queries name layers, rooms, polygons, footprints and object kinds (`OnLayer`, `WithinRoom`, `InPolygon`, `HasFootprint`, `IsVia`, `InxSignalClass`).
- **Stale names.** 167 rules name only classes, nets or pairs the board does not have: 115 of the class names are in no class record of a board that has other net classes. Such a rule governs nothing.
- **Against Altium's design rule check reports:** the four LimeSDR-USB fixture boards ship the report Altium wrote, which states each rule with its values in millimetres and its scope, for example `Width Constraint (Min=0.1mm) (Max=5mm) (Preferred=0.2mm) (All)`, `Clearance Constraint (Gap=0.1mm) (All),(All)`, `Matched Lengths(Tolerance=1mm) (InNetClass('LMS_PORT1'))` and `Differential Pairs Uncoupled Length using the Gap Constraints (Min=0.1mm) (Max=0.3mm) (Prefered=0.2mm) and Width Constraints (Min=0.1mm) (Max=0.3mm) (Prefered=0.2mm) (InNetClass('RX_RF'))`. The width and clearance lines over every object, and every differential pair and matched length line over net classes and nets, equal the keys above on all four boards: `PREFEREDWIDTH`, `MINLIMIT`, `GAP`, `MOSTFREQGAP`, `PREFWIDTH` and `TOLERANCE`, and for a differential pair rule the gap's `MINLIMIT` and `MAXLIMIT` and the width's `MINWIDTH` and `MAXWIDTH`.
- **`MAXUNCOUPLEDLENGTH`** is named by the file's own key, on all 355 rules. No shipped report states its value.
- **Unknown.** Which value Altium applies on a stack layer whose layer key differs from the rule's one value: no shipped report states such a rule. What the keys of the other rule kinds mean.

## Open questions

- The framing and contents of the storages marked **Unknown.** in §2.
- The other flag bits of the common header, and the polygon indexes past the end of `Polygons6` (§5).
- What the GUID entries of `FileVersionInfo` mark (§3).
- The code page of bytes above `0x7F`, and what the repeated `UNICODE` key carries outside `PrimitiveParameters` (§4), and whether Altium shows a parameter's `UNICODE__` string where it holds UTF-8 bytes read as Windows-1252 (§9).
- The layer numbers of the tokens marked † and the layer `CONNECT` names (§6).
- What Altium draws for a board shape arc whose ends do not lie on its vertices (§7).
- The keys of `Components6` not listed (§9).
- Whether a board with variants writes parameter groups for a variant, and what Altium shows as a component's description and comment, which the reader does not state as `properties` (§9).
- What Altium shows as the designator of a component whose designator text is empty (§9).
- The point a rotated fill turns about (§10).
- A via's diameters in modes 1 and 2, and what the per-layer entries hold in mode 0 where they differ from the diameter (§11).
- A pad's figures in modes 1 and 2, the cut of an octagon's corners, the frame of a slot's rotation, blocks 2 to 4, and what puts instances of one footprint three and four units apart (§12).
- Region kind 2, and the 5 region arcs whose ends fit neither direction (§13).
- The rule that sizes an opening in `Rule` mode where the board's rules carry queries of their own, and whether a pad or a via with its own expansion is opened from the hole (§14).
- A slot or a square hole through a plane, a hole on a plane's net that is not connected, a relief of other than four spokes, and the NFC-WISP pad its outputs draw larger (§15).
- The strokes of the Sans Serif and Serif fonts and of the characters the Default table lacks, the advance of `%`, where the factor between a text's stated height and the height drawn comes from, the placing of a text in a frame, the value of every special string but `.Designator`, and what an inverted text draws (§16).
- Which stack entries belong to which substack, and what dielectric type 0 is (§6).
- The value of a rule on a stack layer whose layer key differs from the rule's one value, a clearance between two scopes, a rule whose scope is a query, and every rule kind but the five of §17.
- The pad master films `GPT` and `GPB`: on two fixture boards they match the pads of the outer copper layer exactly, and on the LimeSDR-USB boards they hold more than those pads (§10).

## What the reader states

`src/boards/altium/document.ts` writes a board as a Universal Board document (`docs/schemas/universal-board.md`). It states the layers, the outline, the components with their footprints and padstacks, the nets, the copper, the drawings, the mask and paste openings, the internal planes and the texts. It states each layer's thickness, material and dielectric values where the board gives them (section 6, The stackup), and the board's net classes, differential pairs and its track width, clearance, differential pair, length and matched length rules (section 17). The board's other kinds of rule are not read yet.

| In the document | From the file |
| --- | --- |
| Lengths | Micrometres, exact to the file's unit: a count × 0.00254 or a text record's `mil` value × 25.4, relative to the origin (§7). |
| `layers` | The stackup top to bottom (§6): the masks, overlays and paste layers the board places in it, each copper layer and each dielectric, with `thickness`, `material`, `dielectricConstant`, `lossTangent` and `dielectricType` where the board states them (a constant of 0 and an empty material are left out); a dielectric the board does not name is `dielectric n`. An internal plane has `plane` and `negative`. Then the other layers 33 to 38, 55, 56 and 73 and the enabled mechanical layers, in number order, those past 16 after the sixteenth. Overlays are `silkscreen`, paste and solder layers `paste` and `soldermask`, every other one `drawing`. Layer 74 is every copper layer at once and is not listed. |
| A layer's `opposite` | The copper layer as far from the other side of the stack; the other side's overlay, paste and solder layer; a mechanical layer's partner in its pair (§6). |
| A repeated layer name | The later layer in the list gets ` (2)` after its name. |
| The outline | The board shape (§7), on a layer named `outline`. A region marked as a board cutout (§13) is a void of it. |
| A component's key | Its designator text; where that is empty, `SOURCEDESIGNATOR`; where both are missing, `component 1`, `component 2` in file order. A designator a board shows twice gets ` (2)` on the later component. |
| A component's `layer` | A copper layer: the stack layer `LAYER` names; for an overlay, paste or solder token the outer copper layer of that side; for a token with no side (`DRILLGUIDE`) the top layer, since the file places such a component unmirrored. |
| A component's `rotation` | `ROTATION` on the top side. On the bottom side `ROTATION` plus half a turn: the document mirrors a bottom footprint left to right, which is the file's flip (§9) turned half way round. |
| A component's `properties` | The parameters of its part's group in `PrimitiveParameters` (§9), under their names, each the `UNICODE__` string where the record has one. A parameter with an empty value is left out, and so are the library ids of a `System` group. A component with no such parameter states no `properties`. |
| A component's `footprint` | `PATTERN`; where it is empty, `footprint 1`, `footprint 2` in file order. The footprint is the component's own primitives with its placement undone. Components whose footprints agree to within the grid's rounding (§12) share one entry, stated with the coordinates of an unrotated top-side component where there is one, else of the first in file order. A footprint that differs beyond that under the same name gets ` (2)`, ` (3)` after it. A component's placed pad therefore lies within 14.4 nm of the file's coordinate, because equal footprint instances share one entry; copper on a net keeps the file's coordinates exactly. |
| A footprint's pads | The component's pads: `pin` the pad's name, `padstack` its padstack, and its rotation in the footprint's frame. A pad with no name states no pin. |
| A padstack | A pad's figures by layer, its hole and whether the hole is plated. A slot is a hole with a width, a height and a rotation. Equal padstacks are one entry, named `padstack 1`, `padstack 2` in the order first met; the file names none. A figure on layer 74 is stated on every copper layer. |
| A mask or paste opening | A pad's and a via's are figures of its padstack on the solder and paste layers (§14). A track's, arc's, fill's or region's is a drawing on that layer: a line of the grown width, or the area and a line of twice the expansion along its edges and its holes' edges. An opening smaller than its area, one sized by a rule with a query of its own, and one of a figure off the outer copper layers are left out and counted in the board's note. |
| `nets` | Every net of `Nets6` with the pins of the pads that carry its index. |
| `copper` | Under a net: tracks and arcs as `tracks`, fills and regions as `pours`, vias as `vias`. Copper on no net is under the empty name. A pour's region takes its polygon's net (§13). A component's copper on a net is here, and its copper on no net is in the footprint's drawings. |
| A via | Its position, its span as two layer names, and a padstack of its diameter on each layer of the span, with no figure on a layer its pad is removed from (§11). |
| A pad of no component | A via with the pad's padstack and rotation. On the bottom side it names the padstack's mirrored entry, `<name> (mirrored)`. |
| An internal plane (§15) | Each area, less the copper the layer draws as removed, is a pour or several on the plane's layer under its net, an area inside it a void of the pour. What is drawn on the layer, and every board cutout, is a drawing on the layer: removed copper. |
| A hole through a plane | The padstack's `antipads` state a circle of the hole plus twice the clearance under the plane's name. Its `thermals` state the relief of a hole with style 1 as a polygon: the outline is the outer circle of the ring, and its one void is the copper that stays, the disc inside the ring and the four spokes. A via states neither for a plane outside its span. A slot, a square hole, a hole on a net with style 0 and a relief of other than four spokes state none and are counted in the board's note. |
| A via's mask opening from the hole (§14) | A circle of the hole plus twice the expansion on the solder layer. |
| A keepout (§5) | A drawing on a layer named `<layer> keepout`, of type `drawing`, listed after the file's layers, with the other side's keepout layer as its `opposite`. |
| `drawings` | Every other track, arc, fill and region of kind 0, on its layer: the board's own under `drawings`, a component's in its footprint. |
| A text (§16) | A text in the board's `drawings` on its layer, a component's too, at its real place: the string, the point, the height, the rotation, `mirrored`, the stroke width as `lineWidth` and the font's name (`Default`, `Sans Serif`, `Serif`, or the TrueType font). The string is the Unicode string where the file has one. A text in the Default font outside a frame, not inverted, whose every character is in the measured table states `shapes`, the lines that draw it. A `.Designator` text states its component's designator. A designator text of a component with `NAMEON=FALSE`, a comment text of one with `COMMENTON=FALSE`, and a text with no characters or no height are not stated. The board's note counts the texts without `shapes` and, apart from them, the special strings stated by name. |
| `rules` (§17) | `netClasses`: each net class with its nets of the board. `diffPairs`: each pair with its two nets. The values of the enabled width, clearance, differential pair and length rules, on what the scope names: `defaults` for every object, else each class, net and pair named; a pair class is its pairs. `trackWidth`, `minTrackWidth` and `maxTrackWidth` from a width rule, `clearance` from a clearance against every object, `diffPairWidth` and `diffPairGap` from the preferred width and gap, `minDiffPairWidth`, `maxDiffPairWidth`, `minDiffPairGap` and `maxDiffPairGap` from their limits, `maxUncoupledLength` from `MAXUNCOUPLEDLENGTH`, `minLength` and `maxLength`. A value is one number, or a number per signal layer of the stack where they differ. Where two rules give one value to one target, the lower priority number gives it. `matchGroups`: a matched length rule under its `NAME`, with the nets its scope names and the `tolerance`. |
| Left out | Figures on layer 74 and keepouts on an internal plane layer, regions of kind 1 and 2 off the planes, regions whose outline is fewer than three vertices, and the texts a component switches off. A pour states its own voids, so a kind 1 region adds nothing to it. The board's note counts its regions of kind 2 and its pads on a net that have no name. |

No file examined reaches the `component N` or `footprint N` name.
