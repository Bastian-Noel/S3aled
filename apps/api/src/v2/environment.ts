/**
 * Settings written in the environment (.env, Docker). They win over the administration, which shows them locked,
 * until an administrator chooses to use their own value instead. Nothing read here is ever copied into the database.
 *
 * Two ways to write one: a short name from the list below, or S3ALED__<section>__<setting> for any other setting,
 * e.g. S3ALED__SECURITY__SESSION_TTL_HOURS=12 (case and single underscores do not matter).
 */
import { t } from "./language.js";
import {
  brandingSettingsSchema, creditAutomationSchema, creditCatalogSchema, featureFlagsSchema, financialProfileV2Schema, interfacePolicySchema, operationsSettingsSchema,
  pwaSettingsSchema, retentionSettingsSchema, securitySettingsSchema, sharingPolicySchema, uploadPolicySchema, userCustomizationSchema,
} from "@s3aled/contracts";
import type { ServerConfig } from "@s3aled/config";
import type { AppSettingsV2 } from "@s3aled/domain";
import { V2DomainError } from "@s3aled/domain";
import type { ZodTypeAny } from "zod";
import type { V2Context } from "./core.js";
import { defaultSettings } from "./defaults.js";

const OWN_KEY = "environment:own-values";
/** The mail connector is used or replaced as a whole: a host with somebody else's password never works. */
export const SMTP_LOCK = "smtp";
export const ALERT_RECIPIENTS_LOCK = "alerts.recipients";

const SHORT_NAMES: Record<string, string> = {
  APP_NAME: "branding.appName",
  DEFAULT_THEME: "branding.defaultTheme",
  CURRENCY: "creditCatalog.currency",
  MAINTENANCE_MODE: "operations.maintenanceMode",
  MAINTENANCE_MESSAGE: "operations.maintenanceMessage",
  AUDIT_RETENTION_DAYS: "operations.auditRetentionDays",
  SESSION_TTL_HOURS: "security.sessionTtlHours",
  PWA_ENABLED: "pwa.enabled",
};
const SECTIONS: Record<string, ZodTypeAny> = {
  branding: brandingSettingsSchema, pwa: pwaSettingsSchema, featureFlags: featureFlagsSchema, uploadPolicy: uploadPolicySchema, sharingPolicy: sharingPolicySchema,
  userCustomization: userCustomizationSchema, interfacePolicy: interfacePolicySchema, operations: operationsSettingsSchema, creditCatalog: creditCatalogSchema,
  creditAutomation: creditAutomationSchema, defaultFinancialProfile: financialProfileV2Schema, security: securitySettingsSchema, retention: retentionSettingsSchema,
};

export interface EnvironmentSetting { path: string; variable: string; lock: string; value: unknown; secret?: boolean }
interface Environment { settings: EnvironmentSetting[]; password?: string; alertRecipients: string[]; problems: Array<{ variable: string; reason: "UNKNOWN" | "INVALID" }> }

