import { describe, expect, it } from "vitest";
import {
  decryptServerSecret,
  encryptServerSecret,
  expiredSessionCookie,
  hashOpaqueToken,
  hashPasswordV2,
  parseCookieHeader,
  sessionCookie,
  verifyOpaqueToken,
  verifyPasswordV2,
} from "./index.js";

describe("authentication primitives", () => {
  it("hashes normalized passwords and rejects invalid credentials", async () => {
    const encoded = await hashPasswordV2("Cafe\u0301 password 2026!");
    expect(await verifyPasswordV2("Café password 2026!", encoded)).toBe(true);
    expect(await verifyPasswordV2("wrong password", encoded)).toBe(false);
    expect(await verifyPasswordV2("anything", "invalid")).toBe(false);
  });

  it("verifies opaque tokens only with the matching token and pepper", () => {
    const hash = hashOpaqueToken("token-value", "pepper-value");
    expect(verifyOpaqueToken("token-value", hash, "pepper-value")).toBe(true);
    expect(verifyOpaqueToken("other-token", hash, "pepper-value")).toBe(false);
    expect(verifyOpaqueToken("token-value", hash, "other-pepper")).toBe(false);
  });
  it("encrypts server secrets with authenticated encryption", () => {
    const encrypted = encryptServerSecret("smtp-password", "server-secret");
    expect(encrypted).not.toContain("smtp-password");
    expect(decryptServerSecret(encrypted, "server-secret")).toBe("smtp-password");
    expect(() => decryptServerSecret(encrypted, "wrong-secret")).toThrow();
  });

  it("creates strict session cookies and parses encoded values", () => {
    const cookie = sessionCookie("token/value", {
      secure: true,
      maxAgeSeconds: 3600,
    });
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Secure");
    expect(parseCookieHeader(cookie).s3aled_session).toBe("token/value");

    const expired = expiredSessionCookie(true);
    expect(expired).toContain("Max-Age=0");
    expect(expired).toContain("Secure");
  });
});
