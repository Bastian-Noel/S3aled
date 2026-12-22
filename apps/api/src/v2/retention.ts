/**
 * End of life of everything that is not a share: what a finished receiving link becomes, when its files go, and how
 * long internal records are kept. Durations come from the retention settings; shares keep their own rules (maintenance.ts).
 */
import {
  V2DomainError,
  type AppSettingsV2,
  type DownloadSessionV2,
  type FileRequestSubmissionV2,
  type FileRequestV2,
  type GuestPassV2,
  type NotificationJobV2,
  type StoredFileV2,
  type TransferV2,
} from "@s3aled/domain";
import { getSettings, RECORD, type V2Context } from "./core.js";
import { deleteFile } from "./uploads.js";

const DAY = 86_400_000;
const time = (value: string) => new Date(value).getTime();
const afterDays = (value: string, days: number) => new Date(time(value) + days * DAY).toISOString();
const latest = (left: string, right: string) => (time(left) >= time(right) ? left : right);

/** When the files received by a request are removed: at its end for a former request, after the period fixed at creation otherwise. */
export const filesDeleteAt = (request: Pick<FileRequestV2, "expiresAt" | "filesDeleteAt">): string => request.filesDeleteAt ?? request.expiresAt;
export const receivedFilesGraceDays = (request: Pick<FileRequestV2, "expiresAt" | "filesDeleteAt">): number =>
  Math.max(0, Math.round((time(filesDeleteAt(request)) - time(request.expiresAt)) / DAY));
export const withGrace = (expiresAt: string, days: number): string => afterDays(expiresAt, days);

type Retention = AppSettingsV2["retention"];

/** When the request and its senders' names leave the list and the database. Never while it still holds files. */
export function fileRequestRemovedAt(request: FileRequestV2, retention: Retention): string {
  if (request.status === "DELETED") return request.updatedAt;
  const end = request.status === "CLOSED" ? request.updatedAt : request.expiresAt;
  return latest(afterDays(end, retention.closedLinkRetentionDays), filesDeleteAt(request));
}

/** A guest link leaves the list after its last use, its revocation or its expiry. The shares it created are not affected. */
export function guestPassRemovedAt(pass: GuestPassV2, retention: Retention): string {
  const end = pass.status === "CONSUMED" ? pass.consumedAt ?? pass.updatedAt : pass.status === "REVOKED" ? pass.updatedAt : pass.expiresAt;
  return afterDays(end, retention.closedLinkRetentionDays);
}

/** Deletes what a request received. True once nothing is left; false when a storage did not answer (tried again next time). */
export async function removeReceivedFiles(context: V2Context, request: FileRequestV2): Promise<boolean> {
  const submissions = (await context.repository.listRecords<FileRequestSubmissionV2>(RECORD.submission, { ownerId: request.ownerId }))
    .filter((record) => record.data.requestId === request.id);
  let complete = true;
  for (const fileId of submissions.flatMap((record) => record.data.fileIds)) {
    try {
      await deleteFile(context, request.ownerId, fileId);
    } catch (error) {
      if (!(error instanceof V2DomainError && error.code === "FILE_NOT_FOUND")) complete = false;
    }
  }
  return complete;
}

export interface PurgeResult { receivedFilesRemoved: number; linksRemoved: number; technicalRecordsRemoved: number; failedSteps: string[] }

