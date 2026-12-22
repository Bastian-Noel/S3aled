/**
 * Receiving files: the owner's file requests (reusable deposit links on their quota) and guest passes (one external
 * send that becomes a share), plus the public deposit flow a visitor runs without an account.
 */
import { ClientApiError, SpeedHistory } from "@s3aled/client-core";
import { sealShareKeys, type UploadedClientFile } from "@s3aled/upload-client";
import { chooseDownloadStrategy, V2DownloadClient, type PublicTransferFile } from "@s3aled/download-client";
import { createServiceWorkerDownloadSink, detectDownloadEnvironment } from "./download-stream";
import type { SelectedFile } from "./upload-model";
import { measured, ownerVaultUnlocked, transport, unwrapOwnerFileKey, uploadClient, type UploadProgress } from "./upload-api";

const downloadClient = new V2DownloadClient({ transport });

/** Who a receiving link is for: e-mailed to them, reserved to them, or both. */
export interface LinkEmails { recipientEmails?: string[]; restrictToRecipients?: boolean; emailRecipients?: boolean }

export type PolicyMode = "ALLOWED" | "FORBIDDEN" | "REQUIRED";

export interface FileRequestItem extends LinkEmails {
  blockedAt?: string;
  id: string;
  label: string;
  message?: string;
  status: "ACTIVE" | "CLOSED" | "EXPIRED" | "DELETED";
  expiresAt: string;
  maxSubmissionBytes: number;
  maxFilesPerSubmission: number;
  maxSubmissions: number | null;
  submissionCount: number;
  /** Files received so far (only in the list). */
  receivedFileCount?: number;
  receivedBytes?: number;
  requireSubmitterName: boolean;
  requireSubmitterEmail: boolean;
  encryptionPolicy: PolicyMode;
  integrityPolicy: PolicyMode;
  requiredIntegrityMode?: "none" | "sha256" | "crc32c" | null;
  followLimits?: Array<"SIZE" | "FILES">;
  /** When the received files are deleted, and when they were. */
  filesDeleteAt: string;
  filesDeletedAt?: string;
  /** When the line leaves the list. */
  removedAt: string;
  createdAt: string;
}

export interface SubmissionItem {
  id: string;
  submitterName?: string;
  submitterEmail?: string;
  submitterEmailVerified?: boolean;
  fileCount: number;
  totalSizeBytes: number;
  fileIds: string[];
  state: "RESERVED" | "UPLOADING" | "COMPLETED" | "FAILED" | "EXPIRED";
  createdAt: string;
  completedAt?: string;
  /** Files still available (deleted ones are left out). */
  files: ReceivedFile[];
}

/** Limits of a guest link that stay equal to those of its owner's account. */
export type FollowedLimit = "SIZE" | "FILES" | "EXPIRY" | "DOWNLOADS";

export interface GuestPassItem extends LinkEmails {
  blockedAt?: string;
  id: string;
  label: string;
  status: "AVAILABLE" | "CLAIMED" | "CONSUMED" | "REVOKED" | "EXPIRED";
  expiresAt: string;
  maxUploadBytes: number;
  maxFiles: number;
  transferExpiryDays: number;
  transferMaxDownloads: number | null;
  encryptionPolicy: PolicyMode;
  integrityPolicy: PolicyMode;
  requiredIntegrityMode?: "none" | "sha256" | "crc32c" | null;
  followOwnerLimits?: boolean;
  followLimits?: FollowedLimit[];
  maxSends?: number;
  sendCount?: number;
  allowGuestExpiry?: boolean;
  allowGuestDownloads?: boolean;
  allowGuestMessage?: boolean;
  guestEmailLimit?: number;
  allowGuestReceipt?: boolean;
  createdAt: string;
  consumedAt?: string;
  removedAt: string;
}

export interface ReceivedFile { id: string; name: string; relativePath?: string; sourceSizeBytes: number; encrypted: boolean }

export const depositUrl = (kind: "request" | "pass", token: string) =>
  `${window.location.origin}/${kind === "request" ? "demande" : "invite"}/${encodeURIComponent(token)}`;

