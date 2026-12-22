export type TransferPhase =
  | "preparing"
  | "hashing"
  | "compressing"
  | "encrypting"
  | "reserving"
  | "transferring"
  | "decrypting"
  | "verifying"
  | "finalizing"
  | "completed"
  | "failed";

export interface TransferSpeedSample {
  timestamp: number;
  transferredBytes: number;
  bytesPerSecond: number;
}

export interface TransferTelemetrySnapshot {
  phase: TransferPhase;
  totalBytes: number;
  transferredBytes: number;
  progressPercent: number;
  instantaneousBytesPerSecond: number;
  averageBytesPerSecond: number;
  maximumBytesPerSecond: number;
  estimatedRemainingSeconds: number | null;
  elapsedSeconds: number;
  samples: TransferSpeedSample[];
}

export class TransferTelemetry {
  private readonly startedAt: number;
  private lastAt: number;
  private lastBytes = 0;
  private maximum = 0;
  private readonly samples: TransferSpeedSample[] = [];
  private phase: TransferPhase;
  private transferredBytes = 0;

  constructor(
    private totalBytes: number,
    phase: TransferPhase = "preparing",
    private readonly clock: () => number = () => performance.now(),
  ) {
    this.phase = phase;
    this.startedAt = this.clock();
    this.lastAt = this.startedAt;
  }

  update(transferredBytes: number, phase = this.phase): TransferTelemetrySnapshot {
    const now = this.clock();
    const safeBytes = Math.max(this.transferredBytes, Math.min(this.totalBytes, transferredBytes));
    const elapsedSinceLast = Math.max(1, now - this.lastAt) / 1000;
    const instantaneous = Math.max(0, (safeBytes - this.lastBytes) / elapsedSinceLast);
    if (safeBytes > this.lastBytes || this.samples.length === 0) {
      this.samples.push({ timestamp: now, transferredBytes: safeBytes, bytesPerSecond: instantaneous });
      if (this.samples.length > 120) this.samples.shift();
    }
    this.maximum = Math.max(this.maximum, instantaneous);
    this.phase = phase;
    this.transferredBytes = safeBytes;
    this.lastAt = now;
    this.lastBytes = safeBytes;
    return this.snapshot(now, instantaneous);
  }

  setPhase(phase: TransferPhase): TransferTelemetrySnapshot {
    this.phase = phase;
    return this.snapshot(this.clock(), this.samples.at(-1)?.bytesPerSecond ?? 0);
  }

  setTotalBytes(totalBytes: number): TransferTelemetrySnapshot {
    this.totalBytes = Math.max(0, totalBytes);
    return this.snapshot(this.clock(), this.samples.at(-1)?.bytesPerSecond ?? 0);
  }

  snapshot(now = this.clock(), instantaneous = this.samples.at(-1)?.bytesPerSecond ?? 0): TransferTelemetrySnapshot {
    const elapsedSeconds = Math.max(0, now - this.startedAt) / 1000;
    const average = elapsedSeconds > 0 ? this.transferredBytes / elapsedSeconds : 0;
    const recent = this.samples.slice(-8).filter((sample) => sample.bytesPerSecond > 0);
    const smoothed = recent.length > 0
      ? recent.reduce((sum, sample) => sum + sample.bytesPerSecond, 0) / recent.length
      : average;
    const remaining = Math.max(0, this.totalBytes - this.transferredBytes);
    return {
      phase: this.phase,
      totalBytes: this.totalBytes,
      transferredBytes: this.transferredBytes,
      progressPercent: this.totalBytes > 0 ? Math.min(100, (this.transferredBytes / this.totalBytes) * 100) : 100,
      instantaneousBytesPerSecond: instantaneous,
      averageBytesPerSecond: average,
      maximumBytesPerSecond: this.maximum,
      estimatedRemainingSeconds: smoothed > 0 ? remaining / smoothed : null,
      elapsedSeconds,
      samples: [...this.samples],
    };
  }
}

