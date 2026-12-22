/**
 * @fileoverview Core Business Services & Domain Logic (v2).
 * 
 * Ce fichier regroupe le noyau applicatif de S3aled :
 * - Gestion du cycle de vie des utilisateurs et des administrateurs.
 * - Authentification par mot de passe et sessions sécurisées.
 * - Réinitialisation et changement de mots de passe.
 * - Initialisation et mise à jour des paramètres système.
 * - Gestion du journal d'audit et des événements de sécurité.
 * 
 * @module @s3aled/api/v2/core
 */

import { t } from "./language.js";
import { applyEnvironment } from "./environment.js";
import type { ServerConfig } from "@s3aled/config";
import { createHash } from "node:crypto";
import type {
  AdminPermissionV2,
  CreditCatalogV2,
  LimitsV2,
  UserPreferencesV2,
} from "@s3aled/contracts";
import { DEFAULT_LANGUAGE, isLanguage, LANGUAGES } from "@s3aled/contracts";
import type { V2Repository, V2StoredRecord } from "@s3aled/db";
import {
  calculateCostEstimate,
  ALL_ADMIN_PERMISSIONS,
  applyLimitCeilings,
  effectiveLimits,
  makeV2Id,
  toPublicUserV2,
  V2DomainError,
  type AccountTypeV2,
  type EffectiveAccountPoliciesV2,
  type EffectiveContextV2,
  type AppSettingsV2,
  type AuditEventV2,
  type CostEstimateV2,
  type CreditHoldV2,
  type CreditLedgerEntryV2,
  type ObjectStoragePort,
  type PublicUserV2,
  type PasswordResetV2,
  type NotificationJobV2,
  type SessionV2,
  type UserV2,
  type TransferV2,
  type FileRequestV2,
  type GuestPassV2,
  type EncryptedOwnerKeyVaultV2,
  type StoredFileV2,
} from "@s3aled/domain";
import {
  hashOpaqueToken,
  hashPasswordV2,
  randomOpaqueToken,
  verifyPasswordV2,
  verifyOpaqueToken,
} from "@s3aled/auth";
import {
  DEFAULT_FINANCIAL_PROFILES,
  defaultAccountTypes,
  defaultSettings,
} from "./defaults.js";
import { emitProfileAutomationEvent } from "./automation-events.js";
import { consumeInstallCode } from "./install-code.js";
import { storageFor } from "./storage-registry.js";

export const RECORD = {
  user: "user",
  accountType: "account_type",
  session: "session",
  passwordReset: "password_reset",
  estimate: "cost_estimate",
  hold: "credit_hold",
  ledger: "credit_ledger",
  audit: "audit",
  upload: "upload",
  file: "file",
  transfer: "transfer",
  download: "download",
  fileRequest: "file_request",
  submission: "file_request_submission",
  guestPass: "guest_pass",
  linkAccess: "link_access",
  notification: "notification",
  emailTemplate: "email_template",
  limitRequest: "limit_request",
  creditAlert: "credit_alert",
  profileAutomation: "profile_automation",
  profileAutomationEvent: "profile_automation_event",
  domain: "mail_domain",
  signup: "signup",
  oidcConnector: "oidc_connector",
  externalIdentity: "external_identity",
  report: "report",
  privacyRequest: "privacy_request",
  adminAlert: "admin_alert",
} as const;

/** Super administrator who can always sign in with a password, whatever the domain rules say. */
export const RESCUE_ACCOUNT_KEY = "security:rescue-account";
async function assertNotRescue(context: V2Context, userId: string) {
  if ((await context.repository.getSetting<string>(RESCUE_ACCOUNT_KEY)) === userId)
    throw new V2DomainError("RESCUE_ACCOUNT_PROTECTED", "This is the rescue account: choose another one first", 409);
}

/**
 * Context object passed to core business functions containing configuration, database repository, storage provider, and clock.
 */
export interface V2Context {
  /** Global server configuration. */
  config: ServerConfig;
  /** Primary database repository interface. */
  repository: V2Repository;
  /** Main storage (the historical connector). */
  storage: ObjectStoragePort;
  /** Additional storage connectors by id; resolve with storageFor() from storage-registry. */
  storages?: Map<string, ObjectStoragePort>;
  /** True when there is no storage with the historical id "main": nothing new may go to `storage`. */
  mainStorageRemoved?: boolean;
  /** Function returning current timestamp. */
  now(): Date;
  /** DNS lookup used to prove a domain; replaced in tests. */
  resolveTxt?: (name: string) => Promise<string[][]>;
  /** Hears of each event of the journal, to warn the administration. Never throws. */
  onAudit?: (event: AuditEventV2) => Promise<void>;
}

/**
 * Result structure returned upon successful authentication of a user request.
 */
export interface AuthenticatedV2 {
  /** Full user record containing private metadata. */
  user: UserV2;
  /** Sanitized user object safe for public/client consumption. */
  publicUser: PublicUserV2;
  /** Current active session record. */
  session: SessionV2;
  /** Optional CSRF protection token associated with the session. */
  csrfToken?: string;
}

/**
 * Initializes the v2 system, setting up default database tables, application settings, and default account types.
 *
 * @param context Application execution context.
 */
export async function initializeV2(context: V2Context): Promise<void> {
  await context.repository.initialize();
  const storedSettings =
    await context.repository.getSetting<AppSettingsV2>("app");
  const settings = normalizeSettings(storedSettings, context.now());
  if (
    !storedSettings ||
    JSON.stringify(storedSettings) !== JSON.stringify(settings)
  ) {
    await context.repository.putSetting("app", settings);
  }
  const accountTypes = await context.repository.listRecords<AccountTypeV2>(
    RECORD.accountType,
  );
  if (accountTypes.length === 0) {
    for (const type of defaultAccountTypes(settings, context.now())) {
      await context.repository.putRecord(RECORD.accountType, type.id, type, {
        status: type.enabled ? "ACTIVE" : "DISABLED",
        createdAt: type.createdAt,
        updatedAt: type.updatedAt,
      });
    }
  } else {
    for (const record of accountTypes) {
      const defaultFp =
        DEFAULT_FINANCIAL_PROFILES[record.data.id] ??
        settings.defaultFinancialProfile;
      const normalized: AccountTypeV2 = {
        ...record.data,
        limits: omitInheritedLimits(
          cleanLimits(record.data.limits),
          settings.defaultTransferLimits,
        ),
        policies: normalizeProfilePolicies(record.data.policies),
        automationRules: record.data.automationRules ?? [],
        disabledDefaultRuleIds: record.data.disabledDefaultRuleIds ?? [],
        ...(record.data.financialProfile
          ? {}
          : { financialProfile: defaultFp }),
        updatedAt: context.now().toISOString(),
      };
      await context.repository.putRecord(
        RECORD.accountType,
        normalized.id,
        normalized,
        {
          status: normalized.enabled ? "ACTIVE" : "DISABLED",
          createdAt: normalized.createdAt,
          updatedAt: normalized.updatedAt,
        },
      );
    }
    const existingIds = new Set(accountTypes.map((record) => record.data.id));
    for (const type of defaultAccountTypes(settings, context.now())) {
      if (!existingIds.has(type.id))
        await context.repository.putRecord(RECORD.accountType, type.id, type, {
          status: "ACTIVE",
          createdAt: type.createdAt,
          updatedAt: type.updatedAt,
        });
    }
  }
  const userRecords = await context.repository.listRecords<UserV2>(
    RECORD.user,
    { newestFirst: false },
  );
  // Custom profiles are kept; only a user pointing at a profile that no longer exists falls back to a built-in one.
  const knownTypeIds = new Set([
    "ADMIN",
    "STANDARD",
    ...(await context.repository.listRecords<AccountTypeV2>(RECORD.accountType)).map((record) => record.data.id),
  ]);
  for (const record of userRecords) {
    const accountTypeId = knownTypeIds.has(record.data.accountTypeId)
      ? record.data.accountTypeId
      : record.data.role === "SUPERADMIN"
        ? "ADMIN"
        : "STANDARD";
    const normalized: UserV2 = {
      ...record.data,
      accountTypeId,
      adminPermissions:
        record.data.adminPermissions ??
        (record.data.role === "ADMIN" ? [...ALL_ADMIN_PERMISSIONS] : []),
      forcePasswordChange: record.data.forcePasswordChange ?? false,
      policyOverrides: record.data.policyOverrides ?? {},
    };
    if (JSON.stringify(normalized) !== JSON.stringify(record.data))
      await putUser(context, normalized);
  }
  const users = userRecords.map((record) => ({
    ...record,
    data: {
      ...record.data,
      adminPermissions:
        record.data.adminPermissions ??
        (record.data.role === "ADMIN" ? [...ALL_ADMIN_PERMISSIONS] : []),
      forcePasswordChange: record.data.forcePasswordChange ?? false,
    },
  }));
  if (
    users.length > 0 &&
    !users.some((record) => record.data.role === "SUPERADMIN")
  ) {
    const candidate = users.find(
      (record) =>
        record.data.role === "ADMIN" && record.data.status === "ACTIVE",
    );
    if (candidate) {
      await putUser(context, {
        ...candidate.data,
        role: "SUPERADMIN",
        updatedAt: context.now().toISOString(),
      });
      await writeAudit(
        context,
        "SYSTEM",
        "user.promote_superadmin",
        "user",
        candidate.data.id,
      );
    }
  }
}

export async function getSettings(context: V2Context): Promise<AppSettingsV2> {
  const settings = await context.repository.getSetting<AppSettingsV2>("app");
  if (!settings)
    throw new V2DomainError(
      "SETTINGS_MISSING",
      "Application settings are missing",
      500,
    );
  const appThemes = ["herbier", "brume", "peche", "lilas"] as const;
  const normalized: AppSettingsV2 =
    settings.userCustomization.allowedThemes.some((theme) =>
      appThemes.includes(theme as (typeof appThemes)[number]),
    )
      ? settings
      : {
          ...settings,
          userCustomization: {
            ...settings.userCustomization,
            allowedThemes: [...appThemes],
            allowCompactTables: false,
          },
          defaultPreferences: {
            ...settings.defaultPreferences,
            theme: "herbier",
            compactTables: false,
          },
        };
  return applyEnvironment(context, normalized);
}

export async function getUser(context: V2Context, id: string): Promise<UserV2> {
  const record = await context.repository.getRecord<UserV2>(RECORD.user, id);
  if (!record || record.data.status === "DELETED") {
    throw new V2DomainError("USER_NOT_FOUND", "User not found", 404);
  }
  return record.data;
}

export async function getAccountType(
  context: V2Context,
  id: string,
): Promise<AccountTypeV2> {
  const record = await context.repository.getRecord<AccountTypeV2>(
    RECORD.accountType,
    id,
  );
  if (!record || !record.data.enabled) {
    throw new V2DomainError(
      "ACCOUNT_TYPE_NOT_FOUND",
      "Account type not found",
      400,
    );
  }
  return record.data;
}

