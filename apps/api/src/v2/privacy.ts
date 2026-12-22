/**
 * Rights over personal data: an account downloads its own and asks to be deleted; a person without account proves an
 * address, sees what is kept about it, and asks for its correction or erasure.
 */
import { later, laterCount, t } from "./language.js";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { hashOpaqueToken, verifyOpaqueToken } from "@s3aled/auth";
import { makeV2Id, V2DomainError, type FileRequestSubmissionV2, type FileRequestV2, type GuestPassV2, type NotificationJobV2, type TransferV2, type UserV2 } from "@s3aled/domain";
import { getPublicUser, getSettings, getUser, RECORD, RESCUE_ACCOUNT_KEY, softDeleteUser, writeAudit, type V2Context } from "./core.js";
import { raiseAlert, resolveAlert } from "./admin-alerts.js";
import { getLegal, sendNotice } from "./legal.js";
import { enqueueNotification, mailReady, sendSoon } from "./notifications.js";
import type { ReportV2 } from "./reports.js";

const CODE_TTL_MS = 10 * 60_000;
const MAX_CODE_ATTEMPTS = 5;
export const PRIVACY_KINDS = ["ACCESS", "ERASE", "CORRECT", "OBJECT"] as const;
const email = z.string().trim().toLowerCase().email().max(254);
export const privacyCodeSchema = z.object({ email });
export const privacyRequestSchema = z.object({ email, code: z.string().regex(/^\d{6}$/u), kind: z.enum(PRIVACY_KINDS), message: z.string().trim().max(4_000) });
export const privacyDecisionSchema = z.object({ decision: z.enum(["ACCEPT", "REFUSE", "DONE"]), reply: z.string().trim().max(4_000).optional() });

export interface PrivacyRequestV2 {
  id: string;
  kind: (typeof PRIVACY_KINDS)[number] | "DELETE_ACCOUNT";
  userId?: string;
  email?: string;
  message: string;
  status: "OPEN" | "DONE" | "REFUSED" | "CANCELLED";
  createdAt: string;
  dueAt: string;
  closedAt?: string;
  closedBy?: string;
  reply?: string;
}
interface PendingCode { codeHash: string; attempts: number; expiresAt: string }

const putRequest = (context: V2Context, request: PrivacyRequestV2) =>
  context.repository.putRecord(RECORD.privacyRequest, request.id, request, { ...(request.userId ? { ownerId: request.userId } : {}), status: request.status, createdAt: request.createdAt, updatedAt: request.closedAt ?? request.createdAt });
const newRequest = (context: V2Context, input: Pick<PrivacyRequestV2, "kind" | "message" | "userId" | "email">, answerDays: number): PrivacyRequestV2 => {
  const now = context.now();
  return { id: makeV2Id("prv"), ...input, status: "OPEN", createdAt: now.toISOString(), dueAt: new Date(now.getTime() + answerDays * 86_400_000).toISOString() };
};
const toHandle = (context: V2Context, answerDays: number) => raiseAlert(context, "PRIVACY_REQUEST", "open", later("Une demande sur des données personnelles attend votre réponse"), laterCount(answerDays, "Vous avez {answerDays} jour pour y répondre. || Vous avez {answerDays} jours pour y répondre.", { answerDays }));
const settleAlert = async (context: V2Context) => { if (!(await context.repository.listRecords(RECORD.privacyRequest, { status: "OPEN", limit: 1 })).length) await resolveAlert(context, "PRIVACY_REQUEST", "open"); };

// ─── With an account ─────────────────────────────────────────────────────────

/** Proofs and keys say nothing about the person and would open something. */
const HIDDEN = /hash|token|secret|wrapped|vault|recovery|password|objectkey|twofactor|crypto|url/iu;
function readable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(readable);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !HIDDEN.test(key)).map(([key, item]) => [key, readable(item)]));
}

export async function exportMyData(context: V2Context, user: UserV2) {
  const all = async (type: string) => (await context.repository.listRecords<unknown>(type, { ownerId: user.id })).map((record) => readable(record.data));
  // A guest's share is charged to this account, but its message and files belong to the guest.
  const shares = (await context.repository.listRecords<TransferV2>(RECORD.transfer, { ownerId: user.id }))
    .map(({ data }) => readable(data.guestPassId ? { id: data.id, guestPassId: data.guestPassId, status: data.status, createdAt: data.createdAt, expiresAt: data.expiresAt } : data));
  const files = (await context.repository.listRecords<{ sourceKind?: string }>(RECORD.file, { ownerId: user.id })).filter(({ data }) => data.sourceKind !== "GUEST_PASS").map(({ data }) => readable(data));
  const value = {
    service: (await getSettings(context)).branding.appName,
    exportedAt: context.now().toISOString(),
    note: t("Vos fichiers ne sont pas dans ce document : téléchargez-les depuis « Mes partages » et « Recevoir »."),
    account: readable(await getPublicUser(context, user)),
    companySignIns: await all(RECORD.externalIdentity),
    devices: await all(RECORD.session),
    files,
    shares,
    downloadsOfMyShares: await all(RECORD.download),
    fileRequests: await all(RECORD.fileRequest),
    receivedDeposits: await all(RECORD.submission),
    guestLinks: await all(RECORD.guestPass),
    credits: await all(RECORD.ledger),
    limitRequests: await all(RECORD.limitRequest),
    emails: await all(RECORD.notification),
    activity: await all(RECORD.audit),
    privacyRequests: await all(RECORD.privacyRequest),
  };
  await writeAudit(context, user.id, "user.data_export", "user", user.id);
  return value;
}

