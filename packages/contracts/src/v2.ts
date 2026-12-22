import { z } from "zod";
import { SETTINGS_DEFAULTS as S } from "./settings-defaults.js";

export const idSchema = z.string().min(8).max(128);
export const usernameSchema = z
  .string()
  .trim()
  .min(3)
  .max(64)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/, "Invalid username");
export const optionalEmailSchema = z
  .string()
  .trim()
  .email()
  .max(320)
  .optional();
export const passwordSchema = z.string().min(10).max(1024);
export const dateTimeSchema = z.string().datetime();
export const byteCountSchema = z.number().int().nonnegative().safe();
export const positiveByteCountSchema = z.number().int().positive().safe();
export const moneyMicrosSchema = z.number().int().safe();
export const relativePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .refine((value) => {
    if (
      /[\0\r\n]/.test(value) ||
      value.startsWith("/") ||
      /^[a-z]:/i.test(value)
    )
      return false;
    return value
      .replaceAll("\\", "/")
      .split("/")
      .every(
        (segment) => segment !== "" && segment !== "." && segment !== "..",
      );
  }, "Unsafe relative path");

export const roleSchema = z.enum(["SUPERADMIN", "ADMIN", "USER"]);
export const userStatusSchema = z.enum(["ACTIVE", "DISABLED", "DELETED"]);
export const integrityModeV2Schema = z.enum(["none", "sha256", "crc32c"]);
export const policyModeSchema = z.enum(["ALLOWED", "FORBIDDEN", "REQUIRED"]);
export type ProfileAutomationLogicV2 = "AND" | "OR";
export type ProfileAutomationOperatorV2 = "LT" | "LTE" | "EQ" | "GTE" | "GT";
export type ProfileAutomationCadenceV2 =
  "DAILY" | "WEEKLY" | "MONTHLY" | "QUARTERLY" | "SEMIANNUAL" | "ANNUAL";
export type ProfileAutomationMetricV2 =
  | "CREDIT_BALANCE_MICROS"
  | "CREDIT_RESERVED_MICROS"
  | "STORAGE_USED_BYTES"
  | "STORAGE_USAGE_PERCENT"
  /** Bytes reserved by uploads in progress. */
  | "STORAGE_RESERVED_BYTES"
  /** Number of the account's active share links. */
  | "ACTIVE_TRANSFERS";
export type ProfileAutomationEventV2 =
  | "USER_CREATED"
  | "UPLOAD_COMPLETED"
  | "TRANSFER_CREATED"
  | "TRANSFER_REVOKED"
  | "TRANSFER_EXPIRED"
  | "DOWNLOAD_COMPLETED"
  | "CREDIT_ADJUSTED"
  | "PASSWORD_CHANGED";
export type ProfileAutomationConditionV2 =
  | { id: string; type: "RECURRENCE"; cadence: ProfileAutomationCadenceV2 }
  | { id: string; type: "EVENT"; event: ProfileAutomationEventV2 }
  | {
      id: string;
      type: "METRIC";
      metric: ProfileAutomationMetricV2;
      operator: ProfileAutomationOperatorV2;
      value: number;
    };
/** §18 — actions d'automatisation avec nomenclature V2.
 *  GRANT_WALLET_FUNDS : ajoute des fonds au portefeuille.
 *  SET_BUDGET_LIMIT   : fixe ou met à jour un budget de période.
 *  RESET_PERIOD_COUNTERS : remet les compteurs de période à zéro.
 *  SEND_THRESHOLD_ALERT  : envoie une alerte sans écriture financière.
 *  SEND_EMAIL         : e-mail libre.
 */
export type ProfileAutomationActionV2 =
  | {
      id: string;
      type: "GRANT_WALLET_FUNDS";
      amountMode?: "FIXED" | "FORMULA";
      valueMicros: number;
      formula?: string;
    }
  | {
      id: string;
      type: "SET_BUDGET_LIMIT";
      amountMode?: "FIXED" | "FORMULA";
      valueMicros: number;
      formula?: string;
    }
  | {
      id: string;
      type: "RESET_PERIOD_COUNTERS";
    }
  | {
      id: string;
      type: "SEND_THRESHOLD_ALERT";
      subject: string;
      message: string;
    }
  | { id: string; type: "SEND_EMAIL"; subject: string; message: string };
export interface ProfileAutomationRuleV2 {
  id: string;
  label: string;
  enabled: boolean;
  logic: ProfileAutomationLogicV2;
  conditions: ProfileAutomationConditionV2[];
  actions: ProfileAutomationActionV2[];
  editorMode?: "SIMPLE" | "ADVANCED";
  /**
   * §18 — Identifiant du modèle V2 qui a généré cette règle.
   * Les anciens identifiants V1 (MONTHLY_CREDIT, REGULAR_GRANT, LOW_BALANCE,
   * STORAGE_ALERT) restent acceptés en lecture pour la rétrocompatibilité des
   * données persistées mais ne doivent plus être créés.
   */
  templateId?:
    | "WALLET_MONTHLY_RESET"
    | "WALLET_REGULAR_GRANT"
    | "WALLET_LOW_BALANCE"
    | "STORAGE_ALERT"
    // Legacy V1 — lecture seule, ne pas créer
    | "MONTHLY_CREDIT"
    | "REGULAR_GRANT"
    | "LOW_BALANCE";
}
export const adminPermissionSchema = z.enum([
  "DASHBOARD_VIEW",
  "AUDIT_VIEW",
  "NOTIFICATIONS_VIEW",
  "NOTIFICATIONS_PROCESS",
  "MAINTENANCE_RUN",
]);

