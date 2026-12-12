# Migrating to 2.0

Universal Netlist 2.0 reads PCB layouts as well as schematics, and its tools and
arguments follow one naming rule: `list_` everything of a kind, `search_` names by
pattern, `query_` the detail of what you name, `get_` a whole-file view. Schematic tools
take their path in `schematic`, board tools in `board`.

This page is for two groups of users:

- **Universal Netlist 1.x users.** The standalone binary updates itself on startup, so a
  1.x install moves to 2.0 on its own. An agent picks up the new tool list when its MCP
  client restarts; scripts that call the command line need the renames below.
- **pcb-lens users.** pcb-lens is retired. Its board reading lives in Universal Netlist,
  with the tools listed [below](#pcb-lens-tools). Uninstall the pcb-lens plugin and MCP
  server, and point your agent at Universal Netlist.

On the command line, a 1.x or pcb-lens tool name, and a 1.x flag the tool still has
under a new name, is answered with a one-line message naming its 2.0 replacement.

## Renamed tools

| 1.x name | 2.0 name |
|----------|----------|
| `list_designs` | [`list_schematics`](tools/list_schematics.md) |
| `query_xnet_by_net_name` | [`query_xnet_by_net`](tools/query_xnet_by_net.md) |
| `query_xnet_by_pin_name` | [`query_xnet_by_pin`](tools/query_xnet_by_pin.md) |
| `get_page` | [`query_page`](tools/query_page.md) |
| `export_design` (command line only) | [`export_schematic`](cli.md#export_schematic) |

## Renamed arguments and flags

A command-line flag is the argument's name with `--` before it, so each row is both.

| Tool | 1.x argument | 2.0 argument |
|------|--------------|--------------|
| Every schematic tool | `design` | `schematic` |
| `query_xnet_by_net` | `net_name` | `net` |
| `query_xnet_by_pin` | `pin_name` | `pin` |
| `query_xnet_by_net`, `query_xnet_by_pin` | `skip_types` | `skip_prefixes` |
| `list_components` | `type` | `prefix` |

The path may still come first on the command line without a flag:
`universal-netlist search_nets board.DSN --pattern '^V'`.

## Removed

- `export_cadence_netlist`, the Windows-only export through a local Cadence install, is
  removed. Every tool reads a `.DSN` directly, on every platform.
- The library no longer exports `exportCadenceNetlist`, `detectCadenceVersions`,
  `getLatestCadence`, `resolveExportDir`, `relocateLockFile`, `restoreLockFile`, or the
  types `CadenceInstall` and `ExportNetlistResult`.

## Library

The methods of [`createNetlistService`](library.md) follow the tool names:

| 1.x method | 2.0 method |
|------------|------------|
| `listDesigns` | `listSchematics` |
| `queryXnetByNetName` | `queryXnetByNet` |
| `queryXnetByPinName` | `queryXnetByPin` |
| `getPage` | `queryPage` |

Every method and `call` take the 2.0 argument names above. The positional functions keep
their names.

## Behaviour changes

- A pin connected to nothing is on the net `NC` in every format, as Capture's netlist
  export does, and `list_nets` lists it. A design's own net named `NC` is that net.
- `query_page` pages a dense page: `max_results` items from `offset`, with `next_offset`
  and a note giving each list's true count. A page that fits comes whole.
- A search pattern that matches the only name a design has answers it; one that matches
  every one of several names is still refused, and the error says where the whole list is.
- On the command line, a first word that is neither a command nor a tool, a dash-word
  included, is refused with the list of tools instead of starting the server. The server
  starts only with no arguments.

## pcb-lens tools

Every pcb-lens tool took the board in `file`; every Universal Netlist board tool takes it
in `board`. Board files are found with [`list_boards`](tools/list_boards.md).

| pcb-lens tool | Universal Netlist |
|---------------|-------------------|
| `get_pcb_metadata` | [`get_board_overview`](tools/get_board_overview.md) for the size, counts, layers and outline; [`get_board_stackup`](tools/get_board_stackup.md) for the physical stackup |
| `get_pcb_component` | [`query_board_component`](tools/query_board_component.md); [`list_board_components`](tools/list_board_components.md) lists parts by pattern, side and area |
| `get_pcb_net` | [`query_board_net`](tools/query_board_net.md) |
| `get_pcb_layer` | [`query_board_layer`](tools/query_board_layer.md) |
| `get_pcb_footprint` | [`query_board_footprint`](tools/query_board_footprint.md) |
| `get_constraints` | [`get_board_rules`](tools/get_board_rules.md), from the board file itself; Constraint Manager `.dcf` and `.tcfx` files are not read |
| `get_pcb_drc` | Removed. [`run_drc`](tools/run_drc.md) runs its own copper checks (opens, shorts, dangling copper, copper off the board, overlapping holes, isolated pours); the markers Allegro's last DRC run saved in a board are not read |
| `get_pcb_object` | Removed: no tool returns raw format records |
| `export_cadence_ipc2581` | Removed: Allegro `.brd` boards are read directly, with no Cadence install |
| `export_cadence_constraints` | Removed: `get_board_rules` reads an Allegro board's rules directly |

Universal Netlist also reads Altium `.PcbDoc`, KiCad `.kicad_pcb`, ODB++ jobs and
Universal Board `.board.json` files, and adds [`query_board_distance`](tools/query_board_distance.md),
[`run_drc`](tools/run_drc.md) and [`render_board`](tools/render_board.md). Lengths are in
micrometres, as in pcb-lens.
