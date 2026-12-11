# list_schematics

List all design projects in a directory.

## Description

Discovers Cadence, Altium, KiCad, and Universal Netlist design files by scanning the specified directory recursively. Returns the best available path for each design. Use this tool first to find available projects before querying them.

Each design lists its `design_variants`, which are its builds: every native variant the design records, or `<Default>` alone for a design that records none, which is that design with every part's own Do Not Stuff state. A design that records variants has only those to build: no vendor's file marks the bare design as an assembly, and across the designs read for this the variants carry the parts left off the board while the bare design has everything fitted. Altium names come from the `ProjectVariantN` sections of the `.PrjPcb`, Cadence names from the CIS BOM variant store in the `.DSN`, and KiCad names from the instance variant blocks across the schematic hierarchy. A native entry carries `fabrication` where the vendor marks the variant as a build assembly: Altium records it per variant as `AllowFabrication`, and every Cadence CIS BOM variant is one by definition. KiCad has no such flag, so its entries omit it. Listing reads the design's own file without parsing connectivity; a design whose variants cannot be read reports `<Default>` alone and carries the reason in `error`.

A design whose own file shows that it cannot be read is listed with `unsupported: true`, `<Default>` alone, and the reason in `error`. Every query on it returns that same error. Today this marks an OrCAD `.DSN` saved in an older Capture format (Library stream version below 3); its `error` names the version and asks for a re-save in a newer Capture. A password-protected `.DSN` keeps its version encrypted, so it is listed normally and judged when a query opens it.

A design with named variants requires `design_variant` on every query, one of the listed names; `<Default>` (alias `default`) is refused on it. Names match case-insensitively, and results echo the canonical spelling. A declared variant named `default` takes the plain alias; the literal `<Default>` always means the base build.

Every design reports one path to query. For Cadence, it is the `.DSN` schematic, read directly with component properties, connectivity, and CIS variant stuffing information. For Altium, `path` is the `.PrjPcb`. For KiCad, `path` is the `.kicad_pro` project (discovery keys off `.kicad_pro`, even when the directory name differs from the project basename). For a Universal Netlist, `path` is the `.netlist.json` file itself. Other JSON files are ignored. A `.netlist.json` document must carry the supported `universalNetlistSchemaVersion`; one that is malformed, unsigned, unsupported, or structurally invalid is listed with an `error`. Directories named `node_modules` or starting with `.` are not searched. A subfolder that cannot be listed, for any reason, is skipped. The search walks folders for at most 30 seconds, as a search of a whole disk would take minutes; when it stops early, the answer lists what it found by then and `notes` says the search was cut. Name a narrower folder to search all of it.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `path` | string | No | Current working directory | Path to directory to search |
| `pattern` | string | No | `".*"` | Regex pattern to filter design names |
| `max_depth` | integer | No | Unlimited | Max directory recursion depth (0 = no recursion) |
| `max_results` | integer | No | 50 | Max `schematics` entries to return; a larger value counts as 100 |
| `offset` | integer | No | 0 | Index of the first `schematics` entry to return, from `next_offset` |

`schematics` is paged. When a page does not hold every entry, `notes` says which entries it holds, and `next_offset` is the offset of the next page while more remain.

## Response Schema

Returns the directory searched, the designs found in it, and notes about the search:

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "root": {
      "type": "string",
      "description": "Absolute directory the search ran in"
    },
    "schematics": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "name": {
            "type": "string",
            "description": "Design project name"
          },
          "path": {
            "type": "string",
            "description": "Best available path to query this design"
          },
          "design_variants": {
            "type": "array",
            "description": "The builds the design has: every native design variant it records, or <Default> alone when it records none",
            "items": {
              "type": "object",
              "properties": {
                "name": {
                  "type": "string",
                  "description": "Variant name, in the design's own spelling; <Default> is the one build of a design that records no variant"
                },
                "is_default": {
                  "type": "boolean",
                  "description": "Present and true on the <Default> entry only, which appears only when the design records no variant"
                },
                "fabrication": {
                  "type": "boolean",
                  "description": "Whether the vendor marks the variant as a build assembly (Altium AllowFabrication; always true for Cadence CIS BOM variants; omitted for KiCad)"
                }
              },
              "required": ["name"]
            }
          },
          "unsupported": {
            "type": "boolean",
            "description": "Present and true when the design's own file shows it cannot be read; error says why, and every query returns that error"
          },
          "error": {
            "type": "string",
            "description": "Error message if design has issues"
          }
        },
        "required": ["name", "path", "design_variants"]
      }
    },
    "notes": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Present when no directory was named, or when the result is one page of a longer list"
    }
  },
  "required": ["root", "schematics"]
}
```

`root` is reported on every result so the caller can confirm which directory was searched: an omitted or blank `path` searches the server's working directory, which is not necessarily the caller's. A misspelled argument name, such as `search_path`, is refused with an error naming it.

## Example

**Listing design projects in a directory:**

Call:
```json
{
  "tool": "list_schematics",
  "arguments": {
    "path": "."
  }
}
```

Response:
```json
{
  "root": "/home/user/designs",
  "schematics": [
    {
      "name": "PowerBoard",
      "path": "PowerBoard/PowerBoard.PrjPcb",
      "design_variants": [
        { "name": "Production", "fabrication": true },
        { "name": "EVT-DNP", "fabrication": false }
      ]
    },
    {
      "name": "MainBoard",
      "path": "MainBoard/schematic.DSN",
      "design_variants": [
        { "name": "Standard", "fabrication": true }
      ]
    },
    {
      "name": "AudioModule",
      "path": "AudioModule/design.DSN",
      "design_variants": [
        { "name": "<Default>", "is_default": true }
      ]
    },
    {
      "name": "SensorHub",
      "path": "SensorHub/SensorHub.kicad_pro",
      "design_variants": [
        { "name": "LowPower" }
      ]
    }
  ]
}
```

`PowerBoard`, `MainBoard`, and `SensorHub` each record named variants, which are their only builds, so every query on them takes `design_variant` as one of the listed names and `<Default>` is refused. `AudioModule` records none, lists `<Default>` alone, and needs no selector.

**Error (invalid regex):**
```json
{
  "error": "Invalid regex pattern '[invalid'"
}
```

## Notes

- `path` is always the recommended path to pass to other tools
- Skip a design marked `unsupported: true`: every query on it returns its `error`, for example `OrCAD design saved in an older Capture format (Library stream version 2.0), which universal-netlist cannot read; it reads version 3 and later. Open the design in a newer OrCAD Capture and save it, then read it again.`
- Generating a netlist is not a step towards querying a Cadence design. Every tool reads the `.DSN` directly, on every platform
- Read `design_variants` before querying a design. A design that lists a native variant requires `design_variant` on every query, one of the listed names; `<Default>` is refused on it. A query that omits it returns an error such as `Design 'BSPD_002.PrjPcb' defines design variants ['BSPD-DNP']. Pass design_variant as one of those names; they are the only builds it records. list_schematics reports them under design_variants.`
- `fabrication` is present on native entries where the vendor records a build flag: Altium's `AllowFabrication` per variant, and `true` on every Cadence CIS BOM variant. KiCad entries carry no such flag
- For KiCad designs, `path` is the `.kicad_pro`. The committed `.net` export is used when present, otherwise the schematics are read directly, and `kicad-cli` runs only if that fails; a named variant is then applied from KiCad 10's per-instance variant blocks (`dnp` and field overrides) in the schematic, so no manual export step is needed
- For Universal Netlist designs, `name` is the file basename without `.netlist.json`
- The `pattern` parameter filters on the design `name`, not the full path
