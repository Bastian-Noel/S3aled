/** Figures over a period, for the administration's statistics page. Counts and sizes only: no file name, no address. */
import { t } from "./language.js";
import type {
  AccountTypeV2, CreditLedgerEntryV2, DownloadSessionV2, FileRequestSubmissionV2, FileRequestV2, GuestPassV2, NotificationJobV2, SessionV2, StoredFileV2, TransferV2, UploadSessionV2, UserV2,
} from "@s3aled/domain";
import { getSettings, publicCreditCatalog, RECORD, toDisplayCreditMicros, type V2Context } from "./core.js";
import { storageLabels } from "./storage-registry.js";

const DAY = 86_400_000;
export const STATISTIC_PERIODS = [7, 30, 90, 365] as const;
export type StatisticPeriod = (typeof STATISTIC_PERIODS)[number];
const MB = 1024 ** 2;
const sizeSteps = () => [[t("Moins de 10 Mo"), 10 * MB], [t("10 à 100 Mo"), 100 * MB], [t("100 Mo à 1 Go"), 1024 * MB], [t("1 à 10 Go"), 10_240 * MB], [t("Plus de 10 Go"), Infinity]] as const;

function family(mimeType: string, name: string): string {
  const type = mimeType.toLowerCase();
  const extension = name.toLowerCase().split(".").pop() ?? "";
  if (/zip|rar|7z|tar|gzip|bzip|x-xz|zstd/u.test(type) || /^(?:zip|rar|7z|tar|gz|bz2|xz|zst)$/u.test(extension)) return t("Archives");
  if (type.startsWith("image/")) return t("Images");
  if (type.startsWith("video/")) return t("Vidéos");
  if (type.startsWith("audio/")) return t("Sons");
  if (/^text\/|pdf|word|excel|powerpoint|officedocument|opendocument|rtf|epub|json|xml/u.test(type) || /^(?:pdf|docx?|xlsx?|pptx?|od[tsp]|txt|md|csv)$/u.test(extension)) return t("Documents");
  return t("Autres");
}

/** Starts of the columns, oldest first, on the reader's own days: a day, a week or a month each. */
export function periodColumns(now: number, days: StatisticPeriod, offsetMinutes: number): { unit: "day" | "week" | "month"; starts: number[]; before: number } {
  const shift = offsetMinutes * 60_000;
  const local = new Date(now - shift);
  const today = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  if (days === 365) {
    const month = (back: number) => Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - back, 1) + shift;
    return { unit: "month", starts: Array.from({ length: 12 }, (_, index) => month(11 - index)), before: month(23) };
  }
  const step = days === 90 ? 7 : 1;
  const count = days === 90 ? 13 : days;
  const first = today - (count * step - 1) * DAY + shift;
  return { unit: step === 7 ? "week" : "day", starts: Array.from({ length: count }, (_, index) => first + index * step * DAY), before: first - count * step * DAY };
}

