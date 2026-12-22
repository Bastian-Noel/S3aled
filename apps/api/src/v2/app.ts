/**
 * @fileoverview Application API v2 Server Entry Point (Fastify).
 * 
 * Ce fichier configure et instancie le serveur HTTP Fastify pour l'API v2 de S3aled.
 * Il réunit et sécurise l'ensemble des routes API REST pour :
 * - L'authentification, la gestion des sessions et de la sécurité (CSRF, Mdp).
 * - L'administration système, la gestion des utilisateurs, des limites et des crédits.
 * - Le transfert de fichiers chiffrés, les demandes de fichiers et les accès invités.
 * - La télémétrie, le journal d'audit et les automatisations d'arrière-plan.
 * 
 * @module @s3aled/api/v2/app
 */

import { currentLanguage, inLanguage, later, requestLanguage, t } from "./language.js";
import { emailShare, guestShare, ownShare, setReceipt } from "./share-mail.js";
import { confirmLink, connectorsOverview, deleteConnector, discover, findAccountToLink, finishFlow, FLOW_SECONDS, getConnector, listConnectors, openFlow, saveConnector, sealFlow, signInWithIdentity, startFlow, type ExternalIdentityV2 } from "./oidc.js";
import { assertSecondStep, confirmTwoFactor, disableTwoFactor, startTwoFactor } from "./two-factor.js";
import { assertOwnEmailChange, assertPasswordSignIn, completeSignup, createDomain, decideForAddress, decideSignup, deleteDomain, followDomain, listDomainRules, listDomains, listSignups, requestSignup, saveDomain, setRescueAccount, signupOpen, verifyDomain } from "./domains.js";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { createHash, randomInt, randomUUID } from "node:crypto";
import path from "node:path";
import cors from "@fastify/cors";
import { z, ZodError } from "zod";
import type { ServerConfig } from "@s3aled/config";
import {
  brandingSettingsSchema,
  pwaSettingsSchema,
  adminResetPasswordV2Schema,
  bootstrapAdminSchema,
  changePasswordV2Schema,
  consumePasswordResetV2Schema,
  claimGuestPassV2Schema,
  completeFileRequestSubmissionV2Schema,
  completeGuestPassV2Schema,
  completeUploadV2Schema,
  createFileRequestV2Schema,
  createGuestPassV2Schema,
  createTransferV2Schema,
  transferLinkEnvelopeSchema,
  createUploadV2Schema,
  createUserV2Schema,
  creditAdjustmentSchema,
  creditAutomationSchema,
  creditCatalogSchema,
  estimateCostSchema,
  domainTestSchema,
  oidcConnectorSchema,
  encryptedOwnerKeyVaultSchema,
  financialProfileV2Schema,
  limitsSchema,
  limitIncreaseRequestSchema,
  loginV2Schema,
  domainRuleSchema,
  mailDomainSchema,
  signupCompleteSchema,
  signupRequestSchema,
  shareMailSchema,
  shareReceiptSchema,
  patchFileRequestV2Schema,
  patchFinancialProfileV2Schema,
  patchGuestPassV2Schema,
  patchTransferV2Schema,
  rotatePublicLinkTokenSchema,
  patchUserV2Schema,
  reviewLimitIncreaseRequestSchema,
  requestPasswordResetV2Schema,
  smtpSettingsSchema,
  startDownloadV2Schema,
  startFileRequestSubmissionV2Schema,
  updateDownloadV2Schema,
  uploadPartBatchSchema,
  confirmUploadPartV2Schema,
  userPreferencesSchema,
  updateProfileV2Schema,
  featureFlagsSchema,
  interfacePolicySchema,
  operationsSettingsSchema,
  requestLinkCodeSchema,
  verifyLinkCodeSchema,
  retentionSettingsSchema,
  securitySettingsSchema,
  sharingPolicySchema,
  uploadPolicySchema,
  userCustomizationSchema,
  ADMIN_PARAMETER_CATALOG,
  PROFILE_PARAMETER_CATALOG,
  USER_PARAMETER_CATALOG,
  type AdminPermissionV2,
} from "@s3aled/contracts";
import {
  InMemoryV2Repository,
  PostgresV2Repository,
  SqliteV2Repository,
  type V2Repository,
} from "@s3aled/db";
import {
  applyLimitCeilings,
  V2DomainError,
  type AccountTypeV2,
  type AppSettingsV2,
  type AuditEventV2,
  type CreditLedgerEntryV2,
  type CreditHoldV2,
  type CostEstimateV2,
  type DownloadSessionV2,
  type FileRequestSubmissionV2,
  type FileRequestV2,
  type GuestPassV2,
  type ObjectMetadata,
  type ObjectStoragePort,
  type PresignedUrl,
  type StoredFileV2,
  type StoredObject,
  type TransferV2,
  type UploadSessionV2,
  type UserV2,
} from "@s3aled/domain";
import { S3ObjectStorage } from "@s3aled/storage";
import { DEFAULT_BRANDING_ASSETS } from "./defaults.js";
import { startInLanguage } from "./first-language.js";
import {
  encryptServerSecret,
  decryptServerSecret,
  expiredSessionCookie,
  hashClientAddress,
  hashOpaqueToken,
  verifyOpaqueToken,
  parseCookieHeader,
  sessionCookie,
} from "@s3aled/auth";
import {
  adjustCredits,
  adminResetPassword,
  authenticatePassword,
  authenticateSession,
  bootstrapAdmin,
  SETUP_PENDING_KEY,
  createEstimate,
  createSession,
  createUser,
  configureDevelopmentAccounts,
  consumePasswordReset,
  getPublicUser,
  getCreditUsageSnapshot,
  getEffectiveContext,
  getDevelopmentAccess,
  getLimits,
  getSettings,
  getUser,
  initializeV2,
  isBootstrapRequired,
  patchUser,
  publicCreditCatalog,
  roundDisplayCreditMicros,
  requestPasswordReset,
  RECORD,
  revokeSession,
  rotateSessionCsrf,
  softDeleteUser,
  updatePassword,
  updatePreferences,
  updateProfile,
  updateOwnerKeyRecovery,
  updateOwnerKeyVault,
  RESCUE_ACCOUNT_KEY,
  verifyCsrf,
  writeAudit,
  type AuthenticatedV2,
  type V2Context,
} from "./core.js";
import { getApplicableParameters } from "./parameter-resolver.js";
import {
  EMAIL_SECRET_KEY,
  SMTP_SECRET_KEY,
  storedEmailSecrets,
  emailSecretState,
  invalidateSmtpTransport,
  sendSmtpMessage,
  sendSmtpTestMessage,
  testSmtpConnection,
} from "./smtp-connector.js";
import {
  publicEmailProviderCatalog,
  type EmailProviderDefinition,
} from "./email-provider-catalog.js";
import {
  getEmailTemplate,
  initializeEmailTemplates,
  listEmailTemplates,
  previewEmailTemplateDraft,
  renderEmailTemplate,
  restoreEmailTemplate,
  saveEmailTemplate,
} from "./email-templates.js";
import {
  abortUpload,
  completeUpload,
  confirmUploadPart,
  createUpload,
  createUploadPartUrls,
  deleteFile,
  getUpload,
  heartbeatUpload,
  publicUpload,
} from "./uploads.js";
import {
  attachmentDisposition,
  claimGuestPass,
  reservedLinkByToken,
  completeDownload,
  completeFileRequestSubmission,
  completeGuestPass,
  releaseFileRequestSubmission,
  releaseGuestClaim,
  createFileRequest,
  createGuestPass,
  createTransfer,
  failDownload,
  refreshDownloadUrls,
  patchFileRequest,
  patchGuestPass,
  patchTransfer,
  publicFileRequest,
  publicGuestPass,
  publicTransfer,
  revokeTransfer,
  rotateFileRequestToken,
  rotateTransferToken,
  setTransferLinkEnvelope,
  startDownload,
  startFileRequestSubmission,
  updateDownload,
} from "./sharing.js";
import { processNotificationQueue, SECRET_PAYLOAD_KEY, mailReady } from "./notifications.js";
import { requestLinkCode, verifyLinkCode } from "./link-access.js";
import { registerCareRoutes } from "./care-routes.js";
import { registerConfigFileRoutes } from "./config-file.js";
import { mailFromEnvironment } from "./environment.js";
import { registerOverseeRoutes } from "./oversee-routes.js";
import { legalLinks } from "./legal.js";
import { AUDIT_CATEGORIES, readAudit } from "./audit-view.js";
import { filesDeleteAt, fileRequestRemovedAt, guestPassRemovedAt, removeReceivedFiles } from "./retention.js";
import { runMaintenance, runOrphanCleanup } from "./maintenance.js";
import { alertFromAudit, raiseAlert } from "./admin-alerts.js";
import { backupOverview, configureBackups, runBackup } from "./backups.js";
import { registerWebFiles } from "./web-files.js";
import { prepareInstallCode, printInstallCode } from "./install-code.js";
import { automationOverview, retryAutomationRule, simulateAutomationRule } from "./profile-automations.js";
import { LocalObjectStorage, registerLocalStorageRoutes } from "./local-storage.js";
import {
  MAIN_STORAGE_ID,
  chooseStorage,
  connectedStorages,
  isDirectStorage,
  primaryStorage,
  STORAGE_CONNECTORS_KEY,
  STORAGE_ROUTING_KEY,
  readStorageConnectors,
  readStorageRouting,
  storageReferenceCount,
  storageFor,
  storageSecretKey,
  storageUsage,
  type StorageConnectorV2,
  type StorageRoutingV2,
} from "./storage-registry.js";
import { startBackgroundJobs } from "./background.js";
import { updateAppSettings } from "./settings.js";
import { buildAdminDashboard } from "./dashboard.js";
import {
  buildEffectiveInterfaceConfig,
  publicPasswordPolicy,
} from "./interface-config.js";
import {
  anonymousSize,
  applyUserCustomizationPolicy,
  assertFeature,
  assertUserMutationAllowed,
  FixedWindowRateLimiter,
} from "./policies.js";
import {
  cancelLimitIncreaseRequest,
  createLimitIncreaseRequest,
  reviewLimitIncreaseRequest,
} from "./credits.js";

/**
 * Configuration options for initializing the API v2 Fastify server.
 */
export interface BuildV2AppOptions {
  /** Server configuration settings (environment, ports, secrets, CORS origins). */
  config: ServerConfig;
  /** Repository interface abstraction (SQLite, PostgreSQL, or In-Memory). */
  repository?: V2Repository;
  /** Object storage port implementation (S3, MinIO, or Local file system). */
  storage?: ObjectStoragePort;
  /** Additional storages by id (tests). When omitted they are built from the stored connectors. */
  storages?: Map<string, ObjectStoragePort>;
  /** Custom date provider for deterministic testing (defaults to system time). */
  now?: () => Date;
  resolveTxt?: V2Context["resolveTxt"];
  /** Receives the code required to create the first account (defaults to printing it in the console). */
  onInstallCode?: (code: string) => void;
  /** Enables or disables background automated jobs (orphan cleanup, notifications). */
  backgroundJobs?: boolean;
}

const idParams = z.object({ id: z.string().min(8).max(128) });
const accountTypeParams = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Z0-9_-]+$/),
});
const domainParams = z.object({ id: z.union([z.literal("*"), mailDomainSchema]) });
const tokenParams = z.object({ token: z.string().min(5).max(512) });
const uploadPartParams = z.object({
  id: z.string().min(8).max(128),
  partNumber: z.coerce.number().int().min(1).max(10_000),
});
const publicSubmissionParams = z.object({
  token: z.string().min(32).max(512),
  id: z.string().min(8).max(128),
});
const publicDownloadParams = z.object({
  token: z.string().min(32).max(512),
  id: z.string().min(8).max(128),
});
const paginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().nonnegative().default(0),
});
const auditQuery = paginationQuery.extend({
  query: z.string().trim().max(200).optional(),
  action: z.string().trim().max(120).optional(),
  targetType: z.string().trim().max(120).optional(),
  actorUserId: z.string().trim().max(128).optional(),
  category: z.enum(AUDIT_CATEGORIES).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});
const connectorParams = z.object({ id: z.string().trim().min(2).max(40).regex(/^[a-z0-9][a-z0-9-]*$/u) });
const storageIdParams = z.object({ id: z.string().trim().min(2).max(40).regex(/^[a-z0-9][a-z0-9-]*$/u) });
const additionalStorageSchema = z.object({
  kind: z.enum(["S3", "LOCAL"]),
  label: z.string().trim().min(1).max(80),
  provider: z.enum(["CLOUDFLARE_R2", "AWS_S3", "MINIO", "BACKBLAZE_B2", "WASABI", "CUSTOM"]).optional(),
  endpoint: z.string().trim().url().max(2048).optional(),
  region: z.string().trim().min(1).max(128).optional(),
  bucket: z.string().trim().min(1).max(255).optional(),
  forcePathStyle: z.boolean().optional(),
  accessKeyId: z.string().trim().max(1024).optional(),
  secretAccessKey: z.string().max(4096).optional(),
  location: z.string().trim().max(40).optional(),
  /** Relative, without "..": it stays inside the location. */
  folder: z.string().trim().max(200).regex(/^[\p{L}\p{N}_-][\p{L}\p{N} ._-]*(\/[\p{L}\p{N}_-][\p{L}\p{N} ._-]*)*$/u).optional(),
  folders: z.enum(["ACCOUNT", "USERNAME", "PROFILE", "MONTH"]).optional(),
  keepFreeBytes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
});
const storageRef = z.string().trim().min(1).max(40);
const storageSpreadSchema = z.enum(["ORDER", "LEAST_FILLED", "PROPORTIONAL"]);
const storageRoutingSchema = z.object({
  spread: storageSpreadSchema,
  order: z.array(storageRef).max(50),
  disabled: z.array(storageRef).max(50).default([]),
  rules: z.array(z.object({
    id: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(120),
    enabled: z.boolean(),
    match: z.enum(["ALL", "ANY"]),
    conditions: z.array(z.object({
      field: z.enum(["PROFILE", "ACCOUNT", "EMAIL_DOMAIN", "SOURCE", "SIZE", "FILE_TYPE", "ENCRYPTED", "STORAGE_FILLED"]),
      not: z.boolean().optional(),
      values: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
      compare: z.enum(["MIN", "MAX"]).optional(),
      bytes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    })).max(20),
    targets: z.array(storageRef).min(1).max(50),
    spread: storageSpreadSchema,
    fallback: z.enum(["NEXT", "REFUSE"]),
  })).max(100).default([]),
  weights: z.record(storageRef, z.number().positive().max(1000)).default({}),
  capacities: z.record(storageRef, z.number().int().positive().max(Number.MAX_SAFE_INTEGER)).default({}),
  totalCapacityBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable().default(null),
});
const storageRoutingTestSchema = z.object({
  userId: z.string().min(1).max(64),
  sizeBytes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  fileName: z.string().trim().min(1).max(500),
  mimeType: z.string().trim().max(200).default(""),
  encrypted: z.boolean().default(false),
  source: z.enum(["ACCOUNT", "GUEST_PASS", "FILE_REQUEST"]).default("ACCOUNT"),
});
const automationRuleSchema = z.object({
  id: z.string().trim().min(1).max(128),
  label: z.string().trim().min(1).max(120),
  enabled: z.boolean(),
  logic: z.enum(["AND", "OR"]),
  editorMode: z.enum(["SIMPLE", "ADVANCED"]).default("ADVANCED"),
  templateId: z
    .enum([
      // V2 — templates courants
      "WALLET_MONTHLY_RESET",
      "WALLET_REGULAR_GRANT",
      "WALLET_LOW_BALANCE",
      "STORAGE_ALERT",
      // V1 legacy — rétrocompatibilité lecture seule
      "MONTHLY_CREDIT",
      "REGULAR_GRANT",
      "LOW_BALANCE",
    ])
    .optional(),
  conditions: z
    .array(
      z.discriminatedUnion("type", [
        z.object({
          id: z.string().min(1).max(128),
          type: z.literal("RECURRENCE"),
          cadence: z.enum([
            "DAILY",
            "WEEKLY",
            "MONTHLY",
            "QUARTERLY",
            "SEMIANNUAL",
            "ANNUAL",
          ]),
        }),
        z.object({
          id: z.string().min(1).max(128),
          type: z.literal("METRIC"),
          metric: z.enum([
            "CREDIT_BALANCE_MICROS",
            "CREDIT_RESERVED_MICROS",
            "STORAGE_USED_BYTES",
            "STORAGE_USAGE_PERCENT",
            "STORAGE_RESERVED_BYTES",
            "ACTIVE_TRANSFERS",
          ]),
          operator: z.enum(["LT", "LTE", "EQ", "GTE", "GT"]),
          value: z.number().finite(),
        }),
        z.object({
          id: z.string().min(1).max(128),
          type: z.literal("EVENT"),
          event: z.enum([
            "USER_CREATED",
            "UPLOAD_COMPLETED",
            "TRANSFER_CREATED",
            "TRANSFER_REVOKED",
            "TRANSFER_EXPIRED",
            "DOWNLOAD_COMPLETED",
            "CREDIT_ADJUSTED",
            "PASSWORD_CHANGED",
          ]),
        }),
      ]),
    )
    .min(1),
  actions: z
    .array(
      z.discriminatedUnion("type", [
        // V2 — actions portefeuille
        z.object({
          id: z.string().min(1).max(128),
          type: z.literal("GRANT_WALLET_FUNDS"),
          amountMode: z.enum(["FIXED", "FORMULA"]).default("FIXED"),
          valueMicros: z.number().int().nonnegative().safe(),
          formula: z.string().trim().max(500).optional(),
        }),
        z.object({
          id: z.string().min(1).max(128),
          type: z.literal("SET_BUDGET_LIMIT"),
          amountMode: z.enum(["FIXED", "FORMULA"]).default("FIXED"),
          valueMicros: z.number().int().nonnegative().safe(),
          formula: z.string().trim().max(500).optional(),
        }),
        z.object({
          id: z.string().min(1).max(128),
          type: z.literal("RESET_PERIOD_COUNTERS"),
        }),
        z.object({
          id: z.string().min(1).max(128),
          type: z.literal("SEND_THRESHOLD_ALERT"),
          subject: z.string().trim().min(1).max(200),
          message: z.string().trim().min(1).max(10_000),
        }),
        z.object({
          id: z.string().min(1).max(128),
          type: z.literal("SEND_EMAIL"),
          subject: z.string().trim().min(1).max(200),
          message: z.string().trim().min(1).max(10_000),
        }),
      ]),
    )
    .min(1),
});
const accountTypeSchema = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Z0-9_-]+$/),
  label: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500),
  role: z.enum(["SUPERADMIN", "ADMIN", "USER"]),
  enabled: z.boolean(),
  limits: limitsSchema.partial(),
  financialProfile: financialProfileV2Schema.optional(),
  policies: z
    .object({
      featureFlags: featureFlagsSchema.partial().default({}),
      uploadPolicy: uploadPolicySchema.partial().default({}),
      sharingPolicy: sharingPolicySchema.partial().default({}),
      interfacePolicy: interfacePolicySchema.partial().default({}),
      userCustomization: userCustomizationSchema.partial().default({}),
      creditAutomation: creditAutomationSchema.partial().default({}),
    })
    .default({
      featureFlags: {},
      uploadPolicy: {},
      sharingPolicy: {},
      interfacePolicy: {},
      userCustomization: {},
      creditAutomation: {},
    }),
  disabledDefaultRuleIds: z.array(z.string().max(128)).max(200).optional(),
  automationRules: z
    .array(
      automationRuleSchema,
    )
    .default([]),
});
/**
 * Constructs and configures a fully operational Fastify API v2 instance.
 *
 * @param options Initialization options (repository, storage ports, server configuration).
 * @returns Fully configured and initialized Fastify application instance.
 */
