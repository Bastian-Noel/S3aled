import { askedLanguage, inLanguage, intlLocale, later, say, t, type Text } from "./language.js";
import { makeV2Id, type AppSettingsV2, type NotificationJobV2, type UserV2 } from "@s3aled/domain";
import { getEffectiveContext, getSettings, getUser, RECORD, type V2Context } from "./core.js";
import { emailTransport } from "./smtp-connector.js";
import { raiseAlert, resolveAlert } from "./admin-alerts.js";
import { getEmailTemplate, renderEmailTemplate } from "./email-templates.js";

const MAX_ATTEMPTS = 5;
/** Values that open something (links, codes, temporary passwords): dropped once the message is gone, never shown. */
export const SECRET_PAYLOAD_KEY = /(token|secret|url|key|password|code)/i;
const withoutSecrets = (payload: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(payload).filter(([key]) => !SECRET_PAYLOAD_KEY.test(key)));

export const mailReady = (settings: AppSettingsV2): boolean =>
  Boolean(settings.smtp.enabled && settings.smtp.host && settings.smtp.fromEmail);

/** The language the recipient chose in their account, else the one of the page they are on, else the one of the service. */
async function languageOf(context: V2Context, recipient: string): Promise<string> {
  const known = (await context.repository.listRecords<UserV2>(RECORD.user)).find(({ data }) => data.email === recipient && data.status === "ACTIVE");
  return known?.data.preferences.locale ?? askedLanguage() ?? (await getSettings(context)).defaultPreferences.locale;
}

export async function enqueueNotification(
  context: V2Context,
  input: Pick<NotificationJobV2, "kind" | "recipient"> & { payload: Record<string, Text | number | undefined>; ownerId?: string; language?: string | undefined },
): Promise<string> {
  const now = context.now().toISOString();
  const language = input.language ?? (await languageOf(context, input.recipient));
  const payload = inLanguage(language, () => Object.fromEntries(Object.entries(input.payload).map(([key, value]) => [key, typeof value === "object" ? say(value) : value])));
  const job: NotificationJobV2 = { id: makeV2Id("ntf"), kind: input.kind, recipient: input.recipient, language, payload, state: "PENDING", attempts: 0, createdAt: now, updatedAt: now };
  await context.repository.putRecord(RECORD.notification, job.id, job, {
    ...(input.ownerId ? { ownerId: input.ownerId } : {}),
    status: job.state,
    createdAt: now,
    updatedAt: now,
  });
  return job.id;
}

const DOWNLOAD_NOTICE_INTERVAL_MS = 3_600_000;

/**
 * Tells the owner about a deposit or a download, when they asked for it. Never makes the visitor's action fail.
 * A popular link gives one message an hour, carrying the running total, not one per download.
 */
export async function notifyOwner(
  context: V2Context,
  ownerId: string,
  kind: "FILE_RECEIVED" | "DOWNLOAD_COMPLETED",
  payload: Record<string, string | number>,
  /** This share's own choice, before the account's preference; and the guest's proven address for a guest's share. */
  choice: { wanted?: boolean | undefined; recipient?: string | undefined } = {},
): Promise<void> {
  try {
    const [settings, owner] = await Promise.all([getSettings(context), getUser(context, ownerId)]);
    const recipient = choice.recipient ?? owner.email;
    if (!recipient || !mailReady(settings)) return;
    const { userCustomization } = await getEffectiveContext(context, owner);
    const preferences = userCustomization.allowNotificationPreferences ? owner.preferences : settings.defaultPreferences;
    if (!(choice.wanted ?? (kind === "FILE_RECEIVED" ? preferences.notifyOnUpload : preferences.notifyOnDownload))) return;
    if (kind === "DOWNLOAD_COMPLETED") {
      const since = new Date(context.now().getTime() - DOWNLOAD_NOTICE_INTERVAL_MS).toISOString();
      const recent = await context.repository.listRecords<NotificationJobV2>(RECORD.notification, { ownerId });
      if (recent.some(({ data }) => data.kind === kind && data.payload.transferId === payload.transferId && data.createdAt > since)) return;
    }
    await enqueueNotification(context, { kind, recipient, payload, ownerId });
  } catch {
    // The deposit or the download is done: a message that cannot be prepared must not undo it.
  }
}

/** Sends these messages now instead of at the next minute, without making the caller wait (nor learn from the delay). */
export function sendSoon(context: V2Context, jobIds: string[]): void {
  if (jobIds.length) setImmediate(() => void processNotificationQueue(context, jobIds.length, jobIds).catch(() => undefined));
}

