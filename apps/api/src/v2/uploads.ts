import { later } from "./language.js";
import type {
  CreateUploadV2Input,
} from "@s3aled/contracts";
import {
  assertNotExpired,
  chooseV2MultipartPartSize,
  makeV2Id,
  sanitizeV2ObjectName,
  validatePolicyChoice,
  V2DomainError,
  type CostEstimateV2,
  type FileRequestSubmissionV2,
  type FileRequestV2,
  type GuestPassV2,
  type IntegrityMetadataV2,
  type StoredFileV2,
  type UploadPartV2,
  type UploadSessionV2,
  type UserV2,
} from "@s3aled/domain";
import { hashOpaqueToken, verifyOpaqueToken } from "@s3aled/auth";
import { randomOpaqueToken } from "@s3aled/auth";
import {
  createCreditHold,
  consumeCreditHold,
  createEstimate,
  getEffectiveContext,
  getSettings,
  getUser,
  putUser,
  RECORD,
  releaseCreditHold,
  refundUnusedStorage,
  settleCreditHold,
  writeAudit,
  type V2Context,
} from "./core.js";
import { fileRequestLimits, guestPassLimits, validateUploadPolicy } from "./policies.js";
import { raiseAlert, resolveAlert } from "./admin-alerts.js";
import { LocalObjectStorage } from "./local-storage.js";
import { MAIN_STORAGE_ID, chooseStorage, storageFor } from "./storage-registry.js";
import { emitProfileAutomationEvent } from "./profile-automations.js";
import { filesDeleteAt, receivedFilesGraceDays } from "./retention.js";

const ENCRYPTION_CHUNK_SIZE_BYTES = 8 * 1024 ** 2;
const AES_GCM_TAG_SIZE_BYTES = 16;

interface UploadActor {
  owner: UserV2;
  limits: import("@s3aled/domain").EffectiveContextV2;
  sourceKind: UploadSessionV2["sourceKind"];
  sourceId?: string;
  parentCreditHoldId?: string;
  pricingExpiryDays?: number;
  pricingGraceDays?: number;
  pricingMaxDownloads?: number | null;
}

/** One at a time, from the choice of a storage to its reservation: otherwise uploads arriving together all see the same room. */
const placements = new WeakMap<object, Promise<void>>();
interface Turn { release(): void }
async function waitTurn(context: V2Context, turn: Turn): Promise<void> {
  const before = placements.get(context.repository) ?? Promise.resolve();
  placements.set(context.repository, new Promise((resolve) => { turn.release = resolve; }));
  await before;
}

export async function createUpload(context: V2Context, authenticatedUser: UserV2 | undefined, input: CreateUploadV2Input) {
  const turn: Turn = { release() {} };
  try { return await placeUpload(context, authenticatedUser, input, turn); } finally { turn.release(); }
}