// ---- Owner side -------------------------------------------------------------------------------------------------

export const listFileRequests = () => transport.request<{ items: FileRequestItem[] }>("/v2/file-requests?limit=200");
export const createFileRequest = (input: LinkEmails & {
  label: string; message?: string; expiresAt: string; maxSubmissionBytes: number; maxFilesPerSubmission: number;
  maxSubmissions: number | null; requireSubmitterName: boolean; requireSubmitterEmail: boolean;
  encryptionPolicy: PolicyMode; integrityPolicy: PolicyMode;
  followLimits: Array<"SIZE" | "FILES">; requiredIntegrityMode: "none" | "sha256" | "crc32c" | null;
}) => transport.request<{ request: FileRequestItem; token: string; emailed: number }>("/v2/file-requests", { method: "POST", body: { ...input, linkLocale: "fr" } });
export const deleteFileRequest = (id: string) => transport.request<void>(`/v2/file-requests/${id}`, { method: "DELETE" });
export const rotateFileRequest = (id: string) =>
  transport.request<{ request: FileRequestItem; token: string; emailed: number }>(`/v2/file-requests/${id}/rotate-token`, { method: "POST", body: { linkLocale: "fr" } });
export const listSubmissions = (id: string) => transport.request<{ items: SubmissionItem[] }>(`/v2/file-requests/${id}/submissions`);

export const listGuestPasses = () => transport.request<{ items: GuestPassItem[] }>("/v2/guest-passes?limit=200");
export const createGuestPass = (input: LinkEmails & {
  label: string; expiresAt: string; maxUploadBytes: number; maxFiles: number; transferExpiryDays: number;
  transferMaxDownloads: number | null; allowRecipientEmail: boolean; followLimits: FollowedLimit[]; maxSends: number;
  allowGuestExpiry: boolean; allowGuestDownloads: boolean; allowGuestMessage: boolean; guestEmailLimit: number; allowGuestReceipt: boolean; encryptionPolicy: PolicyMode; integrityPolicy: PolicyMode;
  requiredIntegrityMode: "none" | "sha256" | "crc32c" | null;
}) => transport.request<{ pass: GuestPassItem; token: string; emailed: number }>("/v2/guest-passes", { method: "POST", body: { ...input, linkLocale: "fr" } });
export const revokeGuestPass = (id: string) => transport.request<void>(`/v2/guest-passes/${id}`, { method: "DELETE" });

/** Short-lived signed URL. A plain file saves under its own name; an encrypted one comes with what decrypts it. */
const receivedFileUrl = (id: string) => transport.request<{ url: string; file: PublicTransferFile & { crypto?: { ownerWrappedCek?: string } } }>(`/v2/files/${id}/download-url`);

const saveAs = (url: string, name?: string) => {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.rel = "noopener";
  if (name) anchor.download = name;
  anchor.click();
};

/** Saves a received file: handed to the browser as is, or decrypted here with the account's key when it is encrypted. */
export async function downloadReceived(file: ReceivedFile, onProgress?: (percent: number) => void): Promise<void> {
  if (file.encrypted && !ownerVaultUnlocked()) throw new Error("OWNER_VAULT_SESSION_LOCKED");
  const signed = await receivedFileUrl(file.id);
  if (!file.encrypted) { saveAs(signed.url); return; }
  const contentKey = await unwrapOwnerFileKey(signed.file.crypto?.ownerWrappedCek ?? "");
  // No save dialog: several files may follow one another. Large ones stream to disk where the browser allows it.
  const { strategy } = chooseDownloadStrategy({ sizeBytes: signed.file.storedSizeBytes, encrypted: true }, { ...detectDownloadEnvironment(), hasFilePicker: false });
  const sink = strategy === "service-worker"
    ? await createServiceWorkerDownloadSink({ fileName: file.name, mimeType: signed.file.mimeType, sizeBytes: file.sourceSizeBytes }).catch(() => undefined)
    : undefined;
  const { blob } = await downloadClient.downloadOwnedFile(signed.file, {
    contentKey,
    url: signed.url,
    refreshUrl: async () => (await receivedFileUrl(file.id)).url,
    ...(sink ? { sink } : {}),
    onProgress: (snapshot) => { if (snapshot.stage === "processing") onProgress?.(Math.min(100, Math.round(snapshot.progressPercent))); },
  });
  if (!blob) return;
  const objectUrl = URL.createObjectURL(blob);
  saveAs(objectUrl, file.name);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
}

