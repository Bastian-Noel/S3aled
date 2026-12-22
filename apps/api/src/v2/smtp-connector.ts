import nodemailer, { type SendMailOptions } from "nodemailer";
import type SMTPPool from "nodemailer/lib/smtp-pool/index.js";
import type SMTPTransport from "nodemailer/lib/smtp-transport/index.js";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { decryptServerSecret } from "@s3aled/auth";
import { V2DomainError, type AppSettingsV2 } from "@s3aled/domain";
import type { V2Context } from "./core.js";
import { t } from "./language.js";
import { environmentPassword } from "./environment.js";
import { jmapTransport, testJmapConnection } from "./jmap-connector.js";

export const SMTP_SECRET_KEY = "connector:smtp:secret";
export const EMAIL_SECRET_KEY = "connector:email:secrets";

export interface EmailConnectorSecrets {
  password?: string;
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  customCa?: string;
  clientCertificate?: string;
  clientPrivateKey?: string;
}

interface StoredEncryptedSecret { encrypted: string; updatedAt: string }
export type MailTransport = { verify(): Promise<true>; sendMail(options: SendMailOptions): Promise<unknown>; close(): void };
let cached: { fingerprint: string; transport: MailTransport } | undefined;

export async function emailConnectorSecrets(context: V2Context): Promise<EmailConnectorSecrets> {
  const password = await environmentPassword(context);
  return password === undefined ? storedEmailSecrets(context) : password ? { password } : {};
}

/** The administration's own secrets, whatever the environment says. */
export async function storedEmailSecrets(context: V2Context): Promise<EmailConnectorSecrets> {
  const stored = await context.repository.getSetting<StoredEncryptedSecret>(EMAIL_SECRET_KEY);
  if (stored?.encrypted) {
    try {
      return JSON.parse(decryptServerSecret(stored.encrypted, context.config.sessionSecret)) as EmailConnectorSecrets;
    } catch {
      throw new V2DomainError("EMAIL_SECRET_INVALID", "The encrypted email connector secret cannot be decoded", 500);
    }
  }
  const legacy = await smtpPassword(context);
  return legacy ? { password: legacy } : {};
}

export async function smtpPassword(context: V2Context): Promise<string | undefined> {
  const stored = await context.repository.getSetting<StoredEncryptedSecret>(SMTP_SECRET_KEY);
  if (stored?.encrypted) return decryptServerSecret(stored.encrypted, context.config.sessionSecret);
  const legacy = await context.repository.getSetting<{ smtp?: { passwordEncrypted?: string } }>("app");
  return legacy?.smtp?.passwordEncrypted ? decryptServerSecret(legacy.smtp.passwordEncrypted, context.config.sessionSecret) : undefined;
}

export async function smtpPasswordConfigured(context: V2Context): Promise<boolean> {
  const secrets = await emailConnectorSecrets(context);
  return Boolean(secrets.password);
}

export async function emailSecretState(context: V2Context) {
  const secrets = await emailConnectorSecrets(context);
  return {
    passwordConfigured: Boolean(secrets.password),
    oauthConfigured: Boolean(secrets.accessToken || (secrets.refreshToken && secrets.clientId && secrets.clientSecret)),
    customCaConfigured: Boolean(secrets.customCa),
    clientCertificateConfigured: Boolean(secrets.clientCertificate && secrets.clientPrivateKey),
  };
}