const defaultTransferDefaults = {
  ...S.defaultPreferences.transferDefaults,
  integrityMode: integrityModeV2Schema.parse(S.defaultPreferences.transferDefaults.integrityMode),
};
const defaultPreferences = {
  ...S.defaultPreferences,
  theme: z.enum(["herbier", "brume", "peche", "lilas"]).parse(S.defaultPreferences.theme),
  transferDefaults: defaultTransferDefaults,
};
const defaultCreditCatalog = {
  ...S.creditCatalog,
  displayMode: z.enum(["TOKENS", "CURRENCY", "HIDDEN"]).parse(S.creditCatalog.displayMode),
};
const defaultInterfacePolicy = {
  ...S.interfacePolicy,
  defaultAuthenticatedPage: z
    .enum(["UPLOAD", "FILES", "TRANSFERS", "RECEIVE", "CREDITS", "ACCOUNT"])
    .parse(S.interfacePolicy.defaultAuthenticatedPage),
  navigation: z
    .array(
      z.object({
        id: z.enum(["UPLOAD", "TRANSFERS", "RECEIVE", "ACCOUNT"]),
        visible: z.boolean(),
      }),
    )
    .length(4)
    .parse(S.interfacePolicy.navigation),
};
const defaultCreditAutomation = S.creditAutomation;
const defaultBranding = {
  ...S.branding,
  defaultTheme: z.enum(["herbier", "brume", "peche", "lilas"]).parse(S.branding.defaultTheme),
  logoMode: z.enum(["DEFAULT", "UPLOAD", "URL"]).parse(S.branding.logoMode),
  faviconMode: z.enum(["DEFAULT", "LOGO", "UPLOAD", "URL"]).parse(S.branding.faviconMode),
};
const defaultPwa = {
  ...S.pwa,
  display: z.enum(["standalone", "minimal-ui", "fullscreen", "browser"]).parse(S.pwa.display),
  orientation: z.enum(["any", "portrait", "landscape"]).parse(S.pwa.orientation),
  iconSource: z.enum(["LOGO", "FAVICON", "UPLOAD", "URL"]).parse(S.pwa.iconSource),
};
const defaultSmtp = {
  ...S.smtp,
  transport: z.enum(["SMTP", "JMAP", "HTTP_API"]).parse(S.smtp.transport),
  tlsMode: z.enum(["IMPLICIT", "STARTTLS", "OPPORTUNISTIC"]).parse(S.smtp.tlsMode),
  authType: z.enum(["NONE", "PLAIN", "LOGIN", "OAUTH2"]).parse(S.smtp.authType),
};
const defaultSecurity = {
  ...S.security,
  passwordMode: z.enum(["PASSPHRASE", "CLASSIC", "BOTH"]).parse(S.security.passwordMode),
  passphraseDictionaries: z.array(z.enum(["FR", "EN", "CUSTOM"])).min(1).parse(S.security.passphraseDictionaries),
};
const defaultFileFilterMode = z.enum(["DISABLED", "ALLOW", "BLOCK"]).parse(S.uploadPolicy.fileFilterMode);

export const transferDefaultsSchema = z.object({
  expiryDays: z.number().int().min(1).max(3650).default(defaultTransferDefaults.expiryDays),
  maxDownloads: z.number().int().min(1).max(1_000_000).nullable().default(defaultTransferDefaults.maxDownloads),
  integrityMode: integrityModeV2Schema.default(defaultTransferDefaults.integrityMode),
  encryptionEnabled: z.boolean().default(defaultTransferDefaults.encryptionEnabled),
  zipSuggestionEnabled: z.boolean().default(defaultTransferDefaults.zipSuggestionEnabled),
});

export const limitsSchema = z.object({
  storageQuotaBytes: positiveByteCountSchema,
  maxFileSizeBytes: positiveByteCountSchema,
  maxTransferBytes: positiveByteCountSchema,
  maxFilesPerTransfer: z.number().int().min(1).max(100_000),
  maxActiveUploads: z.number().int().min(1).max(100_000),
  maxActiveTransfers: z.number().int().min(1).max(1_000_000),
  maxActiveFileRequests: z.number().int().min(0).max(1_000_000),
  maxActiveGuestPasses: z.number().int().min(0).max(1_000_000),
  maxShareExpiryDays: z.number().int().min(1).max(3650),
  maxDownloadsPerTransfer: z.number().int().min(1).max(1_000_000).nullable(),
  monthlyCreditLimitMicros: moneyMicrosSchema.nullable(),
  maxCreditHoldMicros: moneyMicrosSchema.nonnegative().nullable(),
  canCreateFileRequests: z.boolean(),
  canCreateGuestPasses: z.boolean(),
  canUseEncryption: z.boolean(),
  canDisableIntegrity: z.boolean(),
  canRequestLimitIncrease: z.boolean(),
  canUseUnlimitedDownloads: z.boolean(),
  canRotateShareTokens: z.boolean(),
  canChangePassword: z.boolean(),
});

export const bootstrapAdminSchema = z.object({
  /** Shown in the server console. */
  installCode: z.string().trim().min(1).max(64),
  username: usernameSchema,
  displayName: z.string().trim().min(1).max(120),
  email: optionalEmailSchema,
  password: passwordSchema,
});

