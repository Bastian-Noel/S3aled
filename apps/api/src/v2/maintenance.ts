import type {
  FileRequestSubmissionV2,
  FileRequestV2,
  GuestPassV2,
  PasswordResetV2,
  NotificationJobV2,
  SessionV2,
  TransferV2,
  UploadSessionV2,
  DownloadSessionV2,
  StoredFileV2,
  AuditEventV2,
  CostEstimateV2,
  CreditLedgerEntryV2,
  UserV2,
} from "@s3aled/domain";
import {
  getSettings,
  RECORD,
  releaseCreditHold,
  revokeSession,
  type V2Context,
  isBootstrapRequired,
  SETUP_PENDING_KEY,
} from "./core.js";
import { checkService } from "./admin-alerts.js";
import { abortUpload, discardGuestClaimUploads } from "./uploads.js";
import { connectedStorages, storageFor } from "./storage-registry.js";
import { cleanupTransferFiles, completeExpiredNativeDownload } from "./sharing.js";
import { filesDeleteAt, purgeFinishedRecords } from "./retention.js";
import {
  emitProfileAutomationEvent,
  runProfileAutomations,
} from "./profile-automations.js";

export async function runMaintenance(context: V2Context) {
  const now = context.now().getTime();
  const settings = await getSettings(context);
  let expiredSessions = 0;
  let expiredUploads = 0;
  let expiredLinks = 0;
  let releasedClaims = 0;
  let purgedAuditEvents = 0;
  let recoveredNotifications = 0;
  let forgottenTransferDetails = 0;
  let purgedTransferHistory = 0;

  for (const record of await context.repository.listRecords<SessionV2>(
    RECORD.session,
    { status: "ACTIVE" },
  )) {
    if (new Date(record.data.expiresAt).getTime() <= now) {
      await revokeSession(context, record.data);
      expiredSessions += 1;
    }
  }

  for (const record of await context.repository.listRecords<UploadSessionV2>(
    RECORD.upload,
    {
      status: ["RESERVED", "UPLOADING", "VERIFYING", "FAILED"],
    },
  )) {
    if (new Date(record.data.expiresAt).getTime() <= now) {
      await abortUpload(context, record.data).catch(() => undefined);
      await putExpiredUpload(context, record.data);
      expiredUploads += 1;
    }
  }

  for (const record of await context.repository.listRecords<TransferV2>(
    RECORD.transfer,
    { status: "ACTIVE" },
  )) {
    const transfer = record.data;
    if (new Date(transfer.expiresAt).getTime() <= now) {
      const terminalAt = context.now().toISOString();
      const updated = {
        ...transfer,
        status: "EXPIRED" as const,
        terminalAt,
        updatedAt: terminalAt,
      };
      await context.repository.putRecord(RECORD.transfer, updated.id, updated, {
        ownerId: updated.ownerId,
        tokenHash: updated.tokenHash,
        status: updated.status,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt,
      });
      await cleanupTransferFiles(context, updated, "Transfer expired");
      await emitProfileAutomationEvent(context, {
        userId: updated.ownerId,
        event: "TRANSFER_EXPIRED",
        payload: { transferId: updated.id },
      });
      expiredLinks += 1;
    }
  }

  for (const record of await context.repository.listRecords<TransferV2>(
    RECORD.transfer,
    { status: ["REVOKED", "EXPIRED", "DELETED"] },
  )) {
    const transfer = record.data;
    const terminalAt = new Date(transfer.terminalAt ?? transfer.updatedAt).getTime();
    if (!Number.isFinite(terminalAt)) continue;
    const costHistoryStartedAt = transfer.detailsForgottenAt
      ? new Date(transfer.detailsForgottenAt).getTime()
      : undefined;
    const costHistoryBefore =
      now - settings.retention.transferCostHistoryRetentionDays * 86_400_000;
    if (costHistoryStartedAt !== undefined && costHistoryStartedAt <= costHistoryBefore) {
      await context.repository.deleteRecord(RECORD.transfer, transfer.id);
      purgedTransferHistory += 1;
      continue;
    }
    const detailsBefore =
      now - settings.retention.transferFullDetailRetentionDays * 86_400_000;
    if (!transfer.detailsForgottenAt && terminalAt <= detailsBefore) {
      const updatedAt = context.now().toISOString();
      const fileIds = [...transfer.fileIds];
      const historicalCostMicros = await transferLifecycleCost(context, transfer);
      const forgotten: TransferV2 = {
        id: transfer.id,
        ownerId: transfer.ownerId,
        tokenHash: `forgotten:${transfer.id}`,
        fileIds: [],
        status: transfer.status,
        expiresAt: transfer.expiresAt,
        maxDownloads: null,
        downloadCount: 0,
        createdByGuest: false,
        deleteFilesOnDownloadLimit: false,
        deleteFilesOnExpiry: false,
        terminalAt: transfer.terminalAt ?? transfer.updatedAt,
        detailsForgottenAt: updatedAt,
        historicalCostMicros,
        createdAt: transfer.createdAt,
        updatedAt,
      };
      await context.repository.putRecord(RECORD.transfer, forgotten.id, forgotten, {
        ownerId: forgotten.ownerId,
        tokenHash: forgotten.tokenHash,
        status: forgotten.status,
        createdAt: forgotten.createdAt,
        updatedAt: forgotten.updatedAt,
      });
      await purgeUnreferencedFileMetadata(context, fileIds);
      forgottenTransferDetails += 1;
    }
  }

  for (const record of await context.repository.listRecords<FileRequestV2>(
    RECORD.fileRequest,
    { status: "ACTIVE" },
  )) {
    const request = record.data;
    if (new Date(request.expiresAt).getTime() <= now) {
      const updated = {
        ...request,
        status: "EXPIRED" as const,
        updatedAt: context.now().toISOString(),
      };
      await context.repository.putRecord(
        RECORD.fileRequest,
        updated.id,
        updated,
        {
          ownerId: updated.ownerId,
          tokenHash: updated.tokenHash,
          status: updated.status,
          createdAt: updated.createdAt,
          updatedAt: updated.updatedAt,
        },
      );
      await releaseCreditHold(context, updated.creditHoldId);
      expiredLinks += 1;
    }
  }

  for (const record of await context.repository.listRecords<GuestPassV2>(
    RECORD.guestPass,
    { status: ["AVAILABLE", "CLAIMED"] },
  )) {
    const pass = record.data;
    if (new Date(pass.expiresAt).getTime() <= now) {
      if (pass.status === "CLAIMED") await discardGuestClaimUploads(context, pass);
      await putGuestPassState(context, {
        ...pass,
        status: "EXPIRED",
        updatedAt: context.now().toISOString(),
      });
      await releaseCreditHold(context, pass.creditHoldId);
      expiredLinks += 1;
    } else if (
      pass.status === "CLAIMED" &&
      pass.claimExpiresAt &&
      new Date(pass.claimExpiresAt).getTime() <= now
    ) {
      await discardGuestClaimUploads(context, pass);
      const available: GuestPassV2 = {
        ...pass,
        status: "AVAILABLE",
        updatedAt: context.now().toISOString(),
      };
      delete available.claimTokenHash;
      delete available.claimExpiresAt;
      delete available.claimedAt;
      delete available.claimedFileCount;
      delete available.claimedTotalSizeBytes;
      await putGuestPassState(context, available);
      releasedClaims += 1;
    }
  }

  for (const record of await context.repository.listRecords<PasswordResetV2>(
    RECORD.passwordReset,
    { status: "ACTIVE" },
  )) {
    if (new Date(record.data.expiresAt).getTime() <= now) {
      await context.repository.putRecord(
        RECORD.passwordReset,
        record.data.id,
        record.data,
        {
          ownerId: record.data.userId,
          tokenHash: record.data.tokenHash,
          status: "EXPIRED",
          createdAt: record.data.createdAt,
          updatedAt: context.now().toISOString(),
        },
      );
    }
  }

  const holds = await context.repository.listRecords<
    import("@s3aled/domain").CreditHoldV2
  >(RECORD.hold, { status: "ACTIVE" });
  for (const record of holds) {
    if (new Date(record.data.expiresAt).getTime() <= now)
      await releaseCreditHold(context, record.data.id);
  }

  for (const record of await context.repository.listRecords<DownloadSessionV2>(
    RECORD.download,
    { status: "ACTIVE" },
  )) {
    if (new Date(record.data.expiresAt).getTime() <= now) {
      if (record.data.delivery === "native") {
        try {
          await completeExpiredNativeDownload(context, record.data);
          continue;
        } catch {
          // Transfer or files already purged: never let one session block maintenance or stay ACTIVE forever.
          const current = await context.repository.getRecord<DownloadSessionV2>(RECORD.download, record.data.id);
          if (current?.data.state !== "ACTIVE") continue;
        }
      }
      const updatedAt = context.now().toISOString();
      await releaseCreditHold(context, record.data.creditHoldId);
      await context.repository.putRecord(
        RECORD.download,
        record.data.id,
        { ...record.data, state: "FAILED", failedAt: updatedAt, updatedAt },
        {
          ...(record.index.ownerId ? { ownerId: record.index.ownerId } : {}),
          status: "FAILED",
          createdAt: record.data.createdAt,
          updatedAt,
        },
      );
    }
  }

  const auditBefore = now - settings.operations.auditRetentionDays * 86_400_000;
  for (const record of await context.repository.listRecords<AuditEventV2>(
    RECORD.audit,
  )) {
    if (new Date(record.data.createdAt).getTime() <= auditBefore) {
      await context.repository.deleteRecord(RECORD.audit, record.data.id);
      purgedAuditEvents += 1;
    }
  }

  const abandonedNotificationBefore = now - 15 * 60_000;
  for (const record of await context.repository.listRecords<NotificationJobV2>(
    RECORD.notification,
    { status: "PROCESSING" },
  )) {
    if (
      new Date(
        record.data.processingStartedAt ?? record.data.updatedAt,
      ).getTime() <= abandonedNotificationBefore
    ) {
      const updatedAt = context.now().toISOString();
      await context.repository.putRecord(
        RECORD.notification,
        record.data.id,
        {
          ...record.data,
          state: "FAILED",
          processingStartedAt: undefined,
          lastError: "Notification worker lease expired",
          updatedAt,
        },
        {
          ...(record.index.ownerId ? { ownerId: record.index.ownerId } : {}),
          status: "FAILED",
          createdAt: record.data.createdAt,
          updatedAt,
        },
      );
      recoveredNotifications += 1;
    }
  }

  const profileAutomations = await runProfileAutomations(context);
  const purged = await purgeFinishedRecords(context);
  await checkService(context);
  return {
    expiredSessions,
    expiredUploads,
    expiredLinks,
    releasedClaims,
    purgedAuditEvents,
    recoveredNotifications,
    forgottenTransferDetails,
    purgedTransferHistory,
    profileAutomations,
    purged,
  };
}