export interface JsonTransportOptions {
  baseUrl: string;
  csrfToken?: string;
  fetch?: typeof fetch;
  /** Language of the texts the server answers with. */
  language?: () => string;
}

export class JsonTransport {
  private csrfToken: string | undefined;
  private readonly fetcher: typeof fetch;
  private readonly csrfChannel: BroadcastChannel | undefined;

  constructor(private readonly options: JsonTransportOptions) {
    this.csrfToken = options.csrfToken;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.csrfChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("s3aled-session-csrf") : undefined;
    if (this.csrfChannel) this.csrfChannel.onmessage = (event: MessageEvent<unknown>) => { if (typeof event.data === "string") this.csrfToken = event.data; };
  }

  setCsrfToken(token: string | undefined): void {
    this.csrfToken = token;
    if (token) this.csrfChannel?.postMessage(token);
  }

  async request<T>(
    path: string,
    init: { method?: string; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal } = {},
  ): Promise<T> {
    return this.requestWithCsrfRecovery<T>(path, init, false);
  }

  private async requestWithCsrfRecovery<T>(
    path: string,
    init: { method?: string; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal },
    recovered: boolean,
  ): Promise<T> {
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    if (init.body !== undefined) headers.set("content-type", "application/json");
    if (this.options.language) headers.set("accept-language", this.options.language());
    if (this.csrfToken && !["GET", "HEAD", "OPTIONS"].includes(method)) headers.set("x-csrf-token", this.csrfToken);
    const response = await this.fetcher(new URL(path, this.options.baseUrl), {
      method,
      headers,
      credentials: "include",
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      ...(init.signal ? { signal: init.signal } : {}),
    });
    const payload = response.status === 204 ? undefined : await response.json().catch(() => undefined);
    if (!response.ok) {
      const error = payload as { error?: { code?: string; message?: string; details?: unknown } } | undefined;
      if (!recovered && error?.error?.code === "CSRF_INVALID" && path !== "/v2/auth/csrf" && !["GET", "HEAD", "OPTIONS"].includes(method)) {
        const refreshResponse = await this.fetcher(new URL("/v2/auth/csrf", this.options.baseUrl), { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: "{}" });
        const refreshPayload = await refreshResponse.json().catch(() => undefined) as { csrfToken?: string } | undefined;
        if (refreshResponse.ok && refreshPayload?.csrfToken) {
          this.setCsrfToken(refreshPayload.csrfToken);
          return this.requestWithCsrfRecovery<T>(path, init, true);
        }
      }
      throw new ClientApiError(error?.error?.message ?? response.statusText, response.status, error?.error?.code, error?.error?.details);
    }
    return payload as T;
  }
}

/** Small observable cache for parameters that the superadmin may change at runtime. */
export class RuntimeConfigStore<T> {
  private value: T | undefined;
  private readonly listeners = new Set<(value: T) => void>();
  private refreshPromise: Promise<T> | undefined;

  constructor(
    private readonly loadRemote: (signal?: AbortSignal) => Promise<T>,
    private readonly options: { cacheKey?: string; storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> } = {},
  ) {
    const storage = options.storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
    if (storage && options.cacheKey) {
      try {
        const cached = storage.getItem(options.cacheKey);
        if (cached) this.value = JSON.parse(cached) as T;
      } catch { storage.removeItem(options.cacheKey); }
    }
  }

  get snapshot(): T | undefined { return this.value; }

  subscribe(listener: (value: T) => void): () => void {
    this.listeners.add(listener);
    if (this.value !== undefined) listener(this.value);
    return () => this.listeners.delete(listener);
  }

  async refresh(signal?: AbortSignal): Promise<T> {
    if (this.refreshPromise) return this.refreshPromise;
    this.refreshPromise = this.loadRemote(signal).then((value) => {
      this.value = value;
      const storage = this.options.storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
      if (storage && this.options.cacheKey) storage.setItem(this.options.cacheKey, JSON.stringify(value));
      for (const listener of this.listeners) listener(value);
      return value;
    }).finally(() => { this.refreshPromise = undefined; });
    return this.refreshPromise;
  }
}

