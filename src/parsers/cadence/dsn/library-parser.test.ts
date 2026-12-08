/**
 * The Library stream's version, read from a real design and from the same design
 * with its version rewritten to the older ones of issue #246 (1.1 and 2.0).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { fixturePath, hasFixtures } from "../../../../test/utils.js";

const { rewrite } = vi.hoisted(() => ({
  rewrite: {} as {
    transform?: (path: string, data: Buffer) => Buffer;
    /** A stream path the container reports under another name. */
    rename?: { from: string; to: string };
  },
}));

vi.mock("../../ole-reader/ole-reader.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../ole-reader/ole-reader.js")>();
  class OleReader extends actual.OleReader {
    override listAllEntries() {
      const { rename } = rewrite;
      return super
        .listAllEntries()
        .map((item) => (rename && item.path === rename.from ? { ...item, path: rename.to } : item));
    }
    override readStreamByPath(path: string): Buffer {
      const data = super.readStreamByPath(path);
      return rewrite.transform ? rewrite.transform(path, data) : data;
    }
  }
  return { ...actual, OleReader };
});

import { parseDsnFile } from "./dsn-parser.js";
import { parsePage } from "./page-parser.js";
import { DsnReader } from "./dsn-reader.js";
import {
  readLibraryVersion,
  UNREADABLE_DESIGN,
  UnsupportedDsnVersionError,
} from "./library-parser.js";

const DSN = fixturePath("cadence", "multio", "MULTIO.DSN");

/** Rewrite the Library version and, with `breakPages`, cut the pages short so reading them throws. */
const atVersion = (major: number, minor: number, breakPages = false): void => {
  rewrite.transform = (path, data) => {
    if (path === "Library") {
      const copy = Buffer.from(data);
      copy.writeUInt16LE(major, 32);
      copy.writeUInt16LE(minor, 34);
      return copy;
    }
    return breakPages && path.includes("/Pages/") ? data.subarray(0, 200) : data;
  };
};

describe("readLibraryVersion", () => {
  it("reads the major and minor after the 32-byte introduction", () => {
    const library = Buffer.alloc(36);
    library.writeUInt16LE(2, 32);
    library.writeUInt16LE(0, 34);
    expect(readLibraryVersion(library)).toEqual({ major: 2, minor: 0 });
  });

  it("has no version for a stream that ends before it", () => {
    expect(readLibraryVersion(Buffer.alloc(35))).toBeUndefined();
  });
});

