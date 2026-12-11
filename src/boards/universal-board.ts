/**
 * Universal Board: the one board document every board reader fills.
 *
 * docs/schemas/universal-board.md is the reference. The zod schemas below are the
 * schema: the page's JSON Schema is generated from them and a test keeps the two
 * equal. A document is validated in two steps: its shape, then the references
 * between its keys (every layer, footprint and padstack named exists).
 *
 * Lengths are micrometres, exact to the resolution of the original file, angles are degrees
 * counterclockwise, and the board is seen from the top.
 */

import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalize } from "../parsers/universal/reader.js";
import { PIN_TYPES, type NetConnections } from "../types.js";
import { UNIVERSAL_BOARD_SCHEMA_VERSION } from "../universal-format.js";

export { UNIVERSAL_BOARD_SCHEMA_VERSION } from "../universal-format.js";

export const LAYER_TYPES = [
  "copper",
  "dielectric",
  "soldermask",
  "paste",
  "silkscreen",
  "outline",
  "drawing",
] as const;

/** The rule values that are one number, or one number per layer. */
export const NUMERIC_RULES = [
  "trackWidth",
  "minTrackWidth",
  "maxTrackWidth",
  "clearance",
  "diffPairWidth",
  "diffPairGap",
  "minDiffPairWidth",
  "maxDiffPairWidth",
  "minDiffPairGap",
  "maxDiffPairGap",
  "maxUncoupledLength",
  "minNeckWidth",
  "maxNeckLength",
  "diffPairNeckGap",
  "impedance",
  "minLength",
  "maxLength",
  "tolerance",
] as const;

const name = z.string().min(1);
const length = z.number();
const size = length.positive();
// Zero is a line the file draws with no stated width.
const stroke = length.nonnegative();
const angle = z.number();

const point = z.union([
  z.tuple([length, length]),
  z.tuple([length, length, length, length, z.enum(["cw", "ccw"])]),
]);
const points = z.array(point).min(2).meta({ id: "Points" });
const voids = z.array(points).min(1).meta({ id: "Voids" });

const origin = z.union([
  z.strictObject({ type: z.literal("native") }),
  z.strictObject({
    type: z.literal("vendor"),
    source: z.strictObject({
      vendor: name,
      // Absent where the board is a folder of files, which has no extension.
      fileType: z
        .string()
        .regex(/^\.[a-z0-9][a-z0-9_+-]*$/)
        .optional(),
      formatVersion: name.optional(),
      // The tool that wrote the file, where the file names it.
      producer: name.optional(),
    }),
  }),
]);

const metadata = z.strictObject({
  generatedAt: z.iso.datetime(),
  boardHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  origin,
  // What the source file holds that the document does not state, in a sentence each.
  notes: z.strictObject({ board: z.string().optional(), rules: z.string().optional() }).optional(),
});

const layer = z.strictObject({
  name,
  type: z.enum(LAYER_TYPES),
  thickness: length.nonnegative().optional(),
  material: name.optional(),
  dielectricConstant: z.number().positive().optional(),
  lossTangent: z.number().nonnegative().optional(),
  // On a dielectric: a cured core or a prepreg that bonds two of them.
  dielectricType: z.enum(["core", "prepreg"]).optional(),
  plane: z.literal(true).optional(),
  // On a copper layer: the word its file labels it with, where that is not `signal`.
  use: z.enum(["power", "mixed", "jumper"]).optional(),
  // The figures on a negative layer are copper removed.
  negative: z.literal(true).optional(),
  // On a copper layer: a pad of a pin or via that nothing of its net touches is not drawn.
  unconnectedPads: z.literal(false).optional(),
  opposite: name.optional(),
});

const properties = z.record(name, z.string()).meta({ id: "Properties" });

const nets = z.record(name, z.record(name, z.union([name, z.array(name).min(1)])));