export async function buildV2App(options: BuildV2AppOptions) {
  const repository = options.repository ?? createRepository(options.config);
  const storage = options.storage ?? createStorage(options.config);
  const context: V2Context = {
    config: options.config,
    repository,
    storage,
    now: options.now ?? (() => new Date()),
    ...(options.resolveTxt ? { resolveTxt: options.resolveTxt } : {}),
  };
  context.onAudit = (event) => alertFromAudit(context, event);
  await initializeV2(context);
  await configureDevelopmentAccounts(context);
  const installCode = await prepareInstallCode(context);
  if (installCode) options.onInstallCode ? options.onInstallCode(installCode) : printInstallCode(installCode, options.config.appOrigin);
  const connectStorages = async (extra?: Map<string, ObjectStoragePort>) => {
    const main = await storedStorageConfig(context, options.config);
    if (!options.storage) context.storage = await createConfiguredStorage(context, options.config);
    context.mainStorageRemoved = options.storage ? main?.removed === true : context.storage instanceof UnconfiguredStorage;
    context.storages = extra ?? (await createAdditionalStorages(context, options.config));
  };
  await connectStorages(options.storages);
  await initializeEmailTemplates(context);

  const app = Fastify({
    logger:
      options.config.nodeEnv === "test"
        ? false
        : { level: options.config.logLevel },
    bodyLimit: 2 * 1024 ** 2,
    // The visitor is the last address that is not one of our own proxies: a forged header changes nothing.
    trustProxy: options.config.trustProxy ? ["loopback", "linklocal", "uniquelocal"] : false,
  });
  await app.register(cors, {
    origin: options.config.appOrigin,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    // Read by the upload client (multipart ETag) and the download client (ranges) on local storages.
    exposedHeaders: ["ETag", "Content-Range", "Accept-Ranges", "Content-Length", "Content-Disposition"],
  });
  /** Every storage a new file may go to is reached by browsers without this server. */
  const directStorages = () => connectedStorages(context).every(([id]) => isDirectStorage(context, id));
  await registerLocalStorageRoutes(app, (storageId) => {
    const storage = storageId === MAIN_STORAGE_ID ? context.storage : context.storages?.get(storageId);
    return storage instanceof LocalObjectStorage ? storage : undefined;
  });

  // The texts of an answer are in the language of who asks.
  app.addHook("onRequest", (request, _reply, done) => inLanguage(requestLanguage(request.headers["accept-language"]), done));
  app.addHook("onRequest", async (request) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      const origin = request.headers.origin;
      if (origin && origin !== options.config.appOrigin) {
        throw new V2DomainError(
          "ORIGIN_FORBIDDEN",
          "Request origin is not allowed",
          403,
        );
      }
    }
  });
  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    if (!reply.hasHeader("referrer-policy")) reply.header("referrer-policy", "no-referrer");
    reply.header(
      "content-security-policy",
      "base-uri 'self'; frame-ancestors 'none'; object-src 'none'",
    );
    reply.header(
      "permissions-policy",
      "camera=(), microphone=(), geolocation=()",
    );
    if (request.url.startsWith("/v2/"))
      reply.header("cache-control", "no-store");
    if (options.config.nodeEnv === "production" && options.config.appOrigin.startsWith("https:"))
      reply.header(
        "strict-transport-security",
        "max-age=31536000; includeSubDomains",
      );
    return payload;
  });
  const backgroundJobs =
    options.backgroundJobs === false || options.config.nodeEnv === "test"
      ? undefined
      : startBackgroundJobs(context, (error) => app.log.error(error));
  app.addHook("onClose", async () => {
    backgroundJobs?.stop();
    await repository.close();
  });
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request",
          details: error.flatten(),
        },
      });
    }
    if (error instanceof V2DomainError) {
      const retryAfterMs =
        typeof error.details === "object" &&
        error.details !== null &&
        "retryAfterMs" in error.details
          ? (error.details as { retryAfterMs?: unknown }).retryAfterMs
          : undefined;
      if (error.statusCode === 429 && typeof retryAfterMs === "number") {
        reply.header(
          "retry-after",
          String(Math.max(1, Math.ceil(retryAfterMs / 1000))),
        );
      }
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      });
    }
    // Fastify's own request errors (empty JSON body, bad content type…) are the client's fault, not a crash.
    const clientStatus = (error as { statusCode?: unknown }).statusCode;
    if (typeof clientStatus === "number" && clientStatus >= 400 && clientStatus < 500) {
      return reply.code(clientStatus).send({
        error: { code: (error as { code?: string }).code ?? "BAD_REQUEST", message: (error as Error).message },
      });
    }
    app.log.error(error);
    return reply.code(500).send({
      error: { code: "INTERNAL_ERROR", message: "Internal server error" },
    });
  });

  const loginAttempts = new Map<string, { count: number; resetAt: number }>();
  const publicLimiter = new FixedWindowRateLimiter();
  const signupLimiter = new FixedWindowRateLimiter();
  const passwordResetLimiter = new FixedWindowRateLimiter();
  const passwordResetConsumeLimiter = new FixedWindowRateLimiter();

  app.addHook("onRequest", async (request) => {
    if (
      !["POST", "PUT", "PATCH", "DELETE"].includes(request.method) ||
      !request.url.startsWith("/v2/public/")
    )
      return;
    await assertUserMutationAllowed(context);
    const settings = await getSettings(context);
    const isDownloadStart =
      request.method === "POST" &&
      /\/transfers\/[^/]+\/downloads(?:\?|$)/.test(request.url);
    const limit = isDownloadStart
      ? settings.security.downloadStartLimitPerMinute
      : settings.security.publicMutationLimitPerMinute;
    publicLimiter.enforce(
      `${isDownloadStart ? "download" : "public"}:${request.ip}`,
      limit,
      60_000,
    );
  });

  const requireAuth = async (request: FastifyRequest, mutate = false) => {
    const authenticated = await authenticateRequest(context, request, mutate);
    if (
      authenticated.user.forcePasswordChange &&
      !isPasswordChangeExemptRoute(request.method, request.url)
    ) {
      throw new V2DomainError(
        "PASSWORD_CHANGE_REQUIRED",
        "Password must be changed before continuing",
        403,
      );
    }
    if (mutate && !request.url.startsWith("/v2/admin/"))
      await assertUserMutationAllowed(context);
    return authenticated;
  };
  const requireAdmin = async (
    request: FastifyRequest,
    permission: AdminPermissionV2,
    mutate = false,
  ) => {
    const authenticated = await requireAuth(request, mutate);
    if (!["SUPERADMIN", "ADMIN"].includes(authenticated.user.role))
      throw new V2DomainError(
        "ADMIN_REQUIRED",
        "Administrator access required",
        403,
      );
    if (
      authenticated.user.role !== "SUPERADMIN" &&
      !authenticated.user.adminPermissions.includes(permission)
    ) {
      throw new V2DomainError(
        "ADMIN_PERMISSION_REQUIRED",
        "Delegated administrator permission required",
        403,
        { permission },
      );
    }
    return authenticated;
  };
  const requireSuperAdmin = async (request: FastifyRequest, mutate = false) => {
    const authenticated = await requireAuth(request, mutate);
    if (authenticated.user.role !== "SUPERADMIN")
      throw new V2DomainError(
        "SUPERADMIN_REQUIRED",
        "Super administrator access required",
        403,
      );
    return authenticated;
  };

  registerCareRoutes(app, context, requireAuth, requireSuperAdmin, () => allStorageConnectors(context, options.config));
  registerOverseeRoutes(app, context, requireSuperAdmin);
  registerConfigFileRoutes(app, context, requireSuperAdmin, {
    connectors: () => allStorageConnectors(context, options.config),
    credentials: (id) => storageCredentials(context, options.config, id),
  });

  app.get("/health", async () => ({
    status: "ok",
    version: 2,
    storageConfigured: (await storageSummary(context, options.config))
      .configured,
  }));
  app.get("/v2/public/config", async () => {
    const settings = await getSettings(context);
    const publicFeatures = settings.featureFlags;
    const publicSharing = settings.sharingPolicy;
    return {
      branding: settings.branding,
      pwa: settings.pwa,
      credits: publicCreditCatalog(settings.creditCatalog),
      features: publicFeatures,
      uploadPolicy: settings.uploadPolicy,
      sharingPolicy: publicSharing,
      customization: settings.userCustomization,
      interface: settings.interfacePolicy,
      passwordPolicy: publicPasswordPolicy(settings),
      signupOpen: await signupOpen(context),
      sso: await signInButtons(),
      legal: await legalLinks(context),
      operations: {
        maintenanceMode: settings.operations.maintenanceMode,
        maintenanceMessage: settings.operations.maintenanceMessage,
      },
      developmentAccess: await getDevelopmentAccess(context),
      capabilities: {
        directS3Upload: directStorages(),
        multipart: true,
        encryption: settings.uploadPolicy.encryptionPolicy !== "FORBIDDEN",
        zip: settings.uploadPolicy.zipEnabled,
        integrity: ["sha256", "crc32c"],
      },
      bootstrapRequired: await isBootstrapRequired(context),
    };
  });
  app.get("/v2/public/branding/assets/:kind", async (request, reply) => {
    const { kind } = z
      .object({ kind: z.enum(["logo", "favicon", "pwa"]) })
      .parse(request.params);
    const asset = await repository.getSetting<{
      mime: string;
      data: string;
      updatedAt: string;
    }>(`branding:asset:${kind}`);
    const resolved = asset ?? DEFAULT_BRANDING_ASSETS[kind];
    if (!resolved) return reply.code(404).send({ error: { code: "BRANDING_ASSET_NOT_FOUND", message: "Branding asset not found" } });
    const bytes = Buffer.from(resolved.data, "base64");
    return reply
      .header("content-type", resolved.mime)
      .header("cache-control", "public, max-age=3600, must-revalidate")
      .header("etag", `\"${"updatedAt" in resolved ? resolved.updatedAt : "default"}\"`)
      .send(bytes);
  });
  app.get("/v2/public/pwa/manifest.webmanifest", async (request, reply) => {
    const settings = await getSettings(context);
    const query = z
      .object({ appOrigin: z.string().url().optional() })
      .parse(request.query);
    const appOrigin = query.appOrigin ? new URL(query.appOrigin).origin : "";
    const appRoot = appOrigin ? `${appOrigin}/` : "/";
    const brandingLogo =
      settings.branding.logoMode === "URL" && settings.branding.logoUrl
        ? settings.branding.logoUrl
        : settings.branding.logoMode === "UPLOAD"
          ? "/v2/public/branding/assets/logo"
          : null;
    const brandingFavicon =
      settings.branding.faviconMode === "URL" && settings.branding.faviconUrl
        ? settings.branding.faviconUrl
        : settings.branding.faviconMode === "LOGO"
          ? brandingLogo
          : settings.branding.faviconMode === "UPLOAD"
            ? "/v2/public/branding/assets/favicon"
            : null;
    const icon =
      settings.pwa.iconSource === "URL" && settings.pwa.iconUrl
        ? settings.pwa.iconUrl
        : settings.pwa.iconSource === "UPLOAD"
          ? "/v2/public/branding/assets/pwa"
          : settings.pwa.iconSource === "FAVICON"
          ? brandingFavicon
          : brandingLogo;
    const hasIcon =
      settings.pwa.iconSource === "URL"
        ? Boolean(settings.pwa.iconUrl)
        : settings.pwa.iconSource === "UPLOAD"
          ? Boolean(await repository.getSetting("branding:asset:pwa"))
          : settings.pwa.iconSource === "FAVICON"
          ? Boolean(brandingFavicon)
          : Boolean(brandingLogo);
    return reply
      .header("content-type", "application/manifest+json; charset=utf-8")
      .send({
        id: appRoot,
        name: settings.pwa.appName,
        short_name: settings.pwa.shortName,
        description: settings.pwa.description,
        start_url: appRoot,
        scope: appRoot,
        display: settings.pwa.display,
        orientation: settings.pwa.orientation,
        background_color: settings.pwa.backgroundColor,
        theme_color: settings.pwa.themeColor,
        icons: hasIcon
          ? [
              { src: icon, sizes: "192x192", purpose: "any" },
              { src: icon, sizes: "512x512", purpose: "any maskable" },
            ]
          : [],
      });
  });
  /** Connectors a domain really uses: one button each on the sign-in page. */
  async function signInButtons() {
    const used = new Set((await listDomainRules(context)).filter((rule) => rule.signIn !== "PASSWORD").map((rule) => rule.connectorId));
    return (await listConnectors(context)).filter((item) => item.enabled && used.has(item.id)).map(({ id, label }) => ({ id, label }));
  }
  /** Opens the session of an account whose identity is proven, whatever the way. */
  async function openSession(request: FastifyRequest, reply: FastifyReply, user: UserV2) {
    const created = await createSession(context, user, {
      ipHash: hashClientAddress(request.ip, options.config.tokenPepper),
      ...(request.headers["user-agent"] ? { userAgent: request.headers["user-agent"] } : {}),
    });
    reply.header("set-cookie", sessionCookie(created.token, {
      secure: options.config.appOrigin.startsWith("https:"),
      maxAgeSeconds: Math.max(1, Math.floor((new Date(created.session.expiresAt).getTime() - context.now().getTime()) / 1000)),
    }));
    return { user: await getPublicUser(context, user), csrfToken: created.csrfToken, expiresAt: created.session.expiresAt };
  }
  app.post("/v2/auth/bootstrap", async (request, reply) => {
    const input = bootstrapAdminSchema.parse(request.body);
    const { security } = await getSettings(context);
    const attempts = `install:${request.ip}`;
    enforceLoginRateLimit(loginAttempts, attempts, security);
    const user = await bootstrapAdmin(context, input).catch((error: unknown) => {
      if (error instanceof V2DomainError && error.code === "INSTALL_CODE_INVALID") recordLoginFailure(loginAttempts, attempts, security);
      throw error;
    });
    loginAttempts.delete(attempts);
    return reply.code(201).send({ user });
  });
  app.get("/v2/auth/status", async (request) => {
    try {
      await authenticateRequest(context, request, false);
      return { authenticated: true };
    } catch (error) {
      if (error instanceof V2DomainError && error.statusCode === 401)
        return { authenticated: false };
      throw error;
    }
  });
  app.post("/v2/auth/login", async (request, reply) => {
    const input = loginV2Schema.parse(request.body);
    const address = request.ip;
    enforceLoginRateLimit(
      loginAttempts,
      address,
      (await getSettings(context)).security,
    );
    let user: UserV2;
    try {
      user = await authenticatePassword(
        context,
        input.username,
        input.password,
      );
      await assertPasswordSignIn(context, user);
      await assertSecondStep(context, user, input.code);
    } catch (error) {
      // The password was right: asking for what comes next is not a failed attempt.
      if (error instanceof V2DomainError && ["TWO_FACTOR_REQUIRED", "OIDC_REQUIRED"].includes(error.code)) throw error;
      const blocked = recordLoginFailure(
        loginAttempts,
        address,
        (await getSettings(context)).security,
      );
      // Never the name typed: people sometimes type their password there.
      const known = await repository.findByUsername<UserV2>(RECORD.user, input.username);
      await writeAudit(context, "SYSTEM", "auth.login_failed", "user", known?.id);
      if (blocked) await raiseAlert(context, "LOGIN_BLOCKED", known?.id ?? "unknown", known ? later("Trop d’essais de connexion sur le compte de {displayName}", { displayName: known.data.displayName }) : later("Trop d’essais de connexion"), later("Cette adresse est bloquée quelque temps. Si la personne ne reconnaît pas ces essais, changez son mot de passe."));
      throw error;
    }
    loginAttempts.delete(address);
    await writeAudit(context, user.id, "auth.login", "user", user.id);
    return openSession(request, reply, user);
  });
  // The browser comes back from the provider's site: this cookie must be "Lax", and only lives for that trip.
  const flowCookie = (value: string, seconds: number) =>
    [`s3aled_oidc=${encodeURIComponent(value)}`, "Path=/v2/auth/oidc", "HttpOnly", "SameSite=Lax", options.config.appOrigin.startsWith("https:") ? "Secure" : "", `Max-Age=${seconds}`].filter(Boolean).join("; ");
  const readFlowCookie = (request: FastifyRequest) => parseCookieHeader(request.headers.cookie).s3aled_oidc;
  const backToApp = (reply: FastifyReply, result: string, purpose: "SIGN_IN" | "TEST" = "SIGN_IN") =>
    reply.header("cache-control", "no-store").redirect(purpose === "TEST" ? `${options.config.appOrigin}/admin?sso=${result}#users/oidc` : `${options.config.appOrigin}/?sso=${result}`, 303);
  const failureOf = (error: unknown) => (error instanceof V2DomainError ? error.code : "OIDC_PROVIDER_FAILED");
  /** Only what the domain card says, never whether an account exists. */
  app.post("/v2/auth/sign-in-options", async (request) => {
    signupLimiter.enforce(`sign-in-options:${request.ip}`, 60, 10 * 60_000);
    const { signIn, connectorId } = await decideForAddress(context, signupRequestSchema.parse(request.body).email);
    return { signIn, ...(signIn !== "PASSWORD" && connectorId ? { connectorId } : {}) };
  });
  app.get("/v2/auth/oidc/:id/start", async (request, reply) => {
    signupLimiter.enforce(`oidc:${request.ip}`, 60, 60 * 60_000);
    const { id } = connectorParams.parse(request.params);
    const purpose = z.object({ test: z.literal("1").optional() }).parse(request.query).test ? "TEST" as const : "SIGN_IN" as const;
    if (purpose === "TEST") await requireSuperAdmin(request);
    try {
      const { url, cookie } = await startFlow(context, id, purpose);
      return await reply.header("set-cookie", flowCookie(cookie, FLOW_SECONDS)).header("cache-control", "no-store").redirect(url, 303);
    } catch (error) { return backToApp(reply, failureOf(error), purpose); }
  });
  app.get("/v2/auth/oidc/callback", async (request, reply) => {
    signupLimiter.enforce(`oidc-callback:${request.ip}`, 120, 60 * 60_000);
    const query = z.object({ code: z.string().max(8192).optional(), state: z.string().max(512).optional(), error: z.string().max(200).optional() }).parse(request.query);
    let purpose: "SIGN_IN" | "TEST" = "SIGN_IN";
    reply.header("set-cookie", flowCookie("", 0));
    try {
      const flow = openFlow(context, readFlowCookie(request), "FLOW");
      purpose = flow.purpose;
      const { connector, identity } = await finishFlow(context, flow, query);
      if (purpose === "TEST") return backToApp(reply, "TEST_OK", purpose);
      const result = await signInWithIdentity(context, connector, identity);
      if (result.kind === "PENDING") return backToApp(reply, "PENDING");
      if (result.kind === "LINK") { reply.removeHeader("set-cookie").header("set-cookie", flowCookie(sealFlow(context, result.link), FLOW_SECONDS)); return backToApp(reply, "LINK"); }
      await writeAudit(context, result.user.id, "auth.login", "user", result.user.id, { connectorId: connector.id });
      await openSession(request, reply, result.user);
      return backToApp(reply, "OK");
    } catch (error) {
      if (!(error instanceof V2DomainError)) request.log.error(error);
      await writeAudit(context, "SYSTEM", "auth.oidc_failed", "oidc_connector", undefined, { reason: failureOf(error), ...(error instanceof V2DomainError && error.details ? { details: error.details } : {}) });
      return backToApp(reply, failureOf(error), purpose);
    }
  });
  /** An account already has this address: its password, once, proves both belong to the same person. */
  app.post("/v2/auth/oidc/link", async (request, reply) => {
    const input = z.object({ password: z.string().min(1).max(1024), code: z.string().trim().min(6).max(40).optional() }).parse(request.body);
    const { security } = await getSettings(context);
    enforceLoginRateLimit(loginAttempts, request.ip, security);
    const link = openFlow(context, readFlowCookie(request), "LINK");
    let user: UserV2;
    try {
      user = await findAccountToLink(context, link, input.password);
      await assertSecondStep(context, user, input.code);
    } catch (error) {
      if (!(error instanceof V2DomainError && error.code === "TWO_FACTOR_REQUIRED")) recordLoginFailure(loginAttempts, request.ip, security);
      throw error;
    }
    loginAttempts.delete(request.ip);
    user = await confirmLink(context, link, user);
    await writeAudit(context, user.id, "auth.login", "user", user.id, { connectorId: link.connectorId });
    const session = await openSession(request, reply, user);
    reply.header("set-cookie", flowCookie("", 0));
    return session;
  });
  const oidcView = async () => ({ ...(await connectorsOverview(context)), rescueAccountId: (await repository.getSetting<string>(RESCUE_ACCOUNT_KEY)) || null });
  app.get("/v2/admin/oidc", async (request) => { await requireSuperAdmin(request); return oidcView(); });
  app.put("/v2/admin/oidc/:id", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    await saveConnector(context, admin.user.id, connectorParams.parse(request.params).id, oidcConnectorSchema.parse(request.body));
    return oidcView();
  });
  app.delete("/v2/admin/oidc/:id", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    await deleteConnector(context, admin.user.id, connectorParams.parse(request.params).id);
    return oidcView();
  });
  /** Reads the provider's public description; the full test is a real sign-in, started from the browser. */
  app.post("/v2/admin/oidc/:id/check", async (request) => {
    await requireSuperAdmin(request, true);
    await discover(context, await getConnector(context, connectorParams.parse(request.params).id));
    return { ok: true };
  });
  app.put("/v2/admin/rescue-account", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    await setRescueAccount(context, admin.user.id, z.object({ userId: z.string().min(1).max(64).nullable() }).parse(request.body).userId);
    return oidcView();
  });
  app.delete("/v2/admin/users/:id/two-factor", async (request, reply) => {
    const admin = await requireSuperAdmin(request, true);
    await disableTwoFactor(context, admin.user.id, idParams.parse(request.params).id);
    return reply.code(204).send();
  });
  app.post("/v2/me/two-factor", async (request) => startTwoFactor(context, (await requireAuth(request, true)).user.id));
  const secondStepBody = z.object({ code: z.string().trim().min(6).max(40) });
  /** Guessing the six digits from an open session is limited too. */
  const limitCodes = (userId: string) => signupLimiter.enforce(`two-factor:${userId}`, 10, 15 * 60_000);
  app.post("/v2/me/two-factor/confirm", async (request) => {
    const { user } = await requireAuth(request, true);
    limitCodes(user.id);
    return confirmTwoFactor(context, user.id, secondStepBody.parse(request.body).code);
  });
  app.post("/v2/me/two-factor/disable", async (request, reply) => {
    const { user } = await requireAuth(request, true);
    limitCodes(user.id);
    await assertSecondStep(context, user, secondStepBody.parse(request.body).code);
    await disableTwoFactor(context, user.id, user.id);
    return reply.code(204).send();
  });
  app.post("/v2/auth/signup/request", async (request, reply) => {
    const { email } = signupRequestSchema.parse(request.body);
    signupLimiter.enforce(`signup:${request.ip}`, 20, 60 * 60_000);
    signupLimiter.enforce(`signup:${email}`, 5, 60 * 60_000);
    return reply.code(202).send(await requestSignup(context, email));
  });
  app.post("/v2/auth/signup/complete", async (request) => {
    signupLimiter.enforce(`signup-complete:${request.ip}`, 60, 60 * 60_000);
    return completeSignup(context, signupCompleteSchema.parse(request.body));
  });
  app.get("/v2/admin/domains", async (request) => {
    await requireSuperAdmin(request);
    return { items: await listDomains(context), signups: await listSignups(context), mailReady: mailReady(await getSettings(context)) };
  });
  app.post("/v2/admin/domains", async (request, reply) => {
    const admin = await requireSuperAdmin(request, true);
    await createDomain(context, admin.user.id, z.object({ domain: mailDomainSchema }).parse(request.body).domain);
    return reply.code(201).send({ items: await listDomains(context) });
  });
  app.post("/v2/admin/domains/test", async (request) => {
    await requireSuperAdmin(request, true);
    const { email, groups } = domainTestSchema.parse(request.body);
    return decideForAddress(context, email, groups ? { groups, claims: {} } : undefined);
  });
  app.put("/v2/admin/domains/:id", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const result = await saveDomain(context, admin.user.id, domainParams.parse(request.params).id, domainRuleSchema.parse(request.body));
    return { ...result, items: await listDomains(context) };
  });
  app.post("/v2/admin/domains/:id/verify", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const result = await verifyDomain(context, admin.user.id, domainParams.parse(request.params).id);
    return { ...result, items: await listDomains(context) };
  });
  app.delete("/v2/admin/domains/:id", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    await deleteDomain(context, admin.user.id, domainParams.parse(request.params).id);
    return { items: await listDomains(context) };
  });
  app.post("/v2/admin/signups/:id/:decision", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const { id, decision } = z.object({ id: z.string().min(8).max(128), decision: z.enum(["approve", "refuse"]) }).parse(request.params);
    return decideSignup(context, admin.user.id, id, decision === "approve");
  });
  app.post("/v2/admin/users/:id/follow-domain", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const { id } = idParams.parse(request.params);
    await followDomain(context, admin.user.id, id);
    return { user: await adminUserView(context, await getUser(context, id)) };
  });
  app.post("/v2/auth/logout", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    await revokeSession(context, authenticated.session);
    reply.header(
      "set-cookie",
      expiredSessionCookie(options.config.appOrigin.startsWith("https:")),
    );
    return reply.code(204).send();
  });
  app.get("/v2/auth/me", async (request) => {
    const authenticated = await requireAuth(request);
    const { locale } = authenticated.user.preferences;
    return {
      user: authenticated.publicUser,
      // Only a language somebody chose: a browser otherwise knows better.
      language: locale === (await getSettings(context)).defaultPreferences.locale ? null : locale,
      session: {
        id: authenticated.session.id,
        expiresAt: authenticated.session.expiresAt,
      },
    };
  });
  app.post("/v2/auth/csrf", async (request) => {
    const authenticated = await authenticateRequest(context, request, false);
    return {
      csrfToken: await rotateSessionCsrf(context, authenticated.session),
    };
  });
  app.get("/v2/me/interface-config", async (request) => {
    const authenticated = await requireAuth(request);
    return { ...await buildEffectiveInterfaceConfig(context, authenticated.user), directStorage: directStorages() };
  });
  app.get("/v2/me/parameters", async (request) => {
    const authenticated = await requireAuth(request);
    return getApplicableParameters(context, authenticated.user);
  });
  app.get("/v2/admin/parameters", async (request) => {
    await requireSuperAdmin(request);
    return {
      catalogs: {
        admin: ADMIN_PARAMETER_CATALOG,
        profile: PROFILE_PARAMETER_CATALOG,
        user: USER_PARAMETER_CATALOG,
      },
      global: await getSettings(context),
    };
  });
  app.post("/v2/auth/change-password", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    await assertFeature(
      context,
      "passwordManagementEnabled",
      authenticated.user,
    );
    const ctx = await getEffectiveContext(context, authenticated.user);
    if (!ctx.canChangePassword)
      throw new V2DomainError(
        "PASSWORD_CHANGE_FORBIDDEN",
        "Password change is disabled for this account",
        403,
      );
    const input = changePasswordV2Schema.parse(request.body);
    await updatePassword(
      context,
      authenticated.user,
      input.currentPassword,
      input.newPassword,
      input.reencryptedKeyVault,
    );
    reply.header(
      "set-cookie",
      expiredSessionCookie(options.config.appOrigin.startsWith("https:")),
    );
    return reply.code(204).send();
  });
  app.post("/v2/auth/password-reset/request", async (request, reply) => {
    await assertFeature(context, "passwordManagementEnabled");
    const settings = await getSettings(context);
    passwordResetLimiter.enforce(
      `password-reset:${request.ip}`,
      settings.security.passwordResetLimitPerHour,
      60 * 60_000,
    );
    const input = requestPasswordResetV2Schema.parse(request.body);
    await requestPasswordReset(context, input.username);
    return reply.code(202).send({ accepted: true });
  });
  app.post("/v2/auth/password-reset/consume", async (request, reply) => {
    await assertFeature(context, "passwordManagementEnabled");
    const settings = await getSettings(context);
    passwordResetConsumeLimiter.enforce(
      `password-reset-consume:${request.ip}`,
      settings.security.passwordResetLimitPerHour,
      60 * 60_000,
    );
    const input = consumePasswordResetV2Schema.parse(request.body);
    await consumePasswordReset(context, input.token, input.newPassword);
    return reply.code(204).send();
  });
  app.put("/v2/me/preferences", async (request) => {
    const authenticated = await requireAuth(request, true);
    const requested = userPreferencesSchema.parse(request.body);
    const preferences = await applyUserCustomizationPolicy(
      context,
      authenticated.user,
      authenticated.user.preferences,
      requested,
    );
    return {
      user: await updatePreferences(context, authenticated.user, preferences),
    };
  });
  app.put("/v2/me/profile", async (request) => {
    const authenticated = await requireAuth(request, true);
    const input = updateProfileV2Schema.parse(request.body);
    await assertOwnEmailChange(context, authenticated.user, input.email);
    return { user: await updateProfile(context, authenticated.user, input) };
  });
  app.get("/v2/me/key-vault", async (request) => {
    const authenticated = await requireAuth(request);
    return { keyVault: authenticated.user.ownerKeyVault ?? null, recovery: authenticated.user.ownerKeyRecovery ?? null };
  });
  app.put("/v2/me/key-vault", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    await updateOwnerKeyVault(
      context,
      authenticated.user,
      encryptedOwnerKeyVaultSchema.parse(request.body),
    );
    return reply.code(204).send();
  });
  app.put("/v2/me/key-recovery", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    await updateOwnerKeyRecovery(context, authenticated.user, encryptedOwnerKeyVaultSchema.parse(request.body));
    return reply.code(204).send();
  });
  app.get("/v2/me/sessions", async (request) => {
    const authenticated = await requireAuth(request);
    const sessions = await repository.listRecords<
      import("@s3aled/domain").SessionV2
    >(RECORD.session, { ownerId: authenticated.user.id });
    return {
      items: sessions.map((record) => ({
        id: record.data.id,
        createdAt: record.data.createdAt,
        lastSeenAt: record.data.lastSeenAt,
        expiresAt: record.data.expiresAt,
        revokedAt: record.data.revokedAt,
        userAgent: record.data.userAgent,
      })),
    };
  });
  app.delete("/v2/me/sessions/:id", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    const sessionId = idParams.parse(request.params).id;
    const record = await repository.getRecord<
      import("@s3aled/domain").SessionV2
    >(RECORD.session, sessionId);
    if (!record || record.data.userId !== authenticated.user.id)
      throw new V2DomainError("SESSION_NOT_FOUND", "Session not found", 404);
    await revokeSession(context, record.data);
    if (record.data.id === authenticated.session.id)
      reply.header(
        "set-cookie",
        expiredSessionCookie(options.config.appOrigin.startsWith("https:")),
      );
    return reply.code(204).send();
  });

  app.post("/v2/costs/estimate", async (request) => {
    const authenticated = await requireAuth(request, true);
    const input = estimateCostSchema.parse(request.body);
    const estimate = await createEstimate(
      context,
      authenticated.user.id,
      input,
    );
    return { estimate: await presentCostEstimate(context, estimate) };
  });
  app.get("/v2/credits/status", async (request) => {
    const authenticated = await requireAuth(request);
    return getCreditUsageSnapshot(context, authenticated.user);
  });
  app.get("/v2/credits/ledger", async (request) => {
    const authenticated = await requireAuth(request);
    const settings = await getSettings(context);
    const page = paginationQuery.parse(request.query);
    const entries = await repository.listRecords<CreditLedgerEntryV2>(
      RECORD.ledger,
      { ownerId: authenticated.user.id, ...page },
    );
    return paginated(
      entries.map((record) => ({
        ...record.data,
        amountMicros: toExactDisplayAmount(settings, record.data.amountMicros),
        balanceAfterMicros: toDisplayAmount(
          settings,
          record.data.balanceAfterMicros,
        ),
      })),
      page,
    );
  });
  app.get("/v2/me/limit-requests", async (request) => {
    const authenticated = await requireAuth(request);
    const items = await repository.listRecords<
      import("@s3aled/domain").LimitIncreaseRequestV2
    >(RECORD.limitRequest, { ownerId: authenticated.user.id });
    return { items: items.map((record) => record.data) };
  });
  app.post("/v2/me/limit-requests", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    const item = await createLimitIncreaseRequest(
      context,
      authenticated.user,
      limitIncreaseRequestSchema.parse(request.body),
    );
    return reply.code(201).send({ request: item });
  });
  app.delete("/v2/me/limit-requests/:id", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    await cancelLimitIncreaseRequest(
      context,
      authenticated.user.id,
      idParams.parse(request.params).id,
    );
    return reply.code(204).send();
  });

  app.post("/v2/uploads", async (request, reply) => {
    const authenticated = await optionalAuthentication(context, request);
    const input = createUploadV2Schema.parse(request.body);
    if (input.source.kind === "ACCOUNT") {
      if (!authenticated)
        throw new V2DomainError(
          "AUTH_REQUIRED",
          "Authentication is required",
          401,
        );
      verifyCsrf(
        context,
        authenticated.session,
        stringHeader(request.headers["x-csrf-token"]),
      );
      await assertUserMutationAllowed(context);
    } else {
      await enforcePublicMutation(context, publicLimiter, request);
    }
    const result = await createUpload(context, authenticated?.user, input);
    return reply.code(201).send(result);
  });
  app.get("/v2/uploads/:id", async (request) => {
    const upload = await authorizedUpload(
      context,
      request,
      idParams.parse(request.params).id,
      publicLimiter,
    );
    return { upload: publicUpload(upload) };
  });
  app.post("/v2/uploads/:id/parts", async (request) => {
    const upload = await authorizedUpload(
      context,
      request,
      idParams.parse(request.params).id,
      publicLimiter,
    );
    const input = uploadPartBatchSchema.parse(request.body);
    return { parts: await createUploadPartUrls(context, upload, input.parts) };
  });
  app.put("/v2/uploads/:id/parts/:partNumber", async (request) => {
    const params = uploadPartParams.parse(request.params);
    const upload = await authorizedUpload(
      context,
      request,
      params.id,
      publicLimiter,
    );
    return {
      upload: publicUpload(
        await confirmUploadPart(
          context,
          upload,
          params.partNumber,
          confirmUploadPartV2Schema.parse(request.body),
        ),
      ),
    };
  });
  app.post("/v2/uploads/:id/heartbeat", async (request) => {
    const upload = await authorizedUpload(
      context,
      request,
      idParams.parse(request.params).id,
      publicLimiter,
    );
    return { upload: publicUpload(await heartbeatUpload(context, upload)) };
  });
  app.post("/v2/uploads/:id/complete", async (request) => {
    const upload = await authorizedUpload(
      context,
      request,
      idParams.parse(request.params).id,
      publicLimiter,
    );
    return {
      file: await completeUpload(
        context,
        upload,
        completeUploadV2Schema.parse(request.body),
      ),
    };
  });
  app.delete("/v2/uploads/:id", async (request, reply) => {
    const upload = await authorizedUpload(
      context,
      request,
      idParams.parse(request.params).id,
      publicLimiter,
    );
    await abortUpload(context, upload);
    return reply.code(204).send();
  });
  app.get("/v2/files", async (request) => {
    const authenticated = await requireAuth(request);
    const page = paginationQuery.parse(request.query);
    const files = await repository.listRecords<StoredFileV2>(RECORD.file, {
      ownerId: authenticated.user.id,
      status: ["PENDING", "AVAILABLE"],
      newestFirst: true,
      ...page,
    });
    const result = paginated(files.map((record) => record.data), page);
    // Files sent through a guest link stay private to the guest.
    return { ...result, items: result.items.filter((file) => file.sourceKind !== "GUEST_PASS") };
  });
  app.delete("/v2/files/:id", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    await deleteFile(
      context,
      authenticated.user.id,
      idParams.parse(request.params).id,
    );
    return reply.code(204).send();
  });

  // The owner fetches a file they received through a file request (never a guest's own send) without turning it into a priced share first.
  app.get("/v2/files/:id/download-url", async (request) => {
    const authenticated = await requireAuth(request);
    const record = await repository.getRecord<StoredFileV2>(RECORD.file, idParams.parse(request.params).id);
    if (!record || record.data.ownerId !== authenticated.user.id || record.data.status !== "AVAILABLE" || record.data.sourceKind !== "FILE_REQUEST")
      throw new V2DomainError("FILE_NOT_FOUND", "File not found", 404);
    const { data } = record;
    // Encrypted: the owner's browser unwraps the file key with their private key, then decrypts what it downloads.
    if (data.encrypted && !data.crypto?.ownerWrappedCek)
      throw new V2DomainError("FILE_ENCRYPTED", "This file has no key for its owner", 409);
    const signed = await storageFor(context, record.data.storageId).createPresignedGetUrl({
      objectKey: record.data.objectKey,
      expiresInSeconds: options.config.presignedUrlTtlSeconds,
      responseContentDisposition: attachmentDisposition(record.data.name),
    });
    return {
      file: {
        id: data.id, name: data.name, sizeBytes: data.sourceSizeBytes,
        ...(data.encrypted ? { mimeType: data.mimeType, sourceSizeBytes: data.sourceSizeBytes, storedSizeBytes: data.storedSizeBytes, encrypted: true, integrity: data.integrity, crypto: data.crypto } : {}),
      },
      url: signed.url,
    };
  });

  app.get("/v2/transfers", async (request) => {
    const authenticated = await requireAuth(request);
    const page = paginationQuery.parse(request.query);
    const settings = await getSettings(context);
    const rotationCostDisplayMicros = toDisplayAmount(settings, settings.creditCatalog.enabled ? settings.creditCatalog.fixedTransferMicros : 0);
    const items = await repository.listRecords<TransferV2>(RECORD.transfer, {
      ownerId: authenticated.user.id,
      ...page,
    });
    const [ownerDownloads, ownerHolds, ownerLedger] = await Promise.all([
      repository.listRecords<DownloadSessionV2>(RECORD.download, { ownerId: authenticated.user.id }),
      repository.listRecords<CreditHoldV2>(RECORD.hold, { ownerId: authenticated.user.id }),
      repository.listRecords<CreditLedgerEntryV2>(RECORD.ledger, { ownerId: authenticated.user.id }),
    ]);
    return paginated(
      await Promise.all(items.map(async (record) => {
        const files = (await Promise.all(record.data.fileIds.map(async (id) => {
          const file = (await repository.getRecord<StoredFileV2>(RECORD.file, id))?.data;
          return file ?? null;
        }))).filter((file): file is StoredFileV2 => Boolean(file));
        const downloads = ownerDownloads.filter((item) => item.data.transferId === record.data.id).map((item) => item.data);
        const referenceIds = new Set([record.data.id, ...files.flatMap((file) => [file.id, file.uploadId]), ...downloads.map((download) => download.id)]);
        const netLedgerMicros = ownerLedger.filter((entry) => entry.data.referenceId && referenceIds.has(entry.data.referenceId)).reduce((sum, entry) => sum + entry.data.amountMicros, 0);
        const reservedMicros = ownerHolds
          .filter((hold) => hold.data.state === "ACTIVE" && hold.data.referenceId && referenceIds.has(hold.data.referenceId))
          .reduce((sum, hold) => sum + Math.max(0, hold.data.amountMicros - hold.data.settledMicros), 0);
        const estimate = record.data.costEstimateId
          ? (await repository.getRecord<CostEstimateV2>(RECORD.estimate, record.data.costEstimateId))?.data
          : undefined;
        const consumedMicros = record.data.historicalCostMicros ?? Math.max(0, -netLedgerMicros);
        const maximumMicros = estimate?.maximumLifecycleMicros ?? record.data.historicalCostMicros ?? consumedMicros;
        return {
          ...ownerTransfer(record.data),
          rotationCostDisplayMicros,
          historicalCostDisplayMicros:
            record.data.historicalCostMicros === undefined
              ? undefined
              : toDisplayAmount(settings, record.data.historicalCostMicros),
          creditCycle: {
            consumedDisplayMicros: toDisplayAmount(settings, consumedMicros),
            reservedDisplayMicros: toDisplayAmount(settings, reservedMicros),
            maximumDisplayMicros: toDisplayAmount(settings, maximumMicros),
            remainingForecastDisplayMicros: toDisplayAmount(settings, Math.max(0, maximumMicros - consumedMicros - reservedMicros)),
            unlimitedDownloads: record.data.maxDownloads === null,
            unlimitedEstimateCount: record.data.maxDownloads === null ? settings.creditCatalog.unlimitedDownloadEstimateCount : null,
          },
          ...(record.data.guestPassId ? { guestSizeBytes: files.length ? anonymousSize(files.reduce((sum, file) => sum + file.sourceSizeBytes, 0)) : 0 } : {}),
          files: record.data.guestPassId ? [] : files.map((file) => ({ id: file.id, name: file.name, relativePath: file.relativePath, sourceSizeBytes: file.sourceSizeBytes, encrypted: file.encrypted, status: file.status })),
        };
      })),
      page,
    );
  });
  app.post("/v2/transfers", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    const result = await createTransfer(
      context,
      authenticated.user,
      createTransferV2Schema.parse(request.body),
    );
    return reply
      .code(201)
      .send({ transfer: safeTransfer(result.transfer), token: result.token });
  });
  app.post("/v2/transfers/:id/email", async (request) => {
    const { user } = await requireAuth(request, true);
    const { id } = await ownShare(context, user, idParams.parse(request.params).id);
    const result = await emailShare(context, id, shareMailSchema.parse(request.body));
    await writeAudit(context, user.id, "transfer.email", "transfer", id, { recipients: result.sent });
    return result;
  });
  app.put("/v2/transfers/:id/receipt", async (request) => {
    const { user } = await requireAuth(request, true);
    const { id } = await ownShare(context, user, idParams.parse(request.params).id);
    return { receipt: (await setReceipt(context, id, shareReceiptSchema.parse(request.body).enabled)).receipt };
  });
  // The same two actions for a guest, who holds the proof given when their share was created.
  app.post("/v2/public/transfers/:id/email", async (request) => {
    const { id } = await guestShare(context, idParams.parse(request.params).id, headerToken(request, "x-mail-token"));
    return emailShare(context, id, shareMailSchema.parse(request.body));
  });
  app.put("/v2/public/transfers/:id/receipt", async (request) => {
    const { id } = await guestShare(context, idParams.parse(request.params).id, headerToken(request, "x-mail-token"));
    return { receipt: (await setReceipt(context, id, shareReceiptSchema.parse(request.body).enabled)).receipt };
  });
  app.patch("/v2/transfers/:id", async (request) => {
    const authenticated = await requireAuth(request, true);
    const transfer = await patchTransfer(
      context,
      authenticated.user,
      idParams.parse(request.params).id,
      patchTransferV2Schema.parse(request.body),
    );
    const files = await Promise.all(
      transfer.fileIds.map(
        async (id) =>
          (await repository.getRecord<StoredFileV2>(RECORD.file, id))?.data,
      ),
    );
    const expiryDays = Math.max(
      1,
      Math.ceil(
        (new Date(transfer.expiresAt).getTime() - context.now().getTime()) /
          86_400_000,
      ),
    );
    const estimate = await createEstimate(context, authenticated.user.id, {
      files: transfer.guestPassId
        ? [{ sizeBytes: Math.min(anonymousSize(files.reduce((sum, file) => sum + (file?.sourceSizeBytes ?? 0), 0)), (await getLimits(context, authenticated.user)).maxFileSizeBytes) }]
        : files
          .filter((file): file is StoredFileV2 => Boolean(file))
          .map((file) => ({ sizeBytes: file.sourceSizeBytes })),
      expiryDays,
      maxDownloads: transfer.maxDownloads,
    });
    return {
      transfer: ownerTransfer(transfer),
      estimate: await presentCostEstimate(context, estimate),
    };
  });
  app.delete("/v2/transfers/:id", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    await revokeTransfer(
      context,
      authenticated.user.id,
      idParams.parse(request.params).id,
    );
    return reply.code(204).send();
  });
  app.post("/v2/transfers/:id/rotate-token", async (request) => {
    const authenticated = await requireAuth(request, true);
    const rotation = rotatePublicLinkTokenSchema.parse(request.body ?? {});
    const result = await rotateTransferToken(
      context,
      authenticated.user,
      idParams.parse(request.params).id,
      rotation.linkLocale,
    );
    return { transfer: safeTransfer(result.transfer), token: result.token };
  });
  app.put("/v2/transfers/:id/link-envelope", async (request) => {
    const authenticated = await requireAuth(request, true);
    const transfer = await setTransferLinkEnvelope(
      context,
      authenticated.user.id,
      idParams.parse(request.params).id,
      transferLinkEnvelopeSchema.parse(request.body).ownerWrappedToken,
    );
    return { transfer: safeTransfer(transfer) };
  });
  app.get("/v2/public/transfers/:token", async (request) =>
    publicTransfer(context, tokenParams.parse(request.params).token),
  );
  app.post("/v2/public/transfers/:token/downloads", async (request, reply) =>
    reply
      .code(201)
      .send(
        await startDownload(
          context,
          tokenParams.parse(request.params).token,
          startDownloadV2Schema.parse(request.body),
        ),
      ),
  );
  app.patch("/v2/public/transfers/:token/downloads/:id", async (request) => {
    const params = publicDownloadParams.parse(request.params);
    return {
      download: await updateDownload(
        context,
        params.token,
        params.id,
        updateDownloadV2Schema.parse(request.body),
      ),
    };
  });
  app.post(
    "/v2/public/transfers/:token/downloads/:id/complete",
    async (request, reply) => {
      const params = publicDownloadParams.parse(request.params);
      await completeDownload(context, params.token, params.id);
      return reply.code(204).send();
    },
  );
  app.post(
    "/v2/public/transfers/:token/downloads/:id/urls",
    async (request) => {
      const params = publicDownloadParams.parse(request.params);
      return refreshDownloadUrls(context, params.token, params.id);
    },
  );
  app.post(
    "/v2/public/transfers/:token/downloads/:id/fail",
    async (request, reply) => {
      const params = publicDownloadParams.parse(request.params);
      const body = z
        .object({
          offsetBytes: z.number().int().nonnegative().safe().default(0),
        })
        .parse(request.body ?? {});
      await failDownload(context, params.token, params.id, body.offsetBytes);
      return reply.code(204).send();
    },
  );

  app.get("/v2/file-requests", async (request) => {
    const authenticated = await requireAuth(request);
    const page = paginationQuery.parse(request.query);
    const items = await repository.listRecords<FileRequestV2>(
      RECORD.fileRequest,
      { ownerId: authenticated.user.id, status: ["ACTIVE", "CLOSED", "EXPIRED"], ...page },
    );
    const { retention } = await getSettings(context);
    // What each request brought in, so that its line can offer the files without being opened.
    const received = new Map<string, { files: number; bytes: number }>();
    for (const { data } of await repository.listRecords<FileRequestSubmissionV2>(RECORD.submission, { ownerId: authenticated.user.id })) {
      if (data.state !== "COMPLETED") continue;
      const total = received.get(data.requestId) ?? { files: 0, bytes: 0 };
      received.set(data.requestId, { files: total.files + data.fileIds.length, bytes: total.bytes + data.totalSizeBytes });
    }
    return paginated(
      items.map((record) => ({
        ...safeFileRequest(record.data, retention),
        receivedFileCount: received.get(record.data.id)?.files ?? 0,
        receivedBytes: received.get(record.data.id)?.bytes ?? 0,
      })),
      page,
    );
  });
  app.post("/v2/file-requests", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    const result = await createFileRequest(
      context,
      authenticated.user,
      createFileRequestV2Schema.parse(request.body),
    );
    return reply
      .code(201)
      .send({ request: safeFileRequest(result.request, (await getSettings(context)).retention), token: result.token, emailed: result.emailed });
  });
  app.patch("/v2/file-requests/:id", async (request) => {
    const authenticated = await requireAuth(request, true);
    return {
      request: safeFileRequest(
        await patchFileRequest(
          context,
          authenticated.user,
          idParams.parse(request.params).id,
          patchFileRequestV2Schema.parse(request.body),
        ),
        (await getSettings(context)).retention,
      ),
    };
  });
  app.delete("/v2/file-requests/:id", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    const requestId = idParams.parse(request.params).id;
    const deleted = await patchFileRequest(context, authenticated.user, requestId, { status: "DELETED" });
    // A deleted request leaves no screen to reach its deposits: remove them too, as expiry does.
    await removeReceivedFiles(context, deleted);
    return reply.code(204).send();
  });
  app.post("/v2/file-requests/:id/rotate-token", async (request) => {
    const authenticated = await requireAuth(request, true);
    const rotation = rotatePublicLinkTokenSchema.parse(request.body ?? {});
    const result = await rotateFileRequestToken(
      context,
      authenticated.user,
      idParams.parse(request.params).id,
      rotation.linkLocale,
    );
    return { request: safeFileRequest(result.request, (await getSettings(context)).retention), token: result.token, emailed: result.emailed };
  });
  app.get("/v2/file-requests/:id/submissions", async (request) => {
    const authenticated = await requireAuth(request);
    const requestId = idParams.parse(request.params).id;
    const requestRecord = await repository.getRecord<FileRequestV2>(
      RECORD.fileRequest,
      requestId,
    );
    if (!requestRecord || requestRecord.data.ownerId !== authenticated.user.id)
      throw new V2DomainError(
        "FILE_REQUEST_NOT_FOUND",
        "File request not found",
        404,
      );
    const items = (
      await repository.listRecords<FileRequestSubmissionV2>(RECORD.submission, {
        ownerId: authenticated.user.id,
      })
    )
      .map((record) => record.data)
      .filter((submission) => submission.requestId === requestId);
    const files = new Map<string, StoredFileV2>();
    for (const fileId of items.flatMap((submission) => submission.fileIds)) {
      const file = (await repository.getRecord<StoredFileV2>(RECORD.file, fileId))?.data;
      if (file && file.ownerId === authenticated.user.id && file.status === "AVAILABLE") files.set(fileId, file);
    }
    return {
      items: items.map((submission) => ({
        ...safeSubmission(submission),
        files: submission.fileIds.flatMap((fileId) => {
          const file = files.get(fileId);
          return file ? [{ id: file.id, name: file.name, relativePath: file.relativePath, sourceSizeBytes: file.sourceSizeBytes, encrypted: file.encrypted }] : [];
        }),
      })),
    };
  });
  app.get("/v2/public/file-requests/:token", async (request) =>
    publicFileRequest(context, tokenParams.parse(request.params).token, linkAccessToken(request)),
  );
  app.post(
    "/v2/public/file-requests/:token/submissions",
    async (request, reply) =>
      reply
        .code(201)
        .send(
          await startFileRequestSubmission(
            context,
            tokenParams.parse(request.params).token,
            startFileRequestSubmissionV2Schema.parse(request.body),
            linkAccessToken(request),
          ),
        ),
  );
  app.delete("/v2/public/file-requests/:token/submissions/:id", async (request, reply) => {
    const params = publicSubmissionParams.parse(request.params);
    await releaseFileRequestSubmission(context, params.token, params.id, headerToken(request, "x-submission-token"));
    return reply.code(204).send();
  });
  app.post(
    "/v2/public/file-requests/:token/submissions/:id/complete",
    async (request) => {
      const params = publicSubmissionParams.parse(request.params);
      const input = completeFileRequestSubmissionV2Schema.parse(request.body);
      const submissionToken = headerToken(request, "x-submission-token");
      return {
        submission: safeSubmission(
          await completeFileRequestSubmission(
            context,
            params.token,
            params.id,
            submissionToken,
            input.fileIds,
          ),
        ),
      };
    },
  );

  app.get("/v2/guest-passes", async (request) => {
    const authenticated = await requireAuth(request);
    const page = paginationQuery.parse(request.query);
    const items = await repository.listRecords<GuestPassV2>(RECORD.guestPass, {
      ownerId: authenticated.user.id,
      ...page,
    });
    const { retention } = await getSettings(context);
    return paginated(
      items.map((record) => safeGuestPass(record.data, retention)),
      page,
    );
  });
  app.post("/v2/guest-passes", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    const result = await createGuestPass(
      context,
      authenticated.user,
      createGuestPassV2Schema.parse(request.body),
    );
    return reply
      .code(201)
      .send({ pass: safeGuestPass(result.pass, (await getSettings(context)).retention), token: result.token, emailed: result.emailed });
  });
  app.patch("/v2/guest-passes/:id", async (request) => {
    const authenticated = await requireAuth(request, true);
    return {
      pass: safeGuestPass(
        await patchGuestPass(
          context,
          authenticated.user,
          idParams.parse(request.params).id,
          patchGuestPassV2Schema.parse(request.body),
        ),
        (await getSettings(context)).retention,
      ),
    };
  });
  app.delete("/v2/guest-passes/:id", async (request, reply) => {
    const authenticated = await requireAuth(request, true);
    await patchGuestPass(
      context,
      authenticated.user,
      idParams.parse(request.params).id,
      { status: "REVOKED" },
    );
    return reply.code(204).send();
  });
  app.get("/v2/public/guest-passes/:token", async (request) =>
    publicGuestPass(context, tokenParams.parse(request.params).token, linkAccessToken(request)),
  );
  for (const [path, kind] of [["file-requests", "request"], ["guest-passes", "pass"]] as const) {
    // Always the same answer: whether an address is on the list is never said.
    app.post(`/v2/public/${path}/:token/access-code`, async (request, reply) => {
      const { email } = requestLinkCodeSchema.parse(request.body);
      const link = await reservedLinkByToken(context, kind, tokenParams.parse(request.params).token);
      await requestLinkCode(context, publicLimiter, link, email);
      return reply.code(202).send({ ok: true });
    });
    app.post(`/v2/public/${path}/:token/access`, async (request) => {
      const { email, code } = verifyLinkCodeSchema.parse(request.body);
      return verifyLinkCode(context, await reservedLinkByToken(context, kind, tokenParams.parse(request.params).token), email, code);
    });
  }
  app.post("/v2/public/guest-passes/:token/claim", async (request) =>
    claimGuestPass(
      context,
      tokenParams.parse(request.params).token,
      claimGuestPassV2Schema.parse(request.body),
      linkAccessToken(request),
    ),
  );
  app.delete("/v2/public/guest-passes/:token/claim", async (request, reply) => {
    await releaseGuestClaim(context, tokenParams.parse(request.params).token, headerToken(request, "x-claim-token"));
    return reply.code(204).send();
  });
  app.post("/v2/public/guest-passes/:token/complete", async (request) => {
    const token = tokenParams.parse(request.params).token;
    const claimToken = headerToken(request, "x-claim-token");
    const result = await completeGuestPass(
      context,
      token,
      claimToken,
      completeGuestPassV2Schema.parse(request.body),
    );
    return {
      transfer: safeTransfer(result.transfer),
      token: result.token,
      recipientEmail: result.recipientEmail,
      ...(result.mailToken ? { mailToken: result.mailToken } : {}),
    };
  });

  app.get("/v2/admin/dashboard", async (request) => {
    await requireAdmin(request, "DASHBOARD_VIEW");
    return buildAdminDashboard(context);
  });
  app.get("/v2/admin/users", async (request) => {
    await requireSuperAdmin(request);
    const page = paginationQuery.parse(request.query);
    const users = await repository.listRecords<UserV2>(RECORD.user, page);
    return paginated(
      await Promise.all(
        users.map((record) => adminUserView(context, record.data)),
      ),
      page,
    );
  });
  app.post("/v2/admin/users", async (request, reply) => {
    const admin = await requireSuperAdmin(request, true);
    const input = createUserV2Schema.parse(request.body);
    const settings = await getSettings(context);
    if (input.sendWelcomeEmail && (!input.email || !settings.smtp.enabled))
      throw new V2DomainError(
        "WELCOME_EMAIL_UNAVAILABLE",
        "Welcome email requires a recipient address and an enabled email connector",
        400,
      );
    if (input.email && (await decideForAddress(context, input.email)).outcome === "REFUSED")
      throw new V2DomainError("DOMAIN_REFUSED", "This e-mail domain is refused", 409);
    const temporaryPassword =
      input.password || generateTemporaryPassphrase(settings, input.generatedSecretKind);
    const user = await createUser(context, admin.user.id, {
      ...input,
      password: temporaryPassword,
    });
    if (input.sendWelcomeEmail && !user.forcePasswordChange) {
      await patchUser(context, admin.user.id, user.id, {
        forcePasswordChange: true,
      });
      user.forcePasswordChange = true;
    }
    if (input.sendWelcomeEmail && input.email) {
      const now = context.now().toISOString();
      const job: import("@s3aled/domain").NotificationJobV2 = {
        id: `ntf_${randomUUID().replaceAll("-", "")}`,
        kind: "ACCOUNT_CREATED",
        recipient: input.email,
        language: user.preferences.locale,
        payload: {
          appName: settings.branding.appName,
          displayName: input.displayName,
          username: input.username,
          temporaryPassword,
          loginUrl: `${request.protocol}://${request.hostname}/`,
        },
        state: "PENDING",
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };
      await repository.putRecord(RECORD.notification, job.id, job, {
        ownerId: user.id,
        status: job.state,
        createdAt: now,
        updatedAt: now,
      });
    }
    return reply
      .code(201)
      .send({ user, welcomeEmailQueued: Boolean(input.sendWelcomeEmail) });
  });
  app.patch("/v2/admin/users/:id", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    return {
      user: await patchUser(
        context,
        admin.user.id,
        idParams.parse(request.params).id,
        patchUserV2Schema.parse(request.body),
      ),
    };
  });
  app.delete("/v2/admin/users/:id", async (request, reply) => {
    const admin = await requireSuperAdmin(request, true);
    await softDeleteUser(
      context,
      admin.user.id,
      idParams.parse(request.params).id,
    );
    return reply.code(204).send();
  });
  app.post("/v2/admin/users/:id/credits", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const input = creditAdjustmentSchema.parse(request.body);
    return {
      entry: await adjustCredits(
        context,
        admin.user.id,
        idParams.parse(request.params).id,
        input.operation === "SUBTRACT" ? -Math.abs(input.amountMicros) : input.amountMicros,
        input.reason,
        input.idempotencyKey,
        input.operation === "SET" ? input.amountMicros : undefined,
      ),
    };
  });
  app.post("/v2/admin/users/:id/reset-password", async (request, reply) => {
    const admin = await requireSuperAdmin(request, true);
    const input = adminResetPasswordV2Schema.parse(request.body);
    await adminResetPassword(
      context,
      admin.user.id,
      idParams.parse(request.params).id,
      input.newPassword,
      input.forceChange,
    );
    return reply.code(204).send();
  });
  app.get("/v2/admin/account-types", async (request) => {
    await requireSuperAdmin(request);
    const settings = await getSettings(context);
    return {
      items: (
        await repository.listRecords<AccountTypeV2>(RECORD.accountType)
      ).map((record) => ({
        ...record.data,
        effectiveLimits: applyLimitCeilings(
          { ...settings.defaultTransferLimits, ...record.data.limits },
          settings.globalLimitCeilings,
        ),
      })),
    };
  });
  app.put("/v2/admin/account-types/:id", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    // Built-in profiles (ADMIN, STANDARD) and custom ones: PUT creates the profile when it does not exist yet.
    const params = accountTypeParams.parse(request.params);
    const input = accountTypeSchema.parse({
      ...(request.body as object),
      id: params.id,
    });
    const existing = await repository.getRecord<AccountTypeV2>(
      RECORD.accountType,
      input.id,
    );
    if (!input.enabled) {
      const assignedActiveUsers = (
        await repository.listRecords<UserV2>(RECORD.user)
      )
        .map((record) => record.data)
        .filter(
          (user) => user.status === "ACTIVE" && user.accountTypeId === input.id,
        );
      if (assignedActiveUsers.length > 0) {
        throw new V2DomainError(
          "ACCOUNT_TYPE_IN_USE",
          "Account type cannot be disabled while active users are assigned",
          409,
          { activeUsers: assignedActiveUsers.length },
        );
      }
    }
    const now = context.now().toISOString();
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { financialProfile: _fp, ...inputRest } = input;
    const resolvedFp =
      input.financialProfile ?? existing?.data.financialProfile;
    const accountType: AccountTypeV2 = {
      ...inputRest,
      policies: input.policies as AccountTypeV2["policies"],
      automationRules:
        input.automationRules as AccountTypeV2["automationRules"],
      disabledDefaultRuleIds: input.disabledDefaultRuleIds ?? existing?.data.disabledDefaultRuleIds ?? [],
      limits: Object.fromEntries(
        Object.entries(input.limits).filter(([, value]) => value !== undefined),
      ) as Partial<import("@s3aled/contracts").LimitsV2>,
      ...(resolvedFp ? { financialProfile: resolvedFp } : {}),
      createdAt: existing?.data.createdAt ?? now,
      updatedAt: now,
    };
    const settings = await getSettings(context);
    const candidateLimits = {
      ...settings.defaultTransferLimits,
      ...accountType.limits,
    };
    const conflicts = limitCeilingConflicts(
      candidateLimits,
      settings.globalLimitCeilings,
      t("Profil {label}", { label: accountType.label }),
    );
    if (conflicts.length)
      throw new V2DomainError(
        "GLOBAL_LIMIT_CONFLICT",
        "The profile exceeds a global ceiling",
        409,
        { conflicts },
      );
    await repository.putRecord(RECORD.accountType, input.id, accountType, {
      status: input.enabled ? "ACTIVE" : "DISABLED",
      createdAt: accountType.createdAt,
      updatedAt: now,
    });
    await writeAudit(
      context,
      admin.user.id,
      "account_type.update",
      "account_type",
      input.id,
    );
    return {
      accountType: {
        ...accountType,
        effectiveLimits: applyLimitCeilings(
          candidateLimits,
          settings.globalLimitCeilings,
        ),
      },
    };
  });
  app.patch(
    "/v2/admin/account-types/:id/financial-profile",
    async (request) => {
      await requireSuperAdmin(request, true);
      const params = accountTypeParams.parse(request.params);
      const patch = patchFinancialProfileV2Schema.parse(request.body);
      const existing = await repository.getRecord<AccountTypeV2>(
        RECORD.accountType,
        params.id,
      );
      if (!existing)
        throw new V2DomainError("NOT_FOUND", "Account type not found", 404);
      const now = context.now().toISOString();
      const updated: AccountTypeV2 = {
        ...existing.data,
        financialProfile: {
          ...existing.data.financialProfile,
          ...patch,
        } as import("@s3aled/contracts").FinancialProfileV2,
        updatedAt: now,
      };
      await repository.putRecord(RECORD.accountType, params.id, updated, {
        status: updated.enabled ? "ACTIVE" : "DISABLED",
        createdAt: updated.createdAt,
        updatedAt: now,
      });
      return { financialProfile: updated.financialProfile };
    },
  );
  app.get("/v2/admin/account-types/:id/automations", async (request) => {
    await requireSuperAdmin(request);
    return automationOverview(context, accountTypeParams.parse(request.params).id);
  });
  app.post("/v2/admin/account-types/:id/automations/simulate", async (request) => {
    await requireSuperAdmin(request, true);
    const { rule } = z.object({ rule: automationRuleSchema }).parse(request.body);
    return simulateAutomationRule(context, accountTypeParams.parse(request.params).id, rule as AccountTypeV2["automationRules"][number]);
  });
  app.post("/v2/admin/account-types/:id/automations/:ruleId/retry", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const { ruleId } = z.object({ ruleId: z.string().min(1).max(128) }).parse(request.params);
    return { resumed: await retryAutomationRule(context, admin.user.id, accountTypeParams.parse(request.params).id, ruleId) };
  });
  app.delete("/v2/admin/account-types/:id", async (request, reply) => {
    const admin = await requireSuperAdmin(request, true);
    const { id } = accountTypeParams.parse(request.params);
    if (id === "ADMIN" || id === "STANDARD")
      throw new V2DomainError(
        "ACCOUNT_TYPE_PROTECTED",
        "Built-in profiles cannot be deleted",
        409,
      );
    const users = (await repository.listRecords<UserV2>(RECORD.user)).filter(
      (record) =>
        record.data.status !== "DELETED" && record.data.accountTypeId === id,
    );
    if (users.length)
      throw new V2DomainError(
        "ACCOUNT_TYPE_IN_USE",
        "Account profile is still assigned to users",
        409,
        { users: users.length },
      );
    const domains = (await listDomains(context)).filter((domain) => domain.accountTypeId === id);
    if (domains.length)
      throw new V2DomainError("ACCOUNT_TYPE_IN_USE", "Account profile is still given by a domain", 409, { domains: domains.map((domain) => domain.id) });
    await repository.deleteRecord(RECORD.accountType, id);
    await writeAudit(
      context,
      admin.user.id,
      "account_type.delete",
      "account_type",
      id,
    );
    return reply.code(204).send();
  });
  app.get("/v2/admin/settings", async (request) => {
    await requireSuperAdmin(request);
    return {
      settings: safeSettings(await getSettings(context)),
      storage: await storageSummary(context, options.config),
      setupPending: (await repository.getSetting<boolean>(SETUP_PENDING_KEY)) === true,
    };
  });
  app.post("/v2/admin/setup/complete", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    if (!connectedStorages(context).length) throw new V2DomainError("STORAGE_NOT_CONFIGURED", "Connect at least one storage first", 409);
    await repository.putSetting(SETUP_PENDING_KEY, false);
    await startInLanguage(context, currentLanguage());
    await writeAudit(context, admin.user.id, "setup.complete", "settings", "app");
    return { ok: true };
  });
  app.get("/v2/admin/storages", async (request) => {
    await requireSuperAdmin(request);
    return storagesOverview(context, options.config);
  });
  app.put("/v2/admin/storages/:id", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const { id } = storageIdParams.parse(request.params);
    const input = additionalStorageSchema.parse(request.body);
    const isMain = id === MAIN_STORAGE_ID;
    const connectors = await allStorageConnectors(context, options.config);
    const existing = connectors.find((item) => item.id === id);
    const now = context.now().toISOString();
    const connector: StorageConnectorV2 = input.kind === "LOCAL"
      ? { id, label: input.label, kind: "LOCAL", location: input.location ?? "default", folder: input.folder ?? id, folders: input.folders ?? "ACCOUNT", keepFreeBytes: input.keepFreeBytes ?? 0, createdAt: existing?.createdAt ?? now, updatedAt: now }
      : {
          id,
          label: input.label,
          kind: "S3",
          provider: input.provider ?? "CUSTOM",
          endpoint: input.endpoint ?? "",
          region: input.region ?? "auto",
          bucket: input.bucket ?? "",
          forcePathStyle: input.forcePathStyle ?? true,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
    if (connector.kind === "S3" && (!connector.endpoint || !connector.bucket))
      throw new V2DomainError("STORAGE_CONFIG_INVALID", "Endpoint and bucket are required", 400);
    // Moving a storage that still holds files would orphan them: refuse while anything references it.
    const place = (item: StorageConnectorV2) => (item.kind === "LOCAL" ? localRoot(options.config, item) : "");
    if (connector.kind === "LOCAL") {
      if (connector.location !== "default" && !options.config.localStorageLocations.some((item) => item.id === connector.location))
        throw new V2DomainError("STORAGE_LOCATION_UNKNOWN", "This location is not allowed by the server", 400);
      // Two storages in one folder would each take the other's files for leftovers.
      const inside = (left: string, right: string) => `${left}${path.sep}`.startsWith(`${right}${path.sep}`);
      if (connectors.some((item) => item.id !== id && item.kind === "LOCAL" && (inside(place(item), place(connector)) || inside(place(connector), place(item)))))
        throw new V2DomainError("STORAGE_FOLDER_TAKEN", "Another storage already uses this folder", 409);
      const backups = path.resolve(options.config.backupDirectory);
      if (inside(place(connector), backups) || inside(backups, place(connector)))
        throw new V2DomainError("STORAGE_FOLDER_TAKEN", "The backups already use this folder", 409);
    }
    const moved = existing && (existing.kind !== connector.kind || place(existing) !== place(connector) || existing.endpoint !== connector.endpoint || existing.bucket !== connector.bucket);
    if (moved && (await storageReferenceCount(context, id)) > 0)
      throw new V2DomainError("STORAGE_IN_USE", "This storage still holds files; empty it before moving it", 409);
    if (connector.kind === "S3") {
      if (input.accessKeyId || input.secretAccessKey) {
        if (!input.accessKeyId || !input.secretAccessKey)
          throw new V2DomainError("STORAGE_CREDENTIAL_PAIR_REQUIRED", "Both storage credentials are required", 400);
        await repository.putSetting(isMain ? STORAGE_SECRET_KEY : storageSecretKey(id), {
          encrypted: encryptServerSecret(JSON.stringify({ accessKeyId: input.accessKeyId, secretAccessKey: input.secretAccessKey }), options.config.sessionSecret),
          updatedAt: now,
        });
      } else if (!(await storageCredentials(context, options.config, id)))
        throw new V2DomainError("STORAGE_CREDENTIALS_REQUIRED", "Storage credentials are required", 400);
    }
    if (isMain) await repository.putSetting(STORAGE_CONFIG_KEY, connector);
    else await repository.putSetting(STORAGE_CONNECTORS_KEY, [...connectors.filter((item) => item.id !== id && item.id !== MAIN_STORAGE_ID), connector]);
    if (!existing) {
      const routing = await readStorageRouting(context);
      const known = new Set(connectors.map((item) => item.id));
      await repository.putSetting(STORAGE_ROUTING_KEY, { ...routing, order: [...routing.order.filter((item) => known.has(item)), id] });
    }
    await connectStorages();
    await writeAudit(context, admin.user.id, existing ? "storage.connector_update" : "storage.connector_create", "storage", id, { kind: connector.kind, label: connector.label });
    return storagesOverview(context, options.config);
  });
  app.delete("/v2/admin/storages/:id", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const { id } = storageIdParams.parse(request.params);
    const connectors = await allStorageConnectors(context, options.config);
    if (!connectors.some((item) => item.id === id)) throw new V2DomainError("STORAGE_UNKNOWN", "Unknown storage", 404);
    if (!connectedStorages(context).some(([other]) => other !== id)) throw new V2DomainError("STORAGE_LAST", "At least one storage must stay connected", 409);
    const references = await storageReferenceCount(context, id);
    if (references > 0)
      throw new V2DomainError("STORAGE_IN_USE", "This storage still holds files or uploads", 409, { references });
    const routing = await readStorageRouting(context);
    if (routing.order[0] === id) throw new V2DomainError("STORAGE_PRIMARY", "Choose another principal storage first", 409);
    const rule = routing.rules.find((item) => item.targets.includes(id) || item.conditions.some((condition) => condition.field === "STORAGE_FILLED" && condition.values?.includes(id)));
    if (rule) throw new V2DomainError("STORAGE_ASSIGNED", "A rule still uses this storage", 409, { rule: rule.label });
    const { [id]: _weight, ...weights } = routing.weights;
    const { [id]: _capacity, ...capacities } = routing.capacities;
    if (id === MAIN_STORAGE_ID) await repository.putSetting(STORAGE_CONFIG_KEY, { removed: true });
    else await repository.putSetting(STORAGE_CONNECTORS_KEY, connectors.filter((item) => item.id !== id && item.id !== MAIN_STORAGE_ID));
    await repository.putSetting(id === MAIN_STORAGE_ID ? STORAGE_SECRET_KEY : storageSecretKey(id), { encrypted: "", updatedAt: context.now().toISOString() });
    await repository.putSetting(STORAGE_ROUTING_KEY, { ...routing, weights, capacities, order: routing.order.filter((item) => item !== id), disabled: routing.disabled.filter((item) => item !== id) });
    await connectStorages();
    await writeAudit(context, admin.user.id, "storage.connector_delete", "storage", id);
    return storagesOverview(context, options.config);
  });
  app.put("/v2/admin/storage-routing", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const input = storageRoutingSchema.parse(request.body);
    const known = new Set((await allStorageConnectors(context, options.config)).map((item) => item.id));
    const named = [...input.disabled, ...input.rules.flatMap((rule) => [...rule.targets, ...rule.conditions.flatMap((item) => (item.field === "STORAGE_FILLED" ? item.values ?? [] : []))])];
    const unknown = [...new Set(named)].filter((id) => !known.has(id));
    if (unknown.length) throw new V2DomainError("STORAGE_UNKNOWN", "Unknown storage", 400, { unknown });
    const kept = <T,>(values: Record<string, T>) => Object.fromEntries(Object.entries(values).filter(([id]) => known.has(id)));
    const routing: StorageRoutingV2 = {
      ...input,
      order: [...new Set([...input.order, ...known])].filter((id) => known.has(id)),
      disabled: [...new Set(input.disabled)],
      weights: kept(input.weights),
      capacities: kept(input.capacities),
    };
    if (routing.order.every((id) => routing.disabled.includes(id)))
      throw new V2DomainError("STORAGE_ALL_DISABLED", "At least one storage must accept new uploads", 400);
    await repository.putSetting(STORAGE_ROUTING_KEY, routing);
    await writeAudit(context, admin.user.id, "storage.routing_update", "storage", undefined, { spread: routing.spread, order: routing.order, disabled: routing.disabled, rules: routing.rules.length });
    return storagesOverview(context, options.config);
  });
  /** Where a file would go, without sending it. */
  app.post("/v2/admin/storage-routing/test", async (request) => {
    await requireSuperAdmin(request, true);
    const { userId, ...file } = storageRoutingTestSchema.parse(request.body);
    const { storageId, rule } = await chooseStorage(context, await getUser(context, userId), file);
    return { storageId, rule: rule ? { id: rule.id, label: rule.label } : null };
  });
  /** Reads the storage named, or the principal one. */
  app.post("/v2/admin/storages/:id/test", async (request) => testStorage(request, storageIdParams.parse(request.params).id));
  app.post("/v2/admin/storage/test", async (request) => testStorage(request));
  async function testStorage(request: FastifyRequest, id?: string) {
    const admin = await requireSuperAdmin(request, true);
    const startedAt = Date.now();
    const storage = id ? storageFor(context, id) : await primaryStorage(context);
    const objects = await storage.listObjects({
      prefix: "__s3aled_connectivity_probe__",
    }).catch((error: unknown) => { throw storageTestError(error); });
    const latencyMs = Date.now() - startedAt;
    // During the installation only: files this new database does not know, left by another installation.
    const unknownFiles = (await repository.getSetting<boolean>(SETUP_PENDING_KEY)) === true && (await repository.listRecords(RECORD.file, { limit: 1 })).length === 0
      ? (await storage.listObjects({ prefix: "v2/" })).length
      : 0;
    await writeAudit(context, admin.user.id, "storage.connectivity_test", "storage", id, { latencyMs });
    return { ok: true, latencyMs, probeObjects: objects.length, unknownFiles, storage: await storageSummary(context, options.config) };
  }
  app.put("/v2/admin/settings/branding", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const branding = brandingSettingsSchema.parse(request.body);
    const updated = await updateAppSettings(context, { branding }, admin.user.id);
    for (const kind of ["logo", "favicon"] as const) {
      if ((kind === "logo" ? branding.logoMode : branding.faviconMode) !== "UPLOAD") {
        await repository.putSetting(`branding:asset:${kind}`, { ...DEFAULT_BRANDING_ASSETS[kind], updatedAt: updated.updatedAt });
      }
    }
    return {
      settings: safeSettings(updated),
    };
  });
  app.post("/v2/admin/branding/assets/:kind", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const { kind } = z
      .object({ kind: z.enum(["logo", "favicon", "pwa"]) })
      .parse(request.params);
    const input = z
      .object({
        mime: z.enum(["image/webp", "image/png", "image/jpeg"]),
        data: z.string().max(2_000_000),
      })
      .parse(request.body);
    const bytes = Buffer.from(input.data, "base64");
    const validSignature =
      input.mime === "image/png"
        ? bytes
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : input.mime === "image/jpeg"
          ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
          : bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
            bytes.subarray(8, 12).toString("ascii") === "WEBP";
    if (
      !validSignature ||
      bytes.length > 1_500_000 ||
      bytes.toString("base64") !== input.data.replace(/\s/gu, "")
    )
      throw new V2DomainError(
        "INVALID_BRANDING_ASSET",
        "Invalid or oversized branding image",
        400,
      );
    const updatedAt = context.now().toISOString();
    await repository.putSetting(`branding:asset:${kind}`, {
      ...input,
      updatedAt,
    });
    await writeAudit(
      context,
      admin.user.id,
      "branding.asset_update",
      "branding_asset",
      kind,
      { mime: input.mime, bytes: bytes.length },
    );
    return {
      url: `/v2/public/branding/assets/${kind}?v=${encodeURIComponent(updatedAt)}`,
      mime: input.mime,
      bytes: bytes.length,
    };
  });
  app.put("/v2/admin/settings/pwa", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const pwa = pwaSettingsSchema.parse(request.body);
    const updated = await updateAppSettings(context, { pwa }, admin.user.id);
    if (pwa.iconSource !== "UPLOAD") {
      await repository.putSetting("branding:asset:pwa", { ...DEFAULT_BRANDING_ASSETS.pwa, updatedAt: updated.updatedAt });
    }
    return {
      settings: safeSettings(updated),
    };
  });
  app.put("/v2/admin/settings/credits", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const current = await getSettings(context);
    const catalog = creditCatalogSchema.parse(request.body);
    return {
      settings: safeSettings(
        await updateAppSettings(
          context,
          {
            creditCatalog: {
              ...catalog,
              version: current.creditCatalog.version + 1,
              updatedAt: context.now().toISOString(),
            },
          },
          admin.user.id,
        ),
      ),
    };
  });
  app.put("/v2/admin/settings/default-limits", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const limits = limitsSchema.parse(request.body);
    return {
      settings: safeSettings(
        await updateAppSettings(
          context,
          {
            defaultTransferLimits: limits,
            // Kept as an internal compatibility mirror for route enforcement.
            // The administration exposes one authoritative set of limits.
            globalLimitCeilings: limits,
          },
          admin.user.id,
        ),
      ),
    };
  });
  app.put("/v2/admin/settings/global-limit-ceilings", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const ceilings = limitsSchema.parse(request.body);
    const current = await getSettings(context);
    const conflicts = limitCeilingConflicts(
      current.defaultTransferLimits,
      ceilings,
      "Socle commun",
    );
    for (const record of await repository.listRecords<AccountTypeV2>(
      RECORD.accountType,
    ))
      conflicts.push(
        ...limitCeilingConflicts(
          { ...current.defaultTransferLimits, ...record.data.limits },
          ceilings,
          t("Profil {label}", { label: record.data.label }),
        ),
      );
    for (const record of await repository.listRecords<UserV2>(RECORD.user)) {
      if (record.data.status === "DELETED") continue;
      const type = await repositoryAccountType(
        context,
        record.data.accountTypeId,
      );
      conflicts.push(
        ...limitCeilingConflicts(
          {
            ...current.defaultTransferLimits,
            ...(type?.limits ?? {}),
            ...record.data.limitOverrides,
          },
          ceilings,
          `Utilisateur @${record.data.username}`,
        ),
      );
    }
    if (conflicts.length)
      throw new V2DomainError(
        "GLOBAL_LIMIT_CONFLICT",
        "The new ceilings would invalidate inherited or customized values",
        409,
        { conflicts: conflicts.slice(0, 200), total: conflicts.length },
      );
    return {
      settings: safeSettings(
        await updateAppSettings(
          context,
          {
            // Backward-compatible alias: there is no longer a second,
            // independently configurable set of upper limits.
            defaultTransferLimits: ceilings,
            globalLimitCeilings: ceilings,
          },
          admin.user.id,
        ),
      ),
    };
  });
  app.put("/v2/admin/settings/features", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    return {
      settings: safeSettings(
        await updateAppSettings(
          context,
          { featureFlags: featureFlagsSchema.parse(request.body) },
          admin.user.id,
        ),
      ),
    };
  });
  app.put("/v2/admin/settings/upload-policy", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const parsed = uploadPolicySchema.parse(request.body);
    const extensionOverlap = parsed.allowedExtensions.filter((value) =>
      parsed.blockedExtensions.some(
        (blocked) => blocked.toLowerCase() === value.toLowerCase(),
      ),
    );
    const mimeOverlap = parsed.allowedMimeTypes.filter((value) =>
      parsed.blockedMimeTypes.some(
        (blocked) => blocked.toLowerCase() === value.toLowerCase(),
      ),
    );
    if (extensionOverlap.length > 0 || mimeOverlap.length > 0) {
      throw new V2DomainError(
        "UPLOAD_POLICY_CONFLICT",
        "The same file type cannot be both allowed and blocked",
        400,
        { extensions: extensionOverlap, mimeTypes: mimeOverlap },
      );
    }
    const uploadPolicy =
      parsed.fileFilterMode === "ALLOW"
        ? { ...parsed, blockedExtensions: [], blockedMimeTypes: [] }
        : parsed.fileFilterMode === "BLOCK"
          ? { ...parsed, allowedExtensions: [], allowedMimeTypes: [] }
          : {
              ...parsed,
              allowedExtensions: [],
              allowedMimeTypes: [],
              blockedExtensions: [],
              blockedMimeTypes: [],
            };
    return {
      settings: safeSettings(
        await updateAppSettings(context, { uploadPolicy }, admin.user.id),
      ),
    };
  });
  app.put("/v2/admin/settings/sharing-policy", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    return {
      settings: safeSettings(
        await updateAppSettings(
          context,
          { sharingPolicy: sharingPolicySchema.parse(request.body) },
          admin.user.id,
        ),
      ),
    };
  });
  app.put("/v2/admin/settings/customization", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    return {
      settings: safeSettings(
        await updateAppSettings(
          context,
          { userCustomization: userCustomizationSchema.parse(request.body) },
          admin.user.id,
        ),
      ),
    };
  });
  app.put("/v2/admin/settings/interface", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    return {
      settings: safeSettings(
        await updateAppSettings(
          context,
          { interfacePolicy: interfacePolicySchema.parse(request.body) },
          admin.user.id,
        ),
      ),
    };
  });
  app.put("/v2/admin/settings/operations", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    return {
      settings: safeSettings(
        await updateAppSettings(
          context,
          { operations: operationsSettingsSchema.parse(request.body) },
          admin.user.id,
        ),
      ),
    };
  });
  app.put("/v2/admin/settings/smtp", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const input = smtpSettingsSchema
      .extend({
        password: z.string().max(8192).optional(),
        accessToken: z.string().max(16384).optional(),
        refreshToken: z.string().max(16384).optional(),
        clientId: z.string().max(2048).optional(),
        clientSecret: z.string().max(8192).optional(),
        customCa: z.string().max(131072).optional(),
        clientCertificate: z.string().max(131072).optional(),
        clientPrivateKey: z.string().max(131072).optional(),
        clearSecrets: z
          .array(
            z.enum([
              "password",
              "accessToken",
              "refreshToken",
              "clientId",
              "clientSecret",
              "customCa",
              "clientCertificate",
              "clientPrivateKey",
            ]),
          )
          .max(8)
          .optional(),
      })
      .parse(request.body);
    const catalog = publicEmailProviderCatalog();
    const provider = catalog.find((item) => item.id === input.providerId);
    const mode = provider?.modes.find((item) => item.id === input.modeId);
    const providerMode = provider && mode ? { provider, mode } : undefined;
    if (!providerMode)
      throw new V2DomainError(
        "EMAIL_PROVIDER_MODE_UNKNOWN",
        "Unknown email provider or connection mode",
        400,
      );
    if (
      !providerMode.mode.implemented ||
      providerMode.mode.transport === "HTTP_API"
    ) {
      throw new V2DomainError(
        "EMAIL_TRANSPORT_NOT_IMPLEMENTED",
        "This provider mode is catalogued but not available yet",
        400,
      );
    }
    if (input.transport !== providerMode.mode.transport) {
      throw new V2DomainError(
        "EMAIL_TRANSPORT_MISMATCH",
        "The submitted transport does not match the selected provider method",
        400,
      );
    }
    const fromServer = await mailFromEnvironment(context);
    const existingSecrets = await storedEmailSecrets(context);
    const secretKeys = [
      "password",
      "accessToken",
      "refreshToken",
      "clientId",
      "clientSecret",
      "customCa",
      "clientCertificate",
      "clientPrivateKey",
    ] as const;
    const nextSecrets = { ...existingSecrets };
    for (const key of input.clearSecrets ?? []) delete nextSecrets[key];
    for (const key of secretKeys) if (input[key]) nextSecrets[key] = input[key];
    if (fromServer) throw new V2DomainError("SETTING_FROM_ENVIRONMENT", "The mail connection comes from the server", 409);
    if (
      input.enabled &&
      input.transport === "JMAP" &&
      input.authType === "OAUTH2" &&
      !nextSecrets.accessToken
    ) {
      throw new V2DomainError(
        "JMAP_BEARER_REQUIRED",
        "JMAP Bearer authentication requires an access token",
        400,
      );
    }
    const secretState = {
      passwordConfigured: Boolean(nextSecrets.password),
      oauthConfigured: Boolean(
        nextSecrets.accessToken ||
        (nextSecrets.refreshToken &&
          nextSecrets.clientId &&
          nextSecrets.clientSecret),
      ),
      customCaConfigured: Boolean(nextSecrets.customCa),
      clientCertificateConfigured: Boolean(
        nextSecrets.clientCertificate && nextSecrets.clientPrivateKey,
      ),
    };
    const smtp: AppSettingsV2["smtp"] = {
      enabled: input.enabled,
      providerId: input.providerId,
      modeId: input.modeId,
      transport: input.transport,
      host: input.host,
      port: input.port,
      secure: input.tlsMode === "IMPLICIT",
      tlsMode: input.tlsMode,
      requireTls: input.requireTls,
      rejectUnauthorized: input.rejectUnauthorized,
      allowPrivateNetwork: input.allowPrivateNetwork,
      authType: input.authType,
      username: input.username,
      ...secretState,
      fromName: input.fromName,
      fromEmail: input.fromEmail,
      replyTo: input.replyTo,
      clientHostname: input.clientHostname,
      pool: input.pool,
      maxConnections: input.maxConnections,
      maxMessagesPerConnection: input.maxMessagesPerConnection,
      connectionTimeoutMs: input.connectionTimeoutMs,
    };
    const settings = await repository.transaction(async () => {
      await repository.putSetting(EMAIL_SECRET_KEY, {
        encrypted: encryptServerSecret(
          JSON.stringify(nextSecrets),
          options.config.sessionSecret,
        ),
        updatedAt: context.now().toISOString(),
      });
      // Keep the former single-password record readable during rolling V2 upgrades.
      if (nextSecrets.password) {
        await repository.putSetting(SMTP_SECRET_KEY, {
          encrypted: encryptServerSecret(
            nextSecrets.password,
            options.config.sessionSecret,
          ),
          updatedAt: context.now().toISOString(),
        });
      }
      return updateAppSettings(context, { smtp }, admin.user.id);
    });
    invalidateSmtpTransport();
    return { settings: safeSettings(settings) };
  });
  app.get("/v2/admin/email/providers", async (request) => {
    await requireSuperAdmin(request);
    return { items: publicEmailProviderCatalog() };
  });
  app.get("/v2/admin/email/templates", async (request) => {
    await requireSuperAdmin(request);
    return { items: await listEmailTemplates(context) };
  });
  app.put("/v2/admin/email/templates/:id", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const { id } = z
      .object({ id: z.string().min(2).max(80) })
      .parse(request.params);
    const input = z
      .object({
        label: z.string().trim().min(1).max(120),
        description: z.string().trim().max(500),
        subject: z.string().trim().min(1).max(500),
        text: z.string().max(100_000),
        html: z.string().max(200_000),
      })
      .parse(request.body);
    const template = await saveEmailTemplate(context, id, input, admin.user.id);
    await writeAudit(
      context,
      admin.user.id,
      "email_template.update",
      "email_template",
      id,
      { version: template.version },
    );
    return { template };
  });
  app.post("/v2/admin/email/templates/:id/restore", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const { id } = z
      .object({ id: z.string().min(2).max(80) })
      .parse(request.params);
    const template = await restoreEmailTemplate(context, id, admin.user.id);
    await writeAudit(
      context,
      admin.user.id,
      "email_template.restore",
      "email_template",
      id,
      { version: template.version },
    );
    return { template };
  });
  app.post("/v2/admin/email/templates/:id/preview", async (request) => {
    await requireSuperAdmin(request);
    const { id } = z
      .object({ id: z.string().min(2).max(80) })
      .parse(request.params);
    const { variables, template: draftTemplate } = z
      .object({
        variables: z.record(z.union([z.string(), z.number()])).default({}),
        template: z.object({
          label: z.string().trim().min(1).max(120),
          description: z.string().trim().max(500),
          subject: z.string().trim().min(1).max(500),
          text: z.string().max(100_000),
          html: z.string().max(200_000),
        }).optional(),
      })
      .parse(request.body);
    const stored = await getEmailTemplate(context, id);
    if (draftTemplate) {
      const previewTemplate = previewEmailTemplateDraft(stored, draftTemplate);
      return renderEmailTemplate(previewTemplate, variables);
    }
    return renderEmailTemplate(stored, variables);
  });
  app.post("/v2/admin/email/templates/:id/test", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const { id } = z
      .object({ id: z.string().min(2).max(80) })
      .parse(request.params);
    const { recipient, variables } = z
      .object({
        recipient: z.string().trim().email().max(320),
        variables: z.record(z.union([z.string(), z.number()])).default({}),
      })
      .parse(request.body);
    const settings = await getSettings(context);
    if (!settings.smtp.enabled)
      throw new V2DomainError(
        "EMAIL_CONNECTOR_NOT_CONFIGURED",
        "The email connector must be enabled before sending a template test",
        400,
      );
    const message = renderEmailTemplate(await getEmailTemplate(context, id), {
      appName: settings.branding.appName,
      websiteUrl: context.config.appOrigin,
      ...variables,
    });
    await sendSmtpMessage(context, settings.smtp, { recipient, ...message });
    await writeAudit(
      context,
      admin.user.id,
      "email_template.test",
      "email_template",
      id,
      { recipientDomain: recipient.split("@").at(-1) },
    );
    return { ok: true };
  });
  app.post("/v2/admin/smtp/test", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const settings = await getSettings(context);
    if (!settings.smtp.host)
      throw new V2DomainError(
        "EMAIL_CONNECTOR_NOT_CONFIGURED",
        "The email connector endpoint is not configured",
        400,
      );
    const result = await testSmtpConnection(context, settings.smtp);
    await writeAudit(
      context,
      admin.user.id,
      "smtp.connectivity_test",
      "smtp",
      settings.smtp.host,
      {
        latencyMs: result.latencyMs,
        providerId: settings.smtp.providerId,
        modeId: settings.smtp.modeId,
      },
    );
    return { ...result, secretState: await emailSecretState(context) };
  });
  app.post("/v2/admin/smtp/test-message", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const { recipient } = z
      .object({ recipient: z.string().trim().email().max(320) })
      .parse(request.body);
    const settings = await getSettings(context);
    if (
      !settings.smtp.enabled ||
      !settings.smtp.host ||
      !settings.smtp.fromEmail
    )
      throw new V2DomainError(
        "EMAIL_CONNECTOR_NOT_CONFIGURED",
        "The email connector must be enabled and configured",
        400,
      );
    const result = await sendSmtpTestMessage(context, settings.smtp, recipient);
    await writeAudit(
      context,
      admin.user.id,
      "smtp.test_message",
      "smtp",
      settings.smtp.host,
      {
        latencyMs: result.latencyMs,
        recipientDomain: recipient.split("@").at(-1),
      },
    );
    return result;
  });
  app.put("/v2/admin/settings/security", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    return {
      settings: safeSettings(
        await updateAppSettings(
          context,
          { security: securitySettingsSchema.parse(request.body) },
          admin.user.id,
        ),
      ),
    };
  });
  app.put("/v2/admin/settings/retention", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    return {
      settings: safeSettings(
        await updateAppSettings(
          context,
          { retention: retentionSettingsSchema.parse(request.body) },
          admin.user.id,
        ),
      ),
    };
  });
  app.put("/v2/admin/settings/default-financial-profile", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    return {
      settings: safeSettings(
        await updateAppSettings(
          context,
          { defaultFinancialProfile: financialProfileV2Schema.parse(request.body) },
          admin.user.id,
        ),
      ),
    };
  });
  app.put("/v2/admin/settings/default-automations", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const rules = z.array(automationRuleSchema).max(50).parse(request.body);
    if (rules.some((rule) => rule.actions.some((action) => action.type !== "SEND_EMAIL" && action.type !== "SEND_THRESHOLD_ALERT")))
      throw new V2DomainError("COMMON_RULE_MONEY_FORBIDDEN", "Common rules cannot move money", 400);
    if (new Set(rules.map((rule) => rule.id)).size !== rules.length)
      throw new V2DomainError("AUTOMATION_RULE_DUPLICATE", "Two rules share the same identifier", 400);
    return {
      settings: safeSettings(
        await updateAppSettings(context, { defaultAutomationRules: rules as AccountTypeV2["automationRules"] }, admin.user.id),
      ),
    };
  });
  app.put("/v2/admin/settings/credit-automation", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    return {
      settings: safeSettings(
        await updateAppSettings(
          context,
          { creditAutomation: creditAutomationSchema.parse(request.body) },
          admin.user.id,
        ),
      ),
    };
  });
  app.get("/v2/admin/limit-requests", async (request) => {
    await requireSuperAdmin(request);
    const items = await repository.listRecords<
      import("@s3aled/domain").LimitIncreaseRequestV2
    >(RECORD.limitRequest, { limit: 1_000 });
    return { items: items.map((record) => record.data) };
  });
  app.post("/v2/admin/limit-requests/:id/review", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    return {
      request: await reviewLimitIncreaseRequest(
        context,
        admin.user.id,
        idParams.parse(request.params).id,
        reviewLimitIncreaseRequestSchema.parse(request.body),
      ),
    };
  });
  app.get("/v2/admin/notifications", async (request) => {
    await requireAdmin(request, "NOTIFICATIONS_VIEW");
    const page = paginationQuery.parse(request.query);
    const items = await repository.listRecords<
      import("@s3aled/domain").NotificationJobV2
    >(RECORD.notification, page);
    return paginated(
      items.map((record) => safeNotification(record.data)),
      page,
    );
  });
  app.post("/v2/admin/notifications/process", async (request) => {
    await requireAdmin(request, "NOTIFICATIONS_PROCESS", true);
    return processNotificationQueue(context);
  });
  app.post("/v2/admin/maintenance/run", async (request) => {
    await requireAdmin(request, "MAINTENANCE_RUN", true);
    return {
      ...(await runMaintenance(context)),
      orphanCleanup: await runOrphanCleanup(context),
    };
  });
  app.get("/v2/admin/backups", async (request) => {
    await requireSuperAdmin(request);
    return backupOverview(context);
  });
  app.put("/v2/admin/backups", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    const input = z.object({ enabled: z.boolean(), targets: z.array(z.string().max(40)).max(50), publicKey: z.string().max(4096).optional() }).parse(request.body);
    await configureBackups(context, input);
    await writeAudit(context, admin.user.id, "backup.configure", "backup", undefined, { enabled: input.enabled, targets: input.targets, newKey: Boolean(input.publicKey) });
    return backupOverview(context);
  });
  app.post("/v2/admin/backups/run", async (request) => {
    const admin = await requireSuperAdmin(request, true);
    await runBackup(context, true);
    await writeAudit(context, admin.user.id, "backup.run", "backup");
    return backupOverview(context);
  });
  app.get("/v2/admin/audit", async (request) => {
    const authenticated = await requireAdmin(request, "AUDIT_VIEW");
    const { limit, offset, ...filter } = auditQuery.parse(request.query);
    const { items, facets } = await readAudit(context, authenticated.user, filter);
    return {
      items: items.slice(offset, offset + limit),
      facets,
      page: { limit, offset, total: items.length, nextOffset: offset + limit < items.length ? offset + limit : null },
    };
  });
  app.get("/v2/admin/audit/export", async (request) => {
    const authenticated = await requireAdmin(request, "AUDIT_VIEW");
    const { items: events } = await readAudit(context, authenticated.user, auditQuery.omit({ limit: true, offset: true }).parse(request.query));
    const csv = [
      "date,acteur,action,ressource,identifiant_ressource,details",
      ...events.map((event) =>
        [
          event.createdAt,
          event.actor.displayName,
          event.actionLabel,
          event.targetName ? `${event.targetLabel} : ${event.targetName}` : event.targetLabel,
          event.targetId ?? "",
          JSON.stringify(event.metadata),
        ]
          .map(csvCell)
          .join(","),
      ),
    ].join("\n");
    await writeAudit(
      context,
      authenticated.user.id,
      "audit.export",
      "audit",
      undefined,
      { rows: events.length },
    );
    return {
      filename: `s3aled-audit-${context.now().toISOString().slice(0, 10)}.csv`,
      csv,
      rows: events.length,
    };
  });

  if (options.config.webRoot) registerWebFiles(app, options.config.webRoot);
  return app;
}