export const myRequests = async (context: V2Context, userId: string) =>
  (await context.repository.listRecords<PrivacyRequestV2>(RECORD.privacyRequest, { ownerId: userId })).map(({ data: { closedBy: _by, ...request } }) => request);

export async function askAccountDeletion(context: V2Context, user: UserV2, message: string): Promise<void> {
  if ((await context.repository.getSetting<string>(RESCUE_ACCOUNT_KEY)) === user.id) throw new V2DomainError("RESCUE_ACCOUNT_PROTECTED", "This is the rescue account: choose another one first", 409);
  const { answerDays } = await getLegal(context);
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.user, user.id);
    const open = await context.repository.listRecords<PrivacyRequestV2>(RECORD.privacyRequest, { ownerId: user.id, status: "OPEN" });
    if (open.length) throw new V2DomainError("PRIVACY_REQUEST_OPEN", "A request is already waiting", 409);
    await putRequest(context, newRequest(context, { kind: "DELETE_ACCOUNT", message, userId: user.id }, answerDays));
    await writeAudit(context, user.id, "privacy.request", "user", user.id, { kind: "DELETE_ACCOUNT" });
  });
  await toHandle(context, answerDays);
}

export async function cancelMyRequest(context: V2Context, userId: string, id: string): Promise<void> {
  const request = (await context.repository.getRecord<PrivacyRequestV2>(RECORD.privacyRequest, id))?.data;
  if (!request || request.userId !== userId || request.status !== "OPEN") throw new V2DomainError("PRIVACY_REQUEST_NOT_FOUND", "Request not found", 404);
  await putRequest(context, { ...request, status: "CANCELLED", closedAt: context.now().toISOString() });
  await writeAudit(context, userId, "privacy.cancel", "user", userId);
  await settleAlert(context);
}

// ─── Without account ─────────────────────────────────────────────────────────

const codeId = (address: string) => `prc_${hashOpaqueToken(address, "privacy-code")}`;

/** Same answer for every address: the code proves the mailbox, nothing says yet whether we know it. */
export async function sendPrivacyCode(context: V2Context, address: string): Promise<void> {
  const settings = await getSettings(context);
  if (!(await getLegal(context)).privacyRequestsEnabled || !mailReady(settings)) throw new V2DomainError("PRIVACY_REQUESTS_CLOSED", "Requests cannot be sent from here", 503);
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const now = context.now();
  const pending: PendingCode = { codeHash: hashOpaqueToken(code, context.config.tokenPepper), attempts: 0, expiresAt: new Date(now.getTime() + CODE_TTL_MS).toISOString() };
  await context.repository.putRecord(RECORD.privacyRequest, codeId(address), pending, { status: "CODE", createdAt: now.toISOString(), updatedAt: now.toISOString() });
  sendSoon(context, [await enqueueNotification(context, { kind: "LINK_CODE", recipient: address, payload: { linkLabel: later("votre demande sur vos données"), accessCode: code } })]);
}

export async function sendPrivacyRequest(context: V2Context, input: z.infer<typeof privacyRequestSchema>) {
  const { privacyRequestsEnabled, answerDays } = await getLegal(context);
  if (!privacyRequestsEnabled) throw new V2DomainError("PRIVACY_REQUESTS_CLOSED", "Requests cannot be sent from here", 503);
  const id = codeId(input.email);
  // The failed attempt must be recorded: refuse only once the transaction has ended.
  const proven = await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.privacyRequest, id);
    const record = await context.repository.getRecord<PendingCode>(RECORD.privacyRequest, id);
    if (!record || record.data.attempts >= MAX_CODE_ATTEMPTS || new Date(record.data.expiresAt).getTime() <= context.now().getTime()) return false;
    if (verifyOpaqueToken(input.code, record.data.codeHash, context.config.tokenPepper)) { await context.repository.deleteRecord(RECORD.privacyRequest, id); return true; }
    await context.repository.putRecord(RECORD.privacyRequest, id, { ...record.data, attempts: record.data.attempts + 1 }, record.index);
    return false;
  });
  if (!proven) throw new V2DomainError("PRIVACY_CODE_INVALID", "This code is wrong or no longer valid", 403);
  const found = await findAddress(context, input.email);
  const request = newRequest(context, { kind: input.kind, message: input.message, email: input.email }, answerDays);
  // Asking to see one's data is answered at once, unless something more is written.
  const answered = input.kind === "ACCESS" && !input.message;
  await putRequest(context, answered ? { ...request, status: "DONE", closedAt: request.createdAt } : request);
  await writeAudit(context, "SYSTEM", "privacy.request", "privacy_request", request.id, { kind: input.kind });
  if (!answered) await toHandle(context, answerDays);
  return { answered, dueAt: request.dueAt, hasAccount: found.some((item) => item.kind === "ACCOUNT"), found };
}

