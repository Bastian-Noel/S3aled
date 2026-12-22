/**
 * Marker of a send in progress, kept in localStorage so a reload (app update, crash, closed tab) can offer to resume.
 * Files cannot be read back after a reload: the user picks them again, and the upload resumes from the parts the
 * server already confirmed, under the same quote (valid 24 h server-side).
 */
const KEY = "s3aled:pending-send";
const MAX_AGE_MS = 23 * 60 * 60_000;

export interface PendingFile { name: string; size: number; lastModified: number; relativePath?: string | undefined }
export interface PendingSettings { expiryDays: number; maxDownloads: number | null; encrypted: boolean; zip: boolean }
export interface PendingSend {
  files: PendingFile[];
  settings: PendingSettings;
  estimateId?: string | undefined;
  startedAt: number;
}

export function describeFiles(files: Array<{ file: File; relativePath?: string | undefined }>): PendingFile[] {
  return files.map(({ file, relativePath }) => ({ name: file.name, size: file.size, lastModified: file.lastModified, relativePath }));
}

export function readPendingSend(): PendingSend | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as PendingSend;
    if (!Array.isArray(value.files) || typeof value.startedAt !== "number" || Date.now() - value.startedAt > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

export function savePendingSend(value: PendingSend) {
  try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* storage full or private mode */ }
}

export function clearPendingSend() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

const fileKey = (file: PendingFile) => `${file.relativePath ?? ""}/${file.name}:${file.size}:${file.lastModified}`;

export function sameFiles(left: PendingFile[], right: PendingFile[]) {
  if (left.length !== right.length) return false;
  const keys = new Set(left.map(fileKey));
  return right.every((file) => keys.has(fileKey(file)));
}

export function sameSettings(left: PendingSettings, right: PendingSettings) {
  return left.expiryDays === right.expiryDays && left.maxDownloads === right.maxDownloads && left.encrypted === right.encrypted && left.zip === right.zip;
}
