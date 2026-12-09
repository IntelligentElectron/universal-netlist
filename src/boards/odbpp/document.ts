/**
 * An ODB++ job stated as a Universal Board (docs/odbpp-format.md). The matrix gives the
 * layers in the order the board is built, top to bottom; the board step's profile is the
 * outline.
 */

import { OUTLINE_LAYER, uniqueName } from "../naming.js";
import type { BoardLayer, UniversalBoard } from "../universal-board.js";
import { readFeatures, unitsOf, type Features } from "./features.js";
import { figureReader, type LayerUse } from "./figures.js";
import type { Area } from "./symbols.js";
import { OdbJobError, type OdbJob } from "./job.js";

export interface OdbDocument {
  readonly board: UniversalBoard;
  /** The ODB++ version `misc/info` states, as `major.minor`. */
  readonly version?: string;
  /** The tool that wrote the job, as `misc/info` names it. */
  readonly producer?: string;
  /** The step read, as the matrix names it. */
  readonly step: string;
  /** Features the document does not state, counted by cause. */
  readonly leftOut: Readonly<Record<string, number>>;
  /** The steps of the job that repeat another step: panels, which are not read. */
  readonly panels: readonly string[];
}

// =============================================================================
// The two text forms of a job's files (§3)
// =============================================================================

type Fields = Readonly<Record<string, string>>;