async function authenticateRequest(
  context: V2Context,
  request: FastifyRequest,
  mutate: boolean,
): Promise<AuthenticatedV2> {
  const token = parseCookieHeader(request.headers.cookie).s3aled_session;
  if (!token)
    throw new V2DomainError("AUTH_REQUIRED", "Authentication is required", 401);
  const authenticated = await authenticateSession(context, token);
  if (mutate)
    verifyCsrf(
      context,
      authenticated.session,
      stringHeader(request.headers["x-csrf-token"]),
    );
  return authenticated;
}

async function optionalAuthentication(
  context: V2Context,
  request: FastifyRequest,
): Promise<AuthenticatedV2 | undefined> {
  const token = parseCookieHeader(request.headers.cookie).s3aled_session;
  if (!token) return undefined;
  return authenticateSession(context, token).catch(() => undefined);
}

async function authorizedUpload(
  context: V2Context,
  request: FastifyRequest,
  uploadId: string,
  publicLimiter: FixedWindowRateLimiter,
): Promise<UploadSessionV2> {
  const record = await context.repository.getRecord<UploadSessionV2>(
    RECORD.upload,
    uploadId,
  );
  if (!record)
    throw new V2DomainError("UPLOAD_NOT_FOUND", "Upload not found", 404);
  const authenticated = await optionalAuthentication(context, request);
  // A deposit (file request, guest pass) is authorised by its upload token alone, even when the owner sends it from
  // their own signed-in browser: the token travels in a custom header, so the session's CSRF check does not apply.
  const ownSession = authenticated?.user.id === record.data.ownerId
    && record.data.sourceKind !== "GUEST_PASS"
    && !(record.data.sourceKind !== "ACCOUNT" && stringHeader(request.headers["x-upload-token"]));
  if (authenticated && ownSession) {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      verifyCsrf(
        context,
        authenticated.session,
        stringHeader(request.headers["x-csrf-token"]),
      );
      await assertUserMutationAllowed(context);
    }
    return getUpload(context, uploadId, authenticated.user.id);
  }
  const token = stringHeader(request.headers["x-upload-token"]);
  if (
    !token ||
    !verifyOpaqueToken(
      token,
      record.data.accessTokenHash,
      context.config.tokenPepper,
    )
  )
    throw new V2DomainError(
      "UPLOAD_ACCESS_DENIED",
      "Upload authorization is invalid",
      403,
    );
  if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method))
    await enforcePublicMutation(context, publicLimiter, request);
  return record.data;
}

