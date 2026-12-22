import { execFile } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadServerConfig } from "@s3aled/config";
import { SqliteV2Repository } from "@s3aled/db";
import type { ObjectStoragePort } from "@s3aled/domain";
import { backupOverview, configureBackups, runBackup } from "./backups.js";
import type { V2Context } from "./core.js";

const pair = () => generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "der" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const script = path.resolve(import.meta.dirname, "../../../../scripts/restore-backup.mjs");
const restore = (...args: string[]) => promisify(execFile)(process.execPath, [script, ...args]);

describe("encrypted backups", () => {
  let directory: string;
  let repository: SqliteV2Repository;
  let context: V2Context;
  let now: Date;
  const remote = new Map<string, Buffer>();
  let storageUp = true;
  const keys = pair();
  const publicKey = keys.publicKey.toString("base64");

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "s3aled-backup-"));
    now = new Date("2026-12-22T02:00:00Z");
    storageUp = true;
    remote.clear();
    repository = new SqliteV2Repository(path.join(directory, "app.sqlite"));
    await repository.initialize();
    await repository.putRecord("user", "usr_1", { displayName: "SECRET-NAME" });
    context = {
      config: loadServerConfig({ NODE_ENV: "test", BACKUP_DIR: path.join(directory, "backups") }),
      repository,
      now: () => now,
      storage: {
        listObjects: async ({ prefix = "" } = {}) => [...remote.keys()].filter((key) => key.startsWith(prefix)).map((objectKey) => ({ objectKey, sizeBytes: 1 })),
        createPresignedPutUrl: async ({ objectKey }: { objectKey: string }) => ({ url: `https://put.example/${objectKey}`, expiresAt: "" }),
        deleteObject: async ({ objectKey }: { objectKey: string }) => void remote.delete(objectKey),
      } as unknown as ObjectStoragePort,
    };
    vi.stubGlobal("fetch", async (url: string, init: { body: Blob }) => {
      if (!storageUp) return new Response(null, { status: 503 });
      remote.set(url.slice("https://put.example/".length), Buffer.from(await init.body.arrayBuffer()));
      return new Response(null, { status: 200 });
    });
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await repository.close();
    await rm(directory, { recursive: true, force: true });
  });
  const files = async () => (await readdir(path.join(directory, "backups")).catch(() => [])).sort();

  it("does nothing before a key exists and refuses a wrong one", async () => {
    await runBackup(context);
    expect(await files()).toEqual([]);
    await expect(runBackup(context, true)).rejects.toMatchObject({ code: "BACKUP_KEY_REQUIRED" });
    await expect(configureBackups(context, { enabled: true, targets: ["main"], publicKey: "bm9wZQ==" })).rejects.toMatchObject({ code: "BACKUP_KEY_INVALID" });
  });

  it("writes a copy only the private key opens, here and in the storage", async () => {
    await configureBackups(context, { enabled: true, targets: ["main"], publicKey });
    await runBackup(context);
    const [name, ...others] = await files();
    expect(others).toEqual([]);
    const file = path.join(directory, "backups", name!);
    const content = await readFile(file);
    expect(content.includes("SECRET-NAME")).toBe(false);
    expect(content.includes("SQLite format")).toBe(false);
    expect([...remote.keys()]).toEqual([expect.stringMatching(new RegExp(`^backups/ins_[^/]+/${name}$`, "u"))]);
    expect([...remote.values()][0]!.equals(content)).toBe(true);

    const key = path.join(directory, "key.pem");
    const output = path.join(directory, "restored.sqlite");
    await writeFile(key, pair().privateKey);
    await expect(restore(file, key, output)).rejects.toThrow();
    await writeFile(key, keys.privateKey);
    await restore(file, key, output);
    const restored = new SqliteV2Repository(output);
    await restored.initialize();
    expect((await restored.getRecord<{ displayName: string }>("user", "usr_1"))!.data.displayName).toBe("SECRET-NAME");
    await restored.close();
    // Never over an existing file, never from an altered copy.
    await expect(restore(file, key, output)).rejects.toThrow();
    content[content.length - 40]! ^= 1;
    await writeFile(file, content);
    await expect(restore(file, key, path.join(directory, "other.sqlite"))).rejects.toThrow();
    expect(await readdir(directory)).not.toContain("other.sqlite.partial");
  });

  it("keeps the last seven days, whatever is made by hand", async () => {
    await configureBackups(context, { enabled: true, targets: ["main"], publicKey });
    await runBackup(context);
    await writeFile(path.join(directory, "backups", "notes.txt"), "mine");
    now = new Date(now.getTime() + 3_600_000);
    await runBackup(context);
    expect(await files()).toHaveLength(2);
    for (let day = 0; day < 9; day += 1) {
      now = new Date(now.getTime() + 86_400_000);
      await runBackup(context);
      await runBackup(context, true);
    }
    const kept = await files();
    expect(kept).toContain("notes.txt");
    expect(kept.filter((name) => name !== "notes.txt")).toHaveLength(7);
    expect(kept.at(-1)).toContain("2026-12-31");
    expect(remote.size).toBe(7);
  }, 20_000);

  it("reports a storage failure and catches up without a new backup", async () => {
    storageUp = false;
    await configureBackups(context, { enabled: true, targets: ["main"], publicKey });
    await runBackup(context);
    expect((await backupOverview(context)).status).toMatchObject({ lastSuccessAt: now.toISOString(), remotes: { main: { error: "Storage answered 503" } } });
    storageUp = true;
    now = new Date(now.getTime() + 3_600_000);
    await runBackup(context);
    const { status } = await backupOverview(context);
    expect(status.remotes?.main?.error).toBeUndefined();
    expect(status.remotes?.main?.successAt).toBe(now.toISOString());
    expect(await files()).toHaveLength(1);
    expect(remote.size).toBe(1);
  });
});
