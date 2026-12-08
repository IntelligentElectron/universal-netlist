/**
 * Description constants for MCP server instructions and tool descriptions.
 * Extracted from server.ts for easier maintenance.
 */

// =============================================================================
// Server Instructions
// =============================================================================

export const SERVER_INSTRUCTIONS = `
# Netlist MCP Server

Tools to query EDA netlists and PCB layouts for design review.

Supported formats:
- **Cadence OrCAD/CIS**: .DSN schematics.
- **Altium Designer**: .PrjPcb projects and their .SchDoc schematics.
- **KiCad**: .kicad_pro projects or a root .kicad_sch.
- **Universal Netlist**: .netlist.json.
- **Boards**: Allegro .brd and IPC-2581 .xml.

## Example Workflow

1. \`list_designs\` first: each design's path and \`design_variants\`
2. \`search_nets\` and \`search_components_by_*\` to find things by pattern
3. \`query_component\` and \`query_xnet_*\` for detail and connectivity
4. \`run_erc\` for electrical rule checks
5. \`list_pages\` and \`get_page\` to read a page as drawn; \`render_page\` to see it as an image

## Board Workflow

Board tools take a board file in \`board\`, schematic tools a design in \`design\`. \`list_boards\` finds them; then \`get_board_overview\` and \`get_board_stackup\`. \`get_board_constraints\` for rules. Allegro .brd only: \`get_board_layer\`, \`query_board_footprint\`, \`get_board_drc\`, \`get_board_object\`.

## Conventions

- Read designs only through these tools. The \`universal-netlist\` binary is this server; its command line is for agents without MCP, so do not run it from a shell
- Pass absolute paths: a relative one resolves against this process's working directory, which a plugin may set to its own folder
- Every result echoes one \`design_variant\`. A design with named variants requires one of the names \`list_designs\` lists on every query and refuses \`<Default>\`; a design with none has one build, \`<Default>\` (alias \`default\`), with each part's own Do Not Stuff state
- DNS (Do Not Stuff) parts are flagged \`dns: true\`: listing and search include them, traversal and ERC only with \`include_dns=true\`
- A variant's substitute part is flagged \`alternate_part: true\`
- A result with an \`error\` field failed; its message names the tool that finds what you wanted
- A net named with leading or trailing whitespace comes with \`net_name_warnings\`; its \`netlist_name\` is the name an Allegro export or another board uses
`.trim();

// =============================================================================
// Tool Descriptions
// =============================================================================

const paged = (field: string): string =>
  `\`${field}\` is paged: \`max_results\` entries (default 50) from \`offset\`, and ` +
  `\`next_offset\` is set when there are more. Notes about parts and nets cover the page only.`;

export const LIST_DESIGNS_DESCRIPTION = `\
List the design projects in a directory, one path each: a .DSN, a .PrjPcb, a .kicad_pro, \
or a Universal Netlist .netlist.json. That path is what every other tool takes; use this \
tool instead of searching the filesystem.

\`path\` is optional. Omitted or blank, it searches the server's working directory, so \
check \`root\` for the directory actually searched. A misspelled argument name is refused \
with an error naming it. ${paged("designs")}

\`design_variants\` lists each design's builds: its native variants (Altium, Cadence CIS, \
KiCad; \`fabrication\` where the vendor marks one a build assembly), or \`<Default>\` alone \
when it records none. A design with variants requires \`design_variant\` on every query, \
and \`<Default>\` is refused on it.

Cadence: query the .DSN; it carries properties, connectivity, and CIS stuffing. KiCad: \
query the .kicad_pro; a committed <project>.net export is read directly, otherwise the \
schematics are read themselves (no KiCad install needed), with kicad-cli as the last resort; \
a design none of them can read is reported in \`error\`.

A design marked \`unsupported: true\` cannot be read (for example an OrCAD design saved in an \
older Capture format); \`error\` says why and what to do, and every query on it returns that \
error, so do not query it.`;

export const LIST_COMPONENTS_DESCRIPTION = `\
List components of a specific type in a design. \
The type is the refdes prefix, matched whole and case-insensitively: "u" gives U1 and \
U2 but NOT USB1, whose prefix is USB, and "tp" gives the test points. Asking for a \
partial prefix returns nothing rather than everything starting with it, so if a part you \
expected is missing, look for it under its own prefix. \
Identical components are grouped for compact output: parts share a group only when their \
MPN, description, comment and value all agree, so every field a group reports is true of \
every part in it. \`component_notes\` names the parts with no MPN. \
If no components match, the error lists the prefixes the same query would return, and \
names apart any prefix whose components are all DNS. A prefix whose components are all \
DNS returns an empty list with a note saying so; pass include_dns=true to list them. \
${paged("components")}`;