async function presentCostEstimate(
  context: V2Context,
  estimate: import("@s3aled/domain").CostEstimateV2,
) {
  const settings = await getSettings(context);
  const display = (value: number) => toDisplayAmount(settings, value);
  return {
    ...estimate,
    uploadMicros: display(estimate.uploadMicros),
    storageMicros: display(estimate.storageMicros),
    maximumDownloadMicros: display(estimate.maximumDownloadMicros),
    downloadDiscountMicros: display(estimate.downloadDiscountMicros),
    operationMicros: display(estimate.operationMicros),
    fixedMicros: display(estimate.fixedMicros),
    immediateMicros: display(estimate.immediateMicros),
    maximumLifecycleMicros: display(estimate.maximumLifecycleMicros),
    refundableStorageMicros: display(estimate.refundableStorageMicros),
    display: publicCreditCatalog(settings.creditCatalog),
  };
}

function toDisplayAmount(settings: AppSettingsV2, value: number): number {
  if (settings.creditCatalog.displayMode === "HIDDEN") return 0;
  return roundDisplayCreditMicros(
    settings.creditCatalog.displayMode === "TOKENS"
      ? Math.round((value / settings.creditCatalog.microsPerToken) * 1_000_000)
      : value,
  );
}

/** A single operation is not rounded up: a tiny charge would read 0 and a tiny refund a whole cent. */
function toExactDisplayAmount(settings: AppSettingsV2, value: number): number {
  const { displayMode, microsPerToken } = settings.creditCatalog;
  if (displayMode === "HIDDEN") return 0;
  return displayMode === "TOKENS" ? Math.round((value / microsPerToken) * 1_000_000) : value;
}

