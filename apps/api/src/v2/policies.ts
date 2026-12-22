import type { CreateUploadV2Input, UserPreferencesV2 } from "@s3aled/contracts";
import {
  validatePolicyChoice,
  V2DomainError,
  type FileRequestV2,
  type GuestPassV2,
  type TransferV2,
  type UploadSessionV2,
  type UserV2,
} from "@s3aled/domain";
import { getAccountPolicies, getEffectiveContext, getLimits, getSettings, getUser, RECORD, type V2Context } from "./core.js";

export type FeatureFlag = keyof Awaited<ReturnType<typeof getSettings>>["featureFlags"];

export class FixedWindowRateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  enforce(key: string, limit: number, windowMs: number, now = Date.now()): void {
    const current = this.buckets.get(key);
    if (!current || current.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return;
    }
    if (current.count >= limit) throw new V2DomainError("RATE_LIMITED", "Too many requests", 429, { retryAfterMs: current.resetAt - now });
    current.count += 1;
    if (this.buckets.size > 20_000) {
      for (const [bucketKey, bucket] of this.buckets) if (bucket.resetAt <= now) this.buckets.delete(bucketKey);
    }
  }
}

/** Central feature kill-switch. Route and service layers both call it by design. */
export async function assertFeature(context: V2Context, feature: string, user?: UserV2): Promise<void> {
  const settings = await getSettings(context);
  const flags = settings.featureFlags as Record<string, boolean | undefined>;
  const userFlags = user ? ((await getAccountPolicies(context, user)).featureFlags as Record<string, boolean | undefined>) : flags;
  if (userFlags[feature] === false || flags[feature] === false) {
    throw new V2DomainError("FEATURE_DISABLED", `Feature ${feature} is disabled`, 403, { feature });
  }
}

export async function assertUserMutationAllowed(context: V2Context): Promise<void> {
  const settings = await getSettings(context);
  if (settings.operations.maintenanceMode) {
    throw new V2DomainError("MAINTENANCE_MODE", settings.operations.maintenanceMessage || "Maintenance in progress", 503);
  }
}

/** Validates metadata only; file bytes still go directly from browser to object storage. */
export async function validateUploadPolicy(
  context: V2Context,
  user: UserV2,
  input: CreateUploadV2Input,
): Promise<void> {
  await assertFeature(context, "uploadsEnabled", user);
  const ctx = await getEffectiveContext(context, user);
  if (input.fileName.length > ctx.uploadPolicy.maxFileNameLength) throw new V2DomainError("FILE_NAME_TOO_LONG", "File name exceeds policy", 400);
  if (input.relativePath && input.relativePath.replaceAll("\\", "/").split("/").length > ctx.uploadPolicy.maxRelativePathDepth) {
    throw new V2DomainError("FOLDER_DEPTH_EXCEEDED", "Folder depth exceeds policy", 400);
  }
  if (input.relativePath && !ctx.uploadPolicy.allowRelativePaths) {
    throw new V2DomainError("RELATIVE_PATH_FORBIDDEN", "Folder paths are disabled", 403);
  }
  const extension = fileExtension(input.fileName);
  if (ctx.uploadPolicy.fileFilterMode === "ALLOW" && ctx.uploadPolicy.allowedExtensions.length > 0 && !ctx.uploadPolicy.allowedExtensions.includes(extension)) {
    throw new V2DomainError("FILE_EXTENSION_NOT_ALLOWED", "File extension is not allowed", 415, { extension });
  }
  if (extension && ctx.uploadPolicy.blockedExtensions.includes(extension)) {
    throw new V2DomainError("FILE_EXTENSION_BLOCKED", "File extension is blocked", 415, { extension });
  }
  const mime = input.mimeType.toLowerCase();
  if (ctx.uploadPolicy.fileFilterMode === "ALLOW" && ctx.uploadPolicy.allowedMimeTypes.length > 0 && !ctx.uploadPolicy.allowedMimeTypes.some((pattern) => mimeMatches(mime, pattern))) {
    throw new V2DomainError("MIME_TYPE_NOT_ALLOWED", "MIME type is not allowed", 415, { mime });
  }
  if (ctx.uploadPolicy.blockedMimeTypes.some((pattern) => mimeMatches(mime, pattern))) {
    throw new V2DomainError("MIME_TYPE_BLOCKED", "MIME type is blocked", 415, { mime });
  }
  validatePolicyChoice(ctx.uploadPolicy.encryptionPolicy, input.encrypted, "GLOBAL_ENCRYPTION_POLICY", "Encryption");
  validatePolicyChoice(ctx.uploadPolicy.integrityPolicy, input.integrityMode !== "none", "GLOBAL_INTEGRITY_POLICY", "Integrity");
  if (ctx.uploadPolicy.requiredIntegrityMode && input.integrityMode !== ctx.uploadPolicy.requiredIntegrityMode) {
    throw new V2DomainError("INTEGRITY_MODE_REQUIRED", `Integrity mode ${ctx.uploadPolicy.requiredIntegrityMode} is required`, 400);
  }
  const active = await context.repository.listRecords<UploadSessionV2>(RECORD.upload, {
    ownerId: user.id,
    status: ["RESERVED", "UPLOADING", "VERIFYING", "FAILED"],
  });
  const maximum = ctx.maxActiveUploads;
  if (active.length >= maximum) throw new V2DomainError("ACTIVE_UPLOAD_LIMIT", "Concurrent upload limit reached", 429, { maximum });
}

