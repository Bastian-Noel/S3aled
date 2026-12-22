import { describe, expect, it } from "vitest";
import type { JsonTransport } from "@s3aled/client-core";
import {
  encryptBytesByChunk,
  generateContentEncryptionKey,
  generateShareFragmentSecret,
  importAesKwKey,
  joinEncryptedChunks,
  wrapContentKeyBase64Url,
} from "@s3aled/crypto";
import { V2DownloadClient } from "./client.js";
import type { PublicTransferFile } from "./types.js";

describe("headless signed download", () => {
  it("aborts an already opened sink when the download session cannot be opened", async () => {
    const refused = Object.assign(new Error("DOWNLOAD_LIMIT_REACHED"), { status: 410 });
    const transport = { request: () => Promise.reject(refused) } as unknown as JsonTransport;
    const aborted: unknown[] = [];
    const sink = { write: () => undefined, close: () => undefined, abort: (reason: unknown) => { aborted.push(reason); } };
    const file = { id: "fil_12345678", name: "a.bin", mimeType: "application/octet-stream", sourceSizeBytes: 1, storedSizeBytes: 1, encrypted: false } as PublicTransferFile;
    await expect(new V2DownloadClient({ transport, fetch: (() => Promise.reject(new Error("unused"))) as typeof fetch }).downloadFile("t", file, { sink })).rejects.toBe(refused);
    expect(aborted).toEqual([refused]);
  });

  it("decrypts a file its reader owns with their content key, without any share link", async () => {
    const plaintext = new TextEncoder().encode("received through a file request");
    const contentKey = await generateContentEncryptionKey();
    const encrypted = await encryptBytesByChunk(plaintext, contentKey, 7);
    const joined = joinEncryptedChunks(encrypted);
    const transport = { request: () => Promise.reject(new Error("no API call expected")) } as unknown as JsonTransport;
    const fetcher = async () => new Response(joined.buffer.slice(joined.byteOffset, joined.byteOffset + joined.byteLength) as ArrayBuffer);
    const file: PublicTransferFile = {
      id: "fil_12345678", name: "a.txt", mimeType: "text/plain", sourceSizeBytes: plaintext.byteLength, storedSizeBytes: joined.byteLength,
      encrypted: true, crypto: { ...encrypted.manifest, wrapAlgorithm: "RSA-OAEP-3072-SHA256" },
    };
    const client = new V2DownloadClient({ transport, fetch: fetcher });
    const result = await client.downloadOwnedFile(file, { url: "https://objects.invalid/file", contentKey });
    expect(await result.blob?.text()).toBe("received through a file request");
    await expect(client.downloadOwnedFile(file, { url: "https://objects.invalid/file" })).rejects.toThrow("DOWNLOAD_DECRYPTION_KEY_REQUIRED");
  });

  it("streams, decrypts and completes one selected file", async () => {
    const plaintext = new TextEncoder().encode("streaming encrypted payload");
    const contentKey = await generateContentEncryptionKey();
    const encrypted = await encryptBytesByChunk(plaintext, contentKey, 7);
    const secret = generateShareFragmentSecret();
    const wrapped = await wrapContentKeyBase64Url(contentKey, await importAesKwKey(secret));
    const calls: string[] = [];
    const transport = {
      async request(path: string): Promise<unknown> {
        calls.push(path);
        if (path.endsWith("/downloads")) {
          return { session: { id: "dwl_12345678" }, file: {}, directDownload: { url: "https://objects.invalid/file" } };
        }
        return undefined;
      },
    } as unknown as JsonTransport;
    const joined = joinEncryptedChunks(encrypted);
    const fetcher = async () => new Response(joined.buffer.slice(joined.byteOffset, joined.byteOffset + joined.byteLength) as ArrayBuffer);
    const file: PublicTransferFile = {
      id: "fil_12345678",
      name: "secret.txt",
      relativePath: "folder/secret.txt",
      mimeType: "text/plain",
      sourceSizeBytes: plaintext.byteLength,
      storedSizeBytes: joined.byteLength,
      encrypted: true,
      crypto: { ...encrypted.manifest, wrapAlgorithm: "RSA-OAEP-3072-SHA256" },
      shareWrappedCek: wrapped,
      wrapAlgorithm: "AES-KW",
    };
    const result = await new V2DownloadClient({ transport, fetch: fetcher }).downloadFile("share-token", file, {
      shareFragmentSecret: secret,
    });
    expect(await result.blob?.text()).toBe("streaming encrypted payload");
    expect(result.integrityVerified).toBe(true);
    expect(calls.some((path) => path.endsWith("/complete"))).toBe(true);
  });

  it("downloads a group under one counted session", async () => {
    const payloads = new Map([
      ["https://objects.invalid/a", new TextEncoder().encode("alpha")],
      ["https://objects.invalid/b", new TextEncoder().encode("beta")],
    ]);
    const files: PublicTransferFile[] = [...payloads.values()].map((payload, index) => ({
      id: `fil_1234567${index}`,
      name: index === 0 ? "a.txt" : "b.txt",
      relativePath: `folder/${index === 0 ? "a.txt" : "b.txt"}`,
      mimeType: "text/plain",
      sourceSizeBytes: payload.byteLength,
      storedSizeBytes: payload.byteLength,
      encrypted: false,
    }));
    const calls: Array<{ path: string; body?: unknown }> = [];
    const transport = {
      async request(path: string, options?: { body?: unknown }): Promise<unknown> {
        calls.push({ path, ...(options?.body ? { body: options.body } : {}) });
        if (path.endsWith("/downloads")) {
          return {
            session: { id: "dwl_batch123" }, file: {}, directDownload: { url: "https://objects.invalid/a" },
            downloads: files.map((file, index) => ({ file, directDownload: { url: `https://objects.invalid/${index === 0 ? "a" : "b"}` } })),
          };
        }
        return undefined;
      },
    } as unknown as JsonTransport;
    const fetcher = async (input: string | URL | Request) => {
      const payload = payloads.get(String(input));
      return payload ? new Response(payload) : new Response(null, { status: 404 });
    };
    const results = await new V2DownloadClient({ transport, fetch: fetcher as typeof fetch }).downloadFiles("share-token", files);
    expect(await results[0]!.blob?.text()).toBe("alpha");
    expect(await results[1]!.blob?.text()).toBe("beta");
    expect(calls.filter(({ path }) => path.endsWith("/downloads"))).toHaveLength(1);
    expect(calls.find(({ path }) => path.endsWith("/downloads"))?.body).toEqual({ fileIds: files.map((file) => file.id) });
    expect(calls.filter(({ path }) => path.endsWith("/complete"))).toHaveLength(1);
  });

  it("resumes an interrupted stream with a Range request inside the same session", async () => {
    const payload = new TextEncoder().encode("0123456789abcdefghij");
    const file: PublicTransferFile = {
      id: "fil_resume01", name: "r.txt", mimeType: "text/plain",
      sourceSizeBytes: payload.byteLength, storedSizeBytes: payload.byteLength, encrypted: false,
    };
    const calls: Array<{ path: string; body?: unknown }> = [];
    const transport = {
      async request(path: string, options?: { body?: unknown }): Promise<unknown> {
        calls.push({ path, ...(options?.body ? { body: options.body } : {}) });
        if (path.endsWith("/downloads")) return { session: { id: "dwl_resume01" }, file: {}, directDownload: { url: "https://objects.invalid/r" } };
        if (path.endsWith("/urls")) return { downloads: [{ file: { id: file.id }, directDownload: { url: "https://objects.invalid/r2" } }] };
        return undefined;
      },
    } as unknown as JsonTransport;
    const ranges: Array<string | null> = [];
    let call = 0;
    const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
      call += 1;
      const range = new Headers(init?.headers).get("range");
      ranges.push(range);
      if (call === 1) {
        let sent = false;
        // First 8 bytes, then the connection drops.
        return new Response(new ReadableStream<Uint8Array>({
          pull(controller) {
            if (!sent) { sent = true; controller.enqueue(payload.slice(0, 8)); return; }
            controller.error(new TypeError("network reset"));
          },
        }));
      }
      if (call === 2) return new Response(null, { status: 403 }); // signature expired meanwhile
      expect(String(input)).toBe("https://objects.invalid/r2");
      const start = Number(range?.match(/bytes=(\d+)-/)?.[1] ?? 0);
      return new Response(payload.slice(start), { status: 206 });
    }) as typeof fetch;
    const result = await new V2DownloadClient({ transport, fetch: fetcher }).downloadFile("share-token", file);
    expect(await result.blob?.text()).toBe("0123456789abcdefghij");
    expect(ranges).toEqual([null, "bytes=8-", "bytes=8-"]);
    expect(calls.filter(({ path }) => path.endsWith("/downloads"))).toHaveLength(1);
    expect(calls.some(({ path }) => path.endsWith("/urls"))).toBe(true);
    expect(calls.some(({ path }) => path.endsWith("/complete"))).toBe(true);
  }, 20_000);

  it("skips already received bytes when the server ignores Range", async () => {
    const payload = new TextEncoder().encode("abcdefghijklmnop");
    const file: PublicTransferFile = {
      id: "fil_resume02", name: "r.txt", mimeType: "text/plain",
      sourceSizeBytes: payload.byteLength, storedSizeBytes: payload.byteLength, encrypted: false,
    };
    const transport = {
      async request(path: string): Promise<unknown> {
        if (path.endsWith("/downloads")) return { session: { id: "dwl_resume02" }, file: {}, directDownload: { url: "https://objects.invalid/x" } };
        return undefined;
      },
    } as unknown as JsonTransport;
    let call = 0;
    const fetcher = (async () => {
      call += 1;
      if (call === 1) return new Response(new ReadableStream<Uint8Array>({ start(c) { c.enqueue(payload.slice(0, 5)); c.close(); } }));
      return new Response(payload, { status: 200 });
    }) as typeof fetch;
    const result = await new V2DownloadClient({ transport, fetch: fetcher }).downloadFile("share-token", file);
    expect(await result.blob?.text()).toBe("abcdefghijklmnop");
  }, 20_000);
});
