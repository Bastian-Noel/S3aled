import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rename, rm, rmdir, stat, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ObjectMetadata, ObjectStoragePort, PresignedUrl, StoredObject } from "@s3aled/domain";
import { V2DomainError } from "@s3aled/domain";

/**
 * Object storage on the server's own disk, behind the same presigned-URL contract as S3:
 * clients PUT and GET signed API URLs, so upload/download clients need no special case.
 *
 * Safety: the possible locations come from server config (LOCAL_STORAGE_ROOT, LOCAL_STORAGE_LOCATIONS), the
 * administration only picks one and a sub-folder of it; keys are confined to that folder and sealed in the URLs,
 * since a folder may carry an account's name; every URL is HMAC-signed with an expiry and, for writes, an exact length; downloads are always
 * served as attachments with nosniff because they share the API's origin.
 */
const MULTIPART_DIR = ".multipart";
const META_SUFFIX = ".s3aled-meta.json";

interface SignedRequest {
  storageId: string;
  op: "put" | "part" | "get";
  key: string;
  exp: number;
  len?: number;
  upload?: string;
  part?: number;
  disp?: string;
}

/** How files are sorted on the disk. The key of each file is recorded: changing this only concerns the next ones. */
export type LocalFolders = "ACCOUNT" | "USERNAME" | "PROFILE" | "MONTH";
export interface LocalStorageOptions { folders?: LocalFolders; /** Room always left free on the disk. */ keepFreeBytes?: number }
const slug = (value: string) => value.normalize("NFKD").replace(/[^\w.-]+/gu, "-").replace(/^[.-]+|[.-]+$/gu, "").slice(0, 60).toLowerCase() || "compte";

const b64 = (value: string) => Buffer.from(value, "utf8").toString("base64url");
const unb64 = (value: string) => Buffer.from(value, "base64url").toString("utf8");

export class LocalObjectStorage implements ObjectStoragePort {
  readonly root: string;

  constructor(
    readonly storageId: string,
    root: string,
    private readonly apiOrigin: string,
    private readonly secret: string,
    readonly options: LocalStorageOptions = {},
  ) {
    this.root = path.resolve(root);
    this.sealing = createHash("sha256").update(`object-key:${secret}`).digest();
  }
  private readonly sealing: Buffer;

  /** Folder of the next files of this account, under "v2/". */
  folderFor(owner: { id: string; username: string; accountTypeId: string }, now: Date): string {
    switch (this.options.folders) {
      case "USERNAME": return slug(owner.username);
      case "PROFILE": return `${slug(owner.accountTypeId)}/${slug(owner.username)}`;
      case "MONTH": return `${now.toISOString().slice(0, 7)}/${owner.id}`;
      default: return owner.id;
    }
  }

  /** Room left for files, after what must stay free. */
  async freeBytes(): Promise<number> {
    await mkdir(this.root, { recursive: true });
    const disk = await statfs(this.root);
    return Math.max(0, disk.bavail * disk.bsize - (this.options.keepFreeBytes ?? 0));
  }

  /** Copies a file of this server, without going through its own network address. */
  async putFile(key: string, source: string): Promise<void> {
    const target = this.pathFor(key);
    await mkdir(path.dirname(target), { recursive: true });
    const temp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
    try { await copyFile(source, temp); await rename(temp, target); } catch (error) { await rm(temp, { force: true }); throw error; }
  }

  private sealKey(key: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.sealing, iv);
    return Buffer.concat([iv, cipher.update(key, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64url");
  }
  openKey(sealed: string): string {
    try {
      const bytes = Buffer.from(sealed, "base64url");
      const decipher = createDecipheriv("aes-256-gcm", this.sealing, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(-16));
      return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString("utf8");
    } catch { throw new V2DomainError("SIGNATURE_INVALID", "Invalid storage address", 403); }
  }

  /** Absolute path of a key, refused when it would leave the root. */
  pathFor(key: string): string {
    if (!key || key.includes("\0") || path.isAbsolute(key) || key.split(/[\\/]/u).some((part) => part === ".." || part === MULTIPART_DIR))
      throw new V2DomainError("OBJECT_KEY_INVALID", "Invalid object key", 400);
    const resolved = path.resolve(this.root, key);
    if (!resolved.startsWith(this.root + path.sep)) throw new V2DomainError("OBJECT_KEY_INVALID", "Invalid object key", 400);
    return resolved;
  }

  private multipartDir(uploadId: string) {
    if (!/^[a-f0-9]{32}$/u.test(uploadId)) throw new V2DomainError("MULTIPART_STATE_INVALID", "Invalid multipart upload", 400);
    return path.join(this.root, MULTIPART_DIR, uploadId);
  }

  sign(request: SignedRequest): string {
    const payload = [request.storageId, request.op, request.key, request.exp, request.len ?? "", request.upload ?? "", request.part ?? "", request.disp ?? ""].join("\n");
    return createHmac("sha256", this.secret).update(payload).digest("base64url");
  }

  verify(request: SignedRequest, signature: string, now = Date.now()): void {
    const expected = Buffer.from(this.sign(request));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given))
      throw new V2DomainError("SIGNATURE_INVALID", "Invalid storage signature", 403);
    if (request.exp * 1000 < now) throw new V2DomainError("SIGNATURE_EXPIRED", "Storage URL expired", 403);
  }