export const LIST_NETS_DESCRIPTION = `\
List all net names in a design, sorted alphabetically. \
Prefer search_nets for targeted queries. ${paged("nets")}`;

export const LIST_PAGES_DESCRIPTION = `\
List the schematic pages of a Cadence .DSN, KiCad or Altium design: a .DSN in the order the netlist \
reads it, a KiCad design in page-number order (one page per sheet instance), an Altium project in \
its document order (a repeated sheet once per channel, named \`<sheet> (<room>)\`). \
Each page has its name, schematic, sheet size, title and page number from its title block, \
and counts of parts, nets, ports and off-page connectors. \
A Cadence schematic placed by several hierarchical blocks appears once per placement, \
named \`<page> (block <path>)\`; a KiCad sheet is named by its sheet path, such as \`Power/LDO\`, \
and the root sheet by its name. Use get_page for one page's contents.`;

export const GET_PAGE_DESCRIPTION = `\
One schematic page of a Cadence .DSN, KiCad or Altium design as drawn: its parts (refdes, value, symbol, \
location, rotation, mirror, box, and pins with their electrical types and nets), wires with their nets, \
net labels, hierarchical ports with their direction, globals (power and ground symbols, and KiCad \
global labels), \
off-page connectors, bus entries, hierarchical blocks, the title-block fields, text_notes (free \
text the designer placed on the page, such as jumper defaults and current ratings), and \
erc_markers (messages Capture's own design rules check left on the page; KiCad and Altium save none). \
Net names match list_nets. \
Coordinates are in mils (1/1000 inch), x to the right and y down from the sheet's top-left corner. \
Name the page as list_pages reports it.`;

export const SEARCH_NOTES_DESCRIPTION = `\
Search the notes on every schematic page of a Cadence .DSN, KiCad or Altium design: free text the designer \
placed on a page, such as default jumper settings, current ratings, assembly options and \
references to other sheets, which no netlist carries. Returns each note matching a regex \
pattern (case-insensitive) with its page, as list_pages names it, and its position in \
mils. Search a net or part name to find the notes that mention it. ${paged("text_notes")}`;

export const RENDER_PAGE_DESCRIPTION = `\
Render one schematic page of a Cadence .DSN, KiCad or Altium design as a PNG image, drawn from the design \
files: symbols, pins with their numbers and names, wires, junctions, net labels, ports, \
power and ground symbols, off-page connectors, text and the title block (Cadence). \
Pass focus to crop to one part (a refdes) or everything on one net, with a margin. \
Name the page as list_pages reports it.`;

export const SEARCH_NETS_DESCRIPTION = `\
Search for nets matching a regex pattern. \
Matching is case-insensitive by default. \
Returns sorted results keyed by design name, \
with a notes field when nothing matches. \
KiCad nets declared inside a hierarchical sheet are sheet-path-prefixed \
(e.g. a "D0" data line on the Peripherals sheet is named "/Peripherals/D0", not "/D0"), \
so prefer unanchored patterns like "D0" over "^/D0$" or you may miss bussed/hierarchical nets. \
A name with leading or trailing whitespace also matches as trimmed, so "^SIG$" finds "SIG ". \
\`net_properties\` gives the design's own properties of the nets listed, such as \
DIFFERENTIAL_PAIR (the pair a net belongs to: Capture's own property, an Altium Differential \
Pair directive on both nets, or KiCad's +/- or P/N pair naming less pairs carrying a supply pin) and VOLTAGE, where the design sets them. \
Rejects patterns that match all items; use list_nets for full results. ${paged("results")}`;

export const SEARCH_COMPONENTS_BY_REFDES_DESCRIPTION = `\
Search for components by refdes pattern. Matching is case-insensitive. \
Identical components are grouped for compact output, on MPN, description, comment and \
value together, so every field a group reports is true of every part in it. \
\`component_notes\` names the parts with no MPN. \
A notes field is returned when nothing matches. \
Rejects patterns that match all items; use list_components for full results. \
${paged("results")}`;

export const SEARCH_COMPONENTS_BY_MPN_DESCRIPTION = `\
Search for components by MPN (Manufacturer Part Number) pattern. \
Not all netlists include MPN data; if unavailable, \
fall back to search_components_by_refdes or search_components_by_description, \
or ask the user for a BOM. \
\`component_notes\` names the parts with no MPN. \
Rejects patterns that match all items; use list_components for full results. \
${paged("results")}`;