// ---- Public side (no account) ---------------------------------------------------------------------------------

export interface PublicDeposit {
  kind: "request" | "pass";
  label: string;
  message?: string;
  status?: GuestPassItem["status"];
  expiresAt: string;
  maxBytes: number;
  maxFiles: number;
  encryptionPolicy: PolicyMode;
  integrityPolicy: PolicyMode;
  requiredIntegrityMode: "none" | "sha256" | "crc32c" | null;
  maxFileBytes: number;
  zipAllowed: boolean;
  requireName: boolean;
  requireEmail: boolean;
  /** File request: public key of its owner, which encrypted files are locked for. */
  ownerPublicKeySpki?: string;
  /** Reserved link: the address confirmed with a code. */
  verifiedEmail?: string;
  /** Nothing can be received for now. */
  closed?: "NO_SPACE" | "MAINTENANCE";
  /** Guest link only: what the visitor may choose, within the link owner's current limits. */
  guest?: GuestOptions;
}

export interface GuestOptions {
  expiryDays: number;
  maxDownloads: number | null;
  sendsLeft: number;
  allowGuestExpiry: boolean;
  allowGuestDownloads: boolean;
  allowGuestMessage: boolean;
  guestEmailLimit: number;
  allowGuestReceipt: boolean;
}

/** A link reserved to chosen addresses, before the visitor has proved theirs. */
export interface LockedDeposit { locked: true; codeAvailable: boolean; status?: GuestPassItem["status"] }

const publicPath = (kind: "request" | "pass", token: string) => `/v2/public/${kind === "request" ? "file-requests" : "guest-passes"}/${encodeURIComponent(token)}`;
/** Proof of address, for this tab only: a shared computer must not keep a reserved link open. */
const accessKey = (token: string) => `s3aled:link-access:${token}`;
const accessHeaders = (token: string): Record<string, string> => {
  try { const value = sessionStorage.getItem(accessKey(token)); return value ? { "x-link-access": value } : {}; } catch { return {}; }
};
export const requestLinkCode = (kind: "request" | "pass", token: string, email: string) =>
  transport.request<void>(`${publicPath(kind, token)}/access-code`, { method: "POST", body: { email } });
export async function verifyLinkCode(kind: "request" | "pass", token: string, email: string, code: string): Promise<void> {
  const { accessToken } = await transport.request<{ accessToken: string }>(`${publicPath(kind, token)}/access`, { method: "POST", body: { email, code } });
  sessionStorage.setItem(accessKey(token), accessToken);
}

