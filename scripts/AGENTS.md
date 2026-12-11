# Scripts

Developer and agent utility scripts for the universal-netlist project.

Run them with `npm run script -- scripts/<name>.ts`, or `node --import tsx
scripts/<name>.ts` directly. Both use tsx as a loader. Avoid the `npx tsx` CLI:
it opens an IPC socket under `$TMPDIR`, which a sandboxed shell refuses with
`EPERM ... .pipe`, and the script never starts. The commands below are written
in the loader form for that reason.

`gen-golden.ts` also has its own alias, `npm run golden`.

## gen-golden.ts

Generate golden JSON fixtures from parsed design files. Golden files are the reference output that integration tests compare against.

```bash
node --import tsx scripts/gen-golden.ts <format> <name> <path>
node --import tsx scripts/gen-golden.ts --all
```

- `format`: `cadence` or `altium`
- `name`: output file name (without the `.netlist.json` suffix)
- `path`: path to the design file (.DSN, .PrjPcb, or pstxnet.dat)
- `--all`: regenerate all golden files from discovered fixtures. A fixture the parsers refuse, listed in `UNSUPPORTED_FIXTURES` in `test/utils.ts`, is skipped: it has no golden, and the golden test checks its refusal instead. A design with a pin on several nets (`labcomm-projecton`, `scr-236`) is skipped too, in both modes: a Universal Netlist gives each pin one net, so no golden can hold it, and `src/cli/export-design.test.ts` checks that `export_schematic` refuses it

A golden is only rewritten when its content actually moved. The tests compare
structurally, so a parser that merely reorders the keys it writes would
otherwise rewrite every file and bury the one design that changed.

Example:

```bash
node --import tsx scripts/gen-golden.ts cadence BEAGLEBONEBLK_C3 "test/fixtures/cadence/BeagleBone-Black/ALLEGRO/BEAGLEBONEBLK_C3.DSN"
```

Output is saved to `test/golden/<format>/<name>.netlist.json`. Every golden is a
versioned Universal Netlist document, not an arbitrary JSON file.

Golden generation uses the retained DAT parser as an independent reference when an export exists alongside a `.DSN`. To generate that reference directly, pass `pstxnet.dat`. This is a developer-only path: MCP discovery and queries accept the `.DSN` schematic and do not expose DAT parsing.

## gen-skill.ts

Writes the agent skill for the query command line,
`plugins/universal-netlist/skills/universal-netlist/SKILL.md`, from the tool registry.

```bash
npm run gen:skill
```

`src/cli/skill.test.ts` fails while the committed skill differs from this output, so run it
after changing a tool's description, arguments or the server's conventions.

## third-party-licenses.ts

Writes `THIRD_PARTY_LICENSES`, the licence texts of every production npm dependency, from
`package-lock.json` and the licence files in `node_modules`. The release ships it beside the
binaries.

```bash
npm run gen:licenses
```

`test/third-party-licenses.test.ts` fails while the committed file differs from this output,
so run it after changing a dependency.

## dsn-vs-dat-coverage.ts

Compare DSN parser output against DAT netlist exports for every Cadence design under a directory (default: the working directory) that has both a `.DSN` and exported `.dat` files. Prints the report and writes it as markdown to `dsn-vs-dat-coverage-<timestamp>.md` in the working directory.

```bash
node --import tsx scripts/dsn-vs-dat-coverage.ts                   # Designs under the working directory
node --import tsx scripts/dsn-vs-dat-coverage.ts <path> --verbose  # Per-design field mismatch breakdowns
```

The `.dat` files are the reference the `.DSN` parser is measured against; a design without them is skipped. The analysis and report formatting live in `scripts/lib/dsn-vs-dat-coverage.ts`, shared with `dsn-coverage-report.ts`.

## dsn-coverage-report.ts

Compare DSN direct parser output against DAT golden files for all Cadence fixtures. Reports net and component coverage with categorized gap analysis.

```bash
node --import tsx scripts/dsn-coverage-report.ts                    # All fixtures, summary table
node --import tsx scripts/dsn-coverage-report.ts BEAGLEBONEBLK_C3   # Single fixture, verbose breakdown
```

Summary mode prints a table with net/component coverage, per-net connectivity agreement, and field-level parity (Value, PinNum, PinName, MPN) for each fixture. The MPN column shows `hasDsn/total` since DSN extracts real part numbers while DAT golden uses composite format, so exact match is not meaningful.

