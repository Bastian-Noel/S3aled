/**
 * Shared resilience primitives for browser transfers (upload and download).
 *
 * - Retries only what can succeed on a second attempt (network loss, stalls, 408/425/429/5xx).
 * - Waits for the browser to come back online instead of burning attempts while offline.
 * - Derives concurrency from the device and connection so phones on cellular are not saturated.
 * - Throttles progress callbacks so UIs re-render at most ~10 times per second.
 */

/** Error raised by transfer primitives with the HTTP status (0 = network/stall) for retry classification. */
export class TransferHttpError extends Error {
  constructor(message: string, readonly status: number, readonly retryable = isRetryableStatus(status)) {
    super(message);
    this.name = "TransferHttpError";
  }
}

export function isRetryableStatus(status: number): boolean {
  return status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
}

/** Signed object-storage URLs answer 403 once their signature expired: re-signing, not retrying, fixes it. */
export function isExpiredSignature(error: unknown): boolean {
  return error instanceof TransferHttpError && error.status === 403;
}

export function isAbortError(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === "AbortError";
}

export function isRetryableTransferError(error: unknown): boolean {
  if (isAbortError(error)) return false;
  if (error instanceof TransferHttpError) return error.retryable;
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === "number") return isRetryableStatus(status);
  // fetch() rejects with a TypeError on network failure; stream reads reject with generic errors.
  return error instanceof TypeError || /network|failed to fetch|load failed|stalled|reset|timeout/i.test(String((error as Error)?.message ?? ""));
}

/** Resolves immediately when online; otherwise waits for the `online` event (or abort). */
export function waitForOnline(signal?: AbortSignal): Promise<void> {
  if (typeof navigator === "undefined" || navigator.onLine !== false || typeof window === "undefined") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => { cleanup(); resolve(); };
    const aborted = () => { cleanup(); reject(signal?.reason ?? new DOMException("Aborted", "AbortError")); };
    const cleanup = () => { window.removeEventListener("online", done); signal?.removeEventListener("abort", aborted); };
    window.addEventListener("online", done, { once: true });
    signal?.addEventListener("abort", aborted, { once: true });
  });
}

export function abortableDelay(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason ?? new DOMException("Aborted", "AbortError")); return; }
    const onAbort = () => { clearTimeout(timer); reject(signal?.reason ?? new DOMException("Aborted", "AbortError")); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface TransferRetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  signal?: AbortSignal;
  /** Called before each new attempt; may refresh signed URLs. Throwing stops the retry loop. */
  onRetry?: (error: unknown, nextAttempt: number) => void | Promise<void>;
  /** Extra classification on top of the default one (e.g. an expired signature that onRetry re-signs). */
  shouldRetry?: (error: unknown) => boolean;
}

/** Exponential backoff with full jitter, offline-aware, that never retries client errors. */
export async function retryTransfer<T>(operation: (attempt: number) => Promise<T>, options: TransferRetryOptions = {}): Promise<T> {
  const attempts = options.attempts ?? 6;
  const base = options.baseDelayMs ?? 500;
  const max = options.maxDelayMs ?? 15_000;
  for (let attempt = 1; ; attempt += 1) {
    options.signal?.throwIfAborted();
    try {
      return await operation(attempt);
    } catch (error) {
      const retryable = isRetryableTransferError(error) || Boolean(options.shouldRetry?.(error));
      if (!retryable || attempt >= attempts) throw error;
      await waitForOnline(options.signal);
      await abortableDelay(Math.random() * Math.min(max, base * 2 ** (attempt - 1)), options.signal);
      await options.onRetry?.(error, attempt + 1);
    }
  }
}

export interface AdaptiveTransferProfile {
  /** Parallel part requests for uploads (and future ranged downloads). */
  concurrency: number;
  /** Abort a request that made no progress for this long, then retry it. */
  stallTimeoutMs: number;
  constrained: boolean;
}

/** Picks transfer settings from Network Information / Device Memory hints when the browser exposes them. */
export function adaptiveTransferProfile(): AdaptiveTransferProfile {
  const nav = (typeof navigator !== "undefined" ? navigator : undefined) as (Navigator & {
    connection?: { effectiveType?: string; saveData?: boolean; downlink?: number };
    deviceMemory?: number;
  }) | undefined;
  const connection = nav?.connection;
  const memory = nav?.deviceMemory ?? 4;
  const cores = nav?.hardwareConcurrency ?? 4;
  if (connection?.saveData || connection?.effectiveType === "slow-2g" || connection?.effectiveType === "2g") {
    return { concurrency: 1, stallTimeoutMs: 90_000, constrained: true };
  }
  if (connection?.effectiveType === "3g" || memory <= 2) return { concurrency: 2, stallTimeoutMs: 60_000, constrained: true };
  if (memory >= 8 && cores >= 8 && (connection?.downlink ?? 10) >= 10) return { concurrency: 6, stallTimeoutMs: 45_000, constrained: false };
  return { concurrency: 4, stallTimeoutMs: 45_000, constrained: false };
}

/**
 * Wraps a progress callback so it fires at most once per `intervalMs`, always delivering the latest value,
 * and immediately for terminal snapshots (when `isFinal` returns true).
 */
export function throttleProgress<T>(callback: (value: T) => void, intervalMs = 100, isFinal: (value: T) => boolean = () => false) {
  let last = 0;
  let pending: T | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    timer = undefined;
    if (pending === undefined) return;
    const value = pending;
    pending = undefined;
    last = Date.now();
    callback(value);
  };
  return (value: T) => {
    pending = value;
    if (isFinal(value)) { if (timer) clearTimeout(timer); flush(); return; }
    const wait = intervalMs - (Date.now() - last);
    if (wait <= 0) flush();
    else if (!timer) timer = setTimeout(flush, wait);
  };
}