const read = new WeakMap<ServerConfig, Environment>();
const plain = (value: string) => value.toLowerCase().replaceAll("_", "");
const unquoted = (value: string) => value.trim().replace(/^(["'])([\s\S]*)\1$/u, "$2");
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const at = (source: unknown, path: string) => path.split(".").reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), source);
function put(target: unknown, path: string, value: unknown): void {
  const keys = path.split(".");
  const last = keys.pop()!;
  const parent = keys.reduce<unknown>((current, key) => (isRecord(current) ? current[key] : undefined), target);
  if (isRecord(parent)) parent[last] = value;
}

/** Finds "SECURITY__SESSION_TTL_HOURS" among the real settings. */
function findPath(name: string, defaults: AppSettingsV2): string | undefined {
  const found: string[] = [];
  let current: unknown = defaults;
  for (const part of name.split("__")) {
    if (!isRecord(current)) return undefined;
    const key = Object.keys(current).find((candidate) => plain(candidate) === plain(part));
    if (!key) return undefined;
    found.push(key);
    current = current[key];
  }
  return found.length > 1 ? found.join(".") : undefined;
}

function typed(raw: string, model: unknown): unknown {
  if (typeof model === "boolean") return /^(true|1|yes|on|oui)$/iu.test(raw) ? true : /^(false|0|no|off|non)$/iu.test(raw) ? false : undefined;
  if (typeof model === "number") return raw !== "" && Number.isFinite(Number(raw)) ? Number(raw) : undefined;
  if (typeof model === "string") return raw;
  if (Array.isArray(model) && !raw.startsWith("[")) {
    const items = raw.split(/[,;]/u).map((item) => item.trim()).filter(Boolean);
    return model.length && model.every((item) => typeof item === "number") ? items.map(Number) : items;
  }
  try { return JSON.parse(raw) as unknown; } catch { return raw; }
}

export function readEnvironment(config: ServerConfig): Environment {
  const known = read.get(config);
  if (known) return known;
  const defaults = defaultSettings();
  const result: Environment = { settings: [], alertRecipients: [], problems: [] };
  const raw: Record<string, string | undefined> = Object.fromEntries(Object.entries(config.settingsVariables).map(([name, value]) => [name, unquoted(value)]).filter(([, value]) => value !== ""));

  for (const [variable, text] of Object.entries(raw)) {
    if (/^SMTP_/u.test(variable) || variable === "ALERT_EMAILS") continue;
    const path = SHORT_NAMES[variable] ?? findPath(variable.replace(/^S3ALED__/u, ""), defaults);
    const section = path?.split(".")[0] ?? "";
    if (!path || !SECTIONS[section]) { result.problems.push({ variable, reason: "UNKNOWN" }); continue; }
    const value = typed(text!, at(defaults, path));
    const trial = structuredClone(defaults);
    put(trial, path, value);
    const checked = SECTIONS[section].safeParse(at(trial, section));
    // Read back from the parsed section: the schema may trim or lower-case it.
    if (value === undefined || (!checked.success && checked.error.issues.some((issue) => path.startsWith([section, ...issue.path].join("."))))) { result.problems.push({ variable, reason: "INVALID" }); continue; }
    result.settings.push({ path, variable, lock: path, value: checked.success ? at({ [section]: checked.data }, path) ?? value : value });
  }

  const recipients = (raw.ALERT_EMAILS ?? "").split(/[\s,;]+/u).filter(Boolean).map((item) => item.toLowerCase());
  if (recipients.some((item) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(item))) result.problems.push({ variable: "ALERT_EMAILS", reason: "INVALID" });
  else result.alertRecipients = recipients;

  if (raw.SMTP_HOST) {
    const port = Number(raw.SMTP_PORT ?? 587);
    const tls = (raw.SMTP_TLS ?? (raw.SMTP_SECURE === "true" || port === 465 ? "IMPLICIT" : "STARTTLS")).toUpperCase();
    const sender = raw.SMTP_FROM ?? raw.SMTP_EMAIL ?? raw.SMTP_FROM_EMAIL ?? raw.SMTP_USER ?? "";
    const user = raw.SMTP_USER ?? raw.SMTP_USERNAME ?? "";
    const add = (key: keyof AppSettingsV2["smtp"], value: unknown, ...names: string[]) => result.settings.push({ path: `smtp.${key}`, variable: names.find((name) => raw[name]) ?? "SMTP_HOST", lock: SMTP_LOCK, value });
    if (!Number.isInteger(port) || port < 1 || port > 65_535) result.problems.push({ variable: "SMTP_PORT", reason: "INVALID" });
    else if (!["IMPLICIT", "STARTTLS", "OPPORTUNISTIC"].includes(tls)) result.problems.push({ variable: "SMTP_TLS", reason: "INVALID" });
    else if (!/^[^\s@]+@[^\s@]+$/u.test(sender)) result.problems.push({ variable: "SMTP_FROM", reason: "INVALID" });
    else {
      result.password = raw.SMTP_PASS ?? raw.SMTP_PASSWORD ?? "";
      add("enabled", typed(raw.SMTP_ENABLED ?? "true", true) ?? true, "SMTP_ENABLED");
      add("providerId", "custom-smtp"); add("modeId", "smtp"); add("transport", "SMTP");
      add("host", raw.SMTP_HOST, "SMTP_HOST"); add("port", port, "SMTP_PORT");
      add("tlsMode", tls, "SMTP_TLS", "SMTP_SECURE"); add("secure", tls === "IMPLICIT", "SMTP_TLS", "SMTP_SECURE"); add("requireTls", tls === "STARTTLS", "SMTP_TLS");
      add("allowPrivateNetwork", typed(raw.SMTP_ALLOW_PRIVATE_NETWORK ?? "false", false) ?? false, "SMTP_ALLOW_PRIVATE_NETWORK");
      add("authType", user ? "PLAIN" : "NONE", "SMTP_USER", "SMTP_USERNAME"); add("username", user, "SMTP_USER", "SMTP_USERNAME");
      add("fromEmail", sender, "SMTP_FROM", "SMTP_EMAIL", "SMTP_FROM_EMAIL", "SMTP_USER");
      add("fromName", raw.SMTP_FROM_NAME ?? raw.SMTP_SENDER_NAME ?? "S3aled", "SMTP_FROM_NAME", "SMTP_SENDER_NAME");
      if (raw.SMTP_REPLY_TO) add("replyTo", raw.SMTP_REPLY_TO, "SMTP_REPLY_TO");
      if (result.password) result.settings.push({ path: "smtp.password", variable: raw.SMTP_PASS ? "SMTP_PASS" : "SMTP_PASSWORD", lock: SMTP_LOCK, value: null, secret: true });
    }
  }
  read.set(config, result);
  return result;
}

const ownLocks = async (context: V2Context) => new Set((await context.repository.getSetting<string[]>(OWN_KEY)) ?? []);
/** Whether this lock exists and still decides. */
async function decides(context: V2Context, lock: string, exists: boolean): Promise<boolean> {
  return exists && !(await ownLocks(context)).has(lock);
}

export async function applyEnvironment(context: V2Context, settings: AppSettingsV2): Promise<AppSettingsV2> {
  const environment = readEnvironment(context.config);
  if (!environment.settings.length) return settings;
  const own = await ownLocks(context);
  const active = environment.settings.filter((item) => !own.has(item.lock));
  if (!active.length) return settings;
  const result = structuredClone(settings);
  for (const item of active) if (!item.secret) put(result, item.path, item.value);
  if (active.some((item) => item.lock === SMTP_LOCK)) result.smtp.passwordConfigured = Boolean(environment.password);
  // The two session limits go together, and the environment may only give one: otherwise nothing could be saved any more.
  if (active.some((item) => item.path === "security.sessionTtlHours")) result.security.idleSessionTtlMinutes = Math.min(result.security.idleSessionTtlMinutes, result.security.sessionTtlHours * 60);
  return result;
}

/** What must be written in the database: the values the environment decides stay as they were stored. */
export async function withoutEnvironment(context: V2Context, next: AppSettingsV2, stored: AppSettingsV2 | undefined): Promise<AppSettingsV2> {
  const own = await ownLocks(context);
  const active = readEnvironment(context.config).settings.filter((item) => !own.has(item.lock));
  if (!active.length || !stored) return next;
  const result = structuredClone(next);
  if (active.some((item) => item.lock === SMTP_LOCK)) result.smtp = structuredClone(stored.smtp);
  for (const item of active) if (item.lock !== SMTP_LOCK) put(result, item.path, at(stored, item.path));
  return result;
}

export async function environmentPassword(context: V2Context): Promise<string | undefined> {
  const { password } = readEnvironment(context.config);
  return (await decides(context, SMTP_LOCK, password !== undefined)) ? password : undefined;
}
export async function mailFromEnvironment(context: V2Context): Promise<boolean> {
  return decides(context, SMTP_LOCK, readEnvironment(context.config).password !== undefined);
}
export async function environmentAlertRecipients(context: V2Context): Promise<string[] | undefined> {
  const { alertRecipients } = readEnvironment(context.config);
  return (await decides(context, ALERT_RECIPIENTS_LOCK, alertRecipients.length > 0)) ? alertRecipients : undefined;
}

export async function setOwnValue(context: V2Context, lock: string, own: boolean): Promise<void> {
  const environment = readEnvironment(context.config);
  if (!environment.settings.some((item) => item.lock === lock) && !(lock === ALERT_RECIPIENTS_LOCK && environment.alertRecipients.length))
    throw new V2DomainError("ENVIRONMENT_SETTING_UNKNOWN", "This setting does not come from the environment", 404);
  const locks = await ownLocks(context);
  if (own) locks.add(lock); else locks.delete(lock);
  await context.repository.putSetting(OWN_KEY, [...locks]);
}

/** For the administration: what the server decides. A secret only says that it exists. */
export async function environmentView(context: V2Context) {
  const { config } = context;
  const environment = readEnvironment(config);
  const own = await ownLocks(context);
  const defined = new Set(config.definedVariables);
  const server = (variable: string, label: string, value: string | number | boolean | undefined, secret = false) =>
    ({ variable, label, secret, fromEnvironment: defined.has(variable), value: secret ? null : value === undefined ? null : String(value) });
  return {
    locks: [
      ...environment.settings.map((item) => ({ path: item.path, variable: item.variable, lock: item.lock, secret: item.secret === true, own: own.has(item.lock) })),
      ...(environment.alertRecipients.length ? [{ path: ALERT_RECIPIENTS_LOCK, variable: "ALERT_EMAILS", lock: ALERT_RECIPIENTS_LOCK, secret: false, own: own.has(ALERT_RECIPIENTS_LOCK) }] : []),
    ],
    problems: environment.problems,
    server: [
      server("APP_ORIGIN", t("Adresse de l’application"), config.appOrigin),
      server("API_ORIGIN", t("Adresse de l’API"), config.apiOrigin),
      server("TRUST_PROXY", t("Derrière un proxy"), config.trustProxy),
      server("DATABASE_DRIVER", t("Base de données"), config.databaseDriver),
      config.databaseDriver === "sqlite" ? server("SQLITE_PATH", t("Fichier de la base"), config.sqlitePath) : server("DATABASE_URL", t("Connexion à la base"), undefined, true),
      server("LOCAL_STORAGE_ROOT", t("Dossier du disque du serveur"), config.localStorageRoot),
      ...config.localStorageLocations.map((item) => server("LOCAL_STORAGE_LOCATIONS", `Autre emplacement : ${item.id}`, item.path)),
      server("BACKUP_DIR", t("Dossier des sauvegardes"), config.backupDirectory),
      server("S3_ENDPOINT", t("Stockage S3 de départ"), config.s3Endpoint),
      server("S3_ACCESS_KEY_ID", t("Clé d’accès S3"), undefined, true),
      server("S3_SECRET_ACCESS_KEY", t("Clé secrète S3"), undefined, true),
      server("UPLOAD_MAX_FILE_SIZE_BYTES", t("Taille maximale d’un fichier (octets)"), config.uploadMaxFileSizeBytes),
      server("PRESIGNED_URL_TTL_SECONDS", t("Durée d’une adresse signée (secondes)"), config.presignedUrlTtlSeconds),
      server("SESSION_SECRET", t("Secret des sessions"), undefined, true),
      server("TOKEN_PEPPER", t("Secret des liens"), undefined, true),
    ],
  };
}