export const SEARCH_COMPONENTS_BY_DESCRIPTION_DESCRIPTION = `\
Search for components by description pattern. \
Not all netlists include description data; if unavailable, \
fall back to search_components_by_refdes or search_components_by_mpn, \
or ask the user for a BOM. \
\`component_notes\` names the parts with no MPN. \
Rejects patterns that match all items; use list_components for full results. \
${paged("results")}`;

export const QUERY_XNET_BY_NET_NAME_DESCRIPTION = `\
Get full XNET (Extended Net) connectivity for a net. \
Traces through series components, so the result is the whole electrical node rather \
than the one net; \`circuit_hash\` identifies unique topologies. Traversal stops at \
power and ground nets: recognised by name (VCC*, VDD*, 3V3, GND, GND1, VSS, ...), by a \
supply or ground pin on the net (VDD, AVDD, VBUS, GND, PGND, ...), or by carrying more \
than 40 pins. \`visited_nets\` names every net the result crossed. \`skip_types\` leaves \
series passives out; \`skip_types=['C','L','R']\` removes all three from the result. \
Rejects a net named as a ground (GND, GND1, AGND, VSS, ...; not GND_SW) with an error. \
${paged("components_by_mpn")} \
A name that matches no net exactly is matched ignoring leading and trailing whitespace, \
then as the 31-character name a PSTWRITER 16.6 Allegro export gives a longer net; \
\`notes\` says when that happened, and a name that could mean several nets returns them. \
\`component_notes\` names the parts with no MPN. \
\`net_properties\` gives the design's own properties of the nets listed, such as \
DIFFERENTIAL_PAIR (the pair a net belongs to: Capture's own property, an Altium Differential \
Pair directive on both nets, or KiCad's +/- or P/N pair naming less pairs carrying a supply pin) and VOLTAGE, where the design sets them. \
If the net is not found, \`search_nets\` finds the name.`;

export const QUERY_XNET_BY_PIN_NAME_DESCRIPTION = `\
Get full XNET connectivity starting from a component pin, named REFDES.PIN \
(e.g. U1.A5, R10.1). Traces through series components, so the result is the whole \
electrical node; \`circuit_hash\` identifies unique topologies. Traversal stops at power \
and ground nets, recognised by name (VCC*, VDD*, 3V3, GND, GND1, VSS, ...), by a supply \
or ground pin on the net, or by carrying more than 40 pins; \`visited_nets\` names every \
net the result crossed. \`skip_types\` leaves series passives out, for example \
\`skip_types=['C','L','R']\`. \`components_by_mpn\` is paged like query_xnet_by_net_name's. \
A pin on no net reads as the net \`NC\` and returns an empty result. \
\`component_notes\` names the parts with no MPN. \
\`net_properties\` gives the design's own properties of the nets listed, such as \
DIFFERENTIAL_PAIR (the pair a net belongs to: Capture's own property, an Altium Differential \
Pair directive on both nets, or KiCad's +/- or P/N pair naming less pairs carrying a supply pin) and VOLTAGE, where the design sets them. \
Rejects pins on a net named as a ground (GND, GND1, AGND, VSS, ...) with an error.`;

export const QUERY_COMPONENT_DESCRIPTION = `\
Get full component details including all pin connections. \
Refdes lookup is case-insensitive. \
Returns MPN, description, value, and pin-to-net mappings when available. \
Each pin maps to its net name, or to {name, net, type, hidden} carrying whichever of these \
it has: a function name that differs from its number, the electrical type its symbol declares \
(input, output, bidirectional, tristate, open_collector, open_emitter, passive, power and the \
like), and hidden: true for a pin the symbol does not draw. A pin on no net reads as the net "NC", a marker and not a queryable net. \
If the schematic gives the refdes to several different parts, the result lists every part \
under \`components\`, each carrying \`error\`: "Reference designator is duplicated". \
${paged("pins")} A duplicated refdes counts its parts' pins together. \
If the refdes is not found, \`search_components_by_refdes\` finds it; \
errors include guidance and suggestions.`;

