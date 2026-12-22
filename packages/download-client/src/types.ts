import type { JsonTransport, TransferTelemetrySnapshot } from "@s3aled/client-core";

export interface CryptoChunkDescriptor {
  index: number;
  iv: string;
  plaintextSizeBytes: number;
  ciphertextSizeBytes: number;
}

export interface PublicTransferFile {
  id: string;
  name: string;
  relativePath?: string;
  mimeType: string;
  sourceSizeBytes: number;
  storedSizeBytes: number;
  encrypted: boolean;
  integrity?: { sha256?: string; crc32c?: string };
  crypto?: {
    manifestVersion: 1;
    algorithm: "AES-GCM";
    chunkSizeBytes: number;
    encryptedSizeBytes: number;
    originalSizeBytes: number;
    ivStrategy: "per-chunk-random";
    chunks: CryptoChunkDescriptor[];
    wrapAlgorithm: string;
  };
  shareWrappedCek?: string;
  wrapAlgorithm?: string;
}

export interface PublicTransferPreview {
  id: string;
  label?: string;
  message?: string;
  expiresAt: string;
  maxDownloads: number | null;
  downloadCount: number;
  encrypted: boolean;
  /** Files come from S3 or R2 without going through the server. */
  direct?: boolean;
  files: PublicTransferFile[];
}

export interface DownloadSink {
  write(chunk: Uint8Array): Promise<void> | void;
  close(): Promise<void> | void;
  abort?(reason: unknown): Promise<void> | void;
}

export interface DownloadProgress extends TransferTelemetrySnapshot {
  fileId: string;
  fileName: string;
  stage: "network" | "processing";
}

export interface V2DownloadClientOptions {
  transport: JsonTransport;
  fetch?: typeof fetch;
}

export interface DownloadFileOptions {
  shareFragmentSecret?: string;
  sink?: DownloadSink;
  signal?: AbortSignal;
  onProgress?: (progress: DownloadProgress) => void;
  /** Called when the connection dropped or stalled and the download is about to resume from `resumeFromBytes`. */
  onRetry?: (info: { fileId: string; attempt: number; offline: boolean; resumeFromBytes: number }) => void;
}

export type DownloadFilesOptions = Omit<DownloadFileOptions, "sink">;

/** A file its reader owns: no share link, the content key was already unwrapped with their private key. */
export interface DownloadOwnedFileOptions extends Omit<DownloadFileOptions, "shareFragmentSecret"> {
  contentKey?: CryptoKey;
  url: string;
  /** Signs a new URL when the first one expires mid-download. */
  refreshUrl?: () => Promise<string>;
}

export interface DownloadedFile {
  file: PublicTransferFile;
  blob?: Blob;
  integrityVerified: boolean;
}