/** Runs at the end of maintenance. Each step stands alone: one that fails never stops the others. */
export async function purgeFinishedRecords(context: V2Context): Promise<PurgeResult> {
  const { retention } = await getSettings(context);
  const now = context.now().getTime();
  const result: PurgeResult = { receivedFilesRemoved: 0, linksRemoved: 0, technicalRecordsRemoved: 0, failedSteps: [] };
  const step = async (name: string, run: () => Promise<void>) => {
    try { await run(); } catch { result.failedSteps.push(name); }
  };
  const { repository } = context;

  await step("received-files", async () => {
    for (const { data } of await repository.listRecords<FileRequestV2>(RECORD.fileRequest, { status: ["EXPIRED", "CLOSED"] })) {
      if (data.filesDeletedAt || time(filesDeleteAt(data)) > now || !(await removeReceivedFiles(context, data))) continue;
      const updated: FileRequestV2 = { ...data, filesDeletedAt: context.now().toISOString() };
      await repository.putRecord(RECORD.fileRequest, data.id, updated, {
        ownerId: data.ownerId, tokenHash: data.tokenHash, status: data.status, createdAt: data.createdAt, updatedAt: data.updatedAt,
      });
      result.receivedFilesRemoved += 1;
    }
  });

  await step("file-requests", async () => {
    for (const { data } of await repository.listRecords<FileRequestV2>(RECORD.fileRequest, { status: ["EXPIRED", "CLOSED", "DELETED"] })) {
      if (time(fileRequestRemovedAt(data, retention)) > now || (data.status !== "DELETED" && !data.filesDeletedAt)) continue;
      if (data.status === "DELETED" && !(await removeReceivedFiles(context, data))) continue;
      for (const submission of await repository.listRecords<FileRequestSubmissionV2>(RECORD.submission, { ownerId: data.ownerId }))
        if (submission.data.requestId === data.id) await repository.deleteRecord(RECORD.submission, submission.id);
      await repository.deleteRecord(RECORD.fileRequest, data.id);
      result.linksRemoved += 1;
    }
  });

  await step("abandoned-deposits", async () => {
    // A deposit never finished keeps a name and an address for nothing.
    for (const { id, data } of await repository.listRecords<FileRequestSubmissionV2>(RECORD.submission, { status: ["RESERVED", "UPLOADING", "FAILED", "EXPIRED"] }))
      if (time(data.expiresAt) + DAY <= now) { await repository.deleteRecord(RECORD.submission, id); result.technicalRecordsRemoved += 1; }
  });

  await step("guest-passes", async () => {
    for (const { data } of await repository.listRecords<GuestPassV2>(RECORD.guestPass, { status: ["CONSUMED", "REVOKED", "EXPIRED"] })) {
      if (time(guestPassRemovedAt(data, retention)) > now) continue;
      await repository.deleteRecord(RECORD.guestPass, data.id);
      result.linksRemoved += 1;
    }
  });

  await step("requests-and-reports", async () => {
    // Proof of an answer is kept a year; a code only while it works.
    for (const { id, data } of await repository.listRecords<{ expiresAt: string }>(RECORD.privacyRequest, { status: ["CODE"] }))
      if (time(data.expiresAt) <= now) await repository.deleteRecord(RECORD.privacyRequest, id);
    for (const [type, status] of [[RECORD.privacyRequest, ["DONE", "REFUSED", "CANCELLED"]], [RECORD.report, ["BLOCKED", "DISMISSED", "REMOVED"]]] as const)
      for (const record of await repository.listRecords(type, { status: [...status] }))
        if (record.index.updatedAt && time(record.index.updatedAt) + 365 * DAY <= now) { await repository.deleteRecord(type, record.id); result.technicalRecordsRemoved += 1; }
  });

  await step("link-access", async () => {
    for (const { id, data } of await repository.listRecords<{ expiresAt: string }>(RECORD.signup, { status: ["CODE"] }))
      if (time(data.expiresAt) <= now) await repository.deleteRecord(RECORD.signup, id);
    for (const { id, data } of await repository.listRecords<{ expiresAt: string }>(RECORD.linkAccess))
      if (time(data.expiresAt) <= now) await repository.deleteRecord(RECORD.linkAccess, id);
  });

  const before = now - retention.technicalRecordRetentionDays * DAY;
  const purge = (type: string, status: string[] | undefined, keep: (data: never) => boolean = () => false) => step(type, async () => {
    for (const record of await repository.listRecords<never>(type, status ? { status } : {})) {
      const touched = record.index.updatedAt ?? record.index.createdAt;
      if (!touched || time(touched) > before || keep(record.data)) continue;
      await repository.deleteRecord(type, record.id);
      result.technicalRecordsRemoved += 1;
    }
  });
  // A share's cost is read from its downloads and its quote until its details are forgotten.
  const [transfers, files] = await Promise.all([
    repository.listRecords<TransferV2>(RECORD.transfer),
    repository.listRecords<StoredFileV2>(RECORD.file),
  ]);
  const detailed = transfers.map((record) => record.data).filter((transfer) => !transfer.detailsForgottenAt);
  const detailedIds = new Set(detailed.map((transfer) => transfer.id));
  const quotes = new Set([...detailed.map((transfer) => transfer.costEstimateId), ...files.map((record) => record.data.costEstimateId)]);
  await purge(RECORD.session, ["REVOKED", "EXPIRED"]);
  await purge(RECORD.passwordReset, undefined);
  await purge(RECORD.upload, ["COMPLETED", "ABORTED", "EXPIRED"]);
  await purge(RECORD.hold, ["SETTLED", "RELEASED", "EXPIRED"]);
  await purge(RECORD.estimate, undefined, (data: { id: string }) => quotes.has(data.id));
  await purge(RECORD.download, ["COMPLETED", "FAILED"], (data: DownloadSessionV2) => detailedIds.has(data.transferId));
  await purge(RECORD.notification, ["SENT"]);
  await purge(RECORD.notification, ["FAILED"], (data: NotificationJobV2) => data.attempts < 5);
  await purge(RECORD.profileAutomationEvent, undefined);
  return result;
}
