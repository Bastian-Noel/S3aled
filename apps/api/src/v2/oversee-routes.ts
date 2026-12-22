/** Routes of what an administrator keeps an eye on: alerts, tracking, and the values decided by the server. */
import { later } from "./language.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { V2DomainError, type FileRequestV2, type GuestPassV2, type NotificationJobV2, type SessionV2, type TransferV2, type UploadSessionV2, type UserV2 } from "@s3aled/domain";
import { alertRecipients, alertSettingsSchema, attention, checkService, closeAlerts, getAlertSettings, listAlerts, markAlertsRead, saveAlertSettings, storageLevels } from "./admin-alerts.js";
import { backupOverview } from "./backups.js";
import { getEffectiveContext, getSettings, RECORD, writeAudit, type AuthenticatedV2, type V2Context } from "./core.js";
import { listSignups } from "./domains.js";
import { environmentView, setOwnValue } from "./environment.js";
import { sendNotice } from "./legal.js";
import { mailReady } from "./notifications.js";
import { invalidateSmtpTransport } from "./smtp-connector.js";
import { buildStatistics, STATISTIC_PERIODS, type StatisticPeriod } from "./statistics.js";
import { storageLabels } from "./storage-registry.js";

const DAY = 86_400_000;
type Guard = (request: FastifyRequest, mutate?: boolean) => Promise<AuthenticatedV2>;

/** One look at what may need a hand today. Figures only: no file name, no content. */
export async function buildTracking(context: V2Context) {
  const now = context.now().getTime();
  const { repository } = context;
  const data = async <T,>(type: string, status?: string[]) => (await repository.listRecords<T>(type, status ? { status } : {})).map((record) => record.data);
  const [levels, labels, settings, jobs, backups, users, transfers, requests, passes, uploads, sessions, signups] = await Promise.all([
    storageLevels(context), storageLabels(context), getSettings(context), data<NotificationJobV2>(RECORD.notification), backupOverview(context), data<UserV2>(RECORD.user),
    data<TransferV2>(RECORD.transfer), data<FileRequestV2>(RECORD.fileRequest), data<GuestPassV2>(RECORD.guestPass), data<UploadSessionV2>(RECORD.upload), data<SessionV2>(RECORD.session, ["ACTIVE"]), listSignups(context),
  ]);
  const within = (value: string | undefined, days: number) => { const time = value ? Date.parse(value) : NaN; return time > now && time <= now + days * DAY; };
  const since = (value: string | undefined, days: number) => (value ? Date.parse(value) >= now - days * DAY : false);
  const active = users.filter((user) => user.status === "ACTIVE");
  const nearFull = (await Promise.all(active.filter((user) => user.storageUsedBytes > 0).map(async (user) => {
    const quota = (await getEffectiveContext(context, user)).storageQuotaBytes;
    return { id: user.id, displayName: user.displayName, usedBytes: user.storageUsedBytes, quotaBytes: quota, percent: quota > 0 ? Math.min(100, (user.storageUsedBytes / quota) * 100) : 0 };
  }))).filter((user) => user.percent >= 70).sort((left, right) => right.percent - left.percent).slice(0, 5);
  const open = transfers.filter((item) => item.status === "ACTIVE");
  return {
    storages: levels.storages.map((item) => ({ ...item, label: labels.get(item.id) ?? item.id })),
    service: levels.service,
    mail: { ready: mailReady(settings), waiting: jobs.filter((job) => job.state === "PENDING" || job.state === "PROCESSING").length, failed: jobs.filter((job) => job.state === "FAILED").length, sentWeek: jobs.filter((job) => job.state === "SENT" && since(job.updatedAt, 7)).length },
    backups: { supported: backups.supported, enabled: backups.enabled, lastSuccessAt: backups.status.lastSuccessAt ?? null, error: backups.status.error ?? null, copies: backups.targets.length, copiesFailed: backups.targets.filter((id) => backups.status.remotes?.[id]?.error).length },
    accounts: { active: active.length, connected: new Set(sessions.filter((item) => Date.parse(item.expiresAt) > now).map((item) => item.userId)).size, newWeek: active.filter((user) => since(user.createdAt, 7)).length, expiringSoon: active.filter((user) => within(user.accountExpiresAt, 14)).length, signups: signups.length, nearFull },
    links: { shares: open.length, sharesEndingToday: open.filter((item) => within(item.expiresAt, 1)).length, requests: requests.filter((item) => item.status === "ACTIVE").length, passes: passes.filter((item) => item.status === "AVAILABLE" || item.status === "CLAIMED").length },
    uploads: { running: uploads.filter((item) => ["RESERVED", "UPLOADING", "VERIFYING"].includes(item.state) && Date.parse(item.expiresAt) > now).length, doneWeek: uploads.filter((item) => item.state === "COMPLETED" && since(item.updatedAt, 7)).length, failedWeek: uploads.filter((item) => ["FAILED", "EXPIRED"].includes(item.state) && since(item.updatedAt, 7)).length },
  };
}

