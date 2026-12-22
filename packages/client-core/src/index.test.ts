import { describe, expect, it } from "vitest";
import { estimateClientCost, JsonTransport, TransferTelemetry } from "./index.js";

describe("headless client core", () => {
  it("calculates local prices with download tiers", () => {
    const estimate = estimateClientCost({
      displayUnitMicros: 1_000_000,
      pricing: {
        fixedTransfer: 10,
        uploadGiB: 100,
        downloadGiB: 50,
        storageGiBMonth: 30,
        classAOperationsPerMillion: 0,
        classBOperationsPerMillion: 0,
        minimumCharge: 0,
        unlimitedDownloadEstimateCount: 100,
        downloadDiscountTiers: [{ minDownloads: 10, discountBps: 2_000 }],
      },
    }, {
      files: [{ sizeBytes: 1024 ** 3 }],
      expiryDays: 30,
      maxDownloads: 10,
      multipartThresholdBytes: 100 * 1024 ** 2,
      multipartPartSizeBytes: 16 * 1024 ** 2,
    });
    expect(estimate.maximumDownloadDisplayMicros).toBe(400);
    expect(estimate.maximumLifecycleDisplayMicros).toBeGreaterThan(500);
  });

  it("reports speed and dynamic remaining time", () => {
    let now = 0;
    const telemetry = new TransferTelemetry(1_000, "transferring", () => now);
    now = 1_000;
    const first = telemetry.update(250);
    now = 2_000;
    const second = telemetry.update(500);
    expect(first.instantaneousBytesPerSecond).toBe(250);
    expect(second.progressPercent).toBe(50);
    expect(second.estimatedRemainingSeconds).toBe(2);
  });

  it("refuses to infer a hidden real-world price", () => {
    expect(() => estimateClientCost({ displayUnitMicros: 1_000_000 }, {
      files: [{ sizeBytes: 10 }],
      expiryDays: 1,
      maxDownloads: 1,
      multipartThresholdBytes: 100,
      multipartPartSizeBytes: 10,
    })).toThrow("COST_DISPLAY_HIDDEN");
  });

  it("recovers from a stale CSRF token once, with a body the server accepts", async () => {
    const calls: Array<{ url: string; body: unknown; csrf: string | null }> = [];
    const responses = [
      new Response(JSON.stringify({ error: { code: "CSRF_INVALID", message: "CSRF token is invalid" } }), { status: 403 }),
      new Response(JSON.stringify({ csrfToken: "fresh" }), { status: 200 }),
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    ];
    const transport = new JsonTransport({
      baseUrl: "http://api.test",
      csrfToken: "stale",
      fetch: (async (input: URL | RequestInfo, init?: RequestInit) => {
        calls.push({ url: String(input), body: init?.body, csrf: new Headers(init?.headers).get("x-csrf-token") });
        return responses.shift()!;
      }) as typeof fetch,
    });
    await expect(transport.request("/v2/things", { method: "POST", body: { a: 1 } })).resolves.toEqual({ ok: true });
    expect(calls.map((call) => call.url)).toEqual(["http://api.test/v2/things", "http://api.test/v2/auth/csrf", "http://api.test/v2/things"]);
    // Fastify rejects an empty body sent as application/json: the refresh must carry one.
    expect(calls[1]!.body).toBe("{}");
    expect(calls[2]!.csrf).toBe("fresh");
  });
});