/** E-mail domain, or "*" for every domain without a card of its own. */
export const mailDomainSchema = z.string().trim().toLowerCase().max(253).regex(/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/u, "Invalid domain");
const signupRuleSchema = z.enum(["AUTO", "APPROVAL", "INVITE", "REFUSED"]);
const signInRuleSchema = z.enum(["PASSWORD", "OIDC_OPTIONAL", "OIDC_REQUIRED"]);
/** What only the identity provider can say: such an exception is judged after the sign-in, so it cannot choose the sign-in. */
export const IDENTITY_CONDITIONS = ["GROUP", "CLAIM"] as const;
export const domainExceptionSchema = z.object({
  id: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(120),
  enabled: z.boolean(),
  match: z.enum(["ALL", "ANY"]),
  conditions: z.array(z.object({
    field: z.enum(["ADDRESS", "SUBDOMAIN", ...IDENTITY_CONDITIONS]),
    /** Name of the field received from the provider, for CLAIM. */
    claim: z.string().trim().min(1).max(200).optional(),
    not: z.boolean().optional(),
    values: z.array(z.string().trim().min(1).max(320)).min(1).max(200),
  }).refine((item) => item.field !== "CLAIM" || Boolean(item.claim), "A field name is required")).min(1).max(20),
  actions: z.object({
    signIn: signInRuleSchema.optional(),
    signup: signupRuleSchema.optional(),
    accountTypeId: z.string().trim().min(2).max(64).optional(),
    /** New accounts close after this many days. */
    expiresInDays: z.number().int().min(1).max(3650).optional(),
  }).refine((item) => Object.values(item).some((value) => value !== undefined), "An action is required"),
}).refine((item) => !item.actions.signIn || !item.conditions.some((condition) => (IDENTITY_CONDITIONS as readonly string[]).includes(condition.field)), "The sign-in is chosen before the groups are known");
export type DomainExceptionV2 = z.infer<typeof domainExceptionSchema>;
export const domainRuleSchema = z.object({
  signup: signupRuleSchema,
  accountTypeId: z.string().trim().min(2).max(64),
  profileSync: z.enum(["ALWAYS", "AT_CREATION"]),
  signIn: signInRuleSchema.default("PASSWORD"),
  connectorId: z.string().trim().min(2).max(40).optional(),
  exceptions: z.array(domainExceptionSchema).max(100).default([]),
});
export const domainTestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  /** To see what the groups change, as if the provider had sent them. */
  groups: z.array(z.string().trim().min(1).max(320)).max(200).optional(),
});
const claimNameSchema = z.string().trim().min(1).max(200);
export const oidcConnectorSchema = z.object({
  label: z.string().trim().min(1).max(60),
  preset: z.enum(["MICROSOFT", "GOOGLE", "OKTA", "KEYCLOAK", "OTHER"]),
  issuer: z.string().trim().url().max(2048),
  clientId: z.string().trim().min(1).max(512),
  clientSecret: z.string().trim().min(1).max(4096).optional(),
  scopes: z.string().trim().max(500).regex(/^[\x21\x23-\x5B\x5D-\x7E ]*$/u),
  enabled: z.boolean(),
  fields: z.object({ email: claimNameSchema, name: claimNameSchema, groups: claimNameSchema.optional() }),
  /** Readable names of groups the provider only gives as identifiers. */
  groupNames: z.record(z.string().max(320), z.string().trim().min(1).max(120)).default({}),
});
export type OidcConnectorInputV2 = z.infer<typeof oidcConnectorSchema>;
export type DomainRuleInputV2 = z.infer<typeof domainRuleSchema>;
const signupEmailSchema = z.string().trim().toLowerCase().email().max(320);
export const signupRequestSchema = z.object({ email: signupEmailSchema });
export const signupCompleteSchema = z.object({
  email: signupEmailSchema,
  code: z.string().trim().regex(/^\d{6}$/u),
  displayName: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(1024),
});

export const loginV2Schema = z.object({
  /** A username, or the e-mail address its owner has proven. */
  username: z.union([usernameSchema, z.string().trim().toLowerCase().email().max(320)]),
  password: z.string().min(1).max(1024),
  /** Second step: code of the app, or a recovery code. */
  code: z.string().trim().min(6).max(40).optional(),
});

export const changePasswordV2Schema = z.object({
  currentPassword: z.string().min(1).max(1024),
  newPassword: passwordSchema,
  reencryptedKeyVault: z.lazy(() => encryptedOwnerKeyVaultSchema).optional(),
});

export const requestPasswordResetV2Schema = z.object({
  username: usernameSchema,
});

export const consumePasswordResetV2Schema = z.object({
  token: z.string().min(32).max(512),
  newPassword: passwordSchema,
});

export const adminResetPasswordV2Schema = z.object({
  newPassword: passwordSchema,
  forceChange: z.boolean().optional(),
});

export const userPreferencesSchema = z.object({
  locale: z.string().min(2).max(16).default(defaultPreferences.locale),
  timezone: z.string().min(1).max(100).default(defaultPreferences.timezone),
  theme: z
    .enum(["herbier", "brume", "peche", "lilas"])
    .default(defaultPreferences.theme),
  compactTables: z.boolean().default(defaultPreferences.compactTables),
  transferDefaults: transferDefaultsSchema.default(() => ({ ...defaultTransferDefaults })),
  notifyOnUpload: z.boolean().default(defaultPreferences.notifyOnUpload),
  notifyOnDownload: z.boolean().default(defaultPreferences.notifyOnDownload),
});

export const updateProfileV2Schema = z.object({
  displayName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(320).nullable(),
});

export const createUserV2Schema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(1).max(120),
  email: optionalEmailSchema,
  role: roleSchema.default("USER"),
  password: passwordSchema.or(z.literal("")),
  sendWelcomeEmail: z.boolean().default(false),
  generatedSecretKind: z.enum(["CLASSIC", "PASSPHRASE"]).optional(),
  accountTypeId: z.string().trim().min(1).max(64).default("STANDARD"),
  limits: limitsSchema.partial().optional(),
  policyOverrides: z.lazy(() => accountProfilePoliciesPartialSchema).optional(),
  initialCreditMicros: moneyMicrosSchema.nonnegative().default(0),
  adminPermissions: z.array(adminPermissionSchema).max(20).optional(),
  accountExpiresAt: dateTimeSchema.nullable().default(null),
});

export const patchUserV2Schema = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    email: z.string().trim().email().max(320).nullable().optional(),
    role: roleSchema.optional(),
    status: z.enum(["ACTIVE", "DISABLED"]).optional(),
    accountTypeId: z.string().trim().min(1).max(64).optional(),
    limits: limitsSchema.partial().optional(),
    policyOverrides: z.lazy(() => accountProfilePoliciesPartialSchema).optional(),
    clearLimitOverrides: z.array(limitsSchema.keyof()).max(40).optional(),
    adminPermissions: z.array(adminPermissionSchema).max(20).optional(),
    accountExpiresAt: dateTimeSchema.nullable().optional(),
    forcePasswordChange: z.boolean().optional(),
    disabledReason: z.string().trim().max(500).nullable().optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required",
  );

