export * from "./types.js";
export * from "./integrity.js";
export * from "./archive.js";
export * from "./client.js";
export * from "./vault.js";

export interface UploadClientCapabilities {
  supportsMultipart: boolean;
  supportsResume: boolean;
  supportsWebWorkers: boolean;
  supportsFolderSelection: boolean;
  supportsStreaming: boolean;
}

export function detectUploadCapabilities(): UploadClientCapabilities {
  return {
    supportsMultipart: typeof Blob !== "undefined" && typeof XMLHttpRequest !== "undefined",
    supportsResume: typeof indexedDB !== "undefined",
    supportsWebWorkers: typeof Worker !== "undefined",
    supportsFolderSelection: typeof HTMLInputElement !== "undefined" && "webkitdirectory" in HTMLInputElement.prototype,
    supportsStreaming: typeof ReadableStream !== "undefined",
  };
}