export async function smtpTransport(context: V2Context, smtp: AppSettingsV2["smtp"]) {
  if (smtp.transport !== "SMTP") {
    throw new V2DomainError("EMAIL_TRANSPORT_UNSUPPORTED", `Transport ${smtp.transport} is not an SMTP transport`, 400);
  }
  const secrets = await emailConnectorSecrets(context);
  const resolved = await resolveSmtpTarget(smtp.host, smtp.allowPrivateNetwork);
  validateAuthentication(smtp, secrets);
  const fingerprint = JSON.stringify([
    smtp, resolved.address, Boolean(secrets.password), Boolean(secrets.accessToken), Boolean(secrets.refreshToken),
    Boolean(secrets.customCa), Boolean(secrets.clientCertificate), Boolean(secrets.clientPrivateKey),
  ]);
  if (cached?.fingerprint === fingerprint) return cached.transport;
  cached?.transport.close();

  const auth = smtp.authType === "NONE" ? undefined
    : smtp.authType === "OAUTH2" ? {
      type: "OAuth2" as const,
      user: smtp.username,
      ...(secrets.accessToken ? { accessToken: secrets.accessToken } : {}),
      ...(secrets.refreshToken ? { refreshToken: secrets.refreshToken } : {}),
      ...(secrets.clientId ? { clientId: secrets.clientId } : {}),
      ...(secrets.clientSecret ? { clientSecret: secrets.clientSecret } : {}),
    }
    : { user: smtp.username, pass: secrets.password ?? "" };

  const common = {
    host: resolved.address,
    port: smtp.port,
    secure: smtp.tlsMode === "IMPLICIT",
    requireTLS: smtp.tlsMode === "STARTTLS" || smtp.requireTls,
    ignoreTLS: false,
    connectionTimeout: smtp.connectionTimeoutMs,
    greetingTimeout: smtp.connectionTimeoutMs,
    socketTimeout: Math.max(smtp.connectionTimeoutMs * 2, 10_000),
    name: smtp.clientHostname || undefined,
    auth,
    authMethod: smtp.authType === "LOGIN" ? "LOGIN" : smtp.authType === "PLAIN" ? "PLAIN" : undefined,
    tls: {
      servername: smtp.host,
      rejectUnauthorized: smtp.rejectUnauthorized,
      ...(secrets.customCa ? { ca: secrets.customCa } : {}),
      ...(secrets.clientCertificate ? { cert: secrets.clientCertificate } : {}),
      ...(secrets.clientPrivateKey ? { key: secrets.clientPrivateKey } : {}),
    },
  };
  const transport: MailTransport = smtp.pool
    ? nodemailer.createTransport({ ...common, pool: true, maxConnections: smtp.maxConnections, maxMessages: smtp.maxMessagesPerConnection } as SMTPPool.Options)
    : nodemailer.createTransport(common as SMTPTransport.Options);
  cached = { fingerprint, transport };
  return transport;
}

export async function emailTransport(context: V2Context, settings: AppSettingsV2["smtp"]): Promise<MailTransport> {
  if (settings.transport === "SMTP") return smtpTransport(context, settings);
  if (settings.transport === "JMAP") return jmapTransport(context, settings);
  throw new V2DomainError("EMAIL_TRANSPORT_UNSUPPORTED", `Transport ${settings.transport} is not implemented`, 400);
}

/** What the mail server answered, in terms an administrator can act on; its own words stay in the details. */
function mailFailure(error: unknown): unknown {
  if (error instanceof V2DomainError || !(error instanceof Error)) return error;
  const { code, responseCode } = error as Error & { code?: string; responseCode?: number };
  const known = code === "EAUTH" ? "EMAIL_AUTH_REFUSED"
    : code === "EENVELOPE" ? "EMAIL_ADDRESS_REFUSED"
      : code === "ETLS" || code === "ESOCKET" && /certificate|tls|ssl/iu.test(error.message) ? "EMAIL_TLS_FAILED"
        : code && ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ENOTFOUND", "ECONNREFUSED"].includes(code) ? "EMAIL_UNREACHABLE" : "EMAIL_REFUSED";
  return new V2DomainError(known, "The mail server refused the request", 422, { response: error.message.slice(0, 300), ...(responseCode ? { responseCode } : {}) });
}
const explained = <T,>(work: Promise<T>): Promise<T> => work.catch((error: unknown) => { throw mailFailure(error); });