  private url(request: SignedRequest): string {
    const query = new URLSearchParams({ op: request.op, k: this.sealKey(request.key), exp: String(request.exp) });
    if (request.len !== undefined) query.set("len", String(request.len));
    if (request.upload) query.set("upload", request.upload);
    if (request.part !== undefined) query.set("part", String(request.part));
    if (request.disp) query.set("disp", b64(request.disp));
    query.set("sig", this.sign(request));
    return `${this.apiOrigin.replace(/\/$/u, "")}/v2/local-storage/${encodeURIComponent(this.storageId)}?${query.toString()}`;
  }

  private expiry(seconds: number) {
    return Math.floor(Date.now() / 1000) + seconds;
  }

  async createPresignedPutUrl(input: { objectKey: string; contentType: string; contentLength: number; expiresInSeconds: number }): Promise<PresignedUrl> {
    this.pathFor(input.objectKey);
    const exp = this.expiry(input.expiresInSeconds);
    return { url: this.url({ storageId: this.storageId, op: "put", key: input.objectKey, exp, len: input.contentLength }), expiresAt: new Date(exp * 1000).toISOString() };
  }

  async createPresignedGetUrl(input: { objectKey: string; expiresInSeconds: number; responseContentDisposition?: string }): Promise<PresignedUrl> {
    this.pathFor(input.objectKey);
    const exp = this.expiry(input.expiresInSeconds);
    return {
      url: this.url({ storageId: this.storageId, op: "get", key: input.objectKey, exp, ...(input.responseContentDisposition ? { disp: input.responseContentDisposition } : {}) }),
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  async headObject(input: { objectKey: string }): Promise<ObjectMetadata> {
    const target = this.pathFor(input.objectKey);
    const info = await stat(target).catch(() => {
      throw new V2DomainError("OBJECT_NOT_FOUND", "Object not found", 404);
    });
    const meta = await readFile(target + META_SUFFIX, "utf8").then((raw) => JSON.parse(raw) as { etag?: string; contentType?: string }).catch(() => ({} as { etag?: string; contentType?: string }));
    return {
      sizeBytes: info.size,
      ...(meta.etag ? { etag: meta.etag } : {}),
      ...(meta.contentType ? { contentType: meta.contentType } : {}),
      lastModified: info.mtime.toISOString(),
    } as ObjectMetadata;
  }

  async createMultipartUpload(input: { objectKey: string; contentType: string }): Promise<{ multipartUploadId: string }> {
    this.pathFor(input.objectKey);
    const multipartUploadId = randomBytes(16).toString("hex");
    const dir = this.multipartDir(multipartUploadId);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "upload.json"), JSON.stringify({ objectKey: input.objectKey, contentType: input.contentType }));
    return { multipartUploadId };
  }