export async function processNotificationQueue(context: V2Context, limit = 20, jobIds?: string[]) {
  const settings = await getSettings(context);
  if (!mailReady(settings)) {
    return { processed: 0, sent: 0, failed: 0, configured: false };
  }
  const transport = await emailTransport(context, settings.smtp);
  // Messages given up on stay FAILED: leave them out before applying the limit, or they would block the queue.
  const pending = (
    await context.repository.listRecords<NotificationJobV2>(
      RECORD.notification,
      { status: ["PENDING", "FAILED"], newestFirst: false },
    )
  )
    .filter((record) => record.data.attempts < MAX_ATTEMPTS && (!jobIds || jobIds.includes(record.data.id)))
    .slice(0, limit);
  let sent = 0;
  let failed = 0;
  for (const record of pending) {
    let job: NotificationJobV2 | undefined;
    await context.repository.transaction(async () => {
      await context.repository.lockRecord(RECORD.notification, record.data.id);
      const fresh = (
        await context.repository.getRecord<NotificationJobV2>(
          RECORD.notification,
          record.data.id,
        )
      )?.data;
      if (
        !fresh ||
        !["PENDING", "FAILED"].includes(fresh.state) ||
        fresh.attempts >= MAX_ATTEMPTS
      )
        return;
      const processingStartedAt = context.now().toISOString();
      job = {
        ...fresh,
        state: "PROCESSING",
        processingStartedAt,
        updatedAt: processingStartedAt,
      };
      await context.repository.putRecord(RECORD.notification, job.id, job, {
        ...(record.index.ownerId ? { ownerId: record.index.ownerId } : {}),
        status: "PROCESSING",
        createdAt: job.createdAt,
        updatedAt: processingStartedAt,
      });
    });
    if (!job) continue;
    try {
      const written = job;
      const language = job.language ?? settings.defaultPreferences.locale;
      const message = await inLanguage(language, () => renderNotification(context, written, settings.branding.appName, settings.defaultPreferences.timezone));
      await transport.sendMail({
        from: {
          name: settings.smtp.fromName,
          address: settings.smtp.fromEmail,
        },
        to: job.recipient,
        ...(settings.smtp.replyTo ? { replyTo: settings.smtp.replyTo } : {}),
        subject: message.subject,
        text: message.text,
        // Without a declared language, mail apps guess and offer to translate a short French text.
        html: /<html\b/iu.test(message.html) ? message.html : `<!doctype html><html lang="${language}"><head><meta charset="utf-8"></head><body>${message.html}</body></html>`,
      });
      const updatedAt = context.now().toISOString();
      await context.repository.putRecord(
        RECORD.notification,
        job.id,
        {
          ...job,
          payload: withoutSecrets(job.payload),
          state: "SENT",
          attempts: job.attempts + 1,
          processingStartedAt: undefined,
          updatedAt,
        },
        { ...(record.index.ownerId ? { ownerId: record.index.ownerId } : {}), status: "SENT", createdAt: job.createdAt, updatedAt },
      );
      sent += 1;
      await resolveAlert(context, "MAIL_FAILED", "queue");
    } catch (error) {
      const updatedAt = context.now().toISOString();
      await context.repository.putRecord(
        RECORD.notification,
        job.id,
        {
          ...job,
          ...(job.attempts + 1 >= MAX_ATTEMPTS ? { payload: withoutSecrets(job.payload) } : {}),
          state: "FAILED",
          attempts: job.attempts + 1,
          processingStartedAt: undefined,
          lastError:
            error instanceof Error
              ? error.message.slice(0, 1_000)
              : "Email connector error",
          updatedAt,
        },
        { ...(record.index.ownerId ? { ownerId: record.index.ownerId } : {}), status: "FAILED", createdAt: job.createdAt, updatedAt },
      );
      failed += 1;
      if (job.attempts + 1 >= MAX_ATTEMPTS) await raiseAlert(context, "MAIL_FAILED", "queue", later("Des e-mails ne partent pas"), later("Un message a été abandonné après plusieurs essais. Vérifiez la connexion et testez-la."));
    }
  }
  return { processed: sent + failed, sent, failed, configured: true };
}

