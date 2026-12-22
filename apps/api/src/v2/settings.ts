import { LANGUAGES } from "@s3aled/contracts";
import { V2DomainError, type AppSettingsV2 } from "@s3aled/domain";
import { getSettings, writeAudit, type V2Context } from "./core.js";
import { applyEnvironment, withoutEnvironment } from "./environment.js";

/** Applies a complete settings section atomically after cross-section checks. */
export async function updateAppSettings(
  context: V2Context,
  patch: Partial<AppSettingsV2>,
  actorId: string,
): Promise<AppSettingsV2> {
  const current = await getSettings(context);
  const merged: AppSettingsV2 = { ...current, ...patch, schemaVersion: 7, updatedAt: context.now().toISOString() };
  const updated: AppSettingsV2 = {
    ...merged,
    defaultPreferences: {
      ...merged.defaultPreferences,
      theme: merged.branding.defaultTheme,
      compactTables: false,
    },
    userCustomization: {
      ...merged.userCustomization,
      allowedLocales: LANGUAGES.map(({ code }) => code),
      allowedThemes: Array.from(
        new Set([
          ...merged.userCustomization.allowedThemes,
          merged.branding.defaultTheme,
        ]),
      ),
      allowCompactTables: false,
    },
    featureFlags: merged.featureFlags,
    sharingPolicy: merged.sharingPolicy,
    creditCatalog: merged.creditCatalog,
    retention: merged.retention,
  };
  validateSettingsConsistency(updated);
  await context.repository.putSetting("app", await withoutEnvironment(context, updated, await context.repository.getSetting<AppSettingsV2>("app")));
  await writeAudit(context, actorId, "settings.update", "settings", "app", {
    sections: Object.keys(patch),
    changed: changedPaths(current, updated).slice(0, 50),
  });
  return applyEnvironment(context, updated);
}

/** Paths of the settings whose value changed. Names only: a value may be private. */
function changedPaths(before: unknown, after: unknown, path = ""): string[] {
  const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
  if (isObject(before) && isObject(after))
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) => changedPaths(before[key], after[key], path ? `${path}.${key}` : key));
  return JSON.stringify(before) === JSON.stringify(after) || path === "updatedAt" ? [] : [path];
}

