import type { TransferTelemetrySnapshot, JsonTransport } from "@s3aled/client-core";
import type { EncryptedOwnerKeyVault } from "@s3aled/crypto";

export type IntegrityMode = "none" | "sha256" | "crc32c";
export type ZipMode = "NEVER" | "ALWAYS" | "AUTO";

export interface BrowserFileInput {
  file: File;
  relativePath: string;
}

export interface FileTreeNode {
  name: string;
  path: string;
  kind: "file" | "directory";
  sizeBytes: number;
  children?: FileTreeNode[];
}

export type UploadSource =
  | { kind: "ACCOUNT" }
  | { kind: "FILE_REQUEST"; token: string; submissionId: string; submissionToken: string }
  | { kind: "GUEST_PASS"; token: string; claimToken: string };

export interface HeadlessUploadOptions {
  source: UploadSource;
  encrypted: boolean;
  ownerPublicKeySpki?: string;
  integrityMode: IntegrityMode;
  zipMode?: ZipMode;
  zipLevel?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  costEstimateId?: string;
  concurrency?: number;
  signal?: AbortSignal;
  onProgress?: (snapshot: TransferTelemetrySnapshot & { fileName?: string; fileIndex?: number; fileCount?: number }) => void;
  /** Called when a request failed transiently (network cut, stall, 5xx) and is about to be retried. */
  onRetry?: (info: { fileName: string; attempt: number; offline: boolean }) => void;
}

export interface UploadedClientFile {
  id: string;
  name: string;
  relativePath: string;
  sourceSizeBytes: number;
  storedSizeBytes: number;
  encrypted: boolean;
  integrity?: { sha256?: string; crc32c?: string };
  contentKey?: CryptoKey;
  ownerWrappedCek?: string;
}

export interface V2UploadClientOptions {
  transport: JsonTransport;
  multipartThresholdBytes?: number;
  multipartPartSizeBytes?: number;
  presignBatchSize?: number;
  defaultConcurrency?: number;
}

export interface OwnerKeyVaultClient {
  get(): Promise<EncryptedOwnerKeyVault | null>;
  put(vault: EncryptedOwnerKeyVault): Promise<void>;
}
