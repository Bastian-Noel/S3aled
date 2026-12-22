import {
  adaptiveTransferProfile,
  estimateClientCost,
  isAbortError,
  isExpiredSignature,
  JsonTransport,
  retryTransfer,
  TransferHttpError,
  TransferTelemetry,
  type ClientCostEstimate,
  type PublicPricingCatalog,
  type TransferTelemetrySnapshot,
} from "@s3aled/client-core";
import {
  encryptBlobByChunk,
  encryptSecretForOwner,
  generateContentEncryptionKey,
  generateShareFragmentSecret,
  importAesKwKey,
  wrapContentKeyBase64Url,
  wrapContentKeyForOwner,
} from "@s3aled/crypto";
import { collectBrowserFiles, createZipArchive, normalizeRelativePath } from "./archive.js";
import { calculateBlobIntegrity } from "./integrity.js";
import type {
  BrowserFileInput,
  HeadlessUploadOptions,
  UploadedClientFile,
  V2UploadClientOptions,
} from "./types.js";

interface UploadRecord {
  id: string;
  fileId: string;
  mode: "single" | "multipart";
  partSizeBytes?: number;
  fileName: string;
  state: string;
  parts: Array<{ partNumber: number; sizeBytes: number; etag: string }>;
  expiresAt: string;
}

export interface UploadCreation {
  upload: UploadRecord;
  uploadToken: string;
  /** Quote the session was opened with: a session is only resumed under the same quote. */
  costEstimateId?: string;
  /** What the session belongs to (quote, file-request submission, guest claim): it only resumes under the same one. */
  resumeScope?: string;
  directUpload?: {
    url: string;
    headers?: Record<string, string>;
    constraints?: { contentType: string; contentLength: number };
  };
}

/** Locks the keys of encrypted files behind a new secret that only travels in the share link (#key=…). */
export async function sealShareKeys(files: UploadedClientFile[]) {
  const encrypted = files.filter((file) => file.encrypted);
  if (encrypted.length === 0) return undefined;
  if (encrypted.some((file) => !file.contentKey)) throw new Error("CONTENT_KEY_NOT_AVAILABLE");
  const shareFragmentSecret = generateShareFragmentSecret();
  const wrappingKey = await importAesKwKey(shareFragmentSecret);
  const wrappedFileKeys = await Promise.all(encrypted.map(async (file) => ({
    fileId: file.id,
    shareWrappedCek: await wrapContentKeyBase64Url(file.contentKey!, wrappingKey),
    wrapAlgorithm: "AES-KW",
  })));
  return { shareFragmentSecret, wrappedFileKeys };
}

export class V2UploadClient {
  readonly transport: JsonTransport;
  private readonly multipartThresholdBytes: number;
  private readonly multipartPartSizeBytes: number;
  private readonly batchSize: number;
  private readonly concurrency: number;
  private readonly stallTimeoutMs: number;
  private readonly resumeStore: UploadResumeStore;
  private purgePromise: Promise<void> | undefined;

  constructor(options: V2UploadClientOptions & { resumeStore?: UploadResumeStore }) {
    this.transport = options.transport;
    this.multipartThresholdBytes = options.multipartThresholdBytes ?? 100 * 1024 ** 2;
    this.multipartPartSizeBytes = options.multipartPartSizeBytes ?? 16 * 1024 ** 2;
    this.batchSize = options.presignBatchSize ?? 24;
    const profile = adaptiveTransferProfile();
    this.concurrency = options.defaultConcurrency ?? profile.concurrency;
    this.stallTimeoutMs = profile.stallTimeoutMs;
    this.resumeStore = options.resumeStore ?? new IndexedDbUploadResumeStore();
  }

  estimateLocally(
    catalog: PublicPricingCatalog,
    files: Array<{ sizeBytes: number }>,
    expiryDays: number,
    maxDownloads: number | null,
  ): ClientCostEstimate {
    return estimateClientCost(catalog, {
      files,
      expiryDays,
      maxDownloads,
      multipartThresholdBytes: this.multipartThresholdBytes,
      multipartPartSizeBytes: this.multipartPartSizeBytes,
    });
  }