export class ClientApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly details?: unknown) {
    super(message);
    this.name = "ClientApiError";
  }
}

export interface PublicPricingCatalog {
  displayUnitMicros: number;
  pricing?: {
    fixedTransfer: number;
    uploadGiB: number;
    downloadGiB: number;
    storageGiBMonth: number;
    classAOperationsPerMillion: number;
    classBOperationsPerMillion: number;
    minimumCharge: number;
    unlimitedDownloadEstimateCount: number;
    downloadDiscountTiers: Array<{ minDownloads: number; discountBps: number }>;
  };
}

export interface ClientCostEstimate {
  totalBytes: number;
  fileCount: number;
  uploadDisplayMicros: number;
  storageDisplayMicros: number;
  maximumDownloadDisplayMicros: number;
  operationDisplayMicros: number;
  fixedDisplayMicros: number;
  immediateDisplayMicros: number;
  maximumLifecycleDisplayMicros: number;
}

export function estimateClientCost(
  catalog: PublicPricingCatalog,
  input: {
    files: Array<{ sizeBytes: number }>;
    expiryDays: number;
    maxDownloads: number | null;
    multipartThresholdBytes: number;
    multipartPartSizeBytes: number;
  },
): ClientCostEstimate {
  if (!catalog.pricing) throw new Error("COST_DISPLAY_HIDDEN");
  const pricing = catalog.pricing;
  const totalBytes = input.files.reduce((sum, file) => sum + file.sizeBytes, 0);
  const gib = totalBytes / 1024 ** 3;
  const downloads = input.maxDownloads ?? pricing.unlimitedDownloadEstimateCount;
  const discount = [...pricing.downloadDiscountTiers]
    .filter((tier) => downloads >= tier.minDownloads)
    .sort((a, b) => b.minDownloads - a.minDownloads)[0]?.discountBps ?? 0;
  const upload = Math.round(gib * pricing.uploadGiB);
  const storage = Math.round(gib * (input.expiryDays / 30.4375) * pricing.storageGiBMonth);
  const downloadBase = Math.round(gib * downloads * pricing.downloadGiB);
  const maximumDownload = Math.max(0, downloadBase - Math.round(downloadBase * discount / 10_000));
  const classA = input.files.reduce((sum, file) => sum + (file.sizeBytes <= input.multipartThresholdBytes
    ? 1
    : Math.ceil(file.sizeBytes / input.multipartPartSizeBytes) + 2), 0);
  const classB = input.files.length * downloads;
  const operations = Math.round(
    (classA / 1_000_000) * pricing.classAOperationsPerMillion +
    (classB / 1_000_000) * pricing.classBOperationsPerMillion,
  );
  const immediate = upload + operations + pricing.fixedTransfer;
  return {
    totalBytes,
    fileCount: input.files.length,
    uploadDisplayMicros: upload,
    storageDisplayMicros: storage,
    maximumDownloadDisplayMicros: maximumDownload,
    operationDisplayMicros: operations,
    fixedDisplayMicros: pricing.fixedTransfer,
    immediateDisplayMicros: immediate,
    maximumLifecycleDisplayMicros: Math.max(pricing.minimumCharge, immediate + storage + maximumDownload),
  };
}

export async function withRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: { attempts?: number; baseDelayMs?: number; signal?: AbortSignal } = {},
): Promise<T> {
  const attempts = options.attempts ?? 4;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    options.signal?.throwIfAborted();
    try { return await operation(attempt); } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      await delay((options.baseDelayMs ?? 300) * 2 ** (attempt - 1), options.signal);
    }
  }
  throw lastError;
}

function delay(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, milliseconds);
    signal?.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
}
export * from "./resilience.js";
export * from "./speed-history.js";
