import {
  abortableDelay,
  adaptiveTransferProfile,
  isAbortError,
  isExpiredSignature,
  isRetryableTransferError,
  JsonTransport,
  TransferHttpError,
  TransferTelemetry,
  waitForOnline,
} from "@s3aled/client-core";
import { base64UrlToBytes, importAesKwKey, unwrapContentKeyBase64Url } from "@s3aled/crypto";
import { IntegrityVerifier } from "./integrity.js";
import type {
  DownloadedFile,
  DownloadFileOptions,
  DownloadFilesOptions,
  DownloadOwnedFileOptions,
  DownloadSink,
  PublicTransferFile,
  PublicTransferPreview,
  V2DownloadClientOptions,
} from "./types.js";

/** Creates a constant-memory sink for the browser File System Access API. */
export async function createFileSystemDownloadSink(handle: {
  createWritable(): Promise<{
    write(data: Uint8Array): Promise<void>;
    close(): Promise<void>;
    abort?(reason?: unknown): Promise<void>;
  }>;
}): Promise<DownloadSink> {
  const writable = await handle.createWritable();
  return {
    write: (chunk) => writable.write(chunk),
    close: () => writable.close(),
    ...(writable.abort ? { abort: (reason: unknown) => writable.abort!(reason) } : {}),
  };
}

interface DownloadSessionResponse {
  session: { id: string };
  file: { id: string; name: string; sizeBytes: number; mimeType: string };
  directDownload: { url: string; headers?: Record<string, string> } | string;
  downloads?: Array<{
    file: { id: string; name: string; sizeBytes: number; mimeType: string };
    directDownload: { url: string; headers?: Record<string, string> } | string;
  }>;
}

export class V2DownloadClient {
  readonly transport: JsonTransport;
  private readonly fetcher: typeof fetch;