  async requestServerEstimate(input: {
    files: Array<{ name: string; sizeBytes: number; mimeType: string; relativePath?: string }>;
    expiryDays: number;
    maxDownloads: number | null;
    encrypted: boolean;
    zipBeforeUpload: boolean;
    signal?: AbortSignal;
  }) {
    const { signal, ...body } = input;
    return this.transport.request<{ estimate: { id: string; maximumLifecycleMicros: number; expiresAt: string } }>(
      "/v2/costs/estimate",
      { method: "POST", body, ...(signal ? { signal } : {}) },
    );
  }

  async uploadFiles(files: Iterable<File> | BrowserFileInput[], options: HeadlessUploadOptions): Promise<UploadedClientFile[]> {
    const prepared = await this.prepareFiles(files, options);
    return this.uploadPreparedFiles(prepared, options);
  }

  /** Performs optional ZIP preparation first, so the UI can request and show the exact quote before upload. */
  async prepareFiles(
    files: Iterable<File> | BrowserFileInput[],
    options: Pick<HeadlessUploadOptions, "zipMode" | "zipLevel" | "signal" | "onProgress"> = {},
  ): Promise<BrowserFileInput[]> {
    options.signal?.throwIfAborted();
    const inputs = isBrowserFileInputs(files) ? [...files] : collectBrowserFiles(files as Iterable<File>);
    if (inputs.length === 0) throw new Error("NO_FILES_SELECTED");
    const zipMode = options.zipMode ?? "NEVER";
    const shouldZip = zipMode === "ALWAYS" || (zipMode === "AUTO" && inputs.length >= 500);
    const prepared = shouldZip
      ? (() => {
          const zipTelemetry = new TransferTelemetry(inputs.reduce((sum, item) => sum + item.file.size, 0), "compressing");
          return createZipArchive(inputs, {
            ...(options.zipLevel !== undefined ? { level: options.zipLevel } : {}),
            ...(options.signal ? { signal: options.signal } : {}),
            onProgress: (done, total) => options.onProgress?.({
              ...zipTelemetry.setTotalBytes(total),
              ...zipTelemetry.update(done, "compressing"),
              fileName: "archive.zip",
              fileIndex: 1,
              fileCount: 1,
            }),
          }).then((file) => [{ file, relativePath: file.name }]);
        })()
      : inputs;
    return prepared;
  }

  async uploadPreparedFiles(prepared: BrowserFileInput[], options: HeadlessUploadOptions): Promise<UploadedClientFile[]> {
    const resolvedPrepared = prepared;
    if (resolvedPrepared.length === 0) throw new Error("NO_FILES_SELECTED");
    const results: UploadedClientFile[] = [];
    const totalSourceBytes = resolvedPrepared.reduce((sum, item) => sum + item.file.size, 0);
    let completedSourceBytes = 0;
    for (let index = 0; index < resolvedPrepared.length; index += 1) {
      const item = resolvedPrepared[index]!;
      const result = await this.uploadOne(item, options.onProgress ? {
        ...options,
        onProgress: (snapshot) => {
          const fraction = uploadLifecycleFraction(snapshot.phase, snapshot.progressPercent, options.encrypted);
          const overallBytes = Math.min(totalSourceBytes, completedSourceBytes + item.file.size * fraction);
          options.onProgress?.({
            ...snapshot,
            totalBytes: totalSourceBytes,
            transferredBytes: overallBytes,
            progressPercent: totalSourceBytes > 0 ? overallBytes / totalSourceBytes * 100 : 100,
          });
        },
      } : options, index, resolvedPrepared.length);
      results.push(result);
      completedSourceBytes += item.file.size;
    }
    return results;
  }

