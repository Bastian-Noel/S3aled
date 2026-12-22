/**
 * What the administration must know without looking for it: requests to answer, storages filling up, failed backups.
 * An alert is about one thing (`subject`): the same thing never makes a second one while it is open. Each administrator
 * has their own read mark. Mail is an option of each kind; the alert stays in the application either way.
 */
import { later, laterCount, mark, say, type Text } from "./language.js";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { AuditEventV2, UploadSessionV2, UserV2 } from "@s3aled/domain";
import { getEffectiveContext, getSettings, RECORD, writeAudit, type V2Context } from "./core.js";
import { environmentAlertRecipients } from "./environment.js";
import { getLegal, sendNotice } from "./legal.js";
import { LocalObjectStorage } from "./local-storage.js";
import { connectedStorages, readStorageRouting, storageLabels, storageUsage } from "./storage-registry.js";

export const ALERT_KINDS = ["LIMIT_REQUEST", "SIGNUP_REQUEST", "REPORT", "PRIVACY_REQUEST", "STORAGE_FILLING", "STORAGE_FULL", "STORAGE_DOWN", "BACKUP_FAILED", "MAIL_FAILED", "ACCOUNT_FULL",
  "ACCOUNT_CREATED", "ACCOUNT_DELETED", "ACCOUNT_EXPIRING", "ADMIN_RIGHTS", "LOGIN_BLOCKED", "TWO_FACTOR_OFF", "SETTINGS_CHANGED", "OIDC_FAILED", "AUTOMATION_FAILED", "UPLOADS_FAILING", "LARGE_FILE", "MAINTENANCE_ON"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
const SECTION: Record<AlertKind, string> = {
  LIMIT_REQUEST: "requests", SIGNUP_REQUEST: "users", REPORT: "reports", PRIVACY_REQUEST: "privacy", STORAGE_FILLING: "storage", STORAGE_FULL: "storage",
  STORAGE_DOWN: "storage", BACKUP_FAILED: "operations", MAIL_FAILED: "smtp", ACCOUNT_FULL: "users",
  ACCOUNT_CREATED: "users", ACCOUNT_DELETED: "users", ACCOUNT_EXPIRING: "users", ADMIN_RIGHTS: "users", LOGIN_BLOCKED: "activity", TWO_FACTOR_OFF: "users", SETTINGS_CHANGED: "activity",
  OIDC_FAILED: "users/oidc", AUTOMATION_FAILED: "account-types", UPLOADS_FAILING: "activity", LARGE_FILE: "activity", MAINTENANCE_ON: "operations",
};
const DEFAULT_MAIL: AlertKind[] = ["LIMIT_REQUEST", "SIGNUP_REQUEST", "REPORT", "PRIVACY_REQUEST", "STORAGE_FILLING", "STORAGE_FULL", "STORAGE_DOWN", "BACKUP_FAILED", "ADMIN_RIGHTS", "LOGIN_BLOCKED", "OIDC_FAILED"];
/** Things that happened, with nothing to repair: put away by hand, or by themselves after a week. */
const EVENTS: readonly AlertKind[] = ["ACCOUNT_CREATED", "ACCOUNT_DELETED", "ADMIN_RIGHTS", "LOGIN_BLOCKED", "TWO_FACTOR_OFF", "SETTINGS_CHANGED", "OIDC_FAILED", "AUTOMATION_FAILED", "LARGE_FILE"];
const KEY = "admin:alerts";
const HOUR = 3_600_000;

const address = z.string().trim().toLowerCase().email().max(254);
const kindSchema = z.object({ enabled: z.boolean(), email: z.boolean(), recipients: z.array(address).max(20) });
export const alertSettingsSchema = z.object({
  emailEnabled: z.boolean(),
  /** Empty: the contact address of the service, or its super administrators. */
  recipients: z.array(address).max(20),
  storagePercent: z.number().int().min(50).max(99),
  accountPercent: z.number().int().min(50).max(100),
  /** Absent from files written before they existed: what is set then stays. */
  expiringDays: z.number().int().min(1).max(90).optional(),
  largeFileBytes: z.number().int().min(1024 ** 2).max(1024 ** 5).optional(),
  /** While a problem lasts, how long before it is mailed again. 0: only once. */
  repeatHours: z.number().int().min(0).max(720),
  /** The person who asked for a higher limit is told of the answer. */
  tellRequester: z.boolean(),
  kinds: z.object(Object.fromEntries(ALERT_KINDS.map((kind) => [kind, kindSchema])) as Record<AlertKind, typeof kindSchema>).partial(),
});
type AlertInput = z.infer<typeof alertSettingsSchema>;
export type AlertSettings = Omit<AlertInput, "kinds" | "expiringDays" | "largeFileBytes"> & { kinds: Record<AlertKind, z.infer<typeof kindSchema>>; expiringDays: number; largeFileBytes: number };
export interface AdminAlertV2 {
  id: string; kind: AlertKind; subject: string; title: Text; message: Text; section: string;
  createdAt: string; updatedAt: string; mailedAt?: string; resolvedAt?: string; readBy: string[];
  /** Who changed the setting: one's own changes are not news. */
  actorId?: string;
}

const defaults = (): AlertSettings => ({
  emailEnabled: true, recipients: [], storagePercent: 85, accountPercent: 95, expiringDays: 14, largeFileBytes: 10 * 1024 ** 3, repeatHours: 24, tellRequester: true,
  kinds: Object.fromEntries(ALERT_KINDS.map((kind) => [kind, { enabled: true, email: DEFAULT_MAIL.includes(kind), recipients: [] }])) as unknown as AlertSettings["kinds"],
});

export async function getAlertSettings(context: V2Context): Promise<AlertSettings> {
  const base = defaults();
  const stored = await context.repository.getSetting<Partial<AlertSettings>>(KEY);
  const fromEnvironment = await environmentAlertRecipients(context);
  return { ...base, ...stored, ...(fromEnvironment ? { recipients: fromEnvironment } : {}), kinds: { ...base.kinds, ...stored?.kinds } };
}

export async function saveAlertSettings(context: V2Context, actorId: string, input: AlertInput): Promise<AlertSettings> {
  const current = await getAlertSettings(context);
  const kinds = { ...current.kinds, ...input.kinds } as AlertSettings["kinds"];
  const stored = await context.repository.getSetting<Partial<AlertSettings>>(KEY);
  const fromEnvironment = await environmentAlertRecipients(context);
  await context.repository.putSetting(KEY, {
    ...input,
    expiringDays: input.expiringDays ?? current.expiringDays, largeFileBytes: input.largeFileBytes ?? current.largeFileBytes,
    ...(fromEnvironment ? { recipients: stored?.recipients ?? [] } : {}),
    // A mail that says mail does not work would never arrive.
    kinds: { ...kinds, MAIL_FAILED: { ...kinds.MAIL_FAILED, email: false } },
  });
  await writeAudit(context, actorId, "alerts.update", "settings", "alerts");
  return getAlertSettings(context);
}

export async function alertRecipients(context: V2Context, settings: AlertSettings, kind?: AlertKind): Promise<string[]> {
  const own = kind ? settings.kinds[kind].recipients : [];
  if (own.length) return own;
  if (settings.recipients.length) return settings.recipients;
  const { contactEmail } = await getLegal(context);
  if (contactEmail) return [contactEmail];
  return (await context.repository.listRecords<UserV2>(RECORD.user)).flatMap(({ data }) => (data.role === "SUPERADMIN" && data.status === "ACTIVE" && data.email ? [data.email] : []));
}

const idOf = (kind: AlertKind, subject: string) => `alr_${createHash("sha256").update(`${kind}:${subject}`).digest("hex").slice(0, 24)}`;
const putAlert = (context: V2Context, alert: AdminAlertV2) => context.repository.putRecord(RECORD.adminAlert, alert.id, alert, { status: alert.resolvedAt ? "RESOLVED" : "OPEN", createdAt: alert.createdAt, updatedAt: alert.updatedAt });

/** Never makes fail the action that raises it. `actorId`: who did it, already aware. */
export async function raiseAlert(context: V2Context, kind: AlertKind, subject: string, title: Text, message: Text, actorId?: string): Promise<void> {
  try {
    const settings = await getAlertSettings(context);
    const rule = settings.kinds[kind];
    if (!rule.enabled) return;
    const id = idOf(kind, subject);
    const now = context.now();
    const known = (await context.repository.getRecord<AdminAlertV2>(RECORD.adminAlert, id))?.data;
    const open = known && !known.resolvedAt ? known : undefined;
    const due = !open?.mailedAt || (settings.repeatHours > 0 && now.getTime() - Date.parse(open.mailedAt) >= settings.repeatHours * HOUR);
    const mail = settings.emailEnabled && rule.email && kind !== "MAIL_FAILED" && due;
    if (open && !mail && JSON.stringify(open.message) === JSON.stringify(message)) return;
    const at = now.toISOString();
    await putAlert(context, {
      id, kind, subject, title, message, section: SECTION[kind], createdAt: open?.createdAt ?? at, updatedAt: at,
      // Reopened, or worth a reminder: unread again. A mere change of figure is not news.
      readBy: open && !(mail && open.mailedAt) && !EVENTS.includes(kind) ? open.readBy : actorId ? [actorId] : [],
      ...(actorId && kind === "SETTINGS_CHANGED" ? { actorId } : {}),
      ...(mail ? { mailedAt: at } : open?.mailedAt ? { mailedAt: open.mailedAt } : {}),
    });
    if (mail) await sendNotice(context, await alertRecipients(context, settings, kind), title, later("{message}\n\n{link}", { message, link: `${context.config.appOrigin}/admin#${SECTION[kind]}` }), "", (await getSettings(context)).defaultPreferences.locale);
  } catch {
    // The action itself is done, and the pages concerned show the same thing.
  }
}

export async function resolveAlert(context: V2Context, kind: AlertKind, subject: string): Promise<void> {
  const known = (await context.repository.getRecord<AdminAlertV2>(RECORD.adminAlert, idOf(kind, subject)))?.data;
  if (!known || known.resolvedAt) return;
  const now = context.now().toISOString();
  await putAlert(context, { ...known, resolvedAt: now, updatedAt: now });
}

/** Puts away an event, once seen. A problem that lasts closes only when it is settled. */
export async function closeAlerts(context: V2Context, ids: string[]): Promise<void> {
  const now = context.now().toISOString();
  for (const alert of await alertsOf(context, "OPEN")) if (ids.includes(alert.id) && EVENTS.includes(alert.kind)) await putAlert(context, { ...alert, resolvedAt: now, updatedAt: now });
}

const SETTINGS_ACTIONS: Record<string, string> = {
  "settings.update": mark("Paramètres modifiés"), "config.import": mark("Configuration importée"), "settings.environment": mark("Valeur du serveur remplacée ou rétablie"), "backup.configure": mark("Sauvegardes configurées"),
  "storage.connector_create": mark("Stockage ajouté"), "storage.connector_update": mark("Stockage modifié"), "storage.connector_delete": mark("Stockage retiré"), "storage.routing_update": mark("Répartition des stockages modifiée"),
  "oidc.connector_save": mark("Connexion d’entreprise modifiée"), "oidc.connector_delete": mark("Connexion d’entreprise retirée"), "domain.create": mark("Domaine ajouté"), "domain.update": mark("Règle de domaine modifiée"), "domain.delete": mark("Domaine retiré"), "security.rescue_account": mark("Compte de secours choisi"),
};
/** The journal already hears of everything that happens: the events worth telling are picked there. */
export async function alertFromAudit(context: V2Context, event: AuditEventV2): Promise<void> {
  try {
    const { action, targetId = "", actorUserId: actor, metadata } = event;
    const person = async (id?: string) => (id ? (await context.repository.getRecord<UserV2>(RECORD.user, id))?.data : undefined);
    const by = async () => { const user = actor && actor !== targetId ? await person(actor) : undefined; return user ? later("Par {displayName}.", { displayName: user.displayName }) : ""; };
    const setting = SETTINGS_ACTIONS[action];
    if (setting) return void (actor && await raiseAlert(context, "SETTINGS_CHANGED", `${action}:${actor}`, later(setting), [(await by()) || later("Par le service."), later("Le détail est dans le journal.")], actor));
    if (action === "user.create") {
      const user = await person(targetId);
      // Accounts made by the installation itself are not news.
      if (!user || (!actor && user.profileSource !== "DOMAIN")) return;
      await raiseAlert(context, "ACCOUNT_CREATED", targetId, later("Nouveau compte : {displayName}", { displayName: user.displayName }), [actor ? later("Créé par l’administration.") : later("Ouvert automatiquement par la règle de son domaine."), actor ? await by() : "", user.email ? later("Adresse : {email}", { email: user.email }) : ""], actor);
      if (user.role !== "USER") await rights(user, actor, await by());
    } else if (action === "user.update" && Array.isArray(metadata.fields) && metadata.fields.includes("role")) {
      const user = await person(targetId);
      if (user && user.role !== "USER" && metadata.previousRole !== user.role) await rights(user, actor, await by());
    } else if (action === "user.delete") {
      await raiseAlert(context, "ACCOUNT_DELETED", targetId, later("Un compte a été supprimé"), [later("Ses données personnelles sont effacées."), await by()], actor);
    } else if (action === "user.two_factor_off") {
      const user = await person(targetId);
      if (user && user.role !== "USER") await raiseAlert(context, "TWO_FACTOR_OFF", targetId, later("Double authentification coupée : {displayName}", { displayName: user.displayName }), [later("Ce compte a des droits d’administration."), await by()], actor);
    } else if (action === "auth.oidc_failed" && metadata.reason === "OIDC_PROVIDER_FAILED") {
      await raiseAlert(context, "OIDC_FAILED", "provider", later("Une connexion d’entreprise a échoué"), later("Le fournisseur n’a pas répondu comme prévu. Testez le connecteur : son secret a peut-être expiré."));
    } else if (action === "profile_automation.failed" && metadata.stopped === true) {
      await raiseAlert(context, "AUTOMATION_FAILED", String(metadata.ruleId ?? targetId), later("Une automatisation s’est arrêtée"), later("Elle a échoué plusieurs fois pour {displayName}. Relancez-la depuis le profil.", { displayName: (await person(targetId))?.displayName ?? later("un compte") }));
    } else if (action === "upload.complete" && typeof metadata.sizeBytes === "number") {
      const { largeFileBytes } = await getAlertSettings(context);
      if (metadata.sizeBytes >= largeFileBytes) await raiseAlert(context, "LARGE_FILE", targetId, later("Gros fichier reçu : {sizeBytes}", { sizeBytes: size(metadata.sizeBytes) }), later("Sur le compte de {displayName}.", { displayName: (await person(actor))?.displayName ?? later("un compte supprimé") }));
    }
  } catch { /* The journal keeps it. */ }
  async function rights(user: UserV2, actor: string | undefined, by: Text) {
    await raiseAlert(context, "ADMIN_RIGHTS", user.id, later("{displayName} peut administrer le service", { displayName: user.displayName }), [user.role === "SUPERADMIN" ? later("Rôle : superadministrateur.") : later("Rôle : administrateur."), by], actor);
  }
}

const newestFirst = (left: AdminAlertV2, right: AdminAlertV2) => right.updatedAt.localeCompare(left.updatedAt);
const alertsOf = async (context: V2Context, status?: string) => (await context.repository.listRecords<AdminAlertV2>(RECORD.adminAlert, status ? { status } : {})).map((record) => record.data).sort(newestFirst);

export async function listAlerts(context: V2Context, userId: string) {
  return (await alertsOf(context)).filter((alert) => alert.actorId !== userId).slice(0, 300).map(({ readBy, actorId: _actor, ...alert }) => ({ ...alert, title: say(alert.title), message: say(alert.message), event: EVENTS.includes(alert.kind), read: Boolean(alert.resolvedAt) || readBy.includes(userId) }));
}

/** For the dot on « Administration »: open and not read by this person. */
export async function attention(context: V2Context, userId: string) {
  const sections: Record<string, number> = {};
  let unread = 0;
  for (const alert of await alertsOf(context, "OPEN")) if (!alert.readBy.includes(userId)) { unread += 1; const page = alert.section.split("/")[0]!; sections[page] = (sections[page] ?? 0) + 1; }
  return { unread, sections };
}

export async function markAlertsRead(context: V2Context, userId: string, input: { ids?: string[] | undefined; section?: string | undefined }): Promise<void> {
  for (const alert of await alertsOf(context, "OPEN")) {
    if (alert.readBy.includes(userId) || (input.ids && !input.ids.includes(alert.id)) || (input.section && alert.section.split("/")[0] !== input.section)) continue;
    await putAlert(context, { ...alert, readBy: [...alert.readBy, userId] });
  }
}

export interface StorageLevel { id: string; kind: "S3" | "LOCAL"; usedBytes: number; files: number; uploads: number; capacityBytes: number | null; freeBytes: number | null; percent: number | null; paused: boolean }
/** How full each storage is: against its own limit, and against the disk that carries it. */
export async function storageLevels(context: V2Context): Promise<{ storages: StorageLevel[]; service: { usedBytes: number; capacityBytes: number | null; percent: number | null } }> {
  const [routing, usage] = await Promise.all([readStorageRouting(context), storageUsage(context)]);
  const percentOf = (used: number, capacity: number | null) => (capacity ? Math.min(100, (used / capacity) * 100) : null);
  const storages = await Promise.all(connectedStorages(context).map(async ([id, storage]): Promise<StorageLevel> => {
    const held = usage.get(id) ?? { bytes: 0, files: 0, uploads: 0, reserved: 0 };
    const limit = routing.capacities[id] ?? null;
    const disk = storage instanceof LocalObjectStorage ? await storage.freeBytes().catch(() => null) : null;
    const room = Math.min(limit === null ? Infinity : Math.max(0, limit - held.bytes), disk ?? Infinity);
    const capacityBytes = room === Infinity ? null : held.bytes + room;
    return { id, kind: storage instanceof LocalObjectStorage ? "LOCAL" : "S3", usedBytes: held.bytes, files: held.files, uploads: held.uploads, capacityBytes, freeBytes: room === Infinity ? null : room, percent: capacityBytes === 0 ? 100 : percentOf(held.bytes, capacityBytes), paused: routing.disabled.includes(id) };
  }));
  const usedBytes = storages.reduce((sum, item) => sum + item.usedBytes, 0);
  return { storages, service: { usedBytes, capacityBytes: routing.totalCapacityBytes, percent: percentOf(usedBytes, routing.totalCapacityBytes) } };
}

const size = (bytes: number) => ({ bytes });

/** Run with the maintenance: levels, reachability, accounts close to their quota. Closes what is back to normal. */
export async function checkService(context: V2Context): Promise<void> {
  const labels = await storageLabels(context);
  const settings = await getAlertSettings(context);
  const { storages, service } = await storageLevels(context);
  const level = async (id: string, name: Text, item: { percent: number | null; usedBytes: number; capacityBytes: number | null }) => {
    const percent = item.percent ?? 0;
    const text = later("{percent} % utilisés : {usedBytes} sur {capacityBytes}.", { percent: Math.floor(percent), usedBytes: size(item.usedBytes), capacityBytes: size(item.capacityBytes ?? 0) });
    if (percent >= 99) await raiseAlert(context, "STORAGE_FULL", id, later("{name} est plein", { name }), [text, later("Les nouveaux envois passent ailleurs s’il reste un autre stockage, sinon ils sont refusés.")]);
    else await resolveAlert(context, "STORAGE_FULL", id);
    if (percent >= settings.storagePercent && percent < 99) await raiseAlert(context, "STORAGE_FILLING", id, later("{name} se remplit", { name }), text);
    else await resolveAlert(context, "STORAGE_FILLING", id);
  };
  await level("service", later("L’espace du service"), service);
  const connected = new Map(connectedStorages(context));
  for (const item of storages) {
    const name = later("« {name} »", { name: labels.get(item.id) ?? item.id });
    await level(item.id, name, item);
    try {
      await connected.get(item.id)!.listObjects({ prefix: "__s3aled_connectivity_probe__" });
      await resolveAlert(context, "STORAGE_DOWN", item.id);
    } catch {
      await raiseAlert(context, "STORAGE_DOWN", item.id, later("{name} ne répond plus", { name }), later("Ses fichiers ne peuvent plus être reçus ni envoyés tant qu’il ne répond pas. Vérifiez ses clés et son adresse."));
    }
  }
  const now = context.now().getTime();
  const users = (await context.repository.listRecords<UserV2>(RECORD.user)).map(({ data }) => data);
  for (const user of users) {
    const left = user.status === "ACTIVE" && user.accountExpiresAt ? Date.parse(user.accountExpiresAt) - now : -1;
    if (left > 0 && left <= settings.expiringDays * 24 * HOUR) await raiseAlert(context, "ACCOUNT_EXPIRING", user.id, later("Le compte de {displayName} expire bientôt", { displayName: user.displayName }), later("Fin le {value}.", { value: { day: user.accountExpiresAt! } }));
    else await resolveAlert(context, "ACCOUNT_EXPIRING", user.id);
  }
  // A few failures are ordinary (a closed laptop): half of a day's uploads is not.
  const recent = (await context.repository.listRecords<UploadSessionV2>(RECORD.upload)).map(({ data }) => data).filter((item) => Date.parse(item.updatedAt) >= now - 24 * HOUR);
  const failed = recent.filter((item) => item.state === "FAILED" || item.state === "EXPIRED").length;
  const done = recent.filter((item) => item.state === "COMPLETED").length;
  if (failed >= 5 && failed >= done) await raiseAlert(context, "UPLOADS_FAILING", "day", later("Beaucoup d’envois échouent"), laterCount(done, "Depuis 24 heures : {failed} interrompus pour {done} terminé. Testez vos stockages. || Depuis 24 heures : {failed} interrompus pour {done} terminés. Testez vos stockages.", { failed, done }));
  else await resolveAlert(context, "UPLOADS_FAILING", "day");
  if (settings.kinds.ACCOUNT_FULL.enabled) for (const user of users) {
    if (user.status !== "ACTIVE" || user.storageUsedBytes <= 0) continue;
    const quota = (await getEffectiveContext(context, user)).storageQuotaBytes;
    const percent = quota > 0 ? (user.storageUsedBytes / quota) * 100 : 0;
    if (percent >= settings.accountPercent) await raiseAlert(context, "ACCOUNT_FULL", user.id, later("{displayName} n’a presque plus de place", { displayName: user.displayName }), later("{value} % de son quota de {quota}.", { value: Math.min(100, Math.floor(percent)), quota: size(quota) }));
    else await resolveAlert(context, "ACCOUNT_FULL", user.id);
  }
  // Closed alerts are only kept as long as the journal.
  const { operations } = await getSettings(context);
  if (operations.maintenanceMode) await raiseAlert(context, "MAINTENANCE_ON", "service", later("Le mode maintenance est activé"), later("Les visiteurs et les comptes ne peuvent pas utiliser le service."));
  else await resolveAlert(context, "MAINTENANCE_ON", "service");
  for (const alert of await alertsOf(context, "OPEN")) if (EVENTS.includes(alert.kind) && Date.parse(alert.updatedAt) < now - 7 * 24 * HOUR) await resolveAlert(context, alert.kind, alert.subject);
  const limit = now - operations.auditRetentionDays * 24 * HOUR;
  for (const alert of await alertsOf(context, "RESOLVED")) if (Date.parse(alert.updatedAt) < limit) await context.repository.deleteRecord(RECORD.adminAlert, alert.id);
}