export async function loadPublicDeposit(kind: "request" | "pass", token: string): Promise<PublicDeposit | LockedDeposit> {
  const options = { headers: accessHeaders(token) };
  if (kind === "request") {
    const value = await transport.request<LockedDeposit | { locked?: undefined; verifiedEmail?: string;
      label: string; message?: string; expiresAt: string; maxSubmissionBytes: number; maxFilesPerSubmission: number;
      encryptionPolicy: PolicyMode; integrityPolicy: PolicyMode; requireSubmitterName: boolean; requireSubmitterEmail: boolean; ownerPublicKeySpki?: string;
    } & Pick<PublicDeposit, "closed" | "requiredIntegrityMode" | "maxFileBytes" | "zipAllowed">>(publicPath(kind, token), options);
    if (value.locked) return value;
    return {
      kind, label: value.label, ...(value.message ? { message: value.message } : {}), expiresAt: value.expiresAt,
      maxBytes: value.maxSubmissionBytes, maxFiles: value.maxFilesPerSubmission, encryptionPolicy: value.encryptionPolicy,
      requiredIntegrityMode: value.requiredIntegrityMode, maxFileBytes: value.maxFileBytes, zipAllowed: value.zipAllowed,
      integrityPolicy: value.integrityPolicy, requireName: value.requireSubmitterName, requireEmail: value.requireSubmitterEmail,
      ...(value.closed ? { closed: value.closed } : {}),
      ...(value.verifiedEmail ? { verifiedEmail: value.verifiedEmail } : {}),
      ...(value.ownerPublicKeySpki ? { ownerPublicKeySpki: value.ownerPublicKeySpki } : {}),
    };
  }
  const value = await transport.request<LockedDeposit | { locked?: undefined;
    label: string; status: GuestPassItem["status"]; expiresAt: string; maxUploadBytes: number; maxFiles: number;
    encryptionPolicy: PolicyMode; integrityPolicy: PolicyMode;
  } & GuestOptions & Pick<PublicDeposit, "closed" | "requiredIntegrityMode" | "maxFileBytes" | "zipAllowed">>(publicPath(kind, token), options);
  if (value.locked) return value;
  return {
    kind, label: value.label, status: value.status, expiresAt: value.expiresAt, maxBytes: value.maxUploadBytes, maxFiles: value.maxFiles,
    encryptionPolicy: value.encryptionPolicy, integrityPolicy: value.integrityPolicy, requireName: false, requireEmail: false,
    requiredIntegrityMode: value.requiredIntegrityMode, maxFileBytes: value.maxFileBytes, zipAllowed: value.zipAllowed,
    ...(value.closed ? { closed: value.closed } : {}),
    guest: {
      expiryDays: value.expiryDays, maxDownloads: value.maxDownloads, sendsLeft: value.sendsLeft,
      allowGuestExpiry: value.allowGuestExpiry, allowGuestDownloads: value.allowGuestDownloads, allowGuestMessage: value.allowGuestMessage,
      guestEmailLimit: value.guestEmailLimit, allowGuestReceipt: value.allowGuestReceipt,
    },
  };
}

/**
 * One deposit attempt, kept on this device for a day: a retry (cancel, network loss, reload, closed tab) reuses its
 * reservation and skips the files already sent.
 */
interface DepositAttempt {
  savedAt?: number;
  selection: string;
  source: { kind: "FILE_REQUEST"; submissionId: string; submissionToken: string } | { kind: "GUEST_PASS"; claimToken: string };
  done: Record<string, string>;
  /** Files encrypted in an earlier attempt cannot be reused: their keys were never stored. */
  encrypted?: boolean;
}
const fileKey = ({ file, relativePath }: SelectedFile) => `${relativePath}:${file.size}:${file.lastModified}`;
const selectionKey = (files: SelectedFile[]) => files.map(fileKey).sort().join("|");
const attemptKey = (token: string) => `s3aled:deposit:${token}`;
const ATTEMPT_TTL_MS = 86_400_000;
const readAttempt = (token: string): DepositAttempt | null => {
  try {
    const attempt = JSON.parse(localStorage.getItem(attemptKey(token)) ?? "null") as DepositAttempt | null;
    return attempt && Date.now() - (attempt.savedAt ?? 0) < ATTEMPT_TTL_MS ? attempt : null;
  } catch { return null; }
};
const saveAttempt = (token: string, attempt: DepositAttempt) => {
  try { localStorage.setItem(attemptKey(token), JSON.stringify({ ...attempt, savedAt: Date.now() })); } catch { /* private mode: no retry memory */ }
};
/** True when this device holds an unfinished attempt for the link: it may carry on even though the link reads "in use". */
export const hasDepositAttempt = (token: string) => readAttempt(token) !== null;
const clearAttempt = (token: string) => { try { localStorage.removeItem(attemptKey(token)); } catch { /* ignore */ } };

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
});
/** The public routes are rate limited per address: a large deposit pauses and continues instead of failing. */
async function withRateLimitPause<T>(run: () => Promise<T>, signal: AbortSignal, onPause: () => void): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try { return await run(); } catch (error) {
      if (!(error instanceof ClientApiError) || error.status !== 429 || attempt >= 8) throw error;
      onPause();
      await sleep(15_000, signal);
    }
  }
}

