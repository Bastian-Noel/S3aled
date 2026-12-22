import { createSHA256 } from "hash-wasm";
import type { IntegrityMode } from "./types.js";

const crc32cTable = createCrc32cTable();

export async function calculateBlobIntegrity(
  blob: Blob,
  mode: IntegrityMode,
  options: { chunkSizeBytes?: number; signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
): Promise<{ sha256?: string; crc32c?: string } | undefined> {
  if (mode === "none") return undefined;
  const chunkSize = options.chunkSizeBytes ?? 4 * 1024 ** 2;
  let offset = 0;
  if (mode === "sha256") {
    const hasher = await createSHA256();
    hasher.init();
    while (offset < blob.size) {
      options.signal?.throwIfAborted();
      const bytes = new Uint8Array(await blob.slice(offset, offset + chunkSize).arrayBuffer());
      hasher.update(bytes);
      offset += bytes.byteLength;
      options.onProgress?.(offset, blob.size);
    }
    return { sha256: hasher.digest("hex") };
  }
  let crc = 0xffffffff;
  while (offset < blob.size) {
    options.signal?.throwIfAborted();
    const bytes = new Uint8Array(await blob.slice(offset, offset + chunkSize).arrayBuffer());
    crc = updateCrc32c(crc, bytes);
    offset += bytes.byteLength;
    options.onProgress?.(offset, blob.size);
  }
  return { crc32c: ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0") };
}

export function crc32c(bytes: Uint8Array): string {
  return ((updateCrc32c(0xffffffff, bytes) ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
}

function updateCrc32c(initial: number, bytes: Uint8Array): number {
  let crc = initial;
  for (const byte of bytes) crc = crc32cTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return crc;
}

function createCrc32cTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? 0x82f63b78 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
}