  constructor(options: V2DownloadClientOptions) {
    this.transport = options.transport;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  preview(token: string, signal?: AbortSignal): Promise<PublicTransferPreview> {
    return this.transport.request(`/v2/public/transfers/${encodeURIComponent(token)}`, signal ? { signal } : {});
  }

  /** Downloads exactly one selected file, even when the transfer contains a folder/group. */
  async downloadFile(
    token: string,
    file: PublicTransferFile,
    options: DownloadFileOptions = {},
  ): Promise<DownloadedFile> {
    let session: DownloadSessionResponse;
    try {
      session = await this.transport.request<DownloadSessionResponse>(
        `/v2/public/transfers/${encodeURIComponent(token)}/downloads`,
        {
          method: "POST",
          body: { fileId: file.id },
          ...(options.signal ? { signal: options.signal } : {}),
        },
      );
    } catch (error) {
      // The sink may already be an open browser download (Service Worker) or a created file (picker): close it as failed.
      await options.sink?.abort?.(error);
      throw error;
    }
    const direct = normalizeDirectDownload(session.directDownload);
    const progress = { bytes: 0 };
    try {
      const result = await processDirectDownload(this.fetcher, file, direct, options, this.urlRefresher(token, session.session.id, file.id, options.signal), progress);
      await reportDownloadCompletion(this.transport, token, session.session.id, options.signal);
      return result;
    } catch (error) {
      await this.reportFailure(token, session.session.id, progress.bytes);
      throw error;
    }
  }

  /** Downloads (and decrypts) a file its reader owns, from a URL signed for them: no share link, nothing counted. */
  downloadOwnedFile(file: PublicTransferFile, options: DownloadOwnedFileOptions): Promise<DownloadedFile> {
    const { url, refreshUrl, ...rest } = options;
    return processDirectDownload(this.fetcher, file, { url }, rest, refreshUrl && (async () => ({ url: await refreshUrl() })));
  }

  /**
   * Opens a counted "native" session for one unencrypted file and returns its attachment URL for the browser's
   * download manager. The URL is valid for the whole session (the browser resumes with it); the session is never
   * reported complete from here because the page cannot observe the browser download — the server completes it
   * at expiry. No in-app integrity check happens on this path.
   */
  async startNativeDownload(token: string, file: PublicTransferFile, signal?: AbortSignal): Promise<{ url: string; expiresAt?: string }> {
    if (file.encrypted) throw new Error("NATIVE_DOWNLOAD_UNSUPPORTED");
    const session = await this.transport.request<DownloadSessionResponse>(
      `/v2/public/transfers/${encodeURIComponent(token)}/downloads`,
      { method: "POST", body: { fileId: file.id, delivery: "native" }, ...(signal ? { signal } : {}) },
    );
    const expiresAt = (session.session as { expiresAt?: string }).expiresAt;
    return { url: normalizeDirectDownload(session.directDownload).url, ...(expiresAt ? { expiresAt } : {}) };
  }

  /** Downloads a complete group under one counted session for local archive creation. */
  async downloadFiles(
    token: string,
    files: PublicTransferFile[],
    options: DownloadFilesOptions = {},
  ): Promise<DownloadedFile[]> {
    if (!files.length) return [];
    const session = await this.transport.request<DownloadSessionResponse>(
      `/v2/public/transfers/${encodeURIComponent(token)}/downloads`,
      {
        method: "POST",
        body: { fileIds: files.map((file) => file.id) },
        ...(options.signal ? { signal: options.signal } : {}),
      },
    );
    const directByFileId = new Map((session.downloads ?? []).map((item) => [item.file.id, normalizeDirectDownload(item.directDownload)]));
    const progress = { bytes: 0 };
    let completedBytes = 0;
    try {
      const results: DownloadedFile[] = [];
      for (const file of files) {
        options.signal?.throwIfAborted();
        const direct = directByFileId.get(file.id);
        if (!direct) throw new Error("SIGNED_DOWNLOAD_MISSING");
        const fileProgress = { bytes: 0 };
        try {
          results.push(await processDirectDownload(this.fetcher, file, direct, options, this.urlRefresher(token, session.session.id, file.id, options.signal), fileProgress));
        } finally {
          progress.bytes = completedBytes + fileProgress.bytes;
        }
        completedBytes += file.storedSizeBytes;
      }
      await reportDownloadCompletion(this.transport, token, session.session.id, options.signal);
      return results;
    } catch (error) {
      await this.reportFailure(token, session.session.id, progress.bytes);
      throw error;
    }
  }

  /**
   * Signed GET URLs expire (default 30 min). Re-signing happens inside the already counted session,
   * so a resumed download never consumes a second download from the link's quota.
   */
  private urlRefresher(token: string, sessionId: string, fileId: string, signal?: AbortSignal): () => Promise<DirectDownload> {
    return async () => {
      const refreshed = await this.transport.request<{ downloads: Array<{ file: { id: string }; directDownload: DownloadSessionResponse["directDownload"] }> }>(
        `/v2/public/transfers/${encodeURIComponent(token)}/downloads/${encodeURIComponent(sessionId)}/urls`,
        { method: "POST", ...(signal ? { signal } : {}) },
      );
      const match = refreshed.downloads.find((item) => item.file.id === fileId);
      if (!match) throw new Error("SIGNED_DOWNLOAD_MISSING");
      return normalizeDirectDownload(match.directDownload);
    };
  }

  private async reportFailure(token: string, sessionId: string, offsetBytes: number) {
    await this.transport.request(`/v2/public/transfers/${encodeURIComponent(token)}/downloads/${encodeURIComponent(sessionId)}/fail`, {
      method: "POST",
      body: { offsetBytes },
    }).catch(() => undefined);
  }
}

async function reportDownloadCompletion(transport: JsonTransport, token: string, sessionId: string, signal?: AbortSignal) {
  let lastError: unknown;
  for (const delay of [0, 300, 900]) {
    if (delay) await abortableDelay(delay, signal);
    try {
      await transport.request(`/v2/public/transfers/${encodeURIComponent(token)}/downloads/${encodeURIComponent(sessionId)}/complete`, {
        method: "POST",
        ...(signal ? { signal } : {}),
      });
      return;
    } catch (error) {
      if ((error as Error).name === "AbortError") throw error;
      lastError = error;
    }
  }
  // The bytes are already verified and stored locally. A transient callback failure
  // must not replace that successful outcome with a misleading download failure.
  void lastError;
}

type DirectDownload = { url: string; headers?: Record<string, string> };

function normalizeDirectDownload(value: DownloadSessionResponse["directDownload"]): DirectDownload {
  return typeof value === "string" ? { url: value } : value;
}

const MAX_RESUME_ATTEMPTS = 8;

class DownloadProcessingError extends Error {
  constructor(readonly cause: unknown) {
    super("DOWNLOAD_PROCESSING_FAILED");
  }
}
const PROGRESS_INTERVAL_MS = 100;

/**
 * Streams one object into the sink while verifying (and decrypting) it.
 * Network cuts and stalls resume with an HTTP Range request from the exact byte reached:
 * the integrity verifier and the ciphertext queue keep their state, so nothing is re-read or re-written.
 */
async function processDirectDownload(
  fetcher: typeof fetch,
  file: PublicTransferFile,
  initial: DirectDownload,
  options: DownloadFileOptions & { contentKey?: CryptoKey },
  refreshUrl?: () => Promise<DirectDownload>,
  progressOut: { bytes: number } = { bytes: 0 },
): Promise<DownloadedFile> {
  const network = new TransferTelemetry(file.storedSizeBytes, "transferring");
  const processing = new TransferTelemetry(file.sourceSizeBytes, file.encrypted ? "decrypting" : "verifying");
  const collected: Uint8Array[] = [];
  const sink: DownloadSink = options.sink ?? { write: (chunk) => { collected.push(chunk.slice()); }, close: () => undefined };
  const { stallTimeoutMs } = adaptiveTransferProfile();
  let direct = initial;
  let downloaded = 0;
  let processed = 0;
  let lastEmit = 0;
  const emit = (force = false) => {
    const now = Date.now();
    if (!force && now - lastEmit < PROGRESS_INTERVAL_MS) return;
    lastEmit = now;
    options.onProgress?.({ ...network.update(downloaded, "transferring"), fileId: file.id, fileName: file.name, stage: "network" });
    options.onProgress?.({ ...processing.update(processed, file.encrypted ? "decrypting" : "verifying"), fileId: file.id, fileName: file.name, stage: "processing" });
  };
  try {
    const verifier = await IntegrityVerifier.create(file.integrity);
    let consume: (bytes: Uint8Array) => Promise<void>;
    let finish: () => void;
    if (file.encrypted) {
      if (!file.crypto || (!options.contentKey && (!file.shareWrappedCek || !options.shareFragmentSecret))) throw new Error("DOWNLOAD_DECRYPTION_KEY_REQUIRED");
      const contentKey = options.contentKey ?? await unwrapContentKeyBase64Url(file.shareWrappedCek!, await importAesKwKey(options.shareFragmentSecret!));
      const ciphertext = new ChunkQueue();
      const descriptors = [...file.crypto.chunks].sort((left, right) => left.index - right.index);
      let chunkIndex = 0;
      consume = async (bytes) => {
        ciphertext.push(bytes);
        while (chunkIndex < descriptors.length && ciphertext.length >= descriptors[chunkIndex]!.ciphertextSizeBytes) {
          const descriptor = descriptors[chunkIndex]!;
          const encryptedChunk = ciphertext.take(descriptor.ciphertextSizeBytes);
          const plain = new Uint8Array(await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: toArrayBuffer(base64UrlToBytes(descriptor.iv)) }, contentKey, toArrayBuffer(encryptedChunk),
          ));
          verifier.update(plain);
          await sink.write(plain);
          processed += plain.byteLength;
          chunkIndex += 1;
        }
      };
      finish = () => { if (ciphertext.length !== 0 || chunkIndex !== descriptors.length) throw new Error("ENCRYPTED_STREAM_TRUNCATED"); };
    } else {
      consume = async (bytes) => {
        verifier.update(bytes);
        await sink.write(bytes);
        processed += bytes.byteLength;
      };
      finish = () => undefined;
    }