export const RUN_ERC_DESCRIPTION = `\
Run electrical rule checks (ERC) on a design's netlist and return findings grouped \
by severity (\`errors\`, \`warnings\`) then rule id. ${paged("findings")} Findings are \
counted across every rule, errors first; \`totals\` gives every rule's count. \
Rules: \`net.single_pin\` (error: one functional pin, no test point), \
\`net.testpoint_orphan\` (error: only test points), \
\`net.testpoint_stub\` (warning: one functional pin plus test points), \
\`net.whitespace_in_name\` (warning: leading or trailing whitespace in a net name), \
\`net.whitespace_name_collision\` (error: separate nets whose names match once trimmed), \
\`refdes.duplicate\` (error: one refdes on several parts; keyed by refdes, {part_count, pages}), \
\`refdes.section_repeated\` (error: a part drawing a section twice; keyed by refdes, \
[{section, placements, pages}]), \
\`net.unnamed\` (warning: an auto-generated name on a 2+-pin net), and from pin \
electrical types (an untyped pin never conflicts and may drive): \
\`pin.output_conflict\` (error: drivers that short, such as two outputs), \
\`pin.output_contention\` (warning: a possible fight, such as a three-state pin on a driven net), \
\`pin.input_undriven\` (error: inputs nothing can drive), \
\`pin.power_unconnected\` (error: a power_in pin alone on its net, or under NC), \
\`pin.power_undirected_unconnected\` (warning: the same for an undirected power pin), and \
\`capture.erc_error\` / \`capture.erc_warning\` (Capture's saved ERC markers by level, keyed by page). \
Test points have the \`TP\` refdes prefix. Findings key each net to its \
\`REFDES.PIN\` endpoints (always arrays); \`net.unnamed\` lists bare net names. \
\`checked\` lists the rules that ran; \`skipped\` counts parts left out, such as \
Do-Not-Stuff ones. \`include_rules\`/\`exclude_rules\` scope the run, \`include_dns\` counts \
Do-Not-Stuff parts; an unknown rule id returns an error. Other unconnected pins are not \
checked: they cannot be told apart from intentional no-connects.`;

// =============================================================================
// Board Tool Descriptions
// =============================================================================

export const GET_BOARD_OVERVIEW_DESCRIPTION =
  "Get a high-level overview of a PCB design file: file metadata, the layer stackup, design units, the board outline (its width, height and extent, and its edge and cutout contours), and the total component and net counts. Use this first to understand a design's size and layers before querying specific components or nets. For an Allegro .brd the layers are the copper layers, top to bottom, and drawingLayers lists every CLASS/SUBCLASS layer that holds lines, shapes or text (silkscreen, assembly, place bounds, keepouts, copper shapes...) with its item count; get_board_layer reads them. For an Altium .PcbDoc the layers are the copper layers, top to bottom, under the names the board gives them, altiumVersion is the release that last saved the file, and the outline is relative to the board origin.";

export const QUERY_BOARD_COMPONENT_DESCRIPTION =
  "Look up a single component by its exact reference designator (refdes). Returns its placement (position, rotation, layer), package and BOM details, the nets connected to each pin, and a summary of its pads (count and the distinct pad shapes). The refdes must match exactly; it is not a pattern. Set detail='full' to additionally get the exact coordinate of every pad (sampled for components with very many pads).";

export const QUERY_BOARD_NET_DESCRIPTION =
  "Look up nets in a PCB layout by name and inspect their connectivity and routing. Provide a net-name pattern (a regular expression); for each matching net you get the connected component pins (grouped by component), the layers the net uses, a per-layer routing summary (trace widths, number of routed segments, and total routed length), and a via summary (count per drill size). All distances are in microns. Copper that is filled as a pour or plane instead of drawn as a trace is reported as routed on its layer but without a width or length, so a net can be fully routed yet show no trace width. A net that returns pins but no routing was most likely exported without its routed-copper data. Use a specific pattern: one that matches every net in the design is rejected. Set detail='full' to additionally return exact geometry: every via coordinate and the full point-by-point shape of each routed trace (including arcs for curved traces); for very large nets this geometry is sampled and the response is marked truncated.";

export const GET_BOARD_LAYER_DESCRIPTION =
  "List what is drawn on the layers of an Allegro .brd whose CLASS/SUBCLASS name matches a pattern: lines, rectangles, shapes (copper pours, keepouts, place bounds, soldermask openings, outlines) and text (refdes and value labels, pin numbers, notes). Layers are named as Allegro names them, e.g. 'BOARD_GEOMETRY/SILKSCREEN_TOP', 'PACKAGE_GEOMETRY/PLACE_BOUND_TOP', 'ETCH/TOP'; get_board_overview lists the layers that hold items. The summary gives per-layer counts, filled area and extent. Set detail='full' for each item's geometry and text. Routed tracks and vias are reported by query_board_net.";

