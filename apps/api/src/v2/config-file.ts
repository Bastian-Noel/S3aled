/**
 * The whole configuration as one YAML file: to keep it, compare it, or carry it to another installation. Accounts, files
 * and links are not in it (that is what backups are for). Secrets are left out unless a password seals them.
 * An import goes through the same routes as the administration, so nothing gets in that a form would refuse.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { dump, JSON_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import { decryptServerSecret } from "@s3aled/auth";
import { V2DomainError, type AccountTypeV2, type AppSettingsV2 } from "@s3aled/domain";
import { t } from "./language.js";
import { getAlertSettings } from "./admin-alerts.js";
import { getSettings, RECORD, writeAudit, type AuthenticatedV2, type V2Context } from "./core.js";
import { listDomains } from "./domains.js";
import { listEmailTemplates } from "./email-templates.js";
import { getLegal } from "./legal.js";
import { listConnectors, secretKey } from "./oidc.js";
import { storedEmailSecrets } from "./smtp-connector.js";
import { readStorageRouting, type StorageConnectorV2 } from "./storage-registry.js";

const FORMAT = 1;
export const CONFIG_SECTIONS = ["identity", "rules", "profiles", "pricing", "email", "storages", "access", "legal", "alerts"] as const;
type Section = (typeof CONFIG_SECTIONS)[number];
type Json = Record<string, unknown>;
type Guard = (request: FastifyRequest, mutate?: boolean) => Promise<AuthenticatedV2>;
interface Storages { connectors(): Promise<StorageConnectorV2[]>; credentials(id: string): Promise<{ accessKeyId: string; secretAccessKey: string } | undefined> }
interface Secrets { email?: Json; storages?: Record<string, Json>; oidc?: Record<string, string> }

/** The part of the settings each section carries, with the route that takes it back. */
const SETTINGS: Partial<Record<Section, Array<[keyof AppSettingsV2, string]>>> = {
  identity: [["branding", "branding"], ["pwa", "pwa"], ["interfacePolicy", "interface"], ["userCustomization", "customization"]],
  rules: [["defaultTransferLimits", "global-limit-ceilings"], ["uploadPolicy", "upload-policy"], ["sharingPolicy", "sharing-policy"], ["security", "security"], ["retention", "retention"], ["operations", "operations"], ["featureFlags", "features"], ["defaultAutomationRules", "default-automations"]],
  pricing: [["creditCatalog", "credits"], ["creditAutomation", "credit-automation"], ["defaultFinancialProfile", "default-financial-profile"]],
};
const without = (value: object, ...keys: string[]): Json => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isRecord) : []);

async function collect(context: V2Context, storages: Storages, sections: readonly Section[]): Promise<Partial<Record<Section, Json>>> {
  const settings = await getSettings(context);
  const result: Partial<Record<Section, Json>> = {};
  for (const section of sections) {
    const parts = SETTINGS[section];
    if (parts) result[section] = Object.fromEntries(parts.map(([key]) => [key, key === "creditCatalog" ? without(settings.creditCatalog, "version", "updatedAt") : settings[key]]));
    else if (section === "profiles") result.profiles = { items: (await context.repository.listRecords<AccountTypeV2>(RECORD.accountType)).map(({ data }) => without(data, "createdAt", "updatedAt")) };
    else if (section === "email") result.email = {
      connection: without(settings.smtp, "passwordConfigured", "oauthConfigured", "customCaConfigured", "clientCertificateConfigured", "secure"),
      // Those never changed are the application's own: they follow its updates.
      templates: (await listEmailTemplates(context)).filter((item) => !item.isDefault).map(({ id, label, description, subject, text, html }) => ({ id, label, description, subject, text, html })),
    };
    else if (section === "storages") result.storages = { items: (await storages.connectors()).map((item) => without(item, "createdAt", "updatedAt")), routing: { ...(await readStorageRouting(context)) } };
    else if (section === "access") result.access = {
      connectors: (await listConnectors(context)).map((data) => without(data, "createdAt", "updatedAt", "lastSuccessAt", "receivedFields", "seenGroups")),
      domains: (await listDomains(context)).map((item) => without(item, "dnsToken", "dnsRecord", "verifiedAt", "checkedAt", "createdAt", "updatedAt", "accounts")),
    };
    else if (section === "legal") {
      const legal = await getLegal(context);
      // The proposed text a page followed is a working note of this installation, not a setting.
      result.legal = { ...without(legal, "updatedAt"), pages: Object.fromEntries(Object.entries(legal.pages).map(([id, page]) => [id, without(page, "model")])) };
    }
    else if (section === "alerts") result.alerts = { ...(await getAlertSettings(context)) };
  }
  return JSON.parse(JSON.stringify(result)) as Partial<Record<Section, Json>>;
}

