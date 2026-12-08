# Tools

| Tool | Description |
|------|-------------|
| [`list_designs`](list_designs.md) | List all design projects in a directory |
| [`list_components`](list_components.md) | List components of a specific type in a design |
| [`list_nets`](list_nets.md) | List all net names in a design |
| [`search_nets`](search_nets.md) | Search for nets matching a regex pattern |
| [`search_components_by_refdes`](search_components_by_refdes.md) | Search for components by reference designator pattern |
| [`search_components_by_mpn`](search_components_by_mpn.md) | Search for components by Manufacturer Part Number (MPN) pattern |
| [`search_components_by_description`](search_components_by_description.md) | Search for components by description pattern |
| [`query_component`](query_component.md) | Get full component details including all pin connections |
| [`query_xnet_by_net_name`](query_xnet_by_net_name.md) | Get full XNET (Extended Net) connectivity for a net |
| [`query_xnet_by_pin_name`](query_xnet_by_pin_name.md) | Get full XNET connectivity starting from a component pin |
| [`run_erc`](run_erc.md) | Run electrical rule checks (ERC) on the netlist |
| [`list_pages`](list_pages.md) | List the schematic pages of a Cadence `.DSN` design |
| [`get_page`](get_page.md) | Read one schematic page as drawn: parts, wires, labels and connectors with their nets |
| [`search_notes`](search_notes.md) | Search the text notes on every page of a Cadence `.DSN` design |
| [`render_page`](render_page.md) | Render a schematic page, or one part or net on it, as a PNG image |
| [`list_boards`](list_boards.md) | Find the Cadence Allegro `.brd` and IPC-2581 `.xml` board files in a directory, recognised by their content |
| [`get_board_overview`](get_board_overview.md) | Get an overview of a board file: metadata, layer stackup, outline, component and net counts |
| [`query_board_component`](query_board_component.md) | Look up a single board component by exact refdes with placement, BOM, net, and pad data |
| [`query_board_net`](query_board_net.md) | Query board nets by name pattern for pin connections, routing per layer, and via info |
| [`get_board_layer`](get_board_layer.md) | List the lines, shapes and text drawn on the layers of an Allegro `.brd` (silkscreen, assembly, place bounds, keepouts, copper shapes) |
| [`query_board_footprint`](query_board_footprint.md) | Look up footprint and padstack definitions of an Allegro `.brd` by name: pins, drill, plating, pads, antipads and thermals per layer, masks |
| [`get_board_drc`](get_board_drc.md) | Report the DRC markers of an Allegro `.brd` by check, with the objects in conflict, and its DRC check settings |
| [`get_board_object`](get_board_object.md) | Inventory the raw records of an Allegro `.brd` or an Altium `.PcbDoc`, read any record by key and any attachment |
| [`get_board_constraints`](get_board_constraints.md) | Read the layout constraints stored in an Allegro `.brd` (rule sets, net classes, differential pairs and match groups), or the specifications of an IPC-2581 `.xml` |
| [`get_board_stackup`](get_board_stackup.md) | Get a board's layer stackup from top to bottom: layer types, thickness, materials and dielectric properties, from an Allegro `.brd` or an IPC-2581 `.xml` |