export async function getAccountPolicies(
  context: V2Context,
  user: UserV2,
): Promise<EffectiveAccountPoliciesV2> {
  const [settings, accountType] = await Promise.all([
    getSettings(context),
    getAccountType(context, user.accountTypeId),
  ]);
  const overrides = normalizeProfilePolicies(accountType.policies);
  const profileExceptions = normalizeProfilePolicies(user.profilePolicyOverrides);
  const userOverrides = normalizeProfilePolicies(user.policyOverrides);
  const requestedUpload = {
    ...settings.uploadPolicy,
    ...overrides.uploadPolicy,
    ...profileExceptions.uploadPolicy,
    ...userOverrides.uploadPolicy,
  };
  const requestedSharing = {
    ...settings.sharingPolicy,
    ...overrides.sharingPolicy,
    ...profileExceptions.sharingPolicy,
    ...userOverrides.sharingPolicy,
  };
  const requestedCustomization = {
    ...settings.userCustomization,
    ...overrides.userCustomization,
    ...profileExceptions.userCustomization,
    ...userOverrides.userCustomization,
  };
  const requestedAutomation = {
    ...settings.creditAutomation,
    ...overrides.creditAutomation,
    ...profileExceptions.creditAutomation,
    ...userOverrides.creditAutomation,
  };
  const featureFlags = Object.fromEntries(
    Object.entries(settings.featureFlags).map(([key, enabled]) => [
      key,
      enabled &&
        overrides.featureFlags[key as keyof typeof overrides.featureFlags] !==
          false &&
        profileExceptions.featureFlags[key as keyof typeof profileExceptions.featureFlags] !== false &&
        userOverrides.featureFlags[key as keyof typeof userOverrides.featureFlags] !== false,
    ]),
  ) as typeof settings.featureFlags;
  const profileUpload = { ...overrides.uploadPolicy, ...profileExceptions.uploadPolicy, ...userOverrides.uploadPolicy };
  const profileInterface = { ...overrides.interfacePolicy, ...profileExceptions.interfacePolicy, ...userOverrides.interfacePolicy };
  const effectiveFileFilterMode =
    settings.uploadPolicy.fileFilterMode === "ALLOW" ||
    profileUpload.fileFilterMode === "ALLOW"
      ? "ALLOW"
      : settings.uploadPolicy.fileFilterMode === "BLOCK" ||
          profileUpload.fileFilterMode === "BLOCK"
        ? "BLOCK"
        : "DISABLED";
  const effectiveAllowedExtensions = intersectAllowLists(
    settings.uploadPolicy.fileFilterMode === "ALLOW"
      ? settings.uploadPolicy.allowedExtensions
      : undefined,
    profileUpload.fileFilterMode === "ALLOW"
      ? profileUpload.allowedExtensions
      : undefined,
    ".__s3aled_no_allowed_extension__",
  );
  const effectiveAllowedMimeTypes = intersectMimeAllowLists(
    settings.uploadPolicy.fileFilterMode === "ALLOW"
      ? settings.uploadPolicy.allowedMimeTypes
      : undefined,
    profileUpload.fileFilterMode === "ALLOW"
      ? profileUpload.allowedMimeTypes
      : undefined,
  );
  const requestedNavigation = new Map(
    (profileInterface.navigation ?? settings.interfacePolicy.navigation).map(
      (item) => [item.id, item.visible],
    ),
  );
  const restrictedInterfaceBoolean = (
    key: keyof typeof settings.interfacePolicy,
  ): boolean =>
    Boolean(settings.interfacePolicy[key]) &&
    profileInterface[key] !== false;
  return {
    featureFlags,
    uploadPolicy: {
      ...requestedUpload,
      fileFilterMode: effectiveFileFilterMode,
      allowedExtensions: effectiveAllowedExtensions,
      blockedExtensions: uniqueStrings([
        ...settings.uploadPolicy.blockedExtensions,
        ...(profileUpload.blockedExtensions ?? []),
      ]),
      allowedMimeTypes: effectiveAllowedMimeTypes,
      blockedMimeTypes: uniqueStrings([
        ...settings.uploadPolicy.blockedMimeTypes,
        ...(profileUpload.blockedMimeTypes ?? []),
      ]),
      allowRelativePaths:
        settings.uploadPolicy.allowRelativePaths &&
        requestedUpload.allowRelativePaths,
      requireCostEstimateForAccountUploads:
        settings.uploadPolicy.requireCostEstimateForAccountUploads ||
        requestedUpload.requireCostEstimateForAccountUploads,
      maxFileNameLength: Math.min(
        settings.uploadPolicy.maxFileNameLength,
        requestedUpload.maxFileNameLength,
      ),
      maxRelativePathDepth: Math.min(
        settings.uploadPolicy.maxRelativePathDepth,
        requestedUpload.maxRelativePathDepth,
      ),
      zipEnabled:
        settings.uploadPolicy.zipEnabled && requestedUpload.zipEnabled,
      maxZipSourceFiles: Math.min(
        settings.uploadPolicy.maxZipSourceFiles,
        requestedUpload.maxZipSourceFiles,
      ),
      encryptionPolicy: constrainedPolicy(
        settings.uploadPolicy.encryptionPolicy,
        requestedUpload.encryptionPolicy,
      ),
      integrityPolicy: constrainedPolicy(
        settings.uploadPolicy.integrityPolicy,
        requestedUpload.integrityPolicy,
      ),
      requiredIntegrityMode:
        settings.uploadPolicy.requiredIntegrityMode ??
        requestedUpload.requiredIntegrityMode,
    },
    sharingPolicy: {
      ...requestedSharing,
      allowUnlimitedDownloads:
        settings.sharingPolicy.allowUnlimitedDownloads &&
        requestedSharing.allowUnlimitedDownloads,
      allowEmailVerification:
        settings.sharingPolicy.allowEmailVerification &&
        requestedSharing.allowEmailVerification,
      allowLinkEmails:
        settings.sharingPolicy.allowLinkEmails &&
        requestedSharing.allowLinkEmails,
      downloadSessionTtlMinutes: Math.min(
        settings.sharingPolicy.downloadSessionTtlMinutes,
        requestedSharing.downloadSessionTtlMinutes,
      ),
    },
    interfacePolicy: {
      ...settings.interfacePolicy,
      // Apply every policy layer, including per-profile and per-user
      // exceptions. Individual capability booleans below still clamp these
      // values against the global administrator policy.
      ...profileInterface,
      navigation: settings.interfacePolicy.navigation.map((item) => ({
        ...item,
        visible: item.visible && requestedNavigation.get(item.id) !== false,
      })),
      allowDragAndDrop: restrictedInterfaceBoolean("allowDragAndDrop"),
      allowClipboardPaste: restrictedInterfaceBoolean("allowClipboardPaste"),
      allowUserTableDensityChoice: restrictedInterfaceBoolean(
        "allowUserTableDensityChoice",
      ),
    },
    userCustomization: {
      ...requestedCustomization,
      allowedLocales: requestedCustomization.allowedLocales.filter((locale) =>
        settings.userCustomization.allowedLocales.includes(locale),
      ),
      allowedThemes: requestedCustomization.allowedThemes.filter((theme) =>
        settings.userCustomization.allowedThemes.includes(theme),
      ),
      allowTimezoneChange:
        settings.userCustomization.allowTimezoneChange &&
        requestedCustomization.allowTimezoneChange,
      allowCompactTables:
        settings.userCustomization.allowCompactTables &&
        requestedCustomization.allowCompactTables,
      allowNotificationPreferences:
        settings.userCustomization.allowNotificationPreferences &&
        requestedCustomization.allowNotificationPreferences,
    },
    creditAutomation: {
      ...requestedAutomation,
      allowLimitRequests:
        settings.creditAutomation.allowLimitRequests &&
        requestedAutomation.allowLimitRequests,
      alertEnabled:
        settings.creditAutomation.alertEnabled &&
        requestedAutomation.alertEnabled,
    },
  };
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

function intersectAllowLists(
  globalValues: string[] | undefined,
  profileValues: string[] | undefined,
  denyAllSentinel: string,
): string[] {
  const constraints = [globalValues, profileValues].filter(
    (values): values is string[] => Boolean(values?.length),
  );
  if (constraints.length === 0) return [];
  const intersection = constraints
    .slice(1)
    .reduce(
      (current, values) => current.filter((value) => values.includes(value)),
      [...constraints[0]!],
    );
  return intersection.length > 0 ? uniqueStrings(intersection) : [denyAllSentinel];
}

function intersectMimeAllowLists(
  globalValues: string[] | undefined,
  profileValues: string[] | undefined,
): string[] {
  const global = globalValues?.length ? globalValues : undefined;
  const profile = profileValues?.length ? profileValues : undefined;
  if (!global && !profile) return [];
  if (!global) return uniqueStrings(profile!);
  if (!profile) return uniqueStrings(global);
  const intersection = global.flatMap((left) =>
    profile.flatMap((right) => {
      if (left === right) return [left];
      if (mimePatternIncludes(left, right)) return [right];
      if (mimePatternIncludes(right, left)) return [left];
      return [];
    }),
  );
  return intersection.length
    ? uniqueStrings(intersection)
    : ["application/x-s3aled-no-allowed-mime"];
}

function mimePatternIncludes(container: string, candidate: string): boolean {
  if (container === "*/*") return true;
  if (!container.endsWith("/*")) return false;
  return candidate.startsWith(container.slice(0, -1));
}

function constrainedPolicy(
  global: "ALLOWED" | "FORBIDDEN" | "REQUIRED",
  requested: "ALLOWED" | "FORBIDDEN" | "REQUIRED",
) {
  return global === "ALLOWED" ? requested : global;
}

function normalizeProfilePolicies(
  value: AccountTypeV2["policies"] | UserV2["policyOverrides"] | undefined,
): AccountTypeV2["policies"] {
  return {
    featureFlags: value?.featureFlags ?? {},
    uploadPolicy: value?.uploadPolicy ?? {},
    sharingPolicy: value?.sharingPolicy ?? {},
    interfacePolicy: value?.interfacePolicy ?? {},
    userCustomization: value?.userCustomization ?? {},
    creditAutomation: value?.creditAutomation ?? {},
  } as AccountTypeV2["policies"];
}

export async function getPublicUser(
  context: V2Context,
  user: UserV2,
): Promise<PublicUserV2> {
  const accountType = await getAccountType(context, user.accountTypeId);
  const settings = await getSettings(context);
  const limits = effectiveLimits(
    settings.defaultTransferLimits,
    accountType,
    user.limitOverrides,
    settings.globalLimitCeilings,
  );
  return toPublicUserV2(
    {
      ...user,
      preferences: {
        ...user.preferences,
        // Transfer defaults are application-managed, never user-managed.
        transferDefaults: settings.defaultPreferences.transferDefaults,
        theme: ["herbier", "brume", "peche", "lilas"].includes(
          user.preferences.theme,
        )
          ? user.preferences.theme
          : settings.defaultPreferences.theme,
        compactTables: false,
      },
      creditBalanceMicros: toDisplayCreditMicros(
        settings.creditCatalog,
        user.creditBalanceMicros,
      ),
      creditReservedMicros: toDisplayCreditMicros(
        settings.creditCatalog,
        user.creditReservedMicros,
      ),
    },
    {
      ...limits,
      monthlyCreditLimitMicros:
        limits.monthlyCreditLimitMicros === null
          ? null
          : toDisplayCreditMicros(
              settings.creditCatalog,
              limits.monthlyCreditLimitMicros,
            ),
      maxCreditHoldMicros:
        limits.maxCreditHoldMicros === null
          ? null
          : toDisplayCreditMicros(
              settings.creditCatalog,
              limits.maxCreditHoldMicros,
            ),
    },
  );
}

export async function configureDevelopmentAccounts(
  context: V2Context,
): Promise<void> {
  const users = await context.repository.listRecords<UserV2>(RECORD.user);
  if (!context.config.developmentMode) {
    for (const record of users) {
      if (!record.data.developmentPassword) continue;
      const sanitized = { ...record.data };
      delete sanitized.developmentPassword;
      await putUser(context, {
        ...sanitized,
        updatedAt: context.now().toISOString(),
      });
    }
    return;
  }
  await ensureDevelopmentAccount(context, {
    username: context.config.developmentSuperadminUsername,
    password: context.config.developmentSuperadminPassword,
    displayName: "Superadmin local",
    role: "SUPERADMIN",
    accountTypeId: "ADMIN",
  });
  await ensureDevelopmentAccount(context, {
    username: context.config.developmentUserUsername,
    password: context.config.developmentUserPassword,
    displayName: "Utilisateur local",
    role: "USER",
    accountTypeId: "STANDARD",
  });
}

export async function getDevelopmentAccess(context: V2Context) {
  if (!context.config.developmentMode) return { enabled: false as const };
  const [superadmin, user] = await Promise.all([
    context.repository.findByUsername<UserV2>(
      RECORD.user,
      context.config.developmentSuperadminUsername,
    ),
    context.repository.findByUsername<UserV2>(
      RECORD.user,
      context.config.developmentUserUsername,
    ),
  ]);
  if (!superadmin?.data.developmentPassword || !user?.data.developmentPassword)
    throw new V2DomainError(
      "DEV_ACCOUNTS_UNAVAILABLE",
      "Development accounts are not initialized",
      500,
    );
  return {
    enabled: true as const,
    warning:
      t("Mode développement actif : ces identifiants sont affichés et stockés en clair. Ne rendez jamais cette instance accessible publiquement."),
    accounts: {
      superadmin: {
        username: superadmin.data.username,
        password: superadmin.data.developmentPassword,
      },
      user: {
        username: user.data.username,
        password: user.data.developmentPassword,
      },
    },
  };
}

async function ensureDevelopmentAccount(
  context: V2Context,
  input: {
    username: string;
    password: string;
    displayName: string;
    role: "SUPERADMIN" | "USER";
    accountTypeId: string;
  },
): Promise<void> {
  let record = await context.repository.findByUsername<UserV2>(
    RECORD.user,
    input.username,
  );
  if (!record) {
    await createUser(context, "SYSTEM", {
      ...input,
      initialCreditMicros: 10_000_000_000,
      accountExpiresAt: null,
    });
    record = await context.repository.findByUsername<UserV2>(
      RECORD.user,
      input.username,
    );
  }
  if (!record)
    throw new V2DomainError(
      "DEV_ACCOUNT_INITIALIZATION_FAILED",
      `Development account ${input.username} could not be initialized`,
      500,
    );
  await ensureDevelopmentStartingCredit(context, record.data);
  if (record.data.developmentAccount && record.data.developmentPassword) return;
  const passwordAlreadyMatches = await verifyPasswordV2(
    input.password,
    record.data.passwordHash,
  );
  const base = { ...record.data };
  if (!passwordAlreadyMatches) delete base.ownerKeyVault;
  await putUser(context, {
    ...base,
    displayName: input.displayName,
    role: input.role,
    status: "ACTIVE",
    accountTypeId: input.accountTypeId,
    passwordHash: passwordAlreadyMatches
      ? record.data.passwordHash
      : await hashPasswordV2(input.password),
    developmentAccount: true,
    developmentPassword: input.password,
    forcePasswordChange: false,
    updatedAt: context.now().toISOString(),
  });
}

/**
 * Development accounts created before the starting credit existed sit at 0 with an empty ledger, so every
 * prepaid upload is refused (402). Give them the same starting credit once, through the ledger, keyed so it
 * can never be applied twice. Accounts that already have any ledger history are left untouched.
 */
async function ensureDevelopmentStartingCredit(context: V2Context, user: UserV2): Promise<void> {
  if (user.creditBalanceMicros > 0) return;
  const history = await context.repository.listRecords<CreditLedgerEntryV2>(RECORD.ledger, { ownerId: user.id });
  if (history.length > 0) return;
  await adjustCredits(
    context,
    "SYSTEM",
    user.id,
    10_000_000_000,
    t("Crédit de départ du compte de développement"),
    `dev-starting-credit-${user.id}`,
  );
}

export async function getLimits(
  context: V2Context,
  user: UserV2,
): Promise<LimitsV2> {
  const [accountType, settings] = await Promise.all([
    getAccountType(context, user.accountTypeId),
    getSettings(context),
  ]);
  return effectiveLimits(
    settings.defaultTransferLimits,
    accountType,
    { ...user.profileLimitOverrides, ...user.limitOverrides },
    settings.globalLimitCeilings,
  );
}

/** Resolves limits and policies in a single shared fetch, returning one unified object. */
export async function getEffectiveContext(
  context: V2Context,
  user: UserV2,
): Promise<EffectiveContextV2> {
  const [limits, policies] = await Promise.all([
    getLimits(context, user),
    getAccountPolicies(context, user),
  ]);
  return { ...limits, ...policies };
}

/** True between the creation of the first account and the end of the installation assistant. */
export const SETUP_PENDING_KEY = "install:setup-pending";

export async function isBootstrapRequired(
  context: V2Context,
): Promise<boolean> {
  const users = await context.repository.listRecords<UserV2>(RECORD.user, {
    limit: 1,
  });
  return users.length === 0;
}

export async function bootstrapAdmin(
  context: V2Context,
  input: {
    installCode: string;
    username: string;
    displayName: string;
    email?: string | undefined;
    password: string;
  },
): Promise<PublicUserV2> {
  return context.repository.transaction(async () => {
    if (!(await isBootstrapRequired(context))) {
      throw new V2DomainError(
        "BOOTSTRAP_COMPLETE",
        "The first administrator already exists",
        409,
      );
    }
    await consumeInstallCode(context, input.installCode);
    const settings = await getSettings(context);
    validateAccountPassword(settings, input.password, input.username);
    const now = context.now().toISOString();
    const user: UserV2 = {
      id: makeV2Id("usr"),
      username: input.username.toLowerCase(),
      displayName: input.displayName,
      ...(input.email ? { email: input.email.toLowerCase() } : {}),
      role: "SUPERADMIN",
      status: "ACTIVE",
      passwordHash: await hashPasswordV2(input.password),
      accountTypeId: "ADMIN",
      limitOverrides: {},
      policyOverrides: {},
      preferences: settings.defaultPreferences,
      adminPermissions: [],
      forcePasswordChange: false,
      creditBalanceMicros: 0,
      creditReservedMicros: 0,
      storageUsedBytes: 0,
      storageReservedBytes: 0,
      createdAt: now,
      updatedAt: now,
    };
    await putUser(context, user);
    await context.repository.putSetting(SETUP_PENDING_KEY, true);
    await writeAudit(context, "SYSTEM", "user.bootstrap", "user", user.id);
    return getPublicUser(context, user);
  });
}

export async function createUser(
  context: V2Context,
  actorId: string,
  input: {
    username: string;
    displayName: string;
    email?: string | undefined;
    role: "SUPERADMIN" | "ADMIN" | "USER";
    password: string;
    accountTypeId: string;
    limits?: LooseLimits | undefined;
    policyOverrides?: UserV2["policyOverrides"] | undefined;
    initialCreditMicros: number;
    adminPermissions?: AdminPermissionV2[] | undefined;
    accountExpiresAt: string | null;
    /** The person signed up by proving their address: they chose their password, already checked and hashed. */
    signup?: { passwordHash: string; domainId: string; exceptionId?: string | undefined; passwordless?: boolean | undefined; /** Runs with the creation: both happen or none. */ onCreate?(userId: string): Promise<void> } | undefined;
  },
): Promise<PublicUserV2> {
  await getAccountType(context, input.accountTypeId);
  if (
    await context.repository.findByUsername<UserV2>(RECORD.user, input.username)
  ) {
    throw new V2DomainError("USERNAME_EXISTS", "Username is already used", 409);
  }
  const settings = await getSettings(context);
  if (!input.signup) validateAccountPassword(settings, input.password, input.username);
  validateAdminPermissions(input.role, input.adminPermissions ?? []);
  const now = context.now().toISOString();
  const user: UserV2 = {
    id: makeV2Id("usr"),
    username: input.username.toLowerCase(),
    displayName: input.displayName,
    ...(input.email ? { email: input.email.toLowerCase() } : {}),
    role: input.role,
    status: "ACTIVE",
    passwordHash: input.signup?.passwordHash ?? await hashPasswordV2(input.password),
    accountTypeId: input.accountTypeId,
    ...(input.signup
      ? { profileSource: "DOMAIN" as const, domainId: input.signup.domainId, emailVerifiedAt: now, ...(input.signup.exceptionId ? { domainExceptionId: input.signup.exceptionId } : {}), ...(input.signup.passwordless ? { passwordless: true } : {}) }
      : { profileSource: "MANUAL" as const }),
    limitOverrides: cleanLimits(input.limits),
    policyOverrides: input.policyOverrides ?? {},
    preferences: settings.defaultPreferences,
    adminPermissions:
      input.role === "ADMIN"
        ? [...(input.adminPermissions ?? ALL_ADMIN_PERMISSIONS)]
        : [],
    forcePasswordChange: !input.signup && settings.security.forcePasswordChangeForNewUsers,
    ...(input.accountExpiresAt
      ? { accountExpiresAt: input.accountExpiresAt }
      : {}),
    creditBalanceMicros: input.initialCreditMicros,
    creditReservedMicros: 0,
    storageUsedBytes: 0,
    storageReservedBytes: 0,
    createdAt: now,
    updatedAt: now,
  };
  await context.repository.transaction(async () => {
    await putUser(context, user);
    if (input.initialCreditMicros > 0) {
      await putLedger(context, {
        user,
        amountMicros: input.initialCreditMicros,
        kind: "INITIAL_ALLOCATION",
        reason: "Initial account allocation",
        idempotencyKey: `initial:${user.id}`,
        actorUserId: actorId,
      });
    }
    await input.signup?.onCreate?.(user.id);
    await writeAudit(context, actorId, "user.create", "user", user.id);
    if (actorId !== "SYSTEM" || input.signup) await emitProfileAutomationEvent(context, { userId: user.id, event: "USER_CREATED" });
  });
  return getPublicUser(context, user);
}

export async function patchUser(
  context: V2Context,
  actorId: string,
  id: string,
  patch: {
    displayName?: string | undefined;
    email?: string | null | undefined;
    role?: "SUPERADMIN" | "ADMIN" | "USER" | undefined;
    status?: "ACTIVE" | "DISABLED" | undefined;
    accountTypeId?: string | undefined;
    limits?: LooseLimits | undefined;
    policyOverrides?: UserV2["policyOverrides"] | undefined;
    clearLimitOverrides?: Array<keyof LimitsV2> | undefined;
    adminPermissions?: AdminPermissionV2[] | undefined;
    accountExpiresAt?: string | null | undefined;
    forcePasswordChange?: boolean | undefined;
    disabledReason?: string | null | undefined;
  },
): Promise<PublicUserV2> {
  const current = await getUser(context, id);
  if (
    current.role === "SUPERADMIN" &&
    ((patch.role && patch.role !== "SUPERADMIN") || patch.status === "DISABLED")
  ) {
    await assertNotLastSuperadmin(context, id);
  }
  if ((patch.role && patch.role !== "SUPERADMIN") || patch.status === "DISABLED" || patch.accountExpiresAt) await assertNotRescue(context, id);
  if (patch.accountTypeId) await getAccountType(context, patch.accountTypeId);
  const nextRole = patch.role ?? current.role;
  const nextStatus = patch.status ?? current.status;
  if (patch.disabledReason && nextStatus !== "DISABLED") {
    throw new V2DomainError(
      "DISABLED_REASON_STATUS_CONFLICT",
      "A disabled reason can only be set on a disabled account",
      400,
    );
  }
  const nextPermissions =
    patch.adminPermissions ??
    (nextRole === "ADMIN" ? current.adminPermissions : []);
  validateAdminPermissions(nextRole, nextPermissions);
  const nextLimitOverrides = {
    ...current.limitOverrides,
    ...(patch.limits ? cleanLimits(patch.limits) : {}),
  };
  for (const key of patch.clearLimitOverrides ?? [])
    delete nextLimitOverrides[key];
  if (
    patch.limits !== undefined ||
    patch.clearLimitOverrides !== undefined ||
    patch.accountTypeId !== undefined
  ) {
    const [settings, accountType] = await Promise.all([
      getSettings(context),
      getAccountType(context, patch.accountTypeId ?? current.accountTypeId),
    ]);
    const requested = {
      ...settings.defaultTransferLimits,
      ...accountType.limits,
      ...nextLimitOverrides,
    };
    const bounded = applyLimitCeilings(requested, settings.globalLimitCeilings);
    if (JSON.stringify(requested) !== JSON.stringify(bounded))
      throw new V2DomainError(
        "GLOBAL_LIMIT_CONFLICT",
        "A user exception exceeds a global ceiling",
        409,
      );
  }
  const updated: UserV2 = {
    ...current,
    ...(patch.displayName !== undefined
      ? { displayName: patch.displayName }
      : {}),
    ...(patch.role !== undefined ? { role: patch.role } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.accountTypeId !== undefined
      ? { accountTypeId: patch.accountTypeId }
      : {}),
    ...(patch.limits !== undefined || patch.clearLimitOverrides !== undefined
      ? { limitOverrides: nextLimitOverrides }
      : {}),
    ...(patch.policyOverrides !== undefined
      ? { policyOverrides: patch.policyOverrides }
      : {}),
    adminPermissions: nextRole === "ADMIN" ? [...nextPermissions] : [],
    ...(patch.forcePasswordChange !== undefined
      ? { forcePasswordChange: patch.forcePasswordChange }
      : {}),
    updatedAt: context.now().toISOString(),
  };
  // Choosing a profile by hand takes the account out of its domain's rule.
  if (patch.accountTypeId !== undefined && patch.accountTypeId !== current.accountTypeId) updated.profileSource = "MANUAL";
  if (nextRole !== "USER") updated.profileSource = "MANUAL";
  if (patch.email !== undefined && (patch.email?.toLowerCase() ?? undefined) !== current.email) {
    delete updated.emailVerifiedAt;
    delete updated.domainId;
    updated.profileSource = "MANUAL";
  }
  if (patch.email === null) delete updated.email;
  else if (patch.email !== undefined) updated.email = patch.email.toLowerCase();
  if (patch.accountExpiresAt === null) delete updated.accountExpiresAt;
  else if (patch.accountExpiresAt !== undefined)
    updated.accountExpiresAt = patch.accountExpiresAt;
  if (patch.disabledReason === null || patch.status === "ACTIVE")
    delete updated.disabledReason;
  else if (patch.disabledReason !== undefined)
    updated.disabledReason = patch.disabledReason;
  await context.repository.transaction(async () => {
    await putUserKeepingBalances(context, updated);
    if (patch.status === "DISABLED") await revokeUserSessions(context, id);
    await writeAudit(context, actorId, "user.update", "user", id, {
      fields: Object.keys(patch), ...(patch.role ? { previousRole: current.role } : {}),
    });
  });
  return getPublicUser(context, updated);
}

export async function softDeleteUser(
  context: V2Context,
  actorId: string,
  id: string,
): Promise<void> {
  const user = await getUser(context, id);
  if (user.id === actorId)
    throw new V2DomainError(
      "SELF_DELETE",
      "You cannot delete your own account",
      409,
    );
  if (user.role === "SUPERADMIN") await assertNotLastSuperadmin(context, id);
  await assertNotRescue(context, id);
  const now = context.now().toISOString();
  const ownedFiles = await context.repository.listRecords<StoredFileV2>(
    RECORD.file,
    { ownerId: id },
  );
  // Object deletion is idempotent. Keep repository records intact if storage is
  // unavailable so the administrator can safely retry the account deletion.
  for (const record of ownedFiles) {
    await storageFor(context, record.data.storageId).deleteObject({ objectKey: record.data.objectKey });
  }
  await context.repository.transaction(async () => {
    // Accounting and the journal keep pointing at this account: what stays says nothing about the person.
    const { email: _email, ownerKeyVault: _vault, ownerKeyRecovery: _recovery, twoFactor: _second, twoFactorPending: _pending, developmentPassword: _development, emailVerifiedAt: _verified, disabledReason: _reason, ...kept } = user;
    await putUser(context, {
      ...kept,
      username: `supprime-${id}`,
      displayName: t("Compte supprimé"),
      passwordHash: "",
      status: "DELETED",
      deletedAt: now,
      updatedAt: now,
    });
    await revokeUserSessions(context, id);
    for (const recordType of [
      RECORD.transfer,
      RECORD.file,
      RECORD.upload,
      RECORD.download,
      RECORD.fileRequest,
      RECORD.submission,
      RECORD.guestPass,
      RECORD.linkAccess,
      RECORD.estimate,
      RECORD.passwordReset,
      RECORD.notification,
      RECORD.limitRequest,
      RECORD.profileAutomationEvent,
      RECORD.externalIdentity,
      RECORD.session,
    ]) {
      for (const record of await context.repository.listRecords(recordType, {
        ownerId: id,
      })) {
        await context.repository.deleteRecord(recordType, record.id);
      }
    }
    await writeAudit(context, actorId, "user.delete", "user", id);
  });
}

export async function authenticatePassword(
  context: V2Context,
  username: string,
  password: string,
): Promise<UserV2> {
  // Only a proven address signs in: anyone can type somebody else's address in their own profile.
  const record = username.includes("@")
    ? (await context.repository.listRecords<UserV2>(RECORD.user)).find(({ data }) => data.email === username.toLowerCase() && data.emailVerifiedAt && data.status === "ACTIVE")
    : await context.repository.findByUsername<UserV2>(RECORD.user, username);
  // Keep an unknown username on the same expensive path to reduce timing-based enumeration.
  const valid = record
    ? await verifyPasswordV2(password, record.data.passwordHash)
    : await hashPasswordV2(password).then(() => false);
  if (
    !record ||
    !valid ||
    record.data.status !== "ACTIVE" ||
    isAccountExpired(record.data, context.now())
  ) {
    throw new V2DomainError(
      "INVALID_CREDENTIALS",
      "Invalid username or password",
      401,
    );
  }
  return record.data;
}

export async function createSession(
  context: V2Context,
  user: UserV2,
  metadata: { ipHash?: string; userAgent?: string },
): Promise<{ session: SessionV2; token: string; csrfToken: string }> {
  const settings = await getSettings(context);
  const token = randomOpaqueToken();
  const csrfToken = randomOpaqueToken();
  const now = context.now();
  const session: SessionV2 = {
    id: makeV2Id("ses"),
    userId: user.id,
    tokenHash: hashOpaqueToken(token, context.config.tokenPepper),
    csrfTokenHash: hashOpaqueToken(csrfToken, context.config.tokenPepper),
    createdAt: now.toISOString(),
    lastSeenAt: now.toISOString(),
    expiresAt: new Date(
      now.getTime() + settings.security.sessionTtlHours * 3_600_000,
    ).toISOString(),
    ...(metadata.ipHash ? { ipHash: metadata.ipHash } : {}),
    ...(metadata.userAgent
      ? { userAgent: metadata.userAgent.slice(0, 512) }
      : {}),
  };
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.user, user.id);
    const active = (
      await context.repository.listRecords<SessionV2>(RECORD.session, {
        ownerId: user.id,
        status: "ACTIVE",
        newestFirst: false,
      })
    )
      .map((record) => record.data)
      .filter(
        (candidate) =>
          !candidate.revokedAt &&
          new Date(candidate.expiresAt).getTime() > now.getTime(),
      );
    if (active.length >= settings.security.maxActiveSessionsPerUser) {
      if (settings.security.sessionLimitMode === "REJECT_NEW") {
        throw new V2DomainError(
          "SESSION_LIMIT_REACHED",
          "Active session limit reached",
          409,
          { maximum: settings.security.maxActiveSessionsPerUser },
        );
      }
      const revokeCount =
        active.length - settings.security.maxActiveSessionsPerUser + 1;
      for (const candidate of active.slice(0, revokeCount))
        await revokeSession(context, candidate);
    }
    await context.repository.putRecord(RECORD.session, session.id, session, {
      ownerId: user.id,
      tokenHash: session.tokenHash,
      status: "ACTIVE",
      createdAt: session.createdAt,
      updatedAt: session.lastSeenAt,
    });
  });
  return { session, token, csrfToken };
}