  async createTransfer(
    files: UploadedClientFile[],
    input: {
      label?: string;
      message?: string;
      expiresAt: string;
      maxDownloads: number | null;
      linkLocale: string;
      costEstimateId?: string;
      receipt?: boolean;
      ownerPublicKeySpki?: string;
      signal?: AbortSignal;
    },
  ): Promise<{ transfer: { id: string }; token: string; shareFragmentSecret?: string; shareUrlPath: string }> {
    const sealed = await sealShareKeys(files);
    const shareFragmentSecret = sealed?.shareFragmentSecret;
    const wrappedFileKeys = sealed?.wrappedFileKeys;
    const ownerWrappedShareSecret = shareFragmentSecret && input.ownerPublicKeySpki
      ? await encryptSecretForOwner(shareFragmentSecret, input.ownerPublicKeySpki)
      : undefined;
    const response = await this.transport.request<{ transfer: { id: string }; token: string }>("/v2/transfers", {
      method: "POST",
      body: {
        fileIds: files.map((file) => file.id),
        label: input.label,
        message: input.message,
        expiresAt: input.expiresAt,
        maxDownloads: input.maxDownloads,
        costEstimateId: input.costEstimateId,
        linkLocale: input.linkLocale,
        receipt: input.receipt,
        security: {
          wrappedFileKeys,
          ownerWrappedShareSecret,
        },
      },
      ...(input.signal ? { signal: input.signal } : {}),
    });
    if (input.ownerPublicKeySpki) {
      const ownerWrappedToken = await encryptSecretForOwner(response.token, input.ownerPublicKeySpki);
      await this.transport.request(`/v2/transfers/${encodeURIComponent(response.transfer.id)}/link-envelope`, {
        method: "PUT",
        body: { ownerWrappedToken },
        ...(input.signal ? { signal: input.signal } : {}),
      });
    }
    return {
      ...response,
      ...(shareFragmentSecret ? { shareFragmentSecret } : {}),
      shareUrlPath: `/${encodeURIComponent(response.token)}${shareFragmentSecret ? `#key=${encodeURIComponent(shareFragmentSecret)}` : ""}`,
    };
  }

