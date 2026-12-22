import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { buildFileTree, createZipArchive } from "./archive.js";
import { calculateBlobIntegrity, crc32c } from "./integrity.js";
import { uploadLifecycleFraction } from "./client.js";

describe("headless upload primitives", () => {
  it("uses the standard CRC32C polynomial", async () => {
    const bytes = new TextEncoder().encode("123456789");
    expect(crc32c(bytes)).toBe("e3069283");
    await expect(calculateBlobIntegrity(new Blob([bytes]), "crc32c")).resolves.toEqual({ crc32c: "e3069283" });
  });

  it("preserves a folder hierarchy", () => {
    const first = new File(["a"], "a.txt");
    const second = new File(["bb"], "b.txt");
    const tree = buildFileTree([
      { file: first, relativePath: "project/docs/a.txt" },
      { file: second, relativePath: "project/b.txt" },
    ]);
    expect(tree[0]).toMatchObject({ name: "project", kind: "directory", sizeBytes: 3 });
    expect(tree[0]?.children?.[0]).toMatchObject({ name: "docs", kind: "directory", sizeBytes: 1 });
  });

  it("creates a valid streamed ZIP while preserving relative paths", async () => {
    const archive = await createZipArchive([
      { file: new File(["alpha"], "a.txt"), relativePath: "folder/a.txt" },
      { file: new File(["beta"], "b.txt"), relativePath: "folder/nested/b.txt" },
    ], { level: 1 });
    const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()));
    expect(new TextDecoder().decode(entries["folder/a.txt"])).toBe("alpha");
    expect(new TextDecoder().decode(entries["folder/nested/b.txt"])).toBe("beta");
  });

  it("keeps the full upload lifecycle monotonic across local and network phases", () => {
    const encrypted = [
      uploadLifecycleFraction("hashing", 100, true),
      uploadLifecycleFraction("encrypting", 0, true),
      uploadLifecycleFraction("encrypting", 100, true),
      uploadLifecycleFraction("reserving", 0, true),
      uploadLifecycleFraction("transferring", 50, true),
      uploadLifecycleFraction("finalizing", 100, true),
      uploadLifecycleFraction("completed", 100, true),
    ];
    expect(encrypted).toEqual([0.12, 0.12, 0.32, 0.32, 0.635, 0.97, 1]);
    expect(encrypted.every((value, index) => index === 0 || value >= encrypted[index - 1]!)).toBe(true);
  });
});
