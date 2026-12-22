import { describe, expect, it } from "vitest";
import { V2DomainError } from "@s3aled/domain";
import { FixedWindowRateLimiter } from "./policies.js";

describe("FixedWindowRateLimiter", () => {
  it("allows requests up to the configured limit", () => {
    const limiter = new FixedWindowRateLimiter();
    expect(() => limiter.enforce("client", 2, 1_000, 10_000)).not.toThrow();
    expect(() => limiter.enforce("client", 2, 1_000, 10_100)).not.toThrow();
  });

  it("returns a precise retry delay and resets after the window", () => {
    const limiter = new FixedWindowRateLimiter();
    limiter.enforce("client", 1, 1_000, 10_000);
    try {
      limiter.enforce("client", 1, 1_000, 10_250);
      throw new Error("Expected limiter to reject the request");
    } catch (error) {
      expect(error).toBeInstanceOf(V2DomainError);
      expect((error as V2DomainError).statusCode).toBe(429);
      expect((error as V2DomainError).details).toEqual({ retryAfterMs: 750 });
    }
    expect(() => limiter.enforce("client", 1, 1_000, 11_000)).not.toThrow();
  });
});
