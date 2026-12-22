import { intlLocale, mark, t } from "./language.js";
import { V2DomainError, type EmailTemplateV2 } from "@s3aled/domain";
import { RECORD, type V2Context } from "./core.js";

const COMMON_VARIABLES = ["appName", "websiteUrl", "currentYear", "currentDate", "currentTime"];
const DEFAULT_TEMPLATES: Array<Omit<EmailTemplateV2, "createdAt" | "updatedAt" | "version">> = [
  template("password-reset", mark("Réinitialisation du mot de passe"), mark("Lien sécurisé de réinitialisation."), mark("{{appName}} — Réinitialisation du mot de passe"), mark("Bonjour {{displayName}},\n\nChoisissez un nouveau mot de passe : {{resetUrl}}\n\nExpiration : {{expiresAt}}"), mark("<p>Bonjour {{displayName}},</p><p><a href=\"{{resetUrl}}\">Choisir un nouveau mot de passe</a></p><p>Expiration : {{expiresAt}}</p>"), ["appName", "displayName", "resetUrl", "expiresAt"]),
  template("account-created", mark("Création de compte"), mark("Identifiant et secret temporaire."), mark("Votre compte {{appName}} est prêt"), mark("Bonjour {{displayName}},\n\nIdentifiant : {{username}}\nSecret temporaire : {{temporaryPassword}}\nConnexion : {{loginUrl}}\n\nVous devrez le remplacer à la première connexion."), mark("<p>Bonjour {{displayName}},</p><p>Votre compte <strong>{{appName}}</strong> est prêt.</p><p>Identifiant : <code>{{username}}</code><br>Secret temporaire : <code>{{temporaryPassword}}</code></p><p><a href=\"{{loginUrl}}\">Se connecter</a></p><p>Vous devrez remplacer ce secret à la première connexion.</p>"), ["appName", "displayName", "username", "temporaryPassword", "loginUrl"]),
  template("password-changed", mark("Mot de passe modifié"), mark("Confirmation de sécurité."), mark("{{appName}} — Mot de passe modifié"), mark("Bonjour {{displayName}},\n\nVotre mot de passe vient d’être modifié. Si vous n’êtes pas à l’origine de cette action, contactez l’administrateur."), mark("<p>Bonjour {{displayName}},</p><p>Votre mot de passe vient d’être modifié.</p><p>Si vous n’êtes pas à l’origine de cette action, contactez l’administrateur.</p>"), ["appName", "displayName"]),
  template("transfer-ready", mark("Partage prêt"), mark("Notification d’envoi."), mark("{{senderName}} vous envoie des fichiers"), mark("Bonjour,\n\n{{senderName}}{{senderContact}} partage avec vous : {{filesSummary}}.\n\n{{message}}\n\nTélécharger les fichiers : {{transferUrl}}\n\nLe lien fonctionne jusqu’au {{expiresAt}}. {{accessNote}}\n\nVous recevez ce message parce que {{senderName}} a indiqué votre adresse dans {{appName}}. Si vous n’attendiez rien, ignorez-le."), mark("<p>Bonjour,</p><p><strong>{{senderName}}</strong>{{senderContact}} partage avec vous : <strong>{{filesSummary}}</strong>.</p><p>{{message}}</p><p>Télécharger les fichiers :<br><a href=\"{{transferUrl}}\">{{transferUrl}}</a></p><p>Le lien fonctionne jusqu’au {{expiresAt}}. {{accessNote}}</p><p style=\"color:#667;font-size:13px\">Vous recevez ce message parce que {{senderName}} a indiqué votre adresse dans {{appName}}. Si vous n’attendiez rien, ignorez-le.</p>"), ["appName", "senderName", "senderContact", "filesSummary", "transferUrl", "expiresAt", mark("message"), "accessNote"]),
  template("file-received", mark("Fichiers reçus"), mark("Dépôt terminé sur une demande."), mark("{{appName}} — Nouveaux fichiers reçus"), mark("{{submitterName}} a déposé {{fileCount}} fichier(s) dans {{requestLabel}}."), mark("<p><strong>{{submitterName}}</strong> a déposé {{fileCount}} fichier(s) dans <strong>{{requestLabel}}</strong>.</p>"), ["appName", "submitterName", "fileCount", "requestLabel"]),
  template("link-invitation", mark("Lien de réception envoyé"), mark("Demande de fichiers ou lien invité envoyé à son destinataire."), mark("{{senderName}} vous invite à {{linkPurpose}}"), mark("Bonjour,\n\n{{senderName}} vous invite à {{linkPurpose}} : {{linkLabel}}\n\n{{message}}\n\nOuvrir le lien : {{linkUrl}}\n\nValable jusqu’au {{expiresAt}}. {{accessNote}}"), mark("<p>Bonjour,</p><p><strong>{{senderName}}</strong> vous invite à {{linkPurpose}} : <strong>{{linkLabel}}</strong></p><p>{{message}}</p><p><a href=\"{{linkUrl}}\">Ouvrir le lien</a></p><p>Valable jusqu’au {{expiresAt}}. {{accessNote}}</p>"), ["appName", "senderName", "linkPurpose", "linkLabel", mark("message"), "linkUrl", "expiresAt", "accessNote"]),
  template("link-code", mark("Code d’accès à un lien"), mark("Code demandé pour ouvrir un lien réservé."), mark("{{accessCode}} : votre code {{appName}}"), mark("Votre code pour ouvrir « {{linkLabel}} » : {{accessCode}}\n\nIl est valable 10 minutes. Si vous n’avez rien demandé, ignorez ce message."), mark("<p>Votre code pour ouvrir <strong>{{linkLabel}}</strong> :</p><p style=\"font-size:28px;letter-spacing:6px\"><strong>{{accessCode}}</strong></p><p>Il est valable 10 minutes. Si vous n’avez rien demandé, ignorez ce message.</p>"), ["appName", "linkLabel", "accessCode"]),
  template("download-completed", mark("Téléchargement terminé"), mark("Notification au propriétaire."), mark("{{appName}} — Partage téléchargé"), mark("Le partage {{transferLabel}} a été téléchargé. Total : {{downloadCount}}."), mark("<p>Le partage <strong>{{transferLabel}}</strong> a été téléchargé.</p><p>Total : {{downloadCount}}.</p>"), ["appName", "transferLabel", "downloadCount"]),
  template("credit-alert", mark("Alerte de crédits"), mark("Seuil de consommation atteint."), mark("{{appName}} — Alerte de consommation"), mark("Bonjour {{displayName}},\n\nVotre utilisation a atteint {{usagePercent}} % (seuil {{threshold}} %)."), mark("<p>Bonjour {{displayName}},</p><p>Votre utilisation a atteint <strong>{{usagePercent}} %</strong> (seuil {{threshold}} %).</p>"), ["appName", "displayName", "usagePercent", "threshold"]),
  template("limit-request", mark("Demande de limite"), mark("Alerte aux administrateurs."), mark("{{appName}} — Demande de limite"), mark("{{displayName}} demande une nouvelle limite pour {{limitKind}} : {{requestedValue}}."), mark("<p><strong>{{displayName}}</strong> demande une nouvelle limite pour {{limitKind}} : {{requestedValue}}.</p>"), ["appName", "displayName", "limitKind", "requestedValue"]),
];

