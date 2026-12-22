import { t, tn } from "./language.js";
import {
  assertNotExpired,
  calculateDownloadChargeMicros,
  makeV2Id,
  validatePolicyChoice,
  V2DomainError,
  type DownloadSessionV2,
  type CreditLedgerEntryV2,
  type FileRequestSubmissionV2,
  type FileRequestV2,
  type GuestPassV2,
  type StoredFileV2,
  type TransferV2,
  type UserV2,
} from "@s3aled/domain";
import { hashOpaqueToken, randomOpaqueToken, verifyOpaqueToken } from "@s3aled/auth";
import {
  creditHoldChecks,
  createCreditHold,
  createEstimate,
  getEffectiveContext,
  getSettings,
  getLimits,
  getUser,
  putUser,
  RECORD,
  releaseCreditHold,
  resizeCreditHold,
  settleCreditHold,
  writeAudit,
  type V2Context,
} from "./core.js";
import { deleteFile, discardGuestClaimUploads, discardSubmissionUploads } from "./uploads.js";
import {
  assertFeature,
  assertTokenRotationAllowed,
  assertTransferEditable,
  anonymousSize,
  fileRequestLimits,
  guestPassLimits,
  validateActivePublicLinkLimit,
  validateReceivingPolicy,
  validateTransferPolicy,
} from "./policies.js";
import { generatePublicLinkToken } from "./public-link-token.js";
import { emitProfileAutomationEvent } from "./profile-automations.js";
import { isDirectStorage, storageFor, storageRefusal } from "./storage-registry.js";
import { assertLinkAccess, emailLink, lockedLink, resolveLinkEmails } from "./link-access.js";
import { notifyOwner } from "./notifications.js";
import { assertReceipt, assertShareMail, guestMailAccess } from "./share-mail.js";
import { filesDeleteAt, receivedFilesGraceDays, withGrace } from "./retention.js";

export async function createTransfer(
  context: V2Context,
  user: UserV2,
  input: {
    fileIds: string[];
    label?: string | undefined;
    expiresAt: string;
    maxDownloads: number | null;
    message?: string | undefined;
    security: { shareWrappedCek?: string | undefined; wrapAlgorithm?: string | undefined; wrappedFileKeys?: Array<{ fileId: string; shareWrappedCek: string; wrapAlgorithm: string }> | undefined; ownerWrappedShareSecret?: string | undefined };
    costEstimateId?: string | undefined;
    receipt?: boolean | undefined;
    linkLocale: string;
  },
) {
  await validateTransferPolicy(context, user, {
    maxDownloads: input.maxDownloads,
  });
  if (input.receipt) await assertReceipt(context, user);
  const ctx = await getEffectiveContext(context, user);
  const active = await context.repository.listRecords<TransferV2>(RECORD.transfer, { ownerId: user.id, status: "ACTIVE" });
  if (active.length >= ctx.maxActiveTransfers) throw new V2DomainError("ACTIVE_TRANSFER_LIMIT", "Active transfer limit reached", 409);
  validateExpiry(context, input.expiresAt, ctx.maxShareExpiryDays);
  if (input.maxDownloads !== null && ctx.maxDownloadsPerTransfer !== null && input.maxDownloads > ctx.maxDownloadsPerTransfer) {
    throw new V2DomainError("DOWNLOAD_LIMIT_EXCEEDED", "Download limit exceeds account policy", 400);
  }
  const files = await ownedFiles(context, user.id, input.fileIds);
  // A guest's files belong to the guest's own share: the link owner cannot publish them again.
  if (files.some((file) => file.sourceKind === "GUEST_PASS")) throw new V2DomainError("FILE_NOT_FOUND", "One or more files are unavailable", 404);
  // Blocked files must not come back under a new link.
  if (active.some(({ data }) => data.blockedAt && data.fileIds.some((id) => input.fileIds.includes(id)))) throw new V2DomainError("LINK_BLOCKED", "These files were blocked by the administration", 403);
  validateWrappedFileKeys(files, input.security);
  const totalBytes = files.reduce((sum, file) => sum + file.sourceSizeBytes, 0);
  if (files.length > ctx.maxFilesPerTransfer || totalBytes > ctx.maxTransferBytes) {
    throw new V2DomainError("TRANSFER_SIZE_EXCEEDED", "Transfer exceeds account limits", 413);
  }
  const estimate = await validateTransferEstimate(context, user.id, files, input.costEstimateId, input.expiresAt, input.maxDownloads);
  let result!: Awaited<ReturnType<typeof createTransferRecord>>;
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.user, user.id);
    const freshActive = await context.repository.listRecords<TransferV2>(RECORD.transfer, { ownerId: user.id, status: "ACTIVE" });
    if (freshActive.length >= ctx.maxActiveTransfers) throw new V2DomainError("ACTIVE_TRANSFER_LIMIT", "Active transfer limit reached", 409);
    result = await createTransferRecord(context, user.id, input.fileIds, {
      ...input,
      deleteFilesOnDownloadLimit: true,
      deleteFilesOnExpiry: true,
      ...(estimate ? { costEstimateId: estimate.id } : {}),
    }, false);
  });
  await writeAudit(context, user.id, "transfer.create", "transfer", result.transfer.id, { totalBytes, fileCount: files.length });
  await emitProfileAutomationEvent(context, {
    userId: user.id,
    event: "TRANSFER_CREATED",
    payload: { transferId: result.transfer.id, totalBytes, fileCount: files.length },
  });
  return result;
}

export async function patchTransfer(
  context: V2Context,
  user: UserV2,
  transferId: string,
  patch: { label?: string | undefined; expiresAt?: string | undefined; maxDownloads?: number | null | undefined; message?: string | null | undefined },
): Promise<TransferV2> {
  const transfer = await ownedTransfer(context, user.id, transferId);
  await assertTransferEditable(context, transfer);
  const ctx = await getEffectiveContext(context, user);
  if (patch.expiresAt) validateExpiry(context, patch.expiresAt, ctx.maxShareExpiryDays);
  if (patch.maxDownloads !== undefined && patch.maxDownloads !== null && patch.maxDownloads < transfer.downloadCount) {
    throw new V2DomainError("DOWNLOAD_LIMIT_BELOW_USAGE", "Limit cannot be below completed downloads", 409);
  }
  if (patch.maxDownloads !== undefined && patch.maxDownloads !== null && ctx.maxDownloadsPerTransfer !== null && patch.maxDownloads > ctx.maxDownloadsPerTransfer) {
    throw new V2DomainError("DOWNLOAD_LIMIT_EXCEEDED", "Download limit exceeds account policy", 400);
  }
  await validateTransferPolicy(context, user, {
    maxDownloads: patch.maxDownloads === undefined ? transfer.maxDownloads : patch.maxDownloads,
  });
  const files = await ownedFiles(context, user.id, transfer.fileIds);
  const updated: TransferV2 = {
    ...transfer,
    ...(patch.label !== undefined ? { label: patch.label } : {}),
    ...(patch.expiresAt !== undefined ? { expiresAt: patch.expiresAt } : {}),
    ...(patch.maxDownloads !== undefined ? { maxDownloads: patch.maxDownloads } : {}),
    deleteFilesOnDownloadLimit: true,
    deleteFilesOnExpiry: true,
    updatedAt: context.now().toISOString(),
  };
  if (patch.message === null) delete updated.message;
  else if (patch.message !== undefined) updated.message = patch.message;
  const pricingDeltaMicros = await transferPricingDelta(context, user.id, files, transfer, updated);
  await persistTransferPolicyChange(context, user.id, transfer, updated, pricingDeltaMicros);
  await writeAudit(context, user.id, "transfer.update", "transfer", transfer.id, {
    expiresAt: updated.expiresAt,
    maxDownloads: updated.maxDownloads,
    pricingDeltaMicros,
  });
  return updated;
}

async function transferPricingDelta(
  context: V2Context,
  ownerId: string,
  files: StoredFileV2[],
  current: TransferV2,
  updated: TransferV2,
) {
  const settings = await getSettings(context);
  if (!settings.creditCatalog.enabled) return 0;
  const days = (value: string) => Math.max(1, Math.ceil((new Date(value).getTime() - context.now().getTime()) / 86_400_000));
  const inputFiles = files.map((file) => ({ sizeBytes: file.sourceSizeBytes }));
  const [before, after] = await Promise.all([
    createEstimate(context, ownerId, { files: inputFiles, expiryDays: days(current.expiresAt), maxDownloads: current.maxDownloads }),
    createEstimate(context, ownerId, { files: inputFiles, expiryDays: days(updated.expiresAt), maxDownloads: updated.maxDownloads }),
  ]);
  await Promise.all([
    context.repository.deleteRecord(RECORD.estimate, before.id),
    context.repository.deleteRecord(RECORD.estimate, after.id),
  ]);
  return after.maximumLifecycleMicros - before.maximumLifecycleMicros;
}

async function persistTransferPolicyChange(
  context: V2Context,
  ownerId: string,
  previous: TransferV2,
  updated: TransferV2,
  pricingDeltaMicros: number,
) {
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.transfer, previous.id);
    await context.repository.lockRecord(RECORD.user, ownerId);
    const fresh = (await context.repository.getRecord<TransferV2>(RECORD.transfer, previous.id))?.data;
    if (!fresh || fresh.ownerId !== ownerId || fresh.updatedAt !== previous.updatedAt)
      throw new V2DomainError("TRANSFER_STATE_CHANGED", "Transfer changed while pricing was calculated", 409);
    if (pricingDeltaMicros !== 0) {
      const owner = await getUser(context, ownerId);
      if (pricingDeltaMicros > 0 && (await creditHoldChecks(context, owner)).balance && owner.creditBalanceMicros - owner.creditReservedMicros < pricingDeltaMicros)
        throw new V2DomainError("INSUFFICIENT_CREDITS", "Insufficient credits for this transfer change", 402, { requiredMicros: pricingDeltaMicros, availableMicros: owner.creditBalanceMicros - owner.creditReservedMicros });
      const nextOwner = { ...owner, creditBalanceMicros: owner.creditBalanceMicros - pricingDeltaMicros, updatedAt: context.now().toISOString() };
      await putUser(context, nextOwner);
      const ledgerId = makeV2Id("led");
      const entry: CreditLedgerEntryV2 = {
        id: ledgerId,
        userId: ownerId,
        amountMicros: -pricingDeltaMicros,
        balanceAfterMicros: nextOwner.creditBalanceMicros,
        kind: pricingDeltaMicros > 0 ? "STORAGE" : "REFUND",
        referenceType: "transfer_policy",
        referenceId: updated.id,
        reason: pricingDeltaMicros > 0 ? "Transfer duration or download allowance increased" : "Transfer duration or download allowance reduced",
        idempotencyKey: `transfer-policy:${updated.id}:${updated.updatedAt}`,
        createdAt: context.now().toISOString(),
      };
      await context.repository.putRecord(RECORD.ledger, entry.id, entry, { ownerId, status: entry.kind, createdAt: entry.createdAt, updatedAt: entry.createdAt });
    }
    await putTransfer(context, updated);
  });
}