export const creditCatalogSchema = z.object({
  enabled: z.boolean().default(defaultCreditCatalog.enabled),
  currency: z.string().trim().min(3).max(3).default(defaultCreditCatalog.currency),
  displayMode: z.enum(["TOKENS", "CURRENCY", "HIDDEN"]).default(defaultCreditCatalog.displayMode),
  tokenName: z.string().trim().min(1).max(32).default(defaultCreditCatalog.tokenName),
  tokenSymbol: z.string().trim().min(1).max(8).default(defaultCreditCatalog.tokenSymbol),
  microsPerToken: z.number().int().positive().safe().default(defaultCreditCatalog.microsPerToken),
  fixedTransferMicros: moneyMicrosSchema.nonnegative().default(defaultCreditCatalog.fixedTransferMicros),
  uploadGiBMicros: moneyMicrosSchema.nonnegative().default(defaultCreditCatalog.uploadGiBMicros),
  downloadGiBMicros: moneyMicrosSchema.nonnegative().default(defaultCreditCatalog.downloadGiBMicros),
  storageGiBMonthMicros: moneyMicrosSchema.nonnegative().default(defaultCreditCatalog.storageGiBMonthMicros),
  classAOperationsPerMillionMicros: moneyMicrosSchema.nonnegative().default(defaultCreditCatalog.classAOperationsPerMillionMicros),
  classBOperationsPerMillionMicros: moneyMicrosSchema.nonnegative().default(defaultCreditCatalog.classBOperationsPerMillionMicros),
  unlimitedDownloadEstimateCount: z
    .number()
    .int()
    .min(1)
    .max(1_000_000)
    .default(defaultCreditCatalog.unlimitedDownloadEstimateCount),
  publicLinkUnlimitedReserveCount: z
    .number()
    .int()
    .min(1)
    .max(100_000)
    .default(defaultCreditCatalog.publicLinkUnlimitedReserveCount),
  downloadDiscountTiers: z
    .array(
      z.object({
        minDownloads: z.number().int().min(1).max(1_000_000),
        discountBps: z.number().int().min(0).max(10_000),
      }),
    )
    .max(20)
    .default(() => structuredClone(defaultCreditCatalog.downloadDiscountTiers)),
  earlyDeletionRefundEnabled: z.boolean().default(defaultCreditCatalog.earlyDeletionRefundEnabled),
  earlyDeletionRefundRateBps: z
    .number()
    .int()
    .min(0)
    .max(10_000)
    .default(defaultCreditCatalog.earlyDeletionRefundRateBps),
  minimumRefundMicros: moneyMicrosSchema.nonnegative().default(defaultCreditCatalog.minimumRefundMicros),
  minimumChargeMicros: moneyMicrosSchema.nonnegative().default(defaultCreditCatalog.minimumChargeMicros),
});

export const creditAutomationSchema = z.object({
  allowLimitRequests: z.boolean().default(defaultCreditAutomation.allowLimitRequests),
  alertEnabled: z.boolean().default(defaultCreditAutomation.alertEnabled),
  alertThresholdsPercent: z
    .array(z.number().int().min(1).max(100))
    .max(10)
    .default(() => [...defaultCreditAutomation.alertThresholdsPercent]),
});

export const featureFlagsSchema = z.object({
  uploadsEnabled: z.boolean(),
  transfersEnabled: z.boolean(),
  publicDownloadsEnabled: z.boolean(),
  fileRequestsEnabled: z.boolean(),
  publicFileRequestSubmissionsEnabled: z.boolean(),
  guestPassesEnabled: z.boolean(),
  publicGuestPassClaimsEnabled: z.boolean(),
  passwordManagementEnabled: z.boolean(),
  // §21 — Feature flags du système financier V2.
  financialSystemV2Enforcement: z.boolean().default(false),
});

const extensionSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^\.[a-z0-9][a-z0-9._+-]{0,31}$/);
const mimePatternSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(255)
  .regex(/^[a-z0-9*.+-]+\/[a-z0-9*.+-]+$/);

export const uploadPolicySchema = z.object({
  fileFilterMode: z.enum(["DISABLED", "ALLOW", "BLOCK"]).default(defaultFileFilterMode),
  allowedExtensions: z.array(extensionSchema).max(500),
  blockedExtensions: z.array(extensionSchema).max(500),
  allowedMimeTypes: z.array(mimePatternSchema).max(500),
  blockedMimeTypes: z.array(mimePatternSchema).max(500),
  maxFileNameLength: z.number().int().min(16).max(1024),
  maxRelativePathDepth: z.number().int().min(1).max(256),
  allowRelativePaths: z.boolean(),
  requireCostEstimateForAccountUploads: z.boolean(),
  encryptionPolicy: policyModeSchema,
  integrityPolicy: policyModeSchema,
  requiredIntegrityMode: integrityModeV2Schema.nullable(),
  zipEnabled: z.boolean(),
  maxZipSourceFiles: z.number().int().min(1).max(100_000),
});

export const sharingPolicySchema = z.object({
  allowUnlimitedDownloads: z.boolean(),
  downloadSessionTtlMinutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60),
  /** Shape of new public links: five readable words, or a shorter code of letters and digits. */
  publicLinkFormat: z.enum(["WORDS", "CODE"]).default("WORDS"),
  /** Reserve a receiving link to chosen addresses, checked with a code sent by e-mail. */
  allowEmailVerification: z.boolean().default(true),
  /** Let the application e-mail a receiving link to its recipients. */
  allowLinkEmails: z.boolean().default(true),
});

export const userCustomizationSchema = z.object({
  allowedLocales: z.array(z.string().trim().min(2).max(16)).min(1).max(50),
  allowedThemes: z
    .array(
      z.enum(["herbier", "brume", "peche", "lilas"]),
    )
    .min(1)
    .max(4),
  allowTimezoneChange: z.boolean(),
  allowCompactTables: z.boolean(),
  allowNotificationPreferences: z.boolean(),
});

/** Presentation policy only. Security-sensitive access remains controlled by feature flags and effective capabilities. */
export const interfacePolicySchema = z.object({
  defaultAuthenticatedPage: z
    .enum(["UPLOAD", "FILES", "TRANSFERS", "RECEIVE", "CREDITS", "ACCOUNT"])
    .default(defaultInterfacePolicy.defaultAuthenticatedPage),
  navigation: z
    .array(
      z.object({
        id: z.enum(["UPLOAD", "TRANSFERS", "RECEIVE", "ACCOUNT"]),
        visible: z.boolean(),
      }),
    )
    .length(4)
    .default(() => structuredClone(defaultInterfacePolicy.navigation)),
  allowDragAndDrop: z.boolean().default(defaultInterfacePolicy.allowDragAndDrop),
  allowClipboardPaste: z.boolean().default(defaultInterfacePolicy.allowClipboardPaste),
  allowUserTableDensityChoice: z.boolean().default(defaultInterfacePolicy.allowUserTableDensityChoice),
});