export const QUERY_BOARD_FOOTPRINT_DESCRIPTION =
  "Look up footprint (package symbol) and padstack definitions of an Allegro .brd by name pattern. A footprint gives its kind, the components placed with it, its pin count, the padstacks its pins use, its extent and properties; detail='full' adds each pin's position, rotation and padstack in the footprint's own frame, and its template drawing (silkscreen, assembly, place bound). A padstack gives its drill, slot, plating and type (smd, through, blind/buried), the pad, antipad and thermal figure on each copper layer, the soldermask and pastemask openings, custom pad outlines and the drill symbol. query_board_component gives a component's footprint name (packageRef) and each pad's padstack.";

export const GET_BOARD_DRC_DESCRIPTION =
  "Report the DRC markers an Allegro .brd holds from its last DRC run, counted by check (e.g. LINE_TO_LINE_SPACING, PACKAGE_PACKAGE), and how many DRC checks the board has on, off or in batch mode. Set detail='full' for each marker's position, layer, constraint set and the two objects in conflict (pins as REFDES.PIN, vias, tracks and shapes with their net and layer), and the list of checks that are on. Markers are what the last DRC run found; edits since then are not reflected.";

export const GET_BOARD_OBJECT_DESCRIPTION =
  "Look inside the raw records of an Allegro .brd or an Altium .PcbDoc, for data the other tools do not cover. Allegro .brd: without arguments, every block type with Allegro's name and count, and the attachments (embedded files such as the last-save record, Constraint Manager archives, 3D models, DBDoctor logs); with 'type', the keys of the blocks of that type; with 'key', that block's words, each word that names another block or a string resolved, and the blocks whose words hold this key. Altium .PcbDoc: without arguments, every stream with its size and record count, and the attachments (embedded 3D models and fonts); with 'type', a stream's record count and, for a text stream, each record's NAME; with 'key', one record, as its properties for a text record, or as its layer number, net, component and the hex of each block for a binary record. With 'attachment': that attachment's text, decompressed when zlib. Use the named tools first; this is the backstop.";

export const GET_BOARD_CONSTRAINTS_DESCRIPTION =
  "Query the layout constraints stored in an Allegro .brd board (read directly, no Cadence install needed), or the specifications of an IPC-2581 .xml file. Without a section name, returns an overview of all sections and object counts. With a section name, returns all constraint objects with their attributes, references, members and children. Common sections: PhysicalCSet, SpacingCSet, ElectricalCSet, NetClass, MatchGroup, DiffPair, Design, Region. A .brd also has Brd* sections decoded from its binary database (BrdPhysicalCSet, BrdNetClass, BrdNet, ...): these are the board's live rules, while the XML sections are embedded Constraint Manager snapshots whose 'source' says where they came from. An IPC-2581 file has one section, Spec: each of its Spec entries (material, dielectric, conductor, impedance and other requirements) with the layers that use it; its overview's note says the format carries no design rule sets.";

export const LIST_BOARDS_DESCRIPTION = `\
List the PCB board files in a directory, one path each: a Cadence Allegro .brd or an \
IPC-2581 .xml. That path is what every board tool takes in \`board\`; use this tool instead \
of searching the filesystem. A file is recognised by its content as well as its extension, \
so an Eagle or old KiCad .brd, or an .xml that is not IPC-2581, is not listed.

\`path\` is optional. Omitted or blank, it searches the server's working directory, so \
check \`root\` for the directory actually searched. \`pattern\` is a regex on board names. \
\`boards\` holds \`max_results\` entries (default 50) from \`offset\`; when a page comes back \
full, ask for the next one with \`offset\` raised by \`max_results\`.

Each board gives its \`name\`, \`path\` and \`format\` (\`Cadence Allegro\` or \`IPC-2581\`). \
Schematic designs are found by list_designs.`;

export const GET_BOARD_STACKUP_DESCRIPTION =
  "Get a board's layer stackup from top to bottom: each layer's name and type (conductor, plane, dielectric, mask, surface...), and, where the file states them, its thickness in microns, material, dielectric constant, loss tangent and any other properties the file gives, named as the file names them, plus the total thickness. Reads an Allegro .brd (the cross-section of Allegro 17.2 and later; an older board lists its copper layers only) or an IPC-2581 .xml (its Stackup, with each layer's Spec). Allegro does not name its dielectric and surface rows, so they are named by their type and position, e.g. 'DIELECTRIC 2'.";
