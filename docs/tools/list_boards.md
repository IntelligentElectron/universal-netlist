# list_boards

List the PCB boards in a directory.

## Description

Finds the board files under a directory, as [`list_schematics`](list_schematics.md) finds schematic designs, and returns one path for each. That path is what every board tool takes in its `board` argument.

A file is recognised by its content as well as its extension, because `.brd` is also used by Eagle (as XML and as a binary format) and by KiCad before 4.0, `.xml` is used by everything, and Altium also saves a `.PcbDoc` as text:

| Extension                                    | Content                                                                                                              | Listed as         |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `.brd` (any case)                            | An Allegro magic word: a 32-bit little-endian word whose top byte is 0 and whose generation byte is `0x01` to `0x16` | `Cadence Allegro` |
| `.xml` (any case)                            | An `<IPC-2581` root element in the first 4096 bytes                                                                  | `IPC-2581`        |
| `.pcbdoc` (any case)                         | A compound file that holds the board's `Board6/Data` stream                                                          | `Altium Designer` |
| `.kicad_pcb` (any case)                      | The word `kicad_pcb` after the opening bracket                                                                       | `KiCad`           |
| `.board.json` (any case)                     | A JSON object whose first key is `universalBoardSchemaVersion`                                                       | `Universal Board` |
| `.zip`, `.tgz`, `.tar.gz`, `.tar` (any case) | An archive that holds a file `matrix/matrix`, at its top or inside its folders                                       | `ODB++`           |
| a folder                                     | It holds `matrix/matrix`                                                                                             | `ODB++`           |
| anything else                                |                                                                                                                      | not listed        |

A symbolic link to a board file is listed as the file, under the link's path. A link to a folder is not followed, so a search over a tree whose links lead back up it always ends.

An ODB++ job is a tree of files, published as a folder or as an archive of one. Each is listed once, by its own path: a job kept as a folder, a `.zip` and a `.tgz` side by side is three boards, since each is a path a board tool takes. A job's folder is one board, and the folders inside it are not searched. A file of the job stored compressed (`.Z`) counts as the file.

Telling whether an archive holds a job costs a read of it. A `.tgz` or `.tar` names its files in order, so its first bytes usually settle it: of 31 real `.tgz` archives of a job, 28 were known from their first 64 KiB and the other 3 from their first 1 MiB. An archive whose first fifty files are under none of a job's folders (`matrix`, `steps`, `misc`, `fonts`, `symbols`) is taken for something else, so a job packed after fifty other files is not listed; a board tool still reads it when its path is passed. An archive still unsettled after 1 MiB is read whole. A `.zip` lists its files at its end, so only its end is read: its last 64 KiB, and for a longer list of files as much of the end as the list takes. The files inside a zip are never read, so a large zip of anything else costs the same few kilobytes as a small one: 863 real zip archives of 536 MB in all were each settled this way.

The rule is the golden table [`board-recognition`](../decision-tables/board-recognition/recognition.rules.md). Directories named `node_modules` or starting with `.` are not searched. A subfolder that cannot be listed, for any reason, is skipped. The search walks folders for at most 30 seconds, as a search of a whole disk would take minutes; when it stops early, the answer lists what it found by then and `notes` says the search was cut. Name a narrower folder to search all of it.

## Input Parameters

| Parameter     | Type    | Required | Default                   | Description                                                    |
| ------------- | ------- | -------- | ------------------------- | -------------------------------------------------------------- |
| `path`        | string  | No       | Current working directory | Path to directory to search                                    |
| `pattern`     | string  | No       | `".*"`                    | Regex pattern to filter board names                            |
| `max_depth`   | integer | No       | Unlimited                 | Max directory recursion depth (0 = no recursion)               |
| `max_results` | integer | No       | 50                        | Max `boards` entries to return; a larger value counts as 100                                 |
| `offset`      | integer | No       | 0                         | Index of the first `boards` entry to return, from `nextOffset` |

`boards` is paged. When a page does not hold every entry, `notes` says which entries it holds, and `nextOffset` is the offset of the next page while more remain.

## Response Schema

```typescript
interface ListBoardsResult {
  root: string; // absolute directory the search ran in
  boards: Array<{
    name: string; // the file name without its extension (`.board.json` and `.tar.gz` are each one), or a job folder's name
    path: string; // absolute path, to pass as `board`
    format:
      "Cadence Allegro" | "IPC-2581" | "Altium Designer" | "KiCad" | "ODB++" | "Universal Board";
  }>;
  notes?: string[]; // which entries the page holds, when it does not hold them all
  nextOffset?: number; // the offset of the next page, while more remain
}
```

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
  "error": "Folder not found: '/no/such/dir'."
}
```