/** Per-user policy exceptions. Every property is optional and is constrained again by the effective resolver. */
export const accountProfilePoliciesPartialSchema = z.object({
  featureFlags: featureFlagsSchema.partial().optional(),
  uploadPolicy: uploadPolicySchema.partial().optional(),
  sharingPolicy: sharingPolicySchema.partial().optional(),
  interfacePolicy: interfacePolicySchema.partial().optional(),
  userCustomization: userCustomizationSchema.partial().optional(),
  creditAutomation: creditAutomationSchema.partial().optional(),
});

export const operationsSettingsSchema = z.object({
  maintenanceMode: z.boolean(),
  maintenanceMessage: z.string().trim().max(500),
  maintenanceIntervalMinutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60),
  notificationBatchSize: z.number().int().min(1).max(1_000),
  auditRetentionDays: z.number().int().min(1).max(3650),
});

export const securitySettingsSchema = z.object({
  sessionTtlHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 365),
  idleSessionTtlMinutes: z
    .number()
    .int()
    .min(5)
    .max(60 * 24 * 365),
  maxActiveSessionsPerUser: z.number().int().min(1).max(100),
  sessionLimitMode: z.enum(["REJECT_NEW", "REVOKE_OLDEST"]),
  guestClaimTtlMinutes: z
    .number()
    .int()
    .min(5)
    .max(24 * 60),
  uploadSessionTtlHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 365),
  passwordResetTtlMinutes: z
    .number()
    .int()
    .min(5)
    .max(24 * 60),
  maxLoginAttempts: z.number().int().min(2).max(100),
  loginWindowMinutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60),
  maxConcurrentDownloadsPerTransfer: z.number().int().min(1).max(1_000),
  publicMutationLimitPerMinute: z.number().int().min(1).max(100_000),
  downloadStartLimitPerMinute: z.number().int().min(1).max(100_000),
  passwordResetLimitPerHour: z.number().int().min(1).max(10_000),
  passwordMode: z.enum(["PASSPHRASE", "CLASSIC", "BOTH"]).default(defaultSecurity.passwordMode),
  minAccountPasswordLength: z.number().int().min(10).max(256),
  maxAccountPasswordLength: z.number().int().min(10).max(1024),
  requirePasswordUppercase: z.boolean(),
  requirePasswordLowercase: z.boolean(),
  requirePasswordNumber: z.boolean(),
  requirePasswordSymbol: z.boolean(),
  forbidUsernameInPassword: z.boolean(),
  forcePasswordChangeForNewUsers: z.boolean(),
  forcePasswordChangeOnAdminReset: z.boolean(),
  passphraseMinimumLength: z.number().int().min(12).max(1024).default(defaultSecurity.passphraseMinimumLength),
  passphraseMaximumLength: z.number().int().min(12).max(4096).default(defaultSecurity.passphraseMaximumLength),
  passphraseMinimumWords: z.number().int().min(3).max(20).default(defaultSecurity.passphraseMinimumWords),
  passphraseMaximumWords: z.number().int().min(3).max(20).default(defaultSecurity.passphraseMaximumWords),
  passphraseDefaultWords: z.number().int().min(3).max(20).default(defaultSecurity.passphraseDefaultWords),
  passphraseDictionaries: z
    .array(z.enum(["FR", "EN", "CUSTOM"]))
    .min(1)
    .max(3)
    .default(() => [...defaultSecurity.passphraseDictionaries]),
  passphraseSeparator: z.string().min(1).max(4).default(defaultSecurity.passphraseSeparator),
  customPassphraseWords: z
    .array(
      z
        .string()
        .trim()
        .min(2)
        .max(40)
        .regex(/^\p{L}[\p{L}'’-]*$/u),
    )
    .max(5000)
    .default(() => [...defaultSecurity.customPassphraseWords]),
});

export const retentionSettingsSchema = z.object({
  orphanCleanupEnabled: z.boolean(),
  orphanScanIntervalMinutes: z.number().int().min(5).max(24 * 60),
  transferFullDetailRetentionDays: z.number().int().min(0).max(3650),
  transferCostHistoryRetentionDays: z.number().int().min(1).max(3650),
  receivedFilesGraceDays: z.number().int().min(0).max(365).default(7),
  closedLinkRetentionDays: z.number().int().min(0).max(3650).default(30),
  technicalRecordRetentionDays: z.number().int().min(1).max(3650).default(30),
});

export const estimateCostSchema = z.object({
  files: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(1024),
        sizeBytes: positiveByteCountSchema,
        mimeType: z.string().trim().min(1).max(255),
        relativePath: relativePathSchema.optional(),
      }),
    )
    .min(1)
    .max(100_000),
  expiryDays: z.number().int().min(1).max(3650),
  maxDownloads: z.number().int().min(1).max(1_000_000).nullable(),
  encrypted: z.boolean().default(false),
  zipBeforeUpload: z.boolean().default(false),
});

const publicLinkTokenValueSchema = z.string().min(5).max(512);

export const uploadSourceV2Schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ACCOUNT") }),
  z.object({
    kind: z.literal("FILE_REQUEST"),
    token: publicLinkTokenValueSchema,
    submissionId: idSchema,
    submissionToken: z.string().min(32).max(512),
  }),
  z.object({
    kind: z.literal("GUEST_PASS"),
    token: publicLinkTokenValueSchema,
    claimToken: z.string().min(32).max(512),
  }),
]);

export const createUploadV2Schema = z.object({
  fileName: z.string().trim().min(1).max(1024),
  relativePath: relativePathSchema.optional(),
  sizeBytes: positiveByteCountSchema,
  storedSizeBytes: positiveByteCountSchema.optional(),
  mimeType: z.string().trim().min(1).max(255),
  encrypted: z.boolean().default(false),
  integrityMode: integrityModeV2Schema.default("sha256"),
  source: uploadSourceV2Schema,
  costEstimateId: idSchema.optional(),
});

export const uploadPartBatchSchema = z.object({
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().min(1).max(10_000),
        sizeBytes: positiveByteCountSchema,
      }),
    )
    .min(1)
    .max(1000),
});

export const confirmUploadPartV2Schema = z.object({
  etag: z.string().trim().min(1).max(512),
  sizeBytes: positiveByteCountSchema,
  checksum: z.string().trim().min(1).max(512).optional(),
});

