import { describe, expect, it } from "vitest";
import { loadServerConfig } from "./index.js";

describe("development mode configuration", () => {
  it("is disabled unless DEV_MODE is explicitly enabled", () => {
    expect(loadServerConfig({ NODE_ENV: "development" }).developmentMode).toBe(false);
    expect(
      loadServerConfig({ NODE_ENV: "development", DEV_MODE: "true" })
        .developmentMode,
    ).toBe(true);
  });

  it("cannot be enabled in production", () => {
    expect(() =>
      loadServerConfig({
        NODE_ENV: "production",
        DEV_MODE: "true",
        SESSION_SECRET: "s".repeat(32),
        TOKEN_PEPPER: "p".repeat(32),
      }),
    ).toThrow("DEV_MODE cannot be enabled in production");
  });
});