const cap = z.enum(["square", "flat"]).optional();
const line = z.strictObject({ points, width: stroke, cap });
const area = z.strictObject({ points, voids: voids.optional() });
const text = z.strictObject({
  text: z.string().min(1),
  x: length,
  y: length,
  height: size,
  rotation: angle.optional(),
  // What the file states about how the text is set.
  charWidth: size.optional(),
  lineWidth: stroke.optional(),
  spacing: length.optional(),
  mirrored: z.literal(true).optional(),
  justify: z.enum(["left", "center", "right"]).optional(),
  font: name.optional(),
  // The lines and areas that draw the text as the original tool draws it.
  shapes: z.array(z.union([line, area])).optional(),
});
const drawings = z.record(name, z.array(z.union([line, area, text]))).meta({ id: "Drawings" });

/** What a board file says of a component's pin: the name its symbol gives it, and its electrical type. */
const pin = z.strictObject({
  name: z.string().optional(),
  type: z.enum(PIN_TYPES).optional(),
  noConnect: z.literal(true).optional(),
});

const component = z.strictObject({
  footprint: name,
  layer: name,
  x: length,
  y: length,
  rotation: angle,
  properties: properties.optional(),
  pins: z.record(name, pin).optional(),
});

const footprint = z.strictObject({
  pads: z.array(
    z.strictObject({
      pin: name.optional(),
      x: length,
      y: length,
      rotation: angle.optional(),
      padstack: name,
    })
  ),
  drawings: drawings.optional(),
  // Groups of pin numbers the footprint joins on purpose: a net tie.
  netTies: z.array(z.array(name).min(2)).optional(),
});

const offset = { x: length.optional(), y: length.optional(), rotation: angle.optional() };
const pad = z.union([
  z.strictObject({ shape: z.literal("circle"), width: size, ...offset }),
  z.strictObject({ shape: z.enum(["rectangle", "oval"]), width: size, height: size, ...offset }),
  z.strictObject({
    shape: z.literal("roundrect"),
    width: size,
    height: size,
    radius: size,
    ...offset,
  }),
  z.strictObject({ shape: z.literal("polygon"), points, voids: voids.optional(), ...offset }),
]);

const padsByLayer = z.record(name, pad).meta({ id: "PadsByLayer" });

const padstack = z.strictObject({
  drill: size.optional(),
  slot: z.strictObject({ width: size, height: size, rotation: angle.optional() }).optional(),
  square: z.literal(true).optional(),
  plated: z.literal(false).optional(),
  // Its pads are drawn on a layer with `unconnectedPads: false` whether or not anything connects them.
  unconnectedPads: z.literal(true).optional(),
  pads: padsByLayer,
  // Drawn on a negative layer: the antipad where the pin is off the plane's net, the thermal where it is on it.
  antipads: padsByLayer.optional(),
  thermals: padsByLayer.optional(),
});

const netCopper = z.strictObject({
  tracks: z.array(z.strictObject({ layer: name, width: stroke, points, cap })).optional(),
  vias: z
    .array(z.strictObject({ x: length, y: length, rotation: angle.optional(), padstack: name }))
    .optional(),
  pours: z.array(z.strictObject({ layer: name, points, voids: voids.optional() })).optional(),
});

const ruleValue = z.union([z.number(), z.record(name, z.number())]).meta({ id: "RuleValue" });
const ruleValues = {
  ...(Object.fromEntries(NUMERIC_RULES.map((rule) => [rule, ruleValue.optional()])) as Record<
    (typeof NUMERIC_RULES)[number],
    z.ZodOptional<typeof ruleValue>
  >),
  viaPadstacks: z.array(name).optional(),
  properties: properties.optional(),
};
const netNames = z.array(name);
const pairSide = z.union([name, netNames.min(1)]).meta({ id: "PairSide" });

const rules = z.strictObject({
  defaults: z.strictObject(ruleValues).optional(),
  netClasses: z.record(name, z.strictObject({ nets: netNames, ...ruleValues })).optional(),
  nets: z.record(name, z.strictObject(ruleValues)).optional(),
  diffPairs: z
    .record(name, z.strictObject({ positive: pairSide, negative: pairSide, ...ruleValues }))
    .optional(),
  matchGroups: z.record(name, z.strictObject({ nets: netNames, ...ruleValues })).optional(),
});