export async function authenticateSession(
  context: V2Context,
  token: string,
): Promise<AuthenticatedV2> {
  const tokenHash = hashOpaqueToken(token, context.config.tokenPepper);
  const record = await context.repository.findByTokenHash<SessionV2>(
    RECORD.session,
    tokenHash,
  );
  const now = context.now();
  const settings = await getSettings(context);
  const idleExpiresAt = record
    ? new Date(record.data.lastSeenAt).getTime() +
      settings.security.idleSessionTtlMinutes * 60_000
    : 0;
  if (
    !record ||
    record.data.revokedAt ||
    new Date(record.data.expiresAt).getTime() <= now.getTime() ||
    idleExpiresAt <= now.getTime()
  ) {
    throw new V2DomainError(
      "SESSION_INVALID",
      "Session is invalid or expired",
      401,
    );
  }
  const user = await getUser(context, record.data.userId);
  if (user.status !== "ACTIVE")
    throw new V2DomainError("ACCOUNT_DISABLED", "Account is disabled", 403);
  if (isAccountExpired(user, now))
    throw new V2DomainError("ACCOUNT_EXPIRED", "Account has expired", 403);
  const session = { ...record.data, lastSeenAt: now.toISOString() };
  await context.repository.putRecord(RECORD.session, session.id, session, {
    ownerId: user.id,
    tokenHash: session.tokenHash,
    status: "ACTIVE",
    createdAt: session.createdAt,
    updatedAt: session.lastSeenAt,
  });
  return { user, publicUser: await getPublicUser(context, user), session };
}

