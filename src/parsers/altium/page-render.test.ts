import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { esc, renderAltiumSheet, textWidth, wrapLines } from "./page-render.js";
import type { AltiumRecord } from "./types.js";

const size = { width: 1150, height: 760 };
const draw = (records: Partial<AltiumRecord>[], parameters: Record<string, string> = {}) =>
  renderAltiumSheet(records as AltiumRecord[], size, (d) => d, parameters);

describe("renderAltiumSheet", () => {
  it("flips y so the sheet's bottom edge is at the bottom of the drawing", () => {
    const svg = draw([
      { index: 0, RECORD: "27", LocationCount: "2", X1: "100", Y1: "700", X2: "200", Y2: "700" },
    ]);
    // y 700 of 760, measured from the bottom, is 60 units from the top.
    expect(svg).toContain(`d="M100 60L200 60"`);
    expect(svg).toMatch(/viewBox="0 0 11500 7600"/);
  });

  it("draws only the instance's part, its designator with the part letter, fills first", () => {
    const component: Partial<AltiumRecord> = {
      index: 0,
      RECORD: "1",
      CurrentPartId: "2",
      PartCount: "3",
      children: [
        {
          index: 1,
          RECORD: "4",
          OwnerPartId: "1",
          Text: "PART_A",
          "Location.X": "10",
          "Location.Y": "10",
        },
        {
          index: 2,
          RECORD: "4",
          OwnerPartId: "2",
          Text: "PART_B",
          "Location.X": "10",
          "Location.Y": "10",
        },
        {
          index: 3,
          RECORD: "34",
          OwnerPartId: "-1",
          Text: "U1",
          "Location.X": "10",
          "Location.Y": "20",
        },
        {
          index: 4,
          RECORD: "14",
          OwnerPartId: "2",
          IsSolid: "T",
          "Location.X": "0",
          "Location.Y": "0",
          "Corner.X": "50",
          "Corner.Y": "50",
        },
      ] as AltiumRecord[],
    };
    const svg = draw([component]);
    expect(svg).not.toContain("PART_A");
    expect(svg).toContain("PART_B");
    expect(svg).toContain(">U1B<");
    expect(svg.indexOf('<rect x="0"')).toBeLessThan(svg.indexOf("PART_B"));
  });

  it("shows a =parameter's value and leaves out one it cannot resolve", () => {
    const label = (text: string, i: number) => ({
      index: i,
      RECORD: "4",
      Text: text,
      "Location.X": "10",
      "Location.Y": "10",
    });
    const svg = draw([label("=Revision", 0), label("=ModifiedDate", 1)], { Revision: "B" });
    expect(svg).toContain(">B<");
    expect(svg).not.toContain("ModifiedDate");
  });

  it("turns a power port toward its body: a ground at orientation 3 hangs down", () => {
    const svg = draw([
      {
        index: 0,
        RECORD: "17",
        Text: "GND",
        Style: "4",
        Orientation: "3",
        "Location.X": "100",
        "Location.Y": "100",
      },
    ]);
    expect(svg).toContain("rotate(180)");
  });

  it("shows a component's =Value comment from its own parameters", () => {
    const svg = draw([
      {
        index: 0,
        RECORD: "1",
        children: [
          { index: 1, RECORD: "41", Name: "Value", Text: "10K", IsHidden: "T" },
          {
            index: 2,
            RECORD: "41",
            Name: "Comment",
            Text: "=Value",
            "Location.X": "10",
            "Location.Y": "10",
          },
        ] as AltiumRecord[],
      },
    ]);
    expect(svg).toContain(">10K<");
  });
});

describe("special strings and project parameters", () => {
  const label = (
    text: string,
    sheet: Record<string, string>,
    project: Record<string, string> = {}
  ) =>
    renderAltiumSheet(
      [{ index: 0, RECORD: "4", Text: text, "Location.X": "10", "Location.Y": "10" }],
      size,
      (d) => d,
      sheet,
      { project, documentName: "Pedalbox.SchDoc" }
    );

  it("follows a sheet parameter written =<another> down to the document name", () => {
    expect(label("=title", { Title: "=DocumentName" })).toContain(">Pedalbox.SchDoc<");
  });

  it("reads a sheet parameter written =<its own name> from the project", () => {
    expect(label("=Model", { Model: "=Model" }, { Model: "M1" })).toContain(">M1<");
    expect(label("=Author", { Author: "=Author_Name" }, { Author_Name: "A. Author" })).toContain(
      ">A. Author<"
    );
  });

  it("joins names and quoted text", () => {
    const svg = label("=Short + ' / ' + board", {}, { Short: "PRJ", Board: "Board 1" });
    expect(svg).toContain(">PRJ / Board 1<");
  });

  it("leaves out what the file cannot resolve, such as the print date", () => {
    expect(label("=CurrentDate", {})).not.toContain("<text");
    expect(label("=Model + ' x'", {})).not.toContain("<text");
  });
});