interface Found { kind: "ACCOUNT" | "DEPOSIT" | "LINK" | "GUEST_SEND" | "RECEIPT" | "EMAIL" | "SIGNUP" | "REPORT"; date: string; with?: string; about?: string; name?: string }

/** Everything that carries this address, in words the person understands. */
export async function findAddress(context: V2Context, address: string): Promise<Found[]> {
  const { repository } = context;
  const same = (value?: string) => value?.toLowerCase() === address;
  const [users, submissions, requests, passes, transfers, mails, signups, reports] = await Promise.all([
    repository.listRecords<UserV2>(RECORD.user), repository.listRecords<FileRequestSubmissionV2>(RECORD.submission), repository.listRecords<FileRequestV2>(RECORD.fileRequest),
    repository.listRecords<GuestPassV2>(RECORD.guestPass), repository.listRecords<TransferV2>(RECORD.transfer), repository.listRecords<NotificationJobV2>(RECORD.notification),
    repository.listRecords<{ email?: string; createdAt?: string; expiresAt?: string }>(RECORD.signup), repository.listRecords<ReportV2>(RECORD.report),
  ]);
  const name = (id: string) => users.find((user) => user.data.id === id)?.data.displayName ?? t("un compte supprimé");
  const label = new Map(requests.map(({ data }) => [data.id, data.label]));
  return [
    ...users.filter(({ data }) => data.status !== "DELETED" && same(data.email)).map(({ data }): Found => ({ kind: "ACCOUNT", date: data.createdAt })),
    ...submissions.filter(({ data }) => same(data.submitterEmail)).map(({ data }): Found => ({ kind: "DEPOSIT", date: data.createdAt, with: name(data.ownerId), about: label.get(data.requestId) ?? "", ...(data.submitterName ? { name: data.submitterName } : {}) })),
    ...[...requests, ...passes].filter(({ data }) => data.recipientEmails?.some(same)).map(({ data }): Found => ({ kind: "LINK", date: data.createdAt, with: name(data.ownerId), about: data.label })),
    ...passes.filter(({ data }) => same(data.claimedEmail)).map(({ data }): Found => ({ kind: "GUEST_SEND", date: data.updatedAt, with: name(data.ownerId), about: data.label })),
    ...transfers.filter(({ data }) => same(data.guestReceiptEmail)).map(({ data }): Found => ({ kind: "RECEIPT", date: data.createdAt })),
    ...mails.filter(({ data }) => same(data.recipient) && data.payload.accessCode === undefined && data.kind !== "LINK_CODE").map(({ data }): Found => ({ kind: "EMAIL", date: data.createdAt })),
    ...signups.filter(({ data, index }) => same(data.email) && index.status === "PENDING").map(({ data }): Found => ({ kind: "SIGNUP", date: data.createdAt ?? "" })),
    ...reports.filter(({ data }) => same(data.email)).map(({ data }): Found => ({ kind: "REPORT", date: data.createdAt })),
  ];
}

