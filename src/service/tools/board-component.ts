/**
 * query_board_component: one component's placement, package, nets and pads.
 */

import { readOnce, type FileReader } from "../../parsers/context.js";
import { resolvePath } from "../../paths.js";
import type { ErrorResult } from "../../types.js";
import type {
  ComponentInfo,
  ComponentResult,
  NetRow,
  PadRow,
  PadShape,
  ParsedPackage,
} from "../../boards/types.js";
import {
  extractShapes,
  extractPackages,
  extractPadstackShapes,
  transformPin,
} from "../../boards/ipc2581/geometry.js";
import { parsePackageRef } from "../../boards/ipc2581/package-parser.js";
import { isBoardFile, loadBoard, pcbDocNotYetRead } from "../../boards/load.js";
import type { BoardComponent } from "../../boards/universal-board.js";
import { cut, netsByPin, placedPads, type PlacedPad } from "../../boards/view.js";
import { attr, numAttr, loadAllLines, streamAllLines } from "../../boards/ipc2581/xml-utils.js";
import {
  extractMicronFactor,
  extractMicronFactorFromLines,
  validateFile,
} from "../../boards/ipc2581/shared.js";
import { capDetailRows, MAX_COORD_ROWS, type Detail } from "../../boards/detail.js";
import type { ServiceContext } from "../context.js";

const byPin = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** What query_board_component returns for a board read as a Universal Board document. */
export interface BoardComponentResult extends BoardComponent {
  refdes: string;
  /** The nets the component is on, each with its pins there. */
  nets: Record<string, string[]>;
  padCount: number;
  /** The names of the padstacks its pads use. */
  padstackNames: string[];
  /** `detail: "full"`: each pad where the component puts it on the board. */
  pads?: PlacedPad[];
  truncated?: true;
}

const MAX_PADS = 300;

const queryBrdComponent = async (
  filePath: string,
  files: FileReader,
  refdes: string,
  detail: Detail
): Promise<BoardComponentResult | ErrorResult> => {
  const loaded = await loadBoard(filePath, files);
  if (typeof loaded === "string") return { error: loaded };
  const { board } = loaded;
  if (!Object.hasOwn(board.components, refdes)) return { error: `Component '${refdes}' not found` };

  const nets: Record<string, string[]> = {};
  for (const [net, members] of Object.entries(board.nets))
    if (Object.hasOwn(members, refdes)) nets[net] = [...members[refdes]].sort(byPin);
  const pads = placedPads(board, refdes, netsByPin(board));
  const capped = cut(pads, MAX_PADS);
  return {
    refdes,
    ...board.components[refdes],
    nets,
    padCount: pads.length,
    padstackNames: [...new Set(pads.map((p) => p.padstack))].sort(),
    ...(detail === "full" ? { pads: capped.rows } : {}),
    ...(detail === "full" && capped.truncated ? { truncated: true as const } : {}),
  };
};

