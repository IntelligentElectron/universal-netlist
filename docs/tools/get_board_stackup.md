# get_board_stackup

Get a board's physical layers from top to bottom.

## Description

Returns the layers of the board's stack in order, top to bottom, as the board's [Universal Board](../schemas/universal-board.md) document states them: each layer's name and type, and, where the file states them, its thickness, material, dielectric constant and loss tangent. `totalThickness` is the sum of the layers' thicknesses, given when every layer states one and the stack holds its dielectrics: copper layers listed alone do not add up to a board. Lengths are in micrometres. The list runs from the first layer that is copper, a dielectric or states a thickness to the last: a paste or silkscreen layer a board lists outside its masks is in `get_board_overview`.

A copper layer names the layer `opposite` it in the stack, and is marked `plane: true` when it is a plane. A copper layer marked `unconnectedPads: false` is drawn without the pads nothing of their net touches ([the test](../schemas/universal-board.md#layers)); it still lists every pad, and the mark tells a renderer which are not drawn. A dielectric the file leaves unnamed is named by its position, `dielectric 1`. A board whose file states no thicknesses lists its copper layers alone.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board, as returned by `list_boards` |

## Response Schema

```typescript
interface BoardStackup {
  layers: Array<{
    name: string;
    type: string;               // "copper", "dielectric", "soldermask", "paste", "silkscreen", ...
    plane?: true;               // copper: a plane layer
    use?: "power" | "mixed" | "jumper";  // copper: the file's label for the layer, where it is not signal
    unconnectedPads?: false;    // copper: drawn without its unconnected pads
    negative?: true;            // the layer's figures are copper removed
    opposite?: string;          // the layer a mirrored footprint lands on
    thickness?: number;         // micrometres
    material?: string;
    dielectricConstant?: number;
    lossTangent?: number;
    dielectricType?: "core" | "prepreg";  // on a dielectric whose file states it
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

## Notes

- An IPC-2581 `.xml` file states its stack in its `Stackup`; the copper and dielectric rows are the layers listed here. The thickness the file gives for the stack as a whole is not stated: [how an IPC-2581 file is read](../ipc2581-format.md).