  private async uploadOne(
    item: BrowserFileInput,
    options: HeadlessUploadOptions,
    fileIndex: number,
    fileCount: number,
  ): Promise<UploadedClientFile> {
    const source = item.file;
    let telemetry = new TransferTelemetry(source.size, "hashing");
    // Byte-level progress fires hundreds of times per second; the UI only needs ~10 frames/s.
    // Phase changes and terminal states are always delivered immediately.
    let lastPhase: TransferTelemetrySnapshot["phase"] | undefined;
    let lastEmitAt = 0;
    const emit = (snapshot: TransferTelemetrySnapshot) => {
      const now = Date.now();
      const important = snapshot.phase !== lastPhase || snapshot.phase === "completed" || snapshot.phase === "failed";
      if (!important && now - lastEmitAt < 100) return;
      lastPhase = snapshot.phase;
      lastEmitAt = now;
      options.onProgress?.({ ...snapshot, fileName: source.name, fileIndex: fileIndex + 1, fileCount });
    };
    emit(telemetry.setPhase("hashing"));
    const integrity = await calculateBlobIntegrity(source, options.integrityMode, {
      ...(options.signal ? { signal: options.signal } : {}),
      onProgress: (done) => emit(telemetry.update(done, "hashing")),
    });

    let payload: Blob = source;
    let contentKey: CryptoKey | undefined;
    let ownerWrappedCek: string | undefined;
    let cryptoManifest: Record<string, unknown> | undefined;
    if (options.encrypted) {
      // A guest's files stay unreadable for the owner of the link: no owner copy of the key.
      const guest = options.source?.kind === "GUEST_PASS";
      if (!guest && !options.ownerPublicKeySpki) throw new Error("OWNER_PUBLIC_KEY_REQUIRED");
      telemetry = new TransferTelemetry(source.size, "encrypting");
      emit(telemetry.setPhase("encrypting"));
      contentKey = await generateContentEncryptionKey();
      if (!guest) ownerWrappedCek = await wrapContentKeyForOwner(contentKey, options.ownerPublicKeySpki!);
      const encrypted = await encryptBlobByChunk(source, contentKey, 8 * 1024 ** 2, (done) => emit(telemetry.update(done, "encrypting")), options.signal);
      payload = encrypted.blob;
      cryptoManifest = {
        ...encrypted.manifest,
        ...(ownerWrappedCek ? { ownerWrappedCek } : {}),
        wrapAlgorithm: "RSA-OAEP-3072-SHA256",
      };
    }

    telemetry = new TransferTelemetry(payload.size, "reserving");
    emit(telemetry.setPhase("reserving"));
    const fingerprint = await fileFingerprint(item, options.encrypted, integrity);
    // Encrypted payloads get a fresh content key on every attempt, so their bytes differ: only plain uploads resume.
    const scope = resumeScopeOf(options.source, options.costEstimateId);
    const resumed = !options.encrypted ? await this.resumableUpload(fingerprint, scope, options.signal) : undefined;
    let creation: UploadCreation;
    if (resumed) {
      creation = resumed;
    } else {
      creation = await this.transport.request<UploadCreation>("/v2/uploads", {
        method: "POST",
        body: {
          fileName: source.name,
          relativePath: normalizeRelativePath(item.relativePath),
          sizeBytes: source.size,
          storedSizeBytes: payload.size,
          mimeType: source.type || "application/octet-stream",
          encrypted: options.encrypted,
          integrityMode: options.integrityMode,
          source: options.source,
          costEstimateId: options.costEstimateId,
        },
        ...(options.signal ? { signal: options.signal } : {}),
      });
    }
    // Every later save of this session (one per finished part) must keep what it belongs to, or it stops resuming.
    if (options.costEstimateId) creation.costEstimateId = options.costEstimateId;
    if (scope) creation.resumeScope = scope;
    // A single-request session is remembered too, not to resume it but to release it if the page dies mid-PUT:
    // otherwise it keeps holding a deposit's reservation and the next attempt is refused.
    if (!resumed && !options.encrypted) await this.resumeStore.put(fingerprint, creation);

    const heartbeatTimer = setInterval(() => {
      void this.transport.request(`/v2/uploads/${creation.upload.id}/heartbeat`, {
        method: "POST",
        headers: { "x-upload-token": creation.uploadToken },
        ...(options.signal ? { signal: options.signal } : {}),
      }).catch(() => undefined);
    }, 30_000);
    try {
      let parts: Array<{ partNumber: number; etag: string }> | undefined;
      if (creation.upload.mode === "single") {
        if (!creation.directUpload) throw new Error("SIGNED_PUT_URL_MISSING");
        if (
          creation.directUpload.constraints &&
          creation.directUpload.constraints.contentLength !== payload.size
        )
          throw new Error("SIGNED_UPLOAD_SIZE_MISMATCH");
        emit(telemetry.setPhase("transferring"));
        const direct = creation.directUpload;
        await retryTransfer(
          () => putBlobWithProgress(direct.url, payload, direct.headers ?? {}, (done) => emit(telemetry.update(done, "transferring")), {
            ...(options.signal ? { signal: options.signal } : {}),
            stallTimeoutMs: this.stallTimeoutMs,
          }),
          {
            ...(options.signal ? { signal: options.signal } : {}),
            onRetry: (_error, attempt) => {
              options.onRetry?.({ fileName: source.name, attempt, offline: isOffline() });
              emit(telemetry.update(0, "transferring"));
            },
          },
        );
      } else {
        parts = await this.uploadMultipart(creation, payload, fingerprint, telemetry, emit, options);
      }
      emit(telemetry.setPhase("finalizing"));
      const completed = await this.transport.request<{ file: { id: string; name: string; sourceSizeBytes: number; storedSizeBytes: number } }>(
        `/v2/uploads/${creation.upload.id}/complete`,
        {
          method: "POST",
          headers: { "x-upload-token": creation.uploadToken },
          body: { parts, integrity, crypto: cryptoManifest },
          ...(options.signal ? { signal: options.signal } : {}),
        },
      );
      await this.resumeStore.delete(fingerprint);
      emit(telemetry.update(payload.size, "completed"));
      return {
        id: completed.file.id,
        name: source.name,
        relativePath: item.relativePath,
        sourceSizeBytes: source.size,
        storedSizeBytes: payload.size,
        encrypted: options.encrypted,
        ...(integrity ? { integrity } : {}),
        ...(contentKey ? { contentKey } : {}),
        ...(ownerWrappedCek ? { ownerWrappedCek } : {}),
      };
    } catch (error) {
      emit(telemetry.setPhase("failed"));
      // A single-request session cannot resume: release it, or it keeps counting against the storage reservation
      // (and against a deposit's file count) until it expires.
      if (creation.upload.mode === "single") {
        await this.resumeStore.delete(fingerprint).catch(() => undefined);
        void this.transport.request(`/v2/uploads/${encodeURIComponent(creation.upload.id)}`, {
          method: "DELETE",
          headers: { "x-upload-token": creation.uploadToken },
        }).catch(() => undefined);
      }
      throw error;
    } finally {
      clearInterval(heartbeatTimer);
    }
  }

