# query_board_component

Look up one component of a board by its exact reference designator.

## Description

Returns the component's entry in the board's [Universal Board](../schemas/universal-board.md) document (its footprint, position, rotation, layer and properties) with the nets on its pins, its pad count and the padstacks its pads use. `detail: "full"` adds every pad where the component puts it.

Positions are in micrometres. `rotation` is in degrees counterclockwise seen from the top of the board, for a component on either side. `properties` are named as the file names them. The reference designator must match exactly; it is not a pattern.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to the board file |
| `refdes` | string | Yes | - | Exact reference designator (e.g. `U5`, `C10`) |
| `detail` | `"summary"` \| `"full"` | No | `"summary"` | `"full"` adds every pad with its position, capped at 300 |

## Response Schema

```typescript
interface BoardComponentResult {
  refdes: string;
  footprint: string;
  layer: string;
  x: number;
  y: number;
  rotation: number;
  properties?: Record<string, string>;
  nets: Record<string, string[]>;   // net name to the component's pins on it
  padCount: number;
  padstackNames: string[];          // the padstacks its pads use
  pads?: Array<{                    // detail "full": pads on the board, at most 300
    pin?: string;
    x: number;
    y: number;
    rotation?: number;
    padstack: string;
    net?: string;
  }>;
  truncated?: true;                 // pads was cut; padCount is the true number
}
```

## Example

`R1` of `reComputer J401_V1.0.brd`, with `detail: "full"`:

```json
{
  "refdes": "R1",
  "footprint": "R0402",
  "layer": "TOP",
  "x": -233019.6,
  "y": 227223.32,
  "rotation": 180,
  "properties": { "DEVICE_TYPE": "R_R0402_0R", "VALUE": "0R", "DEVICE_CLASS": "R" },
  "nets": { "CGND": ["2"], "GND": ["1"] },
  "padCount": 2,
  "padstackNames": ["0_5X0_5MM_REC"],
  "pads": [
    { "pin": "2", "x": -233482.134, "y": 227223.32, "rotation": 180, "padstack": "0_5X0_5MM_REC", "net": "CGND" },
    { "pin": "1", "x": -232557.066, "y": 227223.32, "rotation": 180, "padstack": "0_5X0_5MM_REC", "net": "GND" }
  ]
}
```

[`query_board_footprint`](query_board_footprint.md) describes a footprint and a padstack by name.

## IPC-2581 files

An IPC-2581 `.xml` file is answered from its XML, in the shape below.

### Response Schema

```typescript
interface ComponentResult {
  refdes: string;
  units: string;                    // Always "MICRON"
  packageRef: string;
  parsed?: ParsedPackage;           // Present when a package family can be derived from packageRef
  x: number;                        // Microns
  y: number;                        // Microns
  rotation: number;                 // Degrees counterclockwise
  layer: string;                    // e.g. "TOP", "BOTTOM"
  mountType?: string;               // e.g. "SMD", "THRU_HOLE"
  description?: string;             // From BOM
  characteristics: Record<string, string>;  // e.g. { "TOL": "1%", "VALUE": "100nF" }
  netColumns: ["netName", "pins", "pinCount"];
  netRows: NetRow[];                // [netName, pins, pinCount], sorted by netName
  padCount?: number;                // Total pads in the land pattern (present when pad geometry resolved)
  padShapes?: PadShape[];           // Unique pad shapes, referenced by index from padRows
  padColumns?: ["pin", "x", "y", "shapeIndex"]; // detail="full" only
  padRows?: PadRow[];               // [pin, x, y, shapeIndex], sorted by pin; detail="full" only (capped)
  truncated?: boolean;              // true when padRows was capped to the response budget
}

interface ParsedPackage {
  packageFamily: string;
  pinCount?: number;                // Authoritative count from geometry; absent when it cannot be determined
  bodySize_mm?: { width: number; height: number };
  pitch_mm?: number;
  ballHeight_mm?: number;
  ubmDiameter_mm?: number;
}

interface PadShape {
  shape: "rect" | "circle" | "oval" | "polygon";  // "polygon" pads are reported by bounding box
  width: number;                    // Microns
  height: number;                   // Microns
}

// pinCount is the net's total pin count across all components, not this component's pin count
type NetRow = [netName: string, pins: string[], pinCount: number];
type PadRow = [pin: string, x: number, y: number, shapeIndex: number];
```

