/**
 * Encrypted copies of the database (SQLite). Each one is sealed with a key of its own, itself sealed with the
 * administrator's public key: the private key never reaches this server, which can write backups but not read them.
 * File: magic line, JSON header line, AES-256-GCM ciphertext, 16-byte tag. Read by scripts/restore-backup.mjs.
 */
import { later } from "./language.js";
import { constants, createCipheriv, createHash, createPublicKey, publicEncrypt, randomBytes, type KeyObject } from "node:crypto";
import { createReadStream, createWriteStream, openAsBlob, readFileSync } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { makeV2Id, V2DomainError, type ObjectStoragePort } from "@s3aled/domain";
import { raiseAlert, resolveAlert } from "./admin-alerts.js";
import type { V2Context } from "./core.js";
import { LocalObjectStorage } from "./local-storage.js";
import { connectedStorages, primaryStorage, readStorageRouting, storageLabels } from "./storage-registry.js";

export const BACKUP_MAGIC = "S3ALED-BACKUP-1";
export const BACKUPS_KEPT = 7;
const CONFIG_KEY = "backup:config";
const STATUS_KEY = "backup:status";
const INSTANCE_KEY = "backup:instance";
const DAY = 86_400_000;
const NAME = /^s3aled-(\d{4}-\d{2}-\d{2})T\d{6}Z\.backup$/u;
const SNAPSHOT = /^\.snapshot-.*\.tmp$/u;
const CONTENT_TYPE = "application/octet-stream";

/** `targets`: storages that also receive each copy, besides this server. Older configurations only said "the principal one". */
interface BackupConfig { enabled: boolean; remoteCopy?: boolean; targets?: string[]; publicKey: string; fingerprint: string; keyCreatedAt: string }
interface BackupStatus { lastAttemptAt?: string; lastSuccessAt?: string; error?: string; remotes?: Record<string, { successAt?: string; error?: string }> }

const readConfig = (context: V2Context) => context.repository.getSetting<BackupConfig>(CONFIG_KEY);
const readStatus = async (context: V2Context) => (await context.repository.getSetting<BackupStatus>(STATUS_KEY)) ?? {};
const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Unknown error").slice(0, 300);

function parsePublicKey(value: string): { key: KeyObject; fingerprint: string } {
  try {
    const der = Buffer.from(value, "base64");
    const key = createPublicKey({ key: der, format: "der", type: "spki" });
    if (key.asymmetricKeyType === "rsa" && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048)
      return { key, fingerprint: createHash("sha256").update(der).digest("hex").slice(0, 16) };
  } catch { /* refused below */ }
  throw new V2DomainError("BACKUP_KEY_INVALID", "The backup public key is not valid", 400);
}

export async function configureBackups(context: V2Context, input: { enabled: boolean; targets: string[]; publicKey?: string | undefined }): Promise<void> {
  const current = await readConfig(context);
  const publicKey = input.publicKey ?? current?.publicKey;
  if (!publicKey) throw new V2DomainError("BACKUP_KEY_REQUIRED", "A backup key is required", 409);
  if (!context.repository.backupTo) throw new V2DomainError("BACKUP_UNSUPPORTED", "This database is not backed up by the application", 409);
  await context.repository.putSetting(CONFIG_KEY, {
    enabled: input.enabled,
    targets: input.targets,
    publicKey,
    fingerprint: parsePublicKey(publicKey).fingerprint,
    keyCreatedAt: input.publicKey || !current ? context.now().toISOString() : current.keyCreatedAt,
  } satisfies BackupConfig);
}

/** Storages of the copies, among those still connected. */
async function targetsOf(context: V2Context, config: BackupConfig | undefined): Promise<Array<[string, ObjectStoragePort]>> {
  const connected = connectedStorages(context);
  if (config?.targets) return connected.filter(([id]) => config.targets!.includes(id));
  if (config && !config.remoteCopy) return [];
  const primary = await primaryStorage(context);
  return connected.filter(([, storage]) => storage === primary);
}

