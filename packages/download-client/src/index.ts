export * from "./types.js";
export * from "./client.js";
export * from "./strategy.js";

export interface DownloadClientCapabilities {
  supportsReadableStreams: boolean;
  supportsFileSystemAccess: boolean;
  supportsIndexedDb: boolean;
}

export function detectDownloadCapabilities(): DownloadClientCapabilities {
  return {
    supportsReadableStreams: typeof ReadableStream !== "undefined",
    supportsFileSystemAccess: "showSaveFilePicker" in globalThis,
    supportsIndexedDb: typeof indexedDB !== "undefined",
  };
}
