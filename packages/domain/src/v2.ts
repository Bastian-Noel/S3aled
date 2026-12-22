import type {
  AdminPermissionV2,
  AccountProfilePoliciesPartialV2,
  CreditCatalogV2,
  FeatureFlagsV2,
  FinancialProfileV2,
  LimitsV2,
  InterfacePolicyV2,
  OperationsSettingsV2,
  ProfileAutomationRuleV2,
  ProfileAutomationEventV2,
  SharingPolicyV2,
  UploadPolicyV2,
  UserCustomizationV2,
  UserPreferencesV2,
} from "@s3aled/contracts";
export type {
  FinancialProfileV2,
  ProfileAutomationActionV2,
  ProfileAutomationCadenceV2,
  ProfileAutomationConditionV2,
  ProfileAutomationLogicV2,
  ProfileAutomationMetricV2,
  ProfileAutomationOperatorV2,
  ProfileAutomationRuleV2,
  ProfileAutomationEventV2,
} from "@s3aled/contracts";

export type V2Role = "SUPERADMIN" | "ADMIN" | "USER";
export type V2UserStatus = "ACTIVE" | "DISABLED" | "DELETED";
export type V2IntegrityMode = "none" | "sha256" | "crc32c";
export type PolicyMode = "ALLOWED" | "FORBIDDEN" | "REQUIRED";

// Shared storage boundary used by the API and S3/R2 adapter. No file body crosses this port.
export interface ObjectMetadata {
  sizeBytes: number;
  etag?: string;
  lastModified?: string;
}

export interface StoredObject {
  objectKey: string;
  sizeBytes: number;
  lastModified?: string;
}

export interface PresignedUrl {
  url: string;
  expiresAt: string;
}

