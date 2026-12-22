import { t } from "./language.js";
import type { ObjectStoragePort, StoredFileV2, UploadSessionV2, UserV2 } from "@s3aled/domain";
import { V2DomainError } from "@s3aled/domain";
import { RECORD, type V2Context } from "./core.js";
import { LocalObjectStorage, type LocalFolders } from "./local-storage.js";

/**
 * Multi-storage registry.
 *
 * - The first storage ever connected keeps the id "main" (`connector:storage:config` + secret): older records name none.
 *   It is otherwise like the others: S3 or server disk, renamed, moved out of first place, removed once empty.
 * - The principal storage (the star) is the first of the order. It receives what no rule sends elsewhere, and the backups.
 * - The others live in `connector:storage:connectors`, each with its own encrypted secret.
 * - Every upload and file records the `storageId` chosen at creation (absent = main); every later
 *   operation (parts, completion, download, deletion) uses that record, never a new choice.
 */
export const MAIN_STORAGE_ID = "main";
export const STORAGE_CONNECTORS_KEY = "connector:storage:connectors";
export const STORAGE_ROUTING_KEY = "connector:storage:routing";
export const storageSecretKey = (id: string) => `connector:storage:secret:${id}`;

export type StorageProviderV2 = "CLOUDFLARE_R2" | "AWS_S3" | "MINIO" | "BACKBLAZE_B2" | "WASABI" | "CUSTOM";

export interface StorageConnectorV2 {
  id: string;
  label: string;
  kind: "S3" | "LOCAL";
  provider?: StorageProviderV2;
  endpoint?: string;
  region?: string;
  bucket?: string;
  forcePathStyle?: boolean;
  /** Server disk: one of the locations the server allows ("default" or an id), a sub-folder of it, and how files are sorted. */
  location?: string;
  folder?: string;
  folders?: LocalFolders;
  keepFreeBytes?: number;
  createdAt: string;
  updatedAt: string;
}

export type StorageSpread = "ORDER" | "LEAST_FILLED" | "PROPORTIONAL";
export type StorageRuleField = "PROFILE" | "ACCOUNT" | "EMAIL_DOMAIN" | "SOURCE" | "SIZE" | "FILE_TYPE" | "ENCRYPTED" | "STORAGE_FILLED";

/** One condition. `values` for the choices, `bytes` for a size; STORAGE_FILLED reads values[0] as a storage and bytes as its level. */
export interface StorageRuleCondition { field: StorageRuleField; not?: boolean | undefined; values?: string[] | undefined; compare?: "MIN" | "MAX" | undefined; bytes?: number | undefined }

export interface StorageRuleV2 {
  id: string;
  label: string;
  enabled: boolean;
  /** ALL: every condition. ANY: at least one. No condition: always true. */
  match: "ALL" | "ANY";
  conditions: StorageRuleCondition[];
  targets: string[];
  spread: StorageSpread;
  /** When no target can take the file: carry on with the next rules, or refuse the upload. */
  fallback: "NEXT" | "REFUSE";
}

export interface StorageRoutingV2 {
  spread: StorageSpread;
  /** Principal first. */
  order: string[];
  /** Storages that take no new upload (they still serve reads and deletions). */
  disabled: string[];
  /** Read from top to bottom: the first true rule decides. */
  rules: StorageRuleV2[];
  /** storageId → share of the uploads in PROPORTIONAL (1 when absent). */
  weights: Record<string, number>;
  /** storageId → space it may hold; absent = no limit. */
  capacities: Record<string, number>;
  /** Space of the whole service, every storage together; null = no limit. */
  totalCapacityBytes: number | null;
}

/** What is known of an upload when its storage is chosen. */
export interface StorageRequest { sizeBytes: number; fileName: string; mimeType: string; encrypted: boolean; source: "ACCOUNT" | "GUEST_PASS" | "FILE_REQUEST" }