async function renderNotification(
  context: V2Context,
  job: NotificationJobV2,
  appName: string,
  timeZone: string,
) {
  if (job.kind === "PROFILE_AUTOMATION" || job.kind === "SERVICE_NOTICE") {
    const name = stringPayload(job.payload.displayName, job.kind === "SERVICE_NOTICE" ? "" : t("utilisateur"));
    const hello = name ? t("Bonjour {name},", { name }) : t("Bonjour,");
    const subject = stringPayload(
      job.payload.subject,
      t("{appName} — Automatisation", { appName }),
    );
    const message = stringPayload(
      job.payload.message,
      t("Une règle de votre profil a été exécutée."),
    );
    return {
      subject,
      text: `${hello}\n\n${message}`,
      html: `<p>${escapeHtml(hello)}</p><p>${escapeHtml(message).replaceAll("\n", "<br>")}</p>`,
    };
  }
  const templateId = (
    {
      ACCOUNT_CREATED: "account-created",
      PASSWORD_RESET: "password-reset",
      TRANSFER_READY: "transfer-ready",
      FILE_RECEIVED: "file-received",
      DOWNLOAD_COMPLETED: "download-completed",
      CREDIT_ALERT: "credit-alert",
      LINK_INVITATION: "link-invitation",
      LINK_CODE: "link-code",
    } as const
  )[job.kind];
  const variables = {
    appName,
    websiteUrl: context.config.appOrigin,
    ...Object.fromEntries(
      Object.entries(job.payload).map(([key, value]) => [
        key,
        key === "expiresAt" && typeof value === "string" && /^\d{4}-\d\d-\d\dT/u.test(value) ? new Date(value).toLocaleString(intlLocale(), { dateStyle: "long", timeStyle: "short", timeZone })
          : typeof value === "string" || typeof value === "number" ? value : "",
      ]),
    ),
  };
  try {
    const rendered = renderEmailTemplate(await getEmailTemplate(context, templateId), variables);
    // The sender of a share may write their own subject.
    return job.kind === "TRANSFER_READY" ? { ...rendered, subject: stringPayload(job.payload.subject, rendered.subject) } : rendered;
  } catch {
    // Keep a safe built-in fallback so a damaged custom template cannot block security mail.
  }
  if (job.kind === "PASSWORD_RESET") {
    const displayName = stringPayload(job.payload.displayName, t("utilisateur"));
    const resetUrl = stringPayload(job.payload.resetUrl, "");
    const expiresAt = stringPayload(job.payload.expiresAt, "");
    return {
      subject: t("{appName} — Réinitialisation du mot de passe", { appName }),
      text: t("Bonjour {displayName},\n\nUtilisez ce lien pour choisir un nouveau mot de passe :\n{resetUrl}\n\nCe lien expire le {expiresAt}.", { displayName, resetUrl, expiresAt }),
      html: t("<p>Bonjour {displayName},</p><p><a href=\"{resetUrl}\">Choisir un nouveau mot de passe</a></p><p>Ce lien expire le {expiresAt}.</p>", { displayName: escapeHtml(displayName), resetUrl: escapeHtml(resetUrl), expiresAt: escapeHtml(expiresAt) }),
    };
  }
  if (job.kind === "LINK_CODE") {
    const code = stringPayload(job.payload.accessCode, "");
    return {
      subject: `${code} — ${appName}`,
      text: t("Votre code : {code}\n\nIl est valable 10 minutes. Si vous n’avez rien demandé, ignorez ce message.", { code }),
      html: t("<p>Votre code : <strong>{code}</strong></p><p>Il est valable 10 minutes. Si vous n’avez rien demandé, ignorez ce message.</p>", { code: escapeHtml(code) }),
    };
  }
  if (job.kind === "TRANSFER_READY") {
    const sender = stringPayload(job.payload.senderName, t("Quelqu’un"));
    const url = stringPayload(job.payload.transferUrl, "");
    const note = stringPayload(job.payload.accessNote, "");
    return {
      subject: stringPayload(job.payload.subject, t("{appName} — {sender} vous envoie des fichiers", { appName, sender })),
      text: t("{sender} vous envoie des fichiers :\n{url}\n\n{note}", { sender, url, note }),
      html: t("<p>{sender} vous envoie des fichiers :</p><p><a href=\"{url}\">Ouvrir le partage</a></p><p>{note}</p>", { sender: escapeHtml(sender), url: escapeHtml(url), note: escapeHtml(note) }),
    };
  }
  if (job.kind === "LINK_INVITATION") {
    const sender = stringPayload(job.payload.senderName, t("Quelqu’un"));
    const url = stringPayload(job.payload.linkUrl, "");
    return {
      subject: t("{appName} — {sender} vous envoie un lien", { appName, sender }),
      text: t("{sender} vous envoie un lien :\n{url}", { sender, url }),
      html: t("<p>{sender} vous envoie un lien :</p><p><a href=\"{url}\">Ouvrir le lien</a></p>", { sender: escapeHtml(sender), url: escapeHtml(url) }),
    };
  }
  if (job.kind === "CREDIT_ALERT") {
    const displayName = stringPayload(job.payload.displayName, t("utilisateur"));
    const threshold = numberPayload(job.payload.threshold, 100);
    const usagePercent = numberPayload(job.payload.usagePercent, threshold);
    return {
      subject: t("{appName} — Alerte de consommation", { appName }),
      text: t("Bonjour {displayName},\n\nVotre utilisation a atteint {usagePercent} % (seuil {threshold} %). Vous pouvez consulter votre consommation ou demander une limite supérieure dans {appName}.", { displayName, usagePercent: usagePercent.toFixed(1), threshold, appName }),
      html: t("<p>Bonjour {displayName},</p><p>Votre utilisation a atteint <strong>{usagePercent} %</strong> (seuil {threshold} %).</p><p>Vous pouvez consulter votre consommation ou demander une limite supérieure dans {appName}.</p>", { displayName: escapeHtml(displayName), usagePercent: usagePercent.toFixed(1), threshold, appName: escapeHtml(appName) }),
    };
  }
  return {
    subject: t("{appName} — Notification", { appName }),
    text: t("Une nouvelle activité est disponible dans {appName}.", { appName }),
    html: t("<p>Une nouvelle activité est disponible dans {appName}.</p>", { appName: escapeHtml(appName) }),
  };
}

function stringPayload(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}
function numberPayload(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      })[character] ?? character,
  );
}