    for (let attempt = 1; ; attempt += 1) {
      options.signal?.throwIfAborted();
      try {
        await streamFrom(fetcher, direct, downloaded, file.storedSizeBytes, stallTimeoutMs, options.signal, async (bytes) => {
          // Never write past the declared size, even if a server ignores the Range end.
          const room = file.storedSizeBytes - downloaded;
          const slice = bytes.byteLength > room ? bytes.subarray(0, room) : bytes;
          downloaded += slice.byteLength;
          progressOut.bytes = downloaded;
          // These bytes are already counted as received: a failure while decrypting or writing them must
          // never be mistaken for a network cut and "resumed" past them.
          try {
            await consume(slice);
          } catch (error) {
            throw new DownloadProcessingError(error);
          }
          emit();
        });
        // A connection closed cleanly before the end is a cut, not a success: resume it.
        if (downloaded < file.storedSizeBytes) throw new TransferHttpError("SIGNED_DOWNLOAD_TRUNCATED", 0);
        break;
      } catch (error) {
        if (error instanceof DownloadProcessingError) throw error.cause;
        if (isAbortError(error) && options.signal?.aborted) throw error;
        const expired = isExpiredSignature(error);
        if (attempt >= MAX_RESUME_ATTEMPTS || (!expired && !isRetryableTransferError(error))) throw error;
        options.onRetry?.({ fileId: file.id, attempt: attempt + 1, offline: typeof navigator !== "undefined" && navigator.onLine === false, resumeFromBytes: downloaded });
        await waitForOnline(options.signal);
        await abortableDelay(Math.min(15_000, 400 * 2 ** (attempt - 1)) * (0.5 + Math.random() / 2), options.signal);
        if (expired) {
          if (!refreshUrl) throw error;
          direct = await refreshUrl();
        }
      }
    }
    finish();
    emit(true);
    if (downloaded !== file.storedSizeBytes) throw new Error("DOWNLOAD_SIZE_MISMATCH");
    if (!verifier.verify()) throw new Error("DOWNLOAD_INTEGRITY_FAILED");
    await sink.close();
    options.onProgress?.({ ...processing.update(file.sourceSizeBytes, "completed"), fileId: file.id, fileName: file.name, stage: "processing" });
    return { file, integrityVerified: true, ...(!options.sink ? { blob: new Blob(collected.map(toArrayBuffer), { type: file.mimeType }) } : {}) };
  } catch (error) {
    await sink.abort?.(error);
    throw error;
  }
}

