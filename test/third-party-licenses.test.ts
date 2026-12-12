import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LICENSES_FILE, renderThirdPartyLicenses } from "../scripts/third-party-licenses.js";

const root = path.resolve(import.meta.dirname, "..");

describe(LICENSES_FILE, () => {
  it("is the current rendering; run `npm run gen:licenses` after changing a dependency", () => {
    const text = renderThirdPartyLicenses(root);
    // every direct dependency is in it
    const { dependencies } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    for (const name of Object.keys(dependencies)) expect(text).toContain(`\n${name}@`);
    expect(readFileSync(path.join(root, LICENSES_FILE), "utf8")).toBe(text);
  });
});