export function verifyCsrf(
  context: V2Context,
  session: SessionV2,
  token: string | undefined,
): void {
  if (
    !token ||
    !verifyOpaqueToken(token, session.csrfTokenHash, context.config.tokenPepper)
  ) {
    throw new V2DomainError("CSRF_INVALID", "CSRF token is invalid", 403);
  }
}

/** Rotates the double-submit token after a browser reload without exposing the session token. */
export async function rotateSessionCsrf(
  context: V2Context,
  session: SessionV2,
): Promise<string> {
  const csrfToken = randomOpaqueToken();
  const updated = {
    ...session,
    csrfTokenHash: hashOpaqueToken(csrfToken, context.config.tokenPepper),
    lastSeenAt: context.now().toISOString(),
  };
  await context.repository.putRecord(RECORD.session, updated.id, updated, {
    ownerId: updated.userId,
    tokenHash: updated.tokenHash,
    status: "ACTIVE",
    createdAt: updated.createdAt,
    updatedAt: updated.lastSeenAt,
  });
  return csrfToken;
}

export async function revokeSession(
  context: V2Context,
  session: SessionV2,
): Promise<void> {
  const revokedAt = context.now().toISOString();
  await context.repository.putRecord(
    RECORD.session,
    session.id,
    { ...session, revokedAt },
    {
      ownerId: session.userId,
      tokenHash: session.tokenHash,
      status: "REVOKED",
      createdAt: session.createdAt,
      updatedAt: revokedAt,
    },
  );
}

export async function revokeUserSessions(
  context: V2Context,
  userId: string,
): Promise<void> {
  const sessions = await context.repository.listRecords<SessionV2>(
    RECORD.session,
    { ownerId: userId },
  );
  for (const record of sessions) {
    if (!record.data.revokedAt) await revokeSession(context, record.data);
  }
}

export async function updatePassword(
  context: V2Context,
  user: UserV2,
  currentPassword: string,
  newPassword: string,
  reencryptedKeyVault?: EncryptedOwnerKeyVaultV2,
): Promise<void> {
  const settings = await getSettings(context);
  validateAccountPassword(settings, newPassword, user.username);
  if (!(await verifyPasswordV2(currentPassword, user.passwordHash))) {
    throw new V2DomainError(
      "INVALID_PASSWORD",
      "Current password is invalid",
      403,
    );
  }
  if (user.ownerKeyVault && !reencryptedKeyVault) {
    throw new V2DomainError(
      "KEY_VAULT_REENCRYPTION_REQUIRED",
      "Encrypted owner key vault must be re-encrypted before changing the password",
      409,
    );
  }
  if (
    reencryptedKeyVault &&
    user.ownerKeyVault &&
    reencryptedKeyVault.publicKeySpki !== user.ownerKeyVault.publicKeySpki
  ) {
    throw new V2DomainError(
      "KEY_VAULT_PUBLIC_KEY_MISMATCH",
      "The owner public key cannot change during password rotation",
      409,
    );
  }
  const updated = {
    ...user,
    passwordHash: await hashPasswordV2(newPassword),
    ...(context.config.developmentMode && user.developmentAccount
      ? { developmentPassword: newPassword }
      : {}),
    forcePasswordChange: false,
    ...(reencryptedKeyVault ? { ownerKeyVault: reencryptedKeyVault } : {}),
    updatedAt: context.now().toISOString(),
  };
  await context.repository.transaction(async () => {
    await putUserKeepingBalances(context, updated);
    await revokeUserSessions(context, user.id);
    await writeAudit(context, user.id, "user.password.change", "user", user.id);
    await emitProfileAutomationEvent(context, { userId: user.id, event: "PASSWORD_CHANGED" });
  });
}

export async function adminResetPassword(
  context: V2Context,
  actorId: string,
  userId: string,
  newPassword: string,
  forceChange?: boolean,
): Promise<void> {
  const user = await getUser(context, userId);
  if (user.passwordless) throw new V2DomainError("PASSWORDLESS_ACCOUNT", "This account signs in with its identity provider", 409);
  const settings = await getSettings(context);
  validateAccountPassword(settings, newPassword, user.username);
  const updated = {
    ...user,
    passwordHash: await hashPasswordV2(newPassword),
    ...(context.config.developmentMode && user.developmentAccount
      ? { developmentPassword: newPassword }
      : {}),
    forcePasswordChange:
      forceChange ?? settings.security.forcePasswordChangeOnAdminReset,
    updatedAt: context.now().toISOString(),
  };
  // An administrator cannot re-encrypt a user's private vault. Development
  // accounts must remain usable by the quick-login buttons after a reset, so
  // their empty/recreated vault is initialized on the next browser login.
  if (context.config.developmentMode && user.developmentAccount) {
    delete updated.ownerKeyVault;
  }
  await context.repository.transaction(async () => {
    await putUserKeepingBalances(context, updated);
    await revokeUserSessions(context, userId);
    await writeAudit(
      context,
      actorId,
      "user.password.admin_reset",
      "user",
      userId,
    );
    await emitProfileAutomationEvent(context, { userId, event: "PASSWORD_CHANGED" });
  });
}

