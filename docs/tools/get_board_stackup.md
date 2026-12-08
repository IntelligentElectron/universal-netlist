# get_board_stackup

Get a board's physical layers from top to bottom.

## Description

Returns the layers of the board's stack in order, top to bottom, as the board's [Universal Board](../schemas/universal-board.md) document states them: each layer's name and type, and, where the file states them, its thickness, material, dielectric constant and loss tangent. `totalThickness` is the sum of the layers' thicknesses, given when every layer states one. Lengths are in micrometres.

A copper layer names the layer `opposite` it in the stack, and is marked `plane: true` when it is a plane. A dielectric the file leaves unnamed is named by its position, `dielectric 1`. A board whose file states no thicknesses lists its copper layers alone.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board file |

## Response Schema

```typescript
interface BoardStackup {
  layers: Array<{
    name: string;
    type: string;               // "copper", "dielectric", "soldermask", "paste", "silkscreen", ...
    plane?: true;               // copper: a plane layer
    opposite?: string;          // the layer a mirrored footprint lands on
    thickness?: number;         // micrometres
    material?: string;
    dielectricConstant?: number;
    lossTangent?: number;
  }>;
  totalThickness?: number;      // micrometres
}
```

## Example

`reComputer J401_V1.0.brd` (first three of eleven layers shown):

```json
{
  "layers": [
    { "name": "TOP", "type": "copper", "opposite": "BOTTOM", "thickness": 30.48, "material": "COPPER" },
    { "name": "dielectric 1", "type": "dielectric", "thickness": 67.06, "material": "FR-4", "dielectricConstant": 4.5, "lossTangent": 0.035 },
    { "name": "GND02", "type": "copper", "opposite": "PWR05", "thickness": 30.48, "material": "COPPER" }
  ],
  "totalThickness": 1612.4
}
```

## IPC-2581 files

An IPC-2581 `.xml` file is answered from its XML, in the shape below.

The `<Stackup>` is read in document order. A layer's type comes from its `<Layer layerFunction>`, or from a `LAYER_TYPE` the file states, and is one of `conductor`, `plane`, `dielectric`, `mask`, `paste`, `silkscreen`, `surface`, or the file's own word in lower case. Its properties come from the `<Spec>` its `<SpecRef>` names (RevB, RevC) or from its own attributes (RevA). A `<StackupGroup>` named after a layer is a row of its own. `totalThickness` is the `<Stackup>`'s `overallThickness`. A file with no `<Stackup>` returns an empty `layers` list.

```typescript
interface BoardStackupResult {
  fileName: string;
  ipc2581Revision?: string;       // "A", "B" or "C"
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

`testcase3-RevC.xml` (first two layers shown):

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