export async function revokeTransfer(context: V2Context, ownerId: string, transferId: string): Promise<void> {
  const transfer = await ownedTransfer(context, ownerId, transferId);
  const terminalAt = context.now().toISOString();
  const revoked = { ...transfer, status: "REVOKED" as const, terminalAt, updatedAt: terminalAt };
  await putTransfer(context, revoked);
  await cleanupTransferFiles(context, revoked, "Transfer revoked");
  await writeAudit(context, ownerId, "transfer.revoke", "transfer", transfer.id, { releasedFileCount: transfer.fileIds.length });
  await emitProfileAutomationEvent(context, {
    userId: ownerId,
    event: "TRANSFER_REVOKED",
    payload: { transferId: transfer.id },
  });
}

export async function rotateTransferToken(context: V2Context, user: UserV2, transferId: string, linkLocale: string) {
  const transfer = await ownedTransfer(context, user.id, transferId);
  assertNotGuestTransfer(transfer);
  await assertTokenRotationAllowed(context, user, transfer, "transfer");
  const token = await uniquePublicLinkToken(context, user, RECORD.transfer, linkLocale);
  const updated = { ...transfer, linkLocale, tokenHash: hashOpaqueToken(token, context.config.tokenPepper), updatedAt: context.now().toISOString() };
  const settings = await getSettings(context);
  const rotationCostMicros = settings.creditCatalog.enabled ? settings.creditCatalog.fixedTransferMicros : 0;
  await persistTransferPolicyChange(context, user.id, transfer, updated, rotationCostMicros);
  await writeAudit(context, user.id, "transfer.token.rotate", "transfer", transfer.id, { rotationCostMicros });
  return { transfer: updated, token };
}

/** The owner of a guest link pays for the share but never holds its link: a new token would open the guest's files. */
function assertNotGuestTransfer(transfer: TransferV2): void {
  if (transfer.guestPassId) throw new V2DomainError("GUEST_TRANSFER_PRIVATE", "This share belongs to a guest", 403);
}

export async function setTransferLinkEnvelope(
  context: V2Context,
  ownerId: string,
  transferId: string,
  ownerWrappedToken: string,
) {
  const transfer = await ownedTransfer(context, ownerId, transferId);
  assertNotGuestTransfer(transfer);
  const updated: TransferV2 = { ...transfer, ownerWrappedToken, updatedAt: context.now().toISOString() };
  await putTransfer(context, updated);
  return updated;
}

export async function publicTransfer(context: V2Context, token: string) {
  await assertFeature(context, "publicDownloadsEnabled");
  const transfer = await transferByToken(context, token);
  await assertFeature(context, "publicDownloadsEnabled", await getUser(context, transfer.ownerId));
  let direct = true;
  const files = await Promise.all(transfer.fileIds.map(async (id) => {
    const file = (await context.repository.getRecord<StoredFileV2>(RECORD.file, id))?.data;
    if (!file || file.status !== "AVAILABLE") return undefined;
    if (!isDirectStorage(context, file.storageId)) direct = false;
    const wrappedKey = transfer.wrappedFileKeys?.find((entry) => entry.fileId === file.id);
    return {
      id: file.id,
      name: file.name,
      relativePath: file.relativePath,
      mimeType: file.mimeType,
      sourceSizeBytes: file.sourceSizeBytes,
      storedSizeBytes: file.storedSizeBytes,
      encrypted: file.encrypted,
      integrity: file.integrity,
      crypto: file.crypto ? {
        manifestVersion: file.crypto.manifestVersion,
        algorithm: file.crypto.algorithm,
        chunkSizeBytes: file.crypto.chunkSizeBytes,
        encryptedSizeBytes: file.crypto.encryptedSizeBytes,
        originalSizeBytes: file.crypto.originalSizeBytes,
        ivStrategy: file.crypto.ivStrategy,
        chunks: file.crypto.chunks,
        wrapAlgorithm: file.crypto.wrapAlgorithm,
      } : undefined,
      ...(wrappedKey ? { shareWrappedCek: wrappedKey.shareWrappedCek, wrapAlgorithm: wrappedKey.wrapAlgorithm } : {}),
    };
  }));
  return {
    id: transfer.id,
    label: transfer.label,
    message: transfer.message,
    expiresAt: transfer.expiresAt,
    maxDownloads: transfer.maxDownloads,
    downloadCount: transfer.downloadCount,
    encrypted: Boolean(transfer.shareWrappedCek || transfer.wrappedFileKeys?.length),
    shareWrappedCek: transfer.shareWrappedCek,
    wrapAlgorithm: transfer.wrapAlgorithm,
    /** False when a file goes through the server to reach the browser. */
    direct,
    files: files.filter(Boolean),
  };
}

export async function startDownload(
  context: V2Context,
  token: string,
  input: { fileId?: string | undefined; fileIds?: string[] | undefined; delivery?: "stream" | "native" | undefined },
) {
  await assertFeature(context, "publicDownloadsEnabled");
  const transfer = await transferByToken(context, token);
  const owner = await getUser(context, transfer.ownerId);
  await assertFeature(context, "publicDownloadsEnabled", owner);
  if (transfer.maxDownloads !== null && transfer.downloadCount >= transfer.maxDownloads) {
    throw new V2DomainError("DOWNLOAD_LIMIT_REACHED", "Download limit reached", 410);
  }
  const requestedFileIds = [...new Set(input.fileIds?.length ? input.fileIds : [input.fileId ?? transfer.fileIds[0]])].filter(Boolean) as string[];
  if (!requestedFileIds.length || requestedFileIds.some((fileId) => !transfer.fileIds.includes(fileId))) {
    throw new V2DomainError("FILE_NOT_IN_TRANSFER", "File is not in transfer", 404);
  }
  const files = (await Promise.all(requestedFileIds.map(async (fileId) =>
    (await context.repository.getRecord<StoredFileV2>(RECORD.file, fileId))?.data,
  ))) as Array<StoredFileV2 | undefined>;
  if (files.some((file) => !file || file.status !== "AVAILABLE")) throw new V2DomainError("FILE_UNAVAILABLE", "File is unavailable", 410);
  const availableFiles = files as StoredFileV2[];
  const file = availableFiles[0]!;
  const native = input.delivery === "native";
  // The browser saves native downloads as-is: an encrypted object would land on disk as ciphertext.
  if (native && (availableFiles.length !== 1 || file.encrypted)) {
    throw new V2DomainError("NATIVE_DOWNLOAD_UNSUPPORTED", "Native delivery requires exactly one unencrypted file", 400);
  }
  const now = context.now();
  const [settings, ctx] = await Promise.all([getSettings(context), getEffectiveContext(context, owner)]);
  const chargeMicros = settings.creditCatalog.enabled
    ? availableFiles.reduce((total, current) => total + calculateDownloadChargeMicros(current.storedSizeBytes, transfer.maxDownloads, settings.creditCatalog), 0)
    : 0;
  const downloadId = makeV2Id("dwl");
  const downloadExpiresAt = new Date(now.getTime() + ctx.sharingPolicy.downloadSessionTtlMinutes * 60_000).toISOString();
  const hold = await createCreditHold(context, transfer.ownerId, chargeMicros, {
    referenceType: "download",
    referenceId: downloadId,
    expiresAt: downloadExpiresAt,
  });
  const session: DownloadSessionV2 = {
    id: downloadId,
    transferId: transfer.id,
    fileId: file.id,
    fileIds: requestedFileIds,
    state: "ACTIVE",
    offsetBytes: 0,
    completedRanges: [],
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    expiresAt: downloadExpiresAt,
    ...(hold ? { creditHoldId: hold.id, chargeMicros } : {}),
    ...(native ? { delivery: "native" as const } : {}),
  };
  // A native download cannot re-sign: the browser's own resume reuses one URL, so it lives as long as the session.
  const signTtlSeconds = native
    ? Math.max(60, ctx.sharingPolicy.downloadSessionTtlMinutes * 60)
    : context.config.presignedUrlTtlSeconds;
  const downloads = await Promise.all(availableFiles.map(async (current) => ({
    file: { id: current.id, name: current.name, sizeBytes: current.storedSizeBytes, mimeType: current.mimeType },
    directDownload: await storageFor(context, current.storageId).createPresignedGetUrl({
      objectKey: current.objectKey,
      expiresInSeconds: signTtlSeconds,
      ...(native ? { responseContentDisposition: attachmentDisposition(current.name) } : {}),
    }),
  })));
  try {
    await context.repository.transaction(async () => {
      await context.repository.lockRecord(RECORD.transfer, transfer.id);
      const fresh = (await context.repository.getRecord<TransferV2>(RECORD.transfer, transfer.id))?.data;
      if (!fresh || (fresh.maxDownloads !== null && fresh.downloadCount >= fresh.maxDownloads)) {
        throw new V2DomainError("DOWNLOAD_LIMIT_REACHED", "Download limit reached", 410);
      }
      // Native sessions stay ACTIVE until they expire (no completion callback), so they would block the link for the whole TTL.
      const activeDownloads = (await context.repository.listRecords<DownloadSessionV2>(RECORD.download, { ownerId: transfer.ownerId, status: "ACTIVE" }))
        .filter((record) => record.data.transferId === transfer.id && record.data.delivery !== "native");
      if (activeDownloads.length >= settings.security.maxConcurrentDownloadsPerTransfer) {
        throw new V2DomainError("DOWNLOAD_CONCURRENCY_LIMIT", "Too many active downloads for this transfer", 429);
      }
      await context.repository.putRecord(RECORD.download, session.id, session, {
        ownerId: transfer.ownerId,
        status: session.state,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
      });
      await putTransfer(context, { ...fresh, downloadCount: fresh.downloadCount + 1, updatedAt: now.toISOString() });
    });
  } catch (error) {
    await releaseCreditHold(context, hold?.id);
    throw error;
  }
  // The signed URL is the billable event: completion callbacks cannot be trusted for cost accounting.
  await settleCreditHold(context, hold?.id, chargeMicros, "download", downloadId);
  return {
    session: { id: session.id, state: session.state, expiresAt: session.expiresAt },
    file: downloads[0]!.file,
    directDownload: downloads[0]!.directDownload,
    downloads,
  };
}

export async function updateDownload(
  context: V2Context,
  token: string,
  downloadId: string,
  input: { offsetBytes?: number | undefined; completedRanges?: Array<{ start: number; end: number }> | undefined },
) {
  const transfer = await transferByToken(context, token);
  const record = await context.repository.getRecord<DownloadSessionV2>(RECORD.download, downloadId);
  if (!record || record.data.transferId !== transfer.id || record.data.state !== "ACTIVE") throw new V2DomainError("DOWNLOAD_NOT_FOUND", "Download session not found", 404);
  assertNotExpired(record.data.expiresAt, "DOWNLOAD_SESSION_EXPIRED");
  const fileIds = record.data.fileIds?.length ? record.data.fileIds : [record.data.fileId];
  const files = await Promise.all(fileIds.map(async (fileId) => (await context.repository.getRecord<StoredFileV2>(RECORD.file, fileId))?.data));
  if (files.some((file) => !file || file.status !== "AVAILABLE")) throw new V2DomainError("FILE_UNAVAILABLE", "File is unavailable", 410);
  const totalBytes = (files as StoredFileV2[]).reduce((sum, file) => sum + file.storedSizeBytes, 0);
  const nextOffset = input.offsetBytes ?? record.data.offsetBytes;
  if (nextOffset > totalBytes) throw new V2DomainError("DOWNLOAD_OFFSET_INVALID", "Download offset exceeds file size", 400);
  if (input.completedRanges) {
    for (const range of input.completedRanges) {
      if (range.start >= range.end || range.end > totalBytes) {
        throw new V2DomainError("DOWNLOAD_RANGE_INVALID", "Download range is outside file bounds", 400);
      }
    }
  }
  const updated = {
    ...record.data,
    ...(input.offsetBytes !== undefined ? { offsetBytes: nextOffset } : {}),
    ...(input.completedRanges !== undefined ? { completedRanges: input.completedRanges } : {}),
    updatedAt: context.now().toISOString(),
  };
  await putDownload(context, updated, transfer.ownerId);
  return updated;
}

