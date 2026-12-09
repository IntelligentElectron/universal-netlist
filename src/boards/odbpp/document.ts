/**
 * An ODB++ job stated as a Universal Board (docs/odbpp-format.md). The matrix gives the
 * layers in the order the board is built, top to bottom; the board step's profile is the
 * outline.
 */

import { componentName, footprintName, OUTLINE_LAYER, uniqueName } from "../naming.js";
import { clean, placer } from "../placement.js";
import type { BoardLayer, UniversalBoard } from "../universal-board.js";
import { readComponents, readEda } from "./eda.js";
import { readFeatures, unitsOf, type Features } from "./features.js";
import {
  figureReader,
  mirrorStack,
  padGroup,
  stacksOf,
  type LayerUse,
  type Owner,
  type PadGroup,
  type PlacedStack,
  withoutQuarterTurn,
} from "./figures.js";
import { inArea, planeCopper } from "../plane.js";
import { readRout, type Rout } from "./rout.js";
import { layerStackup } from "./stackup.js";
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
  /** Whether the step holds net data: without it the document states no net and no component. */
  readonly netData: boolean;
  /** The split planes with pieces of copper whose net the job does not settle: how many of how many. */
  readonly splitPlanes: readonly { layer: string; areas: number; unnamed: number }[];
  /** The negative layers whose copper could not be worked out: their pour is the outline. */
  readonly wholePlanes: readonly string[];
  /** The rout layers whose path around the board is not the profile, with the difference. */
  readonly cutEdges: readonly ({ layer: string } & NonNullable<Rout["edge"]>)[];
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
  if (type === "copper") return row.negative ? "negative" : "copper";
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
    // turned over, the board's copper layers come in the reverse order
    copper.forEach((at, i) => pair(layers[at], layers[copper[copper.length - 1 - i]]));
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

/** The name the net data gives the features of no net. */
const NO_NET = "$NONE$";

