export * from "./v2.js";

import {
  V2DomainError,
  chooseV2MultipartPartSize,
  sanitizeV2ObjectName,
  type AccountTypeV2,
  type AccountProfilePoliciesV2,
  type EffectiveAccountPoliciesV2,
  type EffectiveContextV2,
  type UserV2,
  type PublicUserV2,
  type SessionV2,
  type PasswordResetV2,
  type UploadSourceKindV2,
  type UploadStateV2,
  type UploadPartV2,
  type CryptoManifestV2,
  type IntegrityMetadataV2,
  type UploadSessionV2,
  type StoredFileV2,
  type EncryptedOwnerKeyVaultV2,
  type TransferV2,
  type FileRequestV2,
  type FileRequestSubmissionV2,
  type GuestPassV2,
  type LimitIncreaseRequestV2,
  type AppSettingsV2,
  type V2Role,
  type V2UserStatus,
  type V2IntegrityMode,
  type FinancialProfileV2,
  type CostEstimateV2,
  type CreditHoldV2,
  type CreditLedgerEntryV2,
  type DownloadSessionV2,
  type AuditEventV2,
} from "./v2.js";

export type Limits = import("@s3aled/contracts").Limits;
export type AccountType = AccountTypeV2;
export type User = UserV2;
export type PublicUser = PublicUserV2;
export type Session = SessionV2;
export type PasswordReset = PasswordResetV2;
export type UploadSourceKind = UploadSourceKindV2;
export type UploadState = UploadStateV2;
export type UploadPart = UploadPartV2;
export type CryptoManifest = CryptoManifestV2;
export type IntegrityMetadata = IntegrityMetadataV2;
export type UploadSession = UploadSessionV2;
export type StoredFile = StoredFileV2;
export type EncryptedOwnerKeyVault = EncryptedOwnerKeyVaultV2;
export type Transfer = TransferV2;
export type FileRequest = FileRequestV2;
export type FileRequestSubmission = FileRequestSubmissionV2;
export type GuestPass = GuestPassV2;
export type LimitIncreaseRequest = LimitIncreaseRequestV2;
export type AppSettings = AppSettingsV2;
export type Role = V2Role;
export type UserStatus = V2UserStatus;
export type IntegrityMode = V2IntegrityMode;
export type AccountProfilePolicies = AccountProfilePoliciesV2;
export type EffectiveAccountPolicies = EffectiveAccountPoliciesV2;
export type EffectiveContext = EffectiveContextV2;
export type FinancialProfile = FinancialProfileV2;
export type CostEstimate = CostEstimateV2;
export type CreditHold = CreditHoldV2;
export type CreditLedgerEntry = CreditLedgerEntryV2;
export type DownloadSession = DownloadSessionV2;
export type AuditEvent = AuditEventV2;
export const DomainError = V2DomainError;
export const chooseMultipartPartSize = chooseV2MultipartPartSize;
export const sanitizeObjectName = sanitizeV2ObjectName;
