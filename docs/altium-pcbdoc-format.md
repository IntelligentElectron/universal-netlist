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
- **`LAYERnMECHENABLED`** (`TRUE` or `FALSE`) says whether mechanical layer n (57 to 72) is in use. 614,419 primitives lie on an enabled mechanical layer and 750 on one that is switched off. Of the 12 groups of mechanical layers that share a name on one board, 9 have a single layer in use.

### The copper stack

The copper layers of a board, top to bottom, are a chain: it starts at layer 1 and follows `LAYERnNEXT` until the value is 0.

- The chain ends at layer 32 on every board, and `LAYERnPREV` gives the same chain backwards on every board.
- The chain holds 2 layers on 139 boards, 4 on 34, 6 on 11, 8 on 28, 10 on 1, 12 on 4 and 14 on 1. Between layers 1 and 32 it holds mid layers (2 to 31) and internal planes (39 to 54), in any order.
- A mid layer or plane outside the chain is still named, and 1,132 of them carry non-zero links. They hold nothing: all 843,040 primitives on layers 1 to 32 and all 1,207 on layers 39 to 54 lie on a layer of the chain.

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
- `MECHANICAL31` and `CONNECT` occur once each. **Unknown.** The layers they name.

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
| `ROTATION` | Degrees, written as ` 2.70000000000000E+0002`. On every record. **Unknown.** The sense of the angle on a bottom-side component. |
| `SOURCEDESIGNATOR` | The designator of the schematic part. Absent on 1,227 records. The designator the board shows is the component's designator text (below). |

- 22,862 of the `TOP` components have a pad on layer 1, 2,083 have pads on layer 74 only, and 2 have pads on layer 32 only. 16,093 of the `BOTTOM` components have a pad on layer 32, 643 have pads on layer 74 only, and 4 have pads on layer 3 only. All 9 components on `MID1` or `MID4` have their pads on layer 2 or 5.
- The fixture board whose ASCII export is held beside it (§6) has 858 components and 627 nets in both files.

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

## Open questions

- The framing and contents of the storages marked **Unknown.** in §2.
- The flag bits of the common header, and the polygon indexes past the end of `Polygons6` (§5).
- What the GUID entries of `FileVersionInfo` mark (§3).
- The code page of bytes above `0x7F`, and what the repeated `UNICODE` key carries (§4).
- The layer numbers of the tokens marked † and the layers `MECHANICAL31` and `CONNECT` name (§6).
- What Altium draws for a board shape arc whose ends do not lie on its vertices (§7).
- The sense of a component's `ROTATION` on the bottom side, and the keys of `Components6` not listed (§9).
- What Altium shows as the designator of a component whose designator text is empty (§9).

## What the reader states

`src/boards/altium/document.ts` writes a board as a Universal Board document (`docs/schemas/universal-board.md`). So far it states the layers, the outline, the placed components and the net names.

| In the document | From the file |
| --- | --- |
| Lengths | Micrometres, exact to the file's unit: a text record's `mil` value × 25.4, relative to the origin (§7). |
| `layers` | The copper stack top to bottom (§6), an internal plane with `plane`; then layers 33 to 38, 55, 56 and 73 and the enabled mechanical layers, in number order. Overlays are `silkscreen`, paste and solder layers `paste` and `soldermask`, every other one `drawing`. Layer 74 is every copper layer at once and is not listed. |
| A layer's `opposite` | The copper layer as far from the other side of the stack; the other side's overlay, paste and solder layer. |
| A repeated layer name | The later layer in the list gets ` (2)` after its name. |
| The outline | The board shape (§7), on a layer named `outline`. |
| A component's key | Its designator text; where that is empty, `SOURCEDESIGNATOR`; where both are missing, `component 1`, `component 2` in file order. A designator a board shows twice gets ` (2)` on the later component. |
| A component's `layer` | A copper layer: the stack layer `LAYER` names; for an overlay, paste or solder token the outer copper layer of that side; for a token with no side (`DRILLGUIDE`) the top layer, since the file places such a component unmirrored. |
| A component's `footprint` | `PATTERN`; where it is empty, `footprint 1`, `footprint 2` in file order. No pad is stated yet. |

No file examined reaches the `component N` or `footprint N` name.