export async function readStorageConnectors(context: V2Context): Promise<StorageConnectorV2[]> {
  return (await context.repository.getSetting<StorageConnectorV2[]>(STORAGE_CONNECTORS_KEY)) ?? [];
}

export async function readStorageRouting(context: V2Context): Promise<StorageRoutingV2> {
  type Legacy = { mode?: "EQUAL" | "PREFERENCE"; profiles?: Record<string, string>; users?: Record<string, string> };
  const stored = await context.repository.getSetting<Partial<StorageRoutingV2> & Legacy>(STORAGE_ROUTING_KEY);
  // Former per-account and per-profile assignments, in the priority they had, as rules like any other.
  const assigned = (values: Record<string, string> | undefined, field: "ACCOUNT" | "PROFILE", label: string): StorageRuleV2[] => {
    const byStorage = new Map<string, string[]>();
    for (const [id, storageId] of Object.entries(values ?? {})) byStorage.set(storageId, [...(byStorage.get(storageId) ?? []), id]);
    return [...byStorage].map(([storageId, ids]) => ({ id: `${field.toLowerCase()}-${storageId}`, label: `${label} vers ${storageId}`, enabled: true, match: "ALL", conditions: [{ field, values: ids }], targets: [storageId], spread: "ORDER", fallback: "REFUSE" }));
  };
  return {
    spread: stored?.spread ?? (stored?.mode === "EQUAL" ? "LEAST_FILLED" : "ORDER"),
    order: stored?.order?.length ? stored.order : [MAIN_STORAGE_ID],
    disabled: stored?.disabled ?? [],
    rules: stored?.rules ?? [...assigned(stored?.users, "ACCOUNT", t("Comptes")), ...assigned(stored?.profiles, "PROFILE", "Profils")],
    weights: stored?.weights ?? {},
    capacities: stored?.capacities ?? {},
    totalCapacityBytes: stored?.totalCapacityBytes ?? null,
  };
}

/** Names given by the administrator. */
export async function storageLabels(context: V2Context): Promise<Map<string, string>> {
  const main = await context.repository.getSetting<{ label?: string }>("connector:storage:config");
  return new Map([[MAIN_STORAGE_ID, main?.label ?? t("Stockage")], ...(await readStorageConnectors(context)).map((item): [string, string] => [item.id, item.label])]);
}

/** The principal storage: first of the order that is connected. */
export async function primaryStorage(context: V2Context): Promise<ObjectStoragePort> {
  const connected = new Map(connectedStorages(context));
  const id = (await readStorageRouting(context)).order.find((item) => connected.has(item));
  return (id && connected.get(id)) || context.storage;
}

/** Object storage of a record: the record's own connector, or main for older records. */
export function storageFor(context: V2Context, storageId?: string | null): ObjectStoragePort {
  if (!storageId || storageId === MAIN_STORAGE_ID) return context.storage;
  const storage = context.storages?.get(storageId);
  if (!storage)
    throw new V2DomainError("STORAGE_UNAVAILABLE", `Storage ${storageId} is not connected`, 503, { storageId });
  return storage;
}

/** Browsers reach S3 and R2 without the server; files kept on its disk go through it. Unknown counts as not direct. */
export function isDirectStorage(context: V2Context, storageId?: string | null): boolean {
  const storage = !storageId || storageId === MAIN_STORAGE_ID ? context.storage : context.storages?.get(storageId);
  return Boolean(storage) && !(storage instanceof LocalObjectStorage);
}

/** All connected storages, "main" first when it still exists. */
export function connectedStorages(context: V2Context): Array<[string, ObjectStoragePort]> {
  return [...(context.mainStorageRemoved ? [] : [[MAIN_STORAGE_ID, context.storage] as [string, ObjectStoragePort]]), ...[...(context.storages?.entries() ?? [])]];
}

export interface StorageUse { bytes: number; files: number; uploads: number; /** Expected by the uploads in progress. */ reserved: number }