async function placeUpload(
  context: V2Context,
  authenticatedUser: UserV2 | undefined,
  input: CreateUploadV2Input,
  turn: Turn,
) {
  const actor = await resolveUploadActor(context, authenticatedUser, input);
  await validateUploadPolicy(context, actor.owner, input);
  validateUploadInput(context, actor, input);
  const settings = await getSettings(context);
  const now = context.now();
  const expectedStoredSizeBytes = input.storedSizeBytes ?? input.sizeBytes;
  const storageContentType = input.encrypted
    ? "application/octet-stream"
    : input.mimeType;
  const fileId = makeV2Id("fil");
  const uploadId = makeV2Id("upl");
  const uploadToken = randomOpaqueToken();
  const mode = expectedStoredSizeBytes <= context.config.uploadSingleThresholdBytes ? "single" : "multipart";
  const expiresAt = new Date(now.getTime() + settings.security.uploadSessionTtlHours * 3_600_000).toISOString();
  const estimate = await resolveEstimate(context, actor, input);
  // Chosen once here (first true rule, else the general distribution); every later step reads it from the record.
  await waitTurn(context, turn);
  const { storageId } = await chooseStorage(context, actor.owner, { sizeBytes: expectedStoredSizeBytes, fileName: input.fileName, mimeType: input.mimeType, encrypted: input.encrypted, source: actor.sourceKind })
    .catch(async (error: unknown) => {
      if (error instanceof V2DomainError && error.code === "STORAGE_FULL")
        await raiseAlert(context, "STORAGE_FULL", "refused", later("Un envoi a été refusé faute de place"), later("Aucun stockage n’a assez de place pour un nouveau fichier. Ajoutez un stockage, relevez une limite ou supprimez des fichiers."));
      throw error;
    });
  await resolveAlert(context, "STORAGE_FULL", "refused");
  const storage = storageFor(context, storageId);
  const folder = storage instanceof LocalObjectStorage ? storage.folderFor(actor.owner, now) : actor.owner.id;
  const objectKey = `v2/${folder}/${fileId}/${sanitizeV2ObjectName(input.fileName)}`;
  const storageField = storageId === MAIN_STORAGE_ID ? {} : { storageId };
  const holdAmount = estimate ? estimateChargeShare(estimate, input.sizeBytes) : 0;
  const upload: UploadSessionV2 = {
    id: uploadId,
    ownerId: actor.owner.id,
    accessTokenHash: hashOpaqueToken(uploadToken, context.config.tokenPepper),
    fileId,
    sourceKind: actor.sourceKind,
    ...(actor.sourceId ? { sourceId: actor.sourceId } : {}),
    objectKey,
    ...storageField,
    fileName: input.fileName,
    ...(input.relativePath ? { relativePath: input.relativePath } : {}),
    mimeType: input.mimeType,
    sourceSizeBytes: input.sizeBytes,
    expectedStoredSizeBytes,
    encrypted: input.encrypted,
    integrityMode: input.integrityMode,
    mode,
    state: "RESERVED",
    parts: [],
    ...(estimate ? { costEstimateId: estimate.id } : {}),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    heartbeatAt: now.toISOString(),
    expiresAt,
  };

  let storageReserved = false;
  try {
    await reserveStorage(context, actor.owner.id, expectedStoredSizeBytes);
    storageReserved = true;
    await reserveUploadAllocation(context, upload, estimate);
    turn.release();
    if (actor.parentCreditHoldId) {
      upload.creditHoldId = actor.parentCreditHoldId;
    } else {
      const hold = await createCreditHold(context, actor.owner.id, holdAmount, {
        ...(estimate ? { estimateId: estimate.id } : {}),
        uploadId,
        referenceType: "upload",
        referenceId: uploadId,
        expiresAt,
      });
      if (hold) upload.creditHoldId = hold.id;
    }
    if (mode === "multipart") {
      const multipart = await storage.createMultipartUpload({
        objectKey,
        contentType: storageContentType,
      });
      upload.multipartUploadId = multipart.multipartUploadId;
      upload.partSizeBytes = chooseV2MultipartPartSize(
        expectedStoredSizeBytes,
        context.config.uploadDefaultPartSizeBytes,
      );
    }
    upload.state = "UPLOADING";
    await putUpload(context, upload);
    await context.repository.putRecord<StoredFileV2>(RECORD.file, fileId, {
      id: fileId,
      ownerId: actor.owner.id,
      uploadId,
      objectKey,
      ...storageField,
      name: input.fileName,
      ...(input.relativePath ? { relativePath: input.relativePath } : {}),
      mimeType: input.mimeType,
      sourceSizeBytes: input.sizeBytes,
      storedSizeBytes: expectedStoredSizeBytes,
      encrypted: input.encrypted,
      integrityMode: input.integrityMode,
      status: "PENDING",
      sourceKind: actor.sourceKind,
      ...(actor.sourceId ? { sourceId: actor.sourceId } : {}),
      createdAt: now.toISOString(),
    }, {
      ownerId: actor.owner.id,
      status: "PENDING",
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    const directUpload = mode === "single"
      ? await storage.createPresignedPutUrl({
          objectKey,
          contentType: storageContentType,
          contentLength: expectedStoredSizeBytes,
          expiresInSeconds: context.config.presignedUrlTtlSeconds,
        })
      : undefined;
    return {
      upload: publicUpload(upload),
      uploadToken,
      ...(directUpload ? {
        directUpload: {
          ...directUpload,
          method: "PUT",
          headers: { "content-type": storageContentType },
          constraints: {
            contentType: storageContentType,
            contentLength: expectedStoredSizeBytes,
          },
        },
      } : {}),
    };
  } catch (error) {
    if (storageReserved) await unreserveStorage(context, actor.owner.id, expectedStoredSizeBytes);
    if (!actor.parentCreditHoldId) await releaseCreditHold(context, upload.creditHoldId);
    if (upload.multipartUploadId) {
      await storage.abortMultipartUpload({ objectKey, multipartUploadId: upload.multipartUploadId }).catch(() => undefined);
    }
    const reserved = await context.repository.getRecord<UploadSessionV2>(RECORD.upload, upload.id);
    if (reserved) await putUpload(context, { ...reserved.data, state: "ABORTED", updatedAt: context.now().toISOString() });
    throw error;
  }
}

export async function getUpload(context: V2Context, uploadId: string, ownerId: string): Promise<UploadSessionV2> {
  const record = await context.repository.getRecord<UploadSessionV2>(RECORD.upload, uploadId);
  if (!record || record.data.ownerId !== ownerId) throw new V2DomainError("UPLOAD_NOT_FOUND", "Upload not found", 404);
  return record.data;
}

export async function createUploadPartUrls(
  context: V2Context,
  upload: UploadSessionV2,
  parts: Array<{ partNumber: number; sizeBytes: number }>,
) {
  assertUploadActive(upload);
  if (upload.mode !== "multipart" || !upload.multipartUploadId || !upload.partSizeBytes) {
    throw new V2DomainError("NOT_MULTIPART", "Upload is not multipart", 409);
  }
  const totalPartCount = Math.ceil(upload.expectedStoredSizeBytes / upload.partSizeBytes);
  const seen = new Set<number>();
  for (const part of parts) {
    if (seen.has(part.partNumber) || part.partNumber > totalPartCount) {
      throw new V2DomainError("INVALID_PART", "Invalid or duplicated part number", 400);
    }
    seen.add(part.partNumber);
    const expected = part.partNumber === totalPartCount
      ? upload.expectedStoredSizeBytes - upload.partSizeBytes * (totalPartCount - 1)
      : upload.partSizeBytes;
    if (part.sizeBytes !== expected) throw new V2DomainError("INVALID_PART_SIZE", "Part size does not match upload plan", 400);
  }
  return Promise.all(parts.map(async (part) => ({
    partNumber: part.partNumber,
    ...(await storageFor(context, upload.storageId).createPresignedUploadPartUrl({
      objectKey: upload.objectKey,
      multipartUploadId: upload.multipartUploadId!,
      partNumber: part.partNumber,
      contentLength: part.sizeBytes,
      expiresInSeconds: context.config.presignedUrlTtlSeconds,
    })),
    constraints: { contentLength: part.sizeBytes },
  })));
}

export async function confirmUploadPart(
  context: V2Context,
  upload: UploadSessionV2,
  partNumber: number,
  input: { etag: string; sizeBytes: number; checksum?: string | undefined },
): Promise<UploadSessionV2> {
  return context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.upload, upload.id);
    const fresh = (await context.repository.getRecord<UploadSessionV2>(RECORD.upload, upload.id))?.data;
    if (!fresh) throw new V2DomainError("UPLOAD_NOT_FOUND", "Upload not found", 404);
    assertUploadActive(fresh);
    if (fresh.mode !== "multipart" || !fresh.partSizeBytes) throw new V2DomainError("NOT_MULTIPART", "Upload is not multipart", 409);
    const partCount = Math.ceil(fresh.expectedStoredSizeBytes / fresh.partSizeBytes);
    const expected = partNumber === partCount
      ? fresh.expectedStoredSizeBytes - fresh.partSizeBytes * (partCount - 1)
      : fresh.partSizeBytes;
    if (partNumber < 1 || partNumber > partCount || input.sizeBytes !== expected) {
      throw new V2DomainError("INVALID_PART", "Part does not match upload plan", 400);
    }
    const part: UploadPartV2 = {
      partNumber,
      sizeBytes: input.sizeBytes,
      etag: input.etag,
      ...(input.checksum ? { checksum: input.checksum } : {}),
      confirmedAt: context.now().toISOString(),
    };
    const parts = [...fresh.parts.filter((item) => item.partNumber !== partNumber), part]
      .sort((left, right) => left.partNumber - right.partNumber);
    const updated = { ...fresh, parts, heartbeatAt: context.now().toISOString(), updatedAt: context.now().toISOString() };
    await putUpload(context, updated);
    return updated;
  });
}

