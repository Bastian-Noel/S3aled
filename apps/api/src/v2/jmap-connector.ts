import type { SendMailOptions } from "nodemailer";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { V2DomainError, type AppSettingsV2 } from "@s3aled/domain";
import type { V2Context } from "./core.js";
import { emailConnectorSecrets } from "./smtp-connector.js";

const CORE = "urn:ietf:params:jmap:core";
const MAIL = "urn:ietf:params:jmap:mail";

interface JmapSession {
  apiUrl: string;
  capabilities: Record<string, unknown>;
  primaryAccounts: Record<string, string>;
}

type JmapMethodResponse = [string, Record<string, unknown>, string];
interface JmapResponse { methodResponses: JmapMethodResponse[] }

export async function jmapTransport(context: V2Context, settings: AppSettingsV2["smtp"]) {
  if (settings.transport !== "JMAP") throw new V2DomainError("EMAIL_TRANSPORT_UNSUPPORTED", "The selected connector is not JMAP", 400);
  const auth = await jmapAuthorization(context, settings);
  let cachedSession: JmapSession | undefined;
  const session = async () => cachedSession ??= await discoverJmap(settings, auth);
  return {
    async verify() { await session(); return true as const; },
    async sendMail(options: SendMailOptions) { return submitJmapMessage(settings, auth, await session(), options); },
    close() { cachedSession = undefined; },
  };
}

export async function testJmapConnection(context: V2Context, settings: AppSettingsV2["smtp"]) {
  const startedAt = Date.now();
  const auth = await jmapAuthorization(context, settings);
  const discoveryStartedAt = Date.now();
  const session = await discoverJmap(settings, auth);
  const discoveryLatencyMs = Date.now() - discoveryStartedAt;
  return {
    ok: true as const,
    latencyMs: Date.now() - startedAt,
    target: { hostname: new URL(session.apiUrl).hostname, address: new URL(session.apiUrl).hostname, family: 0, port: new URL(session.apiUrl).port ? Number(new URL(session.apiUrl).port) : 443 },
    stages: [
      { id: "discovery", status: "SUCCESS" as const, latencyMs: discoveryLatencyMs },
      { id: "https", status: "SUCCESS" as const, mode: "TLS" },
      { id: "authentication", status: "SUCCESS" as const, method: settings.authType === "OAUTH2" ? "Bearer" : "Basic" },
      { id: "jmap-mail", status: "SUCCESS" as const, method: "EmailSubmission" },
    ],
  };
}