function template(id: string, label: string, description: string, subject: string, text: string, html: string, variables: string[]) {
  return { id, label, description, subject, text, html, variables: [...new Set([...variables, ...COMMON_VARIABLES])], isDefault: true };
}

export async function initializeEmailTemplates(context: V2Context) {
  const now = context.now().toISOString();
  for (const item of DEFAULT_TEMPLATES) {
    const existing = await context.repository.getRecord<EmailTemplateV2>(RECORD.emailTemplate, item.id);
    if (existing) {
      const variables = [...new Set([...existing.data.variables, ...item.variables])];
      // A text nobody changed follows the application; an edited one is never touched.
      const { subject, text, html } = existing.data.isDefault ? item : existing.data;
      if (variables.length !== existing.data.variables.length || text !== existing.data.text || html !== existing.data.html || subject !== existing.data.subject)
        await context.repository.putRecord(RECORD.emailTemplate, item.id, { ...existing.data, subject, text, html, variables }, { status: "ACTIVE", createdAt: existing.data.createdAt, updatedAt: existing.data.updatedAt });
      continue;
    }
    const value: EmailTemplateV2 = { ...item, version: 1, createdAt: now, updatedAt: now };
    await context.repository.putRecord(RECORD.emailTemplate, item.id, value, { status: "ACTIVE", createdAt: now, updatedAt: now });
  }
}

