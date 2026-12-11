/**
 * Layout geometry from the binary object database of an Allegro `.brd` file (Allegro 16.4 to 25.1, the releases its spec verifies): copper
 * layers, placed components with their pads, and every net's pads, tracks, vias and shapes.
 * Lengths are returned in microns, rounded.
 */

import { at, FIELD_ENUMS, type BrdInfo } from "./brd.js";
import { TABLE_ITEM, walkBrdBlocks } from "./blocks.js";
import { DRC_MODES } from "./drc-modes.js";
import { className, PROPERTY_NAMES, subclassName } from "./names.js";
import { boardOutline } from "../geometry.js";
import type {
  BoardComponent,
  BoardDrcMarker,
  BoardFootprint,
  BoardItem,
  BoardLayout,
  BoardNet,
  BoardPad,
  BoardPadFigure,
  BoardPadstack,
  BoardTrack,
} from "../model.js";
import type { OutlineContour, RoutingArc } from "../types.js";

const NET_ITEMS = new Set([0x05, 0x0e, 0x28, 0x32, 0x33, 0x2e]);
const SEGMENT_TYPES = new Set([0x01, 0x15, 0x16, 0x17]);
const PAD_SHAPES: Record<number, BoardPad["shape"]> = {
  0x02: "circle",
  0x05: "rect",
  0x06: "rect",
  0x0b: "oval",
  0x0c: "oval",
  0x1b: "rect", // rounded rectangle, reported by its bounding box
  0x1c: "rect", // chamfered rectangle, same
};
const VALUE_FIELD = 2; // 0x03 field code holding a component's value
const FIGURES: Record<number, string> = {
  0x02: "circle",
  0x03: "octagon",
  0x05: "square",
  0x06: "rectangle",
  0x0b: "oblong",
  0x0c: "oblong",
  0x16: "custom",
  0x17: "flash",
  0x19: "donut",
  0x1b: "rounded-rectangle",
  0x1c: "chamfered-rectangle",
};

// Word offsets of the fields read, which move between the 16.x and 17.x layouts
const V17 = {
  netAssign: 7, // 0x1B
  instPart: 10, // 0x2D: rotation, x, y two words on, first pad five words on
  instRot: 7,
  instPad: 12,
  refdes: 7, // 0x07
  padNext: 6, // 0x32
  padDef: 9, // 0x0D: x at 4, y at 5, padstack at 6
  trackSeg: 14, // 0x05
  graphicSeg: 6, // 0x14
  shapeSeg: 10, // 0x28: then the first void one word before, at 9
  voidSeg: 6, // 0x34
  rect: 6, // 0x24 corners, rotation 7 words on (none in 16.x)
  fillRect: 9, // 0x0E corners, rotation 7 words on
  segWidth: 6, // line and arc segments: width, then start and end, then an arc's centre
  viaX: 8, // 0x33
  viaPadstack: 11,
  drill: 16, // 0x1C
};
const V16: typeof V17 = {
  netAssign: 6,
  instPart: 3,
  instRot: 6,
  instPad: 10,
  refdes: 5,
  padNext: 5,
  padDef: 8,
  trackSeg: 12,
  graphicSeg: 5,
  shapeSeg: 8,
  voidSeg: 5,
  rect: 5,
  fillRect: 7,
  segWidth: 5,
  viaX: 6,
  viaPadstack: 9,
  drill: 4,
};

type MaskKey =
  | "soldermaskTop"
  | "soldermaskBottom"
  | "pastemaskTop"
  | "pastemaskBottom"
  | "filmmaskTop";

