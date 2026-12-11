# Universal Netlist Schema Changelog

Every change to the on-disk `*.netlist.json` schema, newest first. This page
tracks the **schema** only: the shape of the document, its fields, and what they
mean. Parser and server behaviour that does not change the document is out of
scope.

The current version is **4**. Readers for every earlier version stay registered,
so a file written by any released build remains loadable.

The `*.board.json` schema has its own history, under [Universal Board](#universal-board).

| Version | Date | Status |
|---|---|---|
| [4](#version-4) | 2026-11-21 | Current |
| [3](#version-3) | 2026-10-28 | Supported |
| [2](#version-2) | 2026-09-02 | Supported |
| [1](#version-1) | 2026-09-01 | Supported |
| [Pre-schema](#pre-schema) | 2026-03-10 | Not loadable |

---

## Version 4

**2026-11-21**

Records each pin's electrical type, hidden power pins, and properties of nets.

| Field | Change |
|---|---|
| pin entry `type` | Added. The electrical type the pin's library symbol declares: `input`, `output`, `bidirectional`, `tristate`, `open_collector`, `open_emitter`, `passive`, `power`, `power_in`, `power_out`, `unspecified`, `free` or `no_connect`. |
| pin entry `hidden` | Added. `true` on a pin the symbol does not draw. |
| pin entry `name` | Now optional in the object form, so a pin can carry a type without a name. An object must carry at least one of `name`, `type` and `hidden`. |
| `netProperties` | Added. Properties the design attaches to a net, by net name, such as `DIFFERENTIAL_PAIR`. Omitted when no net has any; included in `netlistHash` when present. |

Pin types let electrical rule checks see which pins drive a net and which only
load it, and let a reviewer tell inputs from outputs without the datasheet.
Hidden power pins are pins a reader of the drawn page cannot see, so a netlist
that marks them shows where a part takes its supply.

**Compatibility.** A version 3 document cannot carry these fields: its reader
refuses a pin object with any key but `name` and `net`, and any top-level key it
does not define. Version 1 to 3 files stay readable, and their pins have no type.
Builds that predate version 4 refuse version 4 files, naming the versions they
support.

---

## Version 3

**2026-10-28**

Records which build of a design the document holds.

| Field | Change |
|---|---|
| `metadata.designVariant` | Added. The design variant the netlist was exported as, in the source design's spelling. Omitted for the base build of a design that declares no variants. |

A design with named variants has only those to build, and each part's Do Not
Stuff state depends on which one is chosen. Version 2 recorded none of this, so
a file exported from one variant could not be told apart from another's, and
read back as a base build. A version 3 file that records a variant is loaded as
that variant's build alone: it lists that one name under `design_variants`, and
queries of it name it.

**Compatibility.** A version 2 document cannot carry the field: its reader
refuses any metadata key it does not define. Version 2 files stay readable, as
base builds. Builds that predate version 3 refuse version 3 files, naming the
versions they support.

## Version 2

**2026-09-02**

Splits the component part number into two named namespaces and adds the
manufacturer name.

| Field | Change |
|---|---|
| `mpn` | Narrowed. Now the manufacturer's part number and nothing else. Never a library symbol, footprint or package name. |
| `internal_pn` | Added. The part number the design owner identifies the part by. |
| `manufacturer` | Added. The manufacturer's name. |

Version 1's `mpn` held whichever part number a parser found first, so a consumer
could not tell which namespace it had been handed. The three fields are
independent: none falls back to another, and each is omitted when the design
records it nowhere.

`manufacturer` is part of the same change because an MPN identifies a part only
within a manufacturer. Without the name, `mpn` is a string rather than a key.

**Compatibility.** A version 1 document cannot carry the new fields. That
reader drops component fields its schema does not define and then verifies
`netlistHash` against what remains, so a version 1 file carrying `internal_pn`
is refused by every build. Version 1 files stay readable, and a version 1
fixture is kept to prove it.

## Version 1

**2026-09-01**

First versioned and validated schema. Introduces the four top-level keys and
makes a `.netlist.json` self-describing, so a reader can tell a Universal
Netlist from an arbitrary JSON file that happens to contain `nets`.

| Field | Change |
|---|---|
| `universalNetlistSchemaVersion` | Added. Identifies the document and selects its reader. |
| `metadata.generatedAt` | Added. UTC timestamp of generation. |
| `metadata.netlistHash` | Added. `sha256:` over canonicalized `nets` and `components` together, verified on load. |
| `metadata.origin` | Added. `native`, or `vendor` with the source design it was converted from. |
| `nets` | Defined. `{netName: {refdes: pin(s)}}`. |
| `components` | Defined. `{refdes: {mpn, description, comment, value, dns, pins}}`. |

Load-time validation begins here: the hash must match, `nets` and `components`
must be exact inverses of one another, and every refdes and pin must resolve.

## Pre-schema

**2026-03-10**

`.netlist.json` files existed before this schema did. They were written as
golden test output, and from 2026-08-23 they could also be read back as a design
input. They carried `nets` and `components` only, with no version field, no
metadata and no hash.

These files are **not** loadable by any current build. A document with no
`universalNetlistSchemaVersion`, or with a version no registered codec claims,
is refused, and the error lists the versions the build supports. Regenerate them
with `export_schematic`.

---

## Adding a version

See [Schema evolution](universal-netlist.md#schema-evolution) in the schema
definition for the rules a new version has to follow. In short: add the codec,
keep every older reader registered, advance
`UNIVERSAL_NETLIST_SCHEMA_VERSION` only once the codec exists, keep a fixture
for every supported version, and add an entry here.

---

## Universal Board

Every change to the on-disk `*.board.json` schema, newest first. The current version is
**1**.

| Version | Date | Status |
|---|---|---|
| [1](#universal-board-version-1) | 2026-12-07 | Current |

### Universal Board version 1

**2026-12-07**

The first version of the [Universal Board schema](universal-board.md): `metadata`,
`layers`, `nets`, `components`, `footprints`, `padstacks`, `copper`, `drawings`, `rules`
and `netProperties`, with lengths in micrometres and the board seen from the top.

A dielectric layer states `dielectricType`, `core` or `prepreg`, where its file says which it is.

A component states `pins`: for each pin number the `name` its symbol gives it, its electrical `type` and `noConnect`, where the board file states them.

A rule states the limits of a differential pair: `minDiffPairWidth`, `maxDiffPairWidth`, `minDiffPairGap`, `maxDiffPairGap` and `maxUncoupledLength`, the longest stretch a pair may run apart.

`metadata` states `notes`: `board` and `rules`, each a sentence on what the source file holds that the document does not state.

A rule states where a line may narrow: `minNeckWidth`, the least width of the narrow stretch; `maxNeckLength`, the longest such stretch; and `diffPairNeckGap`, the gap of a differential pair along it.

A footprint states `netTies`: the groups of pin numbers a net tie joins on purpose.

A copper layer states `use`, the word its file labels it with: `power`, `mixed` or `jumper`. A layer labelled `signal` states none.

A copper layer's `opposite` is the copper layer as far from the bottom as it is from the top, on an inner layer as on an outer one, from every reader. A pour on a plane is the copper that is there: the plane's area less the copper its layer draws as removed.

A copper layer states `unconnectedPads: false` where its file leaves out the pads nothing of their net touches, and a padstack states `unconnectedPads: true` where its file keeps its pads on such a layer.

A copper layer states `negative: true` where its figures are copper removed, and a padstack states `antipads` and `thermals`, the pads it draws on a negative layer off and on the plane's net.

`metadata.origin.source` states `producer`, the tool that wrote the file, where the file names it; and its `fileType` is absent where the board is a folder of files, as an ODB++ job kept unpacked is.
