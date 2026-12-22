/**
 * How one file reaches the user's disk. The choice trades in-app guarantees (resume, integrity, decryption)
 * against memory: browsers without a streaming file API would otherwise buffer the whole file in RAM.
 *
 * - "file-picker": File System Access API (Chrome/Edge desktop) — constant memory, full in-app resume.
 * - "memory": buffered Blob — full in-app resume and integrity, but RAM-bound (iOS Safari fails around 1–2 GB).
 * - "native": the browser's download manager on a signed attachment URL — constant memory, browser-side resume,
 *   no in-app integrity check. Never for encrypted files (the browser would save ciphertext).
 * - "service-worker": streamed through a Service Worker into a browser download — constant memory, full in-app
 *   resume and decryption; integrity failures abort the browser download instead of preventing it.
 */
export type DownloadStrategy = "file-picker" | "memory" | "native" | "service-worker";

export interface DownloadEnvironment {
  /** window.showSaveFilePicker exists. */
  hasFilePicker: boolean;
  /** A download Service Worker could be registered on this origin (false in Firefox private browsing, etc.). */
  serviceWorkerStreaming: boolean;
  /** iPhone/iPad, where tab memory is the tightest. */
  isIOS: boolean;
}

export interface DownloadStrategyChoice {
  strategy: DownloadStrategy;
  /** The file is buffered in memory although it is large: warn the user before starting. */
  memoryRisk: boolean;
}

/** Above this size, buffering in RAM is avoided whenever another strategy exists. */
export const LARGE_DOWNLOAD_BYTES = 200 * 1024 ** 2;
/** iOS tabs are killed well before desktop ones: "large" starts earlier there. */
export const IOS_MEMORY_WARNING_BYTES = 100 * 1024 ** 2;

export function chooseDownloadStrategy(
  file: { sizeBytes: number; encrypted: boolean },
  environment: DownloadEnvironment,
): DownloadStrategyChoice {
  if (environment.hasFilePicker) return { strategy: "file-picker", memoryRisk: false };
  if (file.sizeBytes < largeThreshold(environment)) return { strategy: "memory", memoryRisk: false };
  if (!file.encrypted) return { strategy: "native", memoryRisk: false };
  if (environment.serviceWorkerStreaming) return { strategy: "service-worker", memoryRisk: false };
  return { strategy: "memory", memoryRisk: true };
}

function largeThreshold(environment: Pick<DownloadEnvironment, "isIOS">): number {
  return environment.isIOS ? IOS_MEMORY_WARNING_BYTES : LARGE_DOWNLOAD_BYTES;
}

/** A local ZIP of several files is always assembled in memory, whatever the browser. */
export function archiveMemoryRisk(totalBytes: number, environment: Pick<DownloadEnvironment, "isIOS">): boolean {
  return totalBytes >= largeThreshold(environment);
}