export const cryptoManifestV2Schema = z.object({
  manifestVersion: z.literal(1),
  algorithm: z.literal("AES-GCM"),
  chunkSizeBytes: positiveByteCountSchema,
  encryptedSizeBytes: positiveByteCountSchema,
  originalSizeBytes: positiveByteCountSchema,
  ivStrategy: z.literal("per-chunk-random"),
  chunks: z
    .array(
      z.object({
        index: z.number().int().nonnegative(),
        iv: z.string().min(1).max(512),
        plaintextSizeBytes: positiveByteCountSchema,
        ciphertextSizeBytes: positiveByteCountSchema,
      }),
    )
    .min(1)
    .max(100_000),
  // Absent for a guest's send: the owner of the link must not be able to open it.
  ownerWrappedCek: z.string().min(1).max(16_384).optional(),
  wrapAlgorithm: z.literal("RSA-OAEP-3072-SHA256"),
});

export const completeUploadV2Schema = z.object({
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().min(1).max(10_000),
        etag: z.string().min(1).max(512),
      }),
    )
    .optional(),
  integrity: z
    .object({
      sha256: z
        .string()
        .regex(/^[a-f0-9]{64}$/i)
        .optional(),
      crc32c: z
        .string()
        .regex(/^[a-f0-9]{8}$/i)
        .optional(),
    })
    .optional(),
  crypto: cryptoManifestV2Schema.optional(),
});

export const transferSecuritySchema = z.object({
  shareWrappedCek: z.string().min(1).optional(),
  wrapAlgorithm: z.string().min(1).max(64).optional(),
  wrappedFileKeys: z
    .array(
      z.object({
        fileId: idSchema,
        shareWrappedCek: z.string().min(1).max(16_384),
        wrapAlgorithm: z.literal("AES-KW"),
      }),
    )
    .max(100_000)
    .optional(),
  ownerWrappedShareSecret: z.string().min(1).max(16_384).optional(),
});

export const transferLinkEnvelopeSchema = z.object({
  ownerWrappedToken: z.string().min(1).max(16_384),
});

export const createTransferV2Schema = z.object({
  fileIds: z.array(idSchema).min(1).max(100_000),
  label: z.string().trim().max(255).optional(),
  expiresAt: dateTimeSchema,
  maxDownloads: z.number().int().min(1).max(1_000_000).nullable(),
  message: z.string().trim().max(4000).optional(),
  /** Tell the sender about downloads of this share. Absent: the account's own notification choice. */
  receipt: z.boolean().optional(),
  security: transferSecuritySchema.default({}),
  costEstimateId: idSchema.optional(),
  linkLocale: z.string().trim().min(2).max(16).default("fr"),
});

export const shareMailSchema = z.object({
  token: z.string().min(5).max(512),
  emails: z.array(z.string().trim().toLowerCase().email().max(320)).min(1).max(20),
  subject: z.string().trim().max(160).regex(/^[^\r\n]*$/u).optional(),
});
export const shareReceiptSchema = z.object({ enabled: z.boolean() });

export const patchTransferV2Schema = z
  .object({
    label: z.string().trim().max(255).optional(),
    expiresAt: dateTimeSchema.optional(),
    maxDownloads: z.number().int().min(1).max(1_000_000).nullable().optional(),
    message: z.string().trim().max(4000).nullable().optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required",
  );

export const createFileRequestV2Schema = z.object({
  label: z.string().trim().min(1).max(255),
  message: z.string().trim().max(4000).optional(),
  expiresAt: dateTimeSchema,
  maxSubmissionBytes: positiveByteCountSchema,
  maxFilesPerSubmission: z.number().int().min(1).max(100_000),
  maxSubmissions: z
    .number()
    .int()
    .min(1)
    .max(1_000_000)
    .nullable()
    .default(null),
  encryptionPolicy: policyModeSchema.default("ALLOWED"),
  integrityPolicy: policyModeSchema.default("REQUIRED"),
  requireSubmitterName: z.boolean().default(false),
  requireSubmitterEmail: z.boolean().default(false),
  followLimits: z.array(z.enum(["SIZE", "FILES"])).max(2).optional(),
  recipientEmails: z.array(z.string().trim().toLowerCase().email().max(320)).max(20).optional(),
  restrictToRecipients: z.boolean().optional(),
  emailRecipients: z.boolean().optional(),
  requiredIntegrityMode: integrityModeV2Schema.nullable().optional(),
  linkLocale: z.string().trim().min(2).max(16).default("fr"),
});

export const patchFileRequestV2Schema = createFileRequestV2Schema.partial();

export const createGuestPassV2Schema = z.object({
  label: z.string().trim().min(1).max(255),
  expiresAt: dateTimeSchema,
  maxUploadBytes: positiveByteCountSchema,
  maxFiles: z.number().int().min(1).max(100_000),
  encryptionPolicy: policyModeSchema.default("ALLOWED"),
  integrityPolicy: policyModeSchema.default("REQUIRED"),
  transferExpiryDays: z.number().int().min(1).max(3650),
  transferMaxDownloads: z.number().int().min(1).max(1_000_000).nullable(),
  allowRecipientEmail: z.boolean().default(true),
  followOwnerLimits: z.boolean().default(false),
  followLimits: z.array(z.enum(["SIZE", "FILES", "EXPIRY", "DOWNLOADS"])).max(4).optional(),
  recipientEmails: z.array(z.string().trim().toLowerCase().email().max(320)).max(20).optional(),
  restrictToRecipients: z.boolean().optional(),
  emailRecipients: z.boolean().optional(),
  requiredIntegrityMode: integrityModeV2Schema.nullable().optional(),
  maxSends: z.number().int().min(1).max(1_000).default(1),
  allowGuestExpiry: z.boolean().default(false),
  allowGuestDownloads: z.boolean().default(false),
  allowGuestMessage: z.boolean().default(true),
  /** How many addresses the guest may e-mail each of their shares to (0: none). */
  guestEmailLimit: z.number().int().min(0).max(20).default(0),
  /** Only on a link reserved to addresses: the receipt goes to the one the guest has proven. */
  allowGuestReceipt: z.boolean().default(false),
  linkLocale: z.string().trim().min(2).max(16).default("fr"),
});

export const requestLinkCodeSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
});
export const verifyLinkCodeSchema = requestLinkCodeSchema.extend({
  code: z.string().trim().regex(/^\d{6}$/),
});