async function collectSecrets(context: V2Context, storages: Storages, sections: readonly Section[]): Promise<Secrets> {
  const secrets: Secrets = {};
  if (sections.includes("email")) secrets.email = { ...(await storedEmailSecrets(context)) };
  if (sections.includes("storages")) {
    secrets.storages = {};
    for (const item of await storages.connectors()) { const keys = item.kind === "S3" ? await storages.credentials(item.id) : undefined; if (keys) secrets.storages[item.id] = { ...keys }; }
  }
  if (sections.includes("access")) {
    secrets.oidc = {};
    for (const { id } of await listConnectors(context)) {
      const stored = await context.repository.getSetting<{ encrypted: string }>(secretKey(id));
      if (stored?.encrypted) secrets.oidc[id] = decryptServerSecret(stored.encrypted, context.config.sessionSecret);
    }
  }
  return secrets;
}

const keyOf = (password: string, salt: Buffer) => scryptSync(password, salt, 32, { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
function seal(secrets: Secrets, password: string) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyOf(password, salt), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(secrets), "utf8"), cipher.final(), cipher.getAuthTag()]);
  return { method: "scrypt-aes-256-gcm", salt: salt.toString("base64"), iv: iv.toString("base64"), data: data.toString("base64") };
}
function unseal(sealed: unknown, password: string): Secrets {
  try {
    const { salt, iv, data } = z.object({ salt: z.string().max(64), iv: z.string().max(64), data: z.string().max(4_000_000) }).parse(sealed);
    const bytes = Buffer.from(data, "base64");
    const decipher = createDecipheriv("aes-256-gcm", keyOf(password, Buffer.from(salt, "base64")), Buffer.from(iv, "base64"));
    decipher.setAuthTag(bytes.subarray(-16));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]).toString("utf8")) as Secrets;
  } catch { throw new V2DomainError("CONFIG_PASSWORD_INVALID", "This password does not open the secrets of the file", 400); }
}

export function readConfigFile(text: string): { sections: Partial<Record<Section, Json>>; sealed: unknown; exportedAt?: string } {
  let file: unknown;
  // JSON_SCHEMA: no dates nor custom types, only what the settings are made of.
  try { file = load(text, { schema: JSON_SCHEMA }); } catch (error) {
    const mark = (error as { mark?: { line?: number } }).mark;
    throw new V2DomainError("CONFIG_FILE_UNREADABLE", "This file is not valid YAML", 400, typeof mark?.line === "number" ? { line: mark.line + 1 } : {});
  }
  if (!isRecord(file) || file.s3aled !== FORMAT || !isRecord(file.sections)) throw new V2DomainError("CONFIG_FILE_UNKNOWN", "This is not a configuration of this application", 400);
  const sections: Partial<Record<Section, Json>> = {};
  for (const id of CONFIG_SECTIONS) if (isRecord(file.sections[id])) sections[id] = file.sections[id];
  if (!Object.keys(sections).length) throw new V2DomainError("CONFIG_FILE_EMPTY", "This file holds no section to import", 400);
  return { sections, sealed: file.secrets, ...(typeof file.exportedAt === "string" ? { exportedAt: file.exportedAt } : {}) };
}

/** Paths that differ. Items of a list are told apart by their id when they have one. */
function differences(before: unknown, after: unknown, path = ""): string[] {
  if (isRecord(before) && isRecord(after)) return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) => (key in after ? differences(before[key], after[key], path ? `${path}.${key}` : key) : []));
  if (Array.isArray(before) && Array.isArray(after) && [...before, ...after].every((item) => isRecord(item) && typeof item.id === "string")) {
    const named = (items: unknown[]) => Object.fromEntries(items.map((item) => [(item as Json).id as string, item]));
    return differences(named(before), named(after), path);
  }
  return JSON.stringify(before) === JSON.stringify(after) ? [] : [path];
}