export async function completeDownload(context: V2Context, token: string, downloadId: string): Promise<void> {
  const transfer = await transferByToken(context, token);
  const record = await context.repository.getRecord<DownloadSessionV2>(RECORD.download, downloadId);
  if (!record || record.data.transferId !== transfer.id || record.data.state !== "ACTIVE") throw new V2DomainError("DOWNLOAD_NOT_FOUND", "Download session not found", 404);
  assertNotExpired(record.data.expiresAt, "DOWNLOAD_SESSION_EXPIRED");
  await markDownloadCompleted(context, transfer, record.data);
}

/**
 * Native downloads never call /complete (deleting a one-download link's object would break the browser's
 * own resume). When such a session expires, its browser download had the whole TTL to finish, so it is
 * completed here and the transfer is cleaned up if it reached its download limit.
 */
export async function completeExpiredNativeDownload(context: V2Context, session: DownloadSessionV2): Promise<void> {
  const transfer = (await context.repository.getRecord<TransferV2>(RECORD.transfer, session.transferId))?.data;
  if (!transfer) throw new V2DomainError("TRANSFER_NOT_FOUND", "Transfer not found", 404);
  await markDownloadCompleted(context, transfer, session);
}

async function markDownloadCompleted(context: V2Context, transfer: TransferV2, session: DownloadSessionV2): Promise<void> {
  const downloadId = session.id;
  const record = { data: session };
  const fileIds = record.data.fileIds?.length ? record.data.fileIds : [record.data.fileId];
  const files = (await Promise.all(fileIds.map(async (fileId) =>
    (await context.repository.getRecord<StoredFileV2>(RECORD.file, fileId))?.data,
  ))) as Array<StoredFileV2 | undefined>;
  if (files.some((file) => !file)) throw new V2DomainError("FILE_UNAVAILABLE", "File is unavailable", 410);
  const availableFiles = files as StoredFileV2[];
  let reachedLimit = false;
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.download, downloadId);
    await context.repository.lockRecord(RECORD.transfer, transfer.id);
    for (const file of availableFiles) await context.repository.lockRecord(RECORD.file, file.id);
    const freshDownload = (await context.repository.getRecord<DownloadSessionV2>(RECORD.download, downloadId))?.data;
    if (!freshDownload || freshDownload.state !== "ACTIVE") throw new V2DomainError("DOWNLOAD_NOT_FOUND", "Download session not found", 404);
    const fresh = (await context.repository.getRecord<TransferV2>(RECORD.transfer, transfer.id))?.data;
    if (!fresh) throw new V2DomainError("TRANSFER_NOT_FOUND", "Transfer not found", 404);
    const completedAt = context.now().toISOString();
    await putDownload(context, { ...freshDownload, state: "COMPLETED", completedAt, updatedAt: completedAt }, transfer.ownerId);
    reachedLimit = fresh.maxDownloads !== null && fresh.downloadCount >= fresh.maxDownloads;
    await putTransfer(context, {
      ...fresh,
      ...(reachedLimit ? { status: "EXPIRED" as const, terminalAt: completedAt } : {}),
      updatedAt: completedAt,
    });
    for (const file of availableFiles) {
      await context.repository.putRecord(RECORD.file, file.id, { ...file, lastDownloadedAt: completedAt }, {
        ownerId: file.ownerId,
        status: file.status,
        createdAt: file.createdAt,
        updatedAt: completedAt,
      });
    }
  });
  if (reachedLimit) {
    await cleanupTransferFiles(context, { ...transfer, status: "EXPIRED" }, "Download limit reached");
  }
  await emitProfileAutomationEvent(context, {
    userId: transfer.ownerId,
    event: "DOWNLOAD_COMPLETED",
    payload: { transferId: transfer.id, downloadId, fileCount: availableFiles.length },
  });
  // A guest's send stays private to the guest: its owner is not told what happens to it.
  if (!transfer.guestPassId || (transfer.receipt && transfer.guestReceiptEmail)) await notifyOwner(context, transfer.ownerId, "DOWNLOAD_COMPLETED", {
    transferId: transfer.id,
    transferLabel: transfer.label || filesLabel(availableFiles),
    downloadCount: transfer.downloadCount,
  }, { wanted: transfer.receipt, recipient: transfer.guestReceiptEmail });
}

/**
 * Re-signs the object URLs of an ACTIVE, unexpired download session so the client can resume with a Range
 * request after the original signature expired. It never increments downloadCount nor charges credits:
 * the session was already counted and billed when it was opened.
 */
export const MAX_DOWNLOAD_URL_REFRESHES = 8;

/** What the owner recognises when the share has no title: its first file, and how many follow. */
function filesLabel(files: StoredFileV2[]): string {
  const [first, ...others] = files;
  if (!first) return t("sans titre");
  return others.length ? tn(others.length, "{name} et {count} autre || {name} et {count} autres", { name: first.name, count: others.length }) : first.name;
}

export async function refreshDownloadUrls(context: V2Context, token: string, downloadId: string) {
  const transfer = await transferByToken(context, token);
  let session: DownloadSessionV2 | undefined;
  // Counted under a lock: a one-download link must not become a replayable URL mint for the session lifetime.
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.download, downloadId);
    const record = await context.repository.getRecord<DownloadSessionV2>(RECORD.download, downloadId);
    if (!record || record.data.transferId !== transfer.id || record.data.state !== "ACTIVE") throw new V2DomainError("DOWNLOAD_NOT_FOUND", "Download session not found", 404);
    assertNotExpired(record.data.expiresAt, "DOWNLOAD_SESSION_EXPIRED");
    const used = record.data.urlRefreshCount ?? 0;
    if (used >= MAX_DOWNLOAD_URL_REFRESHES) throw new V2DomainError("DOWNLOAD_REFRESH_LIMIT", "Download URL refresh limit reached", 429);
    session = { ...record.data, urlRefreshCount: used + 1, updatedAt: context.now().toISOString() };
    await putDownload(context, session, transfer.ownerId);
  });
  const record = { data: session! };
  const fileIds = record.data.fileIds?.length ? record.data.fileIds : [record.data.fileId];
  const files = await Promise.all(fileIds.map(async (fileId) => (await context.repository.getRecord<StoredFileV2>(RECORD.file, fileId))?.data));
  if (files.some((file) => !file || file.status !== "AVAILABLE")) throw new V2DomainError("FILE_UNAVAILABLE", "File is unavailable", 410);
  const remainingSeconds = Math.floor((new Date(record.data.expiresAt).getTime() - context.now().getTime()) / 1000);
  const expiresInSeconds = Math.max(60, Math.min(context.config.presignedUrlTtlSeconds, remainingSeconds));
  return {
    downloads: await Promise.all((files as StoredFileV2[]).map(async (current) => ({
      file: { id: current.id, name: current.name, sizeBytes: current.storedSizeBytes, mimeType: current.mimeType },
      directDownload: await storageFor(context, current.storageId).createPresignedGetUrl({ objectKey: current.objectKey, expiresInSeconds }),
    }))),
  };
}

export async function failDownload(context: V2Context, token: string, downloadId: string, offsetBytes = 0): Promise<void> {
  const transfer = await transferByToken(context, token);
  const record = await context.repository.getRecord<DownloadSessionV2>(RECORD.download, downloadId);
  if (!record || record.data.transferId !== transfer.id || record.data.state !== "ACTIVE") return;
  if (new Date(record.data.expiresAt).getTime() <= context.now().getTime()) return;
  const fileIds = record.data.fileIds?.length ? record.data.fileIds : [record.data.fileId];
  const files = await Promise.all(fileIds.map(async (fileId) => (await context.repository.getRecord<StoredFileV2>(RECORD.file, fileId))?.data));
  const totalBytes = (files.filter((file): file is StoredFileV2 => Boolean(file))).reduce((sum, file) => sum + file.storedSizeBytes, 0);
  if (offsetBytes > totalBytes) throw new V2DomainError("DOWNLOAD_OFFSET_INVALID", "Download offset exceeds file size", 400);
  const now = context.now().toISOString();
  await putDownload(context, { ...record.data, state: "FAILED", offsetBytes, failedAt: now, updatedAt: now }, transfer.ownerId);
}