export function validateSettingsConsistency(settings: AppSettingsV2): void {
  if (settings.branding.logoMode === "URL" && !settings.branding.logoUrl) {
    throw new V2DomainError("BRANDING_LOGO_URL_REQUIRED", "URL logo mode requires a logo URL", 400);
  }
  if (settings.branding.faviconMode === "URL" && !settings.branding.faviconUrl) {
    throw new V2DomainError("BRANDING_FAVICON_URL_REQUIRED", "URL favicon mode requires a favicon URL", 400);
  }
  if (settings.uploadPolicy.requiredIntegrityMode === "none") {
    throw new V2DomainError("INTEGRITY_POLICY_CONFLICT", "The required integrity mode cannot be none", 400);
  }
  const extensionOverlap = overlap(settings.uploadPolicy.allowedExtensions, settings.uploadPolicy.blockedExtensions);
  const mimeOverlap = overlap(settings.uploadPolicy.allowedMimeTypes, settings.uploadPolicy.blockedMimeTypes);
  if (extensionOverlap.length > 0 || mimeOverlap.length > 0) {
    throw new V2DomainError("UPLOAD_POLICY_CONFLICT", "The same file type cannot be both allowed and blocked", 400, {
      extensions: extensionOverlap,
      mimeTypes: mimeOverlap,
    });
  }
  if (settings.uploadPolicy.integrityPolicy === "FORBIDDEN" && settings.uploadPolicy.requiredIntegrityMode) {
    throw new V2DomainError("INTEGRITY_POLICY_CONFLICT", "A forbidden integrity policy cannot require a checksum", 400);
  }
  if (settings.security.minAccountPasswordLength > settings.security.maxAccountPasswordLength) {
    throw new V2DomainError("ACCOUNT_PASSWORD_POLICY_CONFLICT", "Minimum account password length exceeds maximum", 400);
  }
  if (settings.security.passphraseMinimumLength > settings.security.passphraseMaximumLength) {
    throw new V2DomainError("PASSPHRASE_LENGTH_POLICY_CONFLICT", "Minimum passphrase length exceeds maximum", 400);
  }
  if (settings.security.passphraseMinimumWords > settings.security.passphraseMaximumWords || settings.security.passphraseDefaultWords < settings.security.passphraseMinimumWords || settings.security.passphraseDefaultWords > settings.security.passphraseMaximumWords) {
    throw new V2DomainError("PASSPHRASE_POLICY_CONFLICT", "Passphrase word counts are inconsistent", 400);
  }
  if (settings.security.passphraseDictionaries.includes("CUSTOM") && settings.security.customPassphraseWords.length < 20) {
    throw new V2DomainError("PASSPHRASE_DICTIONARY_TOO_SMALL", "A custom passphrase dictionary requires at least 20 words", 400);
  }
  if (settings.security.idleSessionTtlMinutes > settings.security.sessionTtlHours * 60) {
    throw new V2DomainError("SESSION_POLICY_CONFLICT", "Idle session TTL cannot exceed absolute session TTL", 400);
  }
  if (!settings.userCustomization.allowedLocales.includes(settings.defaultPreferences.locale)) {
    throw new V2DomainError("DEFAULT_LOCALE_FORBIDDEN", "Default locale is not in the allowed locale list", 400);
  }
  if (!settings.userCustomization.allowedThemes.includes(settings.defaultPreferences.theme)) {
    throw new V2DomainError("DEFAULT_THEME_FORBIDDEN", "Default theme is not in the allowed theme list", 400);
  }
  const defaults = settings.defaultPreferences.transferDefaults;
  const limits = settings.defaultTransferLimits;
  if (defaults.expiryDays > limits.maxShareExpiryDays) throw new V2DomainError("DEFAULT_EXPIRY_EXCEEDED", "Default expiry exceeds default account policy", 400);
  if (defaults.maxDownloads === null && !limits.canUseUnlimitedDownloads) throw new V2DomainError("DEFAULT_UNLIMITED_FORBIDDEN", "Unlimited default downloads are disabled", 400);
  if (defaults.maxDownloads !== null && limits.maxDownloadsPerTransfer !== null && defaults.maxDownloads > limits.maxDownloadsPerTransfer) {
    throw new V2DomainError("DEFAULT_DOWNLOAD_LIMIT_EXCEEDED", "Default downloads exceed default account policy", 400);
  }
  if (defaults.encryptionEnabled && (!limits.canUseEncryption || settings.uploadPolicy.encryptionPolicy === "FORBIDDEN")) {
    throw new V2DomainError("DEFAULT_ENCRYPTION_FORBIDDEN", "Default encryption conflicts with application policy", 400);
  }
  if (defaults.integrityMode === "none" && (settings.uploadPolicy.integrityPolicy === "REQUIRED" || !limits.canDisableIntegrity)) {
    throw new V2DomainError("DEFAULT_INTEGRITY_REQUIRED", "Default integrity conflicts with application policy", 400);
  }
  if (defaults.zipSuggestionEnabled && !settings.uploadPolicy.zipEnabled) {
    throw new V2DomainError("DEFAULT_ZIP_FORBIDDEN", "ZIP suggestion is enabled while ZIP is disabled", 400);
  }
  assertStrictlyIncreasing(settings.creditCatalog.downloadDiscountTiers.map((tier) => tier.minDownloads), "CREDIT_DISCOUNT_TIERS");
  assertStrictlyIncreasing(settings.creditAutomation.alertThresholdsPercent, "CREDIT_ALERT_THRESHOLDS");
  if (settings.smtp.enabled && (!settings.smtp.host || !settings.smtp.fromEmail)) {
    throw new V2DomainError("SMTP_CONFIGURATION_INCOMPLETE", "Enabled SMTP requires a host and sender address", 400);
  }
  if (settings.smtp.enabled && settings.smtp.transport === "HTTP_API") {
    throw new V2DomainError("EMAIL_TRANSPORT_NOT_IMPLEMENTED", "The selected HTTPS provider connector is not implemented", 400);
  }
  if (settings.smtp.enabled && settings.smtp.authType !== "NONE" && !settings.smtp.username) {
    throw new V2DomainError("SMTP_USERNAME_REQUIRED", "Authenticated SMTP requires a username", 400);
  }
  if (settings.smtp.enabled && ["PLAIN", "LOGIN"].includes(settings.smtp.authType) && !settings.smtp.passwordConfigured) {
    throw new V2DomainError("SMTP_SECRET_REQUIRED", "Authenticated SMTP requires a configured secret", 400);
  }
  if (settings.smtp.enabled && settings.smtp.authType === "OAUTH2" && !settings.smtp.oauthConfigured) {
    throw new V2DomainError("SMTP_OAUTH_REQUIRED", "SMTP OAuth2 requires configured OAuth credentials", 400);
  }
  if (settings.smtp.enabled && settings.smtp.transport === "SMTP" && settings.smtp.tlsMode === "OPPORTUNISTIC" && settings.smtp.requireTls) {
    throw new V2DomainError("SMTP_TLS_POLICY_CONFLICT", "Opportunistic TLS cannot also be required", 400);
  }
}

function overlap(left: string[], right: string[]): string[] {
  const blocked = new Set(right.map((value) => value.toLowerCase()));
  return left.filter((value) => blocked.has(value.toLowerCase()));
}

function assertStrictlyIncreasing(values: number[], code: string): void {
  if (values.some((value, index) => index > 0 && value <= values[index - 1]!)) {
    throw new V2DomainError(code, "Values must be unique and strictly increasing", 400);
  }
}