/** Bytes and files held per storage (non-deleted files and live uploads). */
export async function storageUsage(context: V2Context): Promise<Map<string, StorageUse>> {
  const usage = new Map<string, StorageUse>();
  const slot = (id: string) => {
    const existing = usage.get(id);
    if (existing) return existing;
    const created = { bytes: 0, files: 0, uploads: 0, reserved: 0 };
    usage.set(id, created);
    return created;
  };
  for (const record of await context.repository.listRecords<StoredFileV2>(RECORD.file)) {
    // A file still on its way is counted once, by the space its upload has reserved.
    if (record.data.status === "DELETED" || record.data.status === "PENDING") continue;
    const entry = slot(record.data.storageId ?? MAIN_STORAGE_ID);
    entry.bytes += record.data.storedSizeBytes;
    entry.files += 1;
  }
  for (const record of await context.repository.listRecords<UploadSessionV2>(RECORD.upload, {
    status: ["RESERVED", "UPLOADING", "VERIFYING"],
  })) {
    const entry = slot(record.data.storageId ?? MAIN_STORAGE_ID);
    entry.uploads += 1;
    entry.reserved += record.data.expectedStoredSizeBytes;
  }
  return usage;
}

function conditionHolds(condition: StorageRuleCondition, owner: Pick<UserV2, "id" | "accountTypeId" | "email">, request: StorageRequest, usedBytes: (id: string) => number): boolean {
  const values = (condition.values ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean);
  const compare = (value: number) => (condition.compare === "MAX" ? value <= (condition.bytes ?? 0) : value >= (condition.bytes ?? 0));
  const extension = /\.([a-z0-9]{1,12})$/iu.exec(request.fileName)?.[1]?.toLowerCase() ?? "";
  const mime = request.mimeType.toLowerCase();
  const holds = (() => {
    switch (condition.field) {
      case "PROFILE": return values.includes(owner.accountTypeId.toLowerCase());
      case "ACCOUNT": return values.includes(owner.id.toLowerCase());
      case "EMAIL_DOMAIN": { const domain = owner.email?.split("@")[1]?.toLowerCase(); return Boolean(domain && values.some((value) => domain === value || domain.endsWith(`.${value}`))); }
      case "SOURCE": return values.includes(request.source.toLowerCase());
      case "SIZE": return compare(request.sizeBytes);
      // ".pdf", "pdf", "video" or "video/mp4". An encrypted file keeps its name's extension when the sender's browser gives it.
      case "FILE_TYPE": return values.some((value) => value.replace(/^\./u, "") === extension || mime === value || mime.startsWith(`${value}/`));
      case "ENCRYPTED": return request.encrypted;
      case "STORAGE_FILLED": return compare(usedBytes(condition.values?.[0] ?? ""));
    }
  })();
  return condition.not ? !holds : holds;
}

/**
 * Chooses where a new upload goes: the first true rule, else the general distribution. A storage that is paused,
 * unreachable or without room is passed over. Returns the rule as well, so the settings page can explain the choice.
 */