export async function heartbeatUpload(context: V2Context, upload: UploadSessionV2): Promise<UploadSessionV2> {
  return context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.upload, upload.id);
    const fresh = (await context.repository.getRecord<UploadSessionV2>(RECORD.upload, upload.id))?.data;
    if (!fresh) throw new V2DomainError("UPLOAD_NOT_FOUND", "Upload not found", 404);
    assertUploadActive(fresh);
    const now = context.now().toISOString();
    const updated = { ...fresh, heartbeatAt: now, updatedAt: now };
    await putUpload(context, updated);
    return updated;
  });
}

export async function completeUpload(
  context: V2Context,
  upload: UploadSessionV2,
  input: {
    parts?: Array<{ partNumber: number; etag: string }> | undefined;
    integrity?: { sha256?: string | undefined; crc32c?: string | undefined } | undefined;
    crypto?: StoredFileV2["crypto"] | undefined;
  },
): Promise<StoredFileV2> {
  let verifying!: UploadSessionV2;
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.upload, upload.id);
    const fresh = (await context.repository.getRecord<UploadSessionV2>(RECORD.upload, upload.id))?.data;
    if (!fresh) throw new V2DomainError("UPLOAD_NOT_FOUND", "Upload not found", 404);
    assertUploadActive(fresh);
    validateCompletionMetadata(fresh, input);
    upload = fresh;
    verifying = { ...fresh, state: "VERIFYING", updatedAt: context.now().toISOString() };
    await putUpload(context, verifying);
  });
  try {
    if (upload.mode === "multipart") {
      if (!upload.multipartUploadId || !upload.partSizeBytes) throw new V2DomainError("MULTIPART_STATE_INVALID", "Multipart state is incomplete", 409);
      const expectedCount = Math.ceil(upload.expectedStoredSizeBytes / upload.partSizeBytes);
      const parts = input.parts ?? upload.parts.map((part) => ({ partNumber: part.partNumber, etag: part.etag }));
      if (parts.length !== expectedCount || parts.some((part, index) => part.partNumber !== index + 1)) {
        throw new V2DomainError("PARTS_INCOMPLETE", "All multipart parts must be confirmed", 409);
      }
      await storageFor(context, upload.storageId).completeMultipartUpload({
        objectKey: upload.objectKey,
        multipartUploadId: upload.multipartUploadId,
        parts,
      });
    }
    const metadata = await storageFor(context, upload.storageId).headObject({ objectKey: upload.objectKey });
    if (metadata.sizeBytes !== upload.expectedStoredSizeBytes) {
      throw new V2DomainError("OBJECT_SIZE_MISMATCH", "Stored object size does not match reservation", 422, {
        expected: upload.expectedStoredSizeBytes,
        actual: metadata.sizeBytes,
      });
    }
    const integrity: IntegrityMetadataV2 = {
      mode: upload.integrityMode,
      sourceSizeBytes: upload.sourceSizeBytes,
      storedSizeBytes: metadata.sizeBytes,
      verifiedAt: context.now().toISOString(),
      ...(input.integrity?.sha256 ? { sha256: input.integrity.sha256.toLowerCase() } : {}),
      ...(input.integrity?.crc32c ? { crc32c: input.integrity.crc32c.toLowerCase() } : {}),
    };
    const record = await context.repository.getRecord<StoredFileV2>(RECORD.file, upload.fileId);
    if (!record) throw new V2DomainError("FILE_STATE_MISSING", "Pending file record is missing", 500);
    const availableAt = context.now().toISOString();
    const estimate = upload.costEstimateId
      ? (await context.repository.getRecord<CostEstimateV2>(RECORD.estimate, upload.costEstimateId))?.data
      : undefined;
    const storageShare = estimate ? estimateStorageShare(estimate, upload.sourceSizeBytes) : 0;
    const file: StoredFileV2 = {
      ...record.data,
      storedSizeBytes: metadata.sizeBytes,
      integrity,
      ...(input.crypto ? { crypto: { ...input.crypto, chunks: [...input.crypto.chunks].sort((left, right) => left.index - right.index) } } : {}),
      ...(metadata.etag ? { etag: metadata.etag } : {}),
      status: "AVAILABLE",
      availableAt,
      ...(estimate ? {
        costEstimateId: estimate.id,
        storageChargedMicros: storageShare,
        storagePeriodStart: availableAt,
        storagePeriodEnd: new Date(new Date(availableAt).getTime() + estimate.expiryDays * 86_400_000).toISOString(),
        storageRefundedMicros: 0,
      } : {}),
    };
    await context.repository.transaction(async () => {
      await context.repository.lockRecord(RECORD.upload, upload.id);
      await context.repository.lockRecord(RECORD.file, file.id);
      await context.repository.lockRecord(RECORD.user, upload.ownerId);
      const latestUpload = (await context.repository.getRecord<UploadSessionV2>(RECORD.upload, upload.id))?.data;
      if (!latestUpload || latestUpload.state !== "VERIFYING") throw new V2DomainError("UPLOAD_STATE_CHANGED", "Upload state changed during verification", 409);
      await context.repository.putRecord(RECORD.file, file.id, file, {
        ownerId: file.ownerId,
        status: file.status,
        createdAt: file.createdAt,
        updatedAt: availableAt,
      });
      const user = await getUser(context, upload.ownerId);
      await putUser(context, {
        ...user,
        storageReservedBytes: Math.max(0, user.storageReservedBytes - upload.expectedStoredSizeBytes),
        storageUsedBytes: user.storageUsedBytes + metadata.sizeBytes,
        updatedAt: availableAt,
      });
      await putUpload(context, { ...verifying, state: "COMPLETED", completedAt: availableAt, updatedAt: availableAt });
    });
    const charge = estimate ? estimateSettlementShare(estimate, upload.sourceSizeBytes) : 0;
    if (upload.sourceKind === "ACCOUNT") {
      await settleCreditHold(context, upload.creditHoldId, charge, "upload", upload.id);
    } else {
      await consumeCreditHold(context, upload.creditHoldId, charge, "upload", upload.id);
    }
    await writeAudit(context, upload.ownerId, "upload.complete", "file", file.id, { ...(file.sourceKind === "GUEST_PASS" ? {} : { sizeBytes: file.storedSizeBytes }), sourceKind: file.sourceKind });
    await emitProfileAutomationEvent(context, {
      userId: upload.ownerId,
      event: "UPLOAD_COMPLETED",
      payload: { fileId: file.id, sizeBytes: file.storedSizeBytes },
    });
    return file;
  } catch (error) {
    const failureCode = error instanceof V2DomainError ? error.code : "UPLOAD_COMPLETION_FAILED";
    await putUpload(context, { ...verifying, state: "FAILED", failureCode, updatedAt: context.now().toISOString() });
    throw error;
  }
}

