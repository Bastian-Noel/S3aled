import { describe, expect, it } from "vitest";
import { archiveMemoryRisk, chooseDownloadStrategy } from "./strategy.js";

const MiB = 1024 ** 2;
const firefox = { hasFilePicker: false, serviceWorkerStreaming: true, isIOS: false };
const ios = { hasFilePicker: false, serviceWorkerStreaming: false, isIOS: true };

describe("chooseDownloadStrategy", () => {
  it("keeps the streaming file picker whenever it exists", () => {
    expect(chooseDownloadStrategy({ sizeBytes: 5_000 * MiB, encrypted: true }, { ...firefox, hasFilePicker: true }).strategy).toBe("file-picker");
  });

  it("buffers small files to keep in-app resume and integrity", () => {
    expect(chooseDownloadStrategy({ sizeBytes: 50 * MiB, encrypted: false }, firefox)).toEqual({ strategy: "memory", memoryRisk: false });
  });

  it("hands large unencrypted files to the browser and streams large encrypted ones", () => {
    expect(chooseDownloadStrategy({ sizeBytes: 300 * MiB, encrypted: false }, firefox).strategy).toBe("native");
    expect(chooseDownloadStrategy({ sizeBytes: 300 * MiB, encrypted: true }, firefox).strategy).toBe("service-worker");
  });

  it("falls back to memory with a warning when no streaming path exists for an encrypted file", () => {
    expect(chooseDownloadStrategy({ sizeBytes: 300 * MiB, encrypted: true }, { ...firefox, serviceWorkerStreaming: false })).toEqual({ strategy: "memory", memoryRisk: true });
  });

  it("treats files as large earlier on iOS", () => {
    expect(chooseDownloadStrategy({ sizeBytes: 150 * MiB, encrypted: false }, ios).strategy).toBe("native");
    expect(chooseDownloadStrategy({ sizeBytes: 150 * MiB, encrypted: true }, ios)).toEqual({ strategy: "memory", memoryRisk: true });
    expect(archiveMemoryRisk(150 * MiB, ios)).toBe(true);
    expect(archiveMemoryRisk(150 * MiB, firefox)).toBe(false);
  });
});