export async function requestPasswordReset(
  context: V2Context,
  username: string,
): Promise<void> {
  const record = await context.repository.findByUsername<UserV2>(
    RECORD.user,
    username,
  );
  const settings = await getSettings(context);
  if (
    !record ||
    record.data.status !== "ACTIVE" ||
    record.data.passwordless ||
    !record.data.email ||
    !settings.smtp.enabled
  )
    return;
  const token = randomOpaqueToken();
  const now = context.now();
  const reset: PasswordResetV2 = {
    id: makeV2Id("rst"),
    userId: record.data.id,
    tokenHash: hashOpaqueToken(token, context.config.tokenPepper),
    createdAt: now.toISOString(),
    expiresAt: new Date(
      now.getTime() + settings.security.passwordResetTtlMinutes * 60_000,
    ).toISOString(),
  };
  const job: NotificationJobV2 = {
    id: makeV2Id("ntf"),
    kind: "PASSWORD_RESET",
    recipient: record.data.email,
    language: record.data.preferences.locale,
    payload: {
      displayName: record.data.displayName,
      resetUrl: `${context.config.appOrigin}/reset-password?token=${encodeURIComponent(token)}`,
      expiresAt: reset.expiresAt,
    },
    state: "PENDING",
    attempts: 0,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  await context.repository.transaction(async () => {
    await context.repository.putRecord(RECORD.passwordReset, reset.id, reset, {
      ownerId: reset.userId,
      tokenHash: reset.tokenHash,
      status: "ACTIVE",
      createdAt: reset.createdAt,
      updatedAt: reset.createdAt,
    });
    await context.repository.putRecord(RECORD.notification, job.id, job, {
      ownerId: reset.userId,
      status: job.state,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    });
  });
}

export async function consumePasswordReset(
  context: V2Context,
  token: string,
  newPassword: string,
): Promise<void> {
  const tokenHash = hashOpaqueToken(token, context.config.tokenPepper);
  const record = await context.repository.findByTokenHash<PasswordResetV2>(
    RECORD.passwordReset,
    tokenHash,
  );
  if (
    !record ||
    record.data.consumedAt ||
    new Date(record.data.expiresAt).getTime() <= context.now().getTime()
  ) {
    throw new V2DomainError(
      "PASSWORD_RESET_INVALID",
      "Password reset link is invalid or expired",
      410,
    );
  }
  const user = await getUser(context, record.data.userId);
  const settings = await getSettings(context);
  validateAccountPassword(settings, newPassword, user.username);
  const now = context.now().toISOString();
  const passwordHash = await hashPasswordV2(newPassword);
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.passwordReset, record.data.id);
    const freshReset = (
      await context.repository.getRecord<PasswordResetV2>(
        RECORD.passwordReset,
        record.data.id,
      )
    )?.data;
    if (
      !freshReset ||
      freshReset.consumedAt ||
      new Date(freshReset.expiresAt).getTime() <= context.now().getTime()
    ) {
      throw new V2DomainError(
        "PASSWORD_RESET_INVALID",
        "Password reset link is invalid or expired",
        410,
      );
    }
    await context.repository.lockRecord(RECORD.user, user.id);
    const freshUser = await getUser(context, user.id);
    const updated = {
      ...freshUser,
      passwordHash,
      ...(context.config.developmentMode && freshUser.developmentAccount
        ? { developmentPassword: newPassword }
        : {}),
      forcePasswordChange: false,
      updatedAt: now,
    };
    if (context.config.developmentMode && freshUser.developmentAccount) {
      delete updated.ownerKeyVault;
    }
    await putUser(context, updated);
    await context.repository.putRecord(
      RECORD.passwordReset,
      freshReset.id,
      { ...freshReset, consumedAt: now },
      {
        ownerId: freshUser.id,
        tokenHash: freshReset.tokenHash,
        status: "CONSUMED",
        createdAt: freshReset.createdAt,
        updatedAt: now,
      },
    );
    await revokeUserSessions(context, freshUser.id);
    await writeAudit(context, freshUser.id, "user.password.reset", "user", freshUser.id);
    await emitProfileAutomationEvent(context, { userId: freshUser.id, event: "PASSWORD_CHANGED" });
  });
}

export async function updatePreferences(
  context: V2Context,
  user: UserV2,
  preferences: UserPreferencesV2,
): Promise<PublicUserV2> {
  const updated = {
    ...user,
    preferences,
    updatedAt: context.now().toISOString(),
  };
  await context.repository.transaction(() => putUserKeepingBalances(context, updated));
  return getPublicUser(context, updated);
}

export async function updateOwnerKeyRecovery(context: V2Context, user: UserV2, ownerKeyRecovery: EncryptedOwnerKeyVaultV2): Promise<void> {
  if (user.ownerKeyVault?.publicKeySpki !== ownerKeyRecovery.publicKeySpki) throw new V2DomainError("KEY_VAULT_PUBLIC_KEY_MISMATCH", "The recovery key belongs to another key", 409);
  await context.repository.transaction(() => putUserKeepingBalances(context, { ...user, ownerKeyRecovery, updatedAt: context.now().toISOString() }));
  await writeAudit(context, user.id, "user.key_vault.recovery", "user", user.id);
}
export async function updateProfile(
  context: V2Context,
  user: UserV2,
  input: { displayName: string; email: string | null },
): Promise<PublicUserV2> {
  const profileBase = { ...user };
  if ((input.email?.toLowerCase() ?? undefined) !== user.email) {
    // The address decided the rights of this account: changing it is up to an administrator.
    if (user.profileSource === "DOMAIN") throw new V2DomainError("EMAIL_MANAGED_BY_DOMAIN", "This address is managed by its domain", 409);
    delete profileBase.emailVerifiedAt;
  }
  delete profileBase.email;
  const updated: UserV2 = {
    ...profileBase,
    displayName: input.displayName,
    ...(input.email ? { email: input.email.toLowerCase() } : {}),
    updatedAt: context.now().toISOString(),
  };
  await context.repository.transaction(() => putUserKeepingBalances(context, updated));
  await writeAudit(context, user.id, "user.profile.update", "user", user.id, {
    emailConfigured: Boolean(input.email),
  });
  return getPublicUser(context, updated);
}

export async function updateOwnerKeyVault(
  context: V2Context,
  user: UserV2,
  ownerKeyVault: EncryptedOwnerKeyVaultV2,
): Promise<void> {
  const { ownerKeyRecovery, ...rest } = user;
  await context.repository.transaction(() => putUserKeepingBalances(context, {
    ...rest,
    // The recovery key of another private key would open nothing.
    ...(ownerKeyRecovery?.publicKeySpki === ownerKeyVault.publicKeySpki ? { ownerKeyRecovery } : {}),
    ownerKeyVault,
    updatedAt: context.now().toISOString(),
  }));
  await writeAudit(context, user.id, "user.key_vault.update", "user", user.id, {
    version: ownerKeyVault.version,
    iterations: ownerKeyVault.iterations,
  });
}

export async function createEstimate(
  context: V2Context,
  ownerId: string,
  input: {
    files: Array<{ sizeBytes: number }>;
    expiryDays: number;
    maxDownloads: number | null;
    encrypted?: boolean;
    zipBeforeUpload?: boolean;
    /** Storage days added by the application itself (received files kept after their request): outside the account limit. */
    graceDays?: number;
  },
): Promise<CostEstimateV2> {
  const [settings, user] = await Promise.all([
    getSettings(context),
    getUser(context, ownerId),
  ]);
  const [limits, policies] = await Promise.all([
    getLimits(context, user),
    getAccountPolicies(context, user),
  ]);
  const totalBytes = input.files.reduce((sum, file) => sum + file.sizeBytes, 0);
  if (input.files.length > limits.maxFilesPerTransfer)
    throw new V2DomainError(
      "ESTIMATE_FILE_COUNT_EXCEEDED",
      "File count exceeds account policy",
      413,
    );
  if (input.files.some((file) => file.sizeBytes > limits.maxFileSizeBytes))
    throw new V2DomainError(
      "ESTIMATE_FILE_SIZE_EXCEEDED",
      "A file exceeds account policy",
      413,
    );
  if (totalBytes > limits.maxTransferBytes)
    throw new V2DomainError(
      "ESTIMATE_TRANSFER_SIZE_EXCEEDED",
      "Transfer size exceeds account policy",
      413,
    );
  if (input.expiryDays - (input.graceDays ?? 0) > limits.maxShareExpiryDays)
    throw new V2DomainError(
      "ESTIMATE_EXPIRY_EXCEEDED",
      "Expiry exceeds account policy",
      400,
    );
  if (input.maxDownloads === null && !limits.canUseUnlimitedDownloads)
    throw new V2DomainError(
      "UNLIMITED_DOWNLOADS_FORBIDDEN",
      "Unlimited downloads are disabled",
      403,
    );
  if (
    input.maxDownloads !== null &&
    limits.maxDownloadsPerTransfer !== null &&
    input.maxDownloads > limits.maxDownloadsPerTransfer
  ) {
    throw new V2DomainError(
      "ESTIMATE_DOWNLOAD_LIMIT_EXCEEDED",
      "Download count exceeds account policy",
      400,
    );
  }
  if (input.encrypted && !limits.canUseEncryption)
    throw new V2DomainError(
      "ENCRYPTION_FORBIDDEN",
      "Encryption is disabled for this account",
      403,
    );
  if (input.encrypted && policies.uploadPolicy.encryptionPolicy === "FORBIDDEN")
    throw new V2DomainError(
      "ENCRYPTION_FORBIDDEN",
      "Encryption is forbidden by the effective upload policy",
      403,
    );
  if (!input.encrypted && policies.uploadPolicy.encryptionPolicy === "REQUIRED")
    throw new V2DomainError(
      "ENCRYPTION_REQUIRED",
      "Encryption is required by the effective upload policy",
      403,
    );
  if (
    input.zipBeforeUpload &&
    (!policies.uploadPolicy.zipEnabled ||
      input.files.length > policies.uploadPolicy.maxZipSourceFiles)
  ) {
    throw new V2DomainError(
      "ZIP_POLICY_VIOLATION",
      "ZIP preparation exceeds application policy",
      403,
    );
  }
  const estimate = calculateCostEstimate(
    {
      ownerId,
      files: input.files,
      expiryDays: input.expiryDays,
      maxDownloads: input.maxDownloads,
      multipartThresholdBytes: context.config.uploadSingleThresholdBytes,
      multipartPartSizeBytes: context.config.uploadDefaultPartSizeBytes,
    },
    settings.creditCatalog,
    context.now(),
  );
  await context.repository.putRecord(RECORD.estimate, estimate.id, estimate, {
    ownerId,
    status: "ACTIVE",
    createdAt: estimate.createdAt,
    updatedAt: estimate.createdAt,
  });
  return estimate;
}

/**
 * §17 Phase 4 — Enforcement V2 sous feature flag `financialSystemV2Enforcement`.
 * Quand activé sur un profil PREPAID + BLOCK, lève des erreurs sémantiques V2
 * au lieu des erreurs crédits V1. Ne remplace pas la logique V1 ; s'y ajoute.
 */
export async function assertFinancialV2Enforcement(
  context: V2Context,
  user: UserV2,
  amountMicros: number,
): Promise<void> {
  const settings = await getSettings(context);
  if (!settings.featureFlags.financialSystemV2Enforcement) return;
  const accountType = await getAccountType(context, user.accountTypeId);
  const fp = accountType.financialProfile;
  if (!fp || fp.enforcementMode !== "BLOCK") return;
  if (fp.fundingMode === "PREPAID") {
    const available = user.creditBalanceMicros - user.creditReservedMicros;
    if (available < amountMicros) {
      throw new V2DomainError(
        "INSUFFICIENT_WALLET_BALANCE",
        "Insufficient wallet balance",
        402,
        {
          fundingMode: fp.fundingMode,
          requiredMicros: amountMicros,
          availableMicros: available,
        },
      );
    }
  }
  if (fp.fundingMode === "POSTPAID") {
    const limits = await getLimits(context, user);
    if (limits.monthlyCreditLimitMicros !== null) {
      // Budget hard limit — reuse assertMonthlyCreditLimit for the calculation,
      // but throw the semantic V2 code instead.
      const monthStart = new Date(context.now());
      monthStart.setUTCDate(1);
      monthStart.setUTCHours(0, 0, 0, 0);
      const usageStart =
        user.creditUsageResetAt &&
        new Date(user.creditUsageResetAt).getTime() > monthStart.getTime()
          ? new Date(user.creditUsageResetAt)
          : monthStart;
      const spent = (
        await context.repository.listRecords<CreditLedgerEntryV2>(RECORD.ledger, {
          ownerId: user.id,
        })
      )
        .map((r) => r.data)
        .filter(
          (e) =>
            e.amountMicros < 0 &&
            e.kind !== "SCHEDULED_ALLOCATION" &&
            new Date(e.createdAt).getTime() >= usageStart.getTime(),
        )
        .reduce((sum, e) => sum - e.amountMicros, 0);
      if (spent + user.creditReservedMicros + amountMicros > limits.monthlyCreditLimitMicros) {
        throw new V2DomainError(
          "BUDGET_HARD_LIMIT_REACHED",
          "Spending budget would be exceeded",
          402,
          {
            fundingMode: fp.fundingMode,
            limitMicros: limits.monthlyCreditLimitMicros,
            spentMicros: spent,
            reservedMicros: user.creditReservedMicros,
            requestedMicros: amountMicros,
          },
        );
      }
    }
  }
}