  async createPresignedUploadPartUrl(input: { objectKey: string; multipartUploadId: string; partNumber: number; contentLength: number; expiresInSeconds: number }): Promise<PresignedUrl> {
    this.pathFor(input.objectKey);
    this.multipartDir(input.multipartUploadId);
    const exp = this.expiry(input.expiresInSeconds);
    return {
      url: this.url({ storageId: this.storageId, op: "part", key: input.objectKey, exp, len: input.contentLength, upload: input.multipartUploadId, part: input.partNumber }),
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  async completeMultipartUpload(input: { objectKey: string; multipartUploadId: string; parts: Array<{ partNumber: number; etag: string }> }): Promise<void> {
    const target = this.pathFor(input.objectKey);
    const dir = this.multipartDir(input.multipartUploadId);
    const manifest = JSON.parse(await readFile(path.join(dir, "upload.json"), "utf8")) as { objectKey: string; contentType: string };
    if (manifest.objectKey !== input.objectKey) throw new V2DomainError("MULTIPART_STATE_INVALID", "Multipart upload does not match the object", 409);
    const ordered = [...input.parts].sort((left, right) => left.partNumber - right.partNumber);
    for (const part of ordered) {
      const stored = await readFile(path.join(dir, `${part.partNumber}.etag`), "utf8").catch(() => "");
      if (!stored || stored !== part.etag.replace(/"/gu, "")) throw new V2DomainError("PARTS_INCOMPLETE", `Part ${part.partNumber} is missing or changed`, 409);
    }
    await mkdir(path.dirname(target), { recursive: true });
    const temp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
    const hash = createHash("md5");
    const out = createWriteStream(temp);
    try {
      for (const part of ordered) {
        await pipeline(createReadStream(path.join(dir, `${part.partNumber}.part`)), new Transform({ transform(chunk, _encoding, done) { hash.update(chunk as Buffer); done(null, chunk); } }), out, { end: false });
      }
      await new Promise<void>((resolve, reject) => out.end((error?: Error | null) => (error ? reject(error) : resolve())));
      await rename(temp, target);
    } catch (error) {
      out.destroy();
      await rm(temp, { force: true });
      throw error;
    }
    await writeFile(target + META_SUFFIX, JSON.stringify({ etag: `"${hash.digest("hex")}-${ordered.length}"`, contentType: manifest.contentType }));
    await rm(dir, { recursive: true, force: true });
  }

  async abortMultipartUpload(input: { objectKey: string; multipartUploadId: string }): Promise<void> {
    await rm(this.multipartDir(input.multipartUploadId), { recursive: true, force: true });
  }

  async listObjects(input: { prefix?: string } = {}): Promise<StoredObject[]> {
    const results: StoredObject[] = [];
    const walk = async (dir: string, relative: string) => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (entry.name === MULTIPART_DIR || entry.name.endsWith(META_SUFFIX) || entry.name.endsWith(".tmp")) continue;
        const key = relative ? `${relative}/${entry.name}` : entry.name;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full, key);
        else if (!input.prefix || key.startsWith(input.prefix)) {
          const info = await stat(full);
          results.push({ objectKey: key, sizeBytes: info.size, lastModified: info.mtime.toISOString() } as StoredObject);
        }
      }
    };
    await mkdir(this.root, { recursive: true });
    await walk(this.root, "");
    return results;
  }

  async deleteObject(input: { objectKey: string }): Promise<void> {
    const target = this.pathFor(input.objectKey);
    await rm(target, { force: true });
    await rm(target + META_SUFFIX, { force: true });
    // Leaves no trail of empty folders behind, up to the one shared by every file.
    for (let folder = path.dirname(target); folder.startsWith(this.root + path.sep) && path.dirname(folder) !== this.root; folder = path.dirname(folder))
      if (!(await rmdir(folder).then(() => true, () => false))) break;
  }

  /** Streams a request body to a file, refusing anything but the signed length; returns the ETag. */
  async receive(request: FastifyRequest, target: string, expectedLength: number): Promise<string> {
    await mkdir(path.dirname(target), { recursive: true });
    const temp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
    const hash = createHash("md5");
    let received = 0;
    try {
      await pipeline(
        request.raw,
        new Transform({
          transform(chunk: Buffer, _encoding, done) {
            received += chunk.length;
            if (received > expectedLength) return done(new V2DomainError("CONTENT_LENGTH_MISMATCH", "Body is larger than the signed length", 400));
            hash.update(chunk);
            done(null, chunk);
          },
        }),
        createWriteStream(temp),
      );
      if (received !== expectedLength) throw new V2DomainError("CONTENT_LENGTH_MISMATCH", "Body does not match the signed length", 400);
      await rename(temp, target);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
    return hash.digest("hex");
  }
}

/** Signed PUT/GET endpoints of the local storages (S3-compatible enough for the upload/download clients). */
export function registerLocalStorageRoutes(app: FastifyInstance, resolve: (storageId: string) => LocalObjectStorage | undefined) {
  return app.register(async (scope) => {
    // Bodies are streamed by the handler, not buffered: no JSON parsing and no global body limit here.
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser("*", (_request, _payload, done) => done(null));

    const parse = (request: FastifyRequest<{ Params: { storageId: string }; Querystring: Record<string, string> }>, op: SignedRequest["op"]) => {
      const storage = resolve(request.params.storageId);
      if (!storage) throw new V2DomainError("STORAGE_UNAVAILABLE", "Storage is not connected", 404);
      const query = request.query;
      if (query.op !== op) throw new V2DomainError("SIGNATURE_INVALID", "Invalid storage operation", 403);
      const signed: SignedRequest = {
        storageId: storage.storageId,
        op,
        key: storage.openKey(query.k ?? ""),
        exp: Number(query.exp),
        ...(query.len !== undefined ? { len: Number(query.len) } : {}),
        ...(query.upload ? { upload: query.upload } : {}),
        ...(query.part !== undefined ? { part: Number(query.part) } : {}),
        ...(query.disp ? { disp: unb64(query.disp) } : {}),
      };
      storage.verify(signed, query.sig ?? "");
      return { storage, signed };
    };

    scope.put<{ Params: { storageId: string }; Querystring: Record<string, string> }>("/v2/local-storage/:storageId", async (request, reply) => {
      const op = request.query.op === "part" ? "part" : "put";
      const { storage, signed } = parse(request, op);
      const length = signed.len ?? -1;
      const declared = Number(request.headers["content-length"] ?? length);
      if (length < 0 || declared !== length) throw new V2DomainError("CONTENT_LENGTH_MISMATCH", "Content-Length does not match the signed length", 400);
      if (op === "part") {
        const dir = path.join(storage.root, MULTIPART_DIR, signed.upload ?? "");
        storage.pathFor(signed.key);
        if (!/^[a-f0-9]{32}$/u.test(signed.upload ?? "") || !(await stat(dir).catch(() => null)))
          throw new V2DomainError("MULTIPART_STATE_INVALID", "Multipart upload not found", 404);
        const etag = await storage.receive(request, path.join(dir, `${signed.part}.part`), length);
        await writeFile(path.join(dir, `${signed.part}.etag`), etag);
        return reply.header("etag", `"${etag}"`).code(200).send();
      }
      const target = storage.pathFor(signed.key);
      const etag = await storage.receive(request, target, length);
      const contentType = String(request.headers["content-type"] ?? "application/octet-stream");
      await writeFile(target + META_SUFFIX, JSON.stringify({ etag: `"${etag}"`, contentType }));
      return reply.header("etag", `"${etag}"`).code(200).send();
    });

    scope.get<{ Params: { storageId: string }; Querystring: Record<string, string> }>("/v2/local-storage/:storageId", async (request, reply) => sendObject(request, reply, parse(request, "get")));
  });
}

async function sendObject(_request: FastifyRequest, reply: FastifyReply, input: { storage: LocalObjectStorage; signed: SignedRequest }) {
  const request = _request;
  const target = input.storage.pathFor(input.signed.key);
  const info = await stat(target).catch(() => null);
  if (!info?.isFile()) throw new V2DomainError("OBJECT_NOT_FOUND", "Object not found", 404);
  const meta = await readFile(target + META_SUFFIX, "utf8").then((raw) => JSON.parse(raw) as { etag?: string }).catch(() => ({} as { etag?: string }));
  const fallbackName = path.basename(target).replace(/[^\w.\- ]/gu, "_");
  reply
    .header("content-type", "application/octet-stream")
    .header("content-disposition", input.signed.disp ?? `attachment; filename="${fallbackName}"`)
    .header("x-content-type-options", "nosniff")
    .header("accept-ranges", "bytes");
  if (meta.etag) reply.header("etag", meta.etag);
  const range = /^bytes=(\d*)-(\d*)$/u.exec(String(request.headers.range ?? ""));
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : Math.max(0, info.size - Number(range[2]));
    let end = range[1] && range[2] ? Number(range[2]) : info.size - 1;
    end = Math.min(end, info.size - 1);
    start = Math.max(0, start);
    if (start > end || start >= info.size) return reply.code(416).header("content-range", `bytes */${info.size}`).send();
    return reply
      .code(206)
      .header("content-range", `bytes ${start}-${end}/${info.size}`)
      .header("content-length", String(end - start + 1))
      .send(createReadStream(target, { start, end }));
  }
  return reply.code(200).header("content-length", String(info.size)).send(createReadStream(target));
}