export async function createFileRequest(
  context: V2Context,
  user: UserV2,
  input: {
    label: string;
    message?: string | undefined;
    expiresAt: string;
    maxSubmissionBytes: number;
    maxFilesPerSubmission: number;
    maxSubmissions: number | null;
    encryptionPolicy: FileRequestV2["encryptionPolicy"];
    integrityPolicy: FileRequestV2["integrityPolicy"];
    requireSubmitterName: boolean;
    requireSubmitterEmail: boolean;
    followLimits?: FileRequestV2["followLimits"];
    requiredIntegrityMode?: FileRequestV2["requiredIntegrityMode"];
    recipientEmails?: string[] | undefined;
    restrictToRecipients?: boolean | undefined;
    emailRecipients?: boolean | undefined;
    linkLocale: string;
  },
) {
  await assertFeature(context, "fileRequestsEnabled", user);
  await validateActivePublicLinkLimit(context, user, "fileRequest");
  const ctx = await getEffectiveContext(context, user);
  if (!ctx.canCreateFileRequests) throw new V2DomainError("FILE_REQUESTS_FORBIDDEN", "File requests are disabled", 403);
  validateExpiry(context, input.expiresAt, ctx.maxShareExpiryDays);
  if (input.maxSubmissionBytes > ctx.maxTransferBytes || input.maxFilesPerSubmission > ctx.maxFilesPerTransfer) {
    throw new V2DomainError("FILE_REQUEST_LIMIT_EXCEEDED", "Request exceeds account limits", 400);
  }
  await validateReceivingPolicy(context, user, input);
  await assertRequestKey(context, user, input);
  const emails = await resolveLinkEmails(context, user, input);
  const { retention } = await getSettings(context);
  const token = await uniquePublicLinkToken(context, user, RECORD.fileRequest, input.linkLocale);
  const now = context.now().toISOString();
  const request: FileRequestV2 = {
    id: makeV2Id("req"),
    ownerId: user.id,
    tokenHash: hashOpaqueToken(token, context.config.tokenPepper),
    linkLocale: input.linkLocale,
    label: input.label,
    ...(input.message ? { message: input.message } : {}),
    expiresAt: input.expiresAt,
    maxSubmissionBytes: input.maxSubmissionBytes,
    maxFilesPerSubmission: input.maxFilesPerSubmission,
    maxSubmissions: input.maxSubmissions,
    encryptionPolicy: input.encryptionPolicy,
    integrityPolicy: input.integrityPolicy,
    requireSubmitterName: input.requireSubmitterName,
    requireSubmitterEmail: input.requireSubmitterEmail,
    ...(input.followLimits?.length ? { followLimits: input.followLimits } : {}),
    ...(input.requiredIntegrityMode ? { requiredIntegrityMode: input.requiredIntegrityMode } : {}),
    ...emails,
    deleteFilesOnExpiry: true,
    filesDeleteAt: withGrace(input.expiresAt, retention.receivedFilesGraceDays),
    status: "ACTIVE",
    submissionCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  const reservation = await publicLinkReservation(context, user.id, request.maxSubmissionBytes, filesDeleteAt(request), 0, request.maxSubmissions, request.expiresAt, receivedFilesGraceDays(request));
  if (reservation) {
    request.creditHoldId = reservation.holdId;
    request.reservedCreditMicros = reservation.amountMicros;
    request.consumedCreditMicros = 0;
  }
  try {
    await context.repository.transaction(async () => {
      await context.repository.lockRecord(RECORD.user, user.id);
      const active = await context.repository.listRecords<FileRequestV2>(RECORD.fileRequest, { ownerId: user.id, status: "ACTIVE" });
      if (active.length >= ctx.maxActiveFileRequests) throw new V2DomainError("ACTIVE_PUBLIC_LINK_LIMIT", "Active public link limit reached", 409);
      await putFileRequest(context, request);
    });
  } catch (error) {
    await releaseCreditHold(context, request.creditHoldId);
    throw error;
  }
  await writeAudit(context, user.id, "file_request.create", "file_request", request.id, { expiresAt: request.expiresAt, reserved: Boolean(request.restrictToRecipients) });
  return { request, token, emailed: await emailLink(context, user, request, "request", token) };
}

/** Required encryption needs the owner's public key, which their browser creates at sign-in. */
async function assertRequestKey(context: V2Context, user: UserV2, request: Pick<FileRequestV2, "encryptionPolicy">): Promise<void> {
  if (user.ownerKeyVault) return;
  if (request.encryptionPolicy === "REQUIRED" || (await getEffectiveContext(context, user)).uploadPolicy.encryptionPolicy === "REQUIRED")
    throw new V2DomainError("OWNER_KEY_UNAVAILABLE", "Sign in once more to create your encryption key", 409);
}

export async function patchFileRequest(
  context: V2Context,
  user: UserV2,
  id: string,
  patch: { [K in keyof Omit<FileRequestV2, "id" | "ownerId" | "tokenHash" | "submissionCount" | "createdAt" | "updatedAt">]?: Omit<FileRequestV2, "id" | "ownerId" | "tokenHash" | "submissionCount" | "createdAt" | "updatedAt">[K] | undefined },
): Promise<FileRequestV2> {
  const request = await ownedFileRequest(context, user.id, id);
  const ctx = await getEffectiveContext(context, user);
  if (patch.expiresAt) validateExpiry(context, patch.expiresAt, ctx.maxShareExpiryDays);
  const updated: FileRequestV2 = { ...request, ...(definedPatch(patch) as Partial<FileRequestV2>), updatedAt: context.now().toISOString() };
  if (patch.expiresAt) updated.filesDeleteAt = withGrace(patch.expiresAt, receivedFilesGraceDays(request));
  if (patch.recipientEmails || patch.restrictToRecipients !== undefined || patch.emailRecipients !== undefined)
    Object.assign(updated, { recipientEmails: undefined, restrictToRecipients: undefined, emailRecipients: undefined }, await resolveLinkEmails(context, user, updated));
  // Closing a link is always allowed, also when the account limits were lowered below it.
  if (updated.status === "ACTIVE") {
    if (updated.maxSubmissionBytes > ctx.maxTransferBytes || updated.maxFilesPerSubmission > ctx.maxFilesPerTransfer) {
      throw new V2DomainError("FILE_REQUEST_LIMIT_EXCEEDED", "Request exceeds account limits", 400);
    }
    await validateReceivingPolicy(context, user, updated);
    if (patch.encryptionPolicy) await assertRequestKey(context, user, updated);
  }
  updated.deleteFilesOnExpiry = true;
  if (updated.status !== "ACTIVE") {
    await releaseCreditHold(context, updated.creditHoldId);
  } else if (updated.creditHoldId && (patch.maxSubmissionBytes !== undefined || patch.maxSubmissions !== undefined || patch.expiresAt !== undefined)) {
    const amount = await publicLinkReservationAmount(context, updated.ownerId, updated.maxSubmissionBytes, filesDeleteAt(updated), 0, updated.maxSubmissions, receivedFilesGraceDays(updated));
    await resizeCreditHold(context, updated.creditHoldId, amount, updated.expiresAt);
    updated.reservedCreditMicros = amount;
  }
  await putFileRequest(context, updated);
  await writeAudit(context, user.id, updated.status === "DELETED" ? "file_request.delete" : "file_request.update", "file_request", updated.id);
  return updated;
}

export async function rotateFileRequestToken(context: V2Context, user: UserV2, id: string, linkLocale: string) {
  const request = await ownedFileRequest(context, user.id, id);
  await assertTokenRotationAllowed(context, user, {}, "fileRequest");
  const token = await uniquePublicLinkToken(context, user, RECORD.fileRequest, linkLocale);
  const updated = { ...request, linkLocale, tokenHash: hashOpaqueToken(token, context.config.tokenPepper), updatedAt: context.now().toISOString() };
  await putFileRequest(context, updated);
  await writeAudit(context, user.id, "file_request.rotate", "file_request", updated.id);
  return { request: updated, token, emailed: await emailLink(context, user, updated, "request", token) };
}

/** A visitor is told there is no room before choosing files. Whose space it is stays unsaid. */
async function closedForSpace(context: V2Context, availableBytes: number): Promise<{ closed?: "NO_SPACE" | "MAINTENANCE" }> {
  if ((await getSettings(context)).operations.maintenanceMode) return { closed: "MAINTENANCE" };
  return availableBytes <= 0 || (await storageRefusal(context)) ? { closed: "NO_SPACE" } : {};
}

export async function publicFileRequest(context: V2Context, token: string, accessToken?: string) {
  await assertFeature(context, "publicFileRequestSubmissionsEnabled");
  const request = await fileRequestByToken(context, token);
  const user = await getUser(context, request.ownerId);
  await assertFeature(context, "publicFileRequestSubmissionsEnabled", user);
  const locked = await lockedLink(context, request, accessToken);
  if (locked) return locked;
  const verified = await assertLinkAccess(context, request, accessToken);
  const owner = await getOwnerPublicKey(context, request.ownerId);
  const limits = await fileRequestLimits(context, request, user);
  if (!limits.allowed) throw new V2DomainError("FILE_REQUEST_UNAVAILABLE", "File request is unavailable", 410);
  return {
    id: request.id,
    label: request.label,
    message: request.message,
    expiresAt: request.expiresAt,
    ...(await closedForSpace(context, limits.availableBytes)),
    maxSubmissionBytes: Math.min(limits.maxSubmissionBytes, limits.availableBytes),
    maxFileBytes: limits.maxFileBytes,
    maxFilesPerSubmission: limits.maxFilesPerSubmission,
    encryptionPolicy: limits.encryptionPolicy,
    integrityPolicy: limits.integrityPolicy,
    requiredIntegrityMode: limits.requiredIntegrityMode,
    zipAllowed: limits.zipAllowed,
    requireSubmitterName: request.requireSubmitterName,
    requireSubmitterEmail: request.requireSubmitterEmail,
    ...(verified ? { verifiedEmail: verified } : {}),
    ownerPublicKeySpki: owner,
  };
}

export async function startFileRequestSubmission(
  context: V2Context,
  token: string,
  input: { submitterName?: string | undefined; submitterEmail?: string | undefined; fileCount: number; totalSizeBytes: number },
  accessToken?: string,
) {
  await assertFeature(context, "publicFileRequestSubmissionsEnabled");
  const request = await fileRequestByToken(context, token);
  const owner = await getUser(context, request.ownerId);
  await assertFeature(context, "publicFileRequestSubmissionsEnabled", owner);
  const verified = await assertLinkAccess(context, request, accessToken);
  const submitterEmail = verified ?? input.submitterEmail;
  if (request.requireSubmitterName && !input.submitterName) throw new V2DomainError("SUBMITTER_NAME_REQUIRED", "Submitter name is required", 400);
  if (request.requireSubmitterEmail && !submitterEmail) throw new V2DomainError("SUBMITTER_EMAIL_REQUIRED", "Submitter email is required", 400);
  const limits = await fileRequestLimits(context, request, owner);
  if (!limits.allowed) throw new V2DomainError("FILE_REQUEST_UNAVAILABLE", "File request is unavailable", 410);
  if (input.fileCount > limits.maxFilesPerSubmission || input.totalSizeBytes > Math.min(limits.maxSubmissionBytes, limits.availableBytes)) {
    throw new V2DomainError("SUBMISSION_LIMIT_EXCEEDED", "Submission exceeds request limits", 413);
  }
  const grown = await growRequestReservation(context, request, input.totalSizeBytes, limits.maxSubmissionBytes);
  const submissionToken = randomOpaqueToken();
  const now = context.now();
  const settings = await getSettings(context);
  const submission: FileRequestSubmissionV2 = {
    id: makeV2Id("sub"),
    requestId: request.id,
    ownerId: request.ownerId,
    tokenHash: hashOpaqueToken(submissionToken, context.config.tokenPepper),
    ...(input.submitterName ? { submitterName: input.submitterName } : {}),
    ...(submitterEmail ? { submitterEmail } : {}),
    ...(verified ? { submitterEmailVerified: true } : {}),
    fileCount: input.fileCount,
    totalSizeBytes: input.totalSizeBytes,
    fileIds: [],
    state: "RESERVED",
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    expiresAt: new Date(Math.min(new Date(request.expiresAt).getTime(), now.getTime() + settings.security.uploadSessionTtlHours * 3_600_000)).toISOString(),
  };
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.fileRequest, request.id);
    const fresh = (await context.repository.getRecord<FileRequestV2>(RECORD.fileRequest, request.id))?.data;
    const reservations = (await context.repository.listRecords<FileRequestSubmissionV2>(RECORD.submission, { ownerId: request.ownerId, status: ["RESERVED", "UPLOADING"] }))
      .filter((record) => record.data.requestId === request.id && new Date(record.data.expiresAt).getTime() > context.now().getTime()).length;
    if (!fresh || (fresh.maxSubmissions !== null && fresh.submissionCount + reservations >= fresh.maxSubmissions)) {
      throw new V2DomainError("SUBMISSION_LIMIT_REACHED", "Submission limit reached", 410);
    }
    if (grown) await putFileRequest(context, { ...fresh, ...grown, updatedAt: now.toISOString() });
    await context.repository.putRecord(RECORD.submission, submission.id, submission, {
      ownerId: request.ownerId,
      tokenHash: submission.tokenHash,
      status: submission.state,
      createdAt: submission.createdAt,
      updatedAt: submission.updatedAt,
    });
  });
  return { submission: publicSubmission(submission), submissionToken };
}