/**
 * Which balance checks a credit reservation must pass for this user's financial profile.
 * - No persisted profile (legacy data): every check, as before.
 * - enforcementMode NONE or WARN (e.g. admin TRACK_ONLY "unmetered"): never block — costs are only tracked,
 *   the balance may go negative.
 * - BLOCK: the wallet balance only matters for PREPAID; POSTPAID is bounded by its monthly budget instead.
 */
export async function creditHoldChecks(
  context: V2Context,
  user: UserV2,
): Promise<{ balance: boolean; budget: boolean; holdLimit: boolean }> {
  const profile = (await getAccountType(context, user.accountTypeId)).financialProfile;
  if (!profile) return { balance: true, budget: true, holdLimit: true };
  if (profile.enforcementMode !== "BLOCK") return { balance: false, budget: false, holdLimit: false };
  return {
    balance: profile.fundingMode === "PREPAID",
    budget: profile.fundingMode !== "TRACK_ONLY",
    holdLimit: true,
  };
}

export async function createCreditHold(
  context: V2Context,
  userId: string,
  amountMicros: number,
  input: {
    estimateId?: string;
    uploadId?: string;
    referenceType?: string;
    referenceId?: string;
    expiresAt: string;
  },
): Promise<CreditHoldV2 | undefined> {
  const settings = await getSettings(context);
  if (!settings.creditCatalog.enabled || amountMicros === 0) return undefined;
  return context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.user, userId);
    const user = await getUser(context, userId);
    // §17 Phase 4 — V2 semantic enforcement check (runs before V1 checks).
    await assertFinancialV2Enforcement(context, user, amountMicros);
    const checks = await creditHoldChecks(context, user);
    if (checks.budget) await assertMonthlyCreditLimit(context, user, amountMicros);
    const limits = await getLimits(context, user);
    if (
      checks.holdLimit &&
      limits.maxCreditHoldMicros !== null &&
      amountMicros > limits.maxCreditHoldMicros
    ) {
      throw new V2DomainError(
        "CREDIT_HOLD_LIMIT",
        "Credit reservation exceeds account policy",
        402,
        {
          requiredMicros: amountMicros,
          maximumMicros: limits.maxCreditHoldMicros,
        },
      );
    }
    if (checks.balance && user.creditBalanceMicros - user.creditReservedMicros < amountMicros) {
      throw new V2DomainError(
        "INSUFFICIENT_CREDITS",
        "Insufficient available credits",
        402,
        {
          requiredMicros: amountMicros,
          availableMicros: user.creditBalanceMicros - user.creditReservedMicros,
        },
      );
    }
    const hold: CreditHoldV2 = {
      id: makeV2Id("hold"),
      userId,
      ...(input.estimateId ? { estimateId: input.estimateId } : {}),
      ...(input.uploadId ? { uploadId: input.uploadId } : {}),
      ...(input.referenceType ? { referenceType: input.referenceType } : {}),
      ...(input.referenceId ? { referenceId: input.referenceId } : {}),
      amountMicros,
      settledMicros: 0,
      state: "ACTIVE",
      createdAt: context.now().toISOString(),
      expiresAt: input.expiresAt,
    };
    await putUser(context, {
      ...user,
      creditReservedMicros: user.creditReservedMicros + amountMicros,
      updatedAt: context.now().toISOString(),
    });
    await context.repository.putRecord(RECORD.hold, hold.id, hold, {
      ownerId: userId,
      status: hold.state,
      createdAt: hold.createdAt,
      updatedAt: hold.createdAt,
    });
    return hold;
  });
}

export async function settleCreditHold(
  context: V2Context,
  holdId: string | undefined,
  chargeMicros: number,
  referenceType: string,
  referenceId: string,
): Promise<void> {
  if (!holdId) return;
  await consumeCreditHold(
    context,
    holdId,
    chargeMicros,
    referenceType,
    referenceId,
  );
  await releaseCreditHold(context, holdId);
}

export async function consumeCreditHold(
  context: V2Context,
  holdId: string | undefined,
  chargeMicros: number,
  referenceType: string,
  referenceId: string,
): Promise<number> {
  if (!holdId || chargeMicros <= 0) return 0;
  return context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.hold, holdId);
    const record = await context.repository.getRecord<CreditHoldV2>(
      RECORD.hold,
      holdId,
    );
    if (!record || record.data.state !== "ACTIVE") {
      throw new V2DomainError(
        "CREDIT_HOLD_INACTIVE",
        "Credit reservation is no longer active",
        409,
      );
    }
    const hold = record.data;
    await context.repository.lockRecord(RECORD.user, hold.userId);
    const settledBefore = hold.settledMicros ?? 0;
    const remaining = Math.max(0, hold.amountMicros - settledBefore);
    if (chargeMicros > remaining) {
      throw new V2DomainError(
        "CREDIT_HOLD_EXHAUSTED",
        "Credit reservation is insufficient",
        402,
        {
          requestedMicros: chargeMicros,
          remainingMicros: remaining,
        },
      );
    }
    const user = await getUser(context, hold.userId);
    const updatedUser = {
      ...user,
      creditBalanceMicros: user.creditBalanceMicros - chargeMicros,
      creditReservedMicros: Math.max(
        0,
        user.creditReservedMicros - chargeMicros,
      ),
      updatedAt: context.now().toISOString(),
    };
    await putUser(context, updatedUser);
    await putLedger(context, {
      user: updatedUser,
      amountMicros: -chargeMicros,
      kind: referenceType === "download" ? "DOWNLOAD" : "UPLOAD",
      reason:
        referenceType === "download"
          ? "Direct object-storage download charge"
          : "Upload and storage charge",
      idempotencyKey: `hold:${hold.id}:${referenceType}:${referenceId}`,
      referenceType,
      referenceId,
    });
    const settledMicros = settledBefore + chargeMicros;
    const fullySettled = settledMicros >= hold.amountMicros;
    const updatedAt = context.now().toISOString();
    await context.repository.putRecord(
      RECORD.hold,
      hold.id,
      {
        ...hold,
        settledMicros,
        state: fullySettled ? "SETTLED" : "ACTIVE",
        ...(fullySettled ? { settledAt: updatedAt } : {}),
      },
      {
        ownerId: hold.userId,
        status: fullySettled ? "SETTLED" : "ACTIVE",
        createdAt: hold.createdAt,
        updatedAt,
      },
    );
    return chargeMicros;
  });
}

export async function resizeCreditHold(
  context: V2Context,
  holdId: string,
  newAmountMicros: number,
  expiresAt: string,
): Promise<CreditHoldV2> {
  return context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.hold, holdId);
    const record = await context.repository.getRecord<CreditHoldV2>(
      RECORD.hold,
      holdId,
    );
    if (!record || record.data.state !== "ACTIVE")
      throw new V2DomainError(
        "CREDIT_HOLD_INACTIVE",
        "Credit reservation is no longer active",
        409,
      );
    const hold = record.data;
    await context.repository.lockRecord(RECORD.user, hold.userId);
    const settled = hold.settledMicros ?? 0;
    if (newAmountMicros < settled)
      throw new V2DomainError(
        "CREDIT_HOLD_BELOW_USAGE",
        "Reservation cannot be below consumed credits",
        409,
      );
    const user = await getUser(context, hold.userId);
    const limits = await getLimits(context, user);
    const checks = await creditHoldChecks(context, user);
    if (
      checks.holdLimit &&
      limits.maxCreditHoldMicros !== null &&
      newAmountMicros > limits.maxCreditHoldMicros
    )
      throw new V2DomainError(
        "CREDIT_HOLD_LIMIT",
        "Credit reservation exceeds account policy",
        402,
      );
    const delta = newAmountMicros - hold.amountMicros;
    if (delta > 0) {
      if (checks.budget) await assertMonthlyCreditLimit(context, user, delta);
      if (checks.balance && user.creditBalanceMicros - user.creditReservedMicros < delta)
        throw new V2DomainError(
          "INSUFFICIENT_CREDITS",
          "Insufficient available credits",
          402,
        );
    }
    const updatedAt = context.now().toISOString();
    await putUser(context, {
      ...user,
      creditReservedMicros: Math.max(0, user.creditReservedMicros + delta),
      updatedAt,
    });
    const updated = { ...hold, amountMicros: newAmountMicros, expiresAt };
    await context.repository.putRecord(RECORD.hold, hold.id, updated, {
      ownerId: hold.userId,
      status: "ACTIVE",
      createdAt: hold.createdAt,
      updatedAt,
    });
    return updated;
  });
}

export async function releaseCreditHold(
  context: V2Context,
  holdId: string | undefined,
): Promise<void> {
  if (!holdId) return;
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.hold, holdId);
    const record = await context.repository.getRecord<CreditHoldV2>(
      RECORD.hold,
      holdId,
    );
    if (!record || record.data.state !== "ACTIVE") return;
    const hold = record.data;
    await context.repository.lockRecord(RECORD.user, hold.userId);
    const user = await getUser(context, hold.userId);
    const remaining = Math.max(
      0,
      hold.amountMicros - (hold.settledMicros ?? 0),
    );
    await putUser(context, {
      ...user,
      creditReservedMicros: Math.max(0, user.creditReservedMicros - remaining),
      updatedAt: context.now().toISOString(),
    });
    const releasedAt = context.now().toISOString();
    await context.repository.putRecord(
      RECORD.hold,
      hold.id,
      { ...hold, state: "RELEASED", releasedAt },
      {
        ownerId: hold.userId,
        status: "RELEASED",
        createdAt: hold.createdAt,
        updatedAt: releasedAt,
      },
    );
  });
}

export async function refundUnusedStorage(
  context: V2Context,
  file: StoredFileV2,
  reason: string,
): Promise<number> {
  const settings = await getSettings(context);
  const charged = file.storageChargedMicros ?? 0;
  if (
    !settings.creditCatalog.earlyDeletionRefundEnabled ||
    charged <= 0 ||
    !file.storagePeriodStart ||
    !file.storagePeriodEnd
  )
    return 0;
  const start = new Date(file.storagePeriodStart).getTime();
  const end = new Date(file.storagePeriodEnd).getTime();
  const now = context.now().getTime();
  if (end <= start || now >= end) return 0;
  const unusedRatio = Math.max(
    0,
    Math.min(1, (end - Math.max(now, start)) / (end - start)),
  );
  const gross = Math.round(
    (charged *
      unusedRatio *
      settings.creditCatalog.earlyDeletionRefundRateBps) /
      10_000,
  );
  const refund = Math.max(0, gross - (file.storageRefundedMicros ?? 0));
  if (refund < settings.creditCatalog.minimumRefundMicros || refund === 0)
    return 0;
  let appliedRefund = 0;
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.user, file.ownerId);
    const idempotencyKey = `storage-refund:${file.id}`;
    const existing = await context.repository.getRecord<CreditLedgerEntryV2>(
      RECORD.ledger,
      ledgerRecordId(file.ownerId, idempotencyKey),
    );
    if (existing) return;
    const user = await getUser(context, file.ownerId);
    const updated = {
      ...user,
      creditBalanceMicros: user.creditBalanceMicros + refund,
      updatedAt: context.now().toISOString(),
    };
    await putUser(context, updated);
    await putLedger(context, {
      user: updated,
      amountMicros: refund,
      kind: "REFUND",
      reason,
      idempotencyKey,
      referenceType: "file",
      referenceId: file.id,
    });
    appliedRefund = refund;
  });
  return appliedRefund;
}

export async function adjustCredits(
  context: V2Context,
  actorId: string,
  userId: string,
  amountMicros: number,
  reason: string,
  idempotencyKey: string,
  setBalanceMicros?: number,
): Promise<CreditLedgerEntryV2> {
  return context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.user, userId);
    const deterministicId = ledgerRecordId(userId, idempotencyKey);
    const existing =
      (await context.repository.getRecord<CreditLedgerEntryV2>(
        RECORD.ledger,
        deterministicId,
      )) ??
      (
        await context.repository.listRecords<CreditLedgerEntryV2>(
          RECORD.ledger,
          { ownerId: userId },
        )
      ).find((record) => record.data.idempotencyKey === idempotencyKey);
    if (existing) return existing.data;
    const user = await getUser(context, userId);
    const effectiveAmountMicros = setBalanceMicros === undefined
      ? amountMicros
      : setBalanceMicros - user.creditBalanceMicros;
    const balance = user.creditBalanceMicros + effectiveAmountMicros;
    if (balance < user.creditReservedMicros) {
      throw new V2DomainError(
        "CREDIT_BALANCE_TOO_LOW",
        "Balance cannot be below reserved credits",
        409,
      );
    }
    const updated = {
      ...user,
      creditBalanceMicros: balance,
      updatedAt: context.now().toISOString(),
    };
    await putUser(context, updated);
    const entry = await putLedger(context, {
      user: updated,
      amountMicros: effectiveAmountMicros,
      kind: "ADMIN_ADJUSTMENT",
      reason,
      idempotencyKey,
      actorUserId: actorId,
    });
    await writeAudit(context, actorId, "credit.adjust", "user", userId, {
      amountMicros: effectiveAmountMicros,
      reason,
    });
    // A rule's own payment must not wake the rules listening to payments.
    if (actorId !== "SYSTEM" && effectiveAmountMicros !== 0)
      await emitProfileAutomationEvent(context, { userId, event: "CREDIT_ADJUSTED", payload: { amountMicros: effectiveAmountMicros } });
    return entry;
  });
}

