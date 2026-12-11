/**
 * Description constants for MCP server instructions and tool descriptions.
 * Extracted from server.ts for easier maintenance.
 */

import { SEARCH_SECONDS } from "./parsers/context.js";

// =============================================================================
// Server Instructions
// =============================================================================

export const SERVER_INSTRUCTIONS = `
# Universal Netlist

Tools to query EDA netlists and PCB layouts for design review.

Supported formats:
- **Cadence OrCAD/CIS**: .DSN schematics.
- **Altium Designer**: .PrjPcb projects and their .SchDoc schematics.
- **KiCad**: .kicad_pro projects or a root .kicad_sch.
- **Universal Netlist**: .netlist.json.
- **Boards**: Allegro .brd, IPC-2581 .xml, Altium .PcbDoc, KiCad .kicad_pcb, Universal Board .board.json, ODB++ jobs.

## Example Workflow

1. \`list_schematics\` first: each design's path and \`design_variants\`
2. \`search_nets\` and \`search_components_by_*\` to find things by pattern
3. \`query_component\` and \`query_xnet_*\` for detail and connectivity
4. \`run_erc\` for electrical rule checks
5. \`list_pages\` and \`query_page\` to read a page as drawn; \`render_page\` to see it as an image

## Board Workflow

Board tools take a board in \`board\`, schematic tools a schematic in \`schematic\`. \`list_boards\` finds boards; \`get_board_*\`, \`list_board_components\`, \`query_board_*\`, \`render_board\` (PNG). Lengths are in micrometres.

## Conventions

- Read designs only through these tools. The \`universal-netlist\` binary is this server; its command line is for agents without MCP; do not run it from a shell
- Pass absolute paths: a relative one resolves against this process's working directory, which a plugin may set to its own folder
- Every result echoes one \`design_variant\`. A design with named variants requires one of the names \`list_schematics\` lists on every query and refuses \`<Default>\`; a design with none has one build, \`<Default>\` (alias \`default\`), with each part's own Do Not Stuff state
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
with an error naming it. A subfolder that cannot be listed is skipped. The search walks folders for at most ${SEARCH_SECONDS} seconds, \
then answers with what it found and a note saying it stopped; name a narrower folder to search all of it. ${paged("schematics")}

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
List the components of one refdes prefix in a design. \
The prefix is matched whole and case-insensitively: "u" gives U1 and \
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
and the root sheet by its name. Use query_page for one page's contents.`;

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
Name the page as list_pages reports it. The page is the drawing as saved, the same in every \
design variant: a part shows the value drawn on the page and none is marked DNS. \
A dense page is paged: max_results items (default 300) from offset, counted across parts, blocks, \
wires, net_labels, ports, globals, off_page_connectors, bus_entries, text_notes and erc_markers in \
that order. An answer also ends before the item that would take it past 100,000 characters, \
always holding at least one item. A page that fits comes whole; a cut one carries a note with each \
list's true count, and next_offset.`;

export const SEARCH_NOTES_DESCRIPTION = `\
Search the notes on every schematic page of a Cadence .DSN, KiCad or Altium design: free text the designer \
placed on a page, such as default jumper settings, current ratings, assembly options and \
references to other sheets, which no netlist carries. Returns each note matching a regex \
pattern (case-insensitive) with its page, as list_pages names it, and its position in \
mils. Search a net or part name to find the notes that mention it. ${paged("text_notes")}`;