/** A request that follows the account may now accept more than was reserved at its creation: reserve the difference first. */
async function growRequestReservation(context: V2Context, request: FileRequestV2, requestedBytes: number, limit: number): Promise<Partial<FileRequestV2> | undefined> {
  if (requestedBytes <= request.maxSubmissionBytes || !request.creditHoldId) return undefined;
  const maxSubmissionBytes = Math.min(limit, anonymousSize(requestedBytes));
  const left = request.maxSubmissions === null ? null : Math.max(1, request.maxSubmissions - request.submissionCount);
  const amount = (bytes: number) => publicLinkReservationAmount(context, request.ownerId, bytes, filesDeleteAt(request), 0, left, receivedFilesGraceDays(request));
  const reservedCreditMicros = (request.reservedCreditMicros ?? 0) + Math.max(0, await amount(maxSubmissionBytes) - await amount(request.maxSubmissionBytes));
  await resizeCreditHold(context, request.creditHoldId, reservedCreditMicros, request.expiresAt);
  return { maxSubmissionBytes, reservedCreditMicros };
}

/** The sender gives up a deposit in progress (other files, keys lost with a closed tab): its place is free again at once. */
export async function releaseFileRequestSubmission(context: V2Context, token: string, submissionId: string, submissionToken: string): Promise<void> {
  const request = await fileRequestByToken(context, token);
  const invalid = () => new V2DomainError("SUBMISSION_INVALID", "Submission authorization is invalid", 403);
  let released!: FileRequestSubmissionV2;
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.submission, submissionId);
    const submission = (await context.repository.getRecord<FileRequestSubmissionV2>(RECORD.submission, submissionId))?.data;
    if (!submission || submission.requestId !== request.id || !verifyOpaqueToken(submissionToken, submission.tokenHash, context.config.tokenPepper)) throw invalid();
    if (!["RESERVED", "UPLOADING"].includes(submission.state)) throw invalid();
    released = { ...submission, state: "FAILED", updatedAt: context.now().toISOString() };
    await context.repository.putRecord(RECORD.submission, released.id, released, {
      ownerId: released.ownerId, tokenHash: released.tokenHash, status: released.state, createdAt: released.createdAt, updatedAt: released.updatedAt,
    });
  });
  await discardSubmissionUploads(context, released);
}

export async function completeFileRequestSubmission(
  context: V2Context,
  token: string,
  submissionId: string,
  submissionToken: string,
  fileIds: string[],
): Promise<FileRequestSubmissionV2> {
  const request = await fileRequestByToken(context, token);
  await assertFeature(context, "publicFileRequestSubmissionsEnabled", await getUser(context, request.ownerId));
  const record = await context.repository.getRecord<FileRequestSubmissionV2>(RECORD.submission, submissionId);
  if (!record || record.data.requestId !== request.id || !verifyOpaqueToken(submissionToken, record.data.tokenHash, context.config.tokenPepper)) {
    throw new V2DomainError("SUBMISSION_INVALID", "Submission authorization is invalid", 403);
  }
  assertNotExpired(record.data.expiresAt, "SUBMISSION_EXPIRED");
  const files = await sourceFiles(context, request.ownerId, "FILE_REQUEST", submissionId, fileIds);
  if (files.length !== record.data.fileCount || files.reduce((sum, file) => sum + file.sourceSizeBytes, 0) !== record.data.totalSizeBytes) {
    throw new V2DomainError("SUBMISSION_FILES_MISMATCH", "Completed files do not match the reservation", 409);
  }
  const completedAt = context.now().toISOString();
  let completed!: FileRequestSubmissionV2;
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.submission, submissionId);
    await context.repository.lockRecord(RECORD.fileRequest, request.id);
    const freshSubmission = (await context.repository.getRecord<FileRequestSubmissionV2>(RECORD.submission, submissionId))?.data;
    if (!freshSubmission || !["RESERVED", "UPLOADING"].includes(freshSubmission.state)) throw new V2DomainError("SUBMISSION_INVALID", "Submission is no longer active", 409);
    completed = { ...freshSubmission, fileIds, state: "COMPLETED", completedAt, updatedAt: completedAt };
    const fresh = (await context.repository.getRecord<FileRequestV2>(RECORD.fileRequest, request.id))?.data;
    if (!fresh || (fresh.maxSubmissions !== null && fresh.submissionCount >= fresh.maxSubmissions)) throw new V2DomainError("SUBMISSION_LIMIT_REACHED", "Submission limit reached", 410);
    await context.repository.putRecord(RECORD.submission, completed.id, completed, {
      ownerId: completed.ownerId,
      tokenHash: completed.tokenHash,
      status: completed.state,
      createdAt: completed.createdAt,
      updatedAt: completed.updatedAt,
    });
    await putFileRequest(context, { ...fresh, submissionCount: fresh.submissionCount + 1, updatedAt: completedAt });
  });
  if (request.maxSubmissions !== null && request.submissionCount + 1 >= request.maxSubmissions) {
    await releaseCreditHold(context, request.creditHoldId);
  }
  await writeAudit(context, request.ownerId, "file_request.received", "submission", submissionId, { fileCount: files.length });
  await notifyOwner(context, request.ownerId, "FILE_RECEIVED", {
    submitterName: completed.submitterName ?? completed.submitterEmail ?? t("Quelqu’un"),
    fileCount: files.length,
    requestLabel: request.label,
  });
  return completed;
}

export async function createGuestPass(
  context: V2Context,
  user: UserV2,
  input: Omit<GuestPassV2, "id" | "ownerId" | "tokenHash" | "status" | "createdAt" | "updatedAt" | "deleteFilesOnDownloadLimit" | "deleteFilesOnExpiry">,
) {
  await assertFeature(context, "guestPassesEnabled", user);
  await validateActivePublicLinkLimit(context, user, "guestPass");
  const ctx = await getEffectiveContext(context, user);
  if (!ctx.canCreateGuestPasses) throw new V2DomainError("GUEST_PASSES_FORBIDDEN", "Guest passes are disabled", 403);
  validateExpiry(context, input.expiresAt, ctx.maxShareExpiryDays);
  if (input.maxUploadBytes > ctx.maxTransferBytes || input.maxFiles > ctx.maxFilesPerTransfer) {
    throw new V2DomainError("GUEST_PASS_LIMIT_EXCEEDED", "Guest pass exceeds account limits", 400);
  }
  if (
    input.transferExpiryDays > ctx.maxShareExpiryDays ||
    (input.transferMaxDownloads === null && !ctx.canUseUnlimitedDownloads) ||
    (input.transferMaxDownloads !== null && ctx.maxDownloadsPerTransfer !== null && input.transferMaxDownloads > ctx.maxDownloadsPerTransfer)
  ) throw new V2DomainError("GUEST_PASS_TRANSFER_LIMIT_EXCEEDED", "Resulting transfer exceeds account limits", 400);
  await validateReceivingPolicy(context, user, input);
  const emails = await resolveLinkEmails(context, user, input);
  if (input.guestEmailLimit || input.allowGuestReceipt) await assertShareMail(context, user);
  if (input.allowGuestReceipt && !emails.restrictToRecipients) throw new V2DomainError("GUEST_RECEIPT_REQUIRES_RESERVED", "A receipt needs a link reserved to addresses", 400);
  const token = await uniquePublicLinkToken(context, user, RECORD.guestPass, input.linkLocale ?? "fr");
  const now = context.now().toISOString();
  const { recipientEmails: _recipients, restrictToRecipients: _restrict, emailRecipients: _email, ...terms } = input;
  const pass: GuestPassV2 = {
    ...terms,
    ...emails,
    deleteFilesOnDownloadLimit: true,
    deleteFilesOnExpiry: true,
    id: makeV2Id("gps"),
    ownerId: user.id,
    tokenHash: hashOpaqueToken(token, context.config.tokenPepper),
    status: "AVAILABLE",
    createdAt: now,
    updatedAt: now,
  };
  const reservation = await publicLinkReservation(
    context,
    user.id,
    pass.maxUploadBytes,
    new Date(context.now().getTime() + pass.transferExpiryDays * 86_400_000).toISOString(),
    pass.transferMaxDownloads,
    pass.maxSends ?? 1,
    pass.expiresAt,
  );
  if (reservation) {
    pass.creditHoldId = reservation.holdId;
    pass.reservedCreditMicros = reservation.amountMicros;
    pass.consumedCreditMicros = 0;
  }
  try {
    await context.repository.transaction(async () => {
      await context.repository.lockRecord(RECORD.user, user.id);
      const active = await context.repository.listRecords<GuestPassV2>(RECORD.guestPass, { ownerId: user.id, status: ["AVAILABLE", "CLAIMED"] });
      if (active.length >= ctx.maxActiveGuestPasses) throw new V2DomainError("ACTIVE_PUBLIC_LINK_LIMIT", "Active public link limit reached", 409);
      await putGuestPass(context, pass);
    });
  } catch (error) {
    await releaseCreditHold(context, pass.creditHoldId);
    throw error;
  }
  await writeAudit(context, user.id, "guest_pass.create", "guest_pass", pass.id, { expiresAt: pass.expiresAt, reserved: Boolean(pass.restrictToRecipients) });
  return { pass, token, emailed: await emailLink(context, user, pass, "pass", token) };
}

export async function patchGuestPass(
  context: V2Context,
  user: UserV2,
  id: string,
  patch: { [K in keyof Omit<GuestPassV2, "id" | "ownerId" | "tokenHash" | "createdAt" | "updatedAt">]?: Omit<GuestPassV2, "id" | "ownerId" | "tokenHash" | "createdAt" | "updatedAt">[K] | undefined },
): Promise<GuestPassV2> {
  const pass = await ownedGuestPass(context, user.id, id);
  // Revoking also stops a send in progress; anything else waits for it to end.
  if (pass.status !== "AVAILABLE" && !(pass.status === "CLAIMED" && patch.status === "REVOKED"))
    throw new V2DomainError("GUEST_PASS_LOCKED", "Claimed pass cannot be edited", 409);
  if (pass.status === "CLAIMED") {
    const revoked: GuestPassV2 = { ...pass, status: "REVOKED", updatedAt: context.now().toISOString() };
    await putGuestPass(context, revoked);
    await discardGuestClaimUploads(context, pass);
    await releaseCreditHold(context, pass.creditHoldId);
    await writeAudit(context, user.id, "guest_pass.revoke", "guest_pass", pass.id);
    return revoked;
  }
  const ctx = await getEffectiveContext(context, user);
  if (patch.expiresAt) validateExpiry(context, patch.expiresAt, ctx.maxShareExpiryDays);
  const updated: GuestPassV2 = { ...pass, ...(definedPatch(patch) as Partial<GuestPassV2>), updatedAt: context.now().toISOString() };
  // Closing a link is always allowed, also when the account limits were lowered below it.
  if (updated.status === "AVAILABLE") {
    if (
      updated.maxUploadBytes > ctx.maxTransferBytes ||
      updated.maxFiles > ctx.maxFilesPerTransfer ||
      updated.transferExpiryDays > ctx.maxShareExpiryDays ||
      (updated.transferMaxDownloads === null && !ctx.canUseUnlimitedDownloads) ||
      (updated.transferMaxDownloads !== null && ctx.maxDownloadsPerTransfer !== null && updated.transferMaxDownloads > ctx.maxDownloadsPerTransfer)
    ) throw new V2DomainError("GUEST_PASS_LIMIT_EXCEEDED", "Guest pass exceeds account limits", 400);
    await validateReceivingPolicy(context, user, updated);
  }
  if (patch.recipientEmails || patch.restrictToRecipients !== undefined || patch.emailRecipients !== undefined)
    Object.assign(updated, { recipientEmails: undefined, restrictToRecipients: undefined, emailRecipients: undefined }, await resolveLinkEmails(context, user, updated));
  // Same conditions as at creation: they may have changed since, and so may the reserved addresses.
  if (updated.status === "AVAILABLE") {
    if (patch.guestEmailLimit || patch.allowGuestReceipt) await assertShareMail(context, user);
    if (updated.allowGuestReceipt && !updated.restrictToRecipients) throw new V2DomainError("GUEST_RECEIPT_REQUIRES_RESERVED", "A receipt needs a link reserved to addresses", 400);
  }
  updated.deleteFilesOnDownloadLimit = true;
  updated.deleteFilesOnExpiry = true;
  const sendsLeft = Math.max(1, (updated.maxSends ?? 1) - (updated.sendCount ?? 0));
  if (updated.status !== "AVAILABLE") {
    await releaseCreditHold(context, updated.creditHoldId);
  } else if (updated.creditHoldId && (patch.maxUploadBytes !== undefined || patch.transferExpiryDays !== undefined || patch.transferMaxDownloads !== undefined || patch.maxSends !== undefined)) {
    const pricingEnd = new Date(context.now().getTime() + updated.transferExpiryDays * 86_400_000).toISOString();
    const amount = await publicLinkReservationAmount(context, updated.ownerId, updated.maxUploadBytes, pricingEnd, updated.transferMaxDownloads, sendsLeft);
    await resizeCreditHold(context, updated.creditHoldId, amount, updated.expiresAt);
    updated.reservedCreditMicros = amount;
  }
  await putGuestPass(context, updated);
  await writeAudit(context, user.id, updated.status === "REVOKED" ? "guest_pass.revoke" : "guest_pass.update", "guest_pass", updated.id);
  return updated;
}