export function registerOverseeRoutes(app: FastifyInstance, context: V2Context, requireSuperAdmin: Guard): void {
  const alerts = async (userId: string) => {
    const settings = await getAlertSettings(context);
    return { items: await listAlerts(context, userId), settings, mailReady: mailReady(await getSettings(context)), defaultRecipients: await alertRecipients(context, { ...settings, recipients: [] }), ...(await attention(context, userId)) };
  };
  app.get("/v2/admin/attention", async (request) => attention(context, (await requireSuperAdmin(request)).user.id));
  app.get("/v2/admin/alerts", async (request) => alerts((await requireSuperAdmin(request)).user.id));
  app.post("/v2/admin/alerts/read", async (request) => {
    const { user } = await requireSuperAdmin(request, true);
    await markAlertsRead(context, user.id, z.object({ ids: z.array(z.string().max(64)).max(300).optional(), section: z.string().max(40).optional() }).parse(request.body ?? {}));
    return alerts(user.id);
  });
  app.post("/v2/admin/alerts/close", async (request) => {
    const { user } = await requireSuperAdmin(request, true);
    await closeAlerts(context, z.object({ ids: z.array(z.string().max(64)).min(1).max(300) }).parse(request.body).ids);
    return alerts(user.id);
  });
  app.put("/v2/admin/alerts/settings", async (request) => {
    const { user } = await requireSuperAdmin(request, true);
    await saveAlertSettings(context, user.id, alertSettingsSchema.parse(request.body));
    return alerts(user.id);
  });
  /** To the people who would receive the alerts, nobody else. */
  app.post("/v2/admin/alerts/test", async (request) => {
    await requireSuperAdmin(request, true);
    if (!mailReady(await getSettings(context))) throw new V2DomainError("EMAIL_CONNECTOR_NOT_CONFIGURED", "The email connector must be enabled first", 409);
    const recipients = await alertRecipients(context, await getAlertSettings(context));
    if (!recipients.length) throw new V2DomainError("ALERT_RECIPIENT_MISSING", "Nobody would receive the alerts", 409);
    await sendNotice(context, recipients, later("Test des alertes"), later("Les alertes du service arrivent bien à cette adresse."));
    return { recipients };
  });
  app.post("/v2/admin/alerts/check", async (request) => {
    const { user } = await requireSuperAdmin(request, true);
    await checkService(context);
    return alerts(user.id);
  });
  app.get("/v2/admin/tracking", async (request) => { await requireSuperAdmin(request); return buildTracking(context); });

  /** `offset`: minutes between the reader's clock and UTC, so that a day is their day. */
  app.get("/v2/admin/statistics", async (request) => {
    await requireSuperAdmin(request);
    const { days, offset } = z.object({
      days: z.coerce.number().refine((value): value is StatisticPeriod => (STATISTIC_PERIODS as readonly number[]).includes(value)).default(30),
      offset: z.coerce.number().int().min(-900).max(900).default(0),
    }).parse(request.query);
    return buildStatistics(context, days as StatisticPeriod, offset);
  });

  app.get("/v2/admin/environment", async (request) => { await requireSuperAdmin(request); return environmentView(context); });
  app.put("/v2/admin/environment/own", async (request) => {
    const { user } = await requireSuperAdmin(request, true);
    const { lock, own } = z.object({ lock: z.string().max(200), own: z.boolean() }).parse(request.body);
    await setOwnValue(context, lock, own);
    invalidateSmtpTransport();
    await writeAudit(context, user.id, "settings.environment", "settings", lock, { own });
    return { ...(await environmentView(context)), settings: await getSettings(context) };
  });
}