The `Nets` and `Comps` columns match on names, so a net that survives with the wrong pins on it still scores as covered. The `Conn` column is the one that catches that: for every net present in both netlists it compares the actual `{refdes.pin}` set, which is what a wrong-connectivity bug moves. A design reading `Nets 100%` / `Conn 82.7%` has every expected net present and pins on the wrong ones.

Single-fixture (verbose) mode adds the differing nets with their reference-only and dsn-only pins, field mismatch examples, missing nets grouped by category (auto-generated, named, no-connect, bus-range), and extra nets.

Aggregate stats at the bottom show totals across all fixtures.

## dsn-gap-analysis.ts

Deep-dive into gaps between DSN parser output and a DAT golden file for a single fixture. Categorizes every missing and extra net, maps extra nets to their likely golden counterpart via refdes Jaccard similarity, identifies schematic-to-PCB net renames, and traces "stolen" refs (refdes that moved from a golden net to an extra DSN net).

```bash
node --import tsx scripts/dsn-gap-analysis.ts <golden-name>
```

- `golden-name`: name of the golden file (without the `.netlist.json` suffix), e.g. `BEAGLEBONEBLK_C3`

Run without arguments to see available golden files.

Report sections:

- **Refdes accuracy**: Per-net refdes match rate on common nets, with mismatch details
- **Missing nets**: Nets in golden but not in DSN, grouped by category
- **Extra net mapping**: Each extra DSN net mapped to its likely golden counterpart
- **Schematic vs PCB renames**: Extra named nets that are schematic-side aliases for golden PCB net names
- **Stolen refs**: Golden nets missing a refdes, showing which extra DSN net captured it
- **Summary**: Coverage percentage with missing/extra breakdowns by category

## dsn-definition-check.ts

Check every `.DSN` under a directory (default: the working directory) against its own part definitions. A placed part names its package, its library, its view and its section; the Cache holds the package and view it means. The check walks those links directly and compares each pin's number, Pin Ignore flag and name with what the parser resolves.

```bash
node --import tsx scripts/dsn-definition-check.ts test/fixtures/cadence
node --import tsx scripts/dsn-definition-check.ts <path>
```

Prints each design that differs with its first five differences, the totals, and how many placed parts fall in each cell of the decision tables `section-pin-map` and `part-definition`. Exits 1 when any pin differs. It needs no export, so it runs on every design; `dsn-vs-dat-coverage.ts` is the check against Capture's exports.

The cells it lists are the ones real files reach. A cell of those two tables is `decided` when every part in it resolves to the file's own records, and stays a `draft` while no real part reaches it. The check lives in `scripts/lib/dsn-definition-check.ts`, and `test/integration/cadence-definitions.test.ts` runs it on every fixture.

## verify-pin-numbers.ts

Compare DSN parser pin numbers against DAT golden files for all Cadence fixtures. Reports per-fixture pin number match rate and shows mismatch examples.

```bash
node --import tsx scripts/verify-pin-numbers.ts
```

Useful for validating Package stream pin map resolution. Fixtures without Package streams use sequential pin numbering (1, 2, 3...) which may not match DAT golden when physical pin numbers differ.

## dsn-inspect.ts

Single tool for inspecting all internal DSN binary structures. Covers OLE container, hierarchy stream, page-level data (wires, pins, net tables, symbols), and wire connectivity tracing.

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> <command> [args...]
```

### Page-level commands

#### summary

Wire and pin statistics, page list, coordinate match rates.

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> summary
```

#### component \<REFDES\>

All pins for a component with T0x10 index, coordinates, netId, coordinate-resolved net name, and final resolved net name. Shows disagreements between coordinate and netId resolution.

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> component U11
```

#### net \<NET_NAME\>

All pins and wires on a named net. Shows which components connect and the wire segments.

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> net HDMI_1V8
```

#### netid \<ID\>

Trace a T0x10 netId (Cadence database net object ID) across all pages. Shows all pins sharing that ID and how the net name is resolved.

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> netid 21667305
```

#### unnamed

List all unnamed wire groups (wires without an alias or net table entry), grouped by wire ID. Shows which pins connect at wire endpoints.

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> unnamed
```

#### nettable [filter]