export async function publicGuestPass(context: V2Context, token: string, accessToken?: string) {
  await assertFeature(context, "publicGuestPassClaimsEnabled");
  const pass = await guestPassByToken(context, token, false);
  const owner = await getUser(context, pass.ownerId);
  await assertFeature(context, "publicGuestPassClaimsEnabled", owner);
  const limits = await guestPassLimits(context, pass, owner);
  if (!limits.allowed) throw new V2DomainError("GUEST_PASS_UNAVAILABLE", "Guest pass is unavailable", 410);
  const locked = await lockedLink(context, pass, accessToken);
  if (locked) return ["AVAILABLE", "CLAIMED"].includes(pass.status) ? locked : { ...locked, status: pass.status };
  // A lapsed claim frees the link (claimGuestPass accepts a new one): say so instead of "in use".
  const lapsed = pass.status === "CLAIMED" && (!pass.claimExpiresAt || new Date(pass.claimExpiresAt).getTime() <= context.now().getTime());
  return {
    id: pass.id,
    label: pass.label,
    status: lapsed ? "AVAILABLE" as const : pass.status,
    expiresAt: pass.expiresAt,
    ...(await closedForSpace(context, limits.availableBytes)),
    maxUploadBytes: Math.min(limits.maxUploadBytes, limits.availableBytes),
    maxFileBytes: limits.maxFileBytes,
    maxFiles: limits.maxFiles,
    expiryDays: limits.expiryDays,
    maxDownloads: limits.maxDownloads,
    sendsLeft: Math.max(0, (pass.maxSends ?? 1) - (pass.sendCount ?? 0)),
    allowGuestExpiry: pass.allowGuestExpiry ?? false,
    allowGuestDownloads: pass.allowGuestDownloads ?? false,
    allowGuestMessage: pass.allowGuestMessage ?? true,
    ...(await guestMailRights(context, pass, owner)),
    encryptionPolicy: limits.encryptionPolicy,
    integrityPolicy: limits.integrityPolicy,
    requiredIntegrityMode: limits.requiredIntegrityMode,
    zipAllowed: limits.zipAllowed,
    allowRecipientEmail: pass.allowRecipientEmail,
  };
}

/** What the link promised, as long as the service and its owner may still do it. */
async function guestMailRights(context: V2Context, pass: GuestPassV2, owner: UserV2) {
  const usable = (pass.guestEmailLimit || pass.allowGuestReceipt) && (await assertShareMail(context, owner).then(() => true, () => false));
  return { guestEmailLimit: usable ? pass.guestEmailLimit ?? 0 : 0, allowGuestReceipt: Boolean(usable && pass.allowGuestReceipt && pass.restrictToRecipients) };
}

export async function claimGuestPass(context: V2Context, token: string, input: { fileCount: number; totalSizeBytes: number }, accessToken?: string) {
  await assertFeature(context, "publicGuestPassClaimsEnabled");
  const candidate = await guestPassByToken(context, token, false);
  const claimedEmail = await assertLinkAccess(context, candidate, accessToken);
  const owner = await getUser(context, candidate.ownerId);
  await assertFeature(context, "publicGuestPassClaimsEnabled", owner);
  const lapsed = candidate.status === "CLAIMED" && candidate.claimExpiresAt && new Date(candidate.claimExpiresAt).getTime() <= context.now().getTime();
  if (lapsed) await discardGuestClaimUploads(context, candidate);
  const limits = await guestPassLimits(context, candidate, lapsed ? await getUser(context, candidate.ownerId) : owner);
  if (!limits.allowed) throw new V2DomainError("GUEST_PASS_UNAVAILABLE", "Guest pass is unavailable", 410);
  if (input.fileCount > limits.maxFiles || input.totalSizeBytes > Math.min(limits.maxUploadBytes, limits.availableBytes))
    throw new V2DomainError("GUEST_PASS_LIMIT_EXCEEDED", "Upload exceeds guest pass limits", 413);
  const grown = await growGuestReservation(context, candidate, {
    maxUploadBytes: input.totalSizeBytes > candidate.maxUploadBytes ? Math.min(limits.maxUploadBytes, anonymousSize(input.totalSizeBytes)) : candidate.maxUploadBytes,
    transferExpiryDays: Math.max(candidate.transferExpiryDays, limits.expiryDays),
    transferMaxDownloads: candidate.transferMaxDownloads === null || limits.maxDownloads === null ? null : Math.max(candidate.transferMaxDownloads, limits.maxDownloads),
  });
  return context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.guestPass, candidate.id);
    const pass = (await context.repository.getRecord<GuestPassV2>(RECORD.guestPass, candidate.id))?.data;
    if (!pass || pass.tokenHash !== candidate.tokenHash) throw new V2DomainError("GUEST_PASS_UNAVAILABLE", "Guest pass is unavailable", 410);
    if (pass.status === "CLAIMED" && pass.claimExpiresAt && new Date(pass.claimExpiresAt).getTime() > context.now().getTime()) {
      throw new V2DomainError("GUEST_PASS_ALREADY_CLAIMED", "Guest pass is already in use", 409);
    }
    if (!["AVAILABLE", "CLAIMED"].includes(pass.status)) throw new V2DomainError("GUEST_PASS_UNAVAILABLE", "Guest pass is unavailable", 410);
    const settings = await getSettings(context);
    const claimToken = randomOpaqueToken();
    const claimedAt = context.now().toISOString();
    const claimed: GuestPassV2 = {
      ...pass,
      ...grown,
      status: "CLAIMED",
      claimTokenHash: hashOpaqueToken(claimToken, context.config.tokenPepper),
      claimExpiresAt: new Date(context.now().getTime() + settings.security.guestClaimTtlMinutes * 60_000).toISOString(),
      claimedAt,
      ...(claimedEmail ? { claimedEmail } : {}),
      claimedFileCount: input.fileCount,
      claimedTotalSizeBytes: input.totalSizeBytes,
      updatedAt: claimedAt,
    };
    await putGuestPass(context, claimed);
    return { claimExpiresAt: claimed.claimExpiresAt, claimToken };
  });
}

/** A link that follows the account may now accept more than was reserved at its creation: reserve the difference first. */
async function growGuestReservation(context: V2Context, pass: GuestPassV2, target: Pick<GuestPassV2, "maxUploadBytes" | "transferExpiryDays" | "transferMaxDownloads">): Promise<Partial<GuestPassV2>> {
  const unchanged = target.maxUploadBytes === pass.maxUploadBytes && target.transferExpiryDays === pass.transferExpiryDays && target.transferMaxDownloads === pass.transferMaxDownloads;
  if (unchanged || !pass.creditHoldId) return {};
  const endAfter = (days: number) => new Date(context.now().getTime() + days * 86_400_000).toISOString();
  const sendsLeft = Math.max(1, (pass.maxSends ?? 1) - (pass.sendCount ?? 0));
  const amount = (terms: typeof target) => publicLinkReservationAmount(context, pass.ownerId, terms.maxUploadBytes, endAfter(terms.transferExpiryDays), terms.transferMaxDownloads, sendsLeft);
  const reservedCreditMicros = (pass.reservedCreditMicros ?? 0) + Math.max(0, await amount(target) - await amount(pass));
  await resizeCreditHold(context, pass.creditHoldId, reservedCreditMicros, later(endAfter(target.transferExpiryDays), pass.expiresAt));
  return { ...target, reservedCreditMicros };
}

/** The guest gives up the send in progress (other files, keys lost with a closed tab): the link is free again at once. */
export async function releaseGuestClaim(context: V2Context, token: string, claimToken: string): Promise<void> {
  const pass = await guestPassByToken(context, token, true);
  if (!pass.claimTokenHash || !verifyOpaqueToken(claimToken, pass.claimTokenHash, context.config.tokenPepper)) throw new V2DomainError("GUEST_CLAIM_INVALID", "Guest claim is invalid", 403);
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.guestPass, pass.id);
    const fresh = (await context.repository.getRecord<GuestPassV2>(RECORD.guestPass, pass.id))?.data;
    if (!fresh || fresh.status !== "CLAIMED" || fresh.claimTokenHash !== pass.claimTokenHash) throw new V2DomainError("GUEST_CLAIM_INVALID", "Guest claim is invalid", 403);
    await putGuestPass(context, freedGuestPass(context, fresh));
  });
  await discardGuestClaimUploads(context, pass);
}

function freedGuestPass(context: V2Context, pass: GuestPassV2): GuestPassV2 {
  const free: GuestPassV2 = { ...pass, status: "AVAILABLE", updatedAt: context.now().toISOString() };
  delete free.claimTokenHash;
  delete free.claimExpiresAt;
  delete free.claimedAt;
  delete free.claimedEmail;
  delete free.claimedFileCount;
  delete free.claimedTotalSizeBytes;
  return free;
}

const later = (left: string, right: string) => new Date(left).getTime() >= new Date(right).getTime() ? left : right;

