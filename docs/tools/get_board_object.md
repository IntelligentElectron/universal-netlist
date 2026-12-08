# get_board_object

Look inside the raw records of an Allegro `.brd` or an Altium `.PcbDoc`, for anything the named tools do not cover.

## Description

An Allegro board is a stream of typed blocks (nets, pads, shapes, properties, tables...) followed by attachments (embedded files). This tool is the backstop that makes every one of them reachable:

- **No arguments:** every block type with Allegro's name and count, and every attachment with its size and save time.
- **`type`:** the keys of the blocks of that type.
- **`key`:** one block's words, each word that names another block or a string resolved (`"0x1b NET"`, `"\"GND\""`), and the blocks whose words hold this key.
- **`attachment`:** that attachment's text, decompressed when zlib (ZIP payloads are reported by encoding only).

An Altium board is a compound file of streams, one per kind of object (`Tracks6`, `Nets6`, `Rules6`...), each a list of records ([format specification](../altium-pcbdoc-format.md)):

- **No arguments:** every stream with its size and record count, and the embedded files (3D models, fonts).
- **`type`:** a stream's record count and, for a text stream, each record's `NAME`.
- **`key`:** one record, named by its stream and its index counted from 0 (`Pads6#167`). A text record gives all its properties. A binary record gives its layer number, net, component and polygon index, and each of its blocks as hex.
- **`attachment`:** an embedded file's text, decompressed when zlib (`Models/3`).

Use the named tools first: they decode these records into board terms.

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `board` | string | Yes | - | Path to an Allegro `.brd` file (Allegro 16.0 to 25.1) or an Altium `.PcbDoc` file |
| `key` | string | No | - | Allegro: a block key, decimal or hex (`'81234'`, `'0x13d52'`). Altium: a stream and a record index (`'Pads6#167'`) |
| `type` | string | No | - | Allegro: a block type number (`'0x1B'`). Altium: a stream name (`'Rules6'`) |
| `attachment` | string | No | - | An attachment name (`'ALLEGRO_DESIGN_WAS_LAST_SAVED'`, `'Models/3'`) |

## Response Schema

Allegro `.brd`:

```typescript
// common to every mode
interface ObjectQueryBase { fileName: string; layout: string; allegroVersion: string }

// no arguments
interface Inventory extends ObjectQueryBase {
  blockCount: number;
  types: Array<{ type: string; name?: string; count: number }>;
  attachments: Array<{ name: string; class?: string; bytes: number; savedAt?: string }>;
}

// type
interface TypeListing extends ObjectQueryBase {
  type: string; name?: string; count: number;
  keys: number[];          // capped to 300
  truncated?: boolean;
}

// key
interface Block extends ObjectQueryBase {
  key: number; type: string; name?: string;
  byteOffset: number;
  sizeWords: number;
  words: Array<[number, string, string?]>; // [index, hex value, what it names]; capped to 128
  referencedBy: Array<{ key: number; type: string; word: number }>; // capped to 50
  truncated?: boolean;
}

// attachment
interface AttachmentContent extends ObjectQueryBase {
  name: string; class?: string; bytes: number; savedAt?: string;
  encoding: "text" | "zip" | "zlib" | "binary";
  text?: string;           // printable payloads, capped to 20,000 characters
  truncated?: boolean;
}
```

Altium `.PcbDoc`:

```typescript
// common to every mode
interface PcbDocBase { fileName: string; format: "Altium PcbDoc"; altiumVersion?: string }

// no arguments
interface Inventory extends PcbDocBase {
  streams: Array<{ name: string; bytes: number; records?: number }>;
  attachments: Array<{ name: string; bytes: number; file?: string }>; // file: a 3D model's own name
}

// type
interface StreamListing extends PcbDocBase {
  type: string; count: number;
  names?: string[];        // each record's NAME, text streams only; capped to 300
  truncated?: boolean;
}

// key, text record
interface TextRecord extends PcbDocBase {
  key: string;
  properties: Record<string, string>;
  kind?: number;           // the number before a Rules6 or Dimensions6 record
}

// key, binary record
interface BinaryRecord extends PcbDocBase {
  key: string;
  layer: number;           // the layer number
  net?: string; component?: string; polygon?: number;
  blocks: Array<{ bytes: number; hex: string }>; // hex capped to 512 bytes a block
  truncated?: boolean;
}

// attachment
interface AttachmentContent extends PcbDocBase {
  name: string; bytes: number; file?: string;
  encoding: "text" | "zlib" | "binary";
  text?: string;           // printable payloads, capped to 20,000 characters
  truncated?: boolean;
}
```

## Notes

- An Altium text record can write a key more than once; `properties` gives the last value of each key.
- A word is resolved when its value is a block key or a string id; a coordinate or count can coincide with one, so a resolution is a lead, not a fact. `referencedBy` has the same caveat.