export const queryComponent = async (
  board: string,
  refdes: string,
  detail: Detail,
  context: ServiceContext
): Promise<BoardComponentResult | ComponentResult | ErrorResult> => {
  if (!refdes || refdes.length > 200) {
    return { error: "refdes must be 1-200 characters" };
  }
  const filePath = resolvePath(board, context.root);
  const pending = pcbDocNotYetRead(filePath, "Components and pads");
  if (pending) return pending;
  const files = readOnce(context.parser.files);
  if (isBoardFile(filePath)) return queryBrdComponent(filePath, files, refdes, detail);

  const err = await validateFile(files, filePath);
  if (err) return err;

  const factor = await extractMicronFactor(files, filePath);

  // Pass 1: Find the exact component placement.
  let placement: ComponentInfo | null = null;
  let currentRefdes: string | null = null;

  await streamAllLines(files, filePath, (line) => {
    if (line.includes("<Component ") && line.includes("refDes=")) {
      const rd = attr(line, "refDes");
      if (rd === refdes) {
        currentRefdes = rd;
        placement = {
          refdes: rd,
          packageRef: attr(line, "packageRef") ?? "",
          x: 0,
          y: 0,
          rotation: 0,
          layer: attr(line, "layerRef") ?? "",
          mountType: attr(line, "mountType"),
        };
      } else {
        currentRefdes = null;
      }
    }

    if (currentRefdes && placement) {
      if (line.includes("<Location ")) {
        const x = numAttr(line, "x");
        const y = numAttr(line, "y");
        if (x !== undefined) placement.x = Math.round(x * factor);
        if (y !== undefined) placement.y = Math.round(y * factor);
      }

      if (line.includes("<Xform ")) {
        const rotation = numAttr(line, "rotation");
        if (rotation !== undefined) placement.rotation = rotation;
      }

      if (line.includes("</Component>")) {
        return false; // Found it, stop scanning
      }
    }

    if (line.includes("<PhyNetGroup ") || line.includes("</Step>")) {
      return false;
    }
  });

  if (!placement) {
    return { error: `Component '${refdes}' not found` };
  }
  const p = placement as ComponentInfo;

  // Pass 2: Collect BOM data.
  let characteristics: Record<string, string> = {};
  let description: string | undefined;
  {
    let bomRefdesMatch = false;
    let currentChars: Record<string, string> = {};
    let currentDesc: string | undefined;

    await streamAllLines(files, filePath, (line) => {
      if (line.includes("<BomItem ")) {
        bomRefdesMatch = false;
        currentChars = {};
        currentDesc = attr(line, "OEMDesignNumberRef");
      }

      if (line.includes("<RefDes ")) {
        const name = attr(line, "name");
        if (name === refdes) {
          bomRefdesMatch = true;
        }
      }

      if (line.includes("<Textual ")) {
        const charName = attr(line, "textualCharacteristicName");
        const charValue = attr(line, "textualCharacteristicValue");
        if (charName && charValue) {
          currentChars[charName] = charValue;
        }
      }

      if (line.includes("</BomItem>")) {
        if (bomRefdesMatch) {
          characteristics = { ...currentChars };
          description = currentDesc;
          return false; // Found BOM entry, stop
        }
        bomRefdesMatch = false;
        currentChars = {};
        currentDesc = undefined;
      }

      if (line.includes("</Bom>")) {
        return false;
      }
    });
  }

  // Pass 3: Scan LogicalNet sections for net connectivity.
  const netMap = new Map<string, { pinCount: number; componentPins: string[] }>();
  {
    let insideLogicalNet = false;
    let currentNetName = "";
    let currentNetPinCount = 0;
    let currentPins: string[] = [];

    await streamAllLines(files, filePath, (line) => {
      if (line.includes("<LogicalNet ")) {
        const name = attr(line, "name");
        insideLogicalNet = Boolean(name);
        currentNetName = name ?? "";
        currentNetPinCount = 0;
        currentPins = [];
      }

      if (insideLogicalNet) {
        if (line.includes("<PinRef ")) {
          const compRef = attr(line, "componentRef");
          const pin = attr(line, "pin");
          if (compRef && pin) {
            currentNetPinCount++;
            if (compRef === refdes) {
              currentPins.push(pin);
            }
          }
        }
        if (line.includes("</LogicalNet>")) {
          if (currentPins.length > 0) {
            netMap.set(currentNetName, {
              pinCount: currentNetPinCount,
              componentPins: currentPins.sort((a, b) =>
                a.localeCompare(b, undefined, { numeric: true })
              ),
            });
          }
          insideLogicalNet = false;
        }
      }

      if (line.includes("<Step>") || line.includes("<LayerFeature")) return false;
    });
  }

  // Pass 4: Extract pad geometry.
  let padShapes: PadShape[] | undefined;
  let padRows: PadRow[] | undefined;
  {
    const lines = await loadAllLines(files, filePath);
    const f = extractMicronFactorFromLines(lines);
    const shapes = extractShapes(lines, f);
    const packages = extractPackages(lines);
    const padstackShapes = extractPadstackShapes(lines);

    const pkg = packages.get(p.packageRef);
    if (pkg) {
      const shapeList: PadShape[] = [];
      const shapeIdx = new Map<string, number>();
      const rows: PadRow[] = [];
      for (const [pinName, pinDef] of pkg) {
        const pos = transformPin(
          {
            refdes: p.refdes,
            packageRef: p.packageRef,
            x: p.x,
            y: p.y,
            rotation: p.rotation,
            mirror: false,
            layer: p.layer,
          },
          pinDef,
          f
        );
        // Prefer the pad's inline shape; fall back to the shape of the
        // referenced padstack (chip passives often carry only the latter). If
        // neither resolves (e.g. an unknown primitive type), the pad is skipped
        // rather than emitted without geometry.
        const shapeId =
          pinDef.shapeId ||
          (pinDef.padstackRef ? padstackShapes.get(pinDef.padstackRef) : undefined);
        const shape = shapeId ? shapes.get(shapeId) : undefined;
        if (shape) {
          const w = Math.round(shape.width);
          const h = Math.round(shape.height);
          const key = `${shape.type}:${w}:${h}`;
          let idx = shapeIdx.get(key);
          if (idx === undefined) {
            idx = shapeList.length;
            shapeList.push({ shape: shape.type, width: w, height: h });
            shapeIdx.set(key, idx);
          }
          rows.push([pinName, Math.round(pos.x), Math.round(pos.y), idx]);
        }
      }
      rows.sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
      padShapes = shapeList;
      padRows = rows;
    }
  }

  // Build result.
  //
  // Authoritative pin count comes from geometry, not the package name: prefer the
  // parsed pad rows (true land-pattern pad count), then fall back to the distinct
  // pins of this component seen on logical nets. The name-derived count is only a
  // last resort for families whose name genuinely encodes it (e.g. a BGA whose
  // pads failed to parse). This keeps chip passives at their real count (2) rather
  // than the case-size digits the old code reported.
  const connectedPins = new Set<string>();
  for (const data of netMap.values()) {
    for (const pin of data.componentPins) connectedPins.add(pin);
  }
  const authoritativePinCount =
    padRows && padRows.length > 0
      ? padRows.length
      : connectedPins.size > 0
        ? connectedPins.size
        : undefined;

  const nameParsed = parsePackageRef(p.packageRef);
  const pinCount = authoritativePinCount ?? nameParsed?.pinCount;
  // parsePackageRef only returns null for empty / letter-less refs (no family to
  // report), so there is nothing useful to emit in that case even with a pin count.
  const parsed: ParsedPackage | undefined = nameParsed
    ? { ...nameParsed, ...(pinCount !== undefined ? { pinCount } : {}) }
    : undefined;

  const netRows: NetRow[] = [...netMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([netName, data]) => [netName, data.componentPins, data.pinCount]);

  // Pad geometry: always surface the deduped shapes and a pad count. The raw
  // per-pin coordinate array (padRows) is the heavy part, so it is included only
  // when the caller opts into detail="full", and even then capped to the budget.
  let padFields: Partial<ComponentResult> = {};
  if (padShapes && padRows) {
    padFields = { padCount: padRows.length, padShapes };
    if (detail === "full") {
      const capped = capDetailRows(padRows, MAX_COORD_ROWS);
      padFields.padColumns = ["pin", "x", "y", "shapeIndex"];
      padFields.padRows = capped.rows;
      if (capped.truncated) padFields.truncated = true;
    }
  }

  return {
    refdes: p.refdes,
    units: "MICRON",
    packageRef: p.packageRef,
    ...(parsed ? { parsed } : {}),
    x: p.x,
    y: p.y,
    rotation: p.rotation,
    layer: p.layer,
    ...(p.mountType ? { mountType: p.mountType } : {}),
    ...(description ? { description } : {}),
    characteristics,
    netColumns: ["netName", "pins", "pinCount"],
    netRows,
    ...padFields,
  };
};
