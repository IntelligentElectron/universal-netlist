# Cadence Constraint Manager format

Constraint Manager databases: standalone `.dcf` files and the archives an Allegro `.brd` embeds in its attachments (see [cadence-brd-format.md](cadence-brd-format.md) §4.7 and §14.12 for where they sit in a board).

**ZIP mechanics.** Archives are ordinary zip data inside the attachment payloads: local file headers `PK\x03\x04`, methods 0 (stored) and 8 (deflate), sizes in the local header; no entry with a trailing data descriptor has been seen. Each archive starts with `FileType.txt` ("Design" or "Attach") and its members share a path prefix. `FormatVersion.txt` holds e.g. "17.220". `Header.xml`: `<root Name=".." Key="physical|logical"><Contents>mask</Contents><revisionNumber/><precision units="mm" numberOfDecimalPlaces="4"/></root>`. `objects/<Kind>.xml`, one per kind: PhysicalCSet, SpacingCSet, ElectricalCSet, SameNetSpacingCSet, NetClass, ClassClass, MatchGroup, DiffPair, PinPair, Region, Net, Xnet, Bus, NetGroup, Stackup, Design, GenericLayer. Also `userPropertyDefinitions.xml` and `topology/T<n>.txt` (topology templates, some archives). `objects/Gate.xml`, `Part.xml`, `PartDefn.xml`, `Pin.xml` and `DesignInstance.xml` hold component data. A .dcf file is one such archive as a standalone file.

**Archive kinds seen in one board, in file order:**
- FileType Design, prefix `Attachments/cmdbview.dat/`, Key logical: schematic-side view; object names are schematic paths.
- FileType Design, no prefix, Key physical: the board's CM database. Contents is a bit mask of included object kinds; full databases and partial ones (nets and net groups only) both occur.
- FileType Attach, no prefix, no Key: constraint set definitions (PhysicalCSet, SpacingCSet, SameNetSpacingCSet) with GenericLayer.xml.

**Archive versus binary.** On the boards read, the archive matched the binary value for value in most cases; a few values were older; in one case the archive held the database of a different design (other layer count, other names, its Design object named after a temporary file). Compare names and layer counts before mixing archive and binary data.

**XML grammar.** Each object file is one line of XML. Confidence: verified for attributes, references, members and the cross-section; observed for kind codes.
- `<o N A>`: object. N is sometimes the schematic path (`@lib.cell(view):\NAME\`) and A the plain name, sometimes the reverse; the name is the last `\`-delimited segment.
- `<a N>`: attribute, holding `<v V G>`. V lists one value per copper layer, top to bottom, `:`-separated; a single value applies to all layers. G lists one value per generic layer type in GenericLayer.xml order (e.g. Conductor, Conductor/EXTERNAL, Plane). An attribute can carry G only. `<o>1</o>` inside `<a>` is an origin flag. `<a>` can also hold `<p K N/>` (scope of the value, e.g. the match group a pin-pair delay applies to) and `<s>` (status bits).
- `<r K N/>`: reference to another object. `<m K N/>`: member. `<c K>`: container of child objects; an ElectricalCSet nests match groups in `<c K="24">` and pin pairs in `<c K="25">`, with attributes such as RELATIVE_PROPAGATION_DELAY_CNS on the children.
- Lengths are in Header.xml precision units; delays carry their unit in the value ("0.002 ns"); archives without precision use the board units.
- Kind codes K: 8 Pin, 9 Xnet, 10 Net, 11 Stackup layer, 14 ElectricalCSet, 18 DiffPair, 20 PinPair, 21 MatchGroup, 24 MatchGroup, 25 PinPair, 39 PhysicalCSet, 40 SpacingCSet, 46 SameNetSpacingCSet.
- Stackup in the Design object: `<xs><g><t>Conductor</t><t>Plane</t></g>` (generic layer types) `<c S="0 " P="PRIMARY" T="0" B="11">` (primary stackup, top and bottom conductor index) with one `<o T>` per layer, surface to surface, holding CDS_LAYER_MATERIAL, CDS_LAYER_NAME, CDS_LAYER_THICKNESS (archive units), CDS_LAYER_DIELECTRIC_CONSTANT and CDS_LAYER_FUNCTION (SURFACE, CONDUCTOR, PLANE, DIELECTRIC, DIELECTRIC_PREPREG...); T is a numeric type code.

## Open questions

**Text-format `.dcf` files.** Every real `.dcf` file found so far (5 files, from 3 designs) is not a zip archive but text in parentheses, starting `( ConstraintFile "<name>"` and then `( constraintHeader ( objectKey ( physical ) ) ...`. It looks like an older or exported form of the same database. Which Allegro releases write it, and how its objects map to the archive's object kinds, is **Unknown**. The reader handles the zip form only; on these files `get_board_constraints` answers "No constraint data found". A real file of either form with its Constraint Manager export would decide the mapping.