export async function writeAudit(
  context: V2Context,
  actorUserId: string | "SYSTEM" | undefined,
  action: string,
  targetType: string,
  targetId?: string,
  metadata: Record<string, unknown> = {},
): Promise<AuditEventV2> {
  const event: AuditEventV2 = {
    id: makeV2Id("aud"),
    ...(actorUserId && actorUserId !== "SYSTEM" ? { actorUserId } : {}),
    action,
    targetType,
    ...(targetId ? { targetId } : {}),
    metadata,
    createdAt: context.now().toISOString(),
  };
  await context.repository.putRecord(RECORD.audit, event.id, event, {
    ...(event.actorUserId ? { ownerId: event.actorUserId } : {}),
    status: action,
    createdAt: event.createdAt,
    updatedAt: event.createdAt,
  });
  await context.onAudit?.(event);
  return event;
}

/**
 * Saves an account read a moment ago (before hashing a password, for instance) without undoing the payments, holds and
 * uploads recorded meanwhile. Call it inside a transaction.
 */
export async function putUserKeepingBalances(context: V2Context, user: UserV2): Promise<void> {
  await context.repository.lockRecord(RECORD.user, user.id);
  const { creditBalanceMicros, creditReservedMicros, storageUsedBytes, storageReservedBytes } = await getUser(context, user.id);
  await putUser(context, { ...user, creditBalanceMicros, creditReservedMicros, storageUsedBytes, storageReservedBytes });
}

export async function putUser(
  context: V2Context,
  user: UserV2,
): Promise<V2StoredRecord<UserV2>> {
  return context.repository.putRecord(RECORD.user, user.id, user, {
    username: user.username,
    status: user.status,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  });
}

async function putLedger(
  context: V2Context,
  input: {
    user: UserV2;
    amountMicros: number;
    kind: CreditLedgerEntryV2["kind"];
    reason: string;
    idempotencyKey: string;
    referenceType?: string;
    referenceId?: string;
    actorUserId?: string;
  },
): Promise<CreditLedgerEntryV2> {
  const entry: CreditLedgerEntryV2 = {
    id: ledgerRecordId(input.user.id, input.idempotencyKey),
    userId: input.user.id,
    amountMicros: input.amountMicros,
    balanceAfterMicros: input.user.creditBalanceMicros,
    kind: input.kind,
    ...(input.referenceType ? { referenceType: input.referenceType } : {}),
    ...(input.referenceId ? { referenceId: input.referenceId } : {}),
    reason: input.reason,
    idempotencyKey: input.idempotencyKey,
    createdAt: context.now().toISOString(),
    ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}),
  };
  await context.repository.putRecord(RECORD.ledger, entry.id, entry, {
    ownerId: entry.userId,
    status: entry.kind,
    createdAt: entry.createdAt,
    updatedAt: entry.createdAt,
  });
  if (entry.amountMicros < 0 && entry.kind !== "SCHEDULED_ALLOCATION")
    await maybeQueueCreditAlert(context, input.user);
  return entry;
}

function ledgerRecordId(userId: string, idempotencyKey: string): string {
  return `led_${createHash("sha256").update(`${userId}\0${idempotencyKey}`).digest("hex").slice(0, 40)}`;
}

export function publicCreditCatalog(
  catalog: CreditCatalogV2 & { version: number; updatedAt: string },
) {
  const scale = (value: number) =>
    roundDisplayCreditMicros(
      catalog.displayMode === "TOKENS"
        ? Math.round((value / catalog.microsPerToken) * 1_000_000)
        : value,
    );
  return {
    enabled: catalog.enabled,
    displayMode: catalog.displayMode,
    tokenName: catalog.tokenName,
    tokenSymbol: catalog.tokenSymbol,
    currency: catalog.displayMode === "CURRENCY" ? catalog.currency : undefined,
    displayUnitMicros: 1_000_000,
    pricing:
      catalog.displayMode === "HIDDEN"
        ? undefined
        : {
            fixedTransfer: scale(catalog.fixedTransferMicros),
            uploadGiB: scale(catalog.uploadGiBMicros),
            downloadGiB: scale(catalog.downloadGiBMicros),
            storageGiBMonth: scale(catalog.storageGiBMonthMicros),
            classAOperationsPerMillion: scale(
              catalog.classAOperationsPerMillionMicros,
            ),
            classBOperationsPerMillion: scale(
              catalog.classBOperationsPerMillionMicros,
            ),
            minimumCharge: scale(catalog.minimumChargeMicros),
            unlimitedDownloadEstimateCount:
              catalog.unlimitedDownloadEstimateCount,
            downloadDiscountTiers: catalog.downloadDiscountTiers,
          },
    version: catalog.version,
  };
}

export function toDisplayCreditMicros(
  catalog: CreditCatalogV2,
  value: number,
): number {
  if (catalog.displayMode === "HIDDEN") return 0;
  return roundDisplayCreditMicros(
    catalog.displayMode === "TOKENS"
      ? Math.round((value / catalog.microsPerToken) * 1_000_000)
      : value,
  );
}

/** Public credit values are expressed in display micros; keep at most 2 decimals. */
export function roundDisplayCreditMicros(value: number): number {
  if (value <= 0) return 0;
  // Never hide a non-zero charge in the public two-decimal representation.
  return Math.max(10_000, Math.round(value / 10_000) * 10_000);
}

async function assertMonthlyCreditLimit(
  context: V2Context,
  user: UserV2,
  additionalMicros: number,
): Promise<void> {
  const limits = await getLimits(context, user);
  if (limits.monthlyCreditLimitMicros === null) return;
  const monthStart = new Date(context.now());
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const usageStart =
    user.creditUsageResetAt &&
    new Date(user.creditUsageResetAt).getTime() > monthStart.getTime()
      ? new Date(user.creditUsageResetAt)
      : monthStart;
  const charged = (
    await context.repository.listRecords<CreditLedgerEntryV2>(RECORD.ledger, {
      ownerId: user.id,
    })
  )
    .map((record) => record.data)
    .filter(
      (entry) =>
        entry.amountMicros < 0 &&
        entry.kind !== "SCHEDULED_ALLOCATION" &&
        new Date(entry.createdAt).getTime() >= usageStart.getTime(),
    )
    .reduce((sum, entry) => sum - entry.amountMicros, 0);
  if (
    charged + user.creditReservedMicros + additionalMicros >
    limits.monthlyCreditLimitMicros
  ) {
    throw new V2DomainError(
      "MONTHLY_CREDIT_LIMIT",
      "Monthly credit limit would be exceeded",
      402,
      {
        limitMicros: limits.monthlyCreditLimitMicros,
        chargedMicros: charged,
        reservedMicros: user.creditReservedMicros,
        requestedMicros: additionalMicros,
      },
    );
  }
}

/** @deprecated Use buildFinancialPresentation() for V2 financial data. */
export async function getCreditUsageSnapshot(context: V2Context, user: UserV2) {
  const settings = await getSettings(context);
  const limits = await getLimits(context, user);
  const monthStart = new Date(context.now());
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const usageStart =
    user.creditUsageResetAt &&
    new Date(user.creditUsageResetAt).getTime() > monthStart.getTime()
      ? new Date(user.creditUsageResetAt)
      : monthStart;
  const spent = (
    await context.repository.listRecords<CreditLedgerEntryV2>(RECORD.ledger, {
      ownerId: user.id,
    })
  )
    .map((record) => record.data)
    .filter(
      (entry) =>
        entry.amountMicros < 0 &&
        entry.kind !== "SCHEDULED_ALLOCATION" &&
        new Date(entry.createdAt).getTime() >= usageStart.getTime(),
    )
    .reduce((sum, entry) => sum - entry.amountMicros, 0);
  const display = (value: number) =>
    toDisplayCreditMicros(settings.creditCatalog, value);
  return {
    balanceDisplayMicros: display(user.creditBalanceMicros),
    reservedDisplayMicros: display(user.creditReservedMicros),
    availableDisplayMicros: display(
      user.creditBalanceMicros - user.creditReservedMicros,
    ),
    spentDisplayMicros: display(spent),
    limitDisplayMicros:
      limits.monthlyCreditLimitMicros === null
        ? null
        : display(limits.monthlyCreditLimitMicros),
    usagePercent:
      limits.monthlyCreditLimitMicros && limits.monthlyCreditLimitMicros > 0
        ? Math.min(100, (spent / limits.monthlyCreditLimitMicros) * 100)
        : null,
    usageStartedAt: usageStart.toISOString(),
    display: publicCreditCatalog(settings.creditCatalog),
  };
}

/**
 * Résout la présentation financière côté serveur (§15 doc migration).
 * Toutes les pages consomment cet objet — aucune ne recalcule les montants.
 */
export async function buildFinancialPresentation(
  context: V2Context,
  user: UserV2,
) {
  const [settings, limits, accountType] = await Promise.all([
    getSettings(context),
    getLimits(context, user),
    getAccountType(context, user.accountTypeId),
  ]);
  const catalog = settings.creditCatalog;
  const enabled = catalog.enabled;
  const displayMode = catalog.displayMode as "TOKENS" | "CURRENCY" | "HIDDEN";

  // §5 — Lire le FinancialProfile persisté dans le type de compte (Phase 2+).
  // Fallback shim Phase 1 si le champ est absent (données migrées sans profil persisté).
  const financialProfile = accountType.financialProfile;
  const fundingMode: import("@s3aled/contracts").FundingMode =
    financialProfile
      ? financialProfile.fundingMode
      : enabled ? "PREPAID" : "TRACK_ONLY";

  // §5.2 — EnforcementMode depuis le profil, ou shim Phase 1 :
  // BLOCK si un plafond de hold/mensuel existe, sinon NONE.
  const enforcementMode: import("@s3aled/contracts").EnforcementMode =
    financialProfile
      ? financialProfile.enforcementMode
      : enabled && (limits.maxCreditHoldMicros !== null || limits.monthlyCreditLimitMicros !== null)
        ? "BLOCK"
        : "NONE";

  // §9.2 — Politique d'usage illimité.
  const unlimitedUsagePolicy: import("@s3aled/contracts").UnlimitedUsagePolicy =
    financialProfile?.unlimitedUsagePolicy ?? "UNMETERED_BLOCKING_DISABLED";

  // §5.5 — Visibilité du coût fournisseur.
  const providerCostVisibility = financialProfile?.providerCostVisibility ?? "HIDDEN";

  const display = (value: number) => toDisplayCreditMicros(catalog, value);

  // Snapshot usage pour calculer les données de période.
  const monthStart = new Date(context.now());
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const usageStart =
    user.creditUsageResetAt &&
    new Date(user.creditUsageResetAt).getTime() > monthStart.getTime()
      ? new Date(user.creditUsageResetAt)
      : monthStart;

  const ledgerEntries = await context.repository.listRecords<CreditLedgerEntryV2>(
    RECORD.ledger,
    { ownerId: user.id },
  );
  const spent = ledgerEntries
    .map((record) => record.data)
    .filter(
      (entry) =>
        entry.amountMicros < 0 &&
        entry.kind !== "SCHEDULED_ALLOCATION" &&
        new Date(entry.createdAt).getTime() >= usageStart.getTime(),
    )
    .reduce((sum, entry) => sum - entry.amountMicros, 0);

  // Resolved display object (§11).
  const resolvedDisplay = {
    mode: displayMode,
    currency: displayMode === "CURRENCY" ? catalog.currency : undefined,
    tokenName: catalog.tokenName,
    tokenSymbol: catalog.tokenSymbol,
    /** 1 unité = displayUnitMicros micros (ex. 1 jeton = 10 000 micros). */
    displayUnitMicros: displayMode === "TOKENS" ? catalog.microsPerToken : 1_000_000,
  };

  // Wallet (PREPAID seulement).
  const wallet =
    fundingMode === "PREPAID"
      ? {
          balanceDisplayMicros: display(user.creditBalanceMicros),
          heldDisplayMicros: display(user.creditReservedMicros),
          availableDisplayMicros: display(
            Math.max(0, user.creditBalanceMicros - user.creditReservedMicros),
          ),
        }
      : null;

  // Budget / plafond mensuel (optionnel).
  const budget =
    limits.monthlyCreditLimitMicros !== null
      ? {
          limitDisplayMicros: display(limits.monthlyCreditLimitMicros),
          consumedDisplayMicros: display(spent),
          remainingDisplayMicros: display(
            Math.max(0, limits.monthlyCreditLimitMicros - spent - user.creditReservedMicros),
          ),
          usagePercent:
            limits.monthlyCreditLimitMicros > 0
              ? Math.min(100, (spent / limits.monthlyCreditLimitMicros) * 100)
              : null,
          periodStartedAt: usageStart.toISOString(),
        }
      : null;

  // Résumé de période (toujours présent — usage même sans limite).
  const period = {
    consumedDisplayMicros: display(spent),
    heldDisplayMicros: display(user.creditReservedMicros),
    startedAt: usageStart.toISOString(),
  };

  // Capabilities (§15).
  const canSpend = enabled && enforcementMode !== "NONE";
  const requiresAuthorization = canSpend;
  // Phase 1 : coût fournisseur non calculé encore — visible aux admins selon le profil.
  const showProviderCost =
    providerCostVisibility === "VISIBLE" ||
    (providerCostVisibility === "ADMIN_ONLY" &&
      (user.role === "SUPERADMIN" || user.role === "ADMIN"));
  const showCustomerPrice = enabled && displayMode !== "HIDDEN";
  // §9.2 — l'UI peut créer un lien illimité si la politique le permet.
  const canCreateUnlimitedLink =
    (limits.canUseUnlimitedDownloads ?? true) &&
    unlimitedUsagePolicy !== "DISALLOW";

  return {
    fundingMode,
    enforcementMode,
    display: resolvedDisplay,
    period,
    wallet,
    budget,
    allowances: [] as Array<never>,
    capabilities: {
      canSpend,
      requiresAuthorization,
      showProviderCost,
      showCustomerPrice,
      showBreakdown: showCustomerPrice,
      showInHeader: showCustomerPrice,
      canRequestIncrease: limits.canRequestLimitIncrease ?? true,
      canCreateUnlimitedLink,
    },
  };
}