/** Removes the address and the name given with it. The files stay: they belong to the account that received them. */
export async function eraseAddress(context: V2Context, address: string): Promise<number> {
  const { repository } = context;
  const same = (value?: string) => value?.toLowerCase() === address;
  let changed = 0;
  const rewrite = async <T extends object>(type: string, change: (data: T) => T | undefined | "DELETE") => {
    for (const { id } of await repository.listRecords<T>(type)) await repository.transaction(async () => {
      const seen = await repository.getRecord<T>(type, id);
      if (!seen || change(seen.data) === undefined) return;
      await repository.lockRecord(type, id);
      const fresh = await repository.getRecord<T>(type, id);
      const next = fresh && change(fresh.data);
      if (!fresh || next === undefined) return;
      if (next === "DELETE") await repository.deleteRecord(type, id); else await repository.putRecord(type, id, next, fresh.index);
      changed += 1;
    });
  };
  const withoutRecipient = <T extends FileRequestV2 | GuestPassV2>(data: T): T | undefined =>
    data.recipientEmails?.some(same) ? { ...data, recipientEmails: data.recipientEmails.filter((item) => !same(item)) } : undefined;
  await rewrite<FileRequestSubmissionV2>(RECORD.submission, ({ submitterName: _name, submitterEmail, submitterEmailVerified: _verified, ...data }) => (same(submitterEmail) ? data : undefined));
  await rewrite<FileRequestV2>(RECORD.fileRequest, withoutRecipient);
  await rewrite<GuestPassV2>(RECORD.guestPass, (data) => {
    const { claimedEmail, ...rest } = data;
    return same(claimedEmail) ? withoutRecipient(rest) ?? rest : withoutRecipient(data);
  });
  await rewrite<TransferV2>(RECORD.transfer, ({ guestReceiptEmail, ...data }) => (same(guestReceiptEmail) ? { ...data, receipt: false } : undefined));
  await rewrite<NotificationJobV2>(RECORD.notification, (data) => (same(data.recipient) ? "DELETE" : undefined));
  await rewrite<{ email?: string }>(RECORD.linkAccess, (data) => (same(data.email) ? "DELETE" : undefined));
  await rewrite<{ email?: string }>(RECORD.signup, (data) => (same(data.email) ? "DELETE" : undefined));
  await rewrite<ReportV2>(RECORD.report, ({ email: reporter, ...data }) => (same(reporter) ? data : undefined));
  return changed;
}

// ─── Administration ──────────────────────────────────────────────────────────

export async function listPrivacyRequests(context: V2Context) {
  const requests = (await context.repository.listRecords<PrivacyRequestV2>(RECORD.privacyRequest, { status: ["OPEN", "DONE", "REFUSED", "CANCELLED"], limit: 500 })).map((record) => record.data);
  return Promise.all(requests.map(async (request) => {
    const user = request.userId ? (await context.repository.getRecord<UserV2>(RECORD.user, request.userId))?.data : undefined;
    return {
      ...request,
      user: user ? { id: user.id, displayName: user.displayName, username: user.username, status: user.status, files: (await context.repository.listRecords(RECORD.file, { ownerId: user.id, status: "AVAILABLE" })).length } : null,
      found: request.email && request.status === "OPEN" ? await findAddress(context, request.email) : [],
    };
  }));
}

/** ACCEPT does what is asked (deletes the account, erases the address); DONE closes a request handled by hand. */
export async function decidePrivacyRequest(context: V2Context, actorId: string, id: string, input: z.infer<typeof privacyDecisionSchema>): Promise<void> {
  const record = await context.repository.getRecord<PrivacyRequestV2>(RECORD.privacyRequest, id);
  const request = record?.data;
  if (!request || record.index.status !== "OPEN") throw new V2DomainError("PRIVACY_REQUEST_NOT_FOUND", "This request was already handled", 404);
  if (input.decision === "REFUSE" && !input.reply) throw new V2DomainError("PRIVACY_REASON_REQUIRED", "A refusal must say why", 400);
  const user = request.userId ? await getUser(context, request.userId) : undefined;
  const recipient = request.email ?? user?.email;
  const erases = request.kind === "DELETE_ACCOUNT" || request.kind === "ERASE";
  if (input.decision === "ACCEPT") {
    if (request.kind === "DELETE_ACCOUNT") await softDeleteUser(context, actorId, request.userId!);
    else if (request.kind === "ERASE") await eraseAddress(context, request.email!);
    else throw new V2DomainError("PRIVACY_DECISION_INVALID", "Close this request once you have handled it", 409);
  }
  const { email: _email, message: _message, ...proof } = request;
  await putRequest(context, {
    // After an erasure only the proof of the answer remains: what was asked, when, and the decision.
    ...(input.decision === "ACCEPT" && erases ? { ...proof, message: "" } : { ...request, ...(input.reply ? { reply: input.reply } : {}) }),
    status: input.decision === "REFUSE" ? "REFUSED" : "DONE", closedAt: context.now().toISOString(), closedBy: actorId,
  });
  await writeAudit(context, actorId, input.decision === "REFUSE" ? "privacy.refuse" : "privacy.done", "privacy_request", id, { kind: request.kind });
  await settleAlert(context);
  if (!recipient) return;
  const outcome = input.decision === "REFUSE" ? later("Nous ne pouvons pas donner suite à votre demande sur vos données.")
    : input.decision === "ACCEPT" ? (request.kind === "DELETE_ACCOUNT" ? later("Votre compte, vos fichiers et vos liens ont été supprimés, comme vous l’avez demandé.") : later("Votre adresse et votre nom ont été effacés, comme vous l’avez demandé."))
      : later("Votre demande sur vos données a été traitée.");
  await sendNotice(context, [recipient], later("Réponse à votre demande sur vos données"), input.reply ? later("{outcome}\n\n{reply}", { outcome, reply: input.reply }) : outcome);
}