export async function testSmtpConnection(context: V2Context, smtp: AppSettingsV2["smtp"]) {
  if (smtp.transport === "JMAP") return testJmapConnection(context, smtp);
  const startedAt = Date.now();
  const resolvedAt = Date.now();
  const target = await explained(resolveSmtpTarget(smtp.host, smtp.allowPrivateNetwork));
  const dnsLatencyMs = Date.now() - resolvedAt;
  const connectionStartedAt = Date.now();
  await explained((await smtpTransport(context, smtp)).verify());
  const connectionLatencyMs = Date.now() - connectionStartedAt;
  return {
    ok: true as const,
    latencyMs: Date.now() - startedAt,
    target: { hostname: smtp.host, address: target.address, family: target.family, port: smtp.port },
    stages: [
      { id: "dns", status: "SUCCESS" as const, latencyMs: dnsLatencyMs },
      { id: "connection", status: "SUCCESS" as const, latencyMs: connectionLatencyMs },
      { id: "tls", status: smtp.tlsMode === "OPPORTUNISTIC" ? "WARNING" as const : "SUCCESS" as const, mode: smtp.tlsMode },
      { id: "authentication", status: smtp.authType === "NONE" ? "SKIPPED" as const : "SUCCESS" as const, method: smtp.authType },
    ],
  };
}

export async function sendSmtpTestMessage(context: V2Context, smtp: AppSettingsV2["smtp"], recipient: string) {
  const startedAt = Date.now();
  const info = await explained((await emailTransport(context, smtp)).sendMail({
    from: { name: smtp.fromName, address: smtp.fromEmail },
    to: recipient,
    ...(smtp.replyTo ? { replyTo: smtp.replyTo } : {}),
    subject: t("{name} — Test de connexion", { name: smtp.fromName || "S3aled" }),
    text: t("La connexion e-mail de S3aled fonctionne correctement."),
    html: `<p>${t("La connexion e-mail de S3aled fonctionne correctement.")}</p>`,
  }));
  const result = info as { messageId?: string; accepted?: string[]; rejected?: string[] };
  return {
    ok: true as const,
    latencyMs: Date.now() - startedAt,
    messageId: result.messageId,
    accepted: result.accepted?.length ?? 0,
    rejected: result.rejected?.length ?? 0,
  };
}

export async function sendSmtpMessage(
  context: V2Context,
  smtp: AppSettingsV2["smtp"],
  message: { recipient: string; subject: string; text: string; html: string },
) {
  return (await emailTransport(context, smtp)).sendMail({
    from: { name: smtp.fromName, address: smtp.fromEmail },
    to: message.recipient,
    ...(smtp.replyTo ? { replyTo: smtp.replyTo } : {}),
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

export function invalidateSmtpTransport() {
  cached?.transport.close();
  cached = undefined;
}

async function resolveSmtpTarget(hostname: string, allowPrivateNetwork: boolean): Promise<{ address: string; family: number }> {
  const host = hostname.trim().replace(/^\[|\]$/gu, "");
  if (!host) throw new V2DomainError("SMTP_HOST_REQUIRED", "SMTP hostname is required", 400);
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true, verbatim: true });
  if (addresses.length === 0) throw new V2DomainError("SMTP_DNS_EMPTY", "SMTP hostname did not resolve", 400);
  for (const address of addresses) {
    if (!allowPrivateNetwork && isForbiddenAddress(address.address)) {
      throw new V2DomainError("SMTP_TARGET_FORBIDDEN", "SMTP target resolves to a private or reserved network", 400, { hostname });
    }
  }
  return addresses[0]!;
}

function validateAuthentication(smtp: AppSettingsV2["smtp"], secrets: EmailConnectorSecrets): void {
  if (smtp.authType === "NONE") return;
  if (!smtp.username) throw new V2DomainError("SMTP_USERNAME_REQUIRED", "SMTP authentication requires a username", 400);
  if ((smtp.authType === "PLAIN" || smtp.authType === "LOGIN") && !secrets.password) {
    throw new V2DomainError("SMTP_SECRET_REQUIRED", "SMTP authentication requires a secret", 400);
  }
  if (smtp.authType === "OAUTH2" && !secrets.accessToken && !(secrets.refreshToken && secrets.clientId && secrets.clientSecret)) {
    throw new V2DomainError("SMTP_OAUTH_REQUIRED", "SMTP OAuth2 requires an access token or refresh credentials", 400);
  }
}

function isForbiddenAddress(address: string): boolean {
  const normalized = address.toLowerCase();
  if (normalized === "::1" || normalized === "::" || normalized.startsWith("fe80:") || normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (normalized.startsWith("::ffff:")) return isForbiddenAddress(normalized.slice(7));
  const parts = normalized.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19));
}