function safeTransfer(transfer: TransferV2) {
  const { tokenHash: _token, passwordHash: _password, guestMailTokenHash: _mail, ...safe } = transfer;
  return safe;
}
/** What the account owner sees. A guest's share shows its state only: no file, message, key or exact weight. */
function ownerTransfer(transfer: TransferV2) {
  const safe = safeTransfer(transfer);
  if (!transfer.guestPassId) return safe;
  const { message: _message, shareWrappedCek: _cek, wrappedFileKeys: _keys, ownerWrappedShareSecret: _secret, ownerWrappedToken: _link, guestReceiptEmail: _email, receipt: _receipt, emailedCount: _emailed, ...visible } = safe;
  return { ...visible, fileIds: [] };
}
type Retention = AppSettingsV2["retention"];
function safeFileRequest(request: FileRequestV2, retention: Retention) {
  const { tokenHash: _token, ...safe } = request;
  return { ...safe, filesDeleteAt: filesDeleteAt(request), removedAt: fileRequestRemovedAt(request, retention) };
}
function safeGuestPass(pass: GuestPassV2, retention: Retention) {
  const { tokenHash: _token, claimTokenHash: _claim, claimedEmail: _email, claimedFileCount: _files, claimedTotalSizeBytes, ...safe } = pass;
  return { ...safe, removedAt: guestPassRemovedAt(pass, retention), ...(claimedTotalSizeBytes ? { claimedTotalSizeBytes: anonymousSize(claimedTotalSizeBytes) } : {}) };
}
function safeSubmission(submission: FileRequestSubmissionV2) {
  const { tokenHash: _token, ...safe } = submission;
  return safe;
}
function paginated<T>(items: T[], page: { limit: number; offset: number }) {
  return {
    items,
    page: {
      limit: page.limit,
      offset: page.offset,
      nextOffset: items.length === page.limit ? page.offset + page.limit : null,
    },
  };
}
function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}
function safeSettings(settings: AppSettingsV2) {
  return settings;
}