/**
 * Sends the files of a public deposit, one after the other. A file request ends with a confirmation; a guest pass ends
 * with the share link the visitor hands to their recipient. Cancelled or failed attempts resume where they stopped.
 */
export interface DepositResult { shareUrl?: string; transferId?: string; token?: string; mailToken?: string }
export async function sendDeposit(input: DepositInput): Promise<DepositResult> {
  const reused = Boolean(readAttempt(input.token));
  try {
    return await sendDepositOnce(input);
  } catch (error) {
    // The kept reservation lapsed (submission or claim expired) or is held by a session nobody can finish: forget it
    // and start over once.
    const stale = error instanceof ClientApiError && [
      "SUBMISSION_INVALID", "SUBMISSION_EXPIRED", "GUEST_CLAIM_INVALID", "SUBMISSION_RESERVATION_EXCEEDED", "GUEST_CLAIM_RESERVATION_EXCEEDED", "GUEST_PASS_INVALID", "GUEST_PASS_NOT_CLAIMED",
    ].includes(error.code ?? "");
    if (!reused || !stale) throw error;
    clearAttempt(input.token);
    return sendDepositOnce(input);
  }
}

interface DepositInput {
  deposit: PublicDeposit;
  token: string;
  files: SelectedFile[];
  submitterName?: string;
  submitterEmail?: string;
  message?: string;
  receipt?: boolean;
  /** Duration and downloads: guest link only. */
  options?: { encrypted: boolean; zip: boolean; integrityMode: "none" | "sha256" | "crc32c"; expiryDays?: number; maxDownloads?: number | null };
  signal: AbortSignal;
  onProgress(progress: UploadProgress): void;
  onRetry?(info: { offline: boolean }): void;
}

