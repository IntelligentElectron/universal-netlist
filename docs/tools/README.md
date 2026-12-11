# Tools

A tool's name says what it does. `list_` tools list everything of a kind, `search_` tools find names by a pattern, `query_` tools give the detail of what you name, and `get_` tools give a view of the whole file. Schematic tools take the schematic design in `schematic` and board tools the board in `board`.

| Tool | Description |
|------|-------------|
| [`list_schematics`](list_schematics.md) | List all design projects in a directory |
| [`list_components`](list_components.md) | List components of a specific type in a design |
| [`list_nets`](list_nets.md) | List all net names in a design |
| [`search_nets`](search_nets.md) | Search for nets matching a regex pattern |
| [`search_components_by_refdes`](search_components_by_refdes.md) | Search for components by reference designator pattern |
| [`search_components_by_mpn`](search_components_by_mpn.md) | Search for components by Manufacturer Part Number (MPN) pattern |
| [`search_components_by_description`](search_components_by_description.md) | Search for components by description pattern |
| [`query_component`](query_component.md) | Get full component details including all pin connections |
| [`query_xnet_by_net`](query_xnet_by_net.md) | Get full XNET (Extended Net) connectivity for a net |
| [`query_xnet_by_pin`](query_xnet_by_pin.md) | Get full XNET connectivity starting from a component pin |
| [`run_erc`](run_erc.md) | Run electrical rule checks (ERC) on the netlist |
| [`list_pages`](list_pages.md) | List the schematic pages of a Cadence, KiCad or Altium design |
| [`query_page`](query_page.md) | Read one schematic page as drawn: parts, wires, labels and connectors with their nets |
| [`search_notes`](search_notes.md) | Search the text notes on every page of a Cadence, KiCad or Altium design |
| [`render_page`](render_page.md) | Render a schematic page, or one part or net on it, as a PNG image |
| [`list_boards`](list_boards.md) | Find the Cadence Allegro `.brd`, IPC-2581 `.xml`, Altium `.PcbDoc`, KiCad `.kicad_pcb` and Universal Board `.board.json` board files and the ODB++ jobs (folders and archives) in a directory, recognised by their content |
| [`get_board_overview`](get_board_overview.md) | Get an overview of a board: where the file comes from, its size, component and net counts, layers and outline |
| [`list_board_components`](list_board_components.md) | List the components a board places, narrowed by refdes pattern, side and area, with their placement, pad count and pad bounds |
| [`query_board_component`](query_board_component.md) | Look up one component by exact refdes: footprint, position, properties, the nets on its pins and its pads |
| [`query_board_net`](query_board_net.md) | Look up nets by pattern: pins, copper per layer (track lengths and widths, pour areas), vias, and the copper itself |
| [`query_board_layer`](query_board_layer.md) | List what is on the layers matching a pattern: tracks and pours with their net, and drawn lines, areas and texts |
| [`query_board_footprint`](query_board_footprint.md) | Look up footprint and padstack definitions by name: pads, drill, plating, the pad on each layer, and what uses them |
| [`get_board_rules`](get_board_rules.md) | Read a board's design rules: defaults, net classes, per-net rules, differential pairs, match groups and net properties |
| [`get_board_stackup`](get_board_stackup.md) | Get a board's physical layers from top to bottom: types, thickness, materials and dielectric properties |
| [`query_board_distance`](query_board_distance.md) | Measure between two points, pins, components, nets or the board outline: centre to centre, copper gap on each layer, hole and body gaps, and routed length |
| [`run_drc`](run_drc.md) | Check the copper for opens, shorts, dangling tracks and vias, copper off the board, overlapping holes and isolated pours |
| [`render_board`](render_board.md) | Render a board, or the area around the parts and nets you name, as a PNG image |