function isPasswordChangeExemptRoute(method: string, url: string): boolean {
  const path = url.split("?", 1)[0];
  return (
    path === "/v2/auth/me" ||
    path === "/v2/auth/logout" ||
    path === "/v2/auth/change-password" ||
    path === "/v2/me/interface-config" ||
    // Reading the owner's encrypted keys is part of changing the password; writing them is not.
    (path === "/v2/me/key-vault" && method === "GET")
  );
}

function safeNotification(job: import("@s3aled/domain").NotificationJobV2) {
  return {
    ...job,
    payload: Object.fromEntries(
      Object.entries(job.payload).filter(
        ([key]) => !SECRET_PAYLOAD_KEY.test(key),
      ),
    ),
  };
}

async function adminUserView(context: V2Context, user: UserV2) {
  const {
    passwordHash: _passwordHash,
    ownerKeyVault: _ownerKeyVault,
    ownerKeyRecovery: _ownerKeyRecovery,
    twoFactor,
    twoFactorPending: _twoFactorPending,
    ...safe
  } = user;
  const [effectiveCtx, settings, accountType] = await Promise.all([
    getEffectiveContext(context, user).catch(() => null),
    getSettings(context),
    repositoryAccountType(context, user.accountTypeId),
  ]);
  const limitSources = Object.fromEntries(
    Object.keys(settings.defaultTransferLimits).map((key) => [
      key,
      Object.prototype.hasOwnProperty.call(user.limitOverrides, key)
        ? "USER"
        : Object.prototype.hasOwnProperty.call(accountType?.limits ?? {}, key)
          ? "PROFILE"
          : "BASE",
    ]),
  );
  return {
    ...safe,
    effectiveLimits: effectiveCtx,
    baseLimits: settings.defaultTransferLimits,
    ceilingLimits: settings.globalLimitCeilings,
    profileLimits: accountType?.limits ?? {},
    profilePolicies: accountType?.policies ?? {},
    effectivePolicies: effectiveCtx,
    limitSources,
    ownerKeyVaultConfigured: Boolean(user.ownerKeyVault),
    twoFactorEnabled: Boolean(twoFactor),
    linkedConnectors: (await context.repository.listRecords<ExternalIdentityV2>(RECORD.externalIdentity, { ownerId: user.id })).map((record) => record.data.connectorId),
  };
}