interface Step { section: Section; label: string; method: "PUT" | "POST"; url: string; payload: unknown; /** An error that means "already so". */ tolerated?: string }
function steps(section: Section, value: Json, secrets: Secrets): Step[] {
  const put = (label: string, url: string, payload: unknown): Step => ({ section, label, method: "PUT", url, payload });
  const parts = SETTINGS[section];
  if (parts) return parts.filter(([key]) => value[key] !== undefined).map(([key, route]) => put(key, `/v2/admin/settings/${route}`, value[key]));
  const id = (item: Json) => encodeURIComponent(String(item.id ?? ""));
  switch (section) {
    case "profiles": return list(value.items).map((item) => put(String(item.label ?? item.id), `/v2/admin/account-types/${id(item)}`, item));
    case "email": return [
      ...(isRecord(value.connection) ? [put(t("Connexion e-mail"), "/v2/admin/settings/smtp", { ...value.connection, ...secrets.email })] : []),
      ...list(value.templates).map((item) => put(String(item.label ?? item.id), `/v2/admin/email/templates/${id(item)}`, without(item, "id"))),
    ];
    case "storages": return [
      ...list(value.items).map((item) => put(String(item.label ?? item.id), `/v2/admin/storages/${id(item)}`, { ...item, ...secrets.storages?.[String(item.id)] })),
      ...(isRecord(value.routing) ? [put(t("Répartition"), "/v2/admin/storage-routing", value.routing)] : []),
    ];
    case "access": return [
      ...list(value.connectors).map((item) => put(String(item.label ?? item.id), `/v2/admin/oidc/${id(item)}`, { ...without(item, "id"), ...(secrets.oidc?.[String(item.id)] ? { clientSecret: secrets.oidc[String(item.id)] } : {}) })),
      ...list(value.domains).flatMap((item): Step[] => [
        ...(item.id === "*" ? [] : [{ section, label: String(item.id), method: "POST" as const, url: "/v2/admin/domains", payload: { domain: item.id }, tolerated: "DOMAIN_EXISTS" }]),
        put(String(item.id), `/v2/admin/domains/${id(item)}`, item),
      ]),
    ];
    case "legal": return [put(t("Pages légales"), "/v2/admin/legal", value)];
    case "alerts": return [put(t("Alertes"), "/v2/admin/alerts/settings", value)];
    default: return [];
  }
}

export function registerConfigFileRoutes(app: FastifyInstance, context: V2Context, requireSuperAdmin: Guard, storages: Storages): void {
  const sectionsSchema = z.array(z.enum(CONFIG_SECTIONS)).min(1);
  const password = z.string().min(12).max(256);
  app.post("/v2/admin/config/export", async (request) => {
    const { user } = await requireSuperAdmin(request, true);
    const input = z.object({ sections: sectionsSchema, password: password.optional() }).parse(request.body);
    const exportedAt = context.now().toISOString();
    const sections = CONFIG_SECTIONS.filter((id) => input.sections.includes(id));
    const file = {
      s3aled: FORMAT, exportedAt, sections: await collect(context, storages, sections),
      ...(input.password ? { secrets: seal(await collectSecrets(context, storages, sections), input.password) } : {}),
    };
    await writeAudit(context, user.id, "config.export", "settings", undefined, { sections, secrets: Boolean(input.password) });
    return { fileName: `s3aled-${exportedAt.slice(0, 10)}.yaml`, content: `${t("# Configuration de l’application, exportée le {date}.\n# Comptes, fichiers et liens n’y sont pas : ils sont dans les sauvegardes.\n", { date: exportedAt.slice(0, 10) })}${dump(file, { lineWidth: 140, noRefs: true })}` };
  });

  const fileSchema = z.object({ content: z.string().min(1).max(1_900_000), sections: sectionsSchema.optional(), password: z.string().max(256).optional() });
  /** What the import would change, without changing it. */
  app.post("/v2/admin/config/preview", async (request) => {
    await requireSuperAdmin(request, true);
    const file = readConfigFile(fileSchema.parse(request.body).content);
    const ids = CONFIG_SECTIONS.filter((id) => file.sections[id]);
    const current = await collect(context, storages, ids);
    return { exportedAt: file.exportedAt ?? null, hasSecrets: Boolean(file.sealed), sections: ids.map((id) => { const changed = differences(current[id], file.sections[id]); return { id, changes: changed.length, names: changed.slice(0, 40) }; }) };
  });
  app.post("/v2/admin/config/import", async (request) => {
    const { user } = await requireSuperAdmin(request, true);
    const input = fileSchema.parse(request.body);
    const file = readConfigFile(input.content);
    const secrets = file.sealed && input.password ? unseal(file.sealed, input.password) : {};
    const ids = CONFIG_SECTIONS.filter((id) => file.sections[id] && (!input.sections || input.sections.includes(id)));
    const headers = Object.fromEntries(["cookie", "x-csrf-token", "origin"].flatMap((name) => { const value = request.headers[name]; return typeof value === "string" ? [[name, value]] : []; }));
    const problems: Array<{ section: Section; label: string; code: string }> = [];
    let applied = 0;
    for (const step of ids.flatMap((id) => steps(id, file.sections[id]!, secrets))) {
      const answer = await app.inject({ method: step.method, url: step.url, headers, payload: step.payload as object });
      if (answer.statusCode < 300) { applied += 1; continue; }
      const code = ((JSON.parse(answer.body || "{}") as { error?: { code?: string } }).error?.code) ?? "UNKNOWN";
      if (code !== step.tolerated) problems.push({ section: step.section, label: step.label, code });
    }
    await writeAudit(context, user.id, "config.import", "settings", undefined, { sections: ids, applied, problems: problems.length });
    return { applied, problems };
  });
}
