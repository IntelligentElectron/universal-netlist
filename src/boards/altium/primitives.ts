/**
 * The binary primitives of a .PcbDoc: tracks, arcs, vias, pads, fills and regions, each
 * decoded from its record (docs/altium-pcbdoc-format.md §10). Lengths stay in the file's
 * own unit, 1/10,000 mil, and coordinates stay absolute; the document writer converts.
 */

import { PRIMITIVE_STREAMS, readPrimitives, readStream, type PcbDoc } from "./pcbdoc.js";

/** The first 13 bytes of every primitive. */
export interface Head {
  readonly layer: number;
  /** An index into Nets6. */
  readonly net?: number;
  /** An index into Polygons6. */
  readonly polygon?: number;
  /** An index into Components6. */
  readonly component?: number;
  /** The figure keeps copper out; it is no copper itself. */
  readonly keepout: boolean;
  /** A pad or via whose top or bottom side the solder mask covers. */
  readonly tentedTop: boolean;
  readonly tentedBottom: boolean;
}

export interface Track extends Head {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly width: number;
}

export interface Arc extends Head {
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  /** Degrees; the arc runs counterclockwise from `start` to `end`. */
  readonly start: number;
  readonly end: number;
  readonly width: number;
}

export interface Fill extends Head {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  /** Degrees counterclockwise about the rectangle's centre. */
  readonly rotation: number;
}

/**
 * How a pad or via meets an internal plane, as the record caches it from the board's rules.
 * Lengths are measured from the edge of the hole.
 */
export interface PlaneConnection {
  /** 0 not connected, 1 through a thermal relief, 2 directly. */
  readonly style: number;
  /** The width of each spoke of the relief. */
  readonly conductorWidth: number;
  /** How many spokes the relief has. */
  readonly entries: number;
  /** The width of the ring the relief removes. */
  readonly airGap: number;
  /** How far the hole's own copper reaches before the relief's ring begins. */
  readonly expansion: number;
  /** The copper a plane of another net keeps away from the hole. */
  readonly clearance: number;
}

/** The 19 bytes of plane values: style u8, conductor width i32, entries u16, air gap, expansion and clearance i32. */
const planeConnection = (b: Buffer, at: number): PlaneConnection | undefined =>
  b.length < at + 19
    ? undefined
    : {
        style: b[at],
        conductorWidth: b.readInt32LE(at + 1),
        entries: b.readUInt16LE(at + 5),
        airGap: b.readInt32LE(at + 7),
        expansion: b.readInt32LE(at + 11),
        clearance: b.readInt32LE(at + 15),
      };

export interface Via extends Head {
  readonly x: number;
  readonly y: number;
  readonly hole: number;
  /** How far the solder mask opening reaches beyond the pad, by rule or by the via's own value. */
  readonly solderExpansion: number;
  /** The first and last layer number of its span. */
  readonly from: number;
  readonly to: number;
  /** Absent in a record too short to hold it. */
  readonly plane?: PlaneConnection;
  /** The pad diameter on a layer number; 0 on a layer the via's pad is removed from. */
  readonly diameter: (layer: number) => number;
}

