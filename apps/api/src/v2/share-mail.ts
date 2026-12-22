/**
 * E-mailing a share and asking to be told about its download. Two separate choices, for the owner of a share and for
 * the guest of a link. The key of an encrypted share is never part of the message: the server must not see it.
 */
import { askedLanguage, later, laterCount, type Text } from "./language.js";
import { hashOpaqueToken, randomOpaqueToken, verifyOpaqueToken } from "@s3aled/auth";
import { V2DomainError, type StoredFileV2, type TransferV2, type UserV2 } from "@s3aled/domain";
import { getEffectiveContext, getSettings, getUser, RECORD, type V2Context } from "./core.js";
import { assertDailyLinkEmails } from "./link-access.js";
import { enqueueNotification, mailReady, sendSoon } from "./notifications.js";

export interface ShareMail { token: string; emails: string[]; subject?: string | undefined }

/** Both choices need a mail service and the right of the account whose share it is. */
export async function assertShareMail(context: V2Context, owner: UserV2): Promise<void> {
  const [settings, ctx] = await Promise.all([getSettings(context), getEffectiveContext(context, owner)]);
  if (!mailReady(settings)) throw new V2DomainError("LINK_EMAIL_UNAVAILABLE", "No e-mail service is configured", 409);
  if (!ctx.sharingPolicy.allowLinkEmails) throw new V2DomainError("LINK_EMAIL_FORBIDDEN", "This account cannot use e-mail with its links", 403);
}

export async function assertReceipt(context: V2Context, owner: UserV2): Promise<void> {
  await assertShareMail(context, owner);
  if (!owner.email) throw new V2DomainError("RECEIPT_EMAIL_REQUIRED", "This account has no e-mail address", 409);
}

/** What the guest keeps to e-mail or follow their own share after sending it. */
export function guestMailAccess(context: V2Context) {
  const mailToken = randomOpaqueToken();
  return { mailToken, guestMailTokenHash: hashOpaqueToken(mailToken, context.config.tokenPepper) };
}

async function activeTransfer(context: V2Context, id: string, allowed: (transfer: TransferV2) => boolean): Promise<TransferV2> {
  const transfer = (await context.repository.getRecord<TransferV2>(RECORD.transfer, id))?.data;
  if (!transfer || !allowed(transfer)) throw new V2DomainError("TRANSFER_NOT_FOUND", "Transfer not found", 404);
  if (transfer.blockedAt) throw new V2DomainError("LINK_BLOCKED", "This link was blocked by the administration", 410);
  if (transfer.status !== "ACTIVE" || new Date(transfer.expiresAt).getTime() <= context.now().getTime())
    throw new V2DomainError("TRANSFER_EXPIRED", "Transfer expired", 410);
  return transfer;
}
export const ownShare = (context: V2Context, user: UserV2, id: string) =>
  activeTransfer(context, id, (transfer) => transfer.ownerId === user.id && !transfer.guestPassId);
export const guestShare = (context: V2Context, id: string, mailToken: string) =>
  activeTransfer(context, id, (transfer) => Boolean(transfer.guestMailTokenHash && verifyOpaqueToken(mailToken, transfer.guestMailTokenHash, context.config.tokenPepper)));

/** Names and size of what is waiting; an encrypted share only says how many files. */
function describeFiles(files: StoredFileV2[], encrypted: boolean): Text {
  const total = { bytes: files.reduce((sum, file) => sum + file.sourceSizeBytes, 0) };
  if (encrypted || !files.length) return laterCount(files.length, "{count} fichier, {total} || {count} fichiers, {total}", { count: files.length, total });
  const names = files.slice(0, 3).map((file) => file.name).join(", ");
  const others = files.length - 3;
  return others > 0 ? laterCount(others, "{names} et {count} autre ({total}) || {names} et {count} autres ({total})", { names, count: others, total }) : later("{names} ({total})", { names, total });
}

/** One message per address, so nobody sees the others. */
export async function emailShare(context: V2Context, transferId: string, input: ShareMail): Promise<{ sent: number }> {
  const emails = [...new Set(input.emails)];
  const jobs = await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.transfer, transferId);
    const record = (await context.repository.getRecord<TransferV2>(RECORD.transfer, transferId))!;
    const transfer = record.data;
    // Only the hash is stored: the caller proves the link by giving it.
    if (transfer.tokenHash !== hashOpaqueToken(input.token, context.config.tokenPepper)) throw new V2DomainError("TRANSFER_NOT_FOUND", "This link is no longer the one of the share", 404);
    const owner = await getUser(context, transfer.ownerId);
    await assertShareMail(context, owner);
    const total = (transfer.emailedCount ?? 0) + emails.length;
    if (transfer.guestPassId && total > (transfer.guestEmailLimit ?? 0)) throw new V2DomainError("GUEST_EMAIL_LIMIT", "This link does not allow that many addresses", 403, { limit: transfer.guestEmailLimit ?? 0 });
    await assertDailyLinkEmails(context, owner.id, emails.length);
    const encrypted = Boolean(transfer.wrappedFileKeys?.length || transfer.shareWrappedCek);
    const files = (await Promise.all(transfer.fileIds.map((id) => context.repository.getRecord<StoredFileV2>(RECORD.file, id)))).flatMap((file) => (file ? [file.data] : []));
    const queued: string[] = [];
    for (const recipient of emails) queued.push(await enqueueNotification(context, {
      kind: "TRANSFER_READY",
      recipient,
      language: askedLanguage(),
      ownerId: owner.id,
      payload: {
        senderName: transfer.guestPassId ? later("L’invité de {displayName}", { displayName: owner.displayName }) : owner.displayName,
        ...(input.subject ? { subject: input.subject } : {}),
        // A message that says who writes, what and why is read; "someone sent you a file, click" is taken for spam.
        senderContact: !transfer.guestPassId && owner.email ? ` (${owner.email})` : "",
        filesSummary: describeFiles(files, encrypted),
        message: transfer.message ?? "",
        transferUrl: `${context.config.appOrigin}/${encodeURIComponent(input.token)}`,
        expiresAt: { day: transfer.expiresAt, timeZone: owner.preferences.timezone },
        // Named without "key": such payload fields are treated as secrets and never kept.
        accessNote: encrypted ? later("Ces fichiers sont chiffrés : l’expéditeur vous transmet la clé séparément.") : "",
      },
    }));
    await context.repository.putRecord(RECORD.transfer, transfer.id, { ...transfer, emailedCount: total, updatedAt: context.now().toISOString() }, record.index);
    return queued;
  });
  sendSoon(context, jobs);
  return { sent: jobs.length };
}

export async function setReceipt(context: V2Context, transferId: string, enabled: boolean): Promise<TransferV2> {
  return context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.transfer, transferId);
    const record = (await context.repository.getRecord<TransferV2>(RECORD.transfer, transferId))!;
    if (enabled) {
      const owner = await getUser(context, record.data.ownerId);
      if (record.data.guestPassId) {
        await assertShareMail(context, owner);
        if (!record.data.guestReceiptEmail) throw new V2DomainError("GUEST_CHOICE_FORBIDDEN", "This link does not allow receipts", 403);
      } else await assertReceipt(context, owner);
    }
    const updated: TransferV2 = { ...record.data, receipt: enabled, updatedAt: context.now().toISOString() };
    await context.repository.putRecord(RECORD.transfer, transferId, updated, record.index);
    return updated;
  });
}