export const RENDER_PAGE_DESCRIPTION = `\
Render one schematic page of a Cadence .DSN, KiCad or Altium design as a PNG image, drawn from the design \
files: symbols, pins with their numbers and names, wires, junctions, net labels, ports, \
power and ground symbols, off-page connectors, text and the title block (Cadence and KiCad). \
Pass focus to crop to one part (a refdes) or everything on one net, with a margin. \
Name the page as list_pages reports it. The page is the drawing as saved, the same in every \
design variant.`;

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
than 40 pins. \`visited_nets\` names every net the result crossed. \`skip_prefixes\` leaves \
series passives out; \`skip_prefixes=['C','L','R']\` removes all three from the result. \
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
net the result crossed. \`skip_prefixes\` leaves series passives out, for example \
\`skip_prefixes=['C','L','R']\`. \`components_by_mpn\` is paged like query_xnet_by_net's. \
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
like), and hidden: true for a pin the symbol does not draw. A pin connected to nothing is on the net "NC", which list_nets lists, as Capture's netlist does; a design's own net named NC is that net. \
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
  "Get an overview of a board: where the file comes from (origin), the board's size, its component and net counts, its layers in order with each one's type and how many items it holds, and its outline. Lengths are in micrometres. A long outline is cut and marked truncated.";

export const LIST_BOARD_COMPONENTS_DESCRIPTION =
  "List the components a board places, in natural reference designator order (C2 before C10). pattern is a case-insensitive regular expression on reference designators, side is 'top' or 'bottom', and within is a box 'minX,minY,maxX,maxY' that a component's pads overlap (a component with no pad by its placement point); the filters combine. Each component gives its footprint, layer, position and rotation, its pad count and the bounds of its pads on the board, pad shapes included. componentCount is every component on the board, matchCount the true number that pass the filters, and layers the matches per layer, over all of them. The list is paged: max_results from offset, with nextOffset the next page. detail='full' adds each component's properties where the board states them, up to 300 property values a page. No match answers matchCount 0. Positions are in micrometres, rotation in degrees counterclockwise seen from the top.";

export const RENDER_BOARD_DESCRIPTION =
  "Render a board as a PNG image, drawn from the board file: the outline, the copper of the viewed side's outer layer with the opposite outer layer faded, pads, vias and holes, the viewed side's silkscreen lines, and each part's reference designator. focus takes reference designators and net names: the picture is cropped to them with a 2 mm margin, focused parts' pads are yellow with their pin numbers, and a focused net's copper stays bright while other nets are dimmed. side picks top or bottom; the bottom is seen from below, mirrored left to right, with labels upright. layers names the copper layers to draw instead. The answer gives the area shown in micrometres, in board coordinates, and micrometresPerPixel, so a pixel maps back to the board, and otherSide lists the focused parts mounted on the side not drawn.";

export const QUERY_BOARD_DISTANCE_DESCRIPTION =
  "Measure between two things on a board, in micrometres. from and to each take a point ('12500,8300'), a pin ('U13.A3'), a component ('U13'), a net name, 'at 12500,8300' for the via, pad, track or pour found at that point, or 'outline' for the board edge; a name is read as a pin, then a component, then a net. One call answers with every distance that exists between the two: center (distance, dx, dy) where both have a centre; copper, the smallest copper edge to edge gap on a layer both have copper on, with its layer, the two nearest points and what each end is, and copperByLayer for each such layer; projected, the gap with all layers laid on one plane, the only copper number for things on opposite sides; hole, hole wall to hole wall; holeToCopper, a hole of one to copper of the other on a layer the hole passes through; body, with body_layer, between what each component draws on that layer (a courtyard, an assembly outline); and routed, between two pins or vias of one net, the length of the shortest path along track centre lines with its length on each layer and the vias it changes layer through, or throughPour where only a pour joins them. overlap: true marks copper that touches or overlaps, with gap 0. A pad is measured as the pad its padstack has on each layer, a net as all its tracks, vias, pads and pours. It measures and does not judge: the rule a gap must meet is in the board's rules.";

export const RUN_DRC_DESCRIPTION =
  "Check a board's copper for the defects that are wrong on any board, whatever its rules: open, a net whose pins the copper does not all join, with its separate groups of pins; short, copper of two nets touching on a layer, with both nets, the two objects and the point; dangling_track, a track end that meets no copper of its net; dangling_via, a via joined to copper of its net on fewer than two layers, with the layers it does join; off_board, copper outside the board outline or over a cutout; hole_overlap, two holes that overlap; isolated_pour, a piece of pour that touches no other copper of its net, with its area and a point inside it. checks names the checks to run; omitted, every one runs. Two nets a net tie joins on purpose may touch inside its pads. Nothing is compared with a clearance, a width or any other number, so a board that passes can still break its own rules. The answer gives each check's true count in checks, then the violations, paged: max_results from offset, with violationCount the true total and nextOffset the next page. Positions are in micrometres. Pours are read as the file stores them.";

export const QUERY_BOARD_COMPONENT_DESCRIPTION =
  "Look up one component by its exact reference designator: its footprint, position, rotation, layer and properties, the name and electrical type of its pins where the board states them, the nets on its pins, its pad count and the padstacks its pads use. detail='full' adds every pad where the component puts it, with its pin, padstack and net. Positions are in micrometres, rotation in degrees counterclockwise seen from the top.";

export const QUERY_BOARD_NET_DESCRIPTION =
  "Look up nets by a regular expression on their names. Each matching net gives its pins by component, its properties, and its copper per layer: the track count, track length and track widths, the pour count and pour area, then its vias by padstack and its total track length. Lengths are in micrometres. A pattern that matches every net, such as '.', lists them all. The nets are paged: max_results of them from offset, with matchCount the true number and nextOffset the next page. detail='full' adds the net's copper itself: tracks, vias and pours with their points, up to 1,000 points and 200 vias an answer: a page ends before a net that does not fit, and a net too large for any page is cut and marked truncated. A track or pour with more points than that comes without its points, with pointCount, bounds and, for a pour, areaMm2.";

export const QUERY_BOARD_LAYER_DESCRIPTION =
  "List what is on the layers whose name matches a regular expression: copper tracks and pours with their net, and drawn lines, areas and texts, a component's own drawings included. Each layer gives its type, a count of each kind and the bounds of what was counted; refdes and within narrow the query. detail='full' adds one page of the items with their points: max_results items from offset, up to 1,000 points a page, with itemCount the true total and nextOffset the next page. An item with more points than a page holds comes without them, with pointCount, bounds and, when closed, areaMm2. Lengths are in micrometres.";

export const QUERY_BOARD_FOOTPRINT_DESCRIPTION =
  "Look up footprint and padstack definitions by a regular expression on their names. A footprint gives its pad count, the padstacks its pads use and the components placed with it. A padstack gives its drill and its pad on each layer, the footprints that use it and how many vias use it. The definitions are paged, footprints first: max_results of them from offset, with footprintCount and padstackCount the true numbers and nextOffset the next page. detail='full' adds each footprint's pads and drawings in the footprint's own frame. Every answer holds a budget of components, and with detail='full' of pads and drawing points: a page ends before a footprint that does not fit, and a footprint too large for any page is cut and marked truncated, beside the true counts. Lengths are in micrometres.";

export const GET_BOARD_RULES_DESCRIPTION =
  "Read a board's design rules. Without a section, returns the sections with the number of entries in each (defaults, netClasses, nets, diffPairs, matchGroups, netProperties) and a note on anything the file holds that the sections do not state. With a section, returns one page of its entries (max_results from offset, with count the true number and nextOffset the next page): track widths, clearances, differential pair gaps, impedance and length limits per net class, net, differential pair or match group, and the nets each one lists. Lengths are in micrometres; a rule that differs by layer is a map from layer name to value.";

export const LIST_BOARDS_DESCRIPTION = `\
List the PCB boards in a directory, one path each: a Cadence Allegro .brd, an \
IPC-2581 .xml, an Altium .PcbDoc, a KiCad .kicad_pcb, a Universal Board .board.json, or an \
ODB++ job, which is a folder or a .zip, .tgz or .tar archive of one. That path is what every board tool takes in \`board\`; use this tool instead \
of searching the filesystem. A file is recognised by its content as well as its extension, \
so an Eagle or old KiCad .brd, an .xml that is not IPC-2581, a .PcbDoc that holds no \
binary board, a .kicad_pcb that does not begin as a board, or an archive that holds no job, is not listed. \
An ODB++ job in a folder is listed as that folder, and the folders inside it are not searched.

\`path\` is optional. Omitted or blank, it searches the server's working directory, so \
check \`root\` for the directory actually searched. \`pattern\` is a regex on board names. \
A subfolder that cannot be listed is skipped. The search walks folders for at most ${SEARCH_SECONDS} seconds, \
then answers with what it found and a note saying it stopped; name a narrower folder to search all of it. \
\`boards\` is paged: \`max_results\` entries (default 50) from \`offset\`, and \
\`nextOffset\` is set when there are more.

Each board gives its \`name\`, \`path\` and \`format\` (\`Cadence Allegro\`, \`IPC-2581\`, \`Altium Designer\`, \`KiCad\`, \`ODB++\` or \`Universal Board\`). \
Schematic designs are found by list_schematics.`;

export const GET_BOARD_STACKUP_DESCRIPTION =
  "Get a board's physical layers from top to bottom: each layer's name and type (copper, dielectric, soldermask, paste, silkscreen...), and, where the file states them, its thickness in micrometres, material, dielectric constant and loss tangent, plus the total thickness when every layer states one.";