/** A pad's figure on one layer. `shape`: 1 round, 2 rectangle, 3 octagon, 9 rounded rectangle. */
export interface PadFigure {
  readonly shape: number;
  readonly width: number;
  readonly height: number;
  /** The corner radius of a rounded rectangle, in percent of half its shorter side. */
  readonly cornerPercent: number;
  /** Where the figure's centre sits from the hole, in the pad's own frame. */
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface Pad extends Head {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly hole: number;
  /** 0 round, 1 square, 2 slot. */
  readonly holeShape: number;
  /** The length of a slot; its width is `hole`. */
  readonly slotLength: number;
  readonly slotRotation: number;
  readonly rotation: number;
  readonly plated: boolean;
  /** How far the paste and the solder mask opening reach beyond the pad; negative for a smaller one. */
  readonly pasteExpansion: number;
  readonly solderExpansion: number;
  /** Absent in a record too short to hold it. */
  readonly plane?: PlaneConnection;
  /** The pad's figure on a layer number. */
  readonly figure: (layer: number) => PadFigure;
}

/** A text. `kind`: 0 drawn with a stroke font, 1 with a TrueType font. */
export interface Text extends Head {
  readonly x: number;
  readonly y: number;
  readonly height: number;
  /** The stroke font: 1 Default, 2 Sans Serif, 3 Serif. */
  readonly strokeFont: number;
  readonly rotation: number;
  readonly mirrored: boolean;
  /** The width of the strokes of a stroke font. */
  readonly strokeWidth: number;
  /** The component's comment text. */
  readonly comment: boolean;
  /** The component's designator text. */
  readonly designator: boolean;
  readonly kind: number;
  /** The TrueType font's name. */
  readonly fontName: string;
  /** Inverted: what the tool draws for it is not known. */
  readonly inverted: boolean;
  /** Set inside a frame, which places and wraps it. */
  readonly framed: boolean;
  readonly text: string;
}

export interface RegionVertex {
  readonly x: number;
  readonly y: number;
  /** An arc from this vertex to the next: its centre, radius and bounding angles. */
  readonly arc?: {
    readonly cx: number;
    readonly cy: number;
    readonly radius: number;
    readonly start: number;
    readonly end: number;
  };
}

export interface Region extends Head {
  /** 0 a filled figure, 1 a cutout of the pours around it, 2 and above other kinds. */
  readonly kind: number;
  readonly boardCutout: boolean;
  /** The outline; the last vertex joins the first. */
  readonly outline: readonly RegionVertex[];
  readonly holes: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
}

const NONE = 0xffff;
const index = (value: number): number | undefined => (value === NONE ? undefined : value);

/** The layer number this reader gives mechanical layer n past 16, which the layer byte cannot hold. */
export const laterMechanical = (n: number): number => 1000 + n;

/** A layer id of the newer kind for a mechanical layer: `0x0102` above the layer's number. */
const mechanicalOfId = (id: number): number | undefined =>
  id >>> 16 === 0x0102 ? id & 0xffff : undefined;

/**
 * The common header. The layer byte holds mechanical layers 1 to 16 only and says 16 for a
 * later one; `idAt` is where the record holds the layer's id of the newer kind, which names it.
 */
const head = (b: Buffer, idAt?: number): Head => {
  const later =
    b[0] === 72 && idAt !== undefined && b.length >= idAt + 4
      ? mechanicalOfId(b.readUInt32LE(idAt))
      : undefined;
  return headOn(b, later !== undefined && later > 16 ? laterMechanical(later) : b[0]);
};

const headOn = (b: Buffer, layer: number): Head => ({
  layer,
  net: index(b.readUInt16LE(3)),
  polygon: index(b.readUInt16LE(5)),
  component: index(b.readUInt16LE(7)),
  keepout: b[2] === 2,
  tentedTop: (b[1] & 0x20) !== 0,
  tentedBottom: (b[1] & 0x40) !== 0,
});

/** The records of one primitive stream, each decoded; an error message for a record cut short. */
const decode = <T>(
  doc: PcbDoc,
  storage: string,
  block: number,
  shortest: number,
  one: (main: Buffer, blocks: readonly Buffer[]) => T
): T[] | string => {
  const data = readStream(doc, `${storage}/Data`);
  if (!data) return [];
  const records = readPrimitives(data, PRIMITIVE_STREAMS[storage]);
  if (typeof records === "string") return `${storage}: ${records}`;
  const out: T[] = [];
  for (const [k, record] of records.entries()) {
    const main = record.blocks[block];
    if (main.length < shortest) return `${storage}: record ${k} is ${main.length} bytes long`;
    try {
      out.push(one(main, record.blocks));
    } catch (error) {
      return `${storage}: record ${k}: ${(error as Error).message}`;
    }
  }
  return out;
};

export const readTracks = (doc: PcbDoc): Track[] | string =>
  decode(doc, "Tracks6", 0, 33, (b) => ({
    ...head(b, 41),
    x1: b.readInt32LE(13),
    y1: b.readInt32LE(17),
    x2: b.readInt32LE(21),
    y2: b.readInt32LE(25),
    width: b.readInt32LE(29),
  }));

export const readArcs = (doc: PcbDoc): Arc[] | string =>
  decode(doc, "Arcs6", 0, 45, (b) => ({
    ...head(b, 52),
    cx: b.readInt32LE(13),
    cy: b.readInt32LE(17),
    radius: b.readInt32LE(21),
    start: b.readDoubleLE(25),
    end: b.readDoubleLE(33),
    width: b.readInt32LE(41),
  }));

export const readFills = (doc: PcbDoc): Fill[] | string =>
  decode(doc, "Fills6", 0, 37, (b) => ({
    ...head(b, 42),
    x1: b.readInt32LE(13),
    y1: b.readInt32LE(17),
    x2: b.readInt32LE(21),
    y2: b.readInt32LE(25),
    rotation: b.readDoubleLE(29),
  }));

const TOP = 1;
const BOTTOM = 32;

export const readVias = (doc: PcbDoc): Via[] | string =>
  decode(doc, "Vias6", 0, 31, (b) => {
    const simple = b.readInt32LE(21);
    // +74: 0 one diameter, 1 top, middle and bottom, 2 one per layer; then 32 diameters by layer
    const mode = b.length >= 75 + 128 ? b[74] : 0;
    const stated = (layer: number) => b.readInt32LE(75 + (layer - 1) * 4);
    // +209: 32 bytes by layer, 1 where the pad is removed from the layer
    const removed = (layer: number) => b.length >= 209 + 32 && b[209 + layer - 1] === 1;
    return {
      ...head(b),
      x: b.readInt32LE(13),
      y: b.readInt32LE(17),
      hole: b.readInt32LE(25),
      solderExpansion: b.length >= 58 ? b.readInt32LE(54) : 0,
      from: b[29],
      to: b[30],
      plane: planeConnection(b, 31),
      diameter: (layer) => {
        if (layer < TOP || layer > BOTTOM) return simple;
        if (removed(layer)) return 0;
        if (mode === 0) return simple;
        return stated(mode === 2 || layer === TOP || layer === BOTTOM ? layer : 2);
      },
    };
  });

/** The extension block's fields (Pads6 block 6), by their offsets. */
const EXT = {
  midWidths: 0, // 29 i32, layers 2 to 30
  midHeights: 116,
  midShapes: 232, // 29 u8
  holeShape: 262,
  slotLength: 263,
  slotRotation: 267,
  offsetX: 275, // 32 i32, by layer
  offsetY: 403,
  shapes: 532, // 32 u8, by layer: the shape that replaces the main block's
  cornerPercent: 564, // 32 u8
  length: 596,
} as const;

export const readPads = (doc: PcbDoc): Pad[] | string =>
  decode(doc, "Pads6", 4, 61, (b, blocks) => {
    const name = blocks[0];
    const ext = blocks[5].length >= EXT.length ? blocks[5] : undefined;
    // +62: 0 one figure for every layer, 1 top, middle and bottom, 2 one per layer
    const mode = b.length > 62 ? b[62] : 0;
    const figure = (layer: number): PadFigure => {
      // a layer outside the copper stack shows the top figure
      const n = layer >= TOP && layer <= BOTTOM ? layer : TOP;
      const slot = mode === 0 || n === TOP ? 0 : n === BOTTOM ? 2 : 1;
      const perLayer = ext && mode === 2 && slot === 1 && n - 2 < 29 ? n - 2 : undefined;
      const replaced = ext ? ext[EXT.shapes + n - 1] : 0;
      return {
        shape:
          replaced === 9
            ? 9
            : perLayer !== undefined
              ? ext![EXT.midShapes + perLayer]
              : b[49 + slot],
        width:
          perLayer !== undefined
            ? ext!.readInt32LE(EXT.midWidths + perLayer * 4)
            : b.readInt32LE(21 + slot * 8),
        height:
          perLayer !== undefined
            ? ext!.readInt32LE(EXT.midHeights + perLayer * 4)
            : b.readInt32LE(25 + slot * 8),
        cornerPercent: ext ? ext[EXT.cornerPercent + n - 1] : 0,
        offsetX: ext ? ext.readInt32LE(EXT.offsetX + (n - 1) * 4) : 0,
        offsetY: ext ? ext.readInt32LE(EXT.offsetY + (n - 1) * 4) : 0,
      };
    };
    return {
      ...head(b, 114),
      name: name.length > 1 ? name.subarray(1, 1 + name[0]).toString("latin1") : "",
      x: b.readInt32LE(13),
      y: b.readInt32LE(17),
      hole: b.readInt32LE(45),
      holeShape: ext ? ext[EXT.holeShape] : 0,
      slotLength: ext ? ext.readInt32LE(EXT.slotLength) : 0,
      slotRotation: ext ? ext.readDoubleLE(EXT.slotRotation) : 0,
      rotation: b.readDoubleLE(52),
      plated: b[60] !== 0,
      pasteExpansion: b.length >= 94 ? b.readInt32LE(86) : 0,
      solderExpansion: b.length >= 94 ? b.readInt32LE(90) : 0,
      plane: planeConnection(b, 67),
      figure,
    };
  });

const VERTEX = 37;

/**
 * The regions, from ShapeBasedRegions6: the stream that holds every region with its arcs.
 * After the header come a u16 hole count at +14 and a text of properties at +18; then
 * the outline, a u32 count and one more vertex than it counts, and each hole, a u32
 * count and that many points as pairs of f64.
 */
/** The Unicode strings of the texts, by the index a text carries: index u32, byte length u32, UTF-16. */
const wideStrings = (doc: PcbDoc): Map<number, string> => {
  const data = readStream(doc, "WideStrings6/Data");
  const strings = new Map<number, string>();
  for (let at = 0; data && at + 8 <= data.length;) {
    const length = data.readUInt32LE(at + 4);
    strings.set(
      data.readUInt32LE(at),
      data
        .subarray(at + 8, at + 8 + length)
        .toString("utf16le")
        .replace(/\0+$/, "")
    );
    at += 8 + length;
  }
  return strings;
};

export const readTexts = (doc: PcbDoc): Text[] | string => {
  const wide = wideStrings(doc);
  return decode(doc, "Texts6", 0, 46, (b, blocks) => {
    // The string block holds up to 255 bytes of one code page; the Unicode string is the
    // whole text. A text whose string block is empty is empty, whatever its index names.
    const stored = blocks[1].length
      ? blocks[1].subarray(1, 1 + blocks[1][0]).toString("latin1")
      : "";
    const whole = b.length >= 119 ? wide.get(b.readUInt32LE(115)) : undefined;
    return {
      ...head(b, 226),
      x: b.readInt32LE(13),
      y: b.readInt32LE(17),
      height: b.readInt32LE(21),
      strokeFont: b.readUInt16LE(25),
      rotation: b.readDoubleLE(27),
      mirrored: b[35] !== 0,
      strokeWidth: b.readInt32LE(36),
      comment: b[40] !== 0,
      designator: b[41] !== 0,
      kind: b[43],
      fontName: b.length >= 110 ? b.subarray(46, 110).toString("utf16le").split("\0")[0] : "",
      inverted: b.length > 110 && b[110] !== 0,
      framed: b.length > 230 && b[230] !== 0,
      text: stored ? (whole ?? stored) : "",
    };
  });
};

export const readRegions = (doc: PcbDoc): Region[] | string => {
  // every board examined holds both storages; one with Regions6 alone would lose its regions here
  if (!readStream(doc, "ShapeBasedRegions6/Data") && readStream(doc, "Regions6/Data")?.length)
    return "Regions6 holds regions and ShapeBasedRegions6 is absent";
  return decode(doc, "ShapeBasedRegions6", 0, 22, (b) => {
    const holeCount = b.readUInt16LE(14);
    const textLength = b.readUInt32LE(18);
    const text = b.subarray(22, 22 + textLength).toString("latin1");
    const property = (key: string) => new RegExp(`(?:^|\\|)${key}=([^|\\0]*)`).exec(text)?.[1];
    let at = 22 + textLength;
    const count = b.readUInt32LE(at);
    at += 4;
    const outline: RegionVertex[] = [];
    for (let k = 0; k < count; k++, at += VERTEX) {
      outline.push({
        x: b.readInt32LE(at + 1),
        y: b.readInt32LE(at + 5),
        ...(b[at]
          ? {
              arc: {
                cx: b.readInt32LE(at + 9),
                cy: b.readInt32LE(at + 13),
                radius: b.readInt32LE(at + 17),
                start: b.readDoubleLE(at + 21),
                end: b.readDoubleLE(at + 29),
              },
            }
          : {}),
      });
    }
    at += VERTEX; // the closing vertex repeats the first
    const holes: Array<Array<readonly [number, number]>> = [];
    for (let h = 0; h < holeCount; h++) {
      const points = b.readUInt32LE(at);
      at += 4;
      const hole: Array<readonly [number, number]> = [];
      for (let k = 0; k < points; k++, at += 16)
        hole.push([b.readDoubleLE(at), b.readDoubleLE(at + 8)]);
      holes.push(hole);
    }
    if (at !== b.length) throw new Error("does not end where its vertices end");
    // a region names a mechanical layer past 16 in its properties
    const later = Number(/^MECHANICAL(\d+)$/.exec(property("V7_LAYER") ?? "")?.[1]);
    return {
      ...(b[0] === 72 && later > 16 ? headOn(b, laterMechanical(later)) : head(b)),
      kind: Number(property("KIND") ?? 0),
      boardCutout: property("ISBOARDCUTOUT") === "TRUE",
      outline,
      holes,
    };
  });
};