  private async uploadMultipart(
    creation: UploadCreation,
    payload: Blob,
    fingerprint: string,
    telemetry: TransferTelemetry,
    emit: (snapshot: TransferTelemetrySnapshot) => void,
    options: HeadlessUploadOptions,
  ): Promise<Array<{ partNumber: number; etag: string }>> {
    const partSize = creation.upload.partSizeBytes ?? this.multipartPartSizeBytes;
    const parts = Array.from({ length: Math.ceil(payload.size / partSize) }, (_, index) => ({
      partNumber: index + 1,
      blob: payload.slice(index * partSize, Math.min(payload.size, (index + 1) * partSize)),
    }));
    const completed = new Map(creation.upload.parts.map((part) => [part.partNumber, part.etag]));
    const completedBytes = new Map(creation.upload.parts.map((part) => [part.partNumber, part.sizeBytes]));
    const active = new Map<number, number>();
    const sum = (values: Iterable<number>) => { let total = 0; for (const value of values) total += value; return total; };
    const report = () => emit(telemetry.update(sum(completedBytes.values()) + sum(active.values()), "transferring"));
    report();
    const pending = parts.filter((part) => !completed.has(part.partNumber));
    // One failing part must stop its siblings instead of letting them upload bytes that will be discarded.
    const failure = new AbortController();
    const forwardAbort = () => failure.abort(options.signal?.reason);
    options.signal?.addEventListener("abort", forwardAbort, { once: true });
    const signal = failure.signal;
    const signParts = async (batch: typeof parts) => {
      const signed = await this.transport.request<{ parts: Array<{ partNumber: number; url: string; constraints?: { contentLength: number } }> }>(
        `/v2/uploads/${creation.upload.id}/parts`,
        {
          method: "POST",
          headers: { "x-upload-token": creation.uploadToken },
          body: { parts: batch.map((part) => ({ partNumber: part.partNumber, sizeBytes: part.blob.size })) },
          signal,
        },
      );
      return new Map(signed.parts.map((part) => [part.partNumber, part]));
    };
    try {
      for (let offset = 0; offset < pending.length; offset += this.batchSize) {
        const batch = pending.slice(offset, offset + this.batchSize);
        const signedByPart = await retryTransfer(() => signParts(batch), { signal });
        await runPool(batch, options.concurrency ?? this.concurrency, async (part) => {
          let signedPart = signedByPart.get(part.partNumber);
          if (!signedPart) throw new Error("SIGNED_PART_URL_MISSING");
          if (signedPart.constraints && signedPart.constraints.contentLength !== part.blob.size) throw new Error("SIGNED_PART_SIZE_MISMATCH");
          const etag = await retryTransfer(
            () => putBlobWithProgress(signedPart!.url, part.blob, {}, (done) => { active.set(part.partNumber, done); report(); }, {
              signal,
              requireEtag: true,
              stallTimeoutMs: this.stallTimeoutMs,
            }),
            {
              signal,
              // A part URL may expire during a long upload (or after a resume): sign it again and retry.
              shouldRetry: isExpiredSignature,
              onRetry: async (error, attempt) => {
                options.onRetry?.({ fileName: creation.upload.fileName, attempt, offline: isOffline() });
                active.set(part.partNumber, 0);
                report();
                if (isExpiredSignature(error)) signedPart = (await signParts([part])).get(part.partNumber) ?? signedPart;
              },
            },
          );
          await retryTransfer(() => this.transport.request(`/v2/uploads/${creation.upload.id}/parts/${part.partNumber}`, {
            method: "PUT",
            headers: { "x-upload-token": creation.uploadToken },
            body: { etag, sizeBytes: part.blob.size },
            signal,
          }), { signal });
          active.delete(part.partNumber);
          completed.set(part.partNumber, etag);
          completedBytes.set(part.partNumber, part.blob.size);
          creation.upload.parts = [...completed.entries()].map(([partNumber, partEtag]) => ({ partNumber, etag: partEtag, sizeBytes: parts[partNumber - 1]!.blob.size }));
          if (!options.encrypted) await this.resumeStore.put(fingerprint, creation).catch(() => undefined);
        }, (error) => { if (!isAbortError(error)) failure.abort(error); });
      }
    } catch (error) {
      // Surface the root cause rather than the AbortError of the siblings it cancelled.
      if (isAbortError(error) && signal.aborted && signal.reason instanceof Error && !isAbortError(signal.reason)) throw signal.reason;
      throw error;
    } finally {
      options.signal?.removeEventListener("abort", forwardAbort);
    }
    return [...completed.entries()].map(([partNumber, etag]) => ({ partNumber, etag })).sort((a, b) => a.partNumber - b.partNumber);
  }