export interface OrphanCleanupResult {
  enabled: boolean;
  orphanTransfersRemoved: number;
  brokenTransfersRevoked: number;
  orphanFilesRemoved: number;
  orphanObjectsRemoved: number;
  /** Storages that could not be listed: nothing was removed there. */
  skippedStorages: string[];
}

/** Keys written by S3aled: v2/<owner>/<fileId>/<name>. Anything else in a bucket is not ours. */
const S3ALED_OBJECT_KEY = /^v2\/(?:[^/]+\/){1,2}fil_[^/]+\/[^/]+$/u;

/**
 * Reconciles the user -> transfer -> file -> object chain. Terminal transfers
 * intentionally keep references during their full-detail retention window; only
 * active broken links and genuinely unreferenced files are repaired here.
 */
export async function runOrphanCleanup(
  context: V2Context,
): Promise<OrphanCleanupResult> {
  const settings = await getSettings(context);
  const result: OrphanCleanupResult = {
    enabled: settings.retention.orphanCleanupEnabled,
    orphanTransfersRemoved: 0,
    brokenTransfersRevoked: 0,
    orphanFilesRemoved: 0,
    orphanObjectsRemoved: 0,
    skippedStorages: [],
  };
  if (!result.enabled) return result;
  // An installation being set up knows no file yet: in a bucket already used by another one, everything would look orphan.
  if ((await isBootstrapRequired(context)) || (await context.repository.getSetting<boolean>(SETUP_PENDING_KEY)) === true)
    return { ...result, enabled: false };

  const now = context.now().getTime();
  const cutoff = now - settings.retention.orphanScanIntervalMinutes * 60_000;
  // A finished file belongs to nothing until its send is completed, which may take as long as an upload session lives.
  const unfinishedSendCutoff = Math.min(cutoff, now - settings.security.uploadSessionTtlHours * 3_600_000);
  const users = new Map(
    (await context.repository.listRecords<UserV2>(RECORD.user)).map((record) => [
      record.data.id,
      record.data,
    ]),
  );

  const initialTransfers = await context.repository.listRecords<TransferV2>(
    RECORD.transfer,
  );
  for (const record of initialTransfers) {
    const owner = users.get(record.data.ownerId);
    if (owner && owner.status !== "DELETED") continue;
    for (const fileId of record.data.fileIds) {
      const file = await context.repository.getRecord<StoredFileV2>(
        RECORD.file,
        fileId,
      );
      if (file) await hardPurgeFile(context, file.data);
    }
    await context.repository.deleteRecord(RECORD.transfer, record.data.id);
    result.orphanTransfersRemoved += 1;
  }

  const ownedTransfers = await context.repository.listRecords<TransferV2>(
    RECORD.transfer,
  );
  for (const record of ownedTransfers) {
    const transfer = record.data;
    if (transfer.status !== "ACTIVE") continue;
    const files = await Promise.all(
      transfer.fileIds.map((fileId) =>
        context.repository.getRecord<StoredFileV2>(RECORD.file, fileId),
      ),
    );
    if (
      transfer.fileIds.length > 0 &&
      files.every((file) => file?.data.status === "AVAILABLE")
    ) {
      continue;
    }
    const terminalAt = context.now().toISOString();
    const revoked: TransferV2 = {
      ...transfer,
      status: "REVOKED",
      terminalAt,
      updatedAt: terminalAt,
    };
    await context.repository.putRecord(RECORD.transfer, revoked.id, revoked, {
      ownerId: revoked.ownerId,
      tokenHash: revoked.tokenHash,
      status: revoked.status,
      createdAt: revoked.createdAt,
      updatedAt: revoked.updatedAt,
    });
    await cleanupTransferFiles(
      context,
      revoked,
      "Broken transfer repaired by orphan scan",
    );
    result.brokenTransfersRevoked += 1;
  }

  const transfers = await context.repository.listRecords<TransferV2>(
    RECORD.transfer,
  );
  const received = await receivedFileIds(context, now);
  const referencedFileIds = new Set([
    ...transfers.flatMap((record) => record.data.fileIds),
    ...received.kept,
  ]);
  const files = await context.repository.listRecords<StoredFileV2>(RECORD.file);
  for (const record of files) {
    const file = record.data;
    const owner = users.get(file.ownerId);
    const oldEnough =
      new Date(file.availableAt ?? file.createdAt).getTime() <= (received.over.has(file.id) ? cutoff : unfinishedSendCutoff);
    const ownerMissing = !owner || owner.status === "DELETED";
    const unreferencedAvailable =
      file.status === "AVAILABLE" &&
      !referencedFileIds.has(file.id) &&
      oldEnough;
    const unreferencedDeleted =
      file.status === "DELETED" && !referencedFileIds.has(file.id);
    if (ownerMissing || unreferencedAvailable || unreferencedDeleted) {
      await hardPurgeFile(context, file);
      result.orphanFilesRemoved += 1;
    }
  }

  // An object is orphaned only if no file or live upload references its key, in ANY storage: two
  // connectors may point at the same bucket. Only S3aled's own key format is considered, so a bucket
  // that already holds other data is never emptied. An unreachable storage is skipped, not "cleaned".
  const liveObjectKeys = new Set([
    ...(await context.repository.listRecords<StoredFileV2>(RECORD.file))
      .map((record) => record.data)
      .filter((file) => file.status !== "DELETED")
      .map((file) => file.objectKey),
    ...(await context.repository.listRecords<UploadSessionV2>(RECORD.upload))
      .map((record) => record.data)
      .filter((upload) => !["COMPLETED", "ABORTED", "EXPIRED"].includes(upload.state))
      .map((upload) => upload.objectKey),
  ]);
  for (const [storageId, storage] of connectedStorages(context)) {
    let objects: Awaited<ReturnType<typeof storage.listObjects>>;
    try {
      objects = await storage.listObjects({ prefix: "v2/" });
    } catch {
      result.skippedStorages.push(storageId);
      continue;
    }
    for (const object of objects) {
      if (!S3ALED_OBJECT_KEY.test(object.objectKey)) continue;
      const oldEnough =
        !object.lastModified || new Date(object.lastModified).getTime() <= cutoff;
      if (liveObjectKeys.has(object.objectKey) || !oldEnough) continue;
      await storage.deleteObject({ objectKey: object.objectKey });
      result.orphanObjectsRemoved += 1;
    }
  }

  return result;
}