export async function completeGuestPass(
  context: V2Context,
  token: string,
  claimToken: string,
  input: {
    fileIds: string[];
    recipientEmail?: string | undefined;
    message?: string | undefined;
    expiryDays?: number | undefined;
    maxDownloads?: number | null | undefined;
    receipt?: boolean | undefined;
    security: { shareWrappedCek?: string | undefined; wrapAlgorithm?: string | undefined; wrappedFileKeys?: Array<{ fileId: string; shareWrappedCek: string; wrapAlgorithm: string }> | undefined; ownerWrappedShareSecret?: string | undefined };
  },
) {
  await assertFeature(context, "publicGuestPassClaimsEnabled");
  const pass = await guestPassByToken(context, token, true);
  const owner = await getUser(context, pass.ownerId);
  await assertFeature(context, "publicGuestPassClaimsEnabled", owner);
  if (!pass.claimTokenHash || !verifyOpaqueToken(claimToken, pass.claimTokenHash, context.config.tokenPepper)) throw new V2DomainError("GUEST_CLAIM_INVALID", "Guest claim is invalid", 403);
  if (!pass.claimExpiresAt) throw new V2DomainError("GUEST_CLAIM_INVALID", "Guest claim is invalid", 403);
  assertNotExpired(pass.claimExpiresAt, "GUEST_CLAIM_EXPIRED");
  if (input.recipientEmail && !pass.allowRecipientEmail) throw new V2DomainError("RECIPIENT_EMAIL_FORBIDDEN", "Recipient email is disabled", 403);
  const limits = await guestPassLimits(context, pass, owner);
  if (input.message && pass.allowGuestMessage === false) throw new V2DomainError("GUEST_CHOICE_FORBIDDEN", "This link does not accept a message", 403);
  if (input.expiryDays !== undefined && (!pass.allowGuestExpiry || input.expiryDays > limits.expiryDays))
    throw new V2DomainError("GUEST_CHOICE_FORBIDDEN", "This duration is not allowed by the link", 403);
  if (input.maxDownloads !== undefined && (!pass.allowGuestDownloads || (limits.maxDownloads !== null && (input.maxDownloads === null || input.maxDownloads > limits.maxDownloads))))
    throw new V2DomainError("GUEST_CHOICE_FORBIDDEN", "This download count is not allowed by the link", 403);
  const mail = await guestMailRights(context, pass, owner);
  const receiptEmail = mail.allowGuestReceipt ? pass.claimedEmail : undefined;
  if (input.receipt && !receiptEmail) throw new V2DomainError("GUEST_CHOICE_FORBIDDEN", "This link does not allow receipts", 403);
  const access = mail.guestEmailLimit || receiptEmail ? guestMailAccess(context) : undefined;
  const maxDownloads = input.maxDownloads === undefined ? limits.maxDownloads : input.maxDownloads;
  await validateTransferPolicy(context, owner, { maxDownloads });
  const files = await sourceFiles(context, pass.ownerId, "GUEST_PASS", pass.id, input.fileIds);
  validateWrappedFileKeys(files, input.security);
  if (
    // The claim was checked against the limits of the moment: the files must match it exactly.
    files.length !== pass.claimedFileCount ||
    files.reduce((sum, file) => sum + file.sourceSizeBytes, 0) !== pass.claimedTotalSizeBytes ||
    files.some((file) => file.createdAt < pass.claimedAt!)
  ) {
    throw new V2DomainError("GUEST_PASS_LIMIT_EXCEEDED", "Files exceed guest pass limits", 413);
  }
  const expiresAt = new Date(context.now().getTime() + (input.expiryDays ?? limits.expiryDays) * 86_400_000).toISOString();
  const lastSend = (pass.sendCount ?? 0) + 1 >= (pass.maxSends ?? 1);
  // Never keep a copy of the share key for the link owner, even if a client offers one.
  const { ownerWrappedShareSecret: _ownerSecret, ...security } = input.security;
  let result!: Awaited<ReturnType<typeof createTransferRecord>>;
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.guestPass, pass.id);
    await context.repository.lockRecord(RECORD.user, pass.ownerId);
    const fresh = (await context.repository.getRecord<GuestPassV2>(RECORD.guestPass, pass.id))?.data;
    if (!fresh || fresh.status !== "CLAIMED" || fresh.claimTokenHash !== pass.claimTokenHash) {
      throw new V2DomainError("GUEST_PASS_ALREADY_CONSUMED", "Guest pass has already been consumed", 409);
    }
    const ctx = await getEffectiveContext(context, owner);
    const activeTransfers = await context.repository.listRecords<TransferV2>(RECORD.transfer, { ownerId: fresh.ownerId, status: "ACTIVE" });
    if (activeTransfers.length >= ctx.maxActiveTransfers) throw new V2DomainError("ACTIVE_TRANSFER_LIMIT", "Active transfer limit reached", 409);
    result = await createTransferRecord(context, fresh.ownerId, input.fileIds, {
      label: fresh.label,
      message: input.message,
      expiresAt,
      maxDownloads,
      security,
      linkLocale: fresh.linkLocale ?? "fr",
      deleteFilesOnDownloadLimit: true,
      deleteFilesOnExpiry: true,
      receipt: Boolean(input.receipt),
    }, true, fresh.id, access ? {
      guestMailTokenHash: access.guestMailTokenHash,
      guestEmailLimit: mail.guestEmailLimit,
      ...(receiptEmail ? { guestReceiptEmail: receiptEmail } : {}),
    } : {});
    const consumedAt = context.now().toISOString();
    await putGuestPass(context, {
      ...(lastSend ? { ...fresh, status: "CONSUMED" as const } : freedGuestPass(context, fresh)),
      sendCount: (fresh.sendCount ?? 0) + 1,
      consumedAt,
      transferId: result.transfer.id,
      updatedAt: consumedAt,
    });
  });
  if (lastSend) await releaseCreditHold(context, pass.creditHoldId);
  return { ...result, recipientEmail: input.recipientEmail, mailToken: access?.mailToken };
}

async function createTransferRecord(
  context: V2Context,
  ownerId: string,
  fileIds: string[],
  input: {
    label?: string | undefined;
    expiresAt: string;
    maxDownloads: number | null;
    message?: string | undefined;
    security: { shareWrappedCek?: string | undefined; wrapAlgorithm?: string | undefined; wrappedFileKeys?: Array<{ fileId: string; shareWrappedCek: string; wrapAlgorithm: string }> | undefined; ownerWrappedShareSecret?: string | undefined };
    costEstimateId?: string | undefined;
    deleteFilesOnDownloadLimit: boolean;
    deleteFilesOnExpiry: boolean;
    linkLocale: string;
    receipt?: boolean | undefined;
  },
  createdByGuest: boolean,
  guestPassId?: string,
  guestMail: Pick<TransferV2, "guestEmailLimit" | "guestReceiptEmail" | "guestMailTokenHash"> = {},
) {
  const token = await uniquePublicLinkToken(context, await getUser(context, ownerId), RECORD.transfer, input.linkLocale);
  const now = context.now().toISOString();
  const transfer: TransferV2 = {
    id: makeV2Id("trn"),
    ownerId,
    tokenHash: hashOpaqueToken(token, context.config.tokenPepper),
    linkLocale: input.linkLocale,
    fileIds,
    ...(input.label ? { label: input.label } : {}),
    ...(input.message ? { message: input.message } : {}),
    status: "ACTIVE",
    expiresAt: input.expiresAt,
    maxDownloads: input.maxDownloads,
    downloadCount: 0,
    ...(input.security.shareWrappedCek ? { shareWrappedCek: input.security.shareWrappedCek } : {}),
    ...(input.security.wrapAlgorithm ? { wrapAlgorithm: input.security.wrapAlgorithm } : {}),
    ...(input.security.wrappedFileKeys ? { wrappedFileKeys: input.security.wrappedFileKeys } : {}),
    ...(input.security.ownerWrappedShareSecret ? { ownerWrappedShareSecret: input.security.ownerWrappedShareSecret } : {}),
    createdByGuest,
    ...(guestPassId ? { guestPassId } : {}),
    ...(input.receipt !== undefined ? { receipt: input.receipt } : {}),
    ...guestMail,
    ...(input.costEstimateId ? { costEstimateId: input.costEstimateId } : {}),
    deleteFilesOnDownloadLimit: input.deleteFilesOnDownloadLimit,
    deleteFilesOnExpiry: input.deleteFilesOnExpiry,
    createdAt: now,
    updatedAt: now,
  };
  await putTransfer(context, transfer);
  return { transfer, token };
}

export function assertNotBlocked(link: { blockedAt?: string }): void {
  if (link.blockedAt) throw new V2DomainError("LINK_BLOCKED", "This link was blocked by the administration", 410);
}

async function transferByToken(context: V2Context, token: string): Promise<TransferV2> {
  const record = await context.repository.findByTokenHash<TransferV2>(RECORD.transfer, hashOpaqueToken(token, context.config.tokenPepper));
  if (!record) throw new V2DomainError("TRANSFER_NOT_FOUND", "Transfer not found", 404);
  assertNotBlocked(record.data);
  if (record.data.status === "REVOKED") throw new V2DomainError("TRANSFER_REVOKED", "Transfer revoked", 410);
  if (record.data.status === "EXPIRED" || record.data.status === "DELETED")
    throw new V2DomainError("TRANSFER_EXPIRED", "Transfer expired", 410);
  await assertOwnerActive(context, record.data.ownerId);
  assertNotExpired(record.data.expiresAt, "TRANSFER_EXPIRED");
  return record.data;
}

/** The link behind a public address, for the routes that send and check its codes. */
export const reservedLinkByToken = (context: V2Context, kind: "request" | "pass", token: string): Promise<FileRequestV2 | GuestPassV2> =>
  kind === "request" ? fileRequestByToken(context, token) : guestPassByToken(context, token, false);

async function fileRequestByToken(context: V2Context, token: string): Promise<FileRequestV2> {
  const record = await context.repository.findByTokenHash<FileRequestV2>(RECORD.fileRequest, hashOpaqueToken(token, context.config.tokenPepper));
  if (!record || record.data.status !== "ACTIVE") throw new V2DomainError("FILE_REQUEST_NOT_FOUND", "File request not found", 404);
  assertNotBlocked(record.data);
  await assertOwnerActive(context, record.data.ownerId);
  assertNotExpired(record.data.expiresAt, "FILE_REQUEST_EXPIRED");
  if (record.data.maxSubmissions !== null && record.data.submissionCount >= record.data.maxSubmissions) throw new V2DomainError("SUBMISSION_LIMIT_REACHED", "Submission limit reached", 410);
  return record.data;
}

async function guestPassByToken(context: V2Context, token: string, claimed: boolean): Promise<GuestPassV2> {
  const record = await context.repository.findByTokenHash<GuestPassV2>(RECORD.guestPass, hashOpaqueToken(token, context.config.tokenPepper));
  if (!record) throw new V2DomainError("GUEST_PASS_NOT_FOUND", "Guest pass not found", 404);
  assertNotBlocked(record.data);
  await assertOwnerActive(context, record.data.ownerId);
  assertNotExpired(record.data.expiresAt, "GUEST_PASS_EXPIRED");
  if (claimed && record.data.status !== "CLAIMED") throw new V2DomainError("GUEST_PASS_NOT_CLAIMED", "Guest pass is not claimed", 409);
  return record.data;
}