describe("directives, blankets and IEEE symbols", () => {
  const at = { "Location.X": "100", "Location.Y": "700" };

  it("draws a directive as a stem, a circle with an i, and its name beyond", () => {
    const svg = draw([
      { index: 0, RECORD: "43", Name: "CLK_PATH", Orientation: "1", Color: "255", ...at },
    ]);
    expect(svg).toContain(
      `d="M0 0L6 0M18 0a6 6 0 1 0 -12 0a6 6 0 1 0 12 0" transform="translate(100 60) rotate(-90)"`
    );
    expect(svg).toContain(`<tspan x="100" y="50.63">i</tspan>`);
    expect(svg).toContain(`<tspan x="100" y="38">CLK_PATH</tspan>`);
  });

  it("draws a differential pair directive as two stepped lines, with no name", () => {
    const svg = draw([
      {
        index: 0,
        RECORD: "43",
        Name: "DIFFPAIR",
        ...at,
        children: [
          { index: 1, RECORD: "41", Name: "DifferentialPair", Text: "True", IsHidden: "T" },
        ] as AltiumRecord[],
      },
    ]);
    expect(svg).toContain(`d="M0 0L5 -4.9M5 -7.2L9 -7.2`);
    expect(svg).not.toContain("DIFFPAIR");
  });

  it("draws a blanket as a dashed outline with its corner triangle", () => {
    const svg = draw([
      {
        index: 0,
        RECORD: "225",
        LineStyle: "1",
        Color: "255",
        LocationCount: "4",
        X1: "100",
        Y1: "700",
        X2: "200",
        Y2: "700",
        X3: "200",
        Y3: "600",
        X4: "100",
        Y4: "600",
      },
    ]);
    expect(svg).toContain(
      `d="M100 60L200 60L200 160L100 160Z" fill="none" stroke="#ff0000" stroke-width="0.5" stroke-dasharray="2 1"`
    );
    expect(svg).toContain(`d="M101.1 69.3L105.2 62.3L109.2 69.3Z"`);
  });

  it("draws IEEE symbol 27 as a triangle, mirrored when the record says, and no other symbol", () => {
    const triangle = (fields: Record<string, string>) =>
      draw([{ index: 0, RECORD: "3", Symbol: "27", ScaleFactor: "2", ...at, ...fields }]);
    expect(triangle({})).toContain(
      `d="M0 -3.8L8 0L0 3.8Z" transform="translate(100 60) rotate(0)"`
    );
    expect(triangle({ Mirror: "T" })).toContain(`rotate(0) scale(-1 1)"`);
    expect(triangle({ Symbol: "28" })).not.toContain("<path");
  });
});

describe("esc", () => {
  it("leaves out characters XML cannot hold, so the SVG still parses", () => {
    expect(esc("A\u0008B\u0000<C>&\u001F\uD800")).toBe("AB&lt;C&gt;&amp;");
    expect(esc("tab\tand\nline µ 😀")).toBe("tab\tand\nline µ 😀");
  });
});

