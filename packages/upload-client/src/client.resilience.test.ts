import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { JsonTransport } from "@s3aled/client-core";
import { V2UploadClient, type UploadCreation, type UploadResumeStore } from "./client.js";

type Behavior = { status: number; etag?: string } | "network" | "hang";

/** Minimal XMLHttpRequest stand-in: each URL consumes its scripted behaviours in order (last one repeats). */
class FakeXhr {
  static behaviors = new Map<string, Behavior[]>();
  static puts: string[] = [];
  static aborted: string[] = [];
  upload: { onprogress: ((event: { loaded: number }) => void) | null } = { onprogress: null };
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  onload: (() => void) | null = null;
  status = 0;
  private url = "";
  private headers = new Map<string, string>();
  private settled = false;
  open(_method: string, url: string) { this.url = url; }
  setRequestHeader() { /* ignored */ }
  getResponseHeader(name: string) { return this.headers.get(name.toLowerCase()) ?? null; }
  abort() { if (this.settled) return; this.settled = true; FakeXhr.aborted.push(this.url); this.onabort?.(); }
  send(blob: Blob) {
    FakeXhr.puts.push(this.url);
    const queue = FakeXhr.behaviors.get(this.url) ?? [{ status: 200, etag: `"etag-${this.url}"` }];
    const behavior = queue.length > 1 ? queue.shift()! : queue[0]!;
    if (behavior === "hang") return;
    setTimeout(() => {
      if (this.settled) return;
      this.settled = true;
      if (behavior === "network") { this.onerror?.(); return; }
      this.status = behavior.status;
      if (behavior.etag) this.headers.set("etag", behavior.etag);
      this.upload.onprogress?.({ loaded: blob.size });
      this.onload?.();
    }, 1);
  }
}

class MemoryStore implements UploadResumeStore {
  readonly values = new Map<string, UploadCreation>();
  async get(key: string) { return this.values.get(key); }
  async put(key: string, value: UploadCreation) { this.values.set(key, structuredClone(value)); }
  async delete(key: string) { this.values.delete(key); }
}

const future = () => new Date(Date.now() + 3_600_000).toISOString();

function fakeTransport(options: { mode: "single" | "multipart"; partSize?: number; remoteParts?: Array<{ partNumber: number; sizeBytes: number; etag: string }> }) {
  const calls: Array<{ path: string; method: string; body?: unknown }> = [];
  const transport = {
    async request(path: string, init: { method?: string; body?: unknown } = {}): Promise<unknown> {
      const method = init.method ?? "GET";
      calls.push({ path, method, ...(init.body !== undefined ? { body: init.body } : {}) });
      if (path === "/v2/uploads" && method === "POST") {
        return {
          upload: { id: "upl_1", fileId: "fil_1", mode: options.mode, partSizeBytes: options.partSize, fileName: "f.bin", state: "RESERVED", parts: [], expiresAt: future() },
          uploadToken: "tok",
          ...(options.mode === "single" ? { directUpload: { url: "https://s3.invalid/single" } } : {}),
        };
      }
      if (path === "/v2/uploads/upl_1" && method === "GET") {
        return { upload: { id: "upl_1", fileId: "fil_1", mode: "multipart", partSizeBytes: options.partSize, fileName: "f.bin", state: "UPLOADING", parts: options.remoteParts ?? [], expiresAt: future() } };
      }
      if (path.endsWith("/parts") && method === "POST") {
        const requested = (init.body as { parts: Array<{ partNumber: number; sizeBytes: number }> }).parts;
        const round = calls.filter((call) => call.path.endsWith("/parts") && call.method === "POST").length;
        return { parts: requested.map((part) => ({ partNumber: part.partNumber, url: `https://s3.invalid/p${part.partNumber}?sig=${round}`, constraints: { contentLength: part.sizeBytes } })) };
      }
      if (path.endsWith("/complete")) return { file: { id: "fil_1", name: "f.bin", sourceSizeBytes: 0, storedSizeBytes: 0 } };
      return {};
    },
  } as unknown as JsonTransport;
  return { transport, calls };
}

const file = (size: number) => [{ file: new File([new Uint8Array(size)], "f.bin", { lastModified: 1 }), relativePath: "f.bin" }];
const baseOptions = { source: { kind: "ACCOUNT" as const }, encrypted: false, integrityMode: "none" as const };