async function ownedFiles(context: V2Context, ownerId: string, ids: string[]): Promise<StoredFileV2[]> {
  const unique = [...new Set(ids)];
  if (unique.length !== ids.length) throw new V2DomainError("DUPLICATE_FILE", "File list contains duplicates", 400);
  const files = await Promise.all(unique.map(async (id) => (await context.repository.getRecord<StoredFileV2>(RECORD.file, id))?.data));
  if (files.some((file) => !file || file.ownerId !== ownerId || file.status !== "AVAILABLE")) throw new V2DomainError("FILE_NOT_FOUND", "One or more files are unavailable", 404);
  return files as StoredFileV2[];
}

async function sourceFiles(
  context: V2Context,
  ownerId: string,
  sourceKind: StoredFileV2["sourceKind"],
  sourceId: string,
  ids: string[],
): Promise<StoredFileV2[]> {
  const files = await ownedFiles(context, ownerId, ids);
  if (files.some((file) => file.sourceKind !== sourceKind || file.sourceId !== sourceId)) throw new V2DomainError("FILE_SOURCE_INVALID", "Files do not belong to this public upload", 403);
  return files;
}

async function ownedTransfer(context: V2Context, ownerId: string, id: string): Promise<TransferV2> {
  const transfer = (await context.repository.getRecord<TransferV2>(RECORD.transfer, id))?.data;
  if (!transfer || transfer.ownerId !== ownerId || transfer.status === "DELETED") throw new V2DomainError("TRANSFER_NOT_FOUND", "Transfer not found", 404);
  return transfer;
}

async function ownedFileRequest(context: V2Context, ownerId: string, id: string): Promise<FileRequestV2> {
  const request = (await context.repository.getRecord<FileRequestV2>(RECORD.fileRequest, id))?.data;
  if (!request || request.ownerId !== ownerId || request.status === "DELETED") throw new V2DomainError("FILE_REQUEST_NOT_FOUND", "File request not found", 404);
  return request;
}

async function ownedGuestPass(context: V2Context, ownerId: string, id: string): Promise<GuestPassV2> {
  const pass = (await context.repository.getRecord<GuestPassV2>(RECORD.guestPass, id))?.data;
  if (!pass || pass.ownerId !== ownerId) throw new V2DomainError("GUEST_PASS_NOT_FOUND", "Guest pass not found", 404);
  return pass;
}

function validateExpiry(context: V2Context, expiresAt: string, maxDays: number): void {
  const timestamp = new Date(expiresAt).getTime();
  const now = context.now().getTime();
  if (timestamp <= now || timestamp > now + maxDays * 86_400_000) throw new V2DomainError("INVALID_EXPIRY", "Expiration exceeds account policy", 400);
}

async function putTransfer(context: V2Context, transfer: TransferV2): Promise<void> {
  await context.repository.putRecord(RECORD.transfer, transfer.id, transfer, {
    ownerId: transfer.ownerId,
    tokenHash: transfer.tokenHash,
    status: transfer.status,
    createdAt: transfer.createdAt,
    updatedAt: transfer.updatedAt,
  });
}

async function uniquePublicLinkToken(
  context: V2Context,
  owner: UserV2,
  recordType: string,
  locale: string,
): Promise<string> {
  const format = (await getEffectiveContext(context, owner)).sharingPolicy.publicLinkFormat ?? "WORDS";
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const token = generatePublicLinkToken(locale, format);
    const hash = hashOpaqueToken(token, context.config.tokenPepper);
    if (!(await context.repository.findByTokenHash(recordType, hash))) return token;
  }
  throw new V2DomainError(
    "PUBLIC_LINK_TOKEN_COLLISION",
    "Unable to allocate a unique public link",
    503,
  );
}

async function putDownload(context: V2Context, session: DownloadSessionV2, ownerId: string): Promise<void> {
  await context.repository.putRecord(RECORD.download, session.id, session, {
    ownerId,
    status: session.state,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  });
}

async function putFileRequest(context: V2Context, request: FileRequestV2): Promise<void> {
  await context.repository.putRecord(RECORD.fileRequest, request.id, request, {
    ownerId: request.ownerId,
    tokenHash: request.tokenHash,
    status: request.status,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
  });
}

async function putGuestPass(context: V2Context, pass: GuestPassV2): Promise<void> {
  await context.repository.putRecord(RECORD.guestPass, pass.id, pass, {
    ownerId: pass.ownerId,
    tokenHash: pass.tokenHash,
    status: pass.status,
    createdAt: pass.createdAt,
    updatedAt: pass.updatedAt,
  });
}

export async function cleanupTransferFiles(context: V2Context, transfer: TransferV2, reason: string): Promise<number> {
  let deleted = 0;
  for (const fileId of transfer.fileIds) {
    try {
      await deleteFile(context, transfer.ownerId, fileId);
      deleted += 1;
    } catch (error) {
      if (!(error instanceof V2DomainError) || !["FILE_IN_ACTIVE_TRANSFER", "FILE_NOT_FOUND"].includes(error.code)) throw error;
    }
  }
  const latest = (await context.repository.getRecord<TransferV2>(RECORD.transfer, transfer.id))?.data;
  if (latest) await putTransfer(context, { ...latest, cleanupCompletedAt: context.now().toISOString(), updatedAt: context.now().toISOString() });
  await writeAudit(context, transfer.ownerId, "transfer.cleanup", "transfer", transfer.id, { reason, deleted });
  return deleted;
}

function publicSubmission(submission: FileRequestSubmissionV2) {
  const { tokenHash: _token, ...safe } = submission;
  return safe;
}

async function publicLinkReservation(
  context: V2Context,
  ownerId: string,
  maxBytes: number,
  pricingEnd: string,
  maxDownloads: number | null,
  occurrenceCount: number | null,
  linkExpiresAt = pricingEnd,
  graceDays = 0,
): Promise<{ holdId: string; amountMicros: number } | undefined> {
  const amountMicros = await publicLinkReservationAmount(context, ownerId, maxBytes, pricingEnd, maxDownloads, occurrenceCount, graceDays);
  if (amountMicros <= 0) return undefined;
  const holdId = makeV2Id("holdref");
  const hold = await createCreditHold(context, ownerId, amountMicros, {
    referenceType: "public_link",
    referenceId: holdId,
    // The reservation must outlive the link itself, which may be used on its last day.
    expiresAt: later(pricingEnd, linkExpiresAt),
  });
  return hold ? { holdId: hold.id, amountMicros } : undefined;
}

async function publicLinkReservationAmount(
  context: V2Context,
  ownerId: string,
  maxBytes: number,
  pricingEnd: string,
  maxDownloads: number | null,
  occurrenceCount: number | null,
  graceDays = 0,
): Promise<number> {
  const settings = await getSettings(context);
  if (!settings.creditCatalog.enabled) return 0;
  const count = occurrenceCount ?? settings.creditCatalog.publicLinkUnlimitedReserveCount;
  const expiryDays = Math.max(1, Math.ceil((new Date(pricingEnd).getTime() - context.now().getTime()) / 86_400_000));
  // The capacity may only be reachable with several files: price it in files the account accepts.
  const limits = await getLimits(context, await getUser(context, ownerId));
  const files: Array<{ sizeBytes: number }> = [];
  for (let left = maxBytes; left > 0 && files.length < limits.maxFilesPerTransfer; left -= limits.maxFileSizeBytes)
    files.push({ sizeBytes: Math.min(left, limits.maxFileSizeBytes) });
  const estimate = await createEstimate(context, ownerId, {
    files,
    expiryDays,
    graceDays,
    maxDownloads,
  });
  await context.repository.deleteRecord(RECORD.estimate, estimate.id);
  return estimate.maximumLifecycleMicros * count;
}

async function assertOwnerActive(context: V2Context, ownerId: string): Promise<void> {
  const owner = (await context.repository.getRecord<UserV2>(RECORD.user, ownerId))?.data;
  if (!owner || owner.status !== "ACTIVE") throw new V2DomainError("OWNER_UNAVAILABLE", "Resource owner is unavailable", 410);
}

async function getOwnerPublicKey(context: V2Context, ownerId: string): Promise<string | undefined> {
  const owner = (await context.repository.getRecord<UserV2>(RECORD.user, ownerId))?.data;
  return owner?.ownerKeyVault?.publicKeySpki;
}

function definedPatch<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as Partial<T>;
}

function validateWrappedFileKeys(
  files: StoredFileV2[],
  security: {
    shareWrappedCek?: string | undefined;
    wrappedFileKeys?: Array<{ fileId: string; shareWrappedCek: string; wrapAlgorithm: string }> | undefined;
  },
): void {
  const encrypted = files.filter((file) => file.encrypted);
  if (encrypted.length === 0) return;
  if (encrypted.length === 1 && security.shareWrappedCek) return;
  const keys = security.wrappedFileKeys ?? [];
  const byFile = new Map(keys.map((entry) => [entry.fileId, entry]));
  if (byFile.size !== keys.length || encrypted.some((file) => !byFile.has(file.id)) || keys.some((entry) => !files.some((file) => file.id === entry.fileId && file.encrypted))) {
    throw new V2DomainError("WRAPPED_FILE_KEYS_INVALID", "Each encrypted file requires exactly one wrapped content key", 400);
  }
}

async function validateTransferEstimate(
  context: V2Context,
  ownerId: string,
  files: StoredFileV2[],
  requestedEstimateId: string | undefined,
  expiresAt: string,
  maxDownloads: number | null,
): Promise<import("@s3aled/domain").CostEstimateV2 | undefined> {
  const settings = await getSettings(context);
  if (!settings.creditCatalog.enabled) return undefined;
  const estimateIds = [...new Set(files.map((file) => file.costEstimateId).filter((id): id is string => Boolean(id)))];
  const estimateId = requestedEstimateId ?? (estimateIds.length === 1 ? estimateIds[0] : undefined);
  if (!estimateId || estimateIds.length !== 1 || estimateIds[0] !== estimateId || files.some((file) => file.costEstimateId !== estimateId)) {
    throw new V2DomainError("TRANSFER_COST_ESTIMATE_REQUIRED", "All files in a priced transfer must use the same server quote", 409);
  }
  const estimate = (await context.repository.getRecord<import("@s3aled/domain").CostEstimateV2>(RECORD.estimate, estimateId))?.data;
  const totalBytes = files.reduce((sum, file) => sum + file.sourceSizeBytes, 0);
  if (!estimate || estimate.ownerId !== ownerId || estimate.fileCount !== files.length || estimate.totalBytes !== totalBytes) {
    throw new V2DomainError("TRANSFER_COST_ESTIMATE_MISMATCH", "Transfer files do not match the quoted group", 409);
  }
  const latestAllowedExpiry = context.now().getTime() + estimate.expiryDays * 86_400_000 + 60_000;
  if (new Date(expiresAt).getTime() > latestAllowedExpiry || maxDownloads !== estimate.maxDownloads) {
    throw new V2DomainError("TRANSFER_COST_POLICY_MISMATCH", "Expiration or download limit differs from the accepted quote", 409);
  }
  return estimate;
}

/**
 * RFC 6266 attachment header for a signed GET. The name comes from the uploader, so quotes and control
 * characters are stripped (header injection) and non-ASCII names travel in filename* (RFC 5987).
 */
export function attachmentDisposition(name: string): string {
  const clean = name.replace(/[\u0000-\u001f\u007f"\\]/g, "").trim() || "download";
  const ascii = clean.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\x20-\x7e]/g, "_");
  const encoded = encodeURIComponent(clean).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
