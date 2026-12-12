# Command Line

The `universal-netlist` binary is an MCP server: an MCP client runs it with no command and speaks to it over stdio. Run by hand with no command, it prints how to set that up instead of serving. Everything else it can do is a command, and every MCP tool is one too; see [Query tools](#query-tools). Two tools, [`export_schematic`](#export_schematic) and [`export_board`](#export_board), are offered by the command line only. Every command is accepted as a word (`universal-netlist update`) and as a flag (`universal-netlist --update`); the pages below use the word form.

```
Usage: universal-netlist [options] [command]

Options:
  -v, --version        Output the version number
  -h, --help           Display help for command

Commands:
  update|upgrade       Check for updates and install if available
  uninstall            Remove the binary and its PATH entries
  <tool> [design or board] --flag value ...
                       Run a tool and print its JSON result: any MCP tool, or
                       export_schematic or export_board (command line only)
```

## Query tools

```bash
universal-netlist <tool> [design or board] --flag value ...
universal-netlist <tool> --help
```

Every MCP tool is a command under its own name, for a shell or an agent without MCP: `list_schematics`, `search_nets`, `query_xnet_by_net` and the rest (`universal-netlist --help` lists them). [`export_schematic`](#export_schematic) and [`export_board`](#export_board) are tools of the command line only, and take their flags the same way. Each call is stateless and self-contained: it names the design, and prints one result.

The flags are the tool's arguments, built from the same schema the MCP server registers, so the names, defaults and checks are the same:

| Argument kind  | Written as                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------- |
| text or number | `--net SPI_CLK` or `--net=SPI_CLK`. A value starting with a dash needs `=`: `--net=-12V`                   |
| boolean        | `--include_dns` alone is true; `--include_dns false` or `--include_dns=false`                              |
| list           | the flag repeated: `--skip_prefixes C --skip_prefixes L`                                                   |
| `schematic`    | `--schematic board.DSN`, or the first argument: `universal-netlist search_nets board.DSN --pattern '^V'`   |
| `board`        | `--board board.brd`, or the first argument: `universal-netlist query_board_net board.brd --pattern '^VCC'` |

The result is the tool's JSON on stdout: indented on a terminal, one compact line otherwise.

| Exit | Meaning                                                                                                                                                                                                                                             |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | The result answers the query                                                                                                                                                                                                                        |
| 1    | The result is an error: `error` is its only field. A record that answers the query and carries its own `error` beside its data, such as a part with a duplicated reference designator, exits 0                                                      |
| 2    | A usage error: an unknown, repeated or missing flag, an empty value of a required flag, or a value of the wrong kind, such as a fraction where a whole number is due. The message and the tool's usage line go to stderr, and the tool does not run |

`--help` (or `-h`) anywhere after the tool's name prints its description and every flag instead. A first word that is neither a command nor a tool, a word that starts with a dash included, exits 2 with the list of tools; it never starts the server, which starts only when the binary is run with no arguments. Query commands never update the binary.

Each call is a new process, so its parse ends with it. `--cache` (a flag of every tool that reads a schematic, given once and with no value), `UNIVERSAL_NETLIST_CACHE=1` or `UNIVERSAL_NETLIST_CACHE_DIR=<dir>` keep schematic parses on disk between calls; see [Parse cache](parse-cache.md#command-line-on-disk). The settings the server reads from the environment (`KICAD_CLI_PATH`, `KICAD_CLI_TIMEOUT`, the OrCAD password variables) apply here too.

The rules are golden decision tables: [flag parsing](decision-tables/query-cli/flag.rules.md), [the positional design](decision-tables/query-cli/positional.rules.md) and [exit codes](decision-tables/query-cli/exit.rules.md).

## export_schematic

```bash
universal-netlist export_schematic <design> [--output <path>] [--design_variant <name>]
universal-netlist export_schematic --help
```

Writes one build of a design as a `.netlist.json` file in the [Universal Netlist schema](schemas/universal-netlist.md), for a program that post-processes the whole netlist: a script, a diff between revisions or builds, another tool. To answer a question about a design, use the query tools; they read the design directly and return only what was asked. `export_schematic` is a tool of the command line only: the MCP server does not offer it.

It is a tool like the query tools, so it parses its flags, prints its help and result, and exits by the same rules (see [Query tools](#query-tools)):

| Flag               | Meaning                                                                                                                                                                                                                                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--schematic`      | Any file the server reads: a Cadence `.DSN`, an Altium `.PrjPcb`, a KiCad `.kicad_pro`, or a Universal Netlist `.netlist.json` itself. May be the first argument instead                                                                                                                                   |
| `--output`         | Where to write. It must end in `.netlist.json`. Default: `<design name>.netlist.json` in the working directory                                                                                                                                                                                             |
| `--design_variant` | The build to export, by the rule every query applies: required when the design defines named variants, which are the only builds it records, and one of the names `list_schematics` reports. `<Default>` is refused on such a design. Optional for a design without variants, whose base build is exported |

Each part's `dns` flag is its Do Not Stuff state in the exported build, and the variant's substitutions replace the base part's fields. The file records the variant in `metadata.designVariant`; a base build records none. The document also carries `universalNetlistSchemaVersion` (currently `3`), a UTC generation time, a verified SHA-256 over `nets` and `components` together, and native or vendor provenance. Re-exporting a Universal Netlist preserves its origin and its variant.

The result names the design, the build written and the absolute path written:

```json
{
  "design": "/work/MyBoard.DSN",
  "design_variant": "Fab-A",
  "output": "/work/out/board.netlist.json"
}
```

A design is refused, with an error naming each case, when:

- one reference designator names several different parts, or one part draws a section more than once: a Universal Netlist keys parts by reference designator. `run_erc` lists them under `refdes.duplicate` and `refdes.section_repeated`.
- one pin is on two or more nets, or on a net and also drawn unconnected: a Universal Netlist gives each pin one net.
- the output path is a folder, in a folder that does not exist, or one it may not write.

The written file is itself a design: `list_schematics` finds it, and every tool reads it. It holds the netlist, not the pages, so the page tools do not read it and `run_erc` leaves out the `capture.*` rules, which read the markers Capture saves on a `.DSN` page. A file that records a variant lists that one name under `design_variants`, and queries of it name it with `design_variant`, as queries of its source do.

```bash
universal-netlist export_schematic MyBoard.kicad_pro                   # writes ./MyBoard.netlist.json
universal-netlist export_schematic MyBoard.DSN --design_variant Fab-A --output out/board.netlist.json
```

A design that does not load, or a missing or unknown variant, exits 1 with the reason in the result's `error`, and nothing is written. An unknown flag, a second path or an output path without `.netlist.json` exits 2. A password-protected OrCAD design reads its password from the environment; see [Password-protected OrCAD designs](password-protected-designs.md).

## export_board

```bash
universal-netlist export_board <board> [--output <path>]
universal-netlist export_board --help
```

Writes a board as a `.board.json` file in the [Universal Board schema](schemas/universal-board.md), for a program that post-processes the whole board: a script, a diff between revisions, a renderer, another tool. To answer a question about a board, use the board tools; they read the board directly and return only what was asked. `export_board` is a tool of the command line only: the MCP server does not offer it.

It takes its flags, prints its help and result, and exits as [`export_schematic`](#export_schematic) does:

| Flag       | Meaning                                                                                                                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--board`  | Any board file the server reads: a Cadence Allegro `.brd`, an IPC-2581 `.xml`, an Altium `.PcbDoc`, a KiCad `.kicad_pcb`, an ODB++ job (its folder or its archive), or a Universal Board `.board.json` itself. May be the first argument instead |
| `--output` | Where to write. It must end in `.board.json`. Default: `<board name>.board.json` in the working directory. A file already there is overwritten                                                                                                   |

The document holds the layers, nets, components, footprints, padstacks, copper, drawings and rules, with lengths in micrometres and the board seen from the top. Its `metadata` carries a UTC generation time, a verified SHA-256 over the content, the origin (the source tool, file type and format version), and `notes`: what the source file holds that the document does not state. Re-exporting a Universal Board preserves its origin and its notes.

The result names the board read and the absolute path written:

```json
{ "board": "/work/MyBoard.brd", "output": "/work/MyBoard.board.json" }
```

The written file is itself a board: `list_boards` finds it, with the format `Universal Board`, and every board tool reads it and gives the answers it gives for the source file. A file is checked when it is read, against its schema version and the [validation rules](schemas/universal-board.md#validation-on-load) of the schema; one that fails is refused with an error that names the defect.

```bash
universal-netlist export_board MyBoard.brd                          # writes ./MyBoard.board.json
universal-netlist export_board MyBoard.kicad_pcb --output out/board.board.json
```

A board that does not load exits 1 with the reason in the result's `error`, and nothing is written. An unknown flag, a second path or an output path without `.board.json` exits 2.

## update

```bash
universal-netlist update    # upgrade works too
```

Checks GitHub for a newer release and replaces the binary in place. The server also checks on startup. A binary installed by a package manager (Homebrew, a distro package) is managed by that manager, and this command says so instead of touching the file. A copy running under Node.js or Bun, as an npm install does, reports whether a newer release exists and updates with `npm update -g @intelligentelectron/universal-netlist`.

## uninstall

```bash
universal-netlist uninstall
```

Removes the binary, its update backups, and the PATH entries `install.sh` added to the shell profile. In the installer's `universal-netlist/bin/` layout it also removes the `.mcpb` file and any `telemetry.jsonl` an earlier version left beside `bin/`, then `bin/` and the install directory once each is empty; a binary anywhere else, such as `/usr/local/bin`, takes nothing else with it. What it cannot remove, such as the running `.exe` on Windows, it lists for removal by hand, and the Windows user PATH entry `install.ps1` added stays. A package-managed install is removed by its package manager, and a copy running under Node.js or Bun points at `npm uninstall -g @intelligentelectron/universal-netlist`; either way the command says so.

## Telemetry

Every command can report to [OpenTelemetry](observability.md#commands) when the environment asks for it, and to nothing otherwise. `export-telemetry`, which zipped a local usage log, is gone along with that log; set [`UNIVERSAL_NETLIST_OTEL_DIR`](observability.md#files) to keep telemetry on disk.
