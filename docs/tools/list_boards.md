# list_boards

List the PCB board files in a directory.

## Description

Finds the board files under a directory, as [`list_designs`](list_designs.md) finds schematic designs, and returns one path for each. That path is what every board tool takes in its `board` argument.

A file is recognised by its content as well as its extension, because `.brd` is also used by Eagle (as XML and as a binary format) and by KiCad before 4.0, `.xml` is used by everything, and Altium also saves a `.PcbDoc` as text:

| Extension | Content | Listed as |
|-----------|---------|-----------|
| `.brd` (any case) | An Allegro magic word: a 32-bit little-endian word whose top byte is 0 and whose generation byte is `0x01` to `0x16` | `Cadence Allegro` |
| `.xml` (any case) | An `<IPC-2581` root element in the first 4096 bytes | `IPC-2581` |
| `.pcbdoc` (any case) | A compound file that holds the board's `Board6/Data` stream | `Altium Designer` |
| `.kicad_pcb` (any case) | The word `kicad_pcb` after the opening bracket | `KiCad` |
| `.board.json` (any case) | A JSON object whose first key is `universalBoardSchemaVersion` | `Universal Board` |
| anything else | | not listed |

The rule is the golden table [`board-recognition`](../decision-tables/board-recognition/recognition.rules.md). Directories named `node_modules` or starting with `.` are not searched.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `path` | string | No | Current working directory | Path to directory to search |
| `pattern` | string | No | `".*"` | Regex pattern to filter board names |
| `max_depth` | integer | No | Unlimited | Max directory recursion depth (0 = no recursion) |
| `max_results` | integer | No | 50 | Max `boards` entries to return |
| `offset` | integer | No | 0 | Index of the first `boards` entry to return |

`boards` is paged: it holds at most `max_results` entries from `offset`. When a page comes back full, ask for the next one with `offset` raised by `max_results`.

## Response Schema

```typescript
interface ListBoardsResult {
  root: string;            // absolute directory the search ran in
  boards: Array<{
    name: string;          // the file name without its extension (`.board.json` is one extension)
    path: string;          // absolute path, to pass as `board`
    format: "Cadence Allegro" | "IPC-2581" | "Altium Designer" | "KiCad" | "Universal Board";
    design?: string;       // the project file that lists the board, when one does
  }>;
}
```

`design` is set on no board today: the search reads board files only, so an Altium `.PcbDoc` is listed without the `.PrjPcb` that names it.

## Example

**Request:**

```json
{
  "name": "list_boards",
  "arguments": { "path": "/designs/carrier" }
}
```

**Response:**

```json
{
  "root": "/designs/carrier",
  "boards": [
    {
      "name": "reComputer J401_V1.0",
      "path": "/designs/carrier/Layout/reComputer J401_V1.0.brd",
      "format": "Cadence Allegro"
    }
  ]
}
```

**Error (directory not found):**

```json
{
  "error": "Failed to search '/no/such/dir': ENOENT: no such file or directory, scandir '/no/such/dir'"
}
```
