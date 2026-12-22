import {
  ALL_ADMIN_PERMISSIONS,
  type AppSettingsV2,
  type GuestPassV2,
  type TransferV2,
  type FileRequestV2,
  type UploadSessionV2,
  type UserV2,
} from "@s3aled/domain";
import {
  buildFinancialPresentation,
  getEffectiveContext,
  getSettings,
  publicCreditCatalog,
  RECORD,
  type V2Context,
} from "./core.js";
import { mailReady } from "./notifications.js";
import { storageRefusal } from "./storage-registry.js";

export interface CapabilityDecisionV2 {
  allowed: boolean;
  reasonCode?: string;
  source?: "GLOBAL" | "ACCOUNT" | "ROLE" | "USAGE" | "MAINTENANCE";
}

const allowed = (): CapabilityDecisionV2 => ({ allowed: true });
const denied = (
  reasonCode: string,
  source: NonNullable<CapabilityDecisionV2["source"]>,
): CapabilityDecisionV2 => ({ allowed: false, reasonCode, source });

/**
 * Single read model for the future UI. It explains presentation and effective access,
 * but is never an authorization substitute: services enforce the same policies again.
 */
export async function buildEffectiveInterfaceConfig(
  context: V2Context,
  user: UserV2,
) {
  const [settings, ctx, uploads, transfers, requests, passes, financialPresentation, noRoom] =
    await Promise.all([
      getSettings(context),
      getEffectiveContext(context, user),
      context.repository.listRecords<UploadSessionV2>(RECORD.upload, {
        ownerId: user.id,
        status: ["RESERVED", "UPLOADING", "VERIFYING", "FAILED"],
      }),
      context.repository.listRecords<TransferV2>(RECORD.transfer, {
        ownerId: user.id,
        status: "ACTIVE",
      }),
      context.repository.listRecords<FileRequestV2>(RECORD.fileRequest, {
        ownerId: user.id,
        status: "ACTIVE",
      }),
      context.repository.listRecords<GuestPassV2>(RECORD.guestPass, {
        ownerId: user.id,
        status: ["AVAILABLE", "CLAIMED"],
      }),
      buildFinancialPresentation(context, user),
      storageRefusal(context),
    ]);
  // §17 Phase 4 — si financialSystemV2Enforcement actif + PREPAID + BLOCK + solde nul
  // on bloque la capability upload au niveau de l'interface (pas seulement à l'opération).
  const financialBlock =
    settings.featureFlags.financialSystemV2Enforcement &&
    financialPresentation.fundingMode === "PREPAID" &&
    financialPresentation.enforcementMode === "BLOCK" &&
    (financialPresentation.wallet?.availableDisplayMicros ?? 0) <= 0
      ? denied("INSUFFICIENT_WALLET_BALANCE", "ACCOUNT")
      : undefined;
  const mutationBlock = settings.operations.maintenanceMode
    ? denied("MAINTENANCE_MODE", "MAINTENANCE")
    : undefined;
  const feature = (
    enabled: boolean,
    accountAllowed: boolean,
    featureCode: string,
    accountCode: string,
  ): CapabilityDecisionV2 =>
    mutationBlock ??
    (!enabled
      ? denied(featureCode, "GLOBAL")
      : !accountAllowed
        ? denied(accountCode, "ACCOUNT")
        : allowed());
  const capacity = (
    decision: CapabilityDecisionV2,
    used: number,
    maximum: number,
    code: string,
  ): CapabilityDecisionV2 =>
    !decision.allowed
      ? decision
      : used >= maximum
        ? denied(code, "USAGE")
        : decision;

  // Said before files are chosen; the exact size is checked again when they are sent.
  const spaceBlock = noRoom
    ? denied(noRoom, "GLOBAL")
    : user.storageUsedBytes >= ctx.storageQuotaBytes
      ? denied("STORAGE_QUOTA_EXCEEDED", "USAGE")
      : undefined;
  const upload =
    financialBlock ??
    mutationBlock ??
    spaceBlock ??
    capacity(
      feature(
        settings.featureFlags.uploadsEnabled,
        ctx.featureFlags.uploadsEnabled,
        "FEATURE_DISABLED",
        "UPLOAD_FORBIDDEN",
      ),
      uploads.length,
      ctx.maxActiveUploads,
      "ACTIVE_UPLOAD_LIMIT",
    );
  const createTransfer = capacity(
    feature(
      settings.featureFlags.transfersEnabled,
      ctx.featureFlags.transfersEnabled,
      "FEATURE_DISABLED",
      "TRANSFERS_FORBIDDEN",
    ),
    transfers.length,
    ctx.maxActiveTransfers,
    "ACTIVE_TRANSFER_LIMIT",
  );
  const createFileRequest = capacity(
    feature(
      settings.featureFlags.fileRequestsEnabled,
      ctx.canCreateFileRequests,
      "FEATURE_DISABLED",
      "FILE_REQUESTS_FORBIDDEN",
    ),
    requests.length,
    ctx.maxActiveFileRequests,
    "ACTIVE_PUBLIC_LINK_LIMIT",
  );
  const createGuestPass = capacity(
    feature(
      settings.featureFlags.guestPassesEnabled,
      ctx.canCreateGuestPasses,
      "FEATURE_DISABLED",
      "GUEST_PASSES_FORBIDDEN",
    ),
    passes.length,
    ctx.maxActiveGuestPasses,
    "ACTIVE_PUBLIC_LINK_LIMIT",
  );
  const adminPermissions =
    user.role === "SUPERADMIN" ? ALL_ADMIN_PERMISSIONS : user.adminPermissions;
  const admin = (
    permission: (typeof ALL_ADMIN_PERMISSIONS)[number],
  ): CapabilityDecisionV2 =>
    user.role === "SUPERADMIN" ||
    (user.role === "ADMIN" && adminPermissions.includes(permission))
      ? allowed()
      : denied("ADMIN_PERMISSION_REQUIRED", "ROLE");

  return {
    schemaVersion: settings.schemaVersion,
    presentation: effectivePresentation(settings, ctx),
    financial: financialPresentation,
    capabilities: {
      upload,
      createTransfer,
      createFileRequest,
      createGuestPass,
      useEncryption:
        ctx.uploadPolicy.encryptionPolicy === "FORBIDDEN" ||
        !ctx.canUseEncryption
          ? denied(
              "ENCRYPTION_FORBIDDEN",
              ctx.uploadPolicy.encryptionPolicy === "FORBIDDEN"
                ? "ACCOUNT"
                : "ACCOUNT",
            )
          : allowed(),
      disableIntegrity:
        ctx.uploadPolicy.integrityPolicy === "REQUIRED" ||
        ctx.uploadPolicy.requiredIntegrityMode !== null ||
        !ctx.canDisableIntegrity
          ? denied(
              "INTEGRITY_REQUIRED",
              ctx.uploadPolicy.integrityPolicy === "REQUIRED"
                ? "ACCOUNT"
                : "ACCOUNT",
            )
          : allowed(),
      createZip: ctx.uploadPolicy.zipEnabled
        ? allowed()
        : denied("ZIP_DISABLED", "ACCOUNT"),
      unlimitedDownloads:
        ctx.sharingPolicy.allowUnlimitedDownloads &&
        ctx.canUseUnlimitedDownloads
          ? allowed()
          : denied("UNLIMITED_DOWNLOADS_FORBIDDEN", "ACCOUNT"),
      verifyLinkEmail: linkEmail(settings, ctx.sharingPolicy.allowEmailVerification),
      sendLinkEmail: linkEmail(settings, ctx.sharingPolicy.allowLinkEmails),
      rotateTransferToken:
        ctx.canRotateShareTokens
          ? allowed()
          : denied("TOKEN_ROTATION_FORBIDDEN", "ACCOUNT"),
      rotateFileRequestToken:
        ctx.canRotateShareTokens
          ? allowed()
          : denied("TOKEN_ROTATION_FORBIDDEN", "ACCOUNT"),
      requestLimitIncrease:
        ctx.creditAutomation.allowLimitRequests &&
        ctx.canRequestLimitIncrease
          ? allowed()
          : denied("LIMIT_REQUEST_FORBIDDEN", "ACCOUNT"),
      changePassword:
        ctx.featureFlags.passwordManagementEnabled &&
        ctx.canChangePassword
          ? allowed()
          : denied(
              "PASSWORD_CHANGE_FORBIDDEN",
              settings.featureFlags.passwordManagementEnabled
                ? "ACCOUNT"
                : "GLOBAL",
            ),
      customizePreferences:
        ctx.userCustomization.allowedLocales.length > 1 ||
        ctx.userCustomization.allowedThemes.length > 1 ||
        ctx.userCustomization.allowTimezoneChange ||
        ctx.userCustomization.allowCompactTables ||
        ctx.userCustomization.allowNotificationPreferences
          ? allowed()
          : denied("PREFERENCE_CUSTOMIZATION_FORBIDDEN", "ACCOUNT"),
      admin: {
        dashboard: admin("DASHBOARD_VIEW"),
        audit: admin("AUDIT_VIEW"),
        notifications: admin("NOTIFICATIONS_VIEW"),
        processNotifications: admin("NOTIFICATIONS_PROCESS"),
        runMaintenance: admin("MAINTENANCE_RUN"),
        manageUsers:
          user.role === "SUPERADMIN"
            ? allowed()
            : denied("SUPERADMIN_REQUIRED", "ROLE"),
        manageSettings:
          user.role === "SUPERADMIN"
            ? allowed()
            : denied("SUPERADMIN_REQUIRED", "ROLE"),
      },
    },
    constraints: {
      limits: ctx,
      usage: {
        activeUploads: uploads.length,
        activeTransfers: transfers.length,
        activeFileRequests: requests.length,
        activeGuestPasses: passes.length,
        storageUsedBytes: user.storageUsedBytes,
        storageReservedBytes: user.storageReservedBytes,
      },
      upload: ctx.uploadPolicy,
      sharing: ctx.sharingPolicy,
      retention: {
        receivedFilesGraceDays: settings.retention.receivedFilesGraceDays,
        closedLinkRetentionDays: settings.retention.closedLinkRetentionDays,
        transferDetailsDays: settings.retention.transferFullDetailRetentionDays,
        transferHistoryDays: settings.retention.transferCostHistoryRetentionDays,
      },
      password: publicPasswordPolicy(settings),
      sessions: {
        absoluteTtlHours: settings.security.sessionTtlHours,
        idleTtlMinutes: settings.security.idleSessionTtlMinutes,
        maximumActive: settings.security.maxActiveSessionsPerUser,
      },
      credits: publicCreditCatalog(settings.creditCatalog),
      notifications: { smtpEnabled: mailReady(settings) },
      customization: ctx.userCustomization,
    },
  };
}