/** Files received through a request live as long as the request keeps them: no share ever names them. */
async function receivedFileIds(context: V2Context, now: number): Promise<{ kept: Set<string>; over: Set<string> }> {
  const keeping = new Set(
    (await context.repository.listRecords<FileRequestV2>(RECORD.fileRequest))
      .map((record) => record.data)
      .filter((request) => request.status !== "DELETED" && !request.filesDeletedAt && new Date(filesDeleteAt(request)).getTime() > now)
      .map((request) => request.id),
  );
  const received = { kept: new Set<string>(), over: new Set<string>() };
  for (const { data } of await context.repository.listRecords<FileRequestSubmissionV2>(RECORD.submission))
    for (const fileId of data.fileIds) received[keeping.has(data.requestId) ? "kept" : "over"].add(fileId);
  return received;
}

async function hardPurgeFile(
  context: V2Context,
  file: StoredFileV2,
): Promise<void> {
  await storageFor(context, file.storageId).deleteObject({ objectKey: file.objectKey });
  await context.repository.deleteRecord(RECORD.file, file.id);
  if (file.status === "DELETED") return;
  const ownerRecord = await context.repository.getRecord<UserV2>(
    RECORD.user,
    file.ownerId,
  );
  if (!ownerRecord) return;
  const updatedAt = context.now().toISOString();
  const owner = {
    ...ownerRecord.data,
    storageUsedBytes: Math.max(
      0,
      ownerRecord.data.storageUsedBytes - file.storedSizeBytes,
    ),
    updatedAt,
  };
  await context.repository.putRecord(RECORD.user, owner.id, owner, {
    ownerId: owner.id,
    username: owner.username,
    status: owner.status,
    createdAt: owner.createdAt,
    updatedAt,
  });
}