export const rotatePublicLinkTokenSchema = z.object({
  linkLocale: z.string().trim().min(2).max(16).default("fr"),
});

export const limitIncreaseRequestSchema = z.object({
  kind: z.enum([
    "STORAGE_QUOTA",
    "MONTHLY_CREDITS",
    "CREDIT_BALANCE",
    "FILE_SIZE",
    "TRANSFER_SIZE",
  ]),
  requestedValue: z.number().int().positive().safe(),
  reason: z.string().trim().min(10).max(2_000),
});

export const reviewLimitIncreaseRequestSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  note: z.string().trim().max(2_000).optional(),
  grantedValue: z.number().int().positive().safe().optional(),
});

export const encryptedOwnerKeyVaultSchema = z.object({
  version: z.literal(1),
  publicKeySpki: z.string().min(100).max(16_384),
  encryptedPrivateKey: z.string().min(100).max(65_536),
  salt: z.string().min(16).max(512),
  iv: z.string().min(16).max(512),
  kdf: z.literal("PBKDF2-SHA256"),
  iterations: z.number().int().min(300_000).max(2_000_000),
  cipher: z.literal("AES-GCM"),
});

export const patchGuestPassV2Schema = createGuestPassV2Schema.partial();

export const claimGuestPassV2Schema = z.object({
  fileCount: z.number().int().min(1).max(100_000),
  totalSizeBytes: positiveByteCountSchema,
});

export const completeGuestPassV2Schema = z.object({
  fileIds: z.array(idSchema).min(1).max(100_000),
  recipientEmail: z.string().trim().email().max(320).optional(),
  message: z.string().trim().max(4000).optional(),
  expiryDays: z.number().int().min(1).max(3650).optional(),
  maxDownloads: z.number().int().min(1).max(1_000_000).nullable().optional(),
  receipt: z.boolean().optional(),
  security: transferSecuritySchema.default({}),
});

export const startFileRequestSubmissionV2Schema = z.object({
  submitterName: z.string().trim().min(1).max(120).optional(),
  submitterEmail: z.string().trim().email().max(320).optional(),
  fileCount: z.number().int().min(1).max(100_000),
  totalSizeBytes: positiveByteCountSchema,
});

export const completeFileRequestSubmissionV2Schema = z.object({
  fileIds: z.array(idSchema).min(1).max(100_000),
});

export const startDownloadV2Schema = z.object({
  fileId: idSchema.optional(),
  fileIds: z.array(idSchema).min(1).max(100_000).optional(),
  /** "native": one unencrypted file handed to the browser's download manager (no in-app integrity check). */
  delivery: z.enum(["stream", "native"]).optional(),
}).refine((value) => !(value.fileId && value.fileIds), "Choose either fileId or fileIds");

export const updateDownloadV2Schema = z.object({
  offsetBytes: byteCountSchema.optional(),
  completedRanges: z
    .array(z.object({ start: byteCountSchema, end: byteCountSchema }))
    .max(10_000)
    .optional(),
});

export const creditAdjustmentSchema = z.object({
  operation: z.enum(["ADD", "SUBTRACT", "SET"]).default("ADD"),
  amountMicros: moneyMicrosSchema,
  reason: z.string().trim().min(3).max(500),
  idempotencyKey: z.string().trim().min(8).max(128),
}).superRefine((value, ctx) => {
  if (value.operation !== "SET" && value.amountMicros === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["amountMicros"], message: "Amount cannot be zero" });
  }
});

export const brandingSettingsSchema = z.object({
  appName: z.string().trim().min(1).max(80).default(defaultBranding.appName),
  defaultTheme: z
    .enum(["herbier", "brume", "peche", "lilas"])
    .default(defaultBranding.defaultTheme),
  logoMode: z.enum(["DEFAULT", "UPLOAD", "URL"]).default(defaultBranding.logoMode),
  logoUrl: z.string().url().nullable().default(defaultBranding.logoUrl),
  faviconMode: z.enum(["DEFAULT", "LOGO", "UPLOAD", "URL"]).default(defaultBranding.faviconMode),
  faviconUrl: z.string().url().nullable().default(defaultBranding.faviconUrl),
});