/** Anything that writes to a visitor needs both the right to do so and a mail service that can. */
const linkEmail = (settings: AppSettingsV2, accountAllowed: boolean): CapabilityDecisionV2 =>
  !mailReady(settings) ? denied("EMAIL_NOT_CONFIGURED", "GLOBAL") : accountAllowed ? allowed() : denied("LINK_EMAIL_FORBIDDEN", "ACCOUNT");

function effectivePresentation(
  settings: AppSettingsV2,
  ctx: { featureFlags: AppSettingsV2["featureFlags"]; interfacePolicy: AppSettingsV2["interfacePolicy"]; uploadPolicy: AppSettingsV2["uploadPolicy"]; canCreateFileRequests: boolean; canCreateGuestPasses: boolean },
) {
  const policy = ctx.interfacePolicy;
  const canUpload = true;
  const canTransfers = true;
  const canReceive = ctx.canCreateFileRequests || ctx.canCreateGuestPasses;
  const canCredits = settings.creditCatalog.enabled;
  const fallbackPage = canUpload
    ? "UPLOAD"
    : canTransfers
      ? "TRANSFERS"
      : canReceive
        ? "RECEIVE"
        : "ACCOUNT";
  const requestedPage = policy.defaultAuthenticatedPage;
  const defaultAuthenticatedPage =
    requestedPage === "FILES" || requestedPage === "UPLOAD"
      ? canUpload
        ? requestedPage
        : fallbackPage
      : requestedPage === "TRANSFERS"
        ? canTransfers
          ? requestedPage
          : fallbackPage
        : requestedPage === "RECEIVE"
          ? canReceive
            ? requestedPage
            : fallbackPage
          : requestedPage === "CREDITS"
            ? canCredits
              ? requestedPage
              : fallbackPage
            : requestedPage;
  return {
    ...policy,
    defaultAuthenticatedPage,
    navigation: policy.navigation.map((item) => ({
      ...item,
      visible:
        item.visible &&
        (item.id === "UPLOAD"
          ? canUpload
          : item.id === "TRANSFERS"
            ? canTransfers
            : item.id === "RECEIVE"
              ? canReceive
              : true),
    })),
  };
}

export function publicPasswordPolicy(settings: AppSettingsV2) {
  return {
    mode: settings.security.passwordMode,
    minimumLength: settings.security.minAccountPasswordLength,
    maximumLength: settings.security.maxAccountPasswordLength,
    requireUppercase: settings.security.requirePasswordUppercase,
    requireLowercase: settings.security.requirePasswordLowercase,
    requireNumber: settings.security.requirePasswordNumber,
    requireSymbol: settings.security.requirePasswordSymbol,
    forbidUsername: settings.security.forbidUsernameInPassword,
    passphraseMinimumLength: settings.security.passphraseMinimumLength,
    passphraseMaximumLength: settings.security.passphraseMaximumLength,
    passphraseMinimumWords: settings.security.passphraseMinimumWords,
    passphraseMaximumWords: settings.security.passphraseMaximumWords,
    passphraseDefaultWords: settings.security.passphraseDefaultWords,
    passphraseDictionaries: settings.security.passphraseDictionaries,
    passphraseSeparator: settings.security.passphraseSeparator,
    customPassphraseWords: settings.security.customPassphraseWords,
  };
}