/** Written in the program when it is bundled, read from the package.json at the root otherwise. */
const SERVICE_VERSION = process.env.S3ALED_BUILD ?? (JSON.parse(readFileSync(new URL("../../../../package.json", import.meta.url), "utf8")) as { version: string }).version;

/** What the legal texts say of the copies: whether they are made, and where they go. */
export async function backupState(context: V2Context) {
  const [config, status] = await Promise.all([readConfig(context), readStatus(context)]);
  const enabled = Boolean(context.repository.backupTo && config?.enabled);
  return { enabled, made: Boolean(status.lastSuccessAt), kept: BACKUPS_KEPT, targets: enabled ? (await targetsOf(context, config)).map(([id]) => id) : [] };
}

export async function backupOverview(context: V2Context) {
  const [config, status, files, labels, routing] = await Promise.all([readConfig(context), readStatus(context), localBackups(context), storageLabels(context), readStorageRouting(context)]);
  const targets = (await targetsOf(context, config)).map(([id]) => id);
  return {
    version: SERVICE_VERSION,
    supported: Boolean(context.repository.backupTo),
    configured: Boolean(config),
    enabled: config?.enabled ?? false,
    targets,
    storages: connectedStorages(context).map(([id, storage]) => ({ id, label: labels.get(id) ?? id, local: storage instanceof LocalObjectStorage, principal: routing.order[0] === id })),
    fingerprint: config?.fingerprint ?? null,
    kept: BACKUPS_KEPT,
    directory: path.resolve(context.config.backupDirectory),
    status,
    files: await Promise.all(files.map(async (name) => ({ name, sizeBytes: (await stat(path.join(context.config.backupDirectory, name))).size }))),
  };
}

/** Newest first. */
async function localBackups(context: V2Context): Promise<string[]> {
  const names = await readdir(context.config.backupDirectory).catch(() => [] as string[]);
  return names.filter((name) => NAME.test(name)).sort().reverse();
}

/** The newest of each of the last days: backing up by hand ten times today does not push last week out. */
function outdated(names: string[]): string[] {
  const days = new Set<string>();
  return [...names].sort().reverse().filter((name) => {
    const day = NAME.exec(name)?.[1];
    if (!day || days.has(day) || days.size >= BACKUPS_KEPT) return Boolean(day);
    days.add(day);
    return false;
  });
}

const running = new WeakMap<object, Promise<void>>();

/** Makes the day's backup when it is due, or now when forced, then brings the remote copy up to date. */
export function runBackup(context: V2Context, force = false): Promise<void> {
  const current = running.get(context.repository);
  if (current) return current;
  const task = backup(context, force).finally(() => running.delete(context.repository));
  running.set(context.repository, task);
  return task;
}

async function backup(context: V2Context, force: boolean): Promise<void> {
  const config = await readConfig(context);
  if (!context.repository.backupTo || !config || (!config.enabled && !force)) {
    if (force) throw new V2DomainError("BACKUP_KEY_REQUIRED", "A backup key is required", 409);
    return;
  }
  let status = await readStatus(context);
  const save = async (change: BackupStatus) => { status = { ...status, ...change }; await context.repository.putSetting(STATUS_KEY, status); };
  const now = context.now();
  if (force || !status.lastSuccessAt || now.getTime() - Date.parse(status.lastSuccessAt) >= DAY) {
    try {
      await writeLocal(context, config, now);
      delete status.error;
      await resolveAlert(context, "BACKUP_FAILED", "server");
      await save({ lastAttemptAt: now.toISOString(), lastSuccessAt: now.toISOString() });
    } catch (error) {
      await save({ lastAttemptAt: now.toISOString(), error: messageOf(error) });
      await raiseAlert(context, "BACKUP_FAILED", "server", later("La sauvegarde n’a pas pu être écrite"), messageOf(error));
      if (force) throw new V2DomainError("BACKUP_FAILED", "The backup could not be written", 500);
      return;
    }
  }
  // One storage that fails does not deprive the others of their copy.
  const remotes = { ...status.remotes };
  for (const [id, storage] of await targetsOf(context, config)) {
    try {
      if (await copyRemote(context, storage) || remotes[id]?.error) remotes[id] = { successAt: now.toISOString() };
      await resolveAlert(context, "BACKUP_FAILED", id);
    } catch (error) {
      remotes[id] = { ...remotes[id], error: messageOf(error) };
      const label = (await storageLabels(context)).get(id) ?? id;
      await raiseAlert(context, "BACKUP_FAILED", id, later("La sauvegarde n’a pas pu être copiée sur « {label} »", { label }), later("La copie de ce serveur est bien faite. {error}", { error: messageOf(error) }));
    }
  }
  await save({ remotes });
}