Per-page net table entries with wire counts. Optional filter matches net names (case-insensitive substring).

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> nettable          # All entries
node --import tsx scripts/dsn-inspect.ts <dsn-file> nettable I2C       # Filter by name
```

#### symbols [page]

Ports, globals, and off-page connectors with full detail: coordinates, dbId, pairingId, bounding box. Optional page filter (substring match).

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> symbols            # All pages
node --import tsx scripts/dsn-inspect.ts <dsn-file> symbols P10         # Filter by page
```

#### wire \<page\> \<name-regex\>

Search wires by name pattern on a specific page (or all pages with empty string). Matches case-insensitively against all aliases and net table entries. Shows segmentId, wireId, coordinates, aliases, and table name.

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> wire P10 HDMI
node --import tsx scripts/dsn-inspect.ts <dsn-file> wire "" OSC         # Search all pages
```

#### wiretrace \<page\> \<x\> \<y\>

Trace wire connectivity from a coordinate using union-find. Shows all wire segments in the connected group, their names, and all coordinates in the group.

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> wiretrace P03 400 410
```

#### conflicts

Compare wire aliases against net table entries for all pages. Reports conflicts (alias != table name for the same wire), alias-only wires, and table-only entries (net table entry with no matching wire).

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> conflicts
```

### OLE-level commands

These commands do not parse page data (faster execution).

#### hierarchy

Hierarchy stream net names with hierarchy node IDs. Shows canonical net list used for cross-page name resolution.

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> hierarchy
```

#### streams

List all CFBF streams and directories in the OLE container with sizes.

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> streams
```

#### stream \<path\> [offset] [length]

Hex dump of a specific OLE stream with ASCII sidebar and string extraction. Defaults to first 500 bytes.

```bash
node --import tsx scripts/dsn-inspect.ts <dsn-file> stream "Views/BeagleBoneBlack/Hierarchy/Hierarchy"
node --import tsx scripts/dsn-inspect.ts <dsn-file> stream Cache 1000 256
```

## board-inspect.ts

The raw records of a board file, for work on a board reader: the block types, block words and attachments of an Allegro `.brd`, and the streams, records and embedded files of an Altium `.PcbDoc`. It is a developer script only. No MCP tool and no CLI command returns raw format records (see the root `AGENTS.md`).

```bash
node --import tsx scripts/board-inspect.ts <board>                      # block types or streams, and embedded files
node --import tsx scripts/board-inspect.ts <board> --type 0x1B          # .brd: the keys of one block type
node --import tsx scripts/board-inspect.ts <board> --key 0x13d52        # .brd: one block's words, and what points at it
node --import tsx scripts/board-inspect.ts <board> --type Rules6        # .PcbDoc: one stream's records
node --import tsx scripts/board-inspect.ts <board> --key Pads6#167      # .PcbDoc: one record
node --import tsx scripts/board-inspect.ts <board> --attachment Models/3
```

The logic is in `scripts/lib/board-inspect.ts` (Allegro) and `scripts/lib/pcbdoc-inspect.ts` (Altium).

## board-drc-vs-kicad.ts

The evidence for `run_drc` on KiCad boards: the count of each check beside the count of the
KiCad rule-check findings that state the same fact, and the islands of each net beside KiCad's
missing connections. With a check named, it prints that check's findings from both sides. The
file's header gives the `kicad-cli` command that writes the report it reads.

```bash
node --import tsx scripts/board-drc-vs-kicad.ts <board.kicad_pcb> <report.json> [check]
```

Run it after a change to `src/boards/connectivity.ts`, `src/service/tools/board-drc.ts` or the
KiCad board reader's copper, and account for every count that differs (`docs/tools/run_drc.md`).

## board-distance-vs-kicad-drc.ts, board-distance-vs-kicad-lengths.ts

The evidence for `query_board_distance` on KiCad boards. The first compares the tool's gaps
with the "actual" value of each clearance, edge clearance and hole clearance finding of a
KiCad rule-check report; the second compares its routed length with KiCad's net lengths on
two-pin nets. Each file's header gives the `kicad-cli` command that writes the report it reads.

```bash
node --import tsx scripts/board-distance-vs-kicad-drc.ts <board.kicad_pcb> <report.json> [all]
node --import tsx scripts/board-distance-vs-kicad-lengths.ts <board.kicad_pcb> <lengths.json> [all]
```

Run them after a change to `src/boards/shapes.ts`, `src/boards/connectivity.ts` or the KiCad
board reader's copper, and account for every finding that is not `equal`.
