import { describe, expect, it, vi } from "vitest";
import { isRetryableTransferError, retryTransfer, throttleProgress, TransferHttpError } from "./resilience.js";

describe("transfer resilience", () => {
  it("retries network and server errors but never client errors or aborts", () => {
    expect(isRetryableTransferError(new TransferHttpError("x", 0))).toBe(true);
    expect(isRetryableTransferError(new TransferHttpError("x", 503))).toBe(true);
    expect(isRetryableTransferError(new TransferHttpError("x", 429))).toBe(true);
    expect(isRetryableTransferError(new TransferHttpError("x", 400))).toBe(false);
    expect(isRetryableTransferError(new TransferHttpError("x", 403))).toBe(false);
    expect(isRetryableTransferError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isRetryableTransferError(new DOMException("aborted", "AbortError"))).toBe(false);
    expect(isRetryableTransferError({ status: 422 })).toBe(false);
  });

  it("stops immediately on a non-retryable error and succeeds after transient ones", async () => {
    let calls = 0;
    await expect(retryTransfer(async () => { calls += 1; throw new TransferHttpError("bad", 400); }, { baseDelayMs: 1 })).rejects.toThrow("bad");
    expect(calls).toBe(1);
    calls = 0;
    const onRetry = vi.fn();
    const value = await retryTransfer(async () => { calls += 1; if (calls < 3) throw new TransferHttpError("flaky", 502); return "ok"; }, { baseDelayMs: 1, onRetry });
    expect(value).toBe("ok");
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it("throttles progress but always delivers the latest and final values", async () => {
    const seen: number[] = [];
    const push = throttleProgress<number>((value) => seen.push(value), 30, (value) => value === 100);
    for (let value = 1; value <= 50; value += 1) push(value);
    push(100);
    expect(seen[0]).toBe(1);
    expect(seen.at(-1)).toBe(100);
    expect(seen.length).toBeLessThan(5);
  });
});