async function maybeQueueCreditAlert(
  context: V2Context,
  user: UserV2,
): Promise<void> {
  const settings = await getSettings(context);
  if (!settings.creditAutomation.alertEnabled || !user.email) return;
  const usage = await getCreditUsageSnapshot(context, user);
  if (usage.limitDisplayMicros === null || usage.usagePercent === null) return;
  for (const threshold of [
    ...settings.creditAutomation.alertThresholdsPercent,
  ].sort((a, b) => a - b)) {
    if (usage.usagePercent < threshold) continue;
    const markerId = `credit_${user.id}_${usage.usageStartedAt.slice(0, 10)}_${threshold}`;
    if (await context.repository.getRecord(RECORD.creditAlert, markerId))
      continue;
    const now = context.now().toISOString();
    const job: NotificationJobV2 = {
      id: makeV2Id("ntf"),
      kind: "CREDIT_ALERT",
      recipient: user.email,
      language: user.preferences.locale,
      payload: {
        displayName: user.displayName,
        threshold,
        usagePercent: usage.usagePercent,
      },
      state: "PENDING",
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    };
    await context.repository.putRecord(
      RECORD.creditAlert,
      markerId,
      { threshold, createdAt: now },
      { ownerId: user.id, status: "QUEUED", createdAt: now, updatedAt: now },
    );
    await context.repository.putRecord(RECORD.notification, job.id, job, {
      ownerId: user.id,
      status: job.state,
      createdAt: now,
      updatedAt: now,
    });
  }
}

type LooseLimits = { [K in keyof LimitsV2]?: LimitsV2[K] | undefined };

function cleanLimits(value: LooseLimits | undefined): Partial<LimitsV2> {
  if (!value) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== undefined),
  ) as Partial<LimitsV2>;
}

function omitInheritedLimits(
  limits: Partial<LimitsV2>,
  commonBase: LimitsV2,
): Partial<LimitsV2> {
  return Object.fromEntries(
    Object.entries(limits).filter(
      ([key, value]) => value !== commonBase[key as keyof LimitsV2],
    ),
  ) as Partial<LimitsV2>;
}

function normalizeSettings(
  stored: AppSettingsV2 | undefined,
  now: Date,
): AppSettingsV2 {
  const defaults = defaultSettings(now);
  if (!stored) return defaults;
  const storedSchemaVersion = Number(
    (stored as { schemaVersion?: number }).schemaVersion ?? 0,
  );
  const migrateLimitDefaults = storedSchemaVersion < 6;
  const defaultTheme =
    stored.branding?.defaultTheme ?? defaults.branding.defaultTheme;
  const appThemes = ["herbier", "brume", "peche", "lilas"] as const;
  const allowedThemes = appThemes.filter(
    (theme) =>
      stored.userCustomization?.allowedThemes?.includes(theme) ||
      theme === defaultTheme,
  );
  return {
    ...defaults,
    ...stored,
    schemaVersion: 7,
    branding: { ...defaults.branding, ...stored.branding },
    pwa: { ...defaults.pwa, ...stored.pwa },
    featureFlags: {
      ...defaults.featureFlags,
      ...stored.featureFlags,
    },
    uploadPolicy: { ...defaults.uploadPolicy, ...stored.uploadPolicy },
    sharingPolicy: {
      ...defaults.sharingPolicy,
      ...stored.sharingPolicy,
    },
    userCustomization: {
      ...defaults.userCustomization,
      ...stored.userCustomization,
      allowedLocales: LANGUAGES.map(({ code }) => code),
      allowedThemes,
    },
    interfacePolicy: { ...defaults.interfacePolicy, ...stored.interfacePolicy },
    operations: { ...defaults.operations, ...stored.operations },
    creditCatalog: {
      ...defaults.creditCatalog,
      ...stored.creditCatalog,
    },
    globalLimitCeilings: {
      ...defaults.globalLimitCeilings,
      ...stored.globalLimitCeilings,
      ...(migrateLimitDefaults
        ? {
            storageQuotaBytes: 1_024 * 1024 ** 3,
            maxFileSizeBytes: 500 * 1024 ** 3,
            maxTransferBytes: 200 * 1024 ** 3,
            maxFilesPerTransfer: 1_000,
            maxShareExpiryDays: 730,
          }
        : {}),
    },
    defaultTransferLimits: {
      ...defaults.defaultTransferLimits,
      ...stored.defaultTransferLimits,
      ...(migrateLimitDefaults
        ? {
            storageQuotaBytes: 1_024 * 1024 ** 3,
            maxFileSizeBytes: 500 * 1024 ** 3,
            maxTransferBytes: 200 * 1024 ** 3,
            maxFilesPerTransfer: 1_000,
            maxShareExpiryDays: 730,
          }
        : {}),
    },
    defaultPreferences: {
      ...defaults.defaultPreferences,
      ...stored.defaultPreferences,
      locale: isLanguage(stored.defaultPreferences?.locale) ? stored.defaultPreferences.locale : DEFAULT_LANGUAGE,
      theme: defaultTheme,
      compactTables: false,
      transferDefaults: {
        ...defaults.defaultPreferences.transferDefaults,
        ...stored.defaultPreferences.transferDefaults,
      },
    },
    creditAutomation: {
      ...defaults.creditAutomation,
      ...stored.creditAutomation,
    },
    smtp: {
      ...defaults.smtp,
      ...stored.smtp,
      passwordConfigured: Boolean(
        stored.smtp.passwordConfigured ||
        (stored.smtp as typeof stored.smtp & { passwordEncrypted?: string })
          .passwordEncrypted,
      ),
    },
    security: { ...defaults.security, ...stored.security },
    retention: {
      ...defaults.retention,
      ...stored.retention,
    },
  };
}

export function validateAccountPassword(
  settings: AppSettingsV2,
  password: string,
  username?: string,
): void {
  const policy = settings.security;
  if (
    policy.forbidUsernameInPassword &&
    username &&
    password.toLocaleLowerCase().includes(username.toLocaleLowerCase())
  ) {
    throw new V2DomainError(
      "PASSWORD_POLICY_USERNAME",
      "Password must not contain the username",
      400,
    );
  }
  if (policy.passwordMode === "CLASSIC")
    return validateClassicPassword(policy, password);
  if (policy.passwordMode === "PASSPHRASE")
    return validatePassphrase(policy, password);
  try {
    validateClassicPassword(policy, password);
    return;
  } catch (classicError) {
    try {
      validatePassphrase(policy, password);
      return;
    } catch (passphraseError) {
      throw new V2DomainError(
        "PASSWORD_POLICY_NO_ACCEPTED_MODE",
        "The secret matches neither the classic password policy nor the passphrase policy",
        400,
        {
          classic:
            classicError instanceof V2DomainError
              ? classicError.code
              : "PASSWORD_POLICY_INVALID",
          passphrase:
            passphraseError instanceof V2DomainError
              ? passphraseError.code
              : "PASSPHRASE_POLICY_INVALID",
        },
      );
    }
  }
}

function validateClassicPassword(
  policy: AppSettingsV2["security"],
  password: string,
): void {
  if (
    password.length < policy.minAccountPasswordLength ||
    password.length > policy.maxAccountPasswordLength
  ) {
    throw new V2DomainError(
      "PASSWORD_POLICY_LENGTH",
      "Classic password length is outside the configured policy",
      400,
      {
        minimum: policy.minAccountPasswordLength,
        maximum: policy.maxAccountPasswordLength,
      },
    );
  }
  if (policy.requirePasswordUppercase && !/[A-Z]/u.test(password))
    throw new V2DomainError(
      "PASSWORD_POLICY_UPPERCASE",
      "Classic password must contain an uppercase letter",
      400,
    );
  if (policy.requirePasswordLowercase && !/[a-z]/u.test(password))
    throw new V2DomainError(
      "PASSWORD_POLICY_LOWERCASE",
      "Classic password must contain a lowercase letter",
      400,
    );
  if (policy.requirePasswordNumber && !/\p{N}/u.test(password))
    throw new V2DomainError(
      "PASSWORD_POLICY_NUMBER",
      "Classic password must contain a number",
      400,
    );
  if (policy.requirePasswordSymbol && !/[^\p{L}\p{N}\s]/u.test(password))
    throw new V2DomainError(
      "PASSWORD_POLICY_SYMBOL",
      "Classic password must contain a symbol",
      400,
    );
}

function validatePassphrase(
  policy: AppSettingsV2["security"],
  password: string,
): void {
  if (
    password.length < policy.passphraseMinimumLength ||
    password.length > policy.passphraseMaximumLength
  ) {
    throw new V2DomainError(
      "PASSPHRASE_POLICY_LENGTH",
      "Passphrase length is outside the configured policy",
      400,
      {
        minimum: policy.passphraseMinimumLength,
        maximum: policy.passphraseMaximumLength,
      },
    );
  }
  const separator = policy.passphraseSeparator.replace(
    /[.*+?^${}()|[\]\\]/gu,
    "\\$&",
  );
  const wordCount = password
    .split(new RegExp(`(?:\\s+|${separator})`, "u"))
    .filter(Boolean).length;
  if (
    wordCount < policy.passphraseMinimumWords ||
    wordCount > policy.passphraseMaximumWords
  ) {
    throw new V2DomainError(
      "PASSPHRASE_POLICY_WORDS",
      "Passphrase word count is outside the configured policy",
      400,
      {
        minimum: policy.passphraseMinimumWords,
        maximum: policy.passphraseMaximumWords,
      },
    );
  }
}

function validateAdminPermissions(
  role: UserV2["role"],
  permissions: AdminPermissionV2[],
): void {
  if (role !== "ADMIN" && permissions.length > 0) {
    throw new V2DomainError(
      "ADMIN_PERMISSIONS_ROLE_CONFLICT",
      "Delegated permissions can only be assigned to an administrator",
      400,
    );
  }
}

export function isAccountExpired(user: UserV2, now: Date): boolean {
  return Boolean(
    user.accountExpiresAt &&
    new Date(user.accountExpiresAt).getTime() <= now.getTime(),
  );
}

async function assertNotLastSuperadmin(
  context: V2Context,
  excludedId: string,
): Promise<void> {
  const others = (await context.repository.listRecords<UserV2>(RECORD.user))
    .map((record) => record.data)
    .filter(
      (user) =>
        user.id !== excludedId &&
        user.role === "SUPERADMIN" &&
        user.status === "ACTIVE",
    );
  if (others.length === 0) {
    throw new V2DomainError(
      "LAST_SUPERADMIN",
      "The last active super administrator cannot be removed",
      409,
    );
  }
}
