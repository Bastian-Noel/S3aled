/**
 * Receiving links meant for chosen people: the link can be e-mailed to them, and reserved to them. A reserved link shows
 * nothing until its visitor proves, with a code, that they hold one of its addresses. The proof is an opaque token valid
 * for a day and checked again at each opening and each new send, so removing an address closes the link to it.
 */
import { askedLanguage, later } from "./language.js";
import { randomInt } from "node:crypto";
import { hashOpaqueToken, randomOpaqueToken, verifyOpaqueToken } from "@s3aled/auth";
import { makeV2Id, V2DomainError, type FileRequestV2, type GuestPassV2, type NotificationJobV2, type UserV2 } from "@s3aled/domain";
import { getEffectiveContext, getSettings, RECORD, type V2Context } from "./core.js";
import { enqueueNotification, mailReady, sendSoon } from "./notifications.js";
import type { FixedWindowRateLimiter } from "./policies.js";

const CODE_TTL_MS = 10 * 60_000;
const ACCESS_TTL_MS = 24 * 3_600_000;
const MAX_CODE_ATTEMPTS = 5;
const CODES_PER_HOUR = 5;
const DAILY_LINK_EMAILS = 100;

type ReservedLink = Pick<FileRequestV2 | GuestPassV2, "id" | "label" | "ownerId" | "recipientEmails" | "restrictToRecipients">;
interface LinkEmails { recipientEmails?: string[] | undefined; restrictToRecipients?: boolean | undefined; emailRecipients?: boolean | undefined }
interface PendingCode { id: string; linkId: string; email: string; codeHash: string; attempts: number; expiresAt: string }
interface GrantedAccess { id: string; linkId: string; email: string; expiresAt: string }

/** Checks what the owner asked for against their rights, and keeps only what the link will use. */
export async function resolveLinkEmails(context: V2Context, user: UserV2, input: LinkEmails): Promise<LinkEmails> {
  const restrict = Boolean(input.restrictToRecipients);
  const email = Boolean(input.emailRecipients);
  if (!restrict && !email) return {};
  const [settings, ctx] = await Promise.all([getSettings(context), getEffectiveContext(context, user)]);
  if (!mailReady(settings)) throw new V2DomainError("LINK_EMAIL_UNAVAILABLE", "No e-mail service is configured", 409);
  if ((restrict && !ctx.sharingPolicy.allowEmailVerification) || (email && !ctx.sharingPolicy.allowLinkEmails))
    throw new V2DomainError("LINK_EMAIL_FORBIDDEN", "This account cannot use e-mail with its links", 403);
  const recipientEmails = [...new Set(input.recipientEmails ?? [])];
  if (!recipientEmails.length) throw new V2DomainError("LINK_RECIPIENTS_REQUIRED", "At least one address is required", 400);
  if (email) await assertDailyLinkEmails(context, user.id, recipientEmails.length);
  return { recipientEmails, restrictToRecipients: restrict, emailRecipients: email };
}

export async function assertDailyLinkEmails(context: V2Context, ownerId: string, count: number): Promise<void> {
  const since = new Date(context.now().getTime() - 86_400_000).toISOString();
  const sent = (await context.repository.listRecords<NotificationJobV2>(RECORD.notification, { ownerId }))
    .filter((record) => (record.data.kind === "LINK_INVITATION" || record.data.kind === "TRANSFER_READY") && record.data.createdAt > since).length;
  if (sent + count > DAILY_LINK_EMAILS) throw new V2DomainError("LINK_EMAIL_LIMIT", "Daily e-mail limit reached", 429);
}

/** E-mails the link to its recipients. Only possible when the token is known: at creation and at renewal. */
export async function emailLink(
  context: V2Context,
  owner: UserV2,
  link: ReservedLink & Pick<FileRequestV2, "expiresAt"> & { message?: string | undefined; emailRecipients?: boolean | undefined },
  kind: "request" | "pass",
  token: string,
): Promise<number> {
  const recipients = link.recipientEmails ?? [];
  if (!link.emailRecipients || !recipients.length || !mailReady(await getSettings(context))) return 0;
  const jobs: string[] = [];
  for (const recipient of recipients) jobs.push(await enqueueNotification(context, {
    kind: "LINK_INVITATION",
    recipient,
    language: askedLanguage(),
    ownerId: owner.id,
    payload: {
      senderName: owner.displayName,
      linkLabel: link.label,
      linkPurpose: kind === "request" ? later("déposer des fichiers") : later("envoyer des fichiers"),
      message: link.message ?? "",
      linkUrl: `${context.config.appOrigin}/${kind === "request" ? "demande" : "invite"}/${encodeURIComponent(token)}`,
      expiresAt: { day: link.expiresAt, timeZone: owner.preferences.timezone },
      accessNote: link.restrictToRecipients ? later("Un code vous sera envoyé à cette adresse pour l’ouvrir.") : "",
    },
  }));
  sendSoon(context, jobs);
  return jobs.length;
}