/** The shape of a version 1 `*.board.json` document. */
export const universalBoardDocumentSchema = z.strictObject({
  universalBoardSchemaVersion: z.literal(1),
  metadata,
  layers: z.array(layer),
  nets,
  components: z.record(name, component),
  footprints: z.record(name, footprint).optional(),
  padstacks: z.record(name, padstack).optional(),
  // The empty name holds the copper that belongs to no net.
  copper: z.record(z.string(), netCopper).optional(),
  drawings: drawings.optional(),
  rules: rules.optional(),
  netProperties: z.record(name, z.record(name, z.string())).optional(),
});

export type UniversalBoardDocument = z.infer<typeof universalBoardDocumentSchema>;
export type UniversalBoardMetadata = UniversalBoardDocument["metadata"];
export type UniversalBoardOrigin = UniversalBoardMetadata["origin"];

/** A board as the readers build it and the tools read it: the document without its envelope. */
export type UniversalBoard = Omit<
  UniversalBoardDocument,
  "universalBoardSchemaVersion" | "metadata" | "nets"
> & { nets: NetConnections };

export type BoardLayer = UniversalBoard["layers"][number];
export type BoardPoint = z.infer<typeof point>;
export type BoardComponent = UniversalBoard["components"][string];
export type BoardFootprint = NonNullable<UniversalBoard["footprints"]>[string];
export type BoardPadstack = NonNullable<UniversalBoard["padstacks"]>[string];
export type BoardPad = BoardPadstack["pads"][string];
export type BoardNetCopper = NonNullable<UniversalBoard["copper"]>[string];
export type BoardDrawings = NonNullable<UniversalBoard["drawings"]>;
export type BoardRules = NonNullable<UniversalBoard["rules"]>;
export type BoardRuleValues = NonNullable<BoardRules["defaults"]>;

/** A file that is not a valid Universal Board. The message names the defect. */
export class UniversalBoardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UniversalBoardError";
  }
}

type Fail = (message: string) => never;

/**
 * Check the references between a board's keys; `fail` is called on the first that
 * does not resolve. A reference designator in `nets` with no entry in `components`
 * is valid: it is a part the board has not placed.
 */