async function repositoryAccountType(context: V2Context, id: string) {
  return (
    await context.repository.getRecord<AccountTypeV2>(RECORD.accountType, id)
  )?.data;
}

function limitCeilingConflicts(
  values: import("@s3aled/contracts").LimitsV2,
  ceilings: import("@s3aled/contracts").LimitsV2,
  owner: string,
) {
  const conflicts: Array<{
    owner: string;
    field: string;
    value: unknown;
    ceiling: unknown;
  }> = [];
  for (const key of Object.keys(values) as Array<
    keyof import("@s3aled/contracts").LimitsV2
  >) {
    const value = values[key];
    const ceiling = ceilings[key];
    if (
      (typeof value === "number" &&
        typeof ceiling === "number" &&
        value > ceiling) ||
      (value === null && typeof ceiling === "number") ||
      (value === true && ceiling === false)
    )
      conflicts.push({ owner, field: key, value, ceiling });
  }
  return conflicts;
}

function enforceLoginRateLimit(
  attempts: Map<string, { count: number; resetAt: number }>,
  address: string,
  security: AppSettingsV2["security"],
): void {
  const current = attempts.get(address);
  if (
    current &&
    current.resetAt > Date.now() &&
    current.count >= security.maxLoginAttempts
  ) {
    throw new V2DomainError(
      "LOGIN_RATE_LIMITED",
      "Too many login attempts",
      429,
    );
  }
  if (current && current.resetAt <= Date.now()) attempts.delete(address);
}
function recordLoginFailure(
  attempts: Map<string, { count: number; resetAt: number }>,
  address: string,
  security: AppSettingsV2["security"],
): boolean {
  const current = attempts.get(address);
  const count = current && current.resetAt > Date.now() ? current.count + 1 : 1;
  attempts.set(address, {
    count,
    resetAt:
      current && current.resetAt > Date.now()
        ? current.resetAt
        : Date.now() + security.loginWindowMinutes * 60_000,
  });
  return count === security.maxLoginAttempts;
}