export async function validateTransferPolicy(
  context: V2Context,
  user: UserV2,
  input: { maxDownloads: number | null },
): Promise<void> {
  await assertFeature(context, "transfersEnabled", user);
  const ctx = await getEffectiveContext(context, user);
  if (input.maxDownloads === null && (!ctx.sharingPolicy.allowUnlimitedDownloads || !ctx.canUseUnlimitedDownloads)) {
    throw new V2DomainError("UNLIMITED_DOWNLOADS_FORBIDDEN", "Unlimited downloads are disabled", 403);
  }
}

export async function assertTransferEditable(context: V2Context, transfer: TransferV2): Promise<void> {
  // Transfer is always editable after first download
}

export async function assertTokenRotationAllowed(
  context: V2Context,
  user: UserV2,
  resource: Pick<TransferV2, "downloadCount"> | GuestPassV2 | { downloadCount?: never },
  kind: "transfer" | "fileRequest",
): Promise<void> {
  const ctx = await getEffectiveContext(context, user);
  if (!ctx.canRotateShareTokens) throw new V2DomainError("TOKEN_ROTATION_FORBIDDEN", "Token rotation is disabled", 403);
}

export async function validateActivePublicLinkLimit(
  context: V2Context,
  user: UserV2,
  kind: "fileRequest" | "guestPass",
): Promise<void> {
  const ctx = await getEffectiveContext(context, user);
  const type = kind === "fileRequest" ? RECORD.fileRequest : RECORD.guestPass;
  const statuses = kind === "fileRequest" ? ["ACTIVE"] : ["AVAILABLE", "CLAIMED"];
  const active = await context.repository.listRecords(type, { ownerId: user.id, status: statuses });
  const maximum = kind === "fileRequest" ? ctx.maxActiveFileRequests : ctx.maxActiveGuestPasses;
  if (active.length >= maximum) throw new V2DomainError("ACTIVE_PUBLIC_LINK_LIMIT", "Active public link limit reached", 409, { kind, maximum });
}

type EffectiveContext = Awaited<ReturnType<typeof getEffectiveContext>>;

/** File check a public link applies: the account's rule wins, the link's own choice applies only where the account leaves room. */
function linkIntegrity(ctx: EffectiveContext, link: Pick<GuestPassV2, "integrityPolicy" | "requiredIntegrityMode">) {
  const integrityPolicy: GuestPassV2["integrityPolicy"] = ctx.uploadPolicy.integrityPolicy === "FORBIDDEN"
    ? "FORBIDDEN"
    : !ctx.canDisableIntegrity || ctx.uploadPolicy.integrityPolicy === "REQUIRED" ? "REQUIRED" : link.integrityPolicy;
  const mode = link.requiredIntegrityMode ?? null;
  const allowed = mode === "none" ? integrityPolicy !== "REQUIRED" : integrityPolicy !== "FORBIDDEN";
  return { integrityPolicy, requiredIntegrityMode: ctx.uploadPolicy.requiredIntegrityMode ?? (allowed ? mode : null) };
}

