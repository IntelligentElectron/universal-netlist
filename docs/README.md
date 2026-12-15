# API Documentation

## Overview

Universal Netlist is a plugin for AI agents, such as Claude Code and Codex, that reads schematics and PCB layouts from Altium, Cadence, KiCad and other EDA tools. It provides tools for querying schematics and PCB layouts; the plugin connects them to the agent through an MCP server, so any MCP-compatible AI agent can use them. Once configured, you can ask your AI agent to analyze your circuit designs, find components, trace signal paths, and more.

## Supported Formats

| Format | Input Files | Description |
|--------|------------|-------------|
| Cadence (OrCAD / CIS) | `.DSN` schematic | Reads the binary schematic directly, including exact CIS BOM variant membership and stuffing information |
| Altium Designer | `.SchDoc` | Altium schematic documents, discovered and assembled through `.PrjPcb` project files: sheets are joined through ports, sheet entries and buses under the project's net identifier scope, and design variants (Not Fitted rows, alternate parts, and parameter overrides) are selectable |
| KiCad | `.kicad_pro` (or root `.kicad_sch`) | A committed `kicadsexpr` netlist export (`.net`) beside the project is parsed directly; otherwise the [schematics are read directly](kicad-schematic-reader.md) (KiCad 6 to 10, no KiCad install needed), and `kicad-cli` generates one only when that fails (set `KICAD_CLI_PATH` for a non-standard location). A named KiCad 10 design variant is then applied from the schematic's per-instance variant blocks (`dnp` and field overrides), since kicad-cli's export does not apply them. |
| Universal Netlist | `.netlist.json` | A versioned file with nested origin metadata, a UTC generation timestamp, and a verified SHA-256 over `nets` and `components` together in the [Universal Netlist schema](schemas/universal-netlist.md). Validated on load: the hash must match, `nets` and `components` must be exact inverses, and every refdes and pin must resolve. See [Loading a Universal Netlist file](schemas/universal-netlist.md#loading-a-universal-netlist-file). |

### Board formats

| Format | Input Files | Description |
|--------|------------|-------------|
| Cadence Allegro | `.brd` board | Reads the binary board database directly (Allegro 16.4 to 25.1), with no Cadence install: copper layers, placement, pads, routing, vias, copper pours, drawn layers, footprint and padstack definitions, and the design rules stored in the board |
| Altium Designer | `.PcbDoc` board | Reads the binary PCB document directly, with no Altium install: layer stackup, placement, pads, routing, vias, copper pours, drawn layers and texts, footprint and padstack definitions, and the net classes, differential pairs and design rules stored in the board |
| KiCad | `.kicad_pcb` board | Reads the board file directly (KiCad 4 to 10), with no KiCad install: layer stackup, placement, pads, routing, vias, zone fills, drawn layers, dimensions and texts, footprint and padstack definitions, and the net classes, constraints and custom rules of the board, its `.kicad_pro` and its `.kicad_dru` |
| IPC-2581 | `.xml` board layout | RevA, RevB and RevC files exported from any compliant EDA tool: layer stackup, placement, BOM properties, pads, routing, vias, copper pours, drawn layers, and footprint and padstack definitions |
| ODB++ | a job, as a folder or as a `.zip`, `.tgz`, `.tar.gz` or `.tar` archive | Reads the job's files directly, also where they are stored compressed: layers and their thickness and material, the outline, placement, nets, footprint and padstack definitions, copper, holes, cuts and drawings under their nets, plane copper, and texts |
| Universal Board | `.board.json` | A versioned file in the [Universal Board schema](schemas/universal-board.md), as `export_board` writes it. Every board tool answers from it as from the board it was written from |

Board tools take the path of the board file, or of the ODB++ job, in `board`, where schematic tools take the path of a schematic design in `schematic`.

## Format Specifications

The project's own specifications of the vendor formats it reads. Each fact carries its evidence; open questions are marked.

| Page | Format |
|------|--------|
| [cadence-dsn-format.md](cadence-dsn-format.md) | Cadence OrCAD Capture `.DSN` schematic |
| [cadence-brd-format.md](cadence-brd-format.md) | Cadence Allegro `.brd` board database |
| [cadence-constraint-manager.md](cadence-constraint-manager.md) | Cadence Constraint Manager archives, as an Allegro `.brd` embeds them |
| [altium-format.md](altium-format.md) | Altium Designer schematic documents |
| [altium-pcbdoc-format.md](altium-pcbdoc-format.md) | Altium Designer `.PcbDoc` PCB documents |
| [kicad-pcb-format.md](kicad-pcb-format.md) | KiCad `.kicad_pcb` boards, with the rules of the files beside them |
| [ipc2581-format.md](ipc2581-format.md) | How the board reader maps IPC-2581 `.xml` files |
| [odbpp-format.md](odbpp-format.md) | How the board reader maps ODB++ jobs |
| [kicad-schematic-reader.md](kicad-schematic-reader.md) | How the KiCad schematic reader maps KiCad's openly specified format |

## Supported Platforms

The standalone binary is released for these platforms:

| Platform | Binary |
|----------|--------|
| macOS (Apple Silicon) | `universal-netlist-darwin-arm64` |
| macOS (Intel) | `universal-netlist-darwin-x64` |
| Linux (x64) | `universal-netlist-linux-x64` |
| Linux (ARM64) | `universal-netlist-linux-arm64` |
| Windows (x64) | `universal-netlist-windows-x64.exe` |

## Design Philosophy

### Simple Tools, Smart LLM

Each tool has a single, focused responsibility. Complex reasoning is offloaded to the LLM rather than embedded in tool logic. This keeps tools predictable and debuggable while allowing the AI to combine them creatively.

### Universal Netlist Schema

All EDA formats convert to one compact JSON structure that captures connectivity essentials without bloat. Components have pins, pins connect to nets, and nets connect components. See [schemas/universal-netlist.md](schemas/universal-netlist.md) for the schema definition, and [schemas/changelog.md](schemas/changelog.md) for what changed in each schema version and when.

### Datasheet-Deferred Details

The schema captures identification (MPN, description) but not electrical specifications like voltage ratings or tolerances. These details belong in datasheets - let the LLM fetch them when needed rather than bloating the netlist.

## Migrating to 2.0

[Migrating to 2.0](migrating-to-2.0.md) maps the 1.x and pcb-lens tool names, arguments and command-line flags to their 2.0 replacements.

## Available Tools

A tool's name says what it does: `list_` tools list everything of a kind, `search_` tools find names by a pattern, `query_` tools give the detail of what you name, and `get_` tools give a view of the whole file.

| Tool | Description |
|------|-------------|
| [`list_schematics`](tools/list_schematics.md) | Find design projects in a directory, with each design's `design_variants` |
| [`list_components`](tools/list_components.md) | List components by type (U, R, C, etc.) |
| [`list_nets`](tools/list_nets.md) | List all nets in a design |
| [`search_nets`](tools/search_nets.md) | Search nets by pattern |
| [`search_components_by_refdes`](tools/search_components_by_refdes.md) | Search components by reference designator |
| [`search_components_by_mpn`](tools/search_components_by_mpn.md) | Search components by part number |
| [`search_components_by_description`](tools/search_components_by_description.md) | Search components by description |
| [`query_component`](tools/query_component.md) | Get component details with all pin connections |
| [`query_xnet_by_net`](tools/query_xnet_by_net.md) | Trace circuit connectivity from a net |
| [`query_xnet_by_pin`](tools/query_xnet_by_pin.md) | Trace circuit connectivity from a component pin |
| [`run_erc`](tools/run_erc.md) | Run electrical rule checks (ERC) on the netlist |
| [`list_pages`](tools/list_pages.md) | List the schematic pages of a Cadence, KiCad or Altium design |
| [`query_page`](tools/query_page.md) | Read one schematic page as drawn: parts, wires, labels and connectors with their nets |
| [`search_notes`](tools/search_notes.md) | Search the text notes on every page of a Cadence, KiCad or Altium design |
| [`render_page`](tools/render_page.md) | Render a schematic page, or one part or net on it, as a PNG image |

### Board tools

| Tool | Description |
|------|-------------|
| [`list_boards`](tools/list_boards.md) | Find the Cadence Allegro `.brd`, IPC-2581 `.xml`, Altium `.PcbDoc`, KiCad `.kicad_pcb` and Universal Board `.board.json` board files and the ODB++ jobs (folders and archives) in a directory, recognised by their content |
| [`get_board_overview`](tools/get_board_overview.md) | Get an overview of a board: where the file comes from, its size, component and net counts, layers and outline |
| [`list_board_components`](tools/list_board_components.md) | List the components a board places, narrowed by refdes pattern, side and area, with their placement, pad count and pad bounds |
| [`query_board_component`](tools/query_board_component.md) | Look up one component by exact refdes: footprint, position, properties, the nets on its pins and its pads |
| [`query_board_net`](tools/query_board_net.md) | Look up nets by pattern: pins, copper per layer (track lengths and widths, pour areas), vias, and the copper itself |
| [`query_board_layer`](tools/query_board_layer.md) | List what is on the layers matching a pattern: tracks and pours with their net, and drawn lines, areas and texts |
| [`query_board_footprint`](tools/query_board_footprint.md) | Look up footprint and padstack definitions by name: pads, drill, plating, the pad on each layer, and what uses them |
| [`get_board_rules`](tools/get_board_rules.md) | Read a board's design rules: defaults, net classes, per-net rules, differential pairs, match groups and net properties |
| [`get_board_stackup`](tools/get_board_stackup.md) | Get a board's physical layers from top to bottom: types, thickness, materials and dielectric properties |
| [`query_board_distance`](tools/query_board_distance.md) | Measure between two points, pins, components, nets or the board outline: centre to centre, copper gap on each layer, hole and body gaps, and routed length |
| [`run_drc`](tools/run_drc.md) | Check the copper for opens, shorts, dangling tracks and vias, copper off the board, overlapping holes and isolated pours |
| [`render_board`](tools/render_board.md) | Render a board, or the area around the parts and nets you name, as a PNG image |

## Schematic Authoring

To get the most out of this MCP, follow the recommended [Net Naming Conventions](net-naming-conventions.md) when naming nets and marking DNS components in your schematics. Net names drive power/ground detection, circuit traversal stop behavior, and `search_nets` pattern matching.

## Password-protected OrCAD designs

A `.DSN` saved with a password opens with a password the server reads from its environment. See [Password-protected OrCAD designs](password-protected-designs.md) for setup in each MCP client.

## Command Line

The binary's commands (`update`, `uninstall`, and every tool as a command) are documented in [cli.md](cli.md). `export_schematic`, a tool of the command line only, writes one build of a design as a versioned `.netlist.json` file, which is itself a design every tool reads.

## Observability

The server and its command line can emit OpenTelemetry traces, metrics, and logs for every tool call and command, so you can integrate your own OTel service. It is disabled by default and configured through standard `OTEL_*` environment variables, or `UNIVERSAL_NETLIST_OTEL_DIR` to keep it on disk. See [Observability (OpenTelemetry)](observability.md) for setup and the full list of emitted spans, metrics, and logs.

## Example Queries

Once configured, you can ask your AI agent questions like:

- "Find all designs in the current directory"
- "Which design variants does MyDesign.PrjPcb define?"
- "List the capacitors in the Production variant of MyDesign.PrjPcb"
- "List all the capacitors in MyDesign.PrjPcb"
- "List the op-amps in MyBoard.kicad_pro"
- "What nets contain 'USB' in their name?"
- "Show me the pin connections for U15"
- "Trace the circuit connected to the VIN pin of U3"
- "Find all components using the TPS62840 part number"

## Tool Documentation

See the [tools/](tools/) directory for detailed documentation on each tool's parameters and response format.

## Response Schemas

- [schemas/universal-netlist.md](schemas/universal-netlist.md) - Core netlist data model (JSON Schema)
- [schemas/universal-board.md](schemas/universal-board.md) - Board data model (JSON Schema)
- [schemas/shared-types.md](schemas/shared-types.md) - Shared response types (JSON Schema)

## Error Handling

All tools return an [`ErrorResult`](schemas/shared-types.md#errorresult) on failure:

```json
{
  "error": "Descriptive error message with suggestions"
}
```

Error messages include actionable guidance (e.g., "Use list_components to find available components").

## Behavioral Notes

Important behavioral documentation in [shared-types.md](schemas/shared-types.md):

- [Design Variants](schemas/shared-types.md#design-variants) - Selecting one assembly with `design_variant`, and the `alternate_part` flag
- [DNS Detection](schemas/shared-types.md#dns-detection) - How Do Not Stuff components are identified
- [How Cadence Records Do Not Install](cadence-dni.md) - The two mechanisms a Cadence design uses, and why one of them never reaches the exported netlist
- [Power/Ground Stop Nets](schemas/shared-types.md#powerground-stop-nets) - Nets that stop circuit traversal
- [Case Sensitivity](schemas/shared-types.md#case-sensitivity) - Which operations are case-sensitive
- [Notes Array](schemas/shared-types.md#notes-array) - Meaning of informational notes in responses
- [ComponentNote](schemas/shared-types.md#componentnote) - Notes about particular components, stated once per result with their refdes