async function transferLifecycleCost(
  context: V2Context,
  transfer: TransferV2,
): Promise<number> {
  if (transfer.historicalCostMicros !== undefined) return transfer.historicalCostMicros;
  const files = (
    await Promise.all(
      transfer.fileIds.map((fileId) =>
        context.repository.getRecord<StoredFileV2>(RECORD.file, fileId),
      ),
    )
  ).flatMap((record) => (record ? [record.data] : []));
  const downloads = (
    await context.repository.listRecords<DownloadSessionV2>(RECORD.download, {
      ownerId: transfer.ownerId,
    })
  )
    .map((record) => record.data)
    .filter((download) => download.transferId === transfer.id);
  const billedReferences = new Set([
    transfer.id,
    ...files.flatMap((file) => [file.id, file.uploadId]),
    ...downloads.map((download) => download.id),
  ]);
  const ledger = await context.repository.listRecords<CreditLedgerEntryV2>(
    RECORD.ledger,
    { ownerId: transfer.ownerId },
  );
  const netCost = -ledger
    .map((record) => record.data)
    .filter(
      (entry) =>
        entry.referenceId && billedReferences.has(entry.referenceId),
    )
    .reduce((sum, entry) => sum + entry.amountMicros, 0);
  if (netCost > 0) return netCost;
  if (!transfer.costEstimateId) return 0;
  const estimate = await context.repository.getRecord<CostEstimateV2>(
    RECORD.estimate,
    transfer.costEstimateId,
  );
  return estimate?.data.immediateMicros ?? 0;
}