const turned = (rotation: number): number => clean(((rotation % 360) + 360) % 360);
/** A length of a footprint, to a hundredth of a micrometre: two files of a job round the same point apart by less. */
const nm = (value: number): number => Math.round(value * 100) / 100 || 0;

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
    // each layer's thickness and material, from its attributes (§16)
    const jobUnit = unitsOf((await job.text("misc/info")) ?? "");
    const dielectrics = layers.some((layer) => layer.type === "dielectric");
    for (const layer of layers) {
      const attrlist = await job.text(`steps/${step}/layers/${layer.name}/attrlist`);
      if (attrlist) Object.assign(layer, layerStackup(layer.type, attrlist, jobUnit, dielectrics));
    }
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
    // whose each feature is, by the layer's name and the feature's place in its file (§13)
    const edaText = await job.text(`steps/${step}/eda/data`);
    const eda = edaText === undefined ? undefined : readEda(edaText);
    const owners = new Map<string, Map<number, Owner>>();
    const viaGroups: { net: string; group: PadGroup }[] = [];
    const pinGroups = new Map<string, PadGroup>();
    const pinNets = new Map<PadGroup, string>();
    const netName = (name: string | undefined) => (!name || name === NO_NET ? "" : name);
    for (const net of eda?.nets ?? []) {
      const name = netName(net.name);
      for (const subnet of net.subnets) {
        let group: PadGroup | undefined;
        if (subnet.kind === "via") viaGroups.push({ net: name, group: (group = padGroup()) });
        else if (subnet.kind === "pin") {
          const key = `${subnet.side} ${subnet.component} ${subnet.pin}`;
          if (!pinGroups.has(key)) pinGroups.set(key, padGroup());
          group = pinGroups.get(key)!;
          pinNets.set(group, name);
        }
        for (const ref of subnet.features) {
          const layer = ref.layer.toLowerCase();
          if (!owners.has(layer)) owners.set(layer, new Map());
          owners.get(layer)!.set(ref.feature, { net: name, ...(group ? { group } : {}) });
        }
      }
    }

    const reader = figureReader((symbol) => userSymbols.get(symbol.toLowerCase()));
    const cutEdges: OdbDocument["cutEdges"][number][] = [];
    for (const row of matrix.rows) {
      const use = useOf(row);
      const text = use && (await job.text(`steps/${step}/layers/${row.name}/features`));
      const owned = owners.get(row.name.toLowerCase());
      if (!text) continue;
      if (row.type !== "ROUT") {
        reader.add(readFeatures(text), use, row.name, (feature) => owned?.get(feature));
        continue;
      }
      // a rout layer's cuts under the document's own keys: slots as holes, cutouts as voids
      // of the outline; what is neither stays drawn on the layer (§14)
      const rout = readRout(readFeatures(text), outline);
      reader.add(rout.slots, "rout", row.name);
      reader.add(rout.rest, use, row.name);
      if (rout.cutouts.length) outline[0].voids = [...(outline[0].voids ?? []), ...rout.cutouts];
      if (rout.edge) cutEdges.push({ layer: row.name, ...rout.edge });
    }
    const place = (net: string, stack: PlacedStack) =>
      reader.copperOf(net).vias.push({
        x: stack.x,
        y: stack.y,
        ...(stack.rotation ? { rotation: stack.rotation } : {}),
        padstack: reader.padstackName(stack.stack),
      });
    for (const { net, group } of viaGroups) for (const stack of stacksOf(group)) place(net, stack);

    // A negative layer is a plane of copper as wide as the board, and the job names its net
    // nowhere: it is the net of the holes that reach the plane, those with a thermal on the
    // layer or with nothing removed around them (§13). Where they are of one net the plane is
    // a pour under it; where of several the plane is split, and the job does not say which
    // area is whose, so the pour is under no net.
    // shortcut: every hole is taken to pass through the plane; a job with blind holes beside a
    // negative layer needs the drill rows' spans here (no corpus job has both)
    const splitPlanes: OdbDocument["splitPlanes"][number][] = [];
    const wholePlanes: string[] = [];
    if (outline.length)
      for (const row of matrix.rows) {
        if (useOf(row) !== "negative") continue;
        const reaching: { net: string; x: number; y: number }[] = [];
        for (const { net, group } of [
          ...viaGroups,
          ...[...pinNets].map(([group, net]) => ({ net, group })),
        ])
          if (
            net &&
            !group.planes.some((plane) => plane.layer === row.name && plane.key === "antipads")
          )
            for (const { x, y } of group.holes) reaching.push({ net, x, y });
        const whole = new Set(reaching.map((hole) => hole.net));
        // the copper is the outline less what the layer draws; where the subtraction fails
        // the pour is the outline, as wide as the board
        let copper: Area[];
        try {
          copper = planeCopper(outline, reader.figures.drawings[row.name] ?? []);
        } catch {
          copper = outline;
          wholePlanes.push(row.name);
        }
        let unnamed = 0;
        for (const area of copper) {
          // a plane of one net is that net's in every piece; a split one piece by piece
          const nets =
            whole.size > 1
              ? new Set(reaching.filter(({ x, y }) => inArea(area, x, y)).map(({ net }) => net))
              : whole;
          if (nets.size !== 1 && whole.size > 1) unnamed++;
          reader
            .copperOf(nets.size === 1 ? [...nets][0] : "")
            .pours.push({ layer: row.name, ...area });
        }
        if (unnamed) splitPlanes.push({ layer: row.name, areas: copper.length, unnamed });
      }

    // the parts of each side, each with the footprint its pins' features make (§13)
    const nets: UniversalBoard["nets"] = {};
    for (const net of eda?.nets ?? []) if (netName(net.name)) nets[net.name] ??= {};
    const components: UniversalBoard["components"] = {};
    const footprints: NonNullable<UniversalBoard["footprints"]> = {};
    const footprintNames = new Map<string, string>();
    const copperRows = matrix.rows.filter((row) => row.board && LAYER_TYPE[row.type] === "copper");
    const opposites = new Map(layers.map((layer) => [layer.name, layer.opposite ?? layer.name]));
    const opposite = (layer: string) => opposites.get(layer) ?? layer;
    const ranks = new Map(layers.map((layer, index) => [layer.name, index]));
    const rank = (layer: string) => ranks.get(layer) ?? layers.length;
    const placedPins = new Set<string>();
    const named = new Set<string>();
    for (const row of copperRows.length ? matrix.rows : []) {
      if (row.type !== "COMPONENT") continue;
      const text = await job.text(`steps/${step}/layers/${row.name}/components`);
      if (text === undefined) continue;
      // the matrix runs from the top of the board: a component row below the copper is the bottom's
      const bottom = matrix.rows.indexOf(row) > matrix.rows.indexOf(copperRows[0]);
      for (const [index, part] of readComponents(text).entries()) {
        // a part on the top turns clockwise in the file, and one on the bottom the other way;
        // a bottom part with the mirror flag is flipped top to bottom and turns clockwise (§13)
        const rotation = turned(
          !bottom ? part.rotation : part.mirrored ? 180 + part.rotation : -part.rotation
        );
        const back = placer({ x: 0, y: 0, rotation: -rotation }, false);
        const refdes = uniqueName(part.refdes || componentName(named.size + 1), named);
        named.add(refdes);
        const pads = part.pins.flatMap((pin) => {
          const key = `${bottom ? "B" : "T"} ${index} ${pin.pin}`;
          placedPins.add(key);
          // one tool names a pin by its part and its number, `C23-1`: the number is the pin's name
          const inPackage = eda?.packages[part.package]?.pins[pin.pin]?.name;
          const name =
            (pin.name === `${part.refdes}-${inPackage}` ? inPackage : pin.name) ||
            inPackage ||
            String(pin.pin + 1);
          const net = netName(eda?.nets[pin.net]?.name);
          if (net) {
            const members = ((nets[net] ??= {})[refdes] ??= []);
            if (!members.includes(name)) members.push(name);
          }
          const group = pinGroups.get(key);
          const stacks = group ? stacksOf(group, pin) : [];
          // a pin with no feature of its own is a pad with no figure, at the pin's point
          if (!stacks.length)
            stacks.push({ x: pin.x, y: pin.y, rotation: 0, turns: 0, stack: { pads: {} } });
          return stacks.map((stack) => {
            const [fx, fy] = back(stack.x - part.x, stack.y - part.y);
            const turn = stack.turns
              ? clean(
                  turned(bottom ? rotation - stack.rotation : stack.rotation - rotation) %
                    stack.turns
                )
              : 0;
            const own = withoutQuarterTurn(
              bottom ? mirrorStack(stack.stack, opposite, rank) : stack.stack,
              turn
            );
            return {
              pin: name,
              x: nm(bottom ? -fx : fx),
              y: nm(fy),
              ...(own.rotation ? { rotation: own.rotation } : {}),
              padstack: reader.padstackName(own.stack),
            };
          });
        });
        // a footprint is a package with one set of pads: two packages never share one
        const packageName = eda?.packages[part.package]?.name;
        const key = JSON.stringify([packageName ?? part.package, pads]);
        if (!footprintNames.has(key)) {
          const name = uniqueName(
            packageName ?? footprintName(footprintNames.size + 1),
            new Set(Object.keys(footprints))
          );
          footprintNames.set(key, name);
          footprints[name] = { pads };
        }
        const properties = { ...(part.part ? { part: part.part } : {}), ...part.properties };
        components[refdes] = {
          footprint: footprintNames.get(key)!,
          layer: (bottom ? copperRows.at(-1)! : copperRows[0]).name,
          x: part.x,
          y: part.y,
          rotation,
          ...(Object.keys(properties).length ? { properties } : {}),
        };
      }
    }
    // a pin the net data names on no part of the job: its pads are placed on their own
    for (const [key, group] of pinGroups)
      if (!placedPins.has(key))
        for (const stack of stacksOf(group)) place(pinNets.get(group) ?? "", stack);

    const { padstacks, leftOut } = reader.figures;
    for (const [layer, drawn] of Object.entries(reader.figures.drawings))
      drawings[layer] = drawings[layer] ? drawings[layer].concat(drawn) : drawn;
    const copper: NonNullable<UniversalBoard["copper"]> = {};
    for (const [net, { tracks, vias, pours }] of Object.entries(reader.figures.copper)) {
      if (!tracks.length && !vias.length && !pours.length) continue;
      copper[net] = {
        ...(tracks.length ? { tracks } : {}),
        ...(vias.length ? { vias } : {}),
        ...(pours.length ? { pours } : {}),
      };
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
        nets,
        components,
        ...(Object.keys(footprints).length ? { footprints } : {}),
        ...(Object.keys(padstacks).length ? { padstacks } : {}),
        ...(Object.keys(copper).length ? { copper } : {}),
        ...(Object.keys(drawings).length ? { drawings } : {}),
      },
      leftOut,
      netData: eda !== undefined,
      splitPlanes,
      wholePlanes,
      cutEdges,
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