export async function abortUpload(context: V2Context, upload: UploadSessionV2): Promise<void> {
  if (["COMPLETED", "ABORTED"].includes(upload.state)) return;
  if (upload.multipartUploadId) {
    await storageFor(context, upload.storageId).abortMultipartUpload({ objectKey: upload.objectKey, multipartUploadId: upload.multipartUploadId }).catch(() => undefined);
  }
  await storageFor(context, upload.storageId).deleteObject({ objectKey: upload.objectKey }).catch(() => undefined);
  await unreserveStorage(context, upload.ownerId, upload.expectedStoredSizeBytes);
  if (upload.sourceKind === "ACCOUNT") await releaseCreditHold(context, upload.creditHoldId);
  await putUpload(context, { ...upload, state: "ABORTED", updatedAt: context.now().toISOString() });
  await context.repository.deleteRecord(RECORD.file, upload.fileId);
}

/** Uploads of the claim in progress; those of earlier sends through the same link are left out. */
function isClaimUpload(pass: GuestPassV2, upload: UploadSessionV2): boolean {
  return upload.sourceKind === "GUEST_PASS" && upload.sourceId === pass.id && Boolean(pass.claimedAt) && upload.createdAt >= pass.claimedAt!;
}

/** Gives back everything an unfinished guest send left behind: open uploads and files no share uses. */
export const discardGuestClaimUploads = (context: V2Context, pass: GuestPassV2): Promise<void> =>
  discardUploads(context, pass.ownerId, (upload) => isClaimUpload(pass, upload));

