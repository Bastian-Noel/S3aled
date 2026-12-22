import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { useOwnSecrets } from "./own-secrets.js";

let folder = "";
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "s3aled-secrets-")); });
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("creates the secrets once, then keeps them", () => {
  const first: NodeJS.ProcessEnv = { NODE_ENV: "production", DATA_DIR: folder };
  useOwnSecrets(first);
  expect(first.SESSION_SECRET).toMatch(/^[0-9a-f]{64}$/u);
  expect(first.TOKEN_PEPPER).not.toBe(first.SESSION_SECRET);
  const second: NodeJS.ProcessEnv = { NODE_ENV: "production", DATA_DIR: folder, SESSION_SECRET: "" };
  useOwnSecrets(second);
  expect(second.SESSION_SECRET).toBe(first.SESSION_SECRET);
  expect(JSON.parse(readFileSync(join(folder, "secrets.json"), "utf8"))).toMatchObject({ TOKEN_PEPPER: first.TOKEN_PEPPER });
});

it("never makes new secrets for a database that already exists", () => {
  writeFileSync(join(folder, "application.sqlite"), "");
  expect(() => useOwnSecrets({ NODE_ENV: "production", DATA_DIR: folder })).toThrow("secrets are missing");
});

it("leaves given secrets and development alone", () => {
  const given: NodeJS.ProcessEnv = { NODE_ENV: "production", DATA_DIR: folder, SESSION_SECRET: "a", TOKEN_PEPPER: "b" };
  useOwnSecrets(given);
  expect(given).toMatchObject({ SESSION_SECRET: "a", TOKEN_PEPPER: "b" });
  const development: NodeJS.ProcessEnv = { DATA_DIR: folder };
  useOwnSecrets(development);
  expect(development.SESSION_SECRET).toBeUndefined();
});