export async function chooseStorage(context: V2Context, owner: Pick<UserV2, "id" | "accountTypeId" | "email">, request: StorageRequest): Promise<{ storageId: string; rule?: StorageRuleV2 }> {
  const routing = await readStorageRouting(context);
  const connected = connectedStorages(context).map(([id]) => id);
  const limited = routing.totalCapacityBytes !== null || Object.keys(routing.capacities).length > 0;
  const measured = limited || routing.spread !== "ORDER" || routing.rules.some((rule) => rule.enabled && (rule.spread !== "ORDER" || rule.conditions.some((item) => item.field === "STORAGE_FILLED")));
  // Reading every file is only worth it when something depends on the space used.
  const usage = measured ? await storageUsage(context) : new Map<string, StorageUse>();
  const used = (id: string) => { const entry = usage.get(id); return entry ? entry.bytes + entry.reserved : 0; };
  if (routing.totalCapacityBytes !== null && [...usage.keys()].reduce((sum, id) => sum + used(id), 0) + request.sizeBytes > routing.totalCapacityBytes)
    throw new V2DomainError("STORAGE_FULL", "The space of the service is used up", 507);

  // A disk fills up with other things than our files: ask it.
  const disks = new Map<string, number>();
  await Promise.all(connectedStorages(context).map(async ([id, storage]) => { if (storage instanceof LocalObjectStorage) disks.set(id, await storage.freeBytes().catch(() => Infinity) - (usage.get(id)?.reserved ?? 0)); }));

  const pick = (ids: string[], spread: StorageSpread): string | undefined => {
    const usable = ids.filter((id) => connected.includes(id) && !routing.disabled.includes(id) && used(id) + request.sizeBytes <= (routing.capacities[id] ?? Infinity) && request.sizeBytes <= (disks.get(id) ?? Infinity));
    if (spread === "ORDER" || usable.length < 2) return usable[0];
    // Proportional: the storage furthest behind its share. Least filled: the same, with equal shares.
    const level = (id: string) => used(id) / (spread === "PROPORTIONAL" ? routing.weights[id] ?? 1 : 1);
    return usable.reduce((best, id) => (level(id) < level(best) ? id : best));
  };

  for (const rule of routing.rules) {
    if (!rule.enabled) continue;
    const test = (condition: StorageRuleCondition) => conditionHolds(condition, owner, request, used);
    if (rule.conditions.length && !(rule.match === "ANY" ? rule.conditions.some(test) : rule.conditions.every(test))) continue;
    const storageId = pick(rule.targets, rule.spread);
    if (storageId) return { storageId, rule };
    if (rule.fallback === "REFUSE") throw new V2DomainError("STORAGE_UNAVAILABLE", "The storage chosen by a rule is not available", 503, { rule: rule.label });
  }
  const ordered = [...routing.order.filter((id) => connected.includes(id)), ...connected.filter((id) => !routing.order.includes(id))];
  const storageId = pick(ordered, routing.spread);
  if (storageId) return { storageId };
  if (ordered.some((id) => !routing.disabled.includes(id))) throw new V2DomainError("STORAGE_FULL", "Every storage is full", 507);
  throw new V2DomainError("STORAGE_UNAVAILABLE", "No storage accepts new uploads", 503);
}

/** Why no new file can be received right now, whatever its size; nothing when one can. Told to people before they choose files. */
export async function storageRefusal(context: V2Context): Promise<"STORAGE_FULL" | "STORAGE_UNAVAILABLE" | undefined> {
  const routing = await readStorageRouting(context);
  const open = connectedStorages(context).filter(([id]) => !routing.disabled.includes(id));
  if (!open.length) return "STORAGE_UNAVAILABLE";
  const usage = routing.totalCapacityBytes !== null || Object.keys(routing.capacities).length ? await storageUsage(context) : new Map<string, StorageUse>();
  const used = (id: string) => { const entry = usage.get(id); return entry ? entry.bytes + entry.reserved : 0; };
  if (routing.totalCapacityBytes !== null && [...usage.keys()].reduce((sum, id) => sum + used(id), 0) >= routing.totalCapacityBytes) return "STORAGE_FULL";
  for (const [id, storage] of open) {
    if (used(id) >= (routing.capacities[id] ?? Infinity)) continue;
    if (!(storage instanceof LocalObjectStorage) || (await storage.freeBytes().catch(() => Infinity)) > 0) return undefined;
  }
  return "STORAGE_FULL";
}

/** Number of files and live uploads still referencing a storage (deletion and endpoint changes are refused then). */
export async function storageReferenceCount(context: V2Context, storageId: string): Promise<number> {
  const usage = (await storageUsage(context)).get(storageId);
  return (usage?.files ?? 0) + (usage?.uploads ?? 0);
}