/** Same for a deposit its sender gave up. */
export const discardSubmissionUploads = (context: V2Context, submission: FileRequestSubmissionV2): Promise<void> =>
  discardUploads(context, submission.ownerId, (upload) => upload.sourceKind === "FILE_REQUEST" && upload.sourceId === submission.id);

async function discardUploads(context: V2Context, ownerId: string, belongs: (upload: UploadSessionV2) => boolean): Promise<void> {
  const uploads = (await context.repository.listRecords<UploadSessionV2>(RECORD.upload, { ownerId }))
    .map((record) => record.data)
    .filter(belongs);
  for (const upload of uploads) {
    if (upload.state === "COMPLETED") await deleteFile(context, ownerId, upload.fileId).catch(() => undefined);
    else if (!["ABORTED", "EXPIRED"].includes(upload.state)) await abortUpload(context, upload).catch(() => undefined);
  }
}

export async function deleteFile(context: V2Context, ownerId: string, fileId: string): Promise<void> {
  const record = await context.repository.getRecord<StoredFileV2>(RECORD.file, fileId);
  if (!record || record.data.ownerId !== ownerId || record.data.status === "DELETED") {
    throw new V2DomainError("FILE_NOT_FOUND", "File not found", 404);
  }
  const activeTransfers = await context.repository.listRecords<{ fileIds: string[]; status: string }>(RECORD.transfer, { ownerId, status: "ACTIVE" });
  if (activeTransfers.some((transfer) => transfer.data.fileIds.includes(fileId))) {
    throw new V2DomainError("FILE_IN_ACTIVE_TRANSFER", "File is used by an active transfer", 409);
  }
  await storageFor(context, record.data.storageId).deleteObject({ objectKey: record.data.objectKey });
  const refund = await refundUnusedStorage(context, record.data, "Unused storage after early file deletion");
  const now = context.now().toISOString();
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.file, fileId);
    await context.repository.lockRecord(RECORD.user, ownerId);
    const latest = (await context.repository.getRecord<StoredFileV2>(RECORD.file, fileId))?.data;
    if (!latest || latest.status === "DELETED") return;
    await context.repository.putRecord(RECORD.file, fileId, {
      ...latest,
      status: "DELETED",
      deletedAt: now,
      storageRefundedMicros: (latest.storageRefundedMicros ?? 0) + refund,
    }, {
      ownerId,
      status: "DELETED",
      createdAt: latest.createdAt,
      updatedAt: now,
    });
    const user = await getUser(context, ownerId);
    await putUser(context, { ...user, storageUsedBytes: Math.max(0, user.storageUsedBytes - latest.storedSizeBytes), updatedAt: now });
  });
}