/** One GET (ranged when `offset > 0`), aborted and reported as retryable when no byte arrives for `stallTimeoutMs`. */
async function streamFrom(
  fetcher: typeof fetch,
  direct: DirectDownload,
  offset: number,
  totalBytes: number,
  stallTimeoutMs: number,
  signal: AbortSignal | undefined,
  onChunk: (bytes: Uint8Array) => Promise<void>,
): Promise<void> {
  if (offset >= totalBytes && totalBytes > 0) return;
  const controller = new AbortController();
  const forward = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", forward, { once: true });
  let stalled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { stalled = true; controller.abort(); }, stallTimeoutMs); };
  try {
    arm();
    const headers = new Headers(direct.headers);
    if (offset > 0) headers.set("range", `bytes=${offset}-`);
    let response: Response;
    try {
      response = await fetcher(direct.url, { method: "GET", headers, signal: controller.signal });
    } catch (error) {
      throw stalled ? new TransferHttpError("SIGNED_DOWNLOAD_STALLED", 0) : isAbortError(error) ? error : new TransferHttpError("SIGNED_DOWNLOAD_NETWORK_ERROR", 0);
    }
    if (!response.ok || !response.body) throw new TransferHttpError(`SIGNED_DOWNLOAD_FAILED_${response.status}`, response.status);
    // A server that ignores Range answers 200 with the full body: skip what we already have.
    let skip = offset > 0 && response.status !== 206 ? offset : 0;
    const reader = response.body.getReader();
    try {
      while (true) {
        let result: ReadableStreamReadResult<Uint8Array>;
        try { result = await reader.read(); } catch (error) {
          throw stalled ? new TransferHttpError("SIGNED_DOWNLOAD_STALLED", 0) : isAbortError(error) && signal?.aborted ? error : new TransferHttpError("SIGNED_DOWNLOAD_INTERRUPTED", 0);
        }
        if (result.done) break;
        arm();
        let bytes = result.value;
        if (skip > 0) {
          const dropped = Math.min(skip, bytes.byteLength);
          skip -= dropped;
          bytes = bytes.subarray(dropped);
          if (!bytes.byteLength) continue;
        }
        await onChunk(bytes);
      }
    } finally {
      try { reader.releaseLock(); } catch { /* a pending read after abort keeps the lock; the stream is discarded anyway */ }
    }
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener("abort", forward);
  }
}

class ChunkQueue {
  private chunks: Uint8Array[] = [];
  length = 0;
  push(value: Uint8Array): void { this.chunks.push(value); this.length += value.byteLength; }
  take(size: number): Uint8Array {
    if (size > this.length) throw new Error("CHUNK_QUEUE_UNDERFLOW");
    const output = new Uint8Array(size);
    let offset = 0;
    while (offset < size) {
      const first = this.chunks[0]!;
      const count = Math.min(first.byteLength, size - offset);
      output.set(first.subarray(0, count), offset);
      if (count === first.byteLength) this.chunks.shift();
      else this.chunks[0] = first.subarray(count);
      offset += count;
      this.length -= count;
    }
    return output;
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
