# KiCad schematic reader

A KiCad design is read from the first of these that works:

1. A committed `<project>.net` export beside the project: KiCad's own netlist.
2. The schematics themselves: the root `.kicad_sch` and every sheet it reaches, read by this package. No KiCad install is needed, and nothing is run.
3. `kicad-cli sch export netlist`, when KiCad is installed and the schematic reader cannot read the design (and `kicadCli` is on; it is off by default for a [library](library.md) file reader other than the local disk).

The order is a golden decision table: [resolve.rules.md](decision-tables/kicad-source/resolve.rules.md). When every source fails, the error names each reason.

## What the reader resolves

Wires and junctions; local, global and hierarchical labels; sheet pins and sheets used more than once; global and local power symbols, and the invisible power-input pins KiCad joins to a global net of the pin's name; multi-unit and De Morgan symbols, rotated and mirrored; no-connect pins and flags; buses (vectors such as `D[0..15]`, groups such as `I2C{SDA SCL}`, bus aliases from the project file or the sheets), joined across the hierarchy member by member; symbols excluded from the board, which KiCad leaves out of its netlist. Each part's fields map exactly as a saved `.net` does: the reader writes its result as a KiCad netlist and reads it with the same parser.

A KiCad 10 project can hold several top-level sheets, listed in its `.kicad_pro` under `schematic.top_level_sheets`, with no sheet symbol linking them; each is a page of its own. When the project lists two or more, the reader reads every one of them and the sheets each reaches, as kicad-cli does. Each top-level sheet starts its nets' paths with its name, `/<name>/`, so a local label `SIG` on the sheet `Beta` names `/Beta/SIG`, and a sheet below it `/Beta/Gamma/H`. A `/` inside a sheet name, top-level or not, is written `{slash}`, as KiCad writes it: `/Be{slash}ta/SIG`. Global labels and power symbols join across the top-level sheets; local and hierarchical labels stay on their sheet. A project that lists one top-level sheet is read from its root schematic, at `/`. Design variants are read from every top-level sheet as well. A design given as its root `.kicad_sch` reads the `.kicad_pro` of its name beside it for its top-level sheets and bus aliases, as kicad-cli does.