export interface ObjectStoragePort {
  createPresignedPutUrl(input: {
    objectKey: string;
    contentType: string;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<PresignedUrl>;
  createPresignedGetUrl(input: {
    objectKey: string;
    expiresInSeconds: number;
    /** Forces a download with this Content-Disposition (cross-origin `<a download>` is ignored by browsers). */
    responseContentDisposition?: string;
  }): Promise<PresignedUrl>;
  headObject(input: { objectKey: string }): Promise<ObjectMetadata>;
  createMultipartUpload(input: {
    objectKey: string;
    contentType: string;
  }): Promise<{ multipartUploadId: string }>;
  createPresignedUploadPartUrl(input: {
    objectKey: string;
    multipartUploadId: string;
    partNumber: number;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<PresignedUrl>;
  completeMultipartUpload(input: {
    objectKey: string;
    multipartUploadId: string;
    parts: Array<{ partNumber: number; etag: string }>;
  }): Promise<void>;
  abortMultipartUpload(input: {
    objectKey: string;
    multipartUploadId: string;
  }): Promise<void>;
  listObjects(input?: { prefix?: string }): Promise<StoredObject[]>;
  deleteObject(input: { objectKey: string }): Promise<void>;
}

export interface AccountTypeV2 {
  id: string;
  label: string;
  description: string;
  role: V2Role;
  enabled: boolean;
  /** Only values that differ from the common base are persisted here. */
  limits: Partial<LimitsV2>;
  /** Per-profile overrides. Missing values inherit the application-wide baseline. */
  policies: AccountProfilePoliciesV2;
  /** Unlimited, ordered automation rules evaluated for every active member of the profile. */
  automationRules: ProfileAutomationRuleV2[];
  /** Common rules this profile does not follow. A rule of its own with the same id replaces the common one. */
  disabledDefaultRuleIds?: string[];
  /**
   * §5 — Politique financière du profil.
   * Si absent, le résolveur revient au shim Phase 1 (PREPAID si crédits activés, TRACK_ONLY sinon).
   */
  financialProfile?: FinancialProfileV2;
  createdAt: string;
  updatedAt: string;
}

export interface AccountProfilePoliciesV2 {
  featureFlags: Partial<FeatureFlagsV2>;
  uploadPolicy: Partial<UploadPolicyV2>;
  sharingPolicy: Partial<SharingPolicyV2>;
  interfacePolicy: Partial<InterfacePolicyV2>;
  userCustomization: Partial<UserCustomizationV2>;
  creditAutomation: Partial<AppSettingsV2["creditAutomation"]>;
}

export interface EffectiveAccountPoliciesV2 {
  featureFlags: FeatureFlagsV2;
  uploadPolicy: UploadPolicyV2;
  sharingPolicy: SharingPolicyV2;
  interfacePolicy: InterfacePolicyV2;
  userCustomization: UserCustomizationV2;
  creditAutomation: AppSettingsV2["creditAutomation"];
}

/**
 * Unified resolved view for a user: limits and policies merged into one object.
 * Use this everywhere an operation needs both. Fields from LimitsV2 sit alongside
 * fields from EffectiveAccountPoliciesV2 with no overlap.
 */
export type EffectiveContextV2 = LimitsV2 & EffectiveAccountPoliciesV2;

export interface UserV2 {
  id: string;
  username: string;
  displayName: string;
  email?: string;
  role: V2Role;
  status: V2UserStatus;
  passwordHash: string;
  /** Development-only marker. Never copied to PublicUserV2. */
  developmentAccount?: boolean;
  /** Clear-text password used only by the explicitly enabled local development login. */
  developmentPassword?: string;
  accountTypeId: string;
  /** Where the profile comes from: the rule of the e-mail domain, or an administrator's choice (absent on older accounts). */
  profileSource?: "DOMAIN" | "MANUAL";
  domainId?: string;
  /** Exception of the domain card that decided the profile, if any. */
  domainExceptionId?: string;
  /** Opened through an identity provider: nobody has a password for it. */
  passwordless?: boolean;
  /** Second step of the password sign-in. */
  twoFactor?: { secret: string; lastStep: number; recoveryHashes: string[]; enabledAt: string };
  twoFactorPending?: string;
  /** Set when the person proved the address with a code; cleared as soon as it changes. */
  emailVerifiedAt?: string;
  /** Optional per-user adjustments to the assigned profile layer. */
  profileLimitOverrides?: Partial<LimitsV2>;
  profilePolicyOverrides?: AccountProfilePoliciesPartialV2;
  /** Direct user exceptions, applied after profile exceptions. */
  limitOverrides: Partial<LimitsV2>;
  /** Per-user policy exceptions, merged after the profile and still constrained by global settings. */
  policyOverrides: AccountProfilePoliciesPartialV2;
  preferences: UserPreferencesV2;
  adminPermissions: AdminPermissionV2[];
  forcePasswordChange: boolean;
  accountExpiresAt?: string;
  disabledReason?: string;
  ownerKeyVault?: EncryptedOwnerKeyVaultV2;
  /** The same private key, opened by the recovery key instead of the secret phrase. */
  ownerKeyRecovery?: EncryptedOwnerKeyVaultV2;
  creditBalanceMicros: number;
  creditReservedMicros: number;
  storageUsedBytes: number;
  storageReservedBytes: number;
  creditUsageResetAt?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface PublicUserV2 {
  id: string;
  passwordless?: boolean;
  twoFactorEnabled?: boolean;
  username: string;
  displayName: string;
  email?: string;
  role: V2Role;
  status: V2UserStatus;
  accountTypeId: string;
  limits: LimitsV2;
  preferences: UserPreferencesV2;
  adminPermissions: AdminPermissionV2[];
  forcePasswordChange: boolean;
  accountExpiresAt?: string;
  disabledReason?: string;
  creditBalanceMicros: number;
  creditReservedMicros: number;
  storageUsedBytes: number;
  storageReservedBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface SessionV2 {
  id: string;
  userId: string;
  tokenHash: string;
  csrfTokenHash: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  ipHash?: string;
  userAgent?: string;
  revokedAt?: string;
}

export interface PasswordResetV2 {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  consumedAt?: string;
}

export type UploadSourceKindV2 = "ACCOUNT" | "FILE_REQUEST" | "GUEST_PASS";
export type UploadStateV2 =
  | "RESERVED"
  | "UPLOADING"
  | "VERIFYING"
  | "COMPLETED"
  | "FAILED"
  | "ABORTED"
  | "EXPIRED";

export interface UploadPartV2 {
  partNumber: number;
  sizeBytes: number;
  etag: string;
  checksum?: string;
  confirmedAt: string;
}

export interface CryptoManifestV2 {
  manifestVersion: 1;
  algorithm: "AES-GCM";
  chunkSizeBytes: number;
  encryptedSizeBytes: number;
  originalSizeBytes: number;
  ivStrategy: "per-chunk-random";
  chunks: Array<{
    index: number;
    iv: string;
    plaintextSizeBytes: number;
    ciphertextSizeBytes: number;
  }>;
  ownerWrappedCek?: string | undefined;
  wrapAlgorithm: string;
}

export interface IntegrityMetadataV2 {
  mode: V2IntegrityMode;
  sourceSizeBytes: number;
  storedSizeBytes: number;
  verifiedAt: string;
  sha256?: string;
  crc32c?: string;
}

export interface UploadSessionV2 {
  id: string;
  ownerId: string;
  accessTokenHash: string;
  fileId: string;
  sourceKind: UploadSourceKindV2;
  sourceId?: string;
  objectKey: string;
  /** Storage connector holding the object; absent means the main storage. Chosen once, at creation. */
  storageId?: string;
  fileName: string;
  relativePath?: string;
  mimeType: string;
  sourceSizeBytes: number;
  expectedStoredSizeBytes: number;
  encrypted: boolean;
  integrityMode: V2IntegrityMode;
  mode: "single" | "multipart";
  state: UploadStateV2;
  multipartUploadId?: string;
  partSizeBytes?: number;
  parts: UploadPartV2[];
  costEstimateId?: string;
  creditHoldId?: string;
  createdAt: string;
  updatedAt: string;
  heartbeatAt: string;
  expiresAt: string;
  completedAt?: string;
  failureCode?: string;
}

export interface StoredFileV2 {
  id: string;
  ownerId: string;
  uploadId: string;
  objectKey: string;
  /** Storage connector holding the object; absent means the main storage. */
  storageId?: string;
  name: string;
  relativePath?: string;
  mimeType: string;
  sourceSizeBytes: number;
  storedSizeBytes: number;
  encrypted: boolean;
  integrityMode: V2IntegrityMode;
  integrity?: IntegrityMetadataV2;
  crypto?: CryptoManifestV2;
  etag?: string;
  status: "PENDING" | "AVAILABLE" | "DELETED";
  sourceKind: UploadSourceKindV2;
  sourceId?: string;
  createdAt: string;
  availableAt?: string;
  deletedAt?: string;
  lastDownloadedAt?: string;
  costEstimateId?: string;
  storageChargedMicros?: number;
  storagePeriodStart?: string;
  storagePeriodEnd?: string;
  storageRefundedMicros?: number;
}

export interface TransferV2 {
  /** Closed by the administration after a report. Only the administration reopens it. */
  blockedAt?: string;
  id: string;
  ownerId: string;
  tokenHash: string;
  linkLocale?: string;
  fileIds: string[];
  label?: string;
  message?: string;
  status: "ACTIVE" | "REVOKED" | "EXPIRED" | "DELETED";
  expiresAt: string;
  maxDownloads: number | null;
  downloadCount: number;
  passwordHash?: string;
  shareWrappedCek?: string;
  wrapAlgorithm?: string;
  wrappedFileKeys?: Array<{
    fileId: string;
    shareWrappedCek: string;
    wrapAlgorithm: string;
  }>;
  /** Public link token encrypted in the browser with the owner's public key. */
  ownerWrappedToken?: string;
  /** URL-fragment decryption secret encrypted in the browser for the owner. */
  ownerWrappedShareSecret?: string;
  createdByGuest: boolean;
  guestPassId?: string;
  /** Tell the sender about downloads. Absent: the owner's notification preference decides. */
  receipt?: boolean;
  /** Addresses this share was e-mailed to so far (a count, never the addresses). */
  emailedCount?: number;
  /** Guest's share: what the link allowed, the proven address for the receipt, and the proof the guest keeps. */
  guestEmailLimit?: number;
  guestReceiptEmail?: string;
  guestMailTokenHash?: string;
  costEstimateId?: string;
  deleteFilesOnDownloadLimit: boolean;
  deleteFilesOnExpiry: boolean;
  cleanupCompletedAt?: string;
  /** Date at which the transfer became terminal (revoked or expired). */
  terminalAt?: string;
  /** Date at which sensitive/file-level details were irreversibly forgotten. */
  detailsForgottenAt?: string;
  /** Final lifecycle cost retained after every share and file detail is forgotten. */
  historicalCostMicros?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DownloadSessionV2 {
  id: string;
  transferId: string;
  fileId: string;
  /** All files covered by this user download action. One batch counts once. */
  fileIds?: string[];
  requesterUserId?: string;
  state: "ACTIVE" | "COMPLETED" | "FAILED";
  offsetBytes: number;
  completedRanges: Array<{ start: number; end: number }>;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  completedAt?: string;
  failedAt?: string;
  creditHoldId?: string;
  chargeMicros?: number;
  /** Times the signed URLs were re-issued for a Range resume; capped so one counted session cannot be replayed. */
  urlRefreshCount?: number;
  /** "native": handed to the browser download manager. It never reports completion, so maintenance completes it at expiry. */
  delivery?: "stream" | "native";
}

export interface FileRequestV2 {
  /** Closed by the administration after a report. Only the administration reopens it. */
  blockedAt?: string;
  id: string;
  ownerId: string;
  tokenHash: string;
  linkLocale?: string;
  label: string;
  message?: string;
  status: "ACTIVE" | "CLOSED" | "EXPIRED" | "DELETED";
  expiresAt: string;
  maxSubmissionBytes: number;
  maxFilesPerSubmission: number;
  maxSubmissions: number | null;
  submissionCount: number;
  encryptionPolicy: PolicyMode;
  integrityPolicy: PolicyMode;
  requireSubmitterName: boolean;
  requireSubmitterEmail: boolean;
  /** Limits that stay equal to the owner's account limits instead of the values stored at creation. */
  followLimits?: Array<"SIZE" | "FILES"> | undefined;
  /** File check imposed on the sender ("none": no check). Absent or null: the sender chooses, within integrityPolicy. */
  requiredIntegrityMode?: "none" | "sha256" | "crc32c" | null | undefined;
  deleteFilesOnExpiry: boolean;
  /** Addresses this link is meant for. */
  recipientEmails?: string[] | undefined;
  /** Only the holder of one of these addresses may use the link: a code is sent to it. */
  restrictToRecipients?: boolean | undefined;
  /** The link is e-mailed to these addresses, at creation and each time it is renewed. */
  emailRecipients?: boolean | undefined;
  /** Until when received files stay available, fixed (and priced) at creation. Absent on former requests: at expiresAt. */
  filesDeleteAt?: string;
  filesDeletedAt?: string;
  creditHoldId?: string;
  reservedCreditMicros?: number;
  consumedCreditMicros?: number;
  createdAt: string;
  updatedAt: string;
}

export interface FileRequestSubmissionV2 {
  id: string;
  requestId: string;
  ownerId: string;
  tokenHash: string;
  submitterName?: string;
  submitterEmail?: string;
  /** The address was confirmed with a code. */
  submitterEmailVerified?: boolean;
  fileCount: number;
  totalSizeBytes: number;
  fileIds: string[];
  state: "RESERVED" | "UPLOADING" | "COMPLETED" | "FAILED" | "EXPIRED";
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  completedAt?: string;
}

export interface GuestPassV2 {
  /** Closed by the administration after a report. Only the administration reopens it. */
  blockedAt?: string;
  id: string;
  ownerId: string;
  tokenHash: string;
  linkLocale?: string;
  label: string;
  status: "AVAILABLE" | "CLAIMED" | "CONSUMED" | "REVOKED" | "EXPIRED";
  expiresAt: string;
  maxUploadBytes: number;
  maxFiles: number;
  encryptionPolicy: PolicyMode;
  integrityPolicy: PolicyMode;
  transferExpiryDays: number;
  transferMaxDownloads: number | null;
  allowRecipientEmail: boolean;
  recipientEmails?: string[] | undefined;
  restrictToRecipients?: boolean | undefined;
  emailRecipients?: boolean | undefined;
  /** Former links only: same as `followLimits: ["SIZE", "FILES"]`. */
  followOwnerLimits?: boolean;
  /** Limits that stay equal to the owner's account limits instead of the values stored at creation. */
  followLimits?: Array<"SIZE" | "FILES" | "EXPIRY" | "DOWNLOADS"> | undefined;
  /** File check imposed on the guest ("none": no check). Absent or null: the guest chooses, within integrityPolicy. */
  requiredIntegrityMode?: "none" | "sha256" | "crc32c" | null | undefined;
  /** How many sends the link allows (1 when absent) and how many are done. */
  maxSends?: number;
  sendCount?: number;
  /** What the guest may choose, always within the values above. */
  allowGuestExpiry?: boolean;
  allowGuestDownloads?: boolean;
  allowGuestMessage?: boolean;
  guestEmailLimit?: number;
  allowGuestReceipt?: boolean;
  /** Address proven by the guest who holds the current claim. */
  claimedEmail?: string;
  deleteFilesOnDownloadLimit: boolean;
  deleteFilesOnExpiry: boolean;
  creditHoldId?: string;
  reservedCreditMicros?: number;
  consumedCreditMicros?: number;
  claimTokenHash?: string;
  claimExpiresAt?: string;
  claimedAt?: string;
  claimedFileCount?: number;
  claimedTotalSizeBytes?: number;
  consumedAt?: string;
  transferId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CostEstimateV2 {
  id: string;
  ownerId: string;
  catalogVersion: number;
  totalBytes: number;
  fileCount: number;
  expiryDays: number;
  maxDownloads: number | null;
  uploadMicros: number;
  storageMicros: number;
  maximumDownloadMicros: number;
  downloadDiscountMicros: number;
  operationMicros: number;
  fixedMicros: number;
  immediateMicros: number;
  maximumLifecycleMicros: number;
  refundableStorageMicros: number;
  createdAt: string;
  expiresAt: string;
}

export interface CreditHoldV2 {
  id: string;
  userId: string;
  estimateId?: string;
  uploadId?: string;
  amountMicros: number;
  settledMicros: number;
  referenceType?: string;
  referenceId?: string;
  state: "ACTIVE" | "SETTLED" | "RELEASED" | "EXPIRED";
  createdAt: string;
  expiresAt: string;
  settledAt?: string;
  releasedAt?: string;
}

export interface CreditLedgerEntryV2 {
  id: string;
  userId: string;
  amountMicros: number;
  balanceAfterMicros: number;
  kind:
    | "INITIAL_ALLOCATION"
    | "MONTHLY_ALLOCATION"
    | "SCHEDULED_ALLOCATION"
    | "ADMIN_ADJUSTMENT"
    | "UPLOAD"
    | "STORAGE"
    | "DOWNLOAD"
    | "REFUND";
  referenceType?: string;
  referenceId?: string;
  reason: string;
  idempotencyKey: string;
  createdAt: string;
  actorUserId?: string;
}

export interface AuditEventV2 {
  id: string;
  actorUserId?: string;
  action: string;
  targetType: string;
  targetId?: string;
  metadata: Record<string, unknown>;
  ipHash?: string;
  createdAt: string;
}

export interface BrandingSettingsV2 {
  appName: string;
  defaultTheme: "herbier" | "brume" | "peche" | "lilas";
  logoMode: "DEFAULT" | "UPLOAD" | "URL";
  logoUrl: string | null;
  faviconMode: "DEFAULT" | "LOGO" | "UPLOAD" | "URL";
  faviconUrl: string | null;
}

export interface SmtpSettingsV2 {
  enabled: boolean;
  providerId: string;
  modeId: string;
  transport: "SMTP" | "JMAP" | "HTTP_API";
  host: string;
  port: number;
  secure: boolean;
  tlsMode: "IMPLICIT" | "STARTTLS" | "OPPORTUNISTIC";
  requireTls: boolean;
  rejectUnauthorized: boolean;
  allowPrivateNetwork: boolean;
  authType: "NONE" | "PLAIN" | "LOGIN" | "OAUTH2";
  username: string;
  passwordConfigured: boolean;
  oauthConfigured: boolean;
  customCaConfigured: boolean;
  clientCertificateConfigured: boolean;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  clientHostname: string;
  pool: boolean;
  maxConnections: number;
  maxMessagesPerConnection: number;
  connectionTimeoutMs: number;
}

export interface PwaSettingsV2 {
  enabled: boolean;
  appName: string;
  shortName: string;
  description: string;
  display: "standalone" | "minimal-ui" | "fullscreen" | "browser";
  orientation: "any" | "portrait" | "landscape";
  backgroundColor: string;
  themeColor: string;
  iconSource: "LOGO" | "FAVICON" | "UPLOAD" | "URL";
  iconUrl: string | null;
  installPromptEnabled: boolean;
  offlineShellEnabled: boolean;
}

export interface AppSettingsV2 {
  schemaVersion: 7;
  branding: BrandingSettingsV2;
  pwa: PwaSettingsV2;
  featureFlags: FeatureFlagsV2;
  uploadPolicy: UploadPolicyV2;
  sharingPolicy: SharingPolicyV2;
  userCustomization: UserCustomizationV2;
  interfacePolicy: InterfacePolicyV2;
  operations: OperationsSettingsV2;
  creditCatalog: CreditCatalogV2 & { version: number; updatedAt: string };
  /** Absolute technical/security ceilings applied after inherited values. */
  globalLimitCeilings: LimitsV2;
  defaultTransferLimits: LimitsV2;
  /** Profil financier appliqué par défaut à tout type de compte sans profil explicite. */
  defaultFinancialProfile: FinancialProfileV2;
  defaultPreferences: UserPreferencesV2;
  /** Automation rules every profile follows unless it says otherwise. They never move money. */
  defaultAutomationRules: ProfileAutomationRuleV2[];
  creditAutomation: {
    allowLimitRequests: boolean;
    alertEnabled: boolean;
    alertThresholdsPercent: number[];
  };
  smtp: SmtpSettingsV2;
  security: {
    sessionTtlHours: number;
    idleSessionTtlMinutes: number;
    maxActiveSessionsPerUser: number;
    sessionLimitMode: "REJECT_NEW" | "REVOKE_OLDEST";
    guestClaimTtlMinutes: number;
    uploadSessionTtlHours: number;
    passwordResetTtlMinutes: number;
    maxLoginAttempts: number;
    loginWindowMinutes: number;
    maxConcurrentDownloadsPerTransfer: number;
    publicMutationLimitPerMinute: number;
    downloadStartLimitPerMinute: number;
    passwordResetLimitPerHour: number;
    passwordMode: "PASSPHRASE" | "CLASSIC" | "BOTH";
    minAccountPasswordLength: number;
    maxAccountPasswordLength: number;
    requirePasswordUppercase: boolean;
    requirePasswordLowercase: boolean;
    requirePasswordNumber: boolean;
    requirePasswordSymbol: boolean;
    forbidUsernameInPassword: boolean;
    forcePasswordChangeForNewUsers: boolean;
    forcePasswordChangeOnAdminReset: boolean;
    passphraseMinimumLength: number;
    passphraseMaximumLength: number;
    passphraseMinimumWords: number;
    passphraseMaximumWords: number;
    passphraseDefaultWords: number;
    passphraseDictionaries: Array<"FR" | "EN" | "CUSTOM">;
    passphraseSeparator: string;
    customPassphraseWords: string[];
  };
  retention: {
    orphanCleanupEnabled: boolean;
    orphanScanIntervalMinutes: number;
    transferFullDetailRetentionDays: number;
    transferCostHistoryRetentionDays: number;
    /** Days a file request keeps its files after it ends. */
    receivedFilesGraceDays: number;
    /** Days a finished receiving link stays listed before its record is deleted. */
    closedLinkRetentionDays: number;
    /** Days internal records (closed sessions, finished uploads, quotes, sent e-mails…) are kept. */
    technicalRecordRetentionDays: number;
  };
  updatedAt: string;
}

export interface EncryptedOwnerKeyVaultV2 {
  version: 1;
  publicKeySpki: string;
  encryptedPrivateKey: string;
  salt: string;
  iv: string;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  cipher: "AES-GCM";
}

export interface LimitIncreaseRequestV2 {
  id: string;
  userId: string;
  kind:
    | "STORAGE_QUOTA"
    | "MONTHLY_CREDITS"
    | "CREDIT_BALANCE"
    | "FILE_SIZE"
    | "TRANSFER_SIZE";
  currentValue: number;
  requestedValue: number;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  createdAt: string;
  updatedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
  grantedValue?: number;
}

export interface NotificationJobV2 {
  id: string;
  kind:
    | "ACCOUNT_CREATED"
    | "PASSWORD_RESET"
    | "TRANSFER_READY"
    | "FILE_RECEIVED"
    | "DOWNLOAD_COMPLETED"
    | "CREDIT_ALERT"
    | "LINK_INVITATION"
    | "LINK_CODE"
    | "PROFILE_AUTOMATION"
    | "SERVICE_NOTICE";
  recipient: string;
  /** Language of the message. Absent from older ones: the one of the service. */
  language?: string;
  payload: Record<string, unknown>;
  state: "PENDING" | "PROCESSING" | "SENT" | "FAILED";
  attempts: number;
  processingStartedAt?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailTemplateV2 {
  id: string;
  label: string;
  description: string;
  subject: string;
  text: string;
  html: string;
  variables: string[];
  version: number;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

// ─── §14 — Journaux d'usage et de valorisation (fondation Phase 2) ───────────

/**
 * §14.1 — Événement d'usage technique.
 * Chaque opération mesurable émet un événement idempotent.
 */
export type UsageEventKind =
  | "STORAGE_BYTE_HOURS"
  | "OBJECT_WRITE_REQUEST"
  | "OBJECT_READ_REQUEST"
  | "OBJECT_LIST_REQUEST"
  | "OBJECT_DELETE_REQUEST"
  | "RETRIEVAL_BYTES"
  | "NETWORK_EGRESS_BYTES"
  | "LIFECYCLE_TRANSITION"
  | "OBJECT_RESTORE";

export interface UsageEventV2 {
  id: string;
  kind: UsageEventKind;
  /** Compte propriétaire de la ressource. */
  accountId: string;
  /** Identifiant de la ressource concernée (fileId, transferId, uploadId…). */
  resourceId: string;
  /** Fournisseur de stockage (ex. "CLOUDFLARE_R2", "AWS_S3"). */
  provider: string;
  region: string;
  storageClass?: string;
  /** Quantité dans l'unité native de l'événement (octets, requêtes…). */
  quantity: number;
  /** Unité de la quantité ("BYTES", "REQUESTS", "BYTE_HOURS"…). */
  unit: string;
  idempotencyKey: string;
  correlationId?: string;
  occurredAt: string;
  createdAt: string;
}

/**
 * §14.2 — Entrée de valorisation : lie un UsageEvent à son coût fournisseur
 * et au prix appliqué au compte.
 */
export interface RatedUsageEntryV2 {
  id: string;
  usageEventId: string;
  /** Version de la ProviderRateCard utilisée pour le calcul. */
  providerRateCardId: string;
  /** Coût calculé pour S3aled (en micros de la devise de référence). */
  providerCostMicros: number;
  /** Identifiant de la CustomerPricingPolicy appliquée. */
  customerPricingPolicyId?: string;
  /** Prix appliqué au compte (en micros). */
  customerPriceMicros: number;
  /** Devise utilisée pour le prix client. */
  billingCurrency: string;
  createdAt: string;
}

/**
 * §14.3 — Type d'entrée du journal financier (portefeuille / budget).
 * Remplace le type générique de CreditLedgerEntryV2 à terme.
 */
export type LedgerEntryKind =
  | "WALLET_TOP_UP"
  | "INITIAL_GRANT"
  | "PERIODIC_GRANT"
  | "CHARGE"
  | "REFUND"
  | "MANUAL_ADJUSTMENT"
  | "EXPIRATION"
  | "PAYMENT"
  | "INVOICE";

export interface CostEstimateInputV2 {
  ownerId: string;
  files: Array<{ sizeBytes: number }>;
  expiryDays: number;
  maxDownloads: number | null;
  multipartThresholdBytes: number;
  multipartPartSizeBytes: number;
}

export class V2DomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode = 400,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function effectiveLimits(
  commonBase: LimitsV2,
  accountType: AccountTypeV2,
  overrides: Partial<LimitsV2>,
  ceilings?: LimitsV2,
): LimitsV2 {
  const resolved = {
    ...commonBase,
    ...withoutUndefined(accountType.limits),
    ...withoutUndefined(overrides),
  };
  const limited = ceilings ? applyLimitCeilings(resolved, ceilings) : resolved;
  // A file travels inside a send: announcing more than the send allows would only fail later.
  return { ...limited, maxFileSizeBytes: Math.min(limited.maxFileSizeBytes, limited.maxTransferBytes) };
}

export function applyLimitCeilings(
  values: LimitsV2,
  ceilings: LimitsV2,
): LimitsV2 {
  const result = { ...values } as Record<
    keyof LimitsV2,
    LimitsV2[keyof LimitsV2]
  >;
  for (const key of Object.keys(values) as Array<keyof LimitsV2>) {
    const value = values[key];
    const ceiling = ceilings[key];
    if (typeof value === "boolean" && typeof ceiling === "boolean")
      result[key] = (value && ceiling) as never;
    else if (typeof value === "number" && typeof ceiling === "number")
      result[key] = Math.min(value, ceiling) as never;
    else if (value === null && typeof ceiling === "number")
      result[key] = ceiling as never;
  }
  return result as LimitsV2;
}

export function toPublicUserV2(user: UserV2, limits: LimitsV2): PublicUserV2 {
  return {
    id: user.id,
    ...(user.passwordless ? { passwordless: true } : {}),
    ...(user.twoFactor ? { twoFactorEnabled: true } : {}),
    username: user.username,
    displayName: user.displayName,
    ...(user.email ? { email: user.email } : {}),
    role: user.role,
    status: user.status,
    accountTypeId: user.accountTypeId,
    limits,
    preferences: user.preferences,
    adminPermissions:
      user.role === "SUPERADMIN"
        ? ALL_ADMIN_PERMISSIONS
        : user.adminPermissions,
    forcePasswordChange: user.forcePasswordChange,
    ...(user.accountExpiresAt
      ? { accountExpiresAt: user.accountExpiresAt }
      : {}),
    ...(user.disabledReason ? { disabledReason: user.disabledReason } : {}),
    creditBalanceMicros: user.creditBalanceMicros,
    creditReservedMicros: user.creditReservedMicros,
    storageUsedBytes: user.storageUsedBytes,
    storageReservedBytes: user.storageReservedBytes,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export const ALL_ADMIN_PERMISSIONS: AdminPermissionV2[] = [
  "DASHBOARD_VIEW",
  "AUDIT_VIEW",
  "NOTIFICATIONS_VIEW",
  "NOTIFICATIONS_PROCESS",
  "MAINTENANCE_RUN",
];

export function calculateCostEstimate(
  input: CostEstimateInputV2,
  catalog: CreditCatalogV2 & { version: number },
  now = new Date(),
): CostEstimateV2 {
  const totalBytes = input.files.reduce((sum, file) => sum + file.sizeBytes, 0);
  const gib = totalBytes / 1024 ** 3;
  const uploadMicros = roundMicros(gib * catalog.uploadGiBMicros);
  const storageMicros = roundMicros(
    gib * (input.expiryDays / 30.4375) * catalog.storageGiBMonthMicros,
  );
  const estimatedDownloads =
    input.maxDownloads ?? catalog.unlimitedDownloadEstimateCount;
  const downloadBeforeDiscountMicros = roundMicros(
    gib * estimatedDownloads * catalog.downloadGiBMicros,
  );
  const discountBps =
    [...catalog.downloadDiscountTiers]
      .filter((tier) => estimatedDownloads >= tier.minDownloads)
      .sort((left, right) => right.minDownloads - left.minDownloads)[0]
      ?.discountBps ?? 0;
  const downloadDiscountMicros = roundMicros(
    (downloadBeforeDiscountMicros * discountBps) / 10_000,
  );
  const maximumDownloadMicros = Math.max(
    0,
    downloadBeforeDiscountMicros - downloadDiscountMicros,
  );
  const classAOperations = input.files.reduce((sum, file) => {
    if (file.sizeBytes <= input.multipartThresholdBytes) return sum + 1;
    return sum + Math.ceil(file.sizeBytes / input.multipartPartSizeBytes) + 2;
  }, 0);
  const classBOperations = input.files.length * estimatedDownloads;
  const operationMicros = roundMicros(
    (classAOperations / 1_000_000) * catalog.classAOperationsPerMillionMicros +
      (classBOperations / 1_000_000) * catalog.classBOperationsPerMillionMicros,
  );
  const fixedMicros = catalog.fixedTransferMicros;
  const immediateMicros = uploadMicros + fixedMicros + operationMicros;
  const maximumLifecycleMicros = Math.max(
    catalog.minimumChargeMicros,
    immediateMicros + storageMicros + maximumDownloadMicros,
  );
  const createdAt = now.toISOString();

  return {
    id: makeV2Id("est"),
    ownerId: input.ownerId,
    catalogVersion: catalog.version,
    totalBytes,
    fileCount: input.files.length,
    expiryDays: input.expiryDays,
    maxDownloads: input.maxDownloads,
    uploadMicros,
    storageMicros,
    maximumDownloadMicros,
    downloadDiscountMicros,
    operationMicros,
    fixedMicros,
    immediateMicros,
    maximumLifecycleMicros,
    refundableStorageMicros: catalog.earlyDeletionRefundEnabled
      ? storageMicros
      : 0,
    createdAt,
    expiresAt: new Date(now.getTime() + 24 * 60 * 60_000).toISOString(),
  };
}

export function calculateDownloadChargeMicros(
  sizeBytes: number,
  plannedDownloads: number | null,
  catalog: CreditCatalogV2,
): number {
  const downloadCount =
    plannedDownloads ?? catalog.unlimitedDownloadEstimateCount;
  const discountBps =
    [...catalog.downloadDiscountTiers]
      .filter((tier) => downloadCount >= tier.minDownloads)
      .sort((left, right) => right.minDownloads - left.minDownloads)[0]
      ?.discountBps ?? 0;
  const base = roundMicros((sizeBytes / 1024 ** 3) * catalog.downloadGiBMicros);
  return Math.max(0, base - roundMicros((base * discountBps) / 10_000));
}

export function chooseV2MultipartPartSize(
  sizeBytes: number,
  configuredPartSizeBytes: number,
): number {
  const minimumForTenThousandParts = Math.ceil(sizeBytes / 10_000);
  const minimumS3Part = 5 * 1024 ** 2;
  const candidate = Math.max(
    configuredPartSizeBytes,
    minimumForTenThousandParts,
    minimumS3Part,
  );
  const mib = 1024 ** 2;
  return Math.ceil(candidate / mib) * mib;
}

export function validatePolicyChoice(
  policy: PolicyMode,
  enabled: boolean,
  code: string,
  label: string,
): void {
  if (policy === "REQUIRED" && !enabled) {
    throw new V2DomainError(code, `${label} is required`, 400);
  }
  if (policy === "FORBIDDEN" && enabled) {
    throw new V2DomainError(code, `${label} is forbidden`, 403);
  }
}

export function assertNotExpired(expiresAt: string, code: string): void {
  if (new Date(expiresAt).getTime() <= Date.now()) {
    throw new V2DomainError(code, "The resource has expired", 410);
  }
}

export function makeV2Id(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

export function sanitizeV2ObjectName(name: string): string {
  const sanitized = name
    .normalize("NFKC")
    .replace(/[\\/\0\r\n\t]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
  return sanitized || "file";
}

function roundMicros(value: number): number {
  return Math.max(0, Math.round(value));
}

function withoutUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Partial<T>;
}
