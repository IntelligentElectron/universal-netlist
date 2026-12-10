import { describe, expect, it } from "vitest";
import { parameterResolver } from "./parameters.js";

describe("parameterResolver", () => {
  const resolve = parameterResolver({
    sheet: { Title: "=DocumentName", Model: "=Model", Loop: "=Loop2", Loop2: "=Loop" },
    project: { Model: "M1" },
    documentName: "Sheet.SchDoc",
  });

  it("shows a plain text as written", () => {
    expect(resolve("R1")).toBe("R1");
  });

  it("reads a component's own parameter again when its value is =<another>", () => {
    expect(resolve("=Comment", { Comment: "=Value", Value: "10K" })).toBe("10K");
    expect(resolve("=Comment", { Comment: "=Title" })).toBe("Sheet.SchDoc");
  });

  it("passes a value written =<its own name> on to the next scope", () => {
    expect(resolve("=Model", { Model: "=Model" })).toBe("M1");
    expect(resolve("=Model")).toBe("M1");
  });

  it("never shows =<name> raw: an unknown name or a loop shows nothing", () => {
    expect(resolve("=Comment", { Comment: "=Unknown" })).toBe("");
    expect(resolve("=Loop")).toBe("");
    expect(resolve("=CurrentDate")).toBe("");
  });
});
