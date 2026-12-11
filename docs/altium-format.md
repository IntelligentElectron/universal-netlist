# Altium Designer Schematic Format

How Altium Designer schematics are written and how Altium connects and names what they draw:
files and records, geometry, cross-sheet connectivity, net naming, buses, multi-channel sheets,
signal harnesses, components and design variants. Companion to [`cadence-dsn-format.md`](cadence-dsn-format.md),
which covers Cadence.

## Files

| File | Holds |
|---|---|
| `.PrjPcb` | the project: an INI-like text file listing its documents (`DocumentPath=`), its options, and its design variants |
| `.SchDoc` | one schematic sheet, an OLE compound document of records |
| `.Harness` | the harness types a sheet uses, beside the sheet under the same name |
| `.PrjPcbStructure` | the sheet symbol tree, written when the project is compiled |
| `.PrjPcbVariants` | the alternate parts' symbol data |

A `DocumentPath` is relative to the project, its folders separated by `\`, and may carry further
fields after a `|`.

## Records and streams

A `.SchDoc`'s `FileHeader` stream is a run of records, one per object. Each record is a
four-byte length followed by pipe-delimited key-value pairs and a NUL:

```
|RECORD=27|OWNERINDEX=12|LOCATION.X=410|LOCATION.Y=670|...
```

The first record is the `HEADER`; every other record carries `RECORD=`, its object type. Keys are
written in mixed or upper case depending on the file: `Location.X` and `LOCATION.X` are one key.
Values are Windows-1252 in older files and UTF-8 in newer ones. A value the code page cannot hold
is written a second time under `%UTF8%<key>` in UTF-8, and that copy is the text: `Text=220O` beside
`%UTF8%Text=220Ω`.

`OwnerIndex` names the record that owns this one, counting records from zero after the `HEADER`:
a pin names its component, a sheet entry its sheet symbol, a parameter its component or sheet.

Signal harness records (`215` to `218`) live in a second stream, `Additional`, in the same format.
Its `OwnerIndex` counts its own records. The stream is optional, and a sheet without harnesses may
carry it empty.

| Record | Object |
|---|---|
| `1` | component |
| `2` | pin |
| `15` | sheet symbol |
| `16` | sheet entry |
| `17` | power port |
| `18` | port |
| `25` | net label |
| `26` | bus |
| `27` | wire |
| `29` | junction: a drawn dot; wires connect where they touch, dot or not |
| `31` | sheet: the document's own settings |
| `32` | sheet symbol designator |
| `33` | sheet symbol file name |
| `34` | component designator |
| `37` | bus entry |
| `41` | parameter |
| `215` | harness connector |
| `216` | harness entry |
| `217` | harness type |
| `218` | signal harness |

## Geometry

### Coordinates

A coordinate or size is a whole number of units (1 unit = 10 mil) plus an optional `_Frac` field
in hundred-thousandths of a unit: `Width=44 | Width_Frac=35626` is 44.35626. Locations
(`Location.X_Frac`), polyline vertices (`X1_Frac`) and sizes (`Width_Frac`, `XSize_Frac`,
`PinLength_Frac`, `PrimaryConnectionPosition_Frac`) all carry one. `DistanceFromTop_Frac1` is the
exception: millionths of a 10-unit step.

A wire, bus or signal harness is a polyline: `LocationCount`, then `X1`, `Y1` to `Xn`, `Yn`. A
coordinate of 0 is not written, so a vertex can lack its `Xk` or `Yk`.

### Objects meet within half a unit

Objects drawn in Altium sit on the grid and meet exactly. Imported designs carry fractional
coordinates, and their objects meet only nearly: up to 0.315 units apart, from metric rounding.
Two objects touch within 0.5 units. Nothing is drawn that close deliberately: the grid is 10 units
and the finest imported pin pitch 2.5.

### Pins

A pin (`RECORD=2`) writes its number as `Designator` and its function as `Name`. It runs
`PinLength` from `Location`, turned by the low two bits of `PinConglomerate` in quarter turns. A
wire joins a pin anywhere along it. Two pins meet only tip to tip, the tip being the end `PinLength`
from `Location`: pins drawn from one point, or overlapping along one line, stay apart.

### Ports

A `PORT` (`RECORD=18`) is a bar `Width` long starting at `Location`, rightward for a horizontal
style and upward for a vertical one (`Style` 4 and above). A wire may land on either end.

### Sheet entries

A `SHEET_ENTRY` (`RECORD=16`) has no location of its own. It is a child of its `SHEET_SYMBOL`
(`RECORD=15`), whose `Location` is its top-left corner and whose `XSize` and `YSize` are its
extent, and is placed by:

| Field | Meaning |
|---|---|
| `Side` | `0` left (the default, usually unwritten), `1` right, `2` top, `3` bottom |
| `DistanceFromTop` | steps of 10 units along that edge from the top-left corner: downward on a vertical edge, rightward on a horizontal one |
| `DistanceFromTop_Frac1` | the fraction of a step in millionths; `500000` is half a step |

A plain entry is a connection point like a pin. An entry in range notation (`AD[0..7]`) or
written `Repeat(NAME)` meets a bus (see Buses); a harness-typed entry meets a signal harness (see
Signal harnesses).

## Connectivity

### Names

Names match ignoring ASCII case: the entry `DC_LINK` meets the port `DC_link`, and net labels,
power ports and harness members match the same way.

Within a sheet, net labels and power ports of one name are one net, ports of one name are one net,
and harness entries a harness label gives one member name (`SPI.MOSI`) are one net. A port never joins a net label by name: Altium's connectivity guide states that a port called
`Inta` does not connect to a net label called `Inta`; the two must be wired. Sheet entries never
join by name: entries of one name on different symbols lead to different nets, and an entry no
wire reaches connects to nothing.

No two nets on one sheet share a name, ignoring case, nets without pins included. Nets choose in
turn: the net whose next name ranks strongest (see What a net is called), and between two of one
rank the one whose record comes first. A net whose name is taken moves on to its next, a pin's when
nothing else names it: a port `EN` on a sheet whose label `EN` names another net leaves its own net
named after a pin.

### Net identifier scope

`HierarchyMode` in the `.PrjPcb` sets how identifiers reach across sheets:

| Scope | `HierarchyMode` | Ports | Net labels | Power ports |
|---|---|---|---|---|
| Automatic | `0` (default) | resolved from the design, below | | |
| Global | `3` | join by name project-wide | join by name project-wide | global |
| Flat | | join by name project-wide | sheet-local | global |
| Hierarchical | `2` | join only their sheet entry | sheet-local | global |
| Strict Hierarchical | `4` | join only their sheet entry | sheet-local | sheet-local |

Automatic reads the design: sheet entries make it Hierarchical, ports without sheet entries make
it Flat, and neither makes it Global. Under every scope a port meets the sheet entry of its name on
the symbol that placed its sheet ("ports only connect vertically to their corresponding sheet
entries").

A net with no pins, such as a wire between two sheet entries, still carries its links. Its name
reaches the nets it links only when a net label, power port or labelled harness gives it; a name a
port gives a pinless net names nothing. A power port links the nets it sits on
across sheets whatever those nets are called; under Global scope a net label links to power ports
of its name as well.

Sheet-local names meet only once the links are resolved. A local net label that a port or harness
joins to a net of another name takes part in that net, and leaves alone a net of its name on
another sheet; nets that still share a local name after that are one net. A net label spelled as
a global power port names that supply, and links to it even where another name names its net.

### How the sheets are joined

Each link a net makes across sheets is an identity:

| Identity | Made by | Joins |
|---|---|---|
| `<instance>` and `<name>` | a port on a document instance; a plain entry, for every channel its symbol instantiates; a `Repeat(NAME)` entry's member `NAME<n>`, for channel `n` | under every scope |
| `<name>` of a port | a port | under Flat and Global scope |
| `<name>` of a power port | a power port | under every scope but Strict Hierarchical |
| `<name>` of a net label | every net label on the net, meeting power ports of its name | under Global scope, outside repeated sheets |
| bundle and member | a harness entry on the net, or a bus member reaching a harness entry or a harness-typed port | under every scope |

An instance is the document no symbol places, then the symbol and channel of each placement on the
way down (see Multi-channel sheets).

### What a net is called

`AllowPortNetNames` (default off) decides whether a port may name a net. A sheet entry never names
a net, whatever `AllowSheetEntryNetNames` says: the board calls a net only an entry would name after
its lowest pin. When one net carries several names the strongest wins:

1. a labelled harness member
2. a net label
3. a power port
4. a port
5. a pin name

`PowerPortNamesTakePriority=1` moves the power port to the front. Between two names of one rank
the first in sort order wins, on one sheet as across sheets; between two pin names, the lower
designator and pin, as below.

A net nothing names is called after a pin, `Net<designator>_<pin>`: the lowest designator, ordered
by prefix, then number, then suffix (`R9` before `R11`), and its lowest pin, numbers before names.
Text in both compares with punctuation before letters: `SUMPB_U1` comes before `SUMPBX_C1`.

A net whose every name another net on its sheet already holds is called after its lowest pin,
numbered past the names held: `NetDD7_7_2`, `NetDD7_7_3`. Nets of different sheets or instances
that end up with one name without joining, such as local names under Hierarchical scope or names
a channel gives, keep it once: the name goes first to a net that has it unnumbered, by name and
then by instance, and the others are numbered `_2`, `_3` past every name given.

### Sheet numbers on local nets

`AppendSheetNumberToLocalNets=1` suffixes a sheet's own nets with its `SheetNumber`, a parameter
record on the document itself or on its sheet record; an unnumbered sheet writes `*`. A label
`VBAT` on sheet 8 names `VBAT_8`, whether or not another sheet reuses the name; the number goes
before a differential-pair suffix, so `HV_P` on sheet 3 names `HV_3_P`. A net is the
sheet's own when no port, harness or scope-global identifier carries it off the sheet; a label
wired into a sheet entry is still the sheet's own. Only net label names are numbered; a supply, and
a label spelled as a supply whose power ports are global, keep their names. Pin names (`NetC3_1`) are unique already and stay
bare. A label on a net that leaves through a port, or through a bus reaching a range identifier, is
not numbered. The number follows the net onto another sheet that carries it onward through a port
or harness. A harness member is numbered after the sheet that labels its bundle.

## Buses

A `BUS` (`RECORD=26`) is a polyline that carries several signals at once and connects nothing by
itself. A wire joins it through a `BUS_ENTRY` (`RECORD=37`), a short diagonal from `Location` to
`Corner`, and the wire's net label says which signal that wire is.

A bus leaves the sheet through an identifier in range notation:

| Identifier | Example | Placed |
|---|---|---|
| a port | `LED[0..7]` | by its own location |
| a sheet entry | `AD[0..11]` | on its symbol's edge |
| a harness entry | `DAC[1..2]` | on its connector |
| a `Repeat(NAME)` sheet entry | `Repeat(OUT)` | on its symbol's edge; carries `OUT1`, `OUT2`, ... one per channel |

`AD[0..11]` carries `AD0` to `AD11`; a descending range carries the same members. A net label in
range notation on the bus names the bus, and joins every bus on the sheet carrying that label.

A net is on a bus when a wire of its ends on it, or when it is labelled with a member of a range
the bus carries, as a label on the bus or as an identifier the bus reaches: a net label names its
net wherever on the sheet it is drawn. Geometry alone decides which identifiers are on the bus.
Each member net links through the identifiers on its bus, as it would through a plain port or
entry of the member's name. A member no wire labels still crosses: a bus drawn from one symbol's
`A[0..7]` to another's joins the two.

Altium's multi-channel guide states the `Repeat(NAME)` rule: with the symbol `Repeat(CIN,1,4)` and
the entry `Repeat(Headphone)` on a bus `Headphone[1..4]`, "the net Headphone1 will connect to the
channel CIN1, Headphone2 will connect to channel CIN2, and so on". A bus wired to a plain entry
reaches every channel. The bus need not be named after the entry: member `n` of any range reaches
channel `n` when every range on the bus spells one prefix, so `P[8..1]` into `Repeat(IN)` hands
`P3` to channel 3. On a bus carrying two prefixes the entry takes only `NAME<n>`.

A `Repeat(NAME)` entry wired to no bus takes the wire's net label as the bus name: under the label
`L`, channel `n` carries `L<n>`, the sheet's net of that name. Entries `Repeat(VBAT)` and
`Repeat(VIN)` on one wire labelled `VBAT` join channel `n` of both to the net `VBAT<n>`.

A backslash after a character draws a bar over it: `C\S\` shows an active-low CS. The
backslashes are part of the name. `C\S\` and `CS` are different nets, the board calls the first
`C\S\`, and the bus `C\S\[1..5]` carries `C\S\1` to `C\S\5`.

## Multi-channel sheets

### Placements and instances

A `SHEET_SYMBOL` (`RECORD=15`) owns two children:

| Record | Meaning | Example |
|---|---|---|
| `32` `SHEET_NAME` | the symbol's designator | `Text=Repeat(AY,1,3)` |
| `33` `SHEET_FILE_NAME` | the child document | `Text=ay.SchDoc` |

A symbol places its child once per channel: once for a plain designator, once per index for
`Repeat(<name>,<start>,<end>)`. Whitespace inside the parentheses varies (`Repeat(AY, 1, 3)`,
`Repeat(AY, 1,3)`). A range of fewer than two indices is a single placement.

A document exists once for every path of channels from a document no symbol places, so a sheet
inside a repeated sheet repeats with it: a sheet placed by two symbols that places a sheet of its
own gives that sheet two instances. A document placed by several plain symbols is multi-channel
exactly as a `Repeat()` one is. Each instance's ports meet the entries of the channel that placed
it, and its entries reach the instances below it.

A plain entry is shared by every channel its symbol places. A `Repeat(<name>)` entry, with no
range, hands one member to each channel (see Buses). `Repeat(...)` appears only on sheet symbol
designators and sheet entries.

`.PrjPcbStructure` records the same sheet symbols. Altium writes it when a project is compiled,
and it is often absent.

### Instance order and rooms

A document's instances are numbered by path, compared level by level: by channel designator in
natural order (case ignored, digit runs compared as numbers, other characters by code), then,
between symbols of one designator, the one later in the project first (a later document, or later
on one sheet). The number is `$ChannelIndex` and `$ChannelAlpha`.

An instance's room is its last level's channel: the symbol's designator for a plain symbol,
`<name><index>` for `Repeat(<name>,...)`. Rooms that repeat are numbered in instance order, so two
symbols designated `buck_boost` give `buck_boost1` and `buck_boost2`. `ChannelRoomNamingStyle=1`
writes those numbers, and `Repeat()` indices, as letters.

### Channel designator format

`ChannelDesignatorFormatString` in the `.PrjPcb` names each channel's components, defaulting to
`$Component_$RoomName`. The format string writes its own separators. Its tokens:

| Token | Meaning | `R5`, room `MPPT2`, channel 2 |
|---|---|---|
| `$Component` | full designator | `R5` |
| `$ComponentPrefix` | leading non-numeric part | `R` |
| `$ComponentIndex` | trailing numeric part | `5` |
| `$RoomName` | room | `MPPT2` |
| `$ChannelIndex` | 1-based channel number | `2` |
| `$ChannelAlpha` | channel letter | `B` |

`$ChannelAlpha` runs `A` to `Z` for channels 1 to 26, then continues through the ASCII characters
after `Z` rather than rolling over to `AA`: channel 27 is `[`, channel 32 a backtick, so `R1[`
through ``R1` ``. Tokens substitute longest first: `$ComponentPrefix` is not `$Component` followed
by `Prefix`.

Formats in use:

```
$Component_$RoomName
$Component$ChannelAlpha
$Component.$ChannelIndex
$Component_$ChannelIndex
$Component.$RoomName
$ComponentPrefix_$ChannelIndex_$ComponentIndex
```

### Net names in a channel

A net that stays inside one channel is named the way the channel's designators are, by the
channel designator format applied to its name: under `$Component$ChannelAlpha` the label `BIAS`
names `BIASB` in channel 2, and under `$ComponentPrefix_$ChannelIndex_$ComponentIndex` the label
`V_OUT` names `V_OUT_1_` in channel 1. A differential-pair suffix stays last: `ISO_P` in channel G
names `ISOG_P`. A net named after a pin is rebuilt around the channel's
designator: `NetDD12_5` becomes `NetDD12_AY1_5`, and a numbered pin name loses its number there and
is numbered again only if another net holds the rebuilt name. Where power ports are global a supply
keeps its name, and so does a net carrying a signal a single placement's parent wires to every
channel through a port or harness port; a local net merely spelled like that signal is the
channel's own.

## Signal harnesses

A signal harness bundles several signals into one drawn connection. Four records in the
`Additional` stream participate:

| Record | Name | Key fields |
|---|---|---|
| `215` | Harness Connector | `Location.X/Y`, `XSize`, `YSize`, `PrimaryConnectionPosition`, `HarnessConnectorSide` |
| `216` | Harness Entry | `Name`, `DistanceFromTop`, `DistanceFromTop_Frac1`, `Side`, optional `HarnessType` |
| `217` | Harness Type | `Text`: the type name, e.g. `Channel_interface` |
| `218` | Signal Harness | polyline |

A connector (`215`) owns the entries (`216`) that follow it in the stream, each naming one member.
`OwnerIndex` on an entry is often unwritten. The harness type (`217`) names the bundle. The signal
harness (`218`) carries the whole bundle between objects. A sheet entry that meets a harness is a
`FileHeader` record, placed on the symbol its `OwnerIndex` names.

### Placement

A connector is a box drawn down and right from its `Location`, `XSize` wide and `YSize` tall.
`HarnessConnectorSide` names the edge its bundle leaves from, and the entries sit on the opposite
edge unless an entry's own `Side` names one:

| Value | Edge | Bundle leaves at | Entries, by default |
|---|---|---|---|
| `0` or unwritten | left | `PrimaryConnectionPosition` units below the top | right edge |
| `1` | right | `PrimaryConnectionPosition` units below the top | left edge |
| `2` | top | `PrimaryConnectionPosition` units right of the left | bottom edge |
| `3` | bottom | `PrimaryConnectionPosition` units right of the left | top edge |

An entry sits `DistanceFromTop` steps of 10 units along its edge, plus `DistanceFromTop_Frac1`
millionths of a step, down a vertical edge or right along a horizontal one, as a sheet entry does.

The bundle's point meets a signal harness line, a port, a sheet entry, or an entry of another
connector. Harness lines join where a vertex of one touches any point of another.

### Harness type definitions

Each document has a sibling `<name>.Harness` text file, one type per line:

```
AGND_Domain=PULSE_OUT,PULSE_IN,AGND,VDD5
Channel_interface=PGND,V_LASER_P,3V3_P,AGND
PGND_Domain=3V3_P,OP_OUT,PGND,V_LASER
```

`TypeName=Member1,Member2,...`: the members are the signals the bundle carries. A document
without harnesses has no such file.

### Harness-typed ports and entries

`HarnessType=<type>` marks a sheet entry, a port or a harness entry as a bundle rather than a
single signal:

```
RECORD=16 | Name=CHANNEL | HarnessType=Channel_interface
```

A harness-typed sheet entry is placed as any sheet entry is. It carries its type's members across
the boundary, and a member shared by every channel stays shared.

### Bundles and their nets

The harness type and its entries are, in Altium's words, "names of the containers that carry the
nets, not the names of the nets themselves". A member name is unique only inside its bundle: two
harnesses of one type, each with an entry `SIGNAL`, carry two signals. A bundle is identified by
what it reaches:

- a **harness-typed port**: the sheet entry of that name on the channel that placed the sheet, and
  under Flat and Global scope the ports of that name anywhere;
- a **harness-typed sheet entry**: the port of that name in every instance the symbol places;
- an **entry of another connector**: the bundle is that member of the other connector's bundle
  (see Harness connectors nest);
- a **signal harness line**: everything meeting the line is one bundle;
- none: the bundle is local to its sheet instance.

Entries of one bundle sharing a name are one net, whatever the wires reaching them are labelled.
A bundle may go by different names at its two ends (`POWER_UL` into a sheet, `POWER` out of it); a
harness line drawn between the two sheet entries makes them one bundle.

A **net label on the signal harness line** names the harness: every net it carries is called
`<harness label>.<entry name>`.

Within a sheet, entries carrying one signal of one bundle join whatever the wires are labelled.
Across sheets a bundle follows the identities above, per document instance.

### Harness connectors nest

A connector's primary may meet an entry of another connector, directly or through a harness line.
Its bundle is then that member of the other connector's bundle: a connector reached from the entry
`PHASE_A` of a connector leaving through the port `BRIDGE` carries the bundle `PHASE_A` of
`BRIDGE`, and its entries are that bundle's signals. An entry meeting a harness-typed port or sheet
entry carries a bundle the same way; an entry meeting a plain port is one signal. Wherever two
bundles join, their members of one name join too, so nesting resolves at any depth.

### Harness types nest

A harness entry may itself be harness-typed:

```
RECORD=216 | Name=PGND | HarnessType=PGND_Domain
```

The `PGND` member of `Channel_interface` is then a nested bundle of `PGND_Domain`'s members, so a
harness resolves to its signals recursively. The nesting is declared on the entry record, not in
the `.Harness` file, which lists member names only. A nested member is qualified by the entry that
reaches it (`PGND.OP_OUT`), so one signal name in two branches is two signals.

### How harnesses print

Altium's prints of one harness design show each record so, and the reader draws them the same way.
**E** (the connectors, entries, types and harness lines of two sheets of that design).

- A connector (`215`) is its box filled with `AreaColor` (beneath wires and labels, as filled shapes
  print; the wires reach the entry dots on its edge), and on the edge its bundle leaves from a
  brace in `Color` whose point is the bundle's point: from each corner the brace curves in by `r`,
  runs along the edge, and curves out to the point, `r` being 10 units, or half the distance from
  the point to the nearer end of the edge where that is less. Measured on connectors of 30, 40 and
  70 units.
- An entry (`216`) is a dot in its `Color` on its edge and its name in `TextColor`, in the font
  `TextFontID` names, 5 units inside the box.
- A harness type (`217`) is a text at its `Location`, placed by `Justification` alone: a type with
  `IsMirrored=T` and `Justification=2` prints with its right end at the point, as one without the
  mirror does.
- A harness line (`218`) is a polyline in its `Color`, as wide as its `LineWidth` (`2` in all but a
  few, printed about 3 units wide).

A port of a harness type prints in light blue on these prints, whatever its `AreaColor`; the
reader draws ports as their records state. Open: where that colour comes from.

## Components

A component record (`RECORD=1`) is one drawn instance of one part of a library component. It owns:

| Record | Field | Holds |
|---|---|---|
| `34` designator | `Text` | the designator, `R5` |
| `41` parameter | `Name`, `Text` | a parameter: `Value`, `Manufacturer`, `Manufacturer Part Number`, `Comment`, and any other |
| `2` pin | `Designator`, `Name` | a pin's number and function |

The component record itself carries `ComponentDescription`. A `Comment` written `=<parameter>`
shows that parameter's value: `=Value` is the part's value.

**Multi-part components.** A multi-part component (a dual op-amp, a resistor array, an FPGA split
into banks) writes every part's pins under every instance, with `OwnerPartId` on the pin and
`CURRENTPARTID` on the instance saying which part that instance draws. Only the drawn part's pins
connect. The instances of one component, on one sheet or across sheets, are one component, and a
part drawn on no sheet still has its pins, unconnected.

**Display modes.** A component with alternate display modes writes one pin set per mode, at that
mode's graphic, with `OwnerPartDisplayMode` on the pin and `DISPLAYMODE` on the instance (both
unwritten for the default mode, 0). Only the drawn mode's pins connect; the other modes' pins sit
wherever their graphic would put them, possibly on another net's wire.

**Duplicate designators.** Two instances with the same designator and the same part are a
duplicate designator, which Altium's compiler reports as an error: one physical part cannot put one
pin on two nets. Unannotated parts (designator `X?`) repeated across sheets are duplicates too.

## Drawing

What a sheet draws, beyond what connects. This chapter is the page tools' source for Altium: a
claim is backed by one of these evidence levels, or marked *unverified* with where it comes from.

| Level | Meaning |
|---|---|
| **O** | Observed: a census over every readable `.SchDoc` examined, the test fixtures and further designs (1,276 sheets), finds it in the stated number of records or sheets, with no exception |
| **S** | Structural: a check of the stated relation over the same sheets holds in the stated number of cases |
| **E** | Export: matches Altium's own output (a PDF print of the sheet) |
| *unverified* | Stated by the community readers of the format; not yet checked here |

### Files the reader cannot open

Of the 1,338 `.SchDoc` files examined, 1,276 are OLE compound documents. Thirty are
Altium's ASCII schematic format: the same pipe-delimited records as plain text lines, starting
`|HEADER=`, with no OLE wrapper. Thirty-two are empty ZIP archives. The reader
reads OLE files only. **O**

### Sheet settings (record `31`)

One per sheet (1,276 of 1,276). **O**

| Field | Holds | Evidence |
|---|---|---|
| `SheetStyle` | the standard sheet size: unwritten (817 sheets) is `0`; values 1 to 10 and 14 occur | **O** |
| `UseCustomSheet=T`, `CustomX`, `CustomY` | a custom size, in units, on 134 sheets | **O** |
| `WorkspaceOrientation=1` | portrait (11 sheets); unwritten is landscape | **O** values; meaning *unverified* |
| `BorderOn`, `TitleBlockOn` | whether the sheet border (1,237 sheets) and the standard title block (157) are drawn | **O** values; meaning *unverified* |
| `FontIdCount`, then per font `n`: `Size<n>` (points), `FontName<n>`, `Rotation<n>`, `Bold<n>`, `Italic<n>`, `Underline<n>` | the sheet's font table, which every text's `FontId` indexes from 1 | **O** |
| `AreaColor` | the sheet colour | **O** |

The sizes of the standard styles, width by height in units: 0 A4 1150 x 760, 1 A3 1550 x 1110, 2 A2
2230 x 1570, 3 A1 3150 x 2230, 4 A0 4460 x 3150, 5 A 950 x 750, 6 B 1500 x 950, 7 C 2000 x 1500,
8 D 3200 x 2000, 9 E 4200 x 3200, 10 Letter 1100 x 850, 11 Legal 1400 x 850, 12 Tabloid 1700 x
1100, 13 to 17 OrCAD A to E. For styles 0 to 4, 6 and 7, the objects on a sheet
reach a median 97 to 99% of the stated width or height and lie within it on 1,028 of 1,074 sheets.
**S** (styles 0 to 4, 6, 7). Style 5 (A, 65 sheets) fills a median 87%, so its size is only an
upper bound; styles 8 to 17 are too rare to check. Those sizes are *unverified*.

### Axes and colours

Coordinates grow rightward and upward from the sheet's bottom-left corner, in units of 10 mil:
the objects of 1,217 of 1,276 sheets lie within zero and the sheet's width and height. The rest
place a few objects off the sheet, at negative coordinates or past its far edge. **S**. The
standard title block sits at a sheet's bottom right, and its labels (`Title`, `Revision`, `Size`,
`Date`, `Sheet of`, `Drawn By`) have y in the lower half of the sheet in 1,152 of 1,152 cases, so y
grows upward. **S** A colour (`Color`, `AreaColor`, `TextColor`) is a decimal 24-bit integer with red in
the low byte, `0xBBGGRR`: one design's designators write `8388608` (`0x800000`) and print navy.
**E** (that design's schematic print, 22 sheets). `LineWidth` takes `1` (135,147 polylines), `2` (13,675) and
`3` (327), unwritten being `0`: smallest, small, medium and large. **O** values; the widths
*unverified*.

### Component graphics are stored placed

A component's graphics (its pins, lines, rectangles, arcs, text) are child records already placed
on the sheet: they carry sheet coordinates with the component's rotation and mirror applied, so a
reader draws them where they are. The nearest drawn child lies within 200 units of the component's
`Location` for 40,870 of 40,875 components with children. **S**

A component writes every part's and every display mode's graphics. A child is drawn when its
`OwnerPartId` is the component's `CurrentPartId` and its `OwnerPartDisplayMode` (unwritten `0`) is
the component's `DisplayMode` (unwritten `0`), the rule its pins follow. The rule covers shapes,
pins and text frames (`28`): in the same design, U1 owns other parts' text frames, which its print leaves
out. A designator (`34`) and parameters (`41`) belong to the whole component, whatever
`OwnerPartId` they write (U1's designator writes `19` on an instance of part 3, and prints). **E** Five hundred children carry
`OwnerPartId=0`; whether part 0 means "every part" is *unverified*, and the reader draws them only
on an instance of part 0.
Across the files examined 319,131 children are drawn, 234,252 belong to another part and 28,793 to another
display mode. **S**. `Orientation` (quarter turns, `1` to `3`) and `IsMirrored=T` on the component
record describe the placement; the children already have it. **O** values

### Shapes

All shapes below carry `OwnerIndex` when a component owns them and `OwnerPartId`. Each coordinate
may carry a `_Frac` part (see Coordinates). Field presence is **O** over the stated record counts.

| Record | Shape | Fields |
|---|---|---|
| `3` | IEEE symbol (133) | `Symbol` (a code), `Location`, `ScaleFactor`, `Orientation`, `LineWidth`, `Color` |
| `4` | text label (45,683) | `Text`, `Location`, `FontId`, `Color`, `Justification`, `Orientation`, `IsMirrored` |
| `5` | bezier (125) | `LocationCount`, `X1`,`Y1` to `Xn`,`Yn` in groups of four control points, `LineWidth`, `Color` |
| `6` | polyline (164,925) | `LocationCount`, vertices `X1`,`Y1` to `Xn`,`Yn`, `LineWidth`, `LineStyle`, `Color` |
| `7` | polygon (6,850) | vertices as a polyline, closed; `IsSolid`, `AreaColor`, `Transparent`, `LineWidth`, `Color` |
| `8` | ellipse (5,025) | centre `Location`, `Radius` (x) and `SecondaryRadius` (y), `IsSolid`, `AreaColor`, `Color` |
| `9` | pie (16) | centre `Location`, `Radius`, `StartAngle`, `EndAngle`, `IsSolid`, `AreaColor` |
| `10` | rounded rectangle (1,340) | corners `Location` and `Corner`, `CornerXRadius`, `CornerYRadius`, `IsSolid`, `AreaColor` |
| `11` | elliptical arc (5,057) | centre `Location`, `Radius`, `SecondaryRadius`, `StartAngle`, `EndAngle` |
| `12` | arc (10,505) | centre `Location`, `Radius`, `StartAngle`, `EndAngle`, `LineWidth`, `Color` |
| `13` | line (45,258) | ends `Location` and `Corner`, `LineWidth`, `LineStyle`, `Color` |
| `14` | rectangle (35,254) | corners `Location` and `Corner`, `IsSolid`, `AreaColor`, `Transparent`, `Color` |
| `22` | no-ERC marker (5,793) | `Location`, `Symbol` (`Thin Cross`, `Small Cross`, `Checkbox`), `Orientation` |
| `28` | text frame (9,172) | corners `Location` and `Corner`, `Text`, `FontId`, `TextColor`, `WordWrap`, `Alignment`, `AreaColor` |
| `29` | junction (39,621) | `Location`, `Color` |
| `30` | image (1,602) | corners `Location` and `Corner`, `FileName`, `EmbedImage`, `KeepAspect` |
| `37` | bus entry (1,070) | ends `Location` and `Corner`, `LineWidth`, `Color` |
| `39` | template (997) | `FileName`: the sheet template whose graphics follow as its children |
| `209` | note (1,650) | a text frame with `Author`, `ShowBorder`, `Collapsed` |

An angle (`StartAngle`, `EndAngle`) is in degrees, counterclockwise from the positive x axis, and
an unwritten angle is 0. *unverified*. A `Text` of `=<parameter>` shows that parameter's value (see
Components, and Parameters and special strings below). Text frames and notes write line breaks as `~1` (as in
`PwrGrp:VDDA_1P8_USB, ~1 VDDA_3P3_USB`). **O**

A text may hold a control character that prints as nothing, such as a backspace (`U+0008`) in
one sheet of the stress sample. XML cannot hold it, so the drawing leaves out every character XML
1.0 forbids: the control characters other than tab, line feed and carriage return, `U+FFFE`,
`U+FFFF` and unpaired surrogates. **O**

Filled shapes print beneath everything else on the sheet, whatever their record order: a part's
filled body does not hide the free labels placed over it. **E**. A font of size `s` points draws text
about `0.75 s` units tall; the face is the font table's `FontName` (Arial, Times New Roman, Courier
New). **E**, approximate