KiCad 6 files are read as KiCad reads them: each symbol instance's reference, unit, value and footprint come from the root sheet's `symbol_instances`, and sheets name their file in `Sheet file`. A power symbol with a hidden power pin names its net after that pin in such a file ([Net names](#net-names) has the exact format).

## Do not populate

A part is do-not-populate when its own symbol is marked so, or when a sheet symbol above it is: a sheet marked do-not-populate passes the mark to every part on it and on the sheets below it. A sheet file used by two sheet symbols gives two sets of parts, and only the set under the marked sheet symbol takes the mark. Evidence: `kicad-make-test-project` draws `multi-channel-test.kicad_sch` twice, once under a sheet symbol marked do-not-populate; kicad-cli 10.0.8 marks the six parts of that instance (R17 to R20, TP7, TP8), whose own symbols say `(dnp no)`, and leaves the six of the other instance (R13 to R16, TP5, TP6) fitted.

A sheet symbol excluded from the board (`(on_board no)`) passes that on the same way: every part on it and on the sheets below it leaves the netlist, as a symbol excluded from the board does. Evidence: a KiCad 9 design whose one sub-sheet is excluded from the board; kicad-cli 10.0.8 exports none of that sheet's parts and none of its nets, and the reader's netlist equals the export. No fixture has such a sheet.

## Parts that share a reference

Parts left unannotated can share one reference, such as `S?`. KiCad's export then has one part under that reference, and each net lists the reference with the pins of every part that shares it, so one pin number can appear on several nets. The reader states the same nets. A pin's own net, as `query_component` shows it, is the last of those nets in the order the export lists nets: a run of digits compares as a number and every other character by its code, so `/USB_AB_D0+` comes before `/USB_A_D0+`. Evidence: every export among the fixtures written by KiCad 10 (10.0.0, 10.0.5 and 10.0.8) lists its nets in this order, and `usb-switch-hatch-microvia` has pin 54 of `S?` on both `/USB_AB_D0+` and `/USB_A_D0+`, where the export and the reader both show `/USB_A_D0+`.

Open: KiCad names a net that only unannotated parts name with a fragment after the reference, `Net-(C?-2f307a13-Pad1)`, where the reader names it `Net-(C?-Pad1)`. The fragment is not a value the schematic file holds as written, and how KiCad derives it is undecided. The fragment keeps apart two nets that would otherwise carry one name; the reader states two such nets under one name, as one net.

A sheet that cannot be read fails the read instead of leaving that sheet's parts and nets out of a netlist that would look complete.

## Net names

Every net is named the way KiCad's netlister names it, so a net is reported under the name an Allegro export or a KiCad BOM uses:

- A power symbol or a global label names its net over anything else.
- A bus member is named by its bus, over the labels on its own wires, and a bus that reaches other sheets names it over one that stays on a sheet. Between buses, the stronger label, then the shallower sheet, then the lower name. [net-name.rules.md](decision-tables/kicad-schematic/net-name.rules.md)
- A net no label names is named after a pin, `Net-(R1-Pad1)` or `Net-(U1A-SDA)`; the unit letter appears only beside a pin name. [pin-net-name.rules.md](decision-tables/kicad-schematic/pin-net-name.rules.md)
- A power symbol's net is its value. In a file of a schematic format before `20230221`, the first KiCad 7 format `20230121` included, a power symbol whose power pin is hidden names its net after that pin instead: kicad-cli 10.0.8 gives the pin's name for a file marked `20230220` and the value for the same file marked `20230221`, and gives the value at every format once the pin is shown. [power-name.rules.md](decision-tables/kicad-schematic/power-name.rules.md)

## Unconnected pins

A pin alone on a no-connect flag, and a pin of electrical type `no_connect` alone on its net, is unconnected: its net is `NC` and it joins no net, so `run_erc` does not report it. KiCad's export names such a pin's one-pin net `unconnected-(...)` and marks the flagged pin's type `+no_connect` (`passive+no_connect`); a saved `.net` and the schematic reader read it the same way. A pin left open with no flag keeps its one-pin `unconnected-(...)` net, which `net.single_pin` reports, as KiCad's ERC does. A flag on a net of two or more pins changes nothing: the net keeps its pins and its name.

## Pin alternates

A library pin may define alternate functions, each with its own name and electrical type, and a placed symbol may choose one per pin. KiCad's export then reports the chosen alternate as the pin's name and type, while the pin's own net (`unconnected-(U2-pad_7-Pad1)`) is still named after the library pin's name. The reader does the same. Evidence: U2 of `wafer-space-cob-mezzanine` has 56 pins set to an alternate, and all 56 match the kicad-cli 10.0.8 export in name, type and net.

Open: whether a chosen alternate's type also decides what the pin joins (a `no_connect` alternate, a hidden `power_in` alternate). The reader uses the library pin's type there. No fixture has such a pin, so this is unverified.

## Drawing

`render_page` draws a sheet from the file as kicad-cli's SVG export draws it, in the sheet's millimetres:

- An arc runs from its start through its mid point to its end.
- Every unit of a symbol that the placed unit draws (its own, and the shared unit 0) has its body drawn before any pin, so a filled body never covers a pin name, whatever order the units come in the file.
- A pin carries the graphic its shape names. With `r` the outer size and `c` the inner size, measured from the pin's root (its end at the body), toward the tip: `inverted` is a circle of radius `r` touching the root, the pin line starting past it; `clock` is a wedge into the body, `c` to each side of the root and `2c` deep; `inverted_clock` is both; `input_low` is a right triangle `2r` along the pin and `2r` up (left, on a vertical pin) from the root; `clock_low` is the clock wedge and that triangle; `output_low` is a line from `2r` up (left) of the root to `2r` along the pin; `edge_clock_high` is a wedge `2c` out along the pin, the pin line starting at its point; `non_logic` is a cross of half-size `r` on the root.
- `r` and `c` are the project's `schematic.drawing.pin_symbol_size`, in mils, 25 when the project file states none. A size of 0 makes `r` half the pin number's text size and `c` half the pin name's.

Evidence: kicad-cli 10.0.8's SVG export of a sheet holding one pin of each shape, horizontal and vertical, in five placements (turned 0, 90 and 270, mirrored about each axis), with the pin symbol size 25 and 0 and with the name and number at different text sizes; every line, circle and arc the reader draws for them is one kicad-cli draws. Across the fixture designs, every arc the reader draws matches one of kicad-cli's to within 0.05 mm.

### Text

- A text variable `${NAME}` is resolved as KiCad resolves it. In a symbol's field or its library text: the symbol's own variables (`REFERENCE`, `VALUE`, `FOOTPRINT`, `DATASHEET`, `SHORT_REFERENCE`, `UNIT`, `FOOTPRINT_LIBRARY`, `FOOTPRINT_NAME`, `SYMBOL_LIBRARY`, `SYMBOL_NAME`, `SYMBOL_DESCRIPTION`, `SYMBOL_KEYWORDS`, `DNP`, `EXCLUDE_FROM_BOM`, `EXCLUDE_FROM_BOARD`, `EXCLUDE_FROM_SIM`), then its fields by name (as written, or the name in capitals). Everywhere: the fields of the sheet symbol that places the sheet, the page's own (`#`, `##`, `SHEETPATH`, `SHEETNAME`, `FILENAME`, `FILEPATH`, `PROJECTNAME`, `CURRENT_DATE`), the sheet's title block (`TITLE`, `ISSUE_DATE`, `REVISION`, `COMPANY`, `COMMENT1` to `COMMENT9`), then the project's `text_variables`. `${R1:VALUE}` and `${<symbol uuid>:VALUE}` read another part's field, a reference with its unit's mark. `SHEETNAME` is the sheet symbol's name as written (`Root` for the root sheet) and `SHEETPATH` the path with `/` in names as written. `VARIANT` and `VARIANTNAME` are empty, over any project variable of that name, the drawing as saved being no variant's, and an ERC directive (`${ERC_ERROR ...}`, `${ERC_WARNING ...}`) shows nothing. A variable nothing resolves stays as written.
- A `SIM.*` variable reads the field of that name, empty when the part states none. KiCad infers some of these from the simulation model: open for a part whose model states no such field.
- A field with `show_name` shows `Name: value`; a sheet's file field shows `File: name`.
- A field of `~` is empty in a file before format 20250318 and a tilde from it on; a pin name of `~` likewise. Free text of `~` is always a tilde. A file before format 20210606 marks overbars with `~` toggles, which KiCad reads as `~{...}`. KiCad reads a space in a pin name as an underscore.
- Free text turned 180 or 270 is drawn as if turned 0 or 90, its justification kept.
- Text sized 0 is not drawn.
- A text box's and a table cell's text sits against the margins on the sides it is justified to and at the box's centre on an axis it is centred on. A box with no margins has three quarters of the text size plus half the stroke width on each side. A box with a negative size runs left or up from its point.
- KiCad breaks a text box's and a table cell's text to the box's width less its margins and less the text's pen width (its stated thickness, or a fifth of the size for bold text and an eighth otherwise): at spaces, the spaces a break falls on dropped, a word wider than the column kept whole. Words are measured in the stroke font, or in a TrueType face with that face's advances at an em of 1.4 times the text size: Arial's and Times New Roman's widths are known, and another face is measured with Arial's.
- A table draws each shown cell's text and fill, the rules between cells where `separators` ask for them, the header rule and the outer border; a cell another cell's span covers draws nothing.
- A placed symbol's chosen alternate names its pin.
- A unit's mark after the reference follows the project's `subpart_id_separator` and `subpart_first_id` (`U1A` by default, `U1-1` with a separator `-` and a first mark `1`); a unit the library names (`unit_name`) shows its name.
- A power symbol shows its net's name as its value.
- A global label shows its other pages when the project's `intersheets_ref_show` is on: their page numbers in order, comma-joined, or `first..last` in the short form, between `intersheets_ref_prefix` and `intersheets_ref_suffix`, its own page included only with `intersheets_ref_own_page`. A label's other fields are drawn like a symbol's.
- The root sheet's page number is the one its `sheet_instances` give the path `/`.

Evidence: kicad-cli 10.0.8's SVG export of test sheets for each rule (the version cut-overs bracketed to the day, the line breaks to 0.01 mm of column width), and of the fixture designs and a sample of KiCad designs, compared string for string with what the reader draws.

Open:

- A sheet copied from another project, whose symbols record no instance under this design's paths: kicad-cli takes the instance recorded under the project's own name. The reader takes the symbol's own reference.
- Legacy simulation fields (`Spice_*`) that KiCad converts to `Sim.*` values on reading are drawn as written.
- KiCad measures a TrueType face with the face the machine has installed, so its line breaks in a face other than Arial or Times New Roman (Cambria is the most common) follow that machine's fonts; the reader measures such text with Arial's widths.

### Drawing sheet

Every page carries its drawing sheet (`src/parsers/kicad/schematic/drawing-sheet.ts`): the frame and title block of the `.kicad_wks` file the project names in `schematic.page_layout_descr_file`, or KiCad's default. The reader finds the file as kicad-cli does:

- A path relative to the project's folder, `${KIPRJMOD}` naming that folder and the project's text variables resolved in it. A path through any other variable, an absolute path from another machine, or a file that is missing gives KiCad's default, as kicad-cli draws it.
- `kicad-embed://<name>`: the file of that name the root schematic embeds (`embedded_files`, zstd-compressed, in base64). One embedded only in the board gives the default.

The default is held as this project's own data (`DEFAULT_DRAWING_SHEET`), measured from kicad-cli's plots: a double border 10 and 12 mm in, a tick every 50 mm numbered along the top and bottom and lettered down both sides, and the title block in the bottom right corner.

A `.kicad_wks` file is laid out as KiCad lays it:

- Each position counts in from the corner it names (`ltcorner`, `lbcorner`, `rtcorner`, `rbcorner`, the last when it names none), inside the margins `setup` gives.
- A named page size (A4, A3, US Letter) is a whole number of mils, so an A3 page is 419.989 mm wide; a `User` size is kept as the file gives it.
- `repeat` draws an item again `incrx` and `incry` further on each time, and leaves out a copy past the first whose start lies outside the margins. A repeated text's last digit counts up as a number (8, 9, 10), a last capital letter as columns are lettered (Y, Z, AA), by `incrlabel` each time.
- `page1only` draws an item on the design's first page only, `notonpage1` on every other page.
- A line or rectangle thinner than 0.1524 mm plots at 0.1524 mm, KiCad's thinnest schematic pen. A `linewidth` of 0 is the setup's.
- A text is justified left and centred on its line unless `justify` says otherwise; `(font (size x y))` gives its height as `y`, as `(textsize x y)` does for a text that states none, and a size of 0 is the setup's; `rotate` turns it. `\n` in a text, or in a value a variable brings, breaks the line, and `\\` is one backslash. A `~` is drawn as written, in a schematic of any age: the old overbar markup does not reach the drawing sheet.
- `${...}` variables resolve as on the page: title, date, revision, company, comments, file name, sheet path, sheet name, page number and count, paper size (`PAPER`) and the project's text variables. A file older than KiCad 6 (version before 20210606) writes them as `%` codes, read as KiCad reads them; any other code, `%L` (a board's layer) included, draws nothing.
- A `bitmap` is drawn as an image, centred on its position.

Evidence: kicad-cli 10.0.8's SVG export, with and without its drawing sheet, of every fixture design and of a sample of the corpus, the default sheet on most and, on the rest, a sheet the project names (embedded, missing or on another machine): every line of every page's frame that kicad-cli draws, the reader draws at the same place, and every title block text at the same place with the same text, except the cases below. A sheet of this project's own making, exported by kicad-cli, settles the corners, margins, repeats, label steps, page options, justification, rotation, pen widths, sizes and widths of 0, escapes, a text variable in the sheet's path and the bitmap, which the corpus files do not reach; `drawing-sheet.test.ts` replays it.

Where the reader's drawing sheet differs from kicad-cli's:

- `${KICAD_VERSION}` names the KiCad that plots the page. The reader names the KiCad that saved the file (`generator_version`), or `KiCad E.D.A.` alone for a file that does not say.
- Open: a page's number (`${#}`). kicad-cli numbers a KiCad 6 design's pages from the root file's `sheet_instances`, and gives a page whose number is missing, or is another page's, a number of its own (in one design, the lowest number no page uses). The reader keeps the number each sheet's own instance gives and otherwise numbers by hierarchy order. Every sample page examined whose `Id` differs falls in one of these cases; KiCad's renumbering rule is not yet settled.
- Open: `@{...}` text expressions (KiCad 10) are drawn as written; kicad-cli evaluates them.
- Open: an environment variable in the sheet's path. KiCad may expand one from the machine that plots; the reader resolves only `${KIPRJMOD}` and the project's text variables, and draws the default otherwise.
- Open: a sheet field whose value names its own variable (a field `REVISION` holding `${REVISION}`) is left unresolved; kicad-cli resolves it to the title block's value.
- Not read: `polygon` items, a text's `maxlen` and `maxheight`, and a text's own colour. No sample file uses them.

### Images

An image (`image`) is drawn centred on its position, each pixel 1/ppi inch times its `scale` (`src/parsers/kicad/schematic/image.ts`). Its resolution is the one KiCad reads:

- A PNG's `pHYs` chunk in pixels per metre is taken as whole pixels per centimetre, then rounded to pixels per inch (11800 per metre is 118 per centimetre, 300 ppi); a `pHYs` of unknown unit is taken as pixels per inch; a resolution of 1 or less, or none, is 300 ppi.
- A JPEG's JFIF density, per inch or per centimetre, the same way.
- A BMP's pixels per metre, the same way as a PNG's. An SVG image cannot be a BMP, so an uncompressed 24- or 32-bit BMP is drawn as the same pixels in a PNG; any other BMP is not drawn.
- In a file older than KiCad 8 (version before 20231120) every image is sized at 300 ppi, whatever it states.

Evidence: in the sample, every image kicad-cli draws the reader draws at the same place and size, to 0.01 mm, PNG, JPEG and BMP alike. The images in KiCad 6 and 7 files whose stated resolution is not 300 ppi are all drawn at 300 ppi by kicad-cli, and those in KiCad 8 and later files all at their own. A synthetic sheet holding a PNG with no `pHYs`, one in pixels per metre and one of unknown unit settles the three PNG rules.

### Net class flags, directive labels and rule areas

A net class flag (`netclass_flag`, KiCad 6's name) or directive label (`directive_label`) is a stem `length` long from its anchor and a head. The stem points up for a horizontal label justified left, down for one justified right, left for a vertical label justified left and right for one justified right, which is how KiCad turns a label from its angle and justification. With `s` = 0.508 mm (20 mil, whatever the text size):

- `round`: the stem to `length - s`, and a circle of radius `s` at `length`.
- `dot`: the same with `s` × 0.7, the circle filled.
- `diamond`: the stem to `length - s`, then a diamond through `length` at `2s` to each side and `length + s`.
- `rectangle`: with `s` × 0.8, the stem to `length - s`, then a box `2s` to each side from `length - s` to `length + s`.

They are drawn in `#484848`, their fields in `#840084` at the field's own position, turned as it says and kept readable as a symbol's fields are, a shown name written as `Net Class: value`. A rule area (`rule_area`) is its polyline closed, in red, dashed unless its stroke names another type, in its stroke's colour when it gives one.

Evidence: across the fixture designs and the sample, every line and circle of every flag kicad-cli draws the reader draws at the same place, and every red rule area outline; the sample holds round and diamond flags at all four angles. A synthetic sheet with each shape at each angle, at several stem lengths and text sizes, and fields with a shown name and at every angle, settles the dot and rectangle shapes and the field rules.

Open: the label's own text, which no sample file sets; kicad-cli draws it beside the stem. A net class's colour, which kicad-cli gives the flag's fields and the class's wires, is not read.

### Pages larger than the drawing

A page is drawn at its sheet size and everything outside the sheet is cut off, as kicad-cli's plot cuts it. A page whose circuit lies wholly outside the sheet border shows the drawing sheet alone, in both.

## Parity with kicad-cli

`src/parsers/kicad/schematic/parity.test.ts` reads every KiCad design in `test/fixtures/kicad` with the reader alone and compares the result with KiCad's export, net by net and part by part. Every design that ships whole matches exactly. One fixture ships without one of its sheets and is refused, naming the sheet. Where a fixture's saved export comes from an older KiCad whose netlister differs (yddraig-68k, saved by 10.0.0), `test/golden/kicad-cli/` holds the export of kicad-cli 10.0.5, which the reader follows. With KiCad installed, `KICAD_PARITY=live npm test` compares each design with a fresh export as well.

`test/integration/kicad-board.test.ts` compares each fixture that has a `.kicad_pcb` beside its schematic with that board, pin by pin: the board carries on every pad the net KiCad gave it when the board was last updated from the schematic. Most boards agree on every shared pin. The others differ in names only (a board made by an earlier KiCad names a net `Net-(D1-Pad2)` where KiCad now names it `Net-(D1-A)`), except `ir-thermometer-kicad5`, whose board groups pins differently from its schematic while kicad-cli's export of the schematic equals the reader's netlist. The test lists each of those boards with what differs and the count, so a new disagreement fails.

## Provenance

The reader began as `lib/kicad-builder/connectivity.ts` and `segment-index.ts` in IntelligentElectron's westworld (commit 255bbfb), by the same author, and is maintained here under Apache-2.0. Here it gained the netlist writer, the file reader, KiCad 6 support, and bus member naming across the hierarchy.