export const pwaSettingsSchema = z.object({
  enabled: z.boolean().default(defaultPwa.enabled),
  appName: z.string().trim().min(1).max(80).default(defaultPwa.appName),
  shortName: z.string().trim().min(1).max(24).default(defaultPwa.shortName),
  description: z
    .string()
    .trim()
    .max(240)
    .default(defaultPwa.description),
  display: z
    .enum(["standalone", "minimal-ui", "fullscreen", "browser"])
    .default(defaultPwa.display),
  orientation: z.enum(["any", "portrait", "landscape"]).default(defaultPwa.orientation),
  backgroundColor: z.string().regex(/^#[0-9a-f]{6}$/iu).default(defaultPwa.backgroundColor),
  themeColor: z.string().regex(/^#[0-9a-f]{6}$/iu).default(defaultPwa.themeColor),
  iconSource: z.enum(["LOGO", "FAVICON", "UPLOAD", "URL"]).default(defaultPwa.iconSource),
  iconUrl: z.string().url().nullable().default(defaultPwa.iconUrl),
  installPromptEnabled: z.boolean().default(defaultPwa.installPromptEnabled),
  offlineShellEnabled: z.boolean().default(defaultPwa.offlineShellEnabled),
});

export const smtpSettingsSchema = z.object({
  enabled: z.boolean().default(defaultSmtp.enabled),
  providerId: z.string().trim().min(1).max(80).default(defaultSmtp.providerId),
  modeId: z.string().trim().min(1).max(80).default(defaultSmtp.modeId),
  transport: z.enum(["SMTP", "JMAP", "HTTP_API"]).default(defaultSmtp.transport),
  host: z.string().trim().max(255).default(defaultSmtp.host),
  port: z.number().int().min(1).max(65535).default(defaultSmtp.port),
  secure: z.boolean().default(defaultSmtp.secure),
  tlsMode: z
    .enum(["IMPLICIT", "STARTTLS", "OPPORTUNISTIC"])
    .default(defaultSmtp.tlsMode),
  requireTls: z.boolean().default(defaultSmtp.requireTls),
  rejectUnauthorized: z.boolean().default(defaultSmtp.rejectUnauthorized),
  allowPrivateNetwork: z.boolean().default(defaultSmtp.allowPrivateNetwork),
  authType: z.enum(["NONE", "PLAIN", "LOGIN", "OAUTH2"]).default(defaultSmtp.authType),
  username: z.string().max(255).default(defaultSmtp.username),
  passwordConfigured: z.boolean().default(defaultSmtp.passwordConfigured),
  oauthConfigured: z.boolean().default(defaultSmtp.oauthConfigured),
  customCaConfigured: z.boolean().default(defaultSmtp.customCaConfigured),
  clientCertificateConfigured: z.boolean().default(defaultSmtp.clientCertificateConfigured),
  fromName: z.string().trim().max(120).default(defaultSmtp.fromName),
  fromEmail: z.string().trim().email().or(z.literal("")).default(defaultSmtp.fromEmail),
  replyTo: z.string().trim().email().or(z.literal("")).default(defaultSmtp.replyTo),
  clientHostname: z.string().trim().max(255).default(defaultSmtp.clientHostname),
  pool: z.boolean().default(defaultSmtp.pool),
  maxConnections: z.number().int().min(1).max(20).default(defaultSmtp.maxConnections),
  maxMessagesPerConnection: z.number().int().min(1).max(10000).default(defaultSmtp.maxMessagesPerConnection),
  connectionTimeoutMs: z.number().int().min(1000).max(120000).default(defaultSmtp.connectionTimeoutMs),
});

export type LoginV2Input = z.infer<typeof loginV2Schema>;
export type CreateUserV2Input = z.infer<typeof createUserV2Schema>;
export type LimitsV2 = z.infer<typeof limitsSchema>;
export type CreditCatalogV2 = z.infer<typeof creditCatalogSchema>;
export type CreateUploadV2Input = z.infer<typeof createUploadV2Schema>;
export type CreateTransferV2Input = z.infer<typeof createTransferV2Schema>;
export type UserPreferencesV2 = z.infer<typeof userPreferencesSchema>;
export type UpdateProfileV2Input = z.infer<typeof updateProfileV2Schema>;
export type FeatureFlagsV2 = z.infer<typeof featureFlagsSchema>;
export type UploadPolicyV2 = z.infer<typeof uploadPolicySchema>;
export type SharingPolicyV2 = z.infer<typeof sharingPolicySchema>;
export type UserCustomizationV2 = z.infer<typeof userCustomizationSchema>;
export type InterfacePolicyV2 = z.infer<typeof interfacePolicySchema>;
export type AdminPermissionV2 = z.infer<typeof adminPermissionSchema>;
export type OperationsSettingsV2 = z.infer<typeof operationsSettingsSchema>;
export type BrandingSettingsV2 = z.infer<typeof brandingSettingsSchema>;
export type PwaSettingsV2 = z.infer<typeof pwaSettingsSchema>;
export type SmtpSettingsV2 = z.infer<typeof smtpSettingsSchema>;
export type SecuritySettingsV2 = z.infer<typeof securitySettingsSchema>;
export type RetentionSettingsV2 = z.infer<typeof retentionSettingsSchema>;
export type CreditAutomationV2 = z.infer<typeof creditAutomationSchema>;
export type AccountProfilePoliciesPartialV2 = z.infer<typeof accountProfilePoliciesPartialSchema>;

// ─── §5 — Politique financière des profils ────────────────────────────────────

/** Mode de financement du compte (§5.1). */
export type FundingMode =
  | "TRACK_ONLY"
  | "PREPAID"
  | "POSTPAID";

/** Mode d'application des limites financières (§5.2). */
export type EnforcementMode = "NONE" | "WARN" | "BLOCK";

// ─── §9.2 — Politique pour les liens sans limite de téléchargements ───────────

/**
 * Politique explicite pour les transferts sans nombre de téléchargements fixé.
 * Remplace `unlimitedDownloadEstimateCount` comme faux maximum.
 * - DISALLOW          : option indisponible pour ce profil.
 * - ROLLING_RESERVE   : provision glissante couvrant un stock configurable.
 * - SPEND_CAP         : illimité avec un plafond financier par partage.
 * - UNMETERED_BLOCKING_DISABLED : suivi continu, réservé aux profils non bloquants.
 */
export type UnlimitedUsagePolicy =
  | "DISALLOW"
  | "ROLLING_RESERVE"
  | "SPEND_CAP"
  | "UNMETERED_BLOCKING_DISABLED";

// ─── §5.5 — Structure persistée du profil financier ──────────────────────────

/**
 * Politique financière d'un type de compte (§5.5).
 * Stockée dans `AccountTypeV2.financialProfile`.
 * Les champs optionnels héritent de la politique globale ou du shim Phase 1 si absents.
 */
export interface FinancialProfileV2 {
  fundingMode: FundingMode;
  enforcementMode: EnforcementMode;
  /**
   * Politique d'usage illimité (§9.2).
   * Détermine le comportement lorsque maxDownloads est null.
   */
  unlimitedUsagePolicy: UnlimitedUsagePolicy;
  /**
   * Visibilité du coût fournisseur (§5.5).
   * - HIDDEN      : jamais visible, même pour les admins.
   * - ADMIN_ONLY  : visible en mode admin uniquement.
   * - VISIBLE     : exposé aux membres du profil (si showProviderCost est activé).
   */
  providerCostVisibility: "HIDDEN" | "ADMIN_ONLY" | "VISIBLE";
}

/** Schéma Zod de FinancialProfileV2 (pour validation des saisies admin). */
export const financialProfileV2Schema = z.object({
  fundingMode: z.enum(["TRACK_ONLY", "PREPAID", "POSTPAID"]),
  enforcementMode: z.enum(["NONE", "WARN", "BLOCK"]),
  unlimitedUsagePolicy: z.enum([
    "DISALLOW",
    "ROLLING_RESERVE",
    "SPEND_CAP",
    "UNMETERED_BLOCKING_DISABLED",
  ]),
  providerCostVisibility: z.enum(["HIDDEN", "ADMIN_ONLY", "VISIBLE"]).default("HIDDEN"),
});

/** Schéma Zod pour la mise à jour partielle du profil financier d'un type de compte. */
export const patchFinancialProfileV2Schema = financialProfileV2Schema.partial();