const checkReferences = (board: UniversalBoard, fail: Fail): void => {
  const layers = new Map<string, BoardLayer>();
  for (const entry of board.layers) {
    if (layers.has(entry.name)) fail(`layer '${entry.name}' is listed twice`);
    layers.set(entry.name, entry);
  }
  const padstacks = board.padstacks ?? {};
  const footprints = board.footprints ?? {};
  const layerOf = (layerName: string, where: string): BoardLayer =>
    layers.get(layerName) ??
    fail(`${where} names layer '${layerName}', which is not in \`layers\``);
  const padstackOf = (padstackName: string, where: string): void => {
    if (!Object.hasOwn(padstacks, padstackName)) {
      fail(`${where} names padstack '${padstackName}', which is not in \`padstacks\``);
    }
  };
  const drawingLayers = (drawn: BoardDrawings | undefined, where: string): void => {
    for (const layerName of Object.keys(drawn ?? {})) layerOf(layerName, where);
  };
  const ruleLayers = (values: BoardRuleValues | undefined, where: string): void => {
    if (!values) return;
    for (const rule of NUMERIC_RULES) {
      const value = values[rule];
      if (typeof value !== "object") continue;
      for (const layerName of Object.keys(value)) layerOf(layerName, `${where} rule '${rule}'`);
    }
    for (const via of values.viaPadstacks ?? []) padstackOf(via, `${where} rule 'viaPadstacks'`);
  };

  for (const entry of board.layers) {
    if (entry.opposite !== undefined) layerOf(entry.opposite, `layer '${entry.name}'`);
    if (entry.unconnectedPads !== undefined && entry.type !== "copper") {
      fail(`layer '${entry.name}' states \`unconnectedPads\` and is not a copper layer`);
    }
  }
  for (const [padstackName, stack] of Object.entries(padstacks)) {
    for (const byLayer of [stack.pads, stack.antipads ?? {}, stack.thermals ?? {}]) {
      for (const layerName of Object.keys(byLayer))
        layerOf(layerName, `padstack '${padstackName}'`);
    }
  }
  for (const [footprintName, body] of Object.entries(footprints)) {
    for (const footprintPad of body.pads) {
      padstackOf(footprintPad.padstack, `footprint '${footprintName}'`);
    }
    drawingLayers(body.drawings, `footprint '${footprintName}'`);
    const padPins = new Set(body.pads.map((p) => p.pin));
    for (const pin of (body.netTies ?? []).flat())
      if (!padPins.has(pin))
        fail(`footprint '${footprintName}' ties pin '${pin}', which none of its pads has`);
  }
  const pins = new Map<string, Set<string>>();
  for (const [refdes, placed] of Object.entries(board.components)) {
    if (layerOf(placed.layer, `component '${refdes}'`).type !== "copper") {
      fail(`component '${refdes}' is on layer '${placed.layer}', which is not a copper layer`);
    }
    if (!Object.hasOwn(footprints, placed.footprint)) {
      fail(
        `component '${refdes}' names footprint '${placed.footprint}', which is not in \`footprints\``
      );
    }
    pins.set(refdes, new Set(footprints[placed.footprint].pads.map((p) => p.pin ?? "")));
  }
  for (const [net, members] of Object.entries(board.nets)) {
    for (const [refdes, netPins] of Object.entries(members)) {
      const placedPins = pins.get(refdes);
      if (!placedPins) continue;
      for (const pin of netPins) {
        if (!placedPins.has(pin)) {
          fail(
            `net '${net}' lists ${refdes}.${pin}, but footprint ` +
              `'${board.components[refdes].footprint}' has no pad with pin '${pin}'`
          );
        }
      }
    }
  }
  for (const [net, conductors] of Object.entries(board.copper ?? {})) {
    const where = net ? `copper of net '${net}'` : "copper of no net";
    for (const track of conductors.tracks ?? []) layerOf(track.layer, where);
    for (const pour of conductors.pours ?? []) layerOf(pour.layer, where);
    for (const via of conductors.vias ?? []) padstackOf(via.padstack, where);
  }
  drawingLayers(board.drawings, "`drawings`");
  for (const net of Object.keys(board.netProperties ?? {})) {
    if (!Object.hasOwn(board.nets, net)) {
      fail(`\`netProperties\` names net '${net}', which is not in \`nets\``);
    }
  }
  ruleLayers(board.rules?.defaults, "`rules.defaults`");
  for (const group of ["netClasses", "nets", "diffPairs", "matchGroups"] as const) {
    for (const [ruleName, values] of Object.entries(board.rules?.[group] ?? {})) {
      ruleLayers(values, `\`rules.${group}\` entry '${ruleName}'`);
    }
  }
};

/**
 * Hash the content of a board: every key but the schema version and `metadata`,
 * with object keys in a fixed order.
 */
export const calculateUniversalBoardHash = (board: UniversalBoard): string =>
  `sha256:${createHash("sha256")
    .update(JSON.stringify(canonicalize(board)), "utf8")
    .digest("hex")}`;

/** One schema version's reader and writer. Older codecs stay registered when a version is added. */
interface UniversalBoardSchemaCodec {
  read(raw: unknown, fail: Fail): UniversalBoard;
  write(
    board: UniversalBoard,
    generatedAt: string,
    origin: UniversalBoardOrigin,
    notes?: UniversalBoardMetadata["notes"]
  ): UniversalBoardDocument;
}

const BOARD_KEYS = [
  "layers",
  "nets",
  "components",
  "footprints",
  "padstacks",
  "copper",
  "drawings",
  "rules",
  "netProperties",
] as const satisfies readonly (keyof UniversalBoard)[];