describe.skipIf(!hasFixtures)("Library stream versions in parseDsnFile", () => {
  let plain: ReturnType<typeof parseDsnFile>;
  let pageError: string;

  beforeAll(() => {
    plain = parseDsnFile(DSN);
    atVersion(3, 2, true);
    pageError = (() => {
      try {
        parseDsnFile(DSN);
      } catch (error) {
        return (error as Error).message;
      }
      throw new Error("pages cut short should not parse");
    })();
    rewrite.transform = undefined;
  });
  afterEach(() => {
    rewrite.transform = undefined;
    rewrite.rename = undefined;
  });

  it("reads the fixture at version 3.2", () => {
    const reader = new DsnReader(DSN);
    expect(readLibraryVersion(reader.readStreamByPath("Library"))).toEqual({ major: 3, minor: 2 });
    expect(Object.keys(plain.nets).length).toBeGreaterThan(0);
  });

  for (const [major, minor] of [
    [1, 1],
    [2, 0],
  ]) {
    it(`refuses a design at version ${major}.${minor}, naming it`, () => {
      atVersion(major, minor);
      expect(() => parseDsnFile(DSN)).toThrow(UnsupportedDsnVersionError);
      expect(() => parseDsnFile(DSN)).toThrow(
        `older Capture format (Library stream version ${major}.${minor})`
      );
    });

    it(`refuses a design at version ${major}.${minor} before reading pages that fail`, () => {
      atVersion(major, minor, true);
      expect(() => parseDsnFile(DSN)).toThrow(`Library stream version ${major}.${minor}`);
    });
  }

  it("reads the version and strings from the root Library stream, not a page named Library", () => {
    const page = new DsnReader(DSN)
      .listAllEntries()
      .find((e) => e.path.startsWith("Views/SCHEMATIC1/Pages/P1"))!.path;
    const renamed = "Views/SCHEMATIC1/Pages/Library";
    rewrite.rename = { from: page, to: renamed };
    // The page's bytes where a Library keeps its version read as 2.0.
    rewrite.transform = (path, data) => {
      if (path !== renamed) return data;
      const copy = Buffer.from(data);
      copy.writeUInt32LE(2, 32);
      return copy;
    };
    expect(parseDsnFile(DSN).components).toEqual(plain.components);
  });

  it("reads a design whose Library stream ends before its version", () => {
    rewrite.transform = (path, data) => (path === "Library" ? data.subarray(0, 20) : data);
    const parsed = parseDsnFile(DSN);
    expect(Object.keys(parsed.nets).sort()).toEqual(Object.keys(plain.nets).sort());
  });

  it("reads a design at an untested version as a tested one", () => {
    atVersion(3, 4);
    expect(parseDsnFile(DSN)).toEqual(plain);
  });

  it("names an untested version when its design fails to parse", () => {
    atVersion(3, 4, true);
    expect(() => parseDsnFile(DSN)).toThrow(
      `${UNREADABLE_DESIGN} (Library stream version 3.4; designs read whole so far are at 3.2 and 3.3)`
    );
  });

  it("reports a failure at a tested version in plain words, the thrown error as its cause", () => {
    atVersion(3, 3, true);
    expect(pageError).toBe(UNREADABLE_DESIGN);
    let thrown: unknown;
    try {
      parseDsnFile(DSN);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(((thrown as Error).cause as Error).message).toMatch(/offset \d+/);
  });

  it("refuses a variant the design does not have in the refusal's own words", () => {
    const withVariants = fixturePath(
      "cadence",
      "LAUNCHXL-CC1310/doc/hardware/cc1310/launchpad/design_files/Cadence/LAUNCHXL-CC1310.DSN"
    );
    expect(() => parseDsnFile(withVariants, { variant: "No such build" })).toThrow(
      "Variant 'No such build' not found. Available variants: ['Standard']"
    );
  });
});

describe("a file that is not a design", () => {
  it.each([
    ["text", Buffer.from("not a design at all")],
    ["a container cut short", Buffer.from("d0cf11e0a1b11ae1" + "00".repeat(40), "hex")],
  ])("reports %s in plain words", (_, bytes) => {
    expect(() => parseDsnFile(bytes)).toThrow(new Error(UNREADABLE_DESIGN));
  });
});

/**
 * GPRino's low-frequency board, which OrCAD Capture saved at Library stream version 2.0:
 * the real case of issue #246, not a rewritten version field.
 */
describe.skipIf(!hasFixtures)("a design saved at Library stream version 2.0", () => {
  const OLDER = fixturePath("cadence", "gprino-lf", "GPR_LF.DSN");

  it("reads version 2.0 after the design's introduction", () => {
    const library = new DsnReader(OLDER).readStreamByPath("Library");
    expect(library.toString("latin1", 0, 20)).toBe("OrCAD Windows Design");
    expect(readLibraryVersion(library)).toEqual({ major: 2, minor: 0 });
  });

  it("has a page the 3.x page parser cannot read, which is why the gate refuses it", () => {
    const reader = new DsnReader(OLDER);
    const page = reader.listAllEntries().find((e) => e.path.includes("/Pages/"))!;
    const data = reader.readStreamByPath(page.path);
    // The older page record opens 0A 00 00 and then the page name, with no 4-byte length.
    expect([...data.subarray(0, 5)]).toEqual([0x0a, 0x00, 0x00, 0x05, 0x00]);
    expect(data.toString("latin1", 5, 10)).toBe("PAGE1");
    expect(() => parsePage(data)).toThrow();
  });

  it("is refused, naming its version, before any page is read", () => {
    expect(() => parseDsnFile(OLDER)).toThrow(UnsupportedDsnVersionError);
    expect(() => parseDsnFile(OLDER)).toThrow(
      "OrCAD design saved in an older Capture format (Library stream version 2.0)"
    );
  });
});