async function purgeUnreferencedFileMetadata(
  context: V2Context,
  fileIds: string[],
): Promise<void> {
  if (fileIds.length === 0) return;
  const referenced = new Set(
    (await context.repository.listRecords<TransferV2>(RECORD.transfer))
      .filter((record) => !record.data.detailsForgottenAt)
      .flatMap((record) => record.data.fileIds),
  );
  for (const fileId of fileIds) {
    if (referenced.has(fileId)) continue;
    const file = await context.repository.getRecord<StoredFileV2>(
      RECORD.file,
      fileId,
    );
    if (file) await hardPurgeFile(context, file.data);
  }
}

async function putExpiredUpload(
  context: V2Context,
  upload: UploadSessionV2,
): Promise<void> {
  const updated = {
    ...upload,
    state: "EXPIRED" as const,
    updatedAt: context.now().toISOString(),
  };
  await context.repository.putRecord(RECORD.upload, updated.id, updated, {
    ownerId: updated.ownerId,
    status: updated.state,
    createdAt: updated.createdAt,
    updatedAt: updated.updatedAt,
  });
}

async function putGuestPassState(
  context: V2Context,
  pass: GuestPassV2,
): Promise<void> {
  await context.repository.putRecord(RECORD.guestPass, pass.id, pass, {
    ownerId: pass.ownerId,
    tokenHash: pass.tokenHash,
    status: pass.status,
    createdAt: pass.createdAt,
    updatedAt: pass.updatedAt,
  });
}