/** Encryption rule of a public link: the owner's CURRENT account comes first, then the link's own choice. */
function linkEncryption(ctx: Awaited<ReturnType<typeof getEffectiveContext>>, link: { encryptionPolicy: FileRequestV2["encryptionPolicy"] }, hasKey = true): FileRequestV2["encryptionPolicy"] {
  if (!ctx.canUseEncryption || ctx.uploadPolicy.encryptionPolicy === "FORBIDDEN") return "FORBIDDEN";
  if (ctx.uploadPolicy.encryptionPolicy === "REQUIRED" || link.encryptionPolicy === "REQUIRED") return "REQUIRED";
  return hasKey ? link.encryptionPolicy : "FORBIDDEN";
}

/** What a file request allows right now: its own settings, never beyond the owner's CURRENT account limits. */
export async function fileRequestLimits(context: V2Context, request: FileRequestV2, owner: UserV2) {
  const ctx = await getEffectiveContext(context, owner);
  const own = (limit: "SIZE" | "FILES", value: number, accountLimit: number) => request.followLimits?.includes(limit) ? accountLimit : Math.min(value, accountLimit);
  return {
    allowed: ctx.canCreateFileRequests,
    maxSubmissionBytes: own("SIZE", request.maxSubmissionBytes, ctx.maxTransferBytes),
    maxFileBytes: Math.min(ctx.maxFileSizeBytes, context.config.uploadMaxFileSizeBytes),
    maxFilesPerSubmission: own("FILES", request.maxFilesPerSubmission, ctx.maxFilesPerTransfer),
    /** Room left on the owner's space: a deposit larger than this would fail halfway. */
    availableBytes: Math.max(0, ctx.storageQuotaBytes - owner.storageUsedBytes - owner.storageReservedBytes),
    // The sender encrypts for the owner's public key: a free choice without that key is no choice.
    encryptionPolicy: linkEncryption(ctx, request, owner.ownerKeyVault !== undefined),
    ...linkIntegrity(ctx, request),
    zipAllowed: ctx.uploadPolicy.zipEnabled,
  };
}

/**
 * What a guest link allows right now: its own settings, never beyond the owner's CURRENT account limits.
 * Lowering (or raising, for a link that follows the account) the owner's limits applies to links already handed out.
 */
export async function guestPassLimits(context: V2Context, pass: GuestPassV2, owner: UserV2) {
  const ctx = await getEffectiveContext(context, owner);
  const follows = (limit: NonNullable<GuestPassV2["followLimits"]>[number]) =>
    pass.followLimits?.includes(limit) || Boolean(pass.followOwnerLimits && (limit === "SIZE" || limit === "FILES"));
  const own = (follow: boolean, value: number, accountLimit: number) => follow ? accountLimit : Math.min(value, accountLimit);
  const accountDownloads = ctx.canUseUnlimitedDownloads ? null : ctx.maxDownloadsPerTransfer;
  return {
    allowed: ctx.canCreateGuestPasses,
    maxUploadBytes: own(follows("SIZE"), pass.maxUploadBytes, ctx.maxTransferBytes),
    maxFileBytes: Math.min(ctx.maxFileSizeBytes, context.config.uploadMaxFileSizeBytes),
    maxFiles: own(follows("FILES"), pass.maxFiles, ctx.maxFilesPerTransfer),
    /** Room left on the owner's space: a send larger than this would fail halfway. */
    availableBytes: Math.max(0, ctx.storageQuotaBytes - owner.storageUsedBytes - owner.storageReservedBytes),
    expiryDays: own(follows("EXPIRY"), pass.transferExpiryDays, ctx.maxShareExpiryDays),
    maxDownloads: pass.transferMaxDownloads === null || (follows("DOWNLOADS") && (ctx.canUseUnlimitedDownloads || accountDownloads !== null))
      ? accountDownloads
      : ctx.maxDownloadsPerTransfer === null ? pass.transferMaxDownloads : Math.min(pass.transferMaxDownloads, ctx.maxDownloadsPerTransfer),
    encryptionPolicy: linkEncryption(ctx, pass),
    ...linkIntegrity(ctx, pass),
    zipAllowed: ctx.uploadPolicy.zipEnabled,
  };
}