async function resolveUploadActor(
  context: V2Context,
  authenticatedUser: UserV2 | undefined,
  input: CreateUploadV2Input,
): Promise<UploadActor> {
  if (input.source.kind === "ACCOUNT") {
    if (!authenticatedUser) throw new V2DomainError("AUTH_REQUIRED", "Authentication is required", 401);
    return { owner: authenticatedUser, limits: await getEffectiveContext(context, authenticatedUser), sourceKind: "ACCOUNT" };
  }
  if (input.source.kind === "FILE_REQUEST") {
    const requestHash = hashOpaqueToken(input.source.token, context.config.tokenPepper);
    const requestRecord = await context.repository.findByTokenHash<FileRequestV2>(RECORD.fileRequest, requestHash);
    if (!requestRecord || requestRecord.data.status !== "ACTIVE") throw new V2DomainError("FILE_REQUEST_NOT_FOUND", "File request not found", 404);
    assertNotExpired(requestRecord.data.expiresAt, "FILE_REQUEST_EXPIRED");
    const submissionRecord = await context.repository.getRecord<FileRequestSubmissionV2>(RECORD.submission, input.source.submissionId);
    if (
      !submissionRecord ||
      submissionRecord.data.requestId !== requestRecord.data.id ||
      !verifyOpaqueToken(input.source.submissionToken, submissionRecord.data.tokenHash, context.config.tokenPepper) ||
      !["RESERVED", "UPLOADING"].includes(submissionRecord.data.state)
    ) throw new V2DomainError("SUBMISSION_INVALID", "Submission authorization is invalid", 403);
    assertNotExpired(submissionRecord.data.expiresAt, "SUBMISSION_EXPIRED");
    const existingUploads = (await context.repository.listRecords<UploadSessionV2>(RECORD.upload, { ownerId: requestRecord.data.ownerId }))
      .map((record) => record.data)
      .filter((upload) => upload.sourceKind === "FILE_REQUEST" && upload.sourceId === submissionRecord.data.id && !["ABORTED", "EXPIRED"].includes(upload.state));
    if (
      existingUploads.length + 1 > submissionRecord.data.fileCount ||
      existingUploads.reduce((sum, upload) => sum + upload.sourceSizeBytes, 0) + input.sizeBytes > submissionRecord.data.totalSizeBytes
    ) throw new V2DomainError("SUBMISSION_RESERVATION_EXCEEDED", "Upload exceeds submission reservation", 413);
    const owner = await getUser(context, requestRecord.data.ownerId);
    const requestLimits = await fileRequestLimits(context, requestRecord.data, owner);
    validatePolicyChoice(requestLimits.encryptionPolicy, input.encrypted, "ENCRYPTION_POLICY", "Encryption");
    if (input.encrypted && !owner.ownerKeyVault) throw new V2DomainError("OWNER_KEY_UNAVAILABLE", "The owner has no encryption key yet", 409);
    validatePolicyChoice(requestLimits.integrityPolicy, input.integrityMode !== "none", "INTEGRITY_POLICY", "Integrity");
    if (requestLimits.requiredIntegrityMode && input.integrityMode !== requestLimits.requiredIntegrityMode)
      throw new V2DomainError("INTEGRITY_MODE_REQUIRED", `Integrity mode ${requestLimits.requiredIntegrityMode} is required`, 400);
    return {
      owner,
      limits: await getEffectiveContext(context, owner),
      sourceKind: "FILE_REQUEST",
      sourceId: submissionRecord.data.id,
      ...(requestRecord.data.creditHoldId ? { parentCreditHoldId: requestRecord.data.creditHoldId } : {}),
      // Received files outlive the request by the period fixed at its creation: that storage is priced too.
      pricingExpiryDays: Math.max(1, Math.ceil((new Date(filesDeleteAt(requestRecord.data)).getTime() - context.now().getTime()) / 86_400_000)),
      pricingGraceDays: receivedFilesGraceDays(requestRecord.data),
      pricingMaxDownloads: 0,
    };
  }
  const guestHash = hashOpaqueToken(input.source.token, context.config.tokenPepper);
  const guestRecord = await context.repository.findByTokenHash<GuestPassV2>(RECORD.guestPass, guestHash);
  if (!guestRecord || guestRecord.data.status !== "CLAIMED") throw new V2DomainError("GUEST_PASS_INVALID", "Guest pass is not claimed", 403);
  assertNotExpired(guestRecord.data.expiresAt, "GUEST_PASS_EXPIRED");
  if (
    !guestRecord.data.claimTokenHash ||
    !verifyOpaqueToken(input.source.claimToken, guestRecord.data.claimTokenHash, context.config.tokenPepper) ||
    !guestRecord.data.claimExpiresAt ||
    new Date(guestRecord.data.claimExpiresAt).getTime() <= context.now().getTime()
  ) throw new V2DomainError("GUEST_CLAIM_INVALID", "Guest claim is invalid or expired", 403);
  const existingUploads = (await context.repository.listRecords<UploadSessionV2>(RECORD.upload, { ownerId: guestRecord.data.ownerId }))
    .map((record) => record.data)
    .filter((upload) => isClaimUpload(guestRecord.data, upload) && !["ABORTED", "EXPIRED"].includes(upload.state));
  if (
    !guestRecord.data.claimedFileCount || !guestRecord.data.claimedTotalSizeBytes ||
    existingUploads.length + 1 > guestRecord.data.claimedFileCount ||
    existingUploads.reduce((sum, upload) => sum + upload.sourceSizeBytes, 0) + input.sizeBytes > guestRecord.data.claimedTotalSizeBytes
  ) throw new V2DomainError("GUEST_CLAIM_RESERVATION_EXCEEDED", "Upload exceeds guest claim reservation", 413);
  const owner = await getUser(context, guestRecord.data.ownerId);
  const guestLimits = await guestPassLimits(context, guestRecord.data, owner);
  validatePolicyChoice(guestLimits.encryptionPolicy, input.encrypted, "ENCRYPTION_POLICY", "Encryption");
  validatePolicyChoice(guestLimits.integrityPolicy, input.integrityMode !== "none", "INTEGRITY_POLICY", "Integrity");
  if (guestLimits.requiredIntegrityMode && input.integrityMode !== guestLimits.requiredIntegrityMode)
    throw new V2DomainError("INTEGRITY_MODE_REQUIRED", `Integrity mode ${guestLimits.requiredIntegrityMode} is required`, 400);
  return {
    owner,
    limits: await getEffectiveContext(context, owner),
    sourceKind: "GUEST_PASS",
    sourceId: guestRecord.data.id,
    ...(guestRecord.data.creditHoldId ? { parentCreditHoldId: guestRecord.data.creditHoldId } : {}),
    pricingExpiryDays: guestLimits.expiryDays,
    pricingMaxDownloads: guestLimits.maxDownloads,
  };
}

function validateUploadInput(context: V2Context, actor: UploadActor, input: CreateUploadV2Input): void {
  const storedSize = input.storedSizeBytes ?? input.sizeBytes;
  const expectedStoredSize = input.encrypted
    ? input.sizeBytes +
      Math.ceil(input.sizeBytes / ENCRYPTION_CHUNK_SIZE_BYTES) *
        AES_GCM_TAG_SIZE_BYTES
    : input.sizeBytes;
  if (storedSize !== expectedStoredSize) {
    throw new V2DomainError(
      "STORED_SIZE_MISMATCH",
      "Stored size does not match the exact upload plan",
      400,
      { expectedStoredSizeBytes: expectedStoredSize },
    );
  }
  if (input.sizeBytes > actor.limits.maxFileSizeBytes || storedSize > actor.limits.maxFileSizeBytes || storedSize > context.config.uploadMaxFileSizeBytes) {
    throw new V2DomainError("FILE_TOO_LARGE", "File exceeds the allowed size", 413);
  }
  if (input.encrypted && !actor.limits.canUseEncryption) throw new V2DomainError("ENCRYPTION_FORBIDDEN", "Encryption is disabled", 403);
  if (input.integrityMode === "none" && !actor.limits.canDisableIntegrity) throw new V2DomainError("INTEGRITY_REQUIRED", "Integrity verification is required", 403);
  if (actor.owner.storageUsedBytes + actor.owner.storageReservedBytes + storedSize > actor.limits.storageQuotaBytes) {
    throw new V2DomainError("STORAGE_QUOTA_EXCEEDED", "Storage quota exceeded", 413);
  }
}