### Examples

**Look up an IC:**

Call:
```json
{
  "tool": "query_board_component",
  "arguments": {
    "board": "/designs/motherboard_ipc2581.xml",
    "refdes": "U15"
  }
}
```

Response:
```json
{
  "refdes": "U15",
  "units": "MICRON",
  "packageRef": "BGA-256_17x17",
  "x": 45230000,
  "y": 31500000,
  "rotation": 0,
  "layer": "TOP",
  "mountType": "SMD",
  "description": "IC MCU 32BIT 1MB FLASH 256BGA",
  "characteristics": {
    "VALUE": "STM32H743VIT6"
  },
  "netColumns": ["netName", "pins", "pinCount"],
  "netRows": [
    ["DDR_D0", ["B4"], 2],
    ["VCC_3V3", ["A1", "A2"], 14]
  ],
  "padCount": 256,
  "padShapes": [
    { "shape": "circle", "width": 250, "height": 250 }
  ]
}
```

**Look up an IC with per-pin pad coordinates (`detail="full"`):**

Call:
```json
{
  "tool": "query_board_component",
  "arguments": {
    "board": "/designs/motherboard_ipc2581.xml",
    "refdes": "U15",
    "detail": "full"
  }
}
```

Response (adds `padColumns`/`padRows` alongside `padCount`/`padShapes`):
```json
{
  "refdes": "U15",
  "units": "MICRON",
  "packageRef": "BGA-256_17x17",
  "padCount": 256,
  "padShapes": [{ "shape": "circle", "width": 250, "height": 250 }],
  "padColumns": ["pin", "x", "y", "shapeIndex"],
  "padRows": [
    ["A1", 45120000, 31380000, 0],
    ["A2", 45200000, 31380000, 0]
  ]
}
```

**Look up a capacitor:**

Call:
```json
{
  "tool": "query_board_component",
  "arguments": {
    "board": "/designs/motherboard_ipc2581.xml",
    "refdes": "C1"
  }
}
```

Response:
```json
{
  "refdes": "C1",
  "units": "MICRON",
  "packageRef": "CAP_0402",
  "x": 44100000,
  "y": 30200000,
  "rotation": 90,
  "layer": "TOP",
  "mountType": "SMD",
  "description": "CAP CER 100NF 16V 0402",
  "characteristics": {
    "VALUE": "100nF",
    "TOL": "10%"
  },
  "netColumns": ["netName", "pins", "pinCount"],
  "netRows": [
    ["GND", ["2"], 312],
    ["VCC_3V3", ["1"], 14]
  ]
}
```

**Error (component not found):**
```json
{
  "error": "Component 'Z99' not found"
}
```

**Error (invalid refdes length):**
```json
{
  "error": "refdes must be 1-200 characters"
}
```

### Notes

- Component lookup is an exact refdes match (not a pattern); there is no bulk/pattern component query. To find candidate refdes values, use `get_board_overview` for component counts and design structure, or `query_board_net` to trace connectivity by net, then query individual refdes values here.
- Uses multiple passes: component placement, then BOM data, then `LogicalNet` connectivity, then pad geometry from the package definition.
- Coordinates and dimensions are normalized to microns; rotation is in degrees counterclockwise.
- `parsed` is present whenever a package family can be derived from `packageRef`. Its `pinCount` is the authoritative count from pad/net geometry (not the case-size digits in the footprint name); it is omitted only when no count can be determined.
- `netRows` lists each net the component connects to, the component's pins on that net, and the net's total pin count; rows are sorted by net name.
- `padCount` and `padShapes` are present whenever pad geometry resolves. The per-pin `padColumns`/`padRows` coordinates are returned only with `detail="full"`, sorted by pin, and capped to 300 rows (with `truncated: true`) to keep responses token-bounded. Pad shapes defined as a polygon/contour are reported by their bounding box (`shape: "polygon"`).
- The `characteristics` record contains key-value pairs from the BOM (varies by design, common keys include VALUE, TOL, VOLTAGE).
- `mountType` and `description` may be absent if the IPC-2581 file omits them.