const isListed = (link: ReservedLink, email: string) => (link.recipientEmails ?? []).includes(email);
const codeId = (link: ReservedLink, email: string) => `lco_${hashOpaqueToken(`${link.id}:${email}`, "link-code")}`;

/** The verified address behind an access token, or undefined when the visitor has yet to prove it. Open links need no proof. */
async function verifiedEmail(context: V2Context, link: ReservedLink, accessToken: string | undefined): Promise<string | undefined> {
  if (!accessToken) return undefined;
  const access = (await context.repository.findByTokenHash<GrantedAccess>(RECORD.linkAccess, hashOpaqueToken(accessToken, context.config.tokenPepper)))?.data;
  if (!access || access.linkId !== link.id || new Date(access.expiresAt).getTime() <= context.now().getTime() || !isListed(link, access.email)) return undefined;
  return access.email;
}

/** What a visitor without proof learns about a reserved link: that it is reserved, nothing else. */
export async function lockedLink(context: V2Context, link: ReservedLink, accessToken: string | undefined) {
  if (!link.restrictToRecipients || (await verifiedEmail(context, link, accessToken))) return undefined;
  return { locked: true as const, codeAvailable: mailReady(await getSettings(context)) };
}

export async function assertLinkAccess(context: V2Context, link: ReservedLink, accessToken: string | undefined): Promise<string | undefined> {
  if (!link.restrictToRecipients) return undefined;
  const email = await verifiedEmail(context, link, accessToken);
  if (!email) throw new V2DomainError("LINK_ACCESS_REQUIRED", "This link is reserved: verify your e-mail address first", 403);
  return email;
}

/** Same answer, same work and same limits whether the address is on the list or not: the list is never revealed. */
export async function requestLinkCode(context: V2Context, limiter: FixedWindowRateLimiter, link: ReservedLink, email: string): Promise<void> {
  if (!link.restrictToRecipients) throw new V2DomainError("LINK_NOT_RESERVED", "This link needs no code", 409);
  if (!mailReady(await getSettings(context))) throw new V2DomainError("LINK_EMAIL_UNAVAILABLE", "No e-mail service is configured", 503);
  const id = codeId(link, email);
  limiter.enforce(`code:${id}`, CODES_PER_HOUR, 3_600_000);
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const now = context.now();
  const pending: PendingCode = { id, linkId: link.id, email, codeHash: hashOpaqueToken(code, context.config.tokenPepper), attempts: 0, expiresAt: new Date(now.getTime() + CODE_TTL_MS).toISOString() };
  await context.repository.putRecord(RECORD.linkAccess, id, pending, { ownerId: link.ownerId, status: "CODE", createdAt: now.toISOString(), updatedAt: now.toISOString() });
  if (isListed(link, email))
    setImmediate(() => void enqueueNotification(context, { kind: "LINK_CODE", recipient: email, ownerId: link.ownerId, payload: { linkLabel: link.label, accessCode: code } })
      .then((job) => sendSoon(context, [job]))
      .catch(() => undefined));
}

export async function verifyLinkCode(context: V2Context, link: ReservedLink, email: string, code: string): Promise<{ accessToken: string; expiresAt: string }> {
  const id = codeId(link, email);
  // The failed attempt must be recorded: refuse only once the transaction has ended.
  const accepted = await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.linkAccess, id);
    const record = await context.repository.getRecord<PendingCode>(RECORD.linkAccess, id);
    const pending = record?.data;
    if (!pending || pending.attempts >= MAX_CODE_ATTEMPTS || new Date(pending.expiresAt).getTime() <= context.now().getTime()) return false;
    if (verifyOpaqueToken(code, pending.codeHash, context.config.tokenPepper) && isListed(link, email)) {
      await context.repository.deleteRecord(RECORD.linkAccess, id);
      return true;
    }
    await context.repository.putRecord(RECORD.linkAccess, id, { ...pending, attempts: pending.attempts + 1 }, record!.index);
    return false;
  });
  if (!accepted) throw new V2DomainError("LINK_CODE_INVALID", "This code is wrong or no longer valid", 403);
  const accessToken = randomOpaqueToken();
  const now = context.now();
  const access: GrantedAccess = { id: makeV2Id("lac"), linkId: link.id, email, expiresAt: new Date(now.getTime() + ACCESS_TTL_MS).toISOString() };
  await context.repository.putRecord(RECORD.linkAccess, access.id, access, {
    ownerId: link.ownerId, tokenHash: hashOpaqueToken(accessToken, context.config.tokenPepper), status: "GRANTED", createdAt: now.toISOString(), updatedAt: now.toISOString(),
  });
  return { accessToken, expiresAt: access.expiresAt };
}