describe("upload resilience", () => {
  const original = globalThis.XMLHttpRequest;
  beforeEach(() => {
    FakeXhr.behaviors = new Map(); FakeXhr.puts = []; FakeXhr.aborted = [];
    (globalThis as { XMLHttpRequest: unknown }).XMLHttpRequest = FakeXhr;
  });
  afterEach(() => { (globalThis as { XMLHttpRequest: unknown }).XMLHttpRequest = original; });

  it("retries a single PUT after a network error", async () => {
    FakeXhr.behaviors.set("https://s3.invalid/single", ["network", { status: 200 }]);
    const { transport } = fakeTransport({ mode: "single" });
    const retries: number[] = [];
    const client = new V2UploadClient({ transport, resumeStore: new MemoryStore() });
    const result = await client.uploadPreparedFiles(file(10), { ...baseOptions, onRetry: (info) => retries.push(info.attempt) });
    expect(result[0]!.id).toBe("fil_1");
    expect(FakeXhr.puts.filter((url) => url.endsWith("/single"))).toHaveLength(2);
    expect(retries).toEqual([2]);
  }, 20_000);

  it("re-signs only the part whose signature expired (403)", async () => {
    FakeXhr.behaviors.set("https://s3.invalid/p2?sig=1", [{ status: 403 }]);
    const { transport, calls } = fakeTransport({ mode: "multipart", partSize: 4 });
    const client = new V2UploadClient({ transport, resumeStore: new MemoryStore(), defaultConcurrency: 2 });
    await client.uploadPreparedFiles(file(12), baseOptions);
    const signCalls = calls.filter((call) => call.path.endsWith("/parts") && call.method === "POST");
    expect(signCalls).toHaveLength(2);
    expect((signCalls[1]!.body as { parts: Array<{ partNumber: number }> }).parts.map((part) => part.partNumber)).toEqual([2]);
    expect(FakeXhr.puts).toContain("https://s3.invalid/p2?sig=2");
    expect(calls.some((call) => call.path.endsWith("/complete"))).toBe(true);
  }, 20_000);

  it("stops sibling parts on a fatal error and reports the root cause", async () => {
    FakeXhr.behaviors.set("https://s3.invalid/p1?sig=1", ["hang"]);
    FakeXhr.behaviors.set("https://s3.invalid/p2?sig=1", [{ status: 400 }]);
    const { transport, calls } = fakeTransport({ mode: "multipart", partSize: 4 });
    const client = new V2UploadClient({ transport, resumeStore: new MemoryStore(), defaultConcurrency: 2 });
    await expect(client.uploadPreparedFiles(file(12), baseOptions)).rejects.toThrow("SIGNED_UPLOAD_FAILED_400");
    expect(FakeXhr.aborted).toContain("https://s3.invalid/p1?sig=1");
    expect(FakeXhr.puts).not.toContain("https://s3.invalid/p3?sig=1");
    expect(calls.some((call) => call.path.endsWith("/complete"))).toBe(false);
  }, 20_000);

  it("resumes a stored multipart upload from the parts the server confirmed", async () => {
    const store = new MemoryStore();
    const { transport, calls } = fakeTransport({ mode: "multipart", partSize: 4, remoteParts: [{ partNumber: 1, sizeBytes: 4, etag: '"e1"' }] });
    const fingerprint = "f.bin:12:1:p:";
    await store.put(fingerprint, {
      upload: { id: "upl_1", fileId: "fil_1", mode: "multipart", partSizeBytes: 4, fileName: "f.bin", state: "UPLOADING", parts: [], expiresAt: future() },
      uploadToken: "tok",
    });
    const client = new V2UploadClient({ transport, resumeStore: store });
    await client.uploadPreparedFiles(file(12), baseOptions);
    expect(calls.some((call) => call.path === "/v2/uploads" && call.method === "POST")).toBe(false);
    expect(FakeXhr.puts.map((url) => url.split("?")[0])).toEqual(["https://s3.invalid/p2", "https://s3.invalid/p3"]);
    const complete = calls.find((call) => call.path.endsWith("/complete"))!;
    expect((complete.body as { parts: Array<{ partNumber: number }> }).parts.map((part) => part.partNumber)).toEqual([1, 2, 3]);
    expect(store.values.size).toBe(0);
  }, 20_000);

  it("does not resume a session opened under another quote: it releases it and starts under the current quote", async () => {
    const store = new MemoryStore();
    const { transport, calls } = fakeTransport({ mode: "multipart", partSize: 4 });
    await store.put("f.bin:12:1:p:", {
      upload: { id: "upl_old", fileId: "fil_old", mode: "multipart", partSizeBytes: 4, fileName: "f.bin", state: "UPLOADING", parts: [], expiresAt: future() },
      uploadToken: "old",
      costEstimateId: "est_old",
    });
    const client = new V2UploadClient({ transport, resumeStore: store });
    await client.uploadPreparedFiles(file(12), { ...baseOptions, costEstimateId: "est_new" });
    expect(calls.some((call) => call.path === "/v2/uploads/upl_old" && call.method === "DELETE")).toBe(true);
    const creation = calls.find((call) => call.path === "/v2/uploads" && call.method === "POST")!;
    expect((creation.body as { costEstimateId?: string }).costEstimateId).toBe("est_new");
  }, 20_000);

  it("does not resume a deposit session under another submission", async () => {
    const store = new MemoryStore();
    const { transport, calls } = fakeTransport({ mode: "multipart", partSize: 4 });
    await store.put("f.bin:12:1:p:", {
      upload: { id: "upl_old", fileId: "fil_old", mode: "multipart", partSizeBytes: 4, fileName: "f.bin", state: "UPLOADING", parts: [], expiresAt: future() },
      uploadToken: "old",
      resumeScope: "request:sub_old",
    });
    const client = new V2UploadClient({ transport, resumeStore: store });
    await client.uploadPreparedFiles(file(12), { ...baseOptions, source: { kind: "FILE_REQUEST", token: "a-b-c", submissionId: "sub_new", submissionToken: "t".repeat(40) } });
    expect(calls.some((call) => call.path === "/v2/uploads/upl_old" && call.method === "DELETE")).toBe(true);
    expect(calls.some((call) => call.path === "/v2/uploads" && call.method === "POST")).toBe(true);
  }, 20_000);

  it("releases a failed single-request session so it stops holding the reservation", async () => {
    FakeXhr.behaviors.set("https://s3.invalid/single", [{ status: 400 }]);
    const { transport, calls } = fakeTransport({ mode: "single" });
    const client = new V2UploadClient({ transport, resumeStore: new MemoryStore() });
    await expect(client.uploadPreparedFiles(file(10), baseOptions)).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls.some((call) => call.path === "/v2/uploads/upl_1" && call.method === "DELETE")).toBe(true);
  }, 20_000);

  it("keeps the session's scope when it saves progress after each part", async () => {
    const store = new MemoryStore();
    const { transport } = fakeTransport({ mode: "multipart", partSize: 4 });
    FakeXhr.behaviors.set("https://s3.invalid/p3?sig=1", [{ status: 400 }]);
    const client = new V2UploadClient({ transport, resumeStore: store, defaultConcurrency: 1 });
    const source = { kind: "FILE_REQUEST" as const, token: "a-b-c", submissionId: "sub_1", submissionToken: "t".repeat(40) };
    await expect(client.uploadPreparedFiles(file(12), { ...baseOptions, source, costEstimateId: "est_1" })).rejects.toThrow();
    const saved = [...store.values.values()][0]!;
    expect(saved.upload.parts.length).toBeGreaterThan(0);
    expect(saved.resumeScope).toBe("request:sub_1");
    expect(saved.costEstimateId).toBe("est_1");
  }, 20_000);

  it("releases a single-request session left behind by a closed page before starting again", async () => {
    const store = new MemoryStore();
    const { transport, calls } = fakeTransport({ mode: "single" });
    const source = { kind: "GUEST_PASS" as const, token: "a-b-c", claimToken: "c".repeat(40) };
    await store.put("f.bin:10:1:p:", {
      upload: { id: "upl_old", fileId: "fil_old", mode: "single", fileName: "f.bin", state: "RESERVED", parts: [], expiresAt: future() },
      uploadToken: "old",
      resumeScope: `pass:a-b-c:${"c".repeat(12)}`,
    });
    const client = new V2UploadClient({ transport, resumeStore: store });
    await client.uploadPreparedFiles(file(10), { ...baseOptions, source });
    const released = calls.findIndex((call) => call.path === "/v2/uploads/upl_old" && call.method === "DELETE");
    const created = calls.findIndex((call) => call.path === "/v2/uploads" && call.method === "POST");
    expect(released).toBeGreaterThanOrEqual(0);
    expect(created).toBeGreaterThan(released);
    expect(store.values.size).toBe(0);
  }, 20_000);
});