export async function buildStatistics(context: V2Context, days: StatisticPeriod, offsetMinutes: number) {
  const now = context.now().getTime();
  const { repository } = context;
  const all = async <T,>(type: string) => (await repository.listRecords<T>(type)).map((record) => record.data);
  const [settings, labels, users, types, files, transfers, downloads, requests, submissions, passes, uploads, sessions, jobs, ledger] = await Promise.all([
    getSettings(context), storageLabels(context), all<UserV2>(RECORD.user), all<AccountTypeV2>(RECORD.accountType), all<StoredFileV2>(RECORD.file), all<TransferV2>(RECORD.transfer), all<DownloadSessionV2>(RECORD.download),
    all<FileRequestV2>(RECORD.fileRequest), all<FileRequestSubmissionV2>(RECORD.submission), all<GuestPassV2>(RECORD.guestPass), all<UploadSessionV2>(RECORD.upload), all<SessionV2>(RECORD.session), all<NotificationJobV2>(RECORD.notification), all<CreditLedgerEntryV2>(RECORD.ledger),
  ]);
  const { unit, starts, before } = periodColumns(now, days, offsetMinutes);
  const start = starts[0]!;
  const at = (value: string | undefined) => (value ? Date.parse(value) : NaN);
  const inPeriod = (value: string | undefined) => at(value) >= start && at(value) <= now;
  const received = files.filter((file) => file.status !== "PENDING");
  const sizes = new Map(files.map((file) => [file.id, file.storedSizeBytes]));
  const done = downloads.filter((item) => item.state === "COMPLETED");
  const downloadedBytes = (item: DownloadSessionV2) => (item.fileIds ?? [item.fileId]).reduce((sum, id) => sum + (sizes.get(id) ?? 0), 0);

  /** One figure along the period, with its total and the total of the same time just before. */
  const measure = <T,>(items: T[], date: (item: T) => string | undefined, amount: (item: T) => number = () => 1) => {
    const values = starts.map(() => 0);
    let previous = 0;
    for (const item of items) {
      const time = at(date(item));
      if (time >= before && time < start) previous += amount(item);
      if (!(time >= start && time <= now)) continue;
      let index = starts.length - 1;
      while (index > 0 && starts[index]! > time) index--;
      values[index]! += amount(item);
    }
    return { values, total: values.reduce((sum, value) => sum + value, 0), previous };
  };
  const steps = sizeSteps();
  const split = <T,>(items: T[], key: (item: T) => string, amount: (item: T) => number, order?: readonly string[]) => {
    const groups = new Map<string, { count: number; bytes: number }>((order ?? []).map((label) => [label, { count: 0, bytes: 0 }]));
    for (const item of items) { const group = groups.get(key(item)) ?? { count: 0, bytes: 0 }; group.count += 1; group.bytes += amount(item); groups.set(key(item), group); }
    const rows = [...groups].map(([label, group]) => ({ label, ...group }));
    return order ? rows : rows.sort((left, right) => right.bytes - left.bytes || right.count - left.count);
  };

  const people = new Map(users.map((user) => [user.id, user]));
  const alive = users.filter((user) => user.status !== "DELETED");
  const profileNames = new Map(types.map((type) => [type.id, type.label]));
  const periodFiles = received.filter((file) => inPeriod(file.createdAt));
  const stored = files.filter((file) => file.status === "AVAILABLE");
  const periodShares = transfers.filter((item) => inPeriod(item.createdAt));
  const hours = Array.from({ length: 24 }, () => 0);
  for (const file of periodFiles) hours[new Date(at(file.createdAt) - offsetMinutes * 60_000).getUTCHours()]! += 1;
  const sent = new Map<string, { bytes: number; files: number }>();
  for (const file of periodFiles) { const row = sent.get(file.ownerId) ?? { bytes: 0, files: 0 }; row.bytes += file.storedSizeBytes; row.files += 1; sent.set(file.ownerId, row); }
  const ended = uploads.filter((item) => inPeriod(item.completedAt ?? item.updatedAt));
  // Small files say more about the round trips than about the connection.
  const rates = ended.filter((item) => item.state === "COMPLETED" && item.completedAt && item.sourceSizeBytes >= MB)
    .map((item) => item.sourceSizeBytes / Math.max(0.2, (at(item.completedAt) - at(item.createdAt)) / 1000)).sort((left, right) => left - right);
  const lifetimes = periodShares.map((item) => (at(item.expiresAt) - at(item.createdAt)) / DAY).filter((value) => value > 0).sort((left, right) => left - right);
  const middle = (values: number[]) => (values.length ? values[Math.floor(values.length / 2)]! : null);
  const display = (amount: number) => toDisplayCreditMicros(settings.creditCatalog, amount);

  return {
    generatedAt: context.now().toISOString(), days, unit, starts: starts.map((value) => new Date(value).toISOString()),
    /** Past these, files, downloads and e-mails are forgotten: older figures are lower than what really happened. */
    keptDays: { files: settings.retention.transferFullDetailRetentionDays },
    money: publicCreditCatalog(settings.creditCatalog),
    measures: {
      bytes: measure(received, (file) => file.createdAt, (file) => file.storedSizeBytes),
      files: measure(received, (file) => file.createdAt),
      shares: measure(transfers, (item) => item.createdAt),
      downloads: measure(done, (item) => item.completedAt ?? item.updatedAt),
      downloadedBytes: measure(done, (item) => item.completedAt ?? item.updatedAt, downloadedBytes),
      accounts: measure(users, (user) => user.createdAt),
      deposits: measure(submissions.filter((item) => item.state === "COMPLETED"), (item) => item.completedAt ?? item.updatedAt),
      spent: measure(ledger.filter((entry) => entry.amountMicros < 0), (entry) => entry.createdAt, (entry) => display(-entry.amountMicros)),
    },
    hours,
    files: {
      families: split(periodFiles, (file) => family(file.mimeType, file.name), (file) => file.storedSizeBytes),
      sizes: split(periodFiles, (file) => steps.find(([, limit]) => file.storedSizeBytes < limit)![0], (file) => file.storedSizeBytes, steps.map(([label]) => label)),
      sources: split(periodFiles, (file) => (file.sourceKind === "GUEST_PASS" ? t("Lien d’envoi invité") : file.sourceKind === "FILE_REQUEST" ? t("Demande de fichiers") : t("Compte")), (file) => file.storedSizeBytes),
      storages: split(stored, (file) => labels.get(file.storageId ?? "main") ?? t("Stockage retiré"), (file) => file.storedSizeBytes),
      encrypted: periodFiles.filter((file) => file.encrypted).length,
    },
    shares: {
      withPassword: periodShares.filter((item) => item.passwordHash).length,
      withLimit: periodShares.filter((item) => item.maxDownloads !== null).length,
      byMail: periodShares.filter((item) => (item.emailedCount ?? 0) > 0).length,
      byGuest: periodShares.filter((item) => item.createdByGuest).length,
      neverDownloaded: periodShares.filter((item) => item.downloadCount === 0).length,
      downloadsEach: periodShares.length ? periodShares.reduce((sum, item) => sum + item.downloadCount, 0) / periodShares.length : null,
      lifetimeDays: middle(lifetimes),
    },
    receiving: { requests: requests.filter((item) => inPeriod(item.createdAt)).length, passes: passes.filter((item) => inPeriod(item.createdAt)).length, bytes: periodFiles.filter((file) => file.sourceKind !== "ACCOUNT").reduce((sum, file) => sum + file.storedSizeBytes, 0) },
    uploads: { completed: ended.filter((item) => item.state === "COMPLETED").length, failed: ended.filter((item) => item.state === "FAILED").length, abandoned: ended.filter((item) => item.state === "EXPIRED" || item.state === "ABORTED").length, bytesPerSecond: middle(rates) },
    mail: { sent: jobs.filter((job) => job.state === "SENT" && inPeriod(job.updatedAt)).length, failed: jobs.filter((job) => job.state === "FAILED" && inPeriod(job.updatedAt)).length },
    accounts: {
      total: alive.length,
      signedIn: new Set(sessions.filter((item) => inPeriod(item.lastSeenAt)).map((item) => item.userId)).size,
      senders: [...sent.keys()].filter((id) => people.has(id)).length,
      twoFactor: alive.filter((user) => user.twoFactor).length,
      profiles: split(alive, (user) => profileNames.get(user.accountTypeId) ?? user.accountTypeId, (user) => user.storageUsedBytes),
      top: [...sent].map(([id, row]) => ({ id, displayName: people.get(id)?.displayName ?? t("Compte supprimé"), ...row })).sort((left, right) => right.bytes - left.bytes).slice(0, 10),
    },
  };
}