async function discoverJmap(settings: AppSettingsV2["smtp"], authorization: string): Promise<JmapSession> {
  const input = normalizeJmapUrl(settings.host);
  await assertSafeHttpTarget(input, settings.allowPrivateNetwork);
  const response = await fetch(input, { headers: { authorization, accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(settings.connectionTimeoutMs) });
  if (!response.ok) throw new V2DomainError("JMAP_DISCOVERY_FAILED", `JMAP discovery failed with HTTP ${response.status}`, 400);
  const session = await response.json() as Partial<JmapSession>;
  if (!session.apiUrl || !session.capabilities?.[CORE] || !session.capabilities?.[MAIL] || !session.primaryAccounts?.[MAIL]) {
    throw new V2DomainError("JMAP_SESSION_INVALID", "The server does not expose the required JMAP Mail capabilities", 400);
  }
  const apiUrl = new URL(session.apiUrl, input);
  await assertSafeHttpTarget(apiUrl, settings.allowPrivateNetwork);
  return { apiUrl: apiUrl.toString(), capabilities: session.capabilities, primaryAccounts: session.primaryAccounts };
}

async function submitJmapMessage(settings: AppSettingsV2["smtp"], authorization: string, session: JmapSession, options: SendMailOptions) {
  const accountId = session.primaryAccounts[MAIL]!;
  const from = addressOf(options.from) || settings.fromEmail;
  const recipient = addressOf(options.to);
  if (!from || !recipient) throw new V2DomainError("JMAP_ADDRESS_REQUIRED", "JMAP submission requires one sender and one recipient", 400);

  const metadata = await jmapCall(settings, authorization, session.apiUrl, accountId, [
    ["Identity/get", { accountId }, "identities"],
    ["Mailbox/get", { accountId, properties: ["id", "role"] }, "mailboxes"],
  ]);
  const identities = responseArguments(metadata, "Identity/get", "identities").list as Array<{ id: string; email?: string }> | undefined;
  const mailboxes = responseArguments(metadata, "Mailbox/get", "mailboxes").list as Array<{ id: string; role?: string }> | undefined;
  const identity = identities?.find((item) => item.email?.toLowerCase() === from.toLowerCase()) ?? identities?.[0];
  const drafts = mailboxes?.find((item) => item.role === "drafts");
  if (!identity) throw new V2DomainError("JMAP_IDENTITY_MISSING", "No JMAP sending identity is available for this account", 400);
  if (!drafts) throw new V2DomainError("JMAP_DRAFTS_MISSING", "No JMAP Drafts mailbox is available for this account", 400);

  const text = typeof options.text === "string" ? options.text : "";
  const html = typeof options.html === "string" ? options.html : "";
  const replyTo = addressOf(options.replyTo);
  const email = {
    mailboxIds: { [drafts.id]: true }, keywords: { "$draft": true },
    from: [{ email: from, ...(settings.fromName ? { name: settings.fromName } : {}) }], to: [{ email: recipient }],
    ...(replyTo ? { replyTo: [{ email: replyTo }] } : {}), subject: String(options.subject ?? ""),
    bodyValues: { text: { value: text, charset: "utf-8" }, ...(html ? { html: { value: html, charset: "utf-8" } } : {}) },
    textBody: [{ partId: "text", type: "text/plain" }], ...(html ? { htmlBody: [{ partId: "html", type: "text/html" }] } : {}),
  };
  const result = await jmapCall(settings, authorization, session.apiUrl, accountId, [
    ["Email/set", { accountId, create: { message: email } }, "create-email"],
    ["EmailSubmission/set", { accountId, create: { submission: { emailId: "#message", identityId: identity.id } }, onSuccessDestroyEmail: ["#submission"] }, "submit-email"],
  ]);
  const created = responseArguments(result, "EmailSubmission/set", "submit-email").created as Record<string, { id?: string }> | undefined;
  const submission = created?.submission;
  if (!submission) throw new V2DomainError("JMAP_SUBMISSION_FAILED", "The JMAP server did not accept the email submission", 502);
  return { messageId: submission.id, accepted: [recipient], rejected: [] };
}

async function jmapCall(settings: AppSettingsV2["smtp"], authorization: string, apiUrl: string, accountId: string, methodCalls: unknown[][]): Promise<JmapResponse> {
  const target = new URL(apiUrl);
  await assertSafeHttpTarget(target, settings.allowPrivateNetwork);
  const response = await fetch(target, {
    method: "POST", headers: { authorization, accept: "application/json", "content-type": "application/json" }, redirect: "error",
    body: JSON.stringify({ using: [CORE, MAIL], methodCalls, createdIds: {}, accountId }), signal: AbortSignal.timeout(settings.connectionTimeoutMs),
  });
  if (!response.ok) throw new V2DomainError("JMAP_REQUEST_FAILED", `JMAP request failed with HTTP ${response.status}`, 502);
  const payload = await response.json() as JmapResponse;
  const error = payload.methodResponses?.find(([name]) => name === "error");
  if (error) throw new V2DomainError("JMAP_METHOD_FAILED", String(error[1]?.description ?? error[1]?.type ?? "JMAP method failed"), 502);
  return payload;
}

function responseArguments(response: JmapResponse, method: string, callId: string): Record<string, unknown> {
  const item = response.methodResponses?.find(([name, , id]) => name === method && id === callId);
  if (!item) throw new V2DomainError("JMAP_RESPONSE_INVALID", `Missing ${method} response`, 502);
  const notCreated = item[1].notCreated as Record<string, { description?: string; type?: string }> | undefined;
  if (notCreated && Object.keys(notCreated).length) {
    const first = Object.values(notCreated)[0];
    throw new V2DomainError("JMAP_OBJECT_REJECTED", first?.description ?? first?.type ?? `${method} rejected an object`, 502);
  }
  return item[1];
}

async function jmapAuthorization(context: V2Context, settings: AppSettingsV2["smtp"]): Promise<string> {
  const secrets = await emailConnectorSecrets(context);
  if (settings.authType === "OAUTH2") {
    if (!secrets.accessToken) throw new V2DomainError("JMAP_BEARER_REQUIRED", "JMAP Bearer authentication requires an access token", 400);
    return `Bearer ${secrets.accessToken}`;
  }
  if (!settings.username || !secrets.password) throw new V2DomainError("JMAP_BASIC_REQUIRED", "JMAP Basic authentication requires an account and a secret", 400);
  return `Basic ${Buffer.from(`${settings.username}:${secrets.password}`, "utf8").toString("base64")}`;
}

function normalizeJmapUrl(value: string): URL {
  const raw = value.trim();
  if (!raw) throw new V2DomainError("JMAP_URL_REQUIRED", "A JMAP server URL is required", 400);
  const url = new URL(/^https?:\/\//iu.test(raw) ? raw : `https://${raw}`);
  if (url.pathname === "/" || !url.pathname) url.pathname = "/.well-known/jmap";
  return url;
}

async function assertSafeHttpTarget(url: URL, allowPrivateNetwork: boolean) {
  if (url.protocol !== "https:" && !(allowPrivateNetwork && url.protocol === "http:")) throw new V2DomainError("JMAP_HTTPS_REQUIRED", "JMAP requires HTTPS; HTTP is allowed only for an explicitly permitted private server", 400);
  if (url.username || url.password) throw new V2DomainError("JMAP_URL_CREDENTIALS_FORBIDDEN", "Credentials must not be embedded in the JMAP URL", 400);
  const hostname = url.hostname.replace(/^\[|\]$/gu, "");
  const addresses = isIP(hostname) ? [{ address: hostname }] : await lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length) throw new V2DomainError("JMAP_DNS_EMPTY", "The JMAP hostname did not resolve", 400);
  if (!allowPrivateNetwork && addresses.some(({ address }) => isForbiddenAddress(address))) throw new V2DomainError("JMAP_TARGET_FORBIDDEN", "The JMAP target resolves to a private or reserved network", 400);
}

function addressOf(value: SendMailOptions["from"] | SendMailOptions["to"]): string {
  if (!value) return "";
  if (typeof value === "string") return value.match(/<([^>]+)>/u)?.[1] ?? value.split(",")[0]!.trim();
  if (Array.isArray(value)) return addressOf(value[0]);
  if (typeof value === "object" && "address" in value && typeof value.address === "string") return value.address;
  return "";
}

function isForbiddenAddress(address: string): boolean {
  const normalized = address.toLowerCase();
  if (normalized === "::1" || normalized === "::" || normalized.startsWith("fe80:") || normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (normalized.startsWith("::ffff:")) return isForbiddenAddress(normalized.slice(7));
  const parts = normalized.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19));
}