### Parameters and special strings

A text `=<name>` on a sheet (a title block's labels, mostly, often from a template) shows a value
found so, each step checked on the prints of two designs' title blocks. **E**

1. A component's own parameter of that name, for a text the component owns.
2. The sheet's parameter of that name (a `41` record the sheet owns). A value that starts with `=`
   is read again the same way, so `Title` written `=DocumentName` shows the document's name. A
   sheet parameter written `=` and its own name (`Model` written `=Model`) stands for the
   project's parameter.
3. The project's parameter: the `.PrjPcb`'s `[Parameter<n>]` sections, each a `Name=` and a
   `Value=` line.
4. `DocumentName`: the sheet's file name, extension and all (`Pedalbox.SchDoc`).

A name that resolves to nothing, or a chain of `=` references that comes back to itself, prints
nothing. The page view reads `=<name>` texts, the page's name and its title block fields the same
way, a field keeping its written value where the files give none.

A value may join names and quoted text with `+`: `=Short + ' / ' + Board + ' / ' + Model` prints
`PRJ / Board 1 / M1` where those project parameters are `PRJ`, `Board 1` and `M1`. **E**

Open, and not drawn: `=CurrentDate`, `=CurrentTime`, `=Date` and `=Time` print the date and time
of the print; `=DocumentFullPathAndName` prints the path on its author's disk; `=VariantName`
prints the variant chosen at print time. None is in the file. A sheet whose `SheetNumber` the
file does not give prints `*` on one design's prints; where Altium takes that from is open.

### Text placement

`Justification` places a text's anchor on a three-by-three grid: `0` bottom-left, `1` bottom
centre, `2` bottom right, `3` middle left, `4` middle centre, `5` middle right, `6` top left, `7`
top centre, `8` top right, unwritten being `0`. Values `1` to `8` occur. **O** values; the grid
*unverified*. `Orientation` turns the text counterclockwise in quarter turns, and `IsMirrored=T`
swaps the justification left for right. *unverified*

A parameter (`41`) is drawn unless `IsHidden=T` (1,099,871 of 1,167,650 parameters are hidden).
**O**. A component designator (`34`) is drawn unless `IsHidden=T` (234 hidden). **O**

### Pins

`PinConglomerate` takes the values 24, 26, 32 to 35, 39 to 43 and 48 most often. Its low two
bits turn the pin (see Pins under Geometry); bit 2 (`0x04`) hides it. Bit 3 (`0x08`) shows the pin's
name and bit 4 (`0x10`) its designator: in the same design, U1's pins write `56` (`0x38`) and print both, its
capacitor pins write `33` and `35` and print neither. **E**. `Symbol_InnerEdge`,
`Symbol_OuterEdge`, `Symbol_Inner` and `Symbol_Outer` name the pin's decorations (clock, dot,
arrows). **O** values