function generateTemporaryPassphrase(
  settings: AppSettingsV2,
  requestedKind?: "CLASSIC" | "PASSPHRASE",
) {
  const french = [
    "abricot",
    "brume",
    "cascade",
    "dune",
    "etoile",
    "foret",
    "galet",
    "horizon",
    "iris",
    "jardin",
    "kiwi",
    "lumiere",
    "miel",
    "nuage",
    "ocean",
    "plume",
    "riviere",
    "soleil",
    "tulipe",
    "vallee",
    "zephyr",
  ];
  const english = [
    "amber",
    "breeze",
    "canyon",
    "dawn",
    "ember",
    "forest",
    "garden",
    "harbor",
    "island",
    "jungle",
    "lantern",
    "meadow",
    "night",
    "ocean",
    "pebble",
    "river",
    "silver",
    "thunder",
    "violet",
    "willow",
  ];
  const policy = settings.security;
  const kind =
    policy.passwordMode === "BOTH"
      ? (requestedKind ?? "PASSPHRASE")
      : policy.passwordMode;
  if (kind === "CLASSIC") {
    const groups = [
      "ABCDEFGHJKLMNPQRSTUVWXYZ",
      "abcdefghijkmnopqrstuvwxyz",
      "23456789",
      "!@#$%*-_",
    ];
    const required = [
      policy.requirePasswordUppercase
        ? groups[0]![randomInt(groups[0]!.length)]
        : "",
      policy.requirePasswordLowercase
        ? groups[1]![randomInt(groups[1]!.length)]
        : "",
      policy.requirePasswordNumber
        ? groups[2]![randomInt(groups[2]!.length)]
        : "",
      policy.requirePasswordSymbol
        ? groups[3]![randomInt(groups[3]!.length)]
        : "",
    ].filter(Boolean);
    const alphabet = groups.join("");
    const length = Math.min(
      policy.maxAccountPasswordLength,
      Math.max(policy.minAccountPasswordLength, 20, required.length),
    );
    const characters = [
      ...required,
      ...Array.from(
        { length: length - required.length },
        () => alphabet[randomInt(alphabet.length)]!,
      ),
    ];
    for (let index = characters.length - 1; index > 0; index -= 1) {
      const target = randomInt(index + 1);
      [characters[index], characters[target]] = [
        characters[target]!,
        characters[index]!,
      ];
    }
    return characters.join("");
  }
  const words = [
    ...(policy.passphraseDictionaries.includes("FR") ? french : []),
    ...(policy.passphraseDictionaries.includes("EN") ? english : []),
    ...(policy.passphraseDictionaries.includes("CUSTOM")
      ? policy.customPassphraseWords
      : []),
  ];
  const dictionary = words.length >= 20 ? words : french;
  const selected = Array.from(
    { length: policy.passphraseDefaultWords },
    () => dictionary[randomInt(dictionary.length)]!,
  );
  while (
    selected.join(policy.passphraseSeparator).length <
      policy.passphraseMinimumLength &&
    selected.length < policy.passphraseMaximumWords
  )
    selected.push(dictionary[randomInt(dictionary.length)]!);
  return selected.join(policy.passphraseSeparator);
}

async function enforcePublicMutation(
  context: V2Context,
  limiter: FixedWindowRateLimiter,
  request: FastifyRequest,
): Promise<void> {
  await assertUserMutationAllowed(context);
  const settings = await getSettings(context);
  limiter.enforce(
    `public:${request.ip}`,
    settings.security.publicMutationLimitPerMinute,
    60_000,
  );
}

function createRepository(config: ServerConfig): V2Repository {
  if (config.databaseDriver === "postgresql") {
    if (!config.databaseUrl)
      throw new Error("DATABASE_URL is required for PostgreSQL");
    return new PostgresV2Repository(config.databaseUrl);
  }
  return new SqliteV2Repository(config.sqlitePath);
}
function createStorage(config: ServerConfig): ObjectStoragePort {
  if (!isStorageConfigured(config)) return new UnconfiguredStorage();
  return new S3ObjectStorage({
    endpoint: config.s3Endpoint!,
    region: config.s3Region,
    bucket: config.s3Bucket!,
    accessKeyId: config.s3AccessKeyId!,
    secretAccessKey: config.s3SecretAccessKey!,
    forcePathStyle: config.s3ForcePathStyle,
  });
}
function isStorageConfigured(config: ServerConfig): boolean {
  return Boolean(
    config.s3Endpoint &&
    config.s3Bucket &&
    config.s3AccessKeyId &&
    config.s3SecretAccessKey,
  );
}
/** The storage with the id "main": its former shape had neither kind nor label. */
type StorageConnectorConfig = Partial<Omit<StorageConnectorV2, "id">> & { removed?: boolean };
const STORAGE_CONFIG_KEY = "connector:storage:config";
const STORAGE_SECRET_KEY = "connector:storage:secret";
async function storedStorageConfig(
  context: V2Context,
  config: ServerConfig,
): Promise<StorageConnectorConfig | undefined> {
  const stored =
    await context.repository.getSetting<StorageConnectorConfig>(
      STORAGE_CONFIG_KEY,
    );
  if (stored) return stored;
  if (!config.s3Endpoint || !config.s3Bucket) return undefined;
  return {
    kind: "S3",
    provider: "CUSTOM",
    endpoint: config.s3Endpoint,
    region: config.s3Region,
    bucket: config.s3Bucket,
    forcePathStyle: config.s3ForcePathStyle,
    updatedAt: context.now().toISOString(),
  };
}
async function storageCredentials(context: V2Context, config: ServerConfig, id = MAIN_STORAGE_ID) {
  const stored = await context.repository.getSetting<{ encrypted: string }>(
    id === MAIN_STORAGE_ID ? STORAGE_SECRET_KEY : storageSecretKey(id),
  );
  if (stored?.encrypted)
    return JSON.parse(
      decryptServerSecret(stored.encrypted, config.sessionSecret),
    ) as { accessKeyId: string; secretAccessKey: string };
  // The environment only knows the first storage.
  return id === MAIN_STORAGE_ID && config.s3AccessKeyId && config.s3SecretAccessKey
    ? {
        accessKeyId: config.s3AccessKeyId,
        secretAccessKey: config.s3SecretAccessKey,
      }
    : undefined;
}
async function createConfiguredStorage(
  context: V2Context,
  config: ServerConfig,
): Promise<ObjectStoragePort> {
  const [connector, credentials] = await Promise.all([
    storedStorageConfig(context, config),
    storageCredentials(context, config),
  ]);
  if (connector?.kind === "LOCAL") return localStorage(config, { ...connector, id: MAIN_STORAGE_ID });
  if (!connector?.endpoint || !connector.bucket || !credentials) return new UnconfiguredStorage();
  return new S3ObjectStorage({ endpoint: connector.endpoint, bucket: connector.bucket, region: connector.region ?? "auto", forcePathStyle: connector.forcePathStyle ?? true, ...credentials });
}
type LocalPlace = Pick<StorageConnectorV2, "id" | "location" | "folder" | "folders" | "keepFreeBytes">;
function localRoot(config: ServerConfig, connector: LocalPlace): string {
  const base = config.localStorageLocations.find((item) => item.id === connector.location)?.path ?? config.localStorageRoot;
  return path.resolve(base, ...(connector.folder ?? connector.id).split("/"));
}
function localStorage(config: ServerConfig, connector: LocalPlace) {
  // A location the server no longer allows must not silently become another folder.
  if (connector.location && connector.location !== "default" && !config.localStorageLocations.some((item) => item.id === connector.location)) return new UnconfiguredStorage();
  return new LocalObjectStorage(connector.id, localRoot(config, connector), config.apiOrigin, createHash("sha256").update(`local-storage:${config.sessionSecret}`).digest("hex"), { ...(connector.folders ? { folders: connector.folders } : {}), ...(connector.keepFreeBytes ? { keepFreeBytes: connector.keepFreeBytes } : {}) });
}
/** Every storage of the list, the first one included, without its secrets. */
async function allStorageConnectors(context: V2Context, config: ServerConfig): Promise<StorageConnectorV2[]> {
  const [main, others] = await Promise.all([storedStorageConfig(context, config), readStorageConnectors(context)]);
  if (!main || main.removed) return others;
  const { removed: _removed, ...connector } = main;
  const kind = connector.kind ?? "S3";
  return [{ ...connector, id: MAIN_STORAGE_ID, kind, label: connector.label ?? (kind === "LOCAL" ? t("Disque du serveur") : connector.bucket ?? t("Stockage")), createdAt: connector.createdAt ?? "", updatedAt: connector.updatedAt ?? "" }, ...others];
}
/** Builds the extra storages (S3 or local) from the stored connectors; one that cannot be built is left out. */
async function createAdditionalStorages(context: V2Context, config: ServerConfig): Promise<Map<string, ObjectStoragePort>> {
  const storages = new Map<string, ObjectStoragePort>();
  for (const connector of await readStorageConnectors(context)) {
    if (connector.kind === "LOCAL") {
      const storage = localStorage(config, connector);
      if (storage instanceof LocalObjectStorage) storages.set(connector.id, storage);
      continue;
    }
    const secret = await context.repository.getSetting<{ encrypted: string }>(storageSecretKey(connector.id));
    if (!secret?.encrypted || !connector.endpoint || !connector.bucket) continue;
    const credentials = JSON.parse(decryptServerSecret(secret.encrypted, config.sessionSecret)) as { accessKeyId: string; secretAccessKey: string };
    storages.set(connector.id, new S3ObjectStorage({
      endpoint: connector.endpoint,
      region: connector.region ?? "auto",
      bucket: connector.bucket,
      forcePathStyle: connector.forcePathStyle ?? true,
      ...credentials,
    }));
  }
  return storages;
}

const diskRoom = async (storage: ObjectStoragePort | undefined) => (storage instanceof LocalObjectStorage ? storage.freeBytes().catch(() => null) : null);
/** Everything the storage page needs: connectors, usage, routing. Never returns secrets. */
async function storagesOverview(context: V2Context, config: ServerConfig) {
  const [connectors, routing, usage] = await Promise.all([allStorageConnectors(context, config), readStorageRouting(context), storageUsage(context)]);
  const connected = new Map(connectedStorages(context));
  const custom = await context.repository.getSetting<StorageConnectorConfig>(STORAGE_CONFIG_KEY);
  return {
    locations: [{ id: "default", path: path.resolve(config.localStorageRoot) }, ...config.localStorageLocations.map((item) => ({ id: item.id, path: path.resolve(item.path) }))],
    storages: await Promise.all(connectors.map(async (connector) => ({
      ...connector,
      connected: connected.has(connector.id),
      // The first storage may come entirely from the server's own settings.
      fromEnvironment: connector.id === MAIN_STORAGE_ID && !custom,
      ...(connector.kind === "LOCAL" ? { folder: connector.folder ?? connector.id, path: localRoot(config, connector), freeBytes: await diskRoom(connected.get(connector.id)) } : {}),
      credentialsConfigured: connector.kind === "LOCAL" || Boolean(await storageCredentials(context, config, connector.id)),
      ...(usage.get(connector.id) ?? { bytes: 0, files: 0, uploads: 0, reserved: 0 }),
    }))),
    routing,
  };
}

/** The principal storage, in short: what the administration needs to know everywhere. */
async function storageSummary(context: V2Context, config: ServerConfig) {
  const [connectors, routing] = await Promise.all([allStorageConnectors(context, config), readStorageRouting(context)]);
  const connector = connectors.find((item) => item.id === routing.order[0]) ?? connectors[0];
  return {
    configured: Boolean(connector && connectedStorages(context).some(([id]) => id === connector.id)),
    kind: connector?.kind ?? null,
    label: connector?.label ?? null,
    provider: connector?.provider ?? null,
    endpoint: connector?.endpoint ?? null,
    bucket: connector?.bucket ?? null,
  };
}

const linkAccessToken = (request: FastifyRequest) => stringHeader(request.headers["x-link-access"]);
function headerToken(request: FastifyRequest, name: string): string {
  const value = stringHeader(request.headers[name]);
  if (!value)
    throw new V2DomainError(
      "TOKEN_REQUIRED",
      `${name} header is required`,
      401,
    );
  return value;
}
function stringHeader(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

class UnconfiguredStorage implements ObjectStoragePort {
  private unavailable(): never {
    throw new V2DomainError(
      "STORAGE_NOT_CONFIGURED",
      "S3/R2 storage is not configured",
      503,
    );
  }
  createPresignedPutUrl(_input: {
    objectKey: string;
    contentType: string;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<PresignedUrl> {
    return Promise.reject(this.unavailable());
  }
  createPresignedGetUrl(_input: {
    objectKey: string;
    expiresInSeconds: number;
    responseContentDisposition?: string;
  }): Promise<PresignedUrl> {
    return Promise.reject(this.unavailable());
  }
  headObject(_input: { objectKey: string }): Promise<ObjectMetadata> {
    return Promise.reject(this.unavailable());
  }
  createMultipartUpload(_input: {
    objectKey: string;
    contentType: string;
  }): Promise<{ multipartUploadId: string }> {
    return Promise.reject(this.unavailable());
  }
  createPresignedUploadPartUrl(_input: {
    objectKey: string;
    multipartUploadId: string;
    partNumber: number;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<PresignedUrl> {
    return Promise.reject(this.unavailable());
  }
  completeMultipartUpload(_input: {
    objectKey: string;
    multipartUploadId: string;
    parts: Array<{ partNumber: number; etag: string }>;
  }): Promise<void> {
    return Promise.reject(this.unavailable());
  }
  abortMultipartUpload(_input: {
    objectKey: string;
    multipartUploadId: string;
  }): Promise<void> {
    return Promise.reject(this.unavailable());
  }
  listObjects(_input?: { prefix?: string }): Promise<StoredObject[]> {
    return Promise.reject(this.unavailable());
  }
  deleteObject(_input: { objectKey: string }): Promise<void> {
    return Promise.reject(this.unavailable());
  }
}

export { InMemoryV2Repository };

/** Says why a storage refused the connection test. The provider's own message may name keys: it stays out of the answer. */
function storageTestError(error: unknown): V2DomainError {
  if (error instanceof V2DomainError) return error;
  const { name, $metadata } = (error ?? {}) as { name?: string; $metadata?: { httpStatusCode?: number } };
  if (name === "NoSuchBucket" || $metadata?.httpStatusCode === 404)
    return new V2DomainError("STORAGE_BUCKET_NOT_FOUND", "The storage has no such bucket", 400);
  if ($metadata?.httpStatusCode === 401 || $metadata?.httpStatusCode === 403)
    return new V2DomainError("STORAGE_ACCESS_DENIED", "The storage refused these credentials", 400);
  return new V2DomainError("STORAGE_UNREACHABLE", "The storage did not answer the connection test", 400);
}
