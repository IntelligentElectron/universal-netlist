/**
 * An ODB++ job stated as a Universal Board (docs/odbpp-format.md). The matrix gives the
 * layers in the order the board is built, top to bottom; the board step's profile is the
 * outline.
 */

import { OUTLINE_LAYER, uniqueName } from "../naming.js";
import { clean } from "../placement.js";
import type { BoardLayer, BoardPoint, UniversalBoard } from "../universal-board.js";
import { OdbJobError, type OdbJob } from "./job.js";

export interface OdbDocument {
  readonly board: UniversalBoard;
  /** The ODB++ version `misc/info` states, as `major.minor`. */
  readonly version?: string;
  /** The tool that wrote the job, as `misc/info` names it. */
  readonly producer?: string;
  /** The step read, as the matrix names it. */
  readonly step: string;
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

/**
 * Micrometres per unit of a file's coordinates (§4): the file's `UNITS=MM` or `UNITS=INCH`
 * line, or its `U MM` or `U IN` line, and inches where the file has neither.
 */
export const unitsOf = (text: string): number => {
  const stated = /^\s*(?:UNITS\s*=\s*|U\s+)(MM|INCH|IN)\s*$/im.exec(text)?.[1].toUpperCase();
  return stated === "MM" ? 1000 : 25400;
};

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

/** The rows that are no layer of the document: it states parts, holes and cuts under its own keys. */
const NOT_LAYERS = new Set(["COMPONENT", "DRILL", "ROUT"]);

/**
 * The matrix rows that are layers of the document, in the matrix's order. A component
 * row holds the parts placed on a side, and a drill or rout row the holes and the cuts:
 * the document states those under its own keys, so they are no layers of it. A row
 * outside the board (its context is `MISC`), and a row of any other type (a document, a
 * mask that is no solder mask, a conductive paste), is a layer that is only drawn on.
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

interface Area {
  points: BoardPoint[];
  voids?: BoardPoint[][];
}

/**
 * The surfaces of a profile: each island (`OB ... I`) is an area, and each hole
 * (`OB ... H`) a void of the island before it. A contour ends where it began, so its
 * last point is dropped; where the closing step is an arc, the first point carries it.
 */
export const readProfile = (text: string): Area[] => {
  const scale = unitsOf(text);
  const um = (value: string) => clean(Number(value) * scale) || 0;
  const areas: Area[] = [];
  let contour: BoardPoint[] | undefined;
  let hole = false;
  for (const raw of text.split(/\r?\n/)) {
    const [kind, ...f] = raw.split(";")[0].trim().split(/\s+/);
    if (kind === "OB") {
      contour = [[um(f[0]), um(f[1])]];
      hole = f[2]?.toUpperCase() === "H";
    } else if (kind === "OS" && contour) contour.push([um(f[0]), um(f[1])]);
    else if (kind === "OC" && contour)
      contour.push([
        um(f[0]),
        um(f[1]),
        um(f[2]),
        um(f[3]),
        f[4]?.toUpperCase() === "Y" ? "cw" : "ccw",
      ]);
    else if (kind === "OE" && contour) {
      const [first, last] = [contour[0], contour.at(-1)!];
      if (contour.length > 1 && first[0] === last[0] && first[1] === last[1]) {
        contour.pop();
        if (last.length === 5) contour[0] = last;
      }
      if (contour.length >= 2) {
        const island = areas.at(-1);
        if (!hole) areas.push({ points: contour });
        else if (island) (island.voids ??= []).push(contour);
      }
      contour = undefined;
    }
  }
  return areas;
};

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
        ...(outline.length ? { drawings } : {}),
      },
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