A pin's `Location` is its body end; the pin runs `PinLength` out from there. The decorations the
files write print so, measured on two designs' prints (units, from the body end):

| Field and value | Prints | Evidence |
|---|---|---|
| `Symbol_OuterEdge=1` | a circle of radius 3 against the body, its centre 3 out; the pin's line starts past it | **E** (test points of one design) |
| `Symbol_InnerEdge=3` | a clock wedge inside the body: from 2 either side of the pin at the body edge to a point 4 in | **E** (one design's FPGA pins) |
| `Symbol_Outer=6` | a cross on the pin, 4 wide, from 1.5 to 5.5 out | **E** (one design's NC pins) |

Those three are the only values of those fields in the stress sample. Open: the fixtures also write
`Symbol_Outer=33` (on a few pins) and `Symbol_Inner` values `9`, `11` and `13`, which no print
examined shows; the reader does not draw them. The prints also mark each pin's electrical type
with small arrows next to the body, an option of the print, which no record field turns on.

### Text frames and notes (records `28`, `209`)

A frame's text starts at its top edge and runs down; `~1` breaks a line. With `WordWrap=T`
(every frame and note examined writes it) a line breaks at a space where the next word would pass
the frame's width less a margin each side, and the spaces at the break are dropped: a run of
spaces that does not fit moves the following word to a new line. **E** (four frames of one design
and the notes of two more). A word wider than the frame keeps a line of its own; how Altium breaks
such a word is open, as no print examined shows one.

| Field | Meaning | Evidence |
|---|---|---|
| `Alignment` | `1` left; unwritten centres each line. No other value occurs | **E** |
| `TextMargin` | the margin, with its `_Frac`. Text frames write `TextMargin_Frac=5` alone, a margin of nearly nothing, and print with the text against the border; notes write `TextMargin=5` | **E** |
| neither margin field | an older file's frame, which prints a margin of 5 units | **E** (one frame) |
| `ClipToRect=T` | nothing of the text prints outside the frame; the reader leaves out a line that would end below the frame and cuts a line at the frame's edge | *unverified* |

The line pitch is about 1.25 of the drawing's font size, measured on two prints. **E**, approximate.
The reader wraps at the widths of the face it draws (Liberation Sans, from the font's own advance
widths), so a line fits the frame as drawn; Altium wraps at the widths of the font table's face,
and a line may break a word earlier or later than on its print.

Open: a few sheets hold component frames only a few units wide around a whole word or more (one
sheet, repeated across several versions of its design, holds most of them). They may be frames of a
turned part, stored narrow and tall, whose text prints turned; no print of those sheets was
examined, and the reader draws them unturned, the lines past the frame.

### Directives and blankets (records `43`, `225`)

A directive (`43`, a parameter set) is a point, `Location`, with `Orientation` (quarter turns
counterclockwise from pointing right), `Color`, `Name`, and its parameters as child `41` records.
Altium's prints of one design show two kinds, and the reader draws them so. **E**

- A directive with a parameter `DifferentialPair=True` is a short leader from the point to two
  stepped lines, about 17 units long, and no name.
- Any other is a stem 6 units long, a circle of radius 6 with an `i` in it, and the directive's
  `Name` beyond the circle: above it for a directive pointing up, below for one pointing down.

Measured on directives pointing right, up and down. Open: the name of a directive pointing left or
right, and a differential pair turned from pointing right, which no print examined shows; the
reader turns the drawing as it turns the others.

A blanket (`225`) is a closed polyline (`LocationCount`, `X1`,`Y1` to `Xn`,`Yn`, with `Location` and
`Corner` its bounds) in `Color`, dashed with `LineStyle=1`, and a small open triangle inside its
top-left corner, about 8 units wide. **E** (the blankets of one design's prints)

### IEEE symbols (record `3`)

An IEEE symbol is a mark a part draws inside its body, at `Location`, sized by `ScaleFactor`,
turned by `Orientation` and flipped by `Mirror=T`. In the stress sample every one belongs to a
part, and `Symbol` takes the codes 1, 7, 13, 26, 27 and 28; the fixtures add 9 and 11. One design's print shows code `27`: an
open triangle whose upright edge is centred on `Location`, pointing right, about 4 units wide and 3.8
tall per unit of `ScaleFactor`; with `Mirror=T` it points left from `Location`. **E** (the
triangles of two parts). The reader draws code `27` only. Open: the other codes, which no print
examined shows; the community readers name them (a dot, signal-flow arrows, gate shapes), but
their shapes and sizes are not settled by the files.

### Images (record `30`)

An image fills the box between its corners `Location` and `Corner`. `EmbedImage=T` keeps the
picture in the file: the `Storage` stream holds a header record (`|HEADER=Icon storage|Weight=<n>`),
then one record per picture: the byte `0xD0`, a name of one length byte and that many bytes, a
32-bit size, and that many bytes of zlib data. The image record's `FileName` is that name. **S**
(every embedded image record of the stress sample finds its data). Every stored picture is a Windows
bitmap (`BM`): 32, 8, 24, 4 and 16 bits per pixel occur, the 16-bit one with channel masks. **O**.
A 32-bit bitmap whose fourth bytes are all zero is opaque. The reader turns each bitmap into a PNG
and draws it into the box; `KeepAspect=T` keeps its proportions. Connector pictures on one design's
sheets print where the reader draws them. **E** An image a component owns follows the part and
display-mode rule of Component graphics; in the stress sample every component image belongs to the
part its instance shows, so the rule is *unverified* for images.

Open: an image without `EmbedImage=T` names a file on its author's disk (a template's logo, for
one), which the reader does not have and does not draw. Altium's print of such a sheet, where the
file was missing too, shows the text `Cannot open file` and the path in the box; where the file
was present it draws the picture. Which of the two a reader should draw is not settled by the file.

### Power ports, ports and net labels

| Record | Fields | Values seen |
|---|---|---|
| `17` power port | `Text`, `Style`, `Orientation`, `ShowNetName`, `FontId` | `Style` 1, 2, 4, 5, 6 (unwritten 0); meaning: 0 circle, 1 arrow, 2 bar, 3 wave, 4 power ground, 5 signal ground, 6 earth *unverified* |
| `18` port | `Name`, `Width`, `Height`, `Style`, `IOType`, `Alignment`, `TextColor`, `AreaColor` | `IOType` 1, 2, 3 (unwritten 0): unspecified, output, input, bidirectional *unverified* |
| `25` net label | `Text`, `Orientation`, `Justification`, `FontId` | `Orientation` 1 to 3 |
| `16` sheet entry | `Name`, `Side`, `DistanceFromTop`, `IOType`, `Style`, `ArrowKind` | see Sheet entries |

## Design variants

A variant is an overlay on the core project. The fitted state, alternate parts and per-part
parameter overrides live in numbered, INI-like sections of the `.PrjPcb`:

```ini
[ProjectVariant2]
Description=ASSEMBLY_B
AllowFabrication=0
VariationCount=148
Variation1=Designator=D1_CH1|UniqueId=\1PMVAVRRX\COEUSLRK|Kind=1|AlternatePart=
Variation60=Designator=R94|UniqueId=\QHTSDXVH\AWXOAPPG|Kind=2|AlternatePart==Value|AltLibLink_DesignItemID=CRG0805F12K|...
ParamVariationCount=40
ParamVariation1=ParameterName=Comment|VariantValue==Value
ParamDesignator1=R94
ParamVariation20=ParameterName=Value|VariantValue=12k
ParamDesignator20=R94
```

`Description` is the variant's name and `AllowFabrication` its fabrication flag. Each
`VariationN` row is pipe-delimited, and `Kind` says what the variant does to the part:

| `Kind` | Meaning |
|---|---|
| `0` | Fitted, written explicitly |
| `1` | Not Fitted |
| `2` | Alternate Part; `AltLibLink_DesignItemID` names the substituted library item |

A parameter override is a `ParamVariationN=ParameterName=<name>|VariantValue=<value>` row, paired
to its part by the `ParamDesignatorN=<designator>` row of the same number. A field without an
override keeps its base value. A `Comment` of `=Value` is Altium's expression for "show the Value
parameter".

Rows name parts by designator, ignoring case. A repeated sheet's rows carry the channel's
designator (`D1_CH1` above), and a designator repeated in several rows receives every parameter
row paired to it.

The binary `.PrjPcbVariants` sidecar stores the alternate parts' symbol data; which part a variant
fits, and with which parameters, is in the project file.
