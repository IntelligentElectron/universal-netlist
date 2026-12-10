import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock only readdir; keep the rest of node:fs/promises (e.g. access) real.
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, readdir: vi.fn() };
});

import { readdir } from "node:fs/promises";
import { discoverKicadDesigns } from "./discovery.js";

const mockedReaddir = vi.mocked(readdir);
const withCode = (code: string): Error => Object.assign(new Error(code), { code });

describe("discoverKicadDesigns walker error handling", () => {
  beforeEach(() => {
    mockedReaddir.mockReset();
  });

  const folder = (name: string) => ({ name, isDirectory: () => true, isFile: () => false });

  it("skips a subfolder that fails to list, for any reason", async () => {
    // EINVAL: a system folder that refuses scandir; EIO: a disk error
    for (const code of ["EACCES", "EPERM", "ENOENT", "ENOTDIR", "ELOOP", "EINVAL", "EIO"]) {
      mockedReaddir
        .mockResolvedValueOnce([folder("sub")] as never)
        .mockRejectedValueOnce(withCode(code));
      await expect(discoverKicadDesigns("/root"), code).resolves.toEqual([]);
    }
  });

  it("passes on the failure of the folder the search starts at", async () => {
    mockedReaddir.mockRejectedValueOnce(withCode("ENOENT"));
    await expect(discoverKicadDesigns("/gone")).rejects.toThrow(/ENOENT/);
  });

  it("passes on any failure of the folder the search starts at (e.g. EIO)", async () => {
    mockedReaddir.mockRejectedValueOnce(withCode("EIO"));
    await expect(discoverKicadDesigns("/io-error")).rejects.toThrow(/EIO/);
  });
});