async function sendDepositOnce(input: DepositInput): Promise<DepositResult> {
  const token = encodeURIComponent(input.token);
  const encrypted = input.options?.encrypted ?? false;
  const zip = input.options?.zip ?? false;
  const files = zip
    ? await uploadClient.prepareFiles(input.files, { zipMode: "ALWAYS", signal: input.signal, onProgress: input.onProgress })
    : input.files;
  const total = files.reduce((sum, item) => sum + item.file.size, 0);
  const selection = selectionKey(files);
  const pause = () => input.onRetry?.({ offline: false });
  let attempt = readAttempt(input.token);
  // Another selection starts afresh. So does an encrypted or zipped send: its bytes and keys are new each time.
  if (attempt && (attempt.selection !== selection || attempt.encrypted || encrypted || zip)) {
    // Give the place back first, otherwise the abandoned send keeps holding it.
    const [path, headers] = attempt.source.kind === "GUEST_PASS"
      ? [`/v2/public/guest-passes/${token}/claim`, { "x-claim-token": attempt.source.claimToken }] as const
      : [`/v2/public/file-requests/${token}/submissions/${attempt.source.submissionId}`, { "x-submission-token": attempt.source.submissionToken }] as const;
    await transport.request(path, { method: "DELETE", headers, signal: input.signal }).catch((error: unknown) => {
      if (!(error instanceof ClientApiError)) throw error;
    });
    clearAttempt(input.token);
    attempt = null;
  }
  if (!attempt) {
    if (input.deposit.kind === "request") {
      const started = await transport.request<{ submission: { id: string }; submissionToken: string }>(`/v2/public/file-requests/${token}/submissions`, {
        method: "POST",
        headers: accessHeaders(input.token),
        body: {
          fileCount: files.length,
          totalSizeBytes: total,
          ...(input.submitterName ? { submitterName: input.submitterName } : {}),
          ...(input.submitterEmail ? { submitterEmail: input.submitterEmail } : {}),
        },
        signal: input.signal,
      });
      attempt = { selection, source: { kind: "FILE_REQUEST", submissionId: started.submission.id, submissionToken: started.submissionToken }, done: {}, encrypted };
    } else {
      const claim = await transport.request<{ claimToken: string }>(`/v2/public/guest-passes/${token}/claim`, {
        method: "POST", headers: accessHeaders(input.token), body: { fileCount: files.length, totalSizeBytes: total }, signal: input.signal,
      });
      attempt = { selection, source: { kind: "GUEST_PASS", claimToken: claim.claimToken }, done: {}, encrypted };
    }
    saveAttempt(input.token, attempt);
  }
  const current = attempt;
  const source = current.source.kind === "FILE_REQUEST"
    ? { kind: "FILE_REQUEST" as const, token: input.token, submissionId: current.source.submissionId, submissionToken: current.source.submissionToken }
    : { kind: "GUEST_PASS" as const, token: input.token, claimToken: current.source.claimToken };
  const integrityMode = input.options?.integrityMode ?? (input.deposit.integrityPolicy === "FORBIDDEN" ? "none" as const : "sha256" as const);
  const sent: UploadedClientFile[] = [];
  let sentBytes = files.filter((item) => current.done[fileKey(item)]).reduce((sum, item) => sum + item.file.size, 0);
  const history = new SpeedHistory();
  for (const [index, item] of files.entries()) {
    const { file } = item;
    if (current.done[fileKey(item)]) continue;
    const [uploaded] = await withRateLimitPause(() => uploadClient.uploadFiles([item], {
      source,
      encrypted,
      ...(input.deposit.ownerPublicKeySpki ? { ownerPublicKeySpki: input.deposit.ownerPublicKeySpki } : {}),
      integrityMode,
      signal: input.signal,
      onProgress: (snapshot) => {
        const transferred = sentBytes + Math.min(file.size, snapshot.transferredBytes);
        if (snapshot.phase === "transferring") history.record(String(index), snapshot.samples.at(-1)?.transferredBytes ?? 0);
        input.onProgress({
          ...snapshot,
          ...measured(history, { phase: "transferring", totalBytes: total, transferredBytes: transferred, estimatedRemainingSeconds: null }),
          transferredBytes: transferred,
          totalBytes: total,
          progressPercent: total ? Math.min(99, (transferred / total) * 100) : 0,
          fileName: file.name,
          fileIndex: index + 1,
          fileCount: files.length,
        });
      },
      onRetry: (info) => input.onRetry?.({ offline: info.offline }),
    }), input.signal, pause);
    current.done[fileKey(item)] = uploaded!.id;
    sent.push(uploaded!);
    sentBytes += file.size;
    saveAttempt(input.token, current);
  }
  const fileIds = files.map((item) => current.done[fileKey(item)]!);
  if (current.source.kind === "FILE_REQUEST") {
    await withRateLimitPause(() => transport.request(`/v2/public/file-requests/${token}/submissions/${current.source.kind === "FILE_REQUEST" ? current.source.submissionId : ""}/complete`, {
      method: "POST",
      headers: { "x-submission-token": current.source.kind === "FILE_REQUEST" ? current.source.submissionToken : "" },
      body: { fileIds },
    }), input.signal, pause);
    clearAttempt(input.token);
    return {};
  }
  const sealed = encrypted ? await sealShareKeys(sent) : undefined;
  const completed = await withRateLimitPause(() => transport.request<{ token: string; transfer: { id: string }; mailToken?: string }>(`/v2/public/guest-passes/${token}/complete`, {
    method: "POST",
    headers: { "x-claim-token": current.source.kind === "GUEST_PASS" ? current.source.claimToken : "" },
    body: {
      fileIds,
      security: sealed ? { wrappedFileKeys: sealed.wrappedFileKeys } : {},
      ...(input.message ? { message: input.message } : {}),
      ...(input.receipt ? { receipt: true } : {}),
      ...(input.options?.expiryDays !== undefined ? { expiryDays: input.options.expiryDays } : {}),
      ...(input.options?.maxDownloads !== undefined ? { maxDownloads: input.options.maxDownloads } : {}),
    },
  }), input.signal, pause);
  clearAttempt(input.token);
  return { transferId: completed.transfer.id, token: completed.token, ...(completed.mailToken ? { mailToken: completed.mailToken } : {}), shareUrl: `${window.location.origin}/${encodeURIComponent(completed.token)}${sealed ? `#key=${encodeURIComponent(sealed.shareFragmentSecret)}` : ""}` };
}