/** A size the owner may see without learning the exact weight of a guest's send: rounded up to 10, 25, 50, 100, 250… */
export function anonymousSize(bytes: number): number {
  const mb = 1024 ** 2;
  for (let unit = 10 * mb; ; unit *= 10) {
    for (const factor of [1, 2.5, 5]) if (bytes <= unit * factor) return unit * factor;
  }
}

/** Rejects public links whose per-link rules could never satisfy global/account rules. */
export async function validateReceivingPolicy(
  context: V2Context,
  user: UserV2,
  input: { encryptionPolicy: "ALLOWED" | "FORBIDDEN" | "REQUIRED"; integrityPolicy: "ALLOWED" | "FORBIDDEN" | "REQUIRED" },
): Promise<void> {
  const ctx = await getEffectiveContext(context, user);
  if (
    (ctx.uploadPolicy.encryptionPolicy === "REQUIRED" && input.encryptionPolicy === "FORBIDDEN") ||
    (ctx.uploadPolicy.encryptionPolicy === "FORBIDDEN" && input.encryptionPolicy === "REQUIRED") ||
    (!ctx.canUseEncryption && input.encryptionPolicy !== "FORBIDDEN")
  ) throw new V2DomainError("RECEIVING_ENCRYPTION_CONFLICT", "Link encryption policy conflicts with application or account policy", 400);
  if (
    (ctx.uploadPolicy.integrityPolicy === "REQUIRED" && input.integrityPolicy === "FORBIDDEN") ||
    (ctx.uploadPolicy.integrityPolicy === "FORBIDDEN" && input.integrityPolicy === "REQUIRED") ||
    (!ctx.canDisableIntegrity && input.integrityPolicy === "FORBIDDEN")
  ) throw new V2DomainError("RECEIVING_INTEGRITY_CONFLICT", "Link integrity policy conflicts with application or account policy", 400);
}

export async function applyUserCustomizationPolicy(
  context: V2Context,
  user: UserV2,
  current: UserPreferencesV2,
  requested: UserPreferencesV2,
): Promise<UserPreferencesV2> {
  const ctx = await getEffectiveContext(context, user);
  if (!ctx.userCustomization.allowedLocales.includes(requested.locale)) throw new V2DomainError("LOCALE_FORBIDDEN", "Locale is not allowed", 400);
  if (!ctx.userCustomization.allowedThemes.includes(requested.theme)) throw new V2DomainError("THEME_FORBIDDEN", "Theme is not allowed", 400);
  if (!ctx.userCustomization.allowTimezoneChange && requested.timezone !== current.timezone) throw new V2DomainError("TIMEZONE_CHANGE_FORBIDDEN", "Timezone customization is disabled", 403);
  if ((!ctx.userCustomization.allowCompactTables || !ctx.interfacePolicy.allowUserTableDensityChoice) && requested.compactTables !== current.compactTables) throw new V2DomainError("TABLE_CUSTOMIZATION_FORBIDDEN", "Table customization is disabled", 403);
  if (!ctx.userCustomization.allowNotificationPreferences && (requested.notifyOnUpload !== current.notifyOnUpload || requested.notifyOnDownload !== current.notifyOnDownload)) {
    throw new V2DomainError("NOTIFICATION_CUSTOMIZATION_FORBIDDEN", "Notification customization is disabled", 403);
  }
  const settings = await getSettings(context);
  if (
    JSON.stringify(requested.transferDefaults) !==
    JSON.stringify(settings.defaultPreferences.transferDefaults)
  ) {
    throw new V2DomainError(
      "TRANSFER_DEFAULTS_FORBIDDEN",
      "Transfer defaults are managed by the application administrator",
      403,
    );
  }
  return {
    ...requested,
    // Ignore any client-supplied transfer defaults. They are configured only
    // by the application administrator and merely prefill the upload page.
    transferDefaults: settings.defaultPreferences.transferDefaults,
  };
}

function fileExtension(name: string): string {
  const base = name.replaceAll("\\", "/").split("/").at(-1)?.toLowerCase() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot) : "";
}

function mimeMatches(mime: string, pattern: string): boolean {
  if (pattern === "*/*") return true;
  const [patternType, patternSubtype] = pattern.split("/");
  const [type, subtype] = mime.split("/");
  return (patternType === "*" || patternType === type) && (patternSubtype === "*" || patternSubtype === subtype);
}