describe("review fixes", () => {
  it("reads a component's own =<parameter> again, and never draws it raw", () => {
    const part = (comment: string) =>
      draw([
        {
          index: 0,
          RECORD: "1",
          children: [
            { index: 1, RECORD: "41", Name: "Value", Text: "=Footprint", IsHidden: "T" },
            { index: 2, RECORD: "41", Name: "Footprint", Text: "0603", IsHidden: "T" },
            {
              index: 3,
              RECORD: "41",
              Name: "Comment",
              Text: comment,
              "Location.X": "10",
              "Location.Y": "10",
            },
          ] as AltiumRecord[],
        },
      ]);
    expect(part("=Value")).toContain(">0603<");
    expect(part("=Missing")).not.toContain("=Missing");
  });

  it("draws a component's image only on the part the instance shows", () => {
    const image = {
      RECORD: "30",
      EmbedImage: "T",
      "Location.X": "0",
      "Location.Y": "0",
      "Corner.X": "10",
      "Corner.Y": "10",
    };
    // A 1 x 1 bitmap, compressed as the Storage stream keeps it.
    const bitmap = Buffer.alloc(58);
    bitmap.write("BM", 0, "latin1");
    bitmap.writeUInt32LE(54, 10);
    bitmap.writeUInt32LE(40, 14);
    bitmap.writeInt32LE(1, 18);
    bitmap.writeInt32LE(1, 22);
    bitmap.writeUInt16LE(24, 28);
    const embeddedImage = deflateSync(bitmap);
    const instance = (part: string) =>
      draw([
        {
          index: 0,
          RECORD: "1",
          CurrentPartId: "1",
          PartCount: "3",
          children: [{ index: 1, OwnerPartId: part, embeddedImage, ...image }] as AltiumRecord[],
        },
      ]);
    expect(instance("1")).toContain("<image");
    expect(instance("2")).not.toContain("<image");
  });

  it("puts a harness connector's fill beneath wires and its brace above them", () => {
    const svg = draw([
      { index: 0, RECORD: "27", LocationCount: "2", X1: "0", Y1: "500", X2: "200", Y2: "500" },
      {
        index: 1,
        RECORD: "215",
        "Location.X": "100",
        "Location.Y": "520",
        XSize: "50",
        YSize: "40",
        PrimaryConnectionPosition: "20",
      },
    ]);
    const fill = svg.indexOf(`stroke="none"`);
    const wire = svg.indexOf(`d="M0 260L200 260"`);
    const brace = svg.indexOf(`stroke="#8f9fc9"`);
    expect(fill).toBeGreaterThan(-1);
    expect(fill).toBeLessThan(wire);
    expect(brace).toBeGreaterThan(wire);
  });

  it("leaves out a harness connector without coordinates, and its entries", () => {
    const svg = draw([
      { index: 0, RECORD: "215", XSize: "50", YSize: "40" },
      { index: 1, RECORD: "216", Name: "SIG", DistanceFromTop: "1" },
    ]);
    expect(svg).not.toContain("SIG");
    expect(svg).not.toContain("#8f9fc9");
  });
});

describe("pin decorations", () => {
  // A pin at x 100 pointing right (conglomerate 0), 20 long: its body edge is at 100.
  const pin = (fields: Record<string, string>) =>
    draw([
      {
        index: 0,
        RECORD: "2",
        PinConglomerate: "0",
        PinLength: "20",
        "Location.X": "100",
        "Location.Y": "700",
        ...fields,
      },
    ]);

  it("draws an outer-edge dot against the body, the pin starting past it", () => {
    const svg = pin({ Symbol_OuterEdge: "1" });
    expect(svg).toContain(`<circle cx="103" cy="60" r="3"`);
    expect(svg).toContain(`<line x1="106" y1="60" x2="120" y2="60"`);
  });

  it("draws an inner-edge clock inside the body and an outer cross on the pin", () => {
    expect(pin({ Symbol_InnerEdge: "3" })).toContain(`d="M100 62L96 60L100 58"`);
    expect(pin({ Symbol_Outer: "6" })).toContain(`d="M101.5 62L105.5 58M101.5 58L105.5 62"`);
  });

  it("draws nothing more for a pin without decorations", () => {
    expect(pin({})).not.toMatch(/<circle|<path/);
  });
});

describe("wrapLines", () => {
  it("breaks at spaces to the width and drops the spaces at a break", () => {
    // A run of spaces that does not fit moves the next word to a new line, as Altium prints it.
    const width = textWidth("is >14V MAX", 10);
    expect(wrapLines("is >14V                      MAX input", width, 10)).toEqual([
      "is >14V",
      "MAX input",
    ]);
  });

  it("keeps ~1 breaks and empty lines, and a word wider than the width alone", () => {
    expect(wrapLines("a~1~1b", 100, 10)).toEqual(["a", "", "b"]);
    expect(wrapLines("x Supercalifragilistic y", 20, 10)).toEqual([
      "x",
      "Supercalifragilistic",
      "y",
    ]);
  });
});
