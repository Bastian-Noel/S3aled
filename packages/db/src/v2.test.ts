import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { InMemoryV2Repository, SqliteV2Repository, type V2Repository } from "./v2.js";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.each<[string, () => V2Repository]>([
  ["SQLite", () => new SqliteV2Repository(":memory:")],
  ["memory", () => new InMemoryV2Repository()],
])("%s transactions", (_name, open) => {
  it("keeps other requests out of a running transaction", async () => {
    const repository = open();
    await repository.initialize();
    await repository.putRecord("user", "a", { balance: 10 });
    const failing = repository.transaction(async () => {
      await repository.putRecord("user", "a", { balance: 0 });
      await pause(20);
      throw new Error("cancelled");
    });
    failing.catch(() => undefined);
    await pause(5);
    // Another request, arriving in the middle: it must neither read the draft balance nor lose its own write.
    const read = repository.getRecord<{ balance: number }>("user", "a");
    const write = repository.putRecord("user", "b", { balance: 5 });
    await expect(failing).rejects.toThrow("cancelled");
    expect((await read)?.data.balance).toBe(10);
    await write;
    expect((await repository.getRecord<{ balance: number }>("user", "b"))?.data.balance).toBe(5);
    await repository.close();
  });

  it("joins a transaction opened inside another, and leaves late work out of it", async () => {
    const repository = open();
    await repository.initialize();
    let late!: Promise<unknown>;
    await expect(repository.transaction(async () => {
      await repository.transaction(async () => { await repository.putRecord("user", "inner", {}); });
      late = pause(20).then(() => repository.putRecord("user", "late", {}));
      throw new Error("cancelled");
    })).rejects.toThrow("cancelled");
    expect(await repository.getRecord("user", "inner")).toBeUndefined();
    await late;
    expect(await repository.getRecord("user", "late")).toBeDefined();
    await repository.close();
  }, 2_000);

  it("runs many transactions and single writes without losing any", async () => {
    const repository = open();
    await repository.initialize();
    await repository.putRecord("counter", "c", { value: 0 });
    await Promise.all(Array.from({ length: 60 }, (_, index) => index % 3 === 0
      ? repository.putRecord("other", String(index), {})
      : repository.transaction(async () => {
        const current = (await repository.getRecord<{ value: number }>("counter", "c"))!.data.value;
        await pause(0);
        await repository.putRecord("counter", "c", { value: current + 1 });
      })));
    expect((await repository.getRecord<{ value: number }>("counter", "c"))!.data.value).toBe(40);
    expect(await repository.listRecords("other")).toHaveLength(20);
    await repository.close();
  });
});

describe("SqliteV2Repository", () => {
  it("persists records, indexes and settings across restarts", async () => {
    const directory = mkdtempSync(join(tmpdir(), "s3aled-v2-"));
    const path = join(directory, "app.sqlite");
    try {
      const first = new SqliteV2Repository(path);
      await first.initialize();
      await first.putRecord("user", "usr_12345678", { username: "alice" }, {
        username: "alice",
        status: "ACTIVE",
        createdAt: "2026-01-01T00:00:00.000Z",
      });
      await first.putSetting("app", { version: 2 });
      await first.close();

      const second = new SqliteV2Repository(path);
      await second.initialize();
      expect((await second.findByUsername<{ username: string }>("user", "ALICE"))?.data.username).toBe("alice");
      expect(await second.getSetting("app")).toEqual({ version: 2 });
      await second.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rolls back records and settings when a transaction fails", async () => {
    const directory = mkdtempSync(join(tmpdir(), "s3aled-v2-"));
    const path = join(directory, "app.sqlite");
    const repository = new SqliteV2Repository(path);
    try {
      await repository.initialize();
      await repository.putSetting("state", { value: "before" });
      await expect(
        repository.transaction(async () => {
          await repository.putSetting("state", { value: "during" });
          await repository.putRecord("user", "usr_rollback", {
            username: "rollback",
          });
          throw new Error("rollback requested");
        }),
      ).rejects.toThrow("rollback requested");
      expect(await repository.getSetting("state")).toEqual({ value: "before" });
      expect(await repository.getRecord("user", "usr_rollback")).toBeUndefined();
    } finally {
      await repository.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("enforces unique normalized usernames", async () => {
    const directory = mkdtempSync(join(tmpdir(), "s3aled-v2-"));
    const path = join(directory, "app.sqlite");
    const repository = new SqliteV2Repository(path);
    try {
      await repository.initialize();
      await repository.putRecord("user", "usr_alice_1", { username: "alice" }, {
        username: "Alice",
      });
      await expect(
        repository.putRecord("user", "usr_alice_2", { username: "other" }, {
          username: "ALICE",
        }),
      ).rejects.toThrow();
      expect(
        (await repository.findByUsername<{ username: string }>("user", "alice"))
          ?.id,
      ).toBe("usr_alice_1");
    } finally {
      await repository.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