const VERSION_1: UniversalBoardSchemaCodec = {
  read(raw: unknown, fail: Fail): UniversalBoard {
    const parsed = universalBoardDocumentSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const at = issue.path.length ? `\`${issue.path.join(".")}\`: ` : "";
      fail(`${at}${issue.message}`);
    }
    // The file's own object, with its keys in the file's order: the schema only checks it.
    const {
      universalBoardSchemaVersion: _version,
      metadata: meta,
      nets: rawNets,
      ...rest
    } = raw as UniversalBoardDocument;
    const board: UniversalBoard = {
      ...rest,
      nets: Object.fromEntries(
        Object.entries(rawNets).map(([net, members]) => [
          net,
          Object.fromEntries(
            Object.entries(members).map(([refdes, pin]) => [
              refdes,
              typeof pin === "string" ? [pin] : pin,
            ])
          ),
        ])
      ),
    };
    checkReferences(board, fail);
    if (meta.boardHash !== calculateUniversalBoardHash(board)) {
      fail("`metadata.boardHash` does not match the board's content");
    }
    return board;
  },
  write(board, generatedAt, boardOrigin, notes) {
    // Only the schema's keys, in the order its page lists them, whatever the board object holds.
    const content = Object.fromEntries(
      BOARD_KEYS.filter((key) => board[key] !== undefined).map((key) => [key, board[key]])
    ) as UniversalBoard;
    return {
      universalBoardSchemaVersion: 1,
      metadata: {
        generatedAt,
        boardHash: calculateUniversalBoardHash(content),
        origin: boardOrigin,
        ...(notes ? { notes } : {}),
      },
      ...content,
    };
  },
};

/** Every on-disk schema version this build reads and writes. Never replace an entry; add one. */
const SCHEMA_CODECS: ReadonlyMap<number, UniversalBoardSchemaCodec> = new Map([[1, VERSION_1]]);

export const SUPPORTED_UNIVERSAL_BOARD_SCHEMA_VERSIONS: readonly number[] = Object.freeze(
  [...SCHEMA_CODECS.keys()].sort((a, b) => a - b)
);

const throwing =
  (source: string): Fail =>
  (message) => {
    throw new UniversalBoardError(`${source}: ${message}`);
  };

/** Validate a parsed JSON value as a Universal Board. `source` names the file in errors. */
export const validateUniversalBoard = (raw: unknown, source = "board"): UniversalBoard => {
  const fail = throwing(source);
  const version = (raw as { universalBoardSchemaVersion?: unknown } | null)
    ?.universalBoardSchemaVersion;
  if (version === undefined) fail("not a Universal Board: missing `universalBoardSchemaVersion`");
  const codec = SCHEMA_CODECS.get(version as number);
  if (!codec) {
    return fail(
      `unsupported Universal Board schema version ${JSON.stringify(version)}; supported: ` +
        SUPPORTED_UNIVERSAL_BOARD_SCHEMA_VERSIONS.join(", ")
    );
  }
  return codec.read(raw, fail);
};

/** The file name ending of a Universal Board, in any letter case. */
export const isUniversalBoardFile = (filePath: string): boolean =>
  filePath.toLowerCase().endsWith(".board.json");

/** Parse JSON text as a Universal Board. `source` names the file in errors. */
export const parseUniversalBoard = (text: string, source = "board"): UniversalBoard => {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throwing(source)(`not valid JSON (${error instanceof Error ? error.message : String(error)})`);
  }
  return validateUniversalBoard(raw, source);
};

export interface UniversalBoardSerializationOptions {
  /** Defaults to now. Pass a fixed time for a reproducible document. */
  generatedAt?: Date;
  /** Defaults to a board written as a Universal Board. */
  origin?: UniversalBoardOrigin;
  /** What the source file holds that the document does not state. */
  notes?: UniversalBoardMetadata["notes"];
}

/**
 * Add the current schema envelope to a board. The board is checked first, so a
 * reader cannot write a document that would be refused when read back.
 */
export const toUniversalBoardDocument = (
  board: UniversalBoard,
  options: UniversalBoardSerializationOptions = {}
): UniversalBoardDocument => {
  const codec = SCHEMA_CODECS.get(UNIVERSAL_BOARD_SCHEMA_VERSION)!;
  const document = codec.write(
    board,
    (options.generatedAt ?? new Date()).toISOString(),
    options.origin ?? { type: "native" },
    options.notes
  );
  codec.read(document, throwing("board"));
  return document;
};

/** Serialize a board as the text of a `*.board.json` file. */
export const serializeUniversalBoard = (
  board: UniversalBoard,
  options: UniversalBoardSerializationOptions = {}
): string => JSON.stringify(toUniversalBoardDocument(board, options), null, 2) + "\n";

/** The JSON Schema of the current version, as docs/schemas/universal-board.md prints it. */
export const universalBoardJsonSchema = (): unknown =>
  z.toJSONSchema(universalBoardDocumentSchema, { target: "draft-7" });