/** The `KEY=VALUE` lines of a file, outside any block. Spaces around `=` are allowed. */
export const fieldsOf = (text: string): Fields => {
  const fields: Record<string, string> = {};
  let depth = 0;
  for (const line of text.split(/\r?\n/)) {
    if (/\{\s*$/.test(line)) depth++;
    else if (/^\s*\}/.test(line)) depth--;
    else if (!depth) {
      const pair = /^\s*([A-Za-z_][\w.-]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (pair) fields[pair[1].toUpperCase()] = pair[2];
    }
  }
  return fields;
};

/** The `NAME { KEY=VALUE ... }` blocks of a file, in its order. */
export const blocksOf = (text: string): { kind: string; fields: Fields }[] => {
  const blocks: { kind: string; fields: Record<string, string> }[] = [];
  let open: (typeof blocks)[number] | undefined;
  for (const line of text.split(/\r?\n/)) {
    const head = /^\s*([A-Za-z_][\w-]*)\s*\{\s*$/.exec(line);
    if (head) blocks.push((open = { kind: head[1].toUpperCase(), fields: {} }));
    else if (/^\s*\}/.test(line)) open = undefined;
    else if (open) {
      const pair = /^\s*([A-Za-z_][\w.-]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (pair) open.fields[pair[1].toUpperCase()] = pair[2];
    }
  }
  return blocks;
};

export { unitsOf };

// =============================================================================
// The matrix (§5)
// =============================================================================

interface MatrixRow {
  readonly name: string;
  readonly type: string;
  readonly board: boolean;
  readonly negative: boolean;
  readonly dielectricType?: "core" | "prepreg";
  /** On a drill or rout layer: the layers it starts and ends on. */
  readonly span?: readonly [string, string];
}

export interface OdbMatrix {
  readonly steps: readonly string[];
  readonly rows: readonly MatrixRow[];
}

export const readMatrix = (text: string): OdbMatrix => {
  const blocks = blocksOf(text);
  const order = (key: string) => (a: { fields: Fields }, b: { fields: Fields }) =>
    Number(a.fields[key]) - Number(b.fields[key]);
  const steps = blocks
    .filter((b) => b.kind === "STEP" && b.fields.NAME)
    .sort(order("COL"))
    .map((b) => b.fields.NAME);
  const rows = blocks
    .filter((b) => b.kind === "LAYER" && b.fields.NAME)
    .sort(order("ROW"))
    .map(({ fields }): MatrixRow => {
      // written in capitals by most tools and as `Prepreg` by one
      const kind = (fields.DIELECTRIC_TYPE ?? "").toLowerCase();
      return {
        name: fields.NAME,
        type: (fields.TYPE ?? "").toUpperCase(),
        board: (fields.CONTEXT ?? "").toUpperCase() === "BOARD",
        negative: (fields.POLARITY ?? "").toUpperCase() === "NEGATIVE",
        ...(kind === "core" || kind === "prepreg" ? { dielectricType: kind } : {}),
        ...(fields.START_NAME && fields.END_NAME
          ? { span: [fields.START_NAME, fields.END_NAME] as const }
          : {}),
      };
    });
  return { steps, rows };
};

const LAYER_TYPE: Readonly<Record<string, BoardLayer["type"]>> = {
  SIGNAL: "copper",
  POWER_GROUND: "copper",
  MIXED: "copper",
  DIELECTRIC: "dielectric",
  SOLDER_MASK: "soldermask",
  SOLDER_PASTE: "paste",
  SILK_SCREEN: "silkscreen",
};

/** The rows that are no layer of the document: it states parts and holes under its own keys. */
const NOT_LAYERS = new Set(["COMPONENT", "DRILL"]);

/** How the features of a row are stated (§9). */
const useOf = (row: MatrixRow): LayerUse | undefined => {
  if (row.type === "COMPONENT") return undefined;
  if (row.type === "DRILL") return "drill";
  const type = row.board ? LAYER_TYPE[row.type] : undefined;
  // the figures of a negative layer are copper removed: they are drawn on it
  if (type === "copper") return row.negative ? "drawn" : "copper";
  return type === "soldermask" || type === "paste" ? "pads" : "drawn";
};

/**
 * The matrix rows that are layers of the document, in the matrix's order. A component
 * row holds the parts placed on a side and a drill row the holes: the document states
 * those under its own keys, so they are no layers of it. A row outside the board (its
 * context is `MISC`), and a row of any other type (a rout layer, whose lines are the
 * cuts; a document; a mask that is no solder mask; a conductive paste), is a layer that
 * is only drawn on.
 */
export const layersOf = (matrix: OdbMatrix): BoardLayer[] => {
  const layers: BoardLayer[] = [];
  for (const row of matrix.rows) {
    if (NOT_LAYERS.has(row.type)) continue;
    const type = (row.board && LAYER_TYPE[row.type]) || "drawing";
    layers.push({
      name: row.name,
      type,
      ...(type === "dielectric" && row.dielectricType
        ? { dielectricType: row.dielectricType }
        : {}),
      ...(type === "copper" && row.type === "POWER_GROUND" ? { plane: true as const } : {}),
      ...(type === "copper" && row.type === "MIXED" ? { use: "mixed" as const } : {}),
      ...(type === "copper" && row.negative ? { negative: true as const } : {}),
    });
  }
  // The matrix runs from the top of the board to the bottom: a mask, paste or silkscreen
  // above the first copper layer is on the top side and one below the last on the bottom.
  const copper = layers.flatMap((layer, i) => (layer.type === "copper" ? [i] : []));
  const pair = (a: BoardLayer | undefined, b: BoardLayer | undefined) => {
    if (!a || !b || a === b) return;
    a.opposite = b.name;
    b.opposite = a.name;
  };
  if (copper.length) {
    const [first, last] = [copper[0], copper.at(-1)!];
    pair(layers[first], layers[last]);
    for (const type of ["soldermask", "paste", "silkscreen"] as const) {
      const above = layers.filter((layer, i) => layer.type === type && i < first);
      const below = layers.filter((layer, i) => layer.type === type && i > last);
      if (above.length === 1 && below.length === 1) pair(above[0], below[0]);
    }
  }
  return layers;
};

// =============================================================================
// The profile (§6)
// =============================================================================

/**
 * The surfaces of a profile: each island (`OB ... I`) is an area, and each hole
 * (`OB ... H`) a void of the island before it. A profile is a features file of one surface.
 */
export const readProfile = (text: string): Area[] =>
  readFeatures(text).features.flatMap((feature) =>
    feature.kind === "surface"
      ? feature.islands.map(({ points, holes }) => ({
          points,
          ...(holes.length ? { voids: holes } : {}),
        }))
      : []
  );

// =============================================================================
// The job as a document
// =============================================================================

/** The tool that wrote the job: `ODB_SOURCE`, with the version where `SAVE_APP` adds one to the same name. */
const producerOf = (info: Fields): string | undefined => {
  const source = info.ODB_SOURCE?.trim();
  if (!source) return undefined;
  const app = info.SAVE_APP?.trim() ?? "";
  return app.length > source.length && app.toLowerCase().startsWith(source.toLowerCase())
    ? app
    : source;
};

/** Read a job as a Universal Board, or return an error message. `name` is how the message names the job. */
export const readOdbDocument = async (job: OdbJob, name: string): Promise<OdbDocument | string> => {
  try {
    const matrixText = await job.text("matrix/matrix");
    if (matrixText === undefined) return `'${name}' holds no ODB++ job: it has no 'matrix/matrix'`;
    const matrix = readMatrix(matrixText);
    if (!matrix.steps.length)
      return `'${name}' is an ODB++ job with no step: it describes no board`;

    // a step that repeats another is a panel of it (§7)
    const panels: string[] = [];
    for (const step of matrix.steps) {
      const header = await job.text(`steps/${step}/stephdr`);
      if (header && blocksOf(header).some((block) => block.kind === "STEP-REPEAT"))
        panels.push(step);
    }
    const boards = matrix.steps.filter((step) => !panels.includes(step));
    if (boards.length !== 1)
      return boards.length
        ? `'${name}' is an ODB++ job with ${boards.length} steps that could each be the board (${boards.join(", ")}), and it does not say which one is. This tool reads a job that has one board step.`
        : `'${name}' is an ODB++ job whose steps (${matrix.steps.join(", ")}) each repeat another: it has no board step to read`;
    const step = boards[0];

    const layers = layersOf(matrix);
    const profile = await job.text(`steps/${step}/profile`);
    const outline = profile === undefined ? [] : readProfile(profile);
    const drawings: NonNullable<UniversalBoard["drawings"]> = {};
    if (outline.length) {
      const layer = uniqueName(OUTLINE_LAYER, new Set(layers.map((l) => l.name)));
      layers.push({ name: layer, type: "outline" });
      drawings[layer] = outline;
    }

    // the user symbols of the job, each a features file of its own
    const userSymbols = new Map<string, Features>();
    for (const file of job.names) {
      const symbol = /^symbols\/([^/]+)\/features$/.exec(file)?.[1];
      if (symbol) userSymbols.set(symbol, readFeatures((await job.text(file))!));
    }
    const reader = figureReader((symbol) => userSymbols.get(symbol.toLowerCase()));
    for (const row of matrix.rows) {
      const use = useOf(row);
      const text = use && (await job.text(`steps/${step}/layers/${row.name}/features`));
      if (text) reader.add(readFeatures(text), use, row.name);
    }
    const { tracks, pours, vias, padstacks, leftOut } = reader.figures;
    for (const [layer, drawn] of Object.entries(reader.figures.drawings))
      drawings[layer] = drawings[layer] ? drawings[layer].concat(drawn) : drawn;
    const copper = {
      ...(tracks.length ? { tracks } : {}),
      ...(vias.length ? { vias } : {}),
      ...(pours.length ? { pours } : {}),
    };

    const info = fieldsOf((await job.text("misc/info")) ?? "");
    const version =
      info.ODB_VERSION_MAJOR && info.ODB_VERSION_MINOR
        ? `${info.ODB_VERSION_MAJOR}.${info.ODB_VERSION_MINOR}`
        : undefined;
    const producer = producerOf(info);
    return {
      board: {
        layers,
        nets: {},
        components: {},
        ...(Object.keys(padstacks).length ? { padstacks } : {}),
        ...(Object.keys(copper).length ? { copper: { "": copper } } : {}),
        ...(Object.keys(drawings).length ? { drawings } : {}),
      },
      leftOut,
      ...(version ? { version } : {}),
      ...(producer ? { producer } : {}),
      step,
      panels,
    };
  } catch (error) {
    if (error instanceof OdbJobError)
      return `'${name}' could not be read as an ODB++ job: ${error.message}`;
    throw error;
  }
};