  /**
   * Returns a stored multipart session only if the server still knows it, with the server's list of confirmed parts.
   * A stale local record (expired, completed, cancelled) is dropped so a fresh upload starts transparently.
   */
  private async resumableUpload(fingerprint: string, scope: string | undefined, signal?: AbortSignal): Promise<UploadCreation | undefined> {
    this.purgePromise ??= this.resumeStore.purgeExpired?.(Date.now()).catch(() => undefined) ?? Promise.resolve();
    await this.purgePromise;
    const stored = await this.resumeStore.get(fingerprint).catch(() => undefined);
    if (!stored || new Date(stored.upload.expiresAt).getTime() <= Date.now()) {
      if (stored) await this.resumeStore.delete(fingerprint).catch(() => undefined);
      return undefined;
    }
    // A single-request session never resumes (its bytes go in one PUT), and a session opened under another quote
    // cannot join this transfer (the server requires one quote per transfer): release it and start a fresh one.
    if (stored.upload.mode !== "multipart" || (stored.resumeScope ?? stored.costEstimateId ?? undefined) !== (scope ?? undefined)) {
      await this.resumeStore.delete(fingerprint).catch(() => undefined);
      // Awaited: the session still counts against the reservation until it is released.
      await this.transport.request(`/v2/uploads/${encodeURIComponent(stored.upload.id)}`, {
        method: "DELETE",
        headers: { "x-upload-token": stored.uploadToken },
      }).catch(() => undefined);
      return undefined;
    }
    try {
      const remote = await this.transport.request<{ upload: UploadRecord }>(`/v2/uploads/${encodeURIComponent(stored.upload.id)}`, {
        headers: { "x-upload-token": stored.uploadToken },
        ...(signal ? { signal } : {}),
      });
      if (!["RESERVED", "UPLOADING"].includes(remote.upload.state)) throw new Error("UPLOAD_NOT_RESUMABLE");
      return { upload: { ...stored.upload, ...remote.upload, parts: remote.upload.parts ?? [] }, uploadToken: stored.uploadToken };
    } catch (error) {
      if (isAbortError(error)) throw error;
      await this.resumeStore.delete(fingerprint).catch(() => undefined);
      return undefined;
    }
  }
}

/** Account sends resume under their quote; deposits under their submission or guest claim. */
function resumeScopeOf(source: HeadlessUploadOptions["source"], costEstimateId: string | undefined): string | undefined {
  if (source.kind === "FILE_REQUEST") return `request:${source.submissionId}`;
  if (source.kind === "GUEST_PASS") return `pass:${source.token}:${source.claimToken.slice(0, 12)}`;
  return costEstimateId;
}

export interface UploadResumeStore {
  get(fingerprint: string): Promise<UploadCreation | undefined>;
  put(fingerprint: string, value: UploadCreation): Promise<void>;
  delete(fingerprint: string): Promise<void>;
  /** Optional housekeeping: removes records whose server session already expired. */
  purgeExpired?(now: number): Promise<void>;
}

export class IndexedDbUploadResumeStore implements UploadResumeStore {
  private readonly memory = new Map<string, UploadCreation>();
  async get(fingerprint: string): Promise<UploadCreation | undefined> {
    if (typeof indexedDB === "undefined") return this.memory.get(fingerprint);
    return this.operation("readonly", (store) => requestResult(store.get(fingerprint)));
  }
  async put(fingerprint: string, value: UploadCreation): Promise<void> {
    if (typeof indexedDB === "undefined") { this.memory.set(fingerprint, value); return; }
    await this.operation("readwrite", async (store) => { await requestResult(store.put(value, fingerprint)); });
  }
  async delete(fingerprint: string): Promise<void> {
    if (typeof indexedDB === "undefined") { this.memory.delete(fingerprint); return; }
    await this.operation("readwrite", async (store) => { await requestResult(store.delete(fingerprint)); });
  }
  async purgeExpired(now: number): Promise<void> {
    if (typeof indexedDB === "undefined") {
      for (const [key, value] of this.memory) if (new Date(value.upload.expiresAt).getTime() <= now) this.memory.delete(key);
      return;
    }
    await this.operation("readwrite", (store) => new Promise<void>((resolve, reject) => {
      const cursorRequest = store.openCursor();
      cursorRequest.onerror = () => reject(cursorRequest.error);
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) { resolve(); return; }
        const value = cursor.value as UploadCreation | undefined;
        if (!value?.upload?.expiresAt || new Date(value.upload.expiresAt).getTime() <= now) cursor.delete();
        cursor.continue();
      };
    }));
  }
  private async operation<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => Promise<T>): Promise<T> {
    const database = await openResumeDatabase();
    try { return await action(database.transaction("uploads", mode).objectStore("uploads")); }
    finally { database.close(); }
  }
}