async function resolveEstimate(context: V2Context, actor: UploadActor, input: CreateUploadV2Input): Promise<CostEstimateV2 | undefined> {
  const ownerId = actor.owner.id;
  if (input.costEstimateId) {
    const settings = await getSettings(context);
    const record = await context.repository.getRecord<CostEstimateV2>(RECORD.estimate, input.costEstimateId);
    if (
      !record ||
      record.data.ownerId !== ownerId ||
      record.data.catalogVersion !== settings.creditCatalog.version ||
      new Date(record.data.expiresAt).getTime() <= context.now().getTime()
    ) {
      throw new V2DomainError("COST_ESTIMATE_INVALID", "Cost estimate is invalid or expired", 409);
    }
    const allocated = (await context.repository.listRecords<UploadSessionV2>(RECORD.upload, { ownerId }))
      .map((entry) => entry.data)
      .filter((upload) => upload.costEstimateId === record.data.id && !["ABORTED", "EXPIRED"].includes(upload.state));
    const allocatedBytes = allocated.reduce((sum, upload) => sum + upload.sourceSizeBytes, 0);
    if (allocated.length >= record.data.fileCount || allocatedBytes + input.sizeBytes > record.data.totalBytes) {
      throw new V2DomainError("COST_ESTIMATE_ALLOCATION_EXCEEDED", "Upload does not fit the quoted file group", 409);
    }
    return record.data;
  }
  const [settings, ctx] = await Promise.all([getSettings(context), getEffectiveContext(context, actor.owner)]);
  if (!settings.creditCatalog.enabled) return undefined;
  if (actor.sourceKind === "ACCOUNT" && ctx.uploadPolicy.requireCostEstimateForAccountUploads) {
    throw new V2DomainError("COST_CONFIRMATION_REQUIRED", "A current cost estimate must be confirmed before uploading", 409);
  }
  return createEstimate(context, ownerId, {
    files: [{ sizeBytes: input.sizeBytes }],
    expiryDays: actor.pricingExpiryDays ?? 7,
    graceDays: actor.pricingGraceDays ?? 0,
    maxDownloads: actor.pricingMaxDownloads === undefined ? 10 : actor.pricingMaxDownloads,
  });
}

async function reserveUploadAllocation(
  context: V2Context,
  upload: UploadSessionV2,
  estimate: CostEstimateV2 | undefined,
): Promise<void> {
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.user, upload.ownerId);
    const owner = await getUser(context, upload.ownerId);
    const ctx = await getEffectiveContext(context, owner);
    const activeUploads = await context.repository.listRecords<UploadSessionV2>(RECORD.upload, {
      ownerId: upload.ownerId,
      status: ["RESERVED", "UPLOADING", "VERIFYING", "FAILED"],
    });
    const maximum = ctx.maxActiveUploads;
    if (activeUploads.length >= maximum) throw new V2DomainError("ACTIVE_UPLOAD_LIMIT", "Concurrent upload limit reached", 429, { maximum });
    if (estimate) {
      await context.repository.lockRecord(RECORD.estimate, estimate.id);
      const fresh = (await context.repository.getRecord<CostEstimateV2>(RECORD.estimate, estimate.id))?.data;
      if (!fresh || fresh.ownerId !== upload.ownerId || new Date(fresh.expiresAt).getTime() <= context.now().getTime()) {
        throw new V2DomainError("COST_ESTIMATE_INVALID", "Cost estimate is invalid or expired", 409);
      }
      const allocated = (await context.repository.listRecords<UploadSessionV2>(RECORD.upload, { ownerId: upload.ownerId }))
        .map((entry) => entry.data)
        .filter((item) => item.costEstimateId === fresh.id && !["ABORTED", "EXPIRED"].includes(item.state));
      const allocatedBytes = allocated.reduce((sum, item) => sum + item.sourceSizeBytes, 0);
      if (allocated.length >= fresh.fileCount || allocatedBytes + upload.sourceSizeBytes > fresh.totalBytes) {
        throw new V2DomainError("COST_ESTIMATE_ALLOCATION_EXCEEDED", "Upload does not fit the quoted file group", 409);
      }
    }
    await putUpload(context, upload);
  });
}

function estimateChargeShare(estimate: CostEstimateV2, fileBytes: number): number {
  if (estimate.totalBytes <= 0) return estimate.immediateMicros;
  const variable = estimate.maximumLifecycleMicros - estimate.fixedMicros;
  return Math.max(0, Math.round((variable * fileBytes) / estimate.totalBytes + estimate.fixedMicros / estimate.fileCount));
}

function estimateSettlementShare(estimate: CostEstimateV2, fileBytes: number): number {
  if (estimate.totalBytes <= 0) return estimate.immediateMicros + estimate.storageMicros;
  const billableNow = estimate.immediateMicros + estimate.storageMicros;
  return Math.max(0, Math.round((billableNow * fileBytes) / estimate.totalBytes));
}