async function writeLocal(context: V2Context, config: BackupConfig, now: Date): Promise<void> {
  const directory = context.config.backupDirectory;
  await mkdir(directory, { recursive: true });
  // A stop in the middle of a backup may have left a readable copy of the database behind.
  for (const name of await readdir(directory)) if (SNAPSHOT.test(name)) await rm(path.join(directory, name), { force: true });
  const name = `s3aled-${now.toISOString().slice(0, 19).replaceAll(":", "")}Z.backup`;
  const snapshot = path.join(directory, `.snapshot-${randomBytes(6).toString("hex")}.tmp`);
  const sealed = `${snapshot.slice(0, -4)}-sealed.tmp`;
  try {
    await context.repository.backupTo!(snapshot);
    const key = randomBytes(32);
    const iv = randomBytes(12);
    const wrapped = publicEncrypt({ key: parsePublicKey(config.publicKey).key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
    const header = Buffer.from(`${BACKUP_MAGIC}\n${JSON.stringify({ createdAt: now.toISOString(), fingerprint: config.fingerprint, key: wrapped.toString("base64"), iv: iv.toString("base64") })}\n`);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(header);
    await pipeline(createReadStream(snapshot), async function* (source: AsyncIterable<Buffer>) {
      yield header;
      for await (const chunk of source) yield cipher.update(chunk);
      yield cipher.final();
      yield cipher.getAuthTag();
    }, createWriteStream(sealed, { mode: 0o600 }));
    await rename(sealed, path.join(directory, name));
  } finally {
    await Promise.all([snapshot, sealed].map((file) => rm(file, { force: true })));
  }
  for (const old of outdated(await localBackups(context))) await rm(path.join(directory, old), { force: true });
}

/** Sends the latest backup when it is missing there. Outside "v2/", which the orphan cleanup goes through. */
async function copyRemote(context: V2Context, storage: ObjectStoragePort): Promise<boolean> {
  const [latest] = await localBackups(context);
  if (!latest) return false;
  let instance = await context.repository.getSetting<string>(INSTANCE_KEY);
  if (!instance) await context.repository.putSetting(INSTANCE_KEY, (instance = makeV2Id("ins")));
  const prefix = `backups/${instance}/`;
  const remote = (await storage.listObjects({ prefix })).map((object) => object.objectKey.slice(prefix.length));
  if (remote.includes(latest)) return false;
  const source = path.join(context.config.backupDirectory, latest);
  if (storage instanceof LocalObjectStorage) await storage.putFile(prefix + latest, source);
  else await sendRemote(storage, prefix + latest, source);
  for (const old of outdated([...remote, latest])) await storage.deleteObject({ objectKey: prefix + old });
  return true;
}

async function sendRemote(storage: ObjectStoragePort, objectKey: string, source: string): Promise<void> {
  const body = await openAsBlob(source);
  const target = await storage.createPresignedPutUrl({ objectKey, contentType: CONTENT_TYPE, contentLength: body.size, expiresInSeconds: 3600 });
  const response = await fetch(target.url, { method: "PUT", headers: { "content-type": CONTENT_TYPE }, body });
  if (!response.ok) throw new Error(`Storage answered ${response.status}`);
}