function putBlobWithProgress(
  url: string,
  blob: Blob,
  headers: Record<string, string>,
  onProgress: (loadedBytes: number) => void,
  options: { signal?: AbortSignal; requireEtag?: boolean; stallTimeoutMs?: number } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) { reject(new DOMException("Upload aborted", "AbortError")); return; }
    const request = new XMLHttpRequest();
    const stallTimeoutMs = options.stallTimeoutMs ?? 45_000;
    let stalled = false;
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    // A connection that silently stops moving bytes (Wi-Fi handover, sleeping laptop) never errors on its own.
    const armStallTimer = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => { stalled = true; request.abort(); }, stallTimeoutMs);
    };
    const onAbort = () => request.abort();
    const settle = () => { if (stallTimer) clearTimeout(stallTimer); options.signal?.removeEventListener("abort", onAbort); };
    request.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => { armStallTimer(); onProgress(event.loaded); };
    request.onerror = () => { settle(); reject(new TransferHttpError("SIGNED_UPLOAD_NETWORK_ERROR", 0)); };
    request.onabort = () => {
      settle();
      reject(stalled ? new TransferHttpError("SIGNED_UPLOAD_STALLED", 0) : new DOMException("Upload aborted", "AbortError"));
    };
    request.onload = () => {
      settle();
      if (request.status < 200 || request.status >= 300) { reject(new TransferHttpError(`SIGNED_UPLOAD_FAILED_${request.status}`, request.status)); return; }
      const etag = request.getResponseHeader("etag")?.replace(/^W\//, "").trim() ?? "";
      if (options.requireEtag && !etag) { reject(new TransferHttpError("S3_ETAG_NOT_EXPOSED_BY_CORS", request.status, false)); return; }
      onProgress(blob.size);
      resolve(etag);
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });
    armStallTimer();
    request.send(blob);
  });
}

/** Runs workers in parallel; after the first failure no new item starts and `onFailure` can cancel in-flight ones. */
async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>, onFailure?: (error: unknown) => void): Promise<void> {
  let next = 0;
  let failed = false;
  await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), items.length) }, async () => {
    while (!failed && next < items.length) {
      const item = items[next++];
      if (item === undefined) continue;
      try { await worker(item); } catch (error) {
        if (!failed) { failed = true; onFailure?.(error); }
        throw error;
      }
    }
  }));
}

/** Maps each local/security/network phase into one monotonic per-file lifecycle. */
export function uploadLifecycleFraction(phase: TransferTelemetrySnapshot["phase"], progressPercent: number, encrypted: boolean): number {
  const progress = Math.max(0, Math.min(1, progressPercent / 100));
  if (phase === "failed") return 0;
  if (phase === "completed") return 1;
  if (encrypted) {
    if (phase === "hashing") return progress * 0.12;
    if (phase === "encrypting") return 0.12 + progress * 0.2;
    if (phase === "reserving") return 0.32;
    if (phase === "transferring") return 0.32 + progress * 0.63;
  } else {
    if (phase === "hashing") return progress * 0.18;
    if (phase === "reserving") return 0.18;
    if (phase === "transferring") return 0.18 + progress * 0.77;
  }
  if (phase === "finalizing") return 0.97;
  return progress;
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function isBrowserFileInputs(value: Iterable<File> | BrowserFileInput[]): value is BrowserFileInput[] {
  return Array.isArray(value) && (value.length === 0 || "file" in value[0]!);
}

async function fileFingerprint(
  item: BrowserFileInput,
  encrypted: boolean,
  integrity?: { sha256?: string; crc32c?: string },
): Promise<string> {
  return [item.relativePath, item.file.size, item.file.lastModified ?? 0, encrypted ? "e" : "p", integrity?.sha256 ?? integrity?.crc32c ?? ""].join(":");
}

function openResumeDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("s3aled-v2-upload-resume", 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains("uploads")) request.result.createObjectStore("uploads"); };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}
