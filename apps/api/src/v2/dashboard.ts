import type {
  CreditLedgerEntryV2,
  FileRequestV2,
  GuestPassV2,
  StoredFileV2,
  TransferV2,
  UserV2,
} from "@s3aled/domain";
import { getSettings, publicCreditCatalog, RECORD, toDisplayCreditMicros, type V2Context } from "./core.js";

/** Aggregates dashboard data without requiring a separate analytics database. */
export async function buildAdminDashboard(context: V2Context) {
  const [settings, users, files, transfers, requests, passes, ledger] = await Promise.all([
    getSettings(context),
    context.repository.listRecords<UserV2>(RECORD.user),
    context.repository.listRecords<StoredFileV2>(RECORD.file),
    context.repository.listRecords<TransferV2>(RECORD.transfer),
    context.repository.listRecords<FileRequestV2>(RECORD.fileRequest),
    context.repository.listRecords<GuestPassV2>(RECORD.guestPass),
    context.repository.listRecords<CreditLedgerEntryV2>(RECORD.ledger),
  ]);
  const availableFiles = files.filter((record) => record.data.status === "AVAILABLE");
  const chargedByUser = new Map<string, number>();
  for (const record of ledger) {
    if (record.data.amountMicros < 0) chargedByUser.set(record.data.userId, (chargedByUser.get(record.data.userId) ?? 0) - record.data.amountMicros);
  }
  const display = (amount: number) => toDisplayCreditMicros(settings.creditCatalog, amount);
  const daily = buildDailySeries(context.now(), files.map((item) => item.data), transfers.map((item) => item.data), ledger.map((item) => item.data), display);

  return {
    generatedAt: context.now().toISOString(),
    costDisplay: publicCreditCatalog(settings.creditCatalog),
    users: {
      total: users.length,
      active: users.filter((record) => record.data.status === "ACTIVE").length,
      disabled: users.filter((record) => record.data.status === "DISABLED").length,
      deleted: users.filter((record) => record.data.status === "DELETED").length,
      byRole: countBy(users.map((record) => record.data.role)),
    },
    storage: {
      usedBytes: availableFiles.reduce((sum, record) => sum + record.data.storedSizeBytes, 0),
      sourceBytes: availableFiles.reduce((sum, record) => sum + record.data.sourceSizeBytes, 0),
      fileCount: availableFiles.length,
      encryptedFileCount: availableFiles.filter((record) => record.data.encrypted).length,
    },
    transfers: {
      total: transfers.length,
      byStatus: countBy(transfers.map((record) => record.data.status)),
      downloads: transfers.reduce((sum, record) => sum + record.data.downloadCount, 0),
    },
    collection: {
      fileRequests: { total: requests.length, byStatus: countBy(requests.map((record) => record.data.status)) },
      guestPasses: { total: passes.length, byStatus: countBy(passes.map((record) => record.data.status)) },
      completedSubmissions: requests.reduce((sum, record) => sum + record.data.submissionCount, 0),
    },
    credits: {
      netDisplayMicros: display(ledger.reduce((sum, record) => sum + record.data.amountMicros, 0)),
      chargedDisplayMicros: display(-ledger.filter((record) => record.data.amountMicros < 0).reduce((sum, record) => sum + record.data.amountMicros, 0)),
      refundedDisplayMicros: display(ledger.filter((record) => record.data.kind === "REFUND").reduce((sum, record) => sum + record.data.amountMicros, 0)),
    },
    topUsers: users.map((record) => ({
      id: record.data.id,
      username: record.data.username,
      displayName: record.data.displayName,
      storageUsedBytes: record.data.storageUsedBytes,
      chargedDisplayMicros: display(chargedByUser.get(record.data.id) ?? 0),
    })).sort((left, right) => right.storageUsedBytes - left.storageUsedBytes).slice(0, 20),
    daily,
  };
}

function buildDailySeries(
  now: Date,
  files: StoredFileV2[],
  transfers: TransferV2[],
  ledger: CreditLedgerEntryV2[],
  display: (amount: number) => number,
) {
  const days = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(now);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() - (29 - index));
    return { date: date.toISOString().slice(0, 10), uploadedBytes: 0, files: 0, transfers: 0, chargedDisplayMicros: 0 };
  });
  const byDate = new Map(days.map((day) => [day.date, day]));
  for (const file of files) {
    const day = byDate.get(file.createdAt.slice(0, 10));
    if (day) { day.files += 1; day.uploadedBytes += file.storedSizeBytes; }
  }
  for (const transfer of transfers) {
    const day = byDate.get(transfer.createdAt.slice(0, 10));
    if (day) day.transfers += 1;
  }
  for (const entry of ledger) {
    const day = byDate.get(entry.createdAt.slice(0, 10));
    if (day && entry.amountMicros < 0) day.chargedDisplayMicros += display(-entry.amountMicros);
  }
  return days;
}

function countBy(values: string[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const value of values) result[value] = (result[value] ?? 0) + 1;
  return result;
}
