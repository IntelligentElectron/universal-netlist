# Schemas

Response types and data models used by the Universal Netlist MCP Server.

| Schema | Description |
|--------|-------------|
| [`universal-netlist.md`](universal-netlist.md) | Core netlist data model: components, pins, nets, and their connections. All EDA parsers convert to this unified representation. |
| [`universal-board.md`](universal-board.md) | Board data model: layers, placements, footprints, padstacks, copper, drawings and design rules. Its JSON Schema is [`universal-board.schema.json`](universal-board.schema.json). |
| [`changelog.md`](changelog.md) | Every version of the on-disk `*.netlist.json` and `*.board.json` schemas, what changed in it, and when. |
| [`shared-types.md`](shared-types.md) | Shared response types used across tools: component grouping, XNET traversal results, compact array behavior, DNS detection, and power/ground stop nets. |