/** Read a board's layout, or an error string when its object stream cannot be walked. */
export const readBrdLayout = (buf: Buffer, info: BrdInfo, exact = false): BoardLayout | string => {
  if (buf.byteOffset % 4) buf = Buffer.from(buf); // shortcut: assumes a little-endian host, as all supported targets are
  const w = new Uint32Array(buf.buffer, buf.byteOffset, buf.length >>> 2);
  const n = w.length;
  const blocks = walkBrdBlocks(w, info);
  if (typeof blocks === "string") return blocks;
  const { starts, byKey } = blocks;
  const i32 = (i: number) => w[i] | 0;
  // `exact` keeps a length to the file's resolution: the product, cleared of float noise below a picometre
  const um = exact
    ? (raw: number) => Math.round(raw * info.mmPerUnit * 1e9) / 1e6
    : (raw: number) => Math.round(raw * info.mmPerUnit * 1000);
  const str = (id: number) => info.strings.get(id);
  const type = (i: number) => w[i] & 0xff;
  const cls = (i: number) => (w[i] >>> 16) & 0xff;
  const f = at(info.layout);
  const v16 = f <= at("g13.15");
  const v18 = f >= at("g15.00");
  const O = v16 ? V16 : V17;
  const pre165 = f <= at("g13.0C");
  // g14.09 inserts a word in some blocks, and later families keep it
  const v174 = f >= at("g14.09");

  // the block with this key, if it has type `t`
  const find = (key: number, t: number) => {
    const i = byKey.get(key);
    return i !== undefined && type(i) === t ? i : undefined;
  };

  // Follow a chain of `t` blocks through the next word `nextAt` until `end`
  const chain = (first: number, end: number, t: number, nextAt = 2) => {
    const out: number[] = [];
    const seen = new Set<number>();
    let k = first;
    while (k && k !== end && !seen.has(k)) {
      seen.add(k);
      const i = find(k, t);
      if (i === undefined) break;
      out.push(i);
      k = w[i + nextAt];
    }
    return out;
  };
  // Header list descriptors (from 0x3C, 0x60 from g15.00): [sentinel][head], a list ends at its sentinel
  const list = (index: number, t: number, nextAt = 2) =>
    chain(
      w[(info.listBase >>> 2) + 2 * index + 1],
      w[(info.listBase >>> 2) + 2 * index],
      t,
      nextAt
    );

  // Copper layers: the header layer map holds a 0x2A layer list key per class at 0x42C + 8 *
  // class; ETCH is class 6. A list is [0x2A | count << 16], one more word in 17.4, then count
  // entries, then its key. An entry is [name string, flags, 0], or before 16.5 a 32-byte inline
  // name and flags. Flag 0x8000 marks a signal conductor and 0x0100 a plane; an entry with
  // neither is not copper (some boards list their dielectrics here too). Copper items and
  // padstack rows index the whole list, so it is kept whole and the copper layers are its
  // entries with either flag (docs/cadence-brd-format.md, 9.6).
  const etchList = w[(0x42c >>> 2) + 2 * 6];
  const extra = v174 ? 1 : 0;
  const entry = pre165 ? 9 : 3;
  let etchEntries: Array<{
    name: string;
    plane: boolean;
    copper: boolean;
    unconnectedPads?: false;
    negative?: true;
  }> = [];
  const etch = etchList ? find(etchList, 0x2a) : undefined;
  if (etch !== undefined) {
    const count = w[etch] >>> 16;
    const e = etch + 1 + extra; // first entry
    etchEntries = Array.from({ length: count }, (_, j) => {
      const name = pre165
        ? buf.toString("latin1", (e + 9 * j) * 4, buf.indexOf(0, (e + 9 * j) * 4))
        : str(w[e + 3 * j]);
      const flags = w[e + entry * j + (pre165 ? 8 : 1)];
      return {
        name: name || `ETCH_${j + 1}`,
        plane: !(flags & 0x8000),
        copper: (flags & 0x8100) !== 0,
        // 0x200: the layer leaves out the pads nothing connects (docs/cadence-brd-format.md, 9.6)
        // from 17.2 on, where the padstack's own keep flag is read too
        ...(!v16 && flags & 0x200 ? { unconnectedPads: false as const } : {}),
        // 0x800 on a plane: drawn in the negative (docs/cadence-brd-format.md, 9.6); on a
        // signal layer it is unverified, and its tracks are read as copper
        ...(flags & 0x800 && !(flags & 0x8000) ? { negative: true as const } : {}),
      };
    });
  }
  const copperLayers: BoardLayout["copperLayers"] = etchEntries
    .filter((l) => l.copper)
    .map(({ name, plane, unconnectedPads, negative }) => ({
      name,
      plane,
      ...(unconnectedPads === false ? { unconnectedPads } : {}),
      ...(negative ? { negative } : {}),
    }));
  const layerName = (index: number) => etchEntries[index]?.name ?? `ETCH_${index + 1}`;
  // The 1-based position among the copper layers of the list entry at or before `index`.
  const copperNumber = (index: number) =>
    Math.max(1, etchEntries.slice(0, index + 1).filter((l) => l.copper).length);

  // Every class: [built-in subclass count][0x2A list key] at 0x428 + 8 * class, 28 classes
  const subclassLists = Array.from({ length: 28 }, (_, c) => {
    const l = w[(0x42c >>> 2) + 2 * c] ? find(w[(0x42c >>> 2) + 2 * c], 0x2a) : undefined;
    if (l === undefined) return [];
    const e = l + 1 + extra;
    return Array.from({ length: w[l] >>> 16 }, (_, j) =>
      pre165
        ? buf.toString("latin1", (e + 9 * j) * 4, buf.indexOf(0, (e + 9 * j) * 4))
        : (str(w[e + 3 * j]) ?? `${j}`)
    );
  });
  const builtIns = (c: number) => w[(0x428 >>> 2) + 2 * c];
  const layers = subclassLists
    .map((list, c) => {
      const fixed = Array.from(
        { length: Math.min(builtIns(c), 0xfe) },
        (_, j) => 0xfe - builtIns(c) + j
      );
      return {
        class: className(c),
        subclasses: [...list, ...fixed.map((s) => subclassName(c, s, list, builtIns(c))!)],
      };
    })
    .filter((l, c) => c && l.subclasses.length);
  // CLASS/SUBCLASS of a layered block (bytes 2 and 3), or undefined for a deleted subclass
  const layerOf = (i: number) => {
    const c = cls(i);
    const s = subclassName(c, w[i] >>> 24, subclassLists[c] ?? [], builtIns(c));
    return s === undefined ? undefined : `${className(c)}/${s}`;
  };
  const topLayer = copperLayers[0]?.name ?? "TOP";
  const bottomLayer = copperLayers.at(-1)?.name ?? "BOTTOM";

  // Item key -> net name, from each 0x1B net (list 5): word 3 its name, then its first 0x04
  // assignment [04][key][next assignment, or the net at the end][net][first item]. A net has one
  // assignment per connected island; each island's items chain through word 2 back to it.
  const nets: BoardNet[] = [];
  const netOf = new Map<number, string>();
  const netItems: number[][] = [];
  for (const ni of list(5, 0x1b)) {
    const name = str(w[ni + 3]) ?? "";
    const items: number[] = [];
    const seen = new Set<number>();
    for (const a of chain(w[ni + O.netAssign], w[ni + 1], 0x04)) {
      let k = w[a + 4];
      while (k && k !== w[a + 1] && !seen.has(k)) {
        seen.add(k);
        const i = byKey.get(k);
        if (i === undefined || !NET_ITEMS.has(type(i))) break;
        items.push(i);
        netOf.set(k, name);
        k = w[i + 2];
      }
    }
    nets.push({ name, pins: [], tracks: [], vias: [], shapes: [] });
    netItems.push(items);
  }

  // Padstack 0x1C: word 3 name, top byte of word 0 the first copper layer, then the drill (0 for
  // none) and the copper layer count (word 11 in 17.x, the upper half of word 12 in 16.x). Fixed
  // components follow the header, then one group per copper layer whose third component is the
  // pad. 17.x: a 48-word header, 21 fixed, 4 per layer, 9 words each as [shape, ?, width,
  // height, ...]. 16.x: a 21-word header (20 before 16.5), 11 fixed (10), 3 per layer, 7 words
  // each as [flash name, shape, width, height, offset x, offset y, outline].
  const [psHeader, psFixed, perLayer, compWords] = v16
    ? pre165
      ? [20, 10, 3, 7]
      : [21, 11, 3, 7]
    : [v18 ? 56 : 48, 21, 4, 9];
  const shapeAt = v16 ? 1 : 0;
  // a pin or via names its padstack directly, or through a 0x2F reference whose word 2 is the 0x1C
  const padstackAt = (key: number) => {
    const ref = find(key, 0x2f);
    return find(ref === undefined ? key : w[ref + 2], 0x1c);
  };
  const padstack = (key: number) => {
    const p = padstackAt(key);
    if (p === undefined) return undefined;
    const layers = v16 ? w[p + 12] >>> 16 : w[p + 11] & 0xffff;
    return {
      drill: um(i32(p + O.drill)),
      first: w[p] >>> 24,
      layers,
      pad: (layer: number) => {
        const c = p + psHeader + (psFixed + perLayer * layer + 2) * compWords;
        return c + 3 < n
          ? { shape: w[c + shapeAt] & 0xff, width: um(i32(c + 2)), height: um(i32(c + 3)) }
          : undefined;
      },
    };
  };

  // Properties 0x03: [03][0][u16 code][key][previous, the owner after the oldest] then, from
  // g14.04, [owner][subtype, flags, u16 length][0] and the value; in 16.x [subtype ...] follows the
  // previous word. An owner's chain can pass through its 0x30 texts. User codes (16000 and up)
  // are rows of the 0x36 table of discriminator 2: 108-byte rows (100 or 88 in 16.x) from word 9 (8 in
  // g14.04, 7 in 16.x), each starting with a 32-byte name.
  const dictionary = starts.find((i) => type(i) === 0x36 && ((w[i] >>> 16) & 0xffff) === 2);
  const userName = (code: number) => {
    if (dictionary === undefined) return undefined;
    const row = (dictionary + (v16 ? 7 : v174 ? 9 : 8)) * 4 + (code - 16000) * TABLE_ITEM[2][f];
    if (row + 32 > buf.length || code - 16000 >= w[dictionary + (v16 ? 3 : 4)]) return undefined;
    return buf.toString("latin1", row, buf.indexOf(0, row)).slice(0, 32) || undefined;
  };
  const sub = v16 ? 3 : 4;
  const propertyValue = (i: number) => {
    const s = w[i + sub] & 0xff;
    const v = i + sub + (v16 ? 1 : 2);
    if (s === 0x68) {
      const len = w[i + sub] >>> 16;
      const end = buf.indexOf(0, v * 4);
      return buf.toString("latin1", v * 4, end >= 0 && end < v * 4 + len ? end : v * 4 + len);
    }
    if (s === 0x6a) return str(w[v]);
    if (s === 0x66) return `${((w[v] | 0) * info.mmPerUnit).toFixed(4)} mm`;
    if (s === 0x64) return FIELD_ENUMS[w[i] >>> 16]?.[w[v]] ?? String(w[v] | 0);
    if (s === 0x65) return "true";
    return undefined; // binary values are not decoded
  };
  /** Named properties of an owner, from the head of its chain; unnamed codes are left out. */
  const properties = (head: number, owner: number) => {
    const out: Record<string, string> = {};
    const seen = new Set<number>();
    let k = head;
    while (k && k !== owner && !seen.has(k)) {
      seen.add(k);
      const i = byKey.get(k);
      if (i === undefined || (type(i) !== 0x03 && type(i) !== 0x30)) break;
      k = w[i + 2];
      if (type(i) !== 0x03) continue;
      const code = w[i] >>> 16;
      const name = code >= 16000 ? userName(code) : PROPERTY_NAMES[code];
      const value = name === undefined ? undefined : propertyValue(i);
      if (value !== undefined && !(name! in out)) out[name!] = value;
    }
    return Object.keys(out).length ? out : undefined;
  };

  // An instance's (0x07) word 2 leads to its 0x06 part, through the part's other instances
  const partOf = (inst: number) => {
    const seen = new Set<number>();
    let k = w[inst + 2];
    while (k && !seen.has(k)) {
      seen.add(k);
      const part = find(k, 0x06);
      if (part !== undefined) return part;
      const next = find(k, 0x07);
      if (next === undefined) return undefined;
      k = w[next + 2];
    }
    return undefined;
  };
  // A part's word 8 heads its 0x03 fields: [03 | code << 16][key][next, the part after the last],
  // in 17.x then [owner][?], then [subtype | length << 16][value]; subtype 0x68 is a string
  const lengthAt = v16 ? 3 : 4;
  const textField = (part: number, code: number) => {
    const f = chain(w[part + 8], w[part + 1], 0x03).find(
      (i) => w[i] >>> 16 === code && (w[i + lengthAt] & 0xff) === 0x68
    );
    if (f === undefined) return undefined;
    const start = (f + lengthAt + (v16 ? 1 : 2)) * 4;
    const len = w[f + lengthAt] >>> 16;
    const end = buf.indexOf(0, start);
    return buf.toString("latin1", start, end >= 0 && end < start + len ? end : start + len);
  };

  // A placed pad's logical pin (word 12, a 0x08: word 5 its 0x11 pin name, whose word 2 is the
  // name) and its binding (word 10, a 0x12 chained through word 2 to its 0x10 gate instance: the
  // slot name in word 7, 6 in g14.04)
  const pinFunction = (p: number) => {
    const out: { pinName?: string; gate?: string } = {};
    const logical = find(w[p + 12], 0x08);
    const named = logical === undefined ? undefined : find(w[logical + 5], 0x11);
    if (named !== undefined && str(w[named + 2])) out.pinName = str(w[named + 2]);
    const seen = new Set<number>();
    let k = w[p + 10];
    while (k && !seen.has(k)) {
      seen.add(k);
      const i = byKey.get(k);
      if (i === undefined) break;
      if (type(i) === 0x10) {
        const slot = str(w[i + (v174 ? 7 : 6)]);
        if (slot) out.gate = slot;
        break;
      }
      if (type(i) !== 0x12) break;
      k = w[i + 2];
    }
    return out;
  };

  // Components: 0x2B footprint definitions (list 9: word 2 name, word 8 next, word 9 first
  // instance), each with a chain of 0x2D instances through word 2 ending at the definition.
  // 0x2D: byte 2 of word 0 the side (1 bottom), rotation in millidegrees and then x and y, its
  // 0x07 instance (holding the refdes and its 0x06 part, whose word 3 is the device type) and its
  // first 0x32 pad.
  const components: BoardComponent[] = [];
  const loosePads: NonNullable<BoardLayout["loosePads"]> = [];
  const refdesOf = new Map<number, string>(); // 0x2D placement or 0x32 pad key -> refdes
  const placedPads = new Set<number>(); // the 0x32 pads of placements, with or without a refdes
  const pinOf = new Map<number, string>(); // 0x32 pad key -> REFDES.PIN
  const pinsByNet = new Map<string, Array<{ refdes: string; pin: string }>>();
  for (const d of list(9, 0x2b, 8)) {
    const packageRef = str(w[d + 2]) ?? "";
    for (const i of chain(w[d + 9], w[d + 1], 0x2d)) {
      const inst = find(w[i + O.instPart], 0x07);
      const refdes = inst === undefined ? undefined : str(w[inst + O.refdes]);
      if (refdes) refdesOf.set(w[i + 1], refdes);
      const part = inst === undefined ? undefined : partOf(inst);
      // side: 0 top; 1 (to g14.09) or 3 (from g14.14) bottom; 2 an embedded part facing down,
      // byte 3 its copper layer
      const bottom = cls(i) !== 0;
      const raw = w[i + O.instRot] / 1000;
      const rot = (raw * Math.PI) / 180;
      const X = i32(i + O.instRot + 1);
      const Y = i32(i + O.instRot + 2);
      const pads: BoardPad[] = [];
      // 0x32 placed pad: word 2 its net chain link, then the next pad and its 0x0D pad
      // definition: word 2 pin name, then (one word later in 17.4) local x, y and the 0x1C
      // padstack key
      for (const p of chain(w[i + O.instPad], 0, 0x32, O.padNext)) {
        placedPads.add(w[p + 1]);
        const pd = find(w[p + O.padDef], 0x0d);
        if (pd === undefined) continue;
        const o = pd + extra;
        const lx = bottom ? -i32(o + 4) : i32(o + 4); // pads are in the footprint's local frame
        const ly = i32(o + 5);
        const ps = padstack(w[o + 6]);
        const geo = ps?.pad(bottom && ps.layers > 1 ? ps.layers - 1 : 0);
        const pin = str(w[pd + 2]) ?? "";
        if (!refdes) {
          // a symbol with no reference designator (a mounting hole, a fiducial): its pads stand alone
          const turn = (w[pd + (v16 ? 9 : extra + 10)] | 0) / 1000;
          loosePads.push({
            x: um(X + lx * Math.cos(rot) - ly * Math.sin(rot)),
            y: um(Y + lx * Math.sin(rot) + ly * Math.cos(rot)),
            rotation: (((bottom ? raw - turn : raw + turn) % 360) + 360) % 360,
            net: netOf.get(w[p + 1]) ?? "",
            mirrored: bottom,
            ...(ps ? { padstack: str(w[padstackAt(w[o + 6])! + 3]) } : {}),
          });
          continue;
        }
        refdesOf.set(w[p + 1], refdes);
        pinOf.set(w[p + 1], `${refdes}.${pin}`);
        const net = netOf.get(w[p + 1]) ?? "";
        const fn = v16 ? {} : pinFunction(p);
        pads.push({
          pin,
          x: um(X + lx * Math.cos(rot) - ly * Math.sin(rot)),
          y: um(Y + lx * Math.sin(rot) + ly * Math.cos(rot)),
          shape: PAD_SHAPES[geo?.shape ?? 0] ?? "polygon",
          width: geo?.width ?? 0,
          height: geo?.height ?? 0,
          drill: ps?.drill ?? 0,
          net,
          ...(ps ? { padstack: str(w[padstackAt(w[o + 6])! + 3]) } : {}),
          ...fn,
        });
        if (net) (pinsByNet.get(net) ?? pinsByNet.set(net, []).get(net)!).push({ refdes, pin });
      }
      if (!refdes) continue;
      const props = {
        ...(part === undefined ? {} : properties(w[part + 8], w[part + 1])),
        ...(v16 || inst === undefined ? {} : properties(w[inst + 9], w[inst + 1])),
        ...(v16 ? {} : properties(w[i + 13], w[i + 1])),
      };
      components.push({
        refdes,
        packageRef,
        deviceType: part === undefined ? undefined : str(w[part + 3]),
        value: part === undefined ? undefined : textField(part, VALUE_FIELD),
        ...(Object.keys(props).length ? { properties: props } : {}),
        x: um(X),
        y: um(Y),
        rotation: bottom ? (360 - raw) % 360 : raw,
        ...(bottom ? { mirrored: true } : {}),
        layer: cls(i) === 2 ? layerName(w[i] >>> 24) : bottom ? bottomLayer : topLayer,
        pads,
      });
    }
  }

  // Segments 0x15/0x16/0x17 (lines) and 0x01 (arcs) chain through word 2 back to their owner (a
  // track, graphic or shape), with word 3 the owner, then width, start and end. An arc's byte 3
  // bit 6 marks it clockwise and the next four words hold its centre as two doubles, high word
  // first.
  const dbl = (i: number) => {
    const b = Buffer.alloc(8);
    b.writeUInt32BE(w[i], 0);
    b.writeUInt32BE(w[i + 1], 4);
    return b.readDoubleBE(0);
  };
  type Piece = { start: [number, number]; end: [number, number]; width: number; arc?: RoutingArc };
  const segments = (owner: number, first: number) => {
    const out: Piece[] = [];
    const seen = new Set<number>();
    let k = first;
    while (k && k !== w[owner + 1] && !seen.has(k)) {
      seen.add(k);
      const s = byKey.get(k);
      if (s === undefined || !SEGMENT_TYPES.has(type(s))) break;
      k = w[s + 2];
      const c = s + O.segWidth;
      out.push({
        start: [um(i32(c + 1)), um(i32(c + 2))],
        end: [um(i32(c + 3)), um(i32(c + 4))],
        width: um(i32(c)),
        ...(type(s) === 0x01
          ? {
              arc: {
                index: 0,
                centerX: um(dbl(c + 5)),
                centerY: um(dbl(c + 7)),
                clockwise: Boolean((w[s] >>> 24) & 0x40),
              },
            }
          : {}),
      });
    }
    return out;
  };

  // Shapes 0x28: its flags in word 5 (word 10 in 16.x), bit 0 filled; its first 0x34 void one
  // word before its first ring segment; from g14.04 its first 0x20 patch set in word 11, each a
  // family of hatch lines chained from its word 3. A void chains to the next through word 2, back to the shape at the end, its
  // ring from word 6 (5 in 16.x). Rectangles 0x24 (outline) and 0x0E (filled) hold two corners
  // before rotation, then the rotation in millidegrees about the first corner seven words on.
  const voids = (shape: number) =>
    chain(w[shape + O.shapeSeg - 1], w[shape + 1], 0x34).flatMap((v) =>
      contours(segments(v, w[v + O.voidSeg]), true)
    );
  const rectangle = (i: number) => {
    const c = i + (type(i) === 0x0e ? O.fillRect : O.rect);
    const [x1, y1, x2, y2] = [0, 1, 2, 3].map((j) => i32(c + j));
    const r = v16 && type(i) === 0x24 ? 0 : ((w[c + 7] | 0) / 1000) * (Math.PI / 180);
    const turn = ([x, y]: number[]): [number, number] => [
      um(x1 + (x - x1) * Math.cos(r) - (y - y1) * Math.sin(r)),
      um(y1 + (x - x1) * Math.sin(r) + (y - y1) * Math.cos(r)),
    ];
    const points = [
      [x1, y1],
      [x2, y1],
      [x2, y2],
      [x1, y2],
      [x1, y1],
    ].map(turn);
    return { points };
  };
  const areaItem = (i: number, layer: string): BoardItem => {
    // the flags word is the 0x28's (8.2); a 0x24 rectangle has none
    const filled =
      type(i) === 0x0e || (type(i) === 0x28 && Boolean(w[i + (v16 ? 10 : 5)] & 1));
    const outline = type(i) === 0x28 ? contours(segments(i, w[i + O.shapeSeg]), true) : [rectangle(i)];
    const holes = type(i) === 0x28 ? voids(i) : [];
    const item: BoardItem = { kind: type(i) === 0x28 ? "shape" : "rectangle", layer, filled };
    item.contours = [...outline, ...holes];
    if (filled)
      item.area =
        Math.round(
          (outline.reduce((a, c) => a + ringArea(c), 0) -
            holes.reduce((a, c) => a + ringArea(c), 0)) /
            1e2
        ) / 1e4;
    else if (type(i) === 0x28) item.width = segments(i, w[i + O.shapeSeg])[0]?.width ?? 0;
    if (!filled && type(i) === 0x28 && !v16) {
      const hatch = chain(w[i + 11], w[i + 1], 0x20).flatMap((set) => segments(set, w[set + 3]));
      if (hatch.length)
        item.hatch = hatch.map((piece) => ({ width: piece.width, ...contours([piece])[0] }));
    }
    return item;
  };
  const copper = new Set<number>();

  // Net geometry. Track 0x05: byte 3 of word 0 its copper layer, then its first segment.
  nets.forEach((net, ni) => {
    net.pins = pinsByNet.get(net.name) ?? [];
    for (const i of netItems[ni]) {
      const t = type(i);
      const layer = layerName(w[i] >>> 24);
      if (t === 0x28 || t === 0x0e) {
        const item = areaItem(i, `ETCH/${layer}`);
        item.net = net.name;
        net.shapes.push(item);
        copper.add(i);
      } else if (t === 0x33) {
        // via: x, y, then its padstack
        const ps = padstack(w[i + O.viaPadstack]);
        const first = ps?.first ?? 0;
        const last = ps && ps.layers > 1 ? first + ps.layers - 1 : etchEntries.length - 1;
        net.vias.push({
          x: um(i32(i + O.viaX)),
          y: um(i32(i + O.viaX + 1)),
          drill: ps?.drill ?? 0,
          span: `DRILL_${copperNumber(first)}-${copperNumber(Math.max(last, first))}`,
          ...(ps ? { padstack: str(w[padstackAt(w[i + O.viaPadstack])! + 3]) } : {}),
        });
      } else if (t === 0x05) {
        let track: BoardTrack | undefined;
        for (const { start, end, width, arc } of segments(i, w[i + O.trackSeg])) {
          const last = track?.points[track.points.length - 1];
          if (!track || track.width !== width || last![0] !== start[0] || last![1] !== start[1]) {
            track = { id: w[i + 1], layer, width, points: [start], arcs: [], length: 0 };
            net.tracks.push(track);
          }
          track.points.push(end);
          if (arc) track.arcs.push({ ...arc, index: track.points.length - 1 });
          else track.length += Math.hypot(end[0] - start[0], end[1] - start[1]);
        }
      }
    }
  });

  // Text 0x30: word 5 its style (byte 0 the 1-based text block, byte 2 the justification, byte 3
  // the mirror flag: 1 up to g14.09, bit 1 later), then x, y and the
  // rotation (words 6 and 9 in 16.x, 10 and 13 in g14.04, one later from g14.09). 0x31: the
  // layer, the 0x30 in word 2, x and y, the length with its NUL in the upper half of word 5,
  // then the characters (one word later from g14.09). Text blocks: the 0x36 table of
  // discriminator 8, rows of 8, 16 or 17 words (16 in g16.01) from word 7, 8 or 9, the character
  // height in word 2.
  const blocksTable = starts.find((i) => type(i) === 0x36 && ((w[i] >>> 16) & 0xffff) === 8);
  const rowWords = v16 ? 8 : f === at("g14.04") || f === at("g16.01") ? 16 : 17;
  const textBlockRow = (block: number) => {
    if (blocksTable === undefined || !block || block > w[blocksTable + (v16 ? 3 : 4)])
      return undefined;
    return blocksTable + (v16 ? 7 : v174 ? 9 : 8) + rowWords * (block - 1);
  };
  const JUSTIFY = { 1: "left", 2: "right", 3: "center" } as const;
  const textItem = (line: number, layer: string): BoardItem => {
    const len = w[line + 5] >>> 16;
    const start = (line + (v174 ? 7 : 6)) * 4;
    const end = buf.indexOf(0, start);
    const item: BoardItem = {
      kind: "text",
      layer,
      text: buf.toString("latin1", start, end >= 0 && end < start + len ? end : start + len),
      x: um(i32(line + 3)),
      y: um(i32(line + 4)),
    };
    const t = find(w[line + 2], 0x30);
    if (t === undefined) return item;
    const style = w[t + 5];
    item.rotation = (w[t + (v16 ? 9 : v174 ? 14 : 13)] | 0) / 1000;
    // a text block row: the character height, width and spacing in words 2 to 4 and the
    // photoplot stroke width in word 7 (8 in the 17-word rows)
    const row = textBlockRow(style & 0xff);
    if (row !== undefined) {
      item.height = um(i32(row + 2));
      item.charWidth = um(i32(row + 3));
      item.spacing = um(i32(row + 4));
      item.lineWidth = um(i32(row + (rowWords === 17 ? 8 : 7)));
    }
    const mirror = style >>> 24;
    item.mirrored = f >= at("g14.14") ? Boolean(mirror & 2) : mirror === 1;
    const justify = JUSTIFY[((style >>> 16) & 0xff) as 1 | 2 | 3];
    if (justify) item.justify = justify;
    return item;
  };

  // Every other drawn item: 0x14 lines, 0x24 and 0x0E rectangles, 0x28 shapes and 0x31 texts. Word
  // 3 is the owner: a placed footprint (0x2D) or pad (0x32) for what a component draws, already in
  // board coordinates; a footprint definition (0x2B) for its template drawing, skipped; otherwise a
  // header list. A text's owner is its 0x30's.
  const items: BoardItem[] = [];
  const defItems = new Map<number, BoardItem[]>(); // 0x2B key -> its template drawing
  // A 16.x 0x30 has no owner word: word 3 is its 0x31. Its owner is where its chain ends, past
  // the texts and properties that share the chain.
  const chainOwner = (text: number) => {
    let at = text;
    for (let hops = 0; hops < starts.length; hops++) {
      const next = byKey.get(w[at + 2]);
      if (next === undefined || (type(next) !== 0x30 && type(next) !== 0x03)) break;
      at = next;
    }
    return w[at + 2];
  };
  for (const i of starts) {
    const t = type(i);
    if (t !== 0x14 && t !== 0x24 && t !== 0x0e && t !== 0x28 && t !== 0x31) continue;
    if (copper.has(i)) continue;
    const ownerAt = t === 0x31 ? find(w[i + 2], 0x30) : i;
    const owner =
      ownerAt === undefined
        ? undefined
        : byKey.get(t === 0x31 && v16 ? chainOwner(ownerAt) : w[ownerAt + 3]);
    // a definition's own drawing, and the pin number of a pad no placement holds
    const def =
      owner === undefined
        ? undefined
        : type(owner) === 0x2b
          ? w[owner + 1]
          : type(owner) === 0x32 && !placedPads.has(w[owner + 1])
            ? 0
            : undefined;
    const layer = layerOf(i);
    if (!layer) continue; // a deleted subclass
    let item: BoardItem;
    if (t === 0x31) item = textItem(i, layer);
    else if (t === 0x14) {
      const pieces = segments(i, w[i + O.graphicSeg]);
      item = { kind: "line", layer, width: pieces[0]?.width ?? 0, contours: contours(pieces) };
    } else item = areaItem(i, layer);
    const refdes = owner === undefined ? undefined : refdesOf.get(w[owner + 1]);
    if (refdes) item.refdes = refdes;
    if (def === undefined) items.push(item);
    else (defItems.get(def) ?? defItems.set(def, []).get(def)!).push(item);
  }

  // Board outline: 0x14 graphics, 0x28 shapes and 0x24 rectangles on BOARD GEOMETRY (class 1)
  // with subclass 0xEA (DESIGN_OUTLINE), else 0xFD (OUTLINE). Board-level items carry their
  // header list's tail in word 3 (list 4 for graphics, lists 7 for shapes and rectangles); items
  // a footprint draws carry its 0x2D instance (or 0x2B definition) there instead. On a board with
  // no board-level outline, the pieces a mechanical symbol (no refdes) draws are read instead.
  const tail = (index: number) => w[(info.listBase >>> 2) + 2 * index];
  // a placed footprint without a refdes: a mechanical symbol
  const mechanical = (key: number) => {
    const i = find(key, 0x2d);
    const inst = i === undefined ? undefined : find(w[i + O.instPart], 0x07);
    return i !== undefined && !(inst !== undefined && str(w[inst + O.refdes]));
  };
  const outlinePieces = (subclass: number, footprint = false) => {
    const out: Piece[] = [];
    for (const i of starts) {
      const t = type(i);
      if ((t !== 0x14 && t !== 0x28 && t !== 0x24) || cls(i) !== 1 || w[i] >>> 24 !== subclass)
        continue;
      const owner = footprint ? mechanical(w[i + 3]) : w[i + 3] === tail(t === 0x14 ? 4 : 7);
      if (!owner) continue;
      if (t === 0x24) {
        const { points } = rectangle(i);
        for (let j = 0; j < 4; j++) out.push({ start: points[j], end: points[j + 1], width: 0 });
      } else out.push(...segments(i, w[i + (t === 0x14 ? O.graphicSeg : O.shapeSeg)]));
    }
    return out;
  };
  const outline = boardOutline(
    contours(
      [
        () => outlinePieces(0xea),
        () => outlinePieces(0xfd),
        () => outlinePieces(0xea, true),
        () => outlinePieces(0xfd, true),
      ].reduce<Piece[]>((found, next) => (found.length ? found : next()), [])
    )
  );

  // Padstacks (list 6). From g14.04: byte 3 of word 0 the first conductor, word 3 the name, byte
  // 2 of word 7 attribute flags (0x20 a plated hole), the conductor count in the lower half of word
  // 11, the drill in word 16, a slot's width and height in words 19 and 20, the drill symbol
  // (width, height, figure, four characters) from word 23 (30 from g15.00). Then 9-word figures
  // from word 48 (56 from g15.00): 21 fixed ones (14 to 17 the soldermask and pastemask, top and
  // bottom) and four per conductor (antipad, thermal, pad, unknown), each [figure | corners << 16,
  // 0, width, height, radius, offset x, offset y, flash name, 0x28 outline]. In 16.x a figure is
  // 7 words, [flash name, figure, width, height, offset x, offset y, 0x28 outline], three per
  // conductor, and the slot's width and height are in words 18 and 19.
  const figure = (c: number): BoardPadFigure | undefined => {
    const code = w[c + shapeAt] & 0xff;
    if (!code || c + 8 >= n) return undefined;
    const f: BoardPadFigure = {
      shape: FIGURES[code] ?? `0x${code.toString(16)}`,
      width: um(i32(c + 2)),
      height: um(i32(c + 3)),
    };
    if (code === 0x05) f.height = f.width;
    const offset = v16 ? c + 4 : c + 5;
    if (i32(offset) || i32(offset + 1))
      [f.offsetX, f.offsetY] = [um(i32(offset)), um(i32(offset + 1))];
    if (!v16 && (code === 0x19 || code === 0x1b || code === 0x1c)) f.radius = um(i32(c + 4));
    if (!v16 && (code === 0x1b || code === 0x1c)) f.corners = (w[c] >>> 16) & 0xf;
    const shape =
      code === 0x16 || code === 0x17 ? find(w[c + (v16 ? 6 : 8)], 0x28) : undefined;
    if (shape !== undefined) f.outline = contours(segments(shape, w[shape + O.shapeSeg]), true);
    return f;
  };
  const padstacks: BoardPadstack[] = list(6, 0x1c).map((p) => {
    const { drill, first, layers: count } = padstack(w[p + 1])!;
    const slots = p + psHeader;
    const fixed = (k: number) => figure(slots + k * compWords);
    const perConductor = (layer: number, k: number) =>
      figure(slots + (psFixed + perLayer * layer + k) * compWords);
    const ps: BoardPadstack = {
      name: str(w[p + 3]) ?? "",
      drill,
      type: !drill
        ? count === 1
          ? "smd"
          : "mechanical"
        : first === 0 && count === etchEntries.length
          ? "through"
          : "blind/buried",
      layers: Array.from({ length: Math.min(count, 256) }, (_, j) => j)
        .filter((j) => etchEntries[first + j]?.copper ?? true)
        .map((j) => ({
          layer: layerName(first + j),
          pad: perConductor(j, 2),
          antipad: perConductor(j, 0),
          thermal: perConductor(j, 1),
        }))
        .map(
          (l) =>
            Object.fromEntries(
              Object.entries(l).filter(([, v]) => v !== undefined)
            ) as BoardPadstack["layers"][number]
        ),
    };
    const slotAt = v16 ? 18 : 19;
    if (i32(p + slotAt + 1) > 0)
      ps.slot = { width: um(i32(p + slotAt)), height: um(i32(p + slotAt + 1)) };
    // the fixed figures the films prove (docs/cadence-brd-format.md, 10.4 and 10.6)
    const masks: Partial<Record<MaskKey, number>> = v16
      ? {
          soldermaskTop: 1,
          soldermaskBottom: 5,
          pastemaskTop: 6,
          // from 16.5 only: no film decides these two on a 16.4 board
          ...(pre165 ? {} : { pastemaskBottom: 7, filmmaskTop: 8 }),
        }
      : { soldermaskTop: 14, soldermaskBottom: 15, pastemaskTop: 16, pastemaskBottom: 17 };
    for (const [k, slot] of Object.entries(masks)) {
      const f = fixed(slot);
      if (f) ps[k as MaskKey] = f;
    }
    if (!v16) {
      // byte 2 of word 7 bit 0x20: a plated hole (Allegro's IPC-2581 export agrees on every hole)
      if (drill) ps.plated = Boolean((w[p + 7] >>> 16) & 0x20);
      // word 8 bit 0x100: the padstack keeps its unconnected pads (docs/cadence-brd-format.md, 10.3)
      if (w[p + 8] & 0x100) ps.unconnectedPads = true;
      const sym = p + (v18 ? 30 : 23);
      if (w[sym + 2] || i32(sym)) {
        const text = buf.toString("latin1", (sym + 3) * 4, (sym + 4) * 4).replace(/\0.*$/s, "");
        ps.drillSymbol = {
          figure: w[sym + 2],
          width: um(i32(sym)),
          height: um(i32(sym + 1)),
          ...(text ? { text } : {}),
        };
      }
      const props = properties(w[p + 6], w[p + 1]);
      if (props) ps.properties = props;
    }
    return ps;
  });

  // Footprint definitions (list 9): byte 2 of word 0 the kind, word 2 the name, its extent in
  // words 4 to 7 and its first 0x0D pin in word 10 (chained through word 3), from g14.04. A pin
  // holds its number in word 2, then (one word later from g14.09) x, y, the padstack and, four
  // words on, the rotation; 16.x pins are read through the first placement's pads.
  const footprints: BoardFootprint[] = list(9, 0x2b, 8).map((d) => {
    const placed = chain(w[d + 9], w[d + 1], 0x2d);
    const pinBlocks = v16
      ? placed.length
        ? chain(w[placed[0] + O.instPad], 0, 0x32, O.padNext).flatMap(
            (p) => find(w[p + O.padDef], 0x0d) ?? []
          )
        : []
      : chain(w[d + 10], w[d + 1], 0x0d, 3);
    const fp: BoardFootprint = {
      name: str(w[d + 2]) ?? "",
      kind: cls(d),
      refdes: placed.flatMap((i) => refdesOf.get(w[i + 1]) ?? []),
      placements: placed.length,
      pins: pinBlocks.map((pd) => {
        const o = pd + extra;
        const ps = padstackAt(w[o + 6]);
        return {
          number: str(w[pd + 2]) ?? "",
          x: um(i32(o + 4)),
          y: um(i32(o + 5)),
          rotation: (w[pd + (v16 ? 9 : extra + 10)] | 0) / 1000,
          ...(ps === undefined ? {} : { padstack: str(w[ps + 3]) }),
        };
      }),
      items: defItems.get(w[d + 1]) ?? [],
    };
    if (!v16 && (i32(d + 4) || i32(d + 6)))
      fp.extent = {
        minX: um(i32(d + 4)),
        minY: um(i32(d + 5)),
        maxX: um(i32(d + 6)),
        maxY: um(i32(d + 7)),
      };
    const props = v16 ? undefined : properties(w[d + 13], w[d + 1]);
    if (props) fp.properties = props;
    return fp;
  });

  // Net properties (word 9 of a 0x1B) and design properties (from header word 0x90, 0x11C from
  // g15.00, owned by the sentinel one word before), from g14.04
  if (!v16) {
    list(5, 0x1b).forEach((ni, k) => {
      const props = properties(w[ni + 9], w[ni + 1]);
      if (props && nets[k]) nets[k].properties = props;
    });
  }
  const designAt = (v18 ? 0x11c : 0x90) >>> 2;
  const design = v16 ? undefined : properties(w[designAt], w[designAt - 1]);

  // Unrouted connections, from g14.04: a 0x23 ratsnest pair names its two pads (words 6 and 8,
  // 5 and 7 in g14.04); byte 3 of word 0 is 1 once the routing connects them
  const byName = new Map(nets.map((x) => [x.name, x]));
  if (!v16)
    for (const i of starts) {
      if (type(i) !== 0x23 || w[i] >>> 24) continue;
      const [a, b] = [w[i + (v174 ? 6 : 5)], w[i + (v174 ? 8 : 7)]];
      const net = byName.get(netOf.get(a) ?? netOf.get(b) ?? "");
      if (net) (net.unrouted ??= []).push([pinOf.get(a) ?? "?", pinOf.get(b) ?? "?"]);
    }

  // DRC markers 0x0A on lists 11 and 22, from g14.04: the layer, point 1 and point 2 (words 5 to 8),
  // the constraint set name (9), the objects in conflict (10, 11) and the check code in the lower
  // half of word 13 (12 in g14.04, the only field that moves). The 0x36 table of discriminator 6
  // holds every check's state: 8-byte items from word 9 (8 in g14.04), the code in the lower half,
  // the state in byte 3.
  const describe = (key: number): string | undefined => {
    const i = byKey.get(key);
    if (i === undefined) return undefined;
    const t = type(i);
    if (t === 0x32) return pinOf.get(key) ?? "pin";
    if (t === 0x1b) return `net ${str(w[i + 3]) ?? ""}`;
    const owner = SEGMENT_TYPES.has(t) ? byKey.get(w[i + 3]) : i; // a segment's track or shape
    const net = owner === undefined ? undefined : netOf.get(w[owner + 1]);
    const kind =
      {
        0x33: "via",
        0x05: "track",
        0x28: "shape",
        0x0e: "rectangle",
        0x24: "rectangle",
        0x14: "line",
        0x31: "text",
        0x2c: "group",
      }[owner === undefined ? t : type(owner)] ?? `0x${t.toString(16)}`;
    const layer = owner !== undefined && type(owner) !== 0x33 ? layerOf(owner) : undefined;
    const refdes = owner === undefined ? undefined : refdesOf.get(w[owner + 3]);
    const where = layer ? ` (${layer.replace(/^ETCH\//, "")})` : "";
    return `${kind}${net ? ` on ${net}` : ""}${refdes ? ` of ${refdes}` : ""}${where}`;
  };
  const markers: BoardDrcMarker[] = v16
    ? []
    : [...list(11, 0x0a), ...list(22, 0x0a)].map((i) => {
        const code = w[i + (v174 ? 13 : 12)] & 0xffff;
        const m: BoardDrcMarker = {
          check: DRC_MODES[code] ?? `0x${code.toString(16)}`,
          x: um(i32(i + 5)),
          y: um(i32(i + 6)),
          objects: [w[i + 10], w[i + 11]].flatMap((k) => (k && describe(k)) || []),
        };
        const layer = layerOf(i);
        if (layer) m.layer = layer.replace(/^DRC ERROR CLASS\//, "");
        if (i32(i + 7) !== i32(i + 5) || i32(i + 8) !== i32(i + 6))
          [m.x2, m.y2] = [um(i32(i + 7)), um(i32(i + 8))];
        const set = str(w[i + 9]);
        if (set) m.constraintSet = set;
        return m;
      });
  const modesTable = v16
    ? undefined
    : starts.find((i) => type(i) === 0x36 && ((w[i] >>> 16) & 0xffff) === 6);
  const checks: BoardLayout["drc"]["checks"] = {};
  if (modesTable !== undefined)
    for (let j = 0; j < w[modesTable + 5]; j++) {
      const item = modesTable + (v174 ? 9 : 8) + 2 * j;
      const name = DRC_MODES[w[item] & 0xffff];
      const state = ["off", "on", "batch"][w[item] >>> 24] as "on" | "off" | "batch" | undefined;
      if (name && state) checks[name] = state;
    }

  // Films (list 14): 0x38 word 4 the name (before g13.15 the name itself, 20 bytes from word
  // 4), word 3 its 0x39, whose word 3 heads a chain of 0x3A entries (through word 2, back to
  // the 0x39), each naming a class and subclass
  const films = list(14, 0x38).map((i) => {
    const block = find(w[i + 3], 0x39);
    const entries = block === undefined ? [] : chain(w[block + 3], w[block + 1], 0x3a);
    const name =
      f < at("g13.15")
        ? buf.toString("latin1", (i + 4) * 4, (i + 9) * 4).replace(/\0.*$/s, "")
        : str(w[i + 4]);
    return {
      name: name ?? "",
      layers: entries.flatMap((e) => layerOf(e) ?? []),
      // byte +0x2E of the 0x39: 0 leaves the unconnected pads of inner layers off the film
      keepsUnconnectedPads: block === undefined || ((w[block + 11] >>> 16) & 0xff) !== 0,
    };
  });

  return {
    copperLayers,
    etchList: etchEntries,
    loosePads,
    layers,
    components,
    nets,
    items,
    footprints,
    padstacks,
    drc: { markers, checks },
    films,
    ...(design ? { properties: design } : {}),
    ...(outline ? { outline } : {}),
  };
};

/**
 * Area enclosed by a closed contour, in square microns: the shoelace sum over its chords, each arc
 * adding the circular segment between its chord and its sweep. An arc whose ends meet is a full
 * circle. The segment depends only on the radius, so ends rounded to whole microns stay exact.
 */
export const ringArea = (c: OutlineContour) => {
  const arcs = new Map(c.arcs?.map((a) => [a.index, a]));
  const pts = c.points;
  let a = 0;
  for (let k = 1; k <= pts.length; k++) {
    const [x1, y1] = pts[k - 1];
    const [x2, y2] = pts[k % pts.length];
    a += x1 * y2 - x2 * y1;
    const arc = k < pts.length ? arcs.get(k) : undefined;
    if (!arc) continue;
    const { centerX: cx, centerY: cy } = arc;
    const r = (Math.hypot(x1 - cx, y1 - cy) + Math.hypot(x2 - cx, y2 - cy)) / 2;
    let d = Math.atan2(y2 - cy, x2 - cx) - Math.atan2(y1 - cy, x1 - cx); // sweep, CCW positive
    if (x1 === x2 && y1 === y2) d = 2 * Math.PI;
    else if (arc.clockwise) d -= d > 0 ? 2 * Math.PI : 0;
    else d += d < 0 ? 2 * Math.PI : 0;
    if (arc.clockwise && d > 0) d = -d;
    a += r * r * (d - Math.sin(d));
  }
  return Math.abs(a) / 2;
};

/**
 * Join outline pieces end to end into contours, closed where the drawing closes. Pieces may be
 * stored in any order and direction; one is reversed (and its arc's direction with it) to
 * continue a contour. A full circle is one arc from a point back to itself.
 */
const contours = (
  pieces: Array<{ start: [number, number]; end: [number, number]; arc?: RoutingArc }>,
  // a shape or void boundary: one closed ring, even when a piece shorter than the tolerance
  // makes an earlier piece seem to close it
  ring = false
) => {
  const same = (a: [number, number], b: [number, number]) =>
    Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1;
  // a shape or void ring is stored end to end and closes on its last piece: one contour, no search
  const last = pieces.length - 1;
  if (
    last > 0 &&
    pieces.every((p, k) => !k || same(pieces[k - 1].end, p.start)) &&
    (ring
      ? same(pieces[last].end, pieces[0].start)
      : pieces.every((p, k) => same(p.end, pieces[0].start) === (k === last)))
  ) {
    const c: OutlineContour = { points: [pieces[0].start, ...pieces.map((p) => p.end)], arcs: [] };
    pieces.forEach((p, k) => p.arc && c.arcs!.push({ ...p.arc, index: k + 1 }));
    return [c];
  }
  const left = [...pieces];
  const out: OutlineContour[] = [];
  while (left.length) {
    const first = left.shift()!;
    const c: OutlineContour = { points: [first.start, first.end], arcs: [] };
    if (first.arc) c.arcs!.push({ ...first.arc, index: 1 });
    const circle = Boolean(first.arc) && same(first.start, first.end);
    while (!circle) {
      const end = c.points[c.points.length - 1];
      if (c.points.length > 2 && same(end, c.points[0])) break;
      const j = left.findIndex((p) => same(p.start, end) || same(p.end, end));
      if (j < 0) break;
      const p = left.splice(j, 1)[0];
      const forward = same(p.start, end);
      c.points.push(forward ? p.end : p.start);
      if (p.arc)
        c.arcs!.push({
          ...p.arc,
          index: c.points.length - 1,
          clockwise: forward ? p.arc.clockwise : !p.arc.clockwise,
        });
    }
    if (!circle && !same(c.points[c.points.length - 1], c.points[0])) c.closed = false;
    out.push(c);
  }
  return out;
};