/** A text nobody changed is stored in the source language and read in the one of the reader; an edited one stays as written. */
const inReaderLanguage = (item: EmailTemplateV2): EmailTemplateV2 => ({
  ...item, label: t(item.label), description: t(item.description),
  ...(item.isDefault ? { subject: t(item.subject), text: t(item.text), html: t(item.html) } : {}),
});

export async function listEmailTemplates(context: V2Context) {
  return (await context.repository.listRecords<EmailTemplateV2>(RECORD.emailTemplate, { newestFirst: false })).map((record) => inReaderLanguage(record.data));
}

export async function getEmailTemplate(context: V2Context, id: string) {
  const record = await context.repository.getRecord<EmailTemplateV2>(RECORD.emailTemplate, id);
  if (!record) throw new V2DomainError("EMAIL_TEMPLATE_NOT_FOUND", "Email template not found", 404);
  return inReaderLanguage(record.data);
}

export async function saveEmailTemplate(context: V2Context, id: string, input: Pick<EmailTemplateV2, "label" | "description" | "subject" | "text" | "html">, actorId: string) {
  const current = await getEmailTemplate(context, id);
  validateTemplate(current.variables, input);
  const updated: EmailTemplateV2 = { ...current, ...input, isDefault: false, version: current.version + 1, updatedAt: context.now().toISOString(), updatedBy: actorId };
  await context.repository.putRecord(RECORD.emailTemplate, id, updated, { status: "ACTIVE", createdAt: current.createdAt, updatedAt: updated.updatedAt });
  return updated;
}

export function previewEmailTemplateDraft(
  current: EmailTemplateV2,
  input: Pick<EmailTemplateV2, "label" | "description" | "subject" | "text" | "html">,
) {
  validateTemplate(current.variables, input);
  return { ...current, ...input };
}

export async function restoreEmailTemplate(context: V2Context, id: string, actorId: string) {
  const original = DEFAULT_TEMPLATES.find((item) => item.id === id);
  if (!original) throw new V2DomainError("EMAIL_TEMPLATE_NOT_FOUND", "Default email template not found", 404);
  const current = await getEmailTemplate(context, id);
  const updated: EmailTemplateV2 = { ...original, version: current.version + 1, createdAt: current.createdAt, updatedAt: context.now().toISOString(), updatedBy: actorId };
  await context.repository.putRecord(RECORD.emailTemplate, id, updated, { status: "ACTIVE", createdAt: current.createdAt, updatedAt: updated.updatedAt });
  return inReaderLanguage(updated);
}

export function renderEmailTemplate(templateValue: EmailTemplateV2, variables: Record<string, string | number>) {
  const now = new Date();
  const normalized: Record<string, string> = {
    currentYear: String(now.getUTCFullYear()),
    currentDate: now.toLocaleDateString(intlLocale(), { timeZone: "UTC" }),
    currentTime: now.toLocaleTimeString(intlLocale(), { timeZone: "UTC", hour: "2-digit", minute: "2-digit" }),
    ...Object.fromEntries(Object.entries(variables).map(([key, value]) => [key, String(value)])),
  };
  const render = (value: string, html: boolean) => value.replace(/\{\{([a-zA-Z0-9_]+)\}\}/gu, (_match, key: string) => {
    const replacement = normalized[key] ?? "";
    return html ? escapeHtml(replacement) : replacement;
  });
  return { subject: render(templateValue.subject, false), text: render(templateValue.text, false), html: render(templateValue.html, true) };
}

function validateTemplate(allowedVariables: string[], input: Pick<EmailTemplateV2, "subject" | "text" | "html">) {
  const used = [...`${input.subject}\n${input.text}\n${input.html}`.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/gu)].map((match) => match[1]!);
  const unknown = [...new Set(used.filter((key) => !allowedVariables.includes(key)))];
  if (unknown.length) throw new V2DomainError("EMAIL_TEMPLATE_VARIABLE_UNKNOWN", "Email template contains unknown variables", 400, { unknown });
  if (/<\s*(script|iframe|object|embed|form|base|meta)\b|\son[a-z]+\s*=|javascript\s*:/iu.test(input.html)) {
    throw new V2DomainError("EMAIL_TEMPLATE_HTML_UNSAFE", "Email template contains unsafe HTML", 400);
  }
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/gu, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character] ?? character);
}
