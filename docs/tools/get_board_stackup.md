# get_board_stackup

Get a board's layer stackup from top to bottom.

## Description

Returns every layer of the board's cross-section in order, top to bottom, in one shape for every board format: the layer's name and type, and, where the file states them, its thickness, material, dielectric constant, loss tangent and any other properties, plus the board's total thickness. Lengths are in microns, kept to 0.01 µm.

| Format | Source | Notes |
|--------|--------|-------|
| Allegro `.brd` | The cross-section in the binary database (Allegro 17.2 and later) | Allegro does not name dielectric and surface rows; they are named by their type and position (`SURFACE 1`, `DIELECTRIC 2`). Conductor and plane rows take the board's copper layer names, in order. A board whose cross-section is not decoded (Allegro 16.x), or whose copper rows do not match its copper layers one to one, lists its copper layers only, with no thickness. `totalThickness` is the sum of the layers. |
| IPC-2581 `.xml` | The `<Stackup>`, in document order | A layer's type comes from its `<Layer layerFunction>`, or from a `LAYER_TYPE` the file states. Its properties come from the `<Spec>` its `<SpecRef>` names (RevB, RevC) or from its own attributes (RevA). A `<StackupGroup>` named after a layer is a row of its own, as Zuken writes one group per conductor. `totalThickness` is the `<Stackup>`'s `overallThickness`. A file with no `<Stackup>` returns an empty `layers` list. |

`type` is one of `conductor`, `plane`, `dielectric`, `mask`, `paste`, `silkscreen`, `surface`, or the file's own word in lower case when none of those fits (`unknown` when the file states none).

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to an IPC-2581 XML file or an Allegro `.brd` file (Allegro 16.0 to 25.1) |

## Response Schema

```typescript
interface BoardStackupResult {
  fileName: string;
  allegroVersion?: string;        // .brd: the release that wrote it, e.g. "17.4"
  ipc2581Revision?: string;       // .xml: "A", "B" or "C"
  units: "MICRON";
  layers: Array<{
    name: string;
    type: string;
    thickness?: number;           // microns
    material?: string;
    dielectricConstant?: number;
    lossTangent?: number;
    copperWeight?: string;        // as the file states it
    attributes?: Record<string, string>; // anything else the file gives, named as the file names it
  }>;
  totalThickness?: number;        // microns
}
```

## Examples

The examples use public boards from the test-fixtures repo.

**Allegro board** (first three layers shown):

```json
{
  "fileName": "reComputer J401_V1.0.brd",
  "allegroVersion": "17.4",
  "units": "MICRON",
  "layers": [
    { "name": "SURFACE 1", "type": "surface", "thickness": 0, "material": "AIR", "dielectricConstant": 1, "lossTangent": 0, "attributes": { "CDS_LAYER_ELECTRICAL_CONDUCTIVITY": "0" } },
    { "name": "TOP", "type": "conductor", "thickness": 30.48, "material": "COPPER", "dielectricConstant": 4.5, "lossTangent": 0, "attributes": { "CDS_LAYER_ELECTRICAL_CONDUCTIVITY": "59590000" } },
    { "name": "DIELECTRIC 1", "type": "dielectric", "thickness": 67.06, "material": "FR-4", "dielectricConstant": 4.5, "lossTangent": 0.035, "attributes": { "CDS_LAYER_ELECTRICAL_CONDUCTIVITY": "0" } }
  ],
  "totalThickness": 1612.4
}
```

**IPC-2581 RevC file** (first two layers shown):

```json
{
  "fileName": "testcase3-RevC.xml",
  "ipc2581Revision": "C",
  "units": "MICRON",
  "layers": [
    { "name": "TOP", "type": "conductor", "thickness": 25.4, "material": "COPPER", "dielectricConstant": 1, "lossTangent": 0, "attributes": { "CONDUCTIVITY": "595900.000 MHO/CM", "LAYER_EMBEDDED_STATUS": "NOT_EMBEDDED" } },
    { "name": "DIELECTRIC_INDEX_2", "type": "dielectric", "thickness": 203.2, "material": "FR-4", "dielectricConstant": 4.5, "lossTangent": 0.035, "attributes": { "CONDUCTIVITY": "0.0 MHO/CM" } }
  ],
  "totalThickness": 1193.8
}
```

**Error (not a board):**

```json
{
  "error": "'/designs/notes.md' is not an XML file"
}
```