function estimateStorageShare(estimate: CostEstimateV2, fileBytes: number): number {
  if (estimate.totalBytes <= 0) return 0;
  return Math.max(0, Math.round((estimate.storageMicros * fileBytes) / estimate.totalBytes));
}

async function reserveStorage(context: V2Context, ownerId: string, bytes: number): Promise<void> {
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.user, ownerId);
    const owner = await getUser(context, ownerId);
    const ctx = await getEffectiveContext(context, owner);
    if (owner.storageUsedBytes + owner.storageReservedBytes + bytes > ctx.storageQuotaBytes) {
      throw new V2DomainError("STORAGE_QUOTA_EXCEEDED", "Storage quota exceeded", 413);
    }
    await putUser(context, { ...owner, storageReservedBytes: owner.storageReservedBytes + bytes, updatedAt: context.now().toISOString() });
  });
}

async function unreserveStorage(context: V2Context, ownerId: string, bytes: number): Promise<void> {
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.user, ownerId);
    const user = await getUser(context, ownerId);
    await putUser(context, { ...user, storageReservedBytes: Math.max(0, user.storageReservedBytes - bytes), updatedAt: context.now().toISOString() });
  });
}

function assertUploadActive(upload: UploadSessionV2): void {
  if (!["RESERVED", "UPLOADING", "FAILED"].includes(upload.state)) {
    throw new V2DomainError("UPLOAD_NOT_ACTIVE", "Upload is not active", 409);
  }
  assertNotExpired(upload.expiresAt, "UPLOAD_EXPIRED");
}

function validateCompletionMetadata(
  upload: UploadSessionV2,
  input: { integrity?: { sha256?: string | undefined; crc32c?: string | undefined } | undefined; crypto?: StoredFileV2["crypto"] | undefined },
): void {
  if (upload.integrityMode === "sha256" && !input.integrity?.sha256) throw new V2DomainError("SHA256_REQUIRED", "SHA-256 is required", 400);
  if (upload.integrityMode === "crc32c" && !input.integrity?.crc32c) throw new V2DomainError("CRC32C_REQUIRED", "CRC32C is required", 400);
  if (upload.encrypted && !input.crypto) throw new V2DomainError("CRYPTO_MANIFEST_REQUIRED", "Crypto manifest is required", 400);
  // Without it nobody could ever open the file: not the owner, and the sender keeps nothing.
  if (upload.encrypted && upload.sourceKind === "FILE_REQUEST" && !input.crypto?.ownerWrappedCek)
    throw new V2DomainError("OWNER_KEY_REQUIRED", "The file key must be wrapped for the owner of the request", 400);
  if (!upload.encrypted && input.crypto) throw new V2DomainError("UNEXPECTED_CRYPTO_MANIFEST", "Crypto manifest is not allowed", 400);
  if (input.crypto && (input.crypto.originalSizeBytes !== upload.sourceSizeBytes || input.crypto.encryptedSizeBytes !== upload.expectedStoredSizeBytes)) {
    throw new V2DomainError("CRYPTO_SIZE_MISMATCH", "Crypto manifest sizes do not match upload", 400);
  }
  if (input.crypto) {
    const chunks = [...input.crypto.chunks].sort((left, right) => left.index - right.index);
    const plaintextBytes = chunks.reduce((sum, chunk) => sum + chunk.plaintextSizeBytes, 0);
    const ciphertextBytes = chunks.reduce((sum, chunk) => sum + chunk.ciphertextSizeBytes, 0);
    const ivs = new Set(chunks.map((chunk) => chunk.iv));
    const invalidSequence = chunks.some((chunk, index) => (
      chunk.index !== index ||
      chunk.plaintextSizeBytes !==
        (index === chunks.length - 1
          ? upload.sourceSizeBytes -
            ENCRYPTION_CHUNK_SIZE_BYTES * (chunks.length - 1)
          : ENCRYPTION_CHUNK_SIZE_BYTES) ||
      chunk.ciphertextSizeBytes !==
        chunk.plaintextSizeBytes + AES_GCM_TAG_SIZE_BYTES ||
      !/^[A-Za-z0-9_-]{16}$/.test(chunk.iv)
    ));
    if (
      input.crypto.chunkSizeBytes !== ENCRYPTION_CHUNK_SIZE_BYTES ||
      invalidSequence || ivs.size !== chunks.length ||
      plaintextBytes !== input.crypto.originalSizeBytes ||
      ciphertextBytes !== input.crypto.encryptedSizeBytes
    ) throw new V2DomainError("CRYPTO_MANIFEST_INVALID", "Crypto chunks are inconsistent or reuse an IV", 400);
  }
}

async function putUpload(context: V2Context, upload: UploadSessionV2): Promise<void> {
  await context.repository.putRecord(RECORD.upload, upload.id, upload, {
    ownerId: upload.ownerId,
    status: upload.state,
    createdAt: upload.createdAt,
    updatedAt: upload.updatedAt,
  });
}

export function publicUpload(upload: UploadSessionV2) {
  const { multipartUploadId: _secret, creditHoldId: _hold, accessTokenHash: _access, ...safe } = upload;
  return safe;
}
