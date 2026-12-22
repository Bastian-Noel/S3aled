import type {
  AdminPermissionV2,
  BrandingSettingsV2,
  CreditAutomationV2,
  CreditCatalogV2,
  FeatureFlagsV2,
  FinancialProfileV2,
  InterfacePolicyV2,
  LimitsV2,
  OperationsSettingsV2,
  ProfileAutomationRuleV2,
  PwaSettingsV2,
  RetentionSettingsV2,
  SecuritySettingsV2,
  SharingPolicyV2,
  SmtpSettingsV2,
  UploadPolicyV2,
  UserCustomizationV2,
  UserPreferencesV2,
  ParameterCatalogEntry,
  ParameterGroup,
} from "@s3aled/contracts";
import {
  changeSessionAccountPassword,
  login,
  transport,
  type CreditDisplay,
  type CreditStatus,
  type InterfaceConfig,
  type PasswordPolicy,
  type PublicUser,
} from "./upload-api";

export interface PublicRuntimeConfig {
  branding: BrandingSettingsV2;
  pwa: PwaSettingsV2;
  bootstrapRequired: boolean;
  passwordPolicy: PasswordPolicy;
}

export interface SessionItem {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt?: string;
  userAgent?: string;
}

export interface LedgerItem {
  id: string;
  amountMicros: number;
  balanceAfterMicros: number;
  kind: string;
  reason: string;
  referenceId?: string;
  createdAt: string;
}

export interface LimitRequestItem {
  id: string;
  userId: string;
  kind:
    | "STORAGE_QUOTA"
    | "MONTHLY_CREDITS"
    | "CREDIT_BALANCE"
    | "FILE_SIZE"
    | "TRANSFER_SIZE";
  requestedValue: number;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  createdAt: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export interface AdminSettings {
  schemaVersion: number;
  branding: BrandingSettingsV2;
  pwa: PwaSettingsV2;
  featureFlags: FeatureFlagsV2;
  uploadPolicy: UploadPolicyV2;
  sharingPolicy: SharingPolicyV2;
  userCustomization: UserCustomizationV2;
  interfacePolicy: InterfacePolicyV2;
  operations: OperationsSettingsV2;
  creditCatalog: CreditCatalogV2 & { version: number; updatedAt: string };
  globalLimitCeilings: LimitsV2;
  defaultTransferLimits: LimitsV2;
  defaultFinancialProfile: FinancialProfileV2;
  defaultPreferences: UserPreferencesV2;
  defaultAutomationRules: ProfileAutomationRuleV2[];
  creditAutomation: CreditAutomationV2;
  smtp: SmtpSettingsV2 & { passwordConfigured: boolean; password?: string };
  security: SecuritySettingsV2;
  retention: RetentionSettingsV2;
  updatedAt: string;
}

export interface ParameterCatalogModel {
  groups: readonly ParameterGroup[];
  catalogs: {
    admin: readonly ParameterCatalogEntry[];
    profile: readonly ParameterCatalogEntry[];
    user: readonly ParameterCatalogEntry[];
  };
  sourceByParameter?: Record<string, "admin" | "profile-default" | "profile-exception" | "user-exception" | "personal">;
  global?: AdminSettings;
  profile?: { id: string; label: string; description: string; limits: Partial<LimitsV2>; policies: Record<string, unknown>; automationRules: ProfileAutomationRuleV2[] };
  user?: { id: string; accountTypeId: string; preferences: UserPreferencesV2; limitOverrides: Partial<LimitsV2>; policyOverrides?: Record<string, unknown> };
  effective?: { limits: LimitsV2; policies: Record<string, unknown> };
  effectivePreferences?: UserPreferencesV2;
  layers?: {
    admin: AdminSettings;
    profileDefault: { id: string; label: string; description: string; limits: Partial<LimitsV2>; policies: Record<string, unknown>; automationRules: ProfileAutomationRuleV2[] };
    profileException: { limits: Partial<LimitsV2>; policies: Record<string, unknown> };
    personal: UserPreferencesV2;
  };
}

export type StorageProvider = "CLOUDFLARE_R2" | "AWS_S3" | "MINIO" | "BACKBLAZE_B2" | "WASABI" | "CUSTOM";
/** The principal storage, in short. */
export interface StorageSummary {
  configured: boolean;
  kind: "S3" | "LOCAL" | null;
  label: string | null;
  provider: StorageProvider | null;
  endpoint: string | null;
  bucket: string | null;
}

export interface AdminDashboard {
  generatedAt: string;
  costDisplay: CreditDisplay;
  users: {
    total: number;
    active: number;
    disabled: number;
    deleted: number;
    byRole: Record<string, number>;
  };
  storage: {
    usedBytes: number;
    sourceBytes: number;
    fileCount: number;
    encryptedFileCount: number;
  };
  transfers: {
    total: number;
    byStatus: Record<string, number>;
    downloads: number;
  };
  collection: {
    fileRequests: { total: number };
    guestPasses: { total: number };
    completedSubmissions: number;
  };
  credits: {
    netDisplayMicros: number;
    chargedDisplayMicros: number;
    refundedDisplayMicros: number;
  };
  topUsers: Array<{
    id: string;
    username: string;
    displayName: string;
    storageUsedBytes: number;
    chargedDisplayMicros: number;
  }>;
  daily: Array<{
    date: string;
    uploadedBytes: number;
    files: number;
    transfers: number;
    chargedDisplayMicros: number;
  }>;
}

export interface AdminUser extends PublicUser {
  effectiveLimits: LimitsV2 | null;
  ceilingLimits: LimitsV2;
  baseLimits: LimitsV2;
  profileLimits: Partial<LimitsV2>;
  limitSources: Record<keyof LimitsV2, "BASE" | "PROFILE" | "USER">;
  ownerKeyVaultConfigured: boolean;
  limitOverrides: Partial<LimitsV2>;
  policyOverrides?: Record<string, unknown>;
  profilePolicies?: Record<string, unknown>;
  effectivePolicies?: Record<string, unknown>;
  disabledReason?: string;
  profileSource?: "DOMAIN" | "MANUAL";
  domainId?: string;
  domainExceptionId?: string;
  linkedConnectors: string[];
  emailVerifiedAt?: string;
}

export interface AccountTypeItem {
  id: string;
  label: string;
  description: string;
  role: PublicUser["role"];
  enabled: boolean;
  limits: Partial<LimitsV2>;
  financialProfile?: FinancialProfileV2;
  policies: {
    featureFlags: Partial<FeatureFlagsV2>;
    uploadPolicy: Partial<UploadPolicyV2>;
    sharingPolicy: Partial<SharingPolicyV2>;
    interfacePolicy: Partial<InterfacePolicyV2>;
    userCustomization: Partial<UserCustomizationV2>;
    creditAutomation: Partial<CreditAutomationV2>;
  };
  automationRules: ProfileAutomationRuleV2[];
  /** Common rules this profile does not follow. */
  disabledDefaultRuleIds?: string[];
  effectiveLimits: LimitsV2;
}

export interface AuditItem {
  id: string;
  actorUserId?: string;
  actor: { id: string | null; displayName: string; username: string | null };
  action: string;
  actionLabel: string;
  targetType: string;
  targetLabel: string;
  targetId?: string;
  /** Present when the target still exists and its name is not private. */
  targetName?: string;
  category: AuditCategory;
  metadata: Record<string, unknown>;
  createdAt: string;
}
export type AuditCategory = "ACCESS" | "ACCOUNTS" | "SHARES" | "RECEIVING" | "SETTINGS" | "STORAGE" | "MONEY" | "AUTOMATION";
export interface AuditFacets {
  actions: Array<{ id: string; label: string; category: AuditCategory }>;
  actors: Array<{ id: string; label: string }>;
  categories: Array<{ id: AuditCategory; count: number }>;
}
export interface AuditFilters {
  category?: AuditCategory;
  query?: string;
  action?: string;
  targetType?: string;
  actorUserId?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}
export interface NotificationItem {
  id: string;
  kind: string;
  state: string;
  recipient: string;
  attempts: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}
export type EmailFormFieldKey =
  | "enabled"
  | "host"
  | "port"
  | "tlsMode"
  | "rejectUnauthorized"
  | "allowPrivateNetwork"
  | "authType"
  | "username"
  | "password"
  | "clientId"
  | "clientSecret"
  | "refreshToken"
  | "accessToken"
  | "fromName"
  | "fromEmail"
  | "replyTo"
  | "clientHostname"
  | "customCa"
  | "clientCertificate"
  | "clientPrivateKey"
  | "pool"
  | "maxConnections"
  | "maxMessagesPerConnection"
  | "connectionTimeoutMs";
export interface EmailFormField {
  key: EmailFormFieldKey;
  label: string;
  type:
    | "text"
    | "email"
    | "password"
    | "number"
    | "boolean"
    | "select"
    | "textarea";
  required?: boolean;
  readOnly?: boolean;
  secret?: boolean;
  placeholder?: string;
  help?: string;
  options?: Array<{ value: string; label: string }>;
}
export interface EmailFormSection {
  id: string;
  label: string;
  description?: string;
  advanced?: boolean;
  fields: EmailFormField[];
}
export interface EmailProviderMode {
  id: string;
  label: string;
  transport: "SMTP" | "JMAP" | "HTTP_API";
  recommended?: boolean;
  implemented: boolean;
  authTypes: Array<"NONE" | "PLAIN" | "LOGIN" | "OAUTH2">;
  defaults?: {
    host?: string;
    port?: number;
    tlsMode?: "IMPLICIT" | "STARTTLS" | "OPPORTUNISTIC";
    usernameHint?: string;
  };
  credentialLabel?: string;
  help?: string;
  form: { sections: EmailFormSection[] };
}
export interface EmailProvider {
  id: string;
  label: string;
  category: "MAILBOX" | "TRANSACTIONAL" | "CLOUD" | "SELF_HOSTED" | "CUSTOM";
  aliases: string[];
  domains?: string[];
  selectionBehavior: "DIRECT" | "MODE_PICKER";
  modes: EmailProviderMode[];
}
export interface EmailTemplateItem {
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
}

export interface AdminState {
  config: InterfaceConfig;
  user: AdminUser;
  settings: AdminSettings | null;
  dashboard: AdminDashboard | null;
  users: AdminUser[];
  accountTypes: AccountTypeItem[];
  limitRequests: LimitRequestItem[];
  audit: AuditItem[];
  notifications: NotificationItem[];
  emailProviders: EmailProvider[];
  emailTemplates: EmailTemplateItem[];
  parameters: ParameterCatalogModel | null;
  storage: StorageSummary | null;
  /** The first administrator has not finished the installation assistant. */
  setupPending: boolean;
}

export const completeSetup = () => transport.request("/v2/admin/setup/complete", { method: "POST" });

export async function loadHealth() {
  return transport.request<{
    status: string;
    version: number;
    storageConfigured: boolean;
  }>("/health");
}

export async function loadRuntimeConfig(): Promise<PublicRuntimeConfig> {
  return transport.request<PublicRuntimeConfig>("/v2/public/config");
}

export async function bootstrapAndLogin(input: {
  installCode: string;
  username: string;
  displayName: string;
  email?: string;
  password: string;
}) {
  await transport.request("/v2/auth/bootstrap", {
    method: "POST",
    body: input,
  });
  return login(input.username, input.password);
}

export const LEDGER_PAGE = 50;
export const loadLedger = (offset: number) =>
  transport.request<{ items: LedgerItem[]; page: { nextOffset: number | null } }>(`/v2/credits/ledger?limit=${LEDGER_PAGE}&offset=${offset}`);

export async function loadAccountData() {
  const [{ user, session }, config, credits, sessions, ledger, requests, transfers, parameters] =
    await Promise.all([
      transport.request<{
        user: PublicUser;
        session: { id: string; expiresAt: string };
      }>("/v2/auth/me"),
      transport.request<InterfaceConfig>("/v2/me/interface-config"),
      transport.request<CreditStatus>("/v2/credits/status"),
      transport.request<{ items: SessionItem[] }>("/v2/me/sessions"),
      loadLedger(0),
      transport.request<{ items: LimitRequestItem[] }>("/v2/me/limit-requests"),
      transport.request<{ items: AccountTransferSummary[] }>("/v2/transfers?limit=100"),
      transport.request<ParameterCatalogModel>("/v2/me/parameters"),
    ]);
  return {
    user,
    currentSessionId: session.id,
    config,
    credits,
    sessions: sessions.items,
    ledger: ledger.items,
    requests: requests.items,
    transfers: transfers.items,
    parameters,
  };
}

export interface AccountTransferSummary {
  id: string;
  status: "ACTIVE" | "EXPIRED" | "REVOKED" | "DELETED";
  expiresAt: string;
  maxDownloads: number | null;
  downloadCount: number;
  files?: Array<{ sourceSizeBytes: number; status: string }>;
}

export async function updateMyProfile(
  displayName: string,
  email: string | null,
) {
  return transport.request<{ user: PublicUser }>("/v2/me/profile", {
    method: "PUT",
    body: { displayName, email },
  });
}

export async function updateMyPreferences(preferences: UserPreferencesV2) {
  return transport.request<{ user: PublicUser }>("/v2/me/preferences", {
    method: "PUT",
    body: preferences,
  });
}

export async function revokeMySession(id: string) {
  await transport.request(`/v2/me/sessions/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function changeMyPassword(
  currentPassword: string,
  newPassword: string,
) {
  await changeSessionAccountPassword(currentPassword, newPassword);
}

export async function createLimitRequest(input: {
  kind: LimitRequestItem["kind"];
  requestedValue: number;
  reason: string;
}) {
  return transport.request<{ request: LimitRequestItem }>(
    "/v2/me/limit-requests",
    { method: "POST", body: input },
  );
}

export async function cancelLimitRequest(id: string) {
  await transport.request(`/v2/me/limit-requests/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function loadAdminData(
  capabilities?: InterfaceConfig["capabilities"]["admin"],
) {
  const can = (name: string) => capabilities?.[name]?.allowed ?? true;
  const [
    settingsResult,
    dashboardResult,
    usersResult,
    typesResult,
    limitResult,
    auditResult,
    notificationsResult,
    providerResult,
    templateResult,
    parametersResult,
  ] = await Promise.all([
    can("manageSettings")
      ? transport.request<{ settings: AdminSettings; storage: StorageSummary; setupPending: boolean }>(
          "/v2/admin/settings",
        )
      : null,
    can("dashboard")
      ? transport.request<AdminDashboard>("/v2/admin/dashboard")
      : null,
    can("manageUsers")
      ? transport.request<{ items: AdminUser[] }>("/v2/admin/users?limit=500")
      : null,
    can("manageUsers")
      ? transport.request<{ items: AccountTypeItem[] }>(
          "/v2/admin/account-types",
        )
      : null,
    can("manageUsers")
      ? transport.request<{ items: LimitRequestItem[] }>(
          "/v2/admin/limit-requests",
        )
      : null,
    can("audit")
      ? transport.request<{ items: AuditItem[] }>("/v2/admin/audit?limit=100")
      : null,
    can("notifications")
      ? transport.request<{ items: NotificationItem[] }>(
          "/v2/admin/notifications?limit=100",
        )
      : null,
    can("manageSettings")
      ? transport.request<{ items: EmailProvider[] }>(
          "/v2/admin/email/providers",
        )
      : null,
    can("manageSettings")
      ? transport.request<{ items: EmailTemplateItem[] }>(
          "/v2/admin/email/templates",
        )
      : null,
    can("manageSettings")
      ? transport.request<ParameterCatalogModel>("/v2/admin/parameters")
      : null,
  ]);
  return {
    settings: settingsResult?.settings ?? null,
    storage: settingsResult?.storage ?? null,
    setupPending: settingsResult?.setupPending ?? false,
    dashboard: dashboardResult,
    users: usersResult?.items ?? [],
    accountTypes: typesResult?.items ?? [],
    limitRequests: limitResult?.items ?? [],
    audit: auditResult?.items ?? [],
    notifications: notificationsResult?.items ?? [],
    emailProviders: providerResult?.items ?? [],
    emailTemplates: templateResult?.items ?? [],
    parameters: parametersResult ?? null,
  };
}

export type AdminSectionKey =
  | "branding"
  | "pwa"
  | "credits"
  | "global-limit-ceilings"
  | "default-limits"
  | "features"
  | "upload-policy"
  | "sharing-policy"
  | "customization"
  | "interface"
  | "operations"
  | "smtp"
  | "security"
  | "retention"
  | "credit-automation"
  | "default-financial-profile"
  | "default-automations";

export async function saveAdminSection(
  section: AdminSectionKey,
  value: unknown,
): Promise<AdminSettings> {
  const response = await transport.request<{ settings: AdminSettings }>(
    `/v2/admin/settings/${section}`,
    { method: "PUT", body: value },
  );
  return response.settings;
}

export async function createAdminUser(input: {
  username: string;
  displayName: string;
  email?: string;
  role: PublicUser["role"];
  password: string;
  sendWelcomeEmail?: boolean;
  generatedSecretKind?: "CLASSIC" | "PASSPHRASE";
  accountTypeId: string;
  initialCreditMicros: number;
  adminPermissions?: AdminPermissionV2[];
  accountExpiresAt: string | null;
}) {
  return transport.request<{ user: AdminUser }>("/v2/admin/users", {
    method: "POST",
    body: input,
  });
}

export async function patchAdminUser(
  id: string,
  patch: Record<string, unknown>,
) {
  return transport.request<{ user: AdminUser }>(
    `/v2/admin/users/${encodeURIComponent(id)}`,
    { method: "PATCH", body: patch },
  );
}

export async function resetAdminUserPassword(
  id: string,
  newPassword: string,
  forceChange = true,
) {
  await transport.request(`/v2/admin/users/${encodeURIComponent(id)}/reset-password`, {
    method: "POST",
    body: { newPassword, forceChange },
  });
}

export async function saveAccountType(type: AccountTypeItem) {
  return transport.request<{ accountType: AccountTypeItem }>(
    `/v2/admin/account-types/${encodeURIComponent(type.id)}`,
    { method: "PUT", body: type },
  );
}

export interface AutomationOverview {
  rules: Record<string, {
    runs: Array<{ at: string; userName: string; outcome: "EXECUTED" | "FAILED"; error?: string; skipped?: string }>;
    issues: Array<{ userId: string; userName: string; error: string; failures: number; stopped: boolean }>;
  }>;
}
export interface AutomationSimulation {
  accounts: number;
  checked: number;
  matching: number;
  waiting: number;
  examples: Array<{ userName: string; error?: string; actions: Array<{ type: ProfileAutomationRuleV2["actions"][number]["type"]; amountMicros?: number; balanceMicros?: number; subject?: string; note?: "NO_EMAIL" | "NO_MAIL_SERVICE" | "NO_EFFECT" }> }>;
}
const automationsPath = (profileId: string) => `/v2/admin/account-types/${encodeURIComponent(profileId)}/automations`;
export const loadAutomationOverview = (profileId: string) => transport.request<AutomationOverview>(automationsPath(profileId));
export const simulateAutomation = (profileId: string, rule: ProfileAutomationRuleV2) =>
  transport.request<AutomationSimulation>(`${automationsPath(profileId)}/simulate`, { method: "POST", body: { rule } });
export const retryAutomation = (profileId: string, ruleId: string) =>
  transport.request<{ resumed: number }>(`${automationsPath(profileId)}/${encodeURIComponent(ruleId)}/retry`, { method: "POST" });

export async function saveFinancialProfile(
  id: string,
  profile: Partial<FinancialProfileV2>,
) {
  return transport.request<{ financialProfile: FinancialProfileV2 }>(
    `/v2/admin/account-types/${encodeURIComponent(id)}/financial-profile`,
    { method: "PATCH", body: profile },
  );
}

export async function deleteAccountType(id: string) {
  return transport.request(
    `/v2/admin/account-types/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export async function adjustUserCredits(
  id: string,
  amountMicros: number,
  reason: string,
  operation: "ADD" | "SUBTRACT" | "SET" = "ADD",
) {
  return transport.request(
    `/v2/admin/users/${encodeURIComponent(id)}/credits`,
    {
      method: "POST",
      body: {
        amountMicros,
        operation,
        reason,
        idempotencyKey: `admin-ui:${id}:${Date.now()}`,
      },
    },
  );
}

export async function reviewLimitRequest(
  id: string,
  decision: "APPROVED" | "REJECTED",
  note?: string,
  grantedValue?: number,
) {
  return transport.request<{ request: LimitRequestItem }>(
    `/v2/admin/limit-requests/${encodeURIComponent(id)}/review`,
    {
      method: "POST",
      body: {
        decision,
        ...(note ? { note } : {}),
        ...(grantedValue ? { grantedValue } : {}),
      },
    },
  );
}

export async function runMaintenance() {
  return transport.request("/v2/admin/maintenance/run", { method: "POST" });
}

export type LocalFolders = "ACCOUNT" | "USERNAME" | "PROFILE" | "MONTH";
/** One storage of the list. Secrets are never returned. */
export interface StorageItem {
  id: string;
  label: string;
  kind: "S3" | "LOCAL";
  connected: boolean;
  provider?: StorageProvider;
  endpoint?: string;
  bucket?: string;
  region?: string;
  forcePathStyle?: boolean;
  credentialsConfigured: boolean;
  /** The first storage, still as the server's own settings describe it. */
  fromEnvironment?: boolean;
  /** Server disk. */
  location?: string;
  folder?: string;
  folders?: LocalFolders;
  keepFreeBytes?: number;
  path?: string;
  freeBytes?: number | null;
  bytes: number;
  files: number;
  uploads: number;
}
export type StorageSpread = "ORDER" | "LEAST_FILLED" | "PROPORTIONAL";
export type StorageRuleField = "PROFILE" | "ACCOUNT" | "EMAIL_DOMAIN" | "SOURCE" | "SIZE" | "FILE_TYPE" | "ENCRYPTED" | "STORAGE_FILLED";
export interface StorageRuleCondition { field: StorageRuleField; not?: boolean; values?: string[]; compare?: "MIN" | "MAX"; bytes?: number }
export interface StorageRule { id: string; label: string; enabled: boolean; match: "ALL" | "ANY"; conditions: StorageRuleCondition[]; targets: string[]; spread: StorageSpread; fallback: "NEXT" | "REFUSE" }
export interface StorageRouting {
  spread: StorageSpread;
  /** Principal first. */
  order: string[];
  disabled: string[];
  rules: StorageRule[];
  weights: Record<string, number>;
  capacities: Record<string, number>;
  totalCapacityBytes: number | null;
}
export interface StoragesOverview {
  storages: StorageItem[];
  routing: StorageRouting;
  /** Folders of the server a disk may use. */
  locations: Array<{ id: string; path: string }>;
}
export interface BackupsOverview {
  version?: string;
  supported: boolean;
  configured: boolean;
  enabled: boolean;
  /** Storages that also receive each copy. */
  targets: string[];
  storages: Array<{ id: string; label: string; local: boolean; principal: boolean }>;
  fingerprint: string | null;
  kept: number;
  directory: string;
  status: { lastAttemptAt?: string; lastSuccessAt?: string; error?: string; remotes?: Record<string, { successAt?: string; error?: string }> };
  files: Array<{ name: string; sizeBytes: number }>;
}
export const loadBackups = () => transport.request<BackupsOverview>("/v2/admin/backups");
export const saveBackups = (input: { enabled: boolean; targets: string[]; publicKey?: string }) =>
  transport.request<BackupsOverview>("/v2/admin/backups", { method: "PUT", body: input });
export const runBackupNow = () => transport.request<BackupsOverview>("/v2/admin/backups/run", { method: "POST" });

export async function loadStorages() {
  return transport.request<StoragesOverview>("/v2/admin/storages");
}
export interface StorageInput {
  kind: "S3" | "LOCAL";
  label: string;
  provider?: StorageProvider;
  endpoint?: string;
  region?: string;
  bucket?: string;
  forcePathStyle?: boolean;
  accessKeyId?: string;
  secretAccessKey?: string;
  location?: string;
  folder?: string;
  folders?: LocalFolders;
  keepFreeBytes?: number;
}
export async function saveStorageConnector(id: string, input: StorageInput) {
  return transport.request<StoragesOverview>(`/v2/admin/storages/${encodeURIComponent(id)}`, { method: "PUT", body: input });
}
export const testStorageRouting = (input: { userId: string; sizeBytes: number; fileName: string; mimeType: string; encrypted: boolean; source: string }) =>
  transport.request<{ storageId: string; rule: { id: string; label: string } | null }>("/v2/admin/storage-routing/test", { method: "POST", body: input });
export async function deleteStorageConnector(id: string) {
  return transport.request<StoragesOverview>(`/v2/admin/storages/${encodeURIComponent(id)}`, { method: "DELETE" });
}
export async function saveStorageRouting(routing: StorageRouting) {
  return transport.request<StoragesOverview>("/v2/admin/storage-routing", { method: "PUT", body: routing });
}

/** Reads this storage, or the principal one. */
export async function testAdminStorage(id?: string) {
  return transport.request<{
    ok: true;
    latencyMs: number;
    probeObjects: number;
    unknownFiles: number;
    storage: StorageSummary;
  }>(id ? `/v2/admin/storages/${encodeURIComponent(id)}/test` : "/v2/admin/storage/test", { method: "POST" });
}

function auditSearch(filters: AuditFilters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== "") params.set(key, String(value));
  return params.toString();
}
export async function loadAdminAudit(filters: AuditFilters) {
  return transport.request<{
    items: AuditItem[];
    facets: AuditFacets;
    page: {
      limit: number;
      offset: number;
      total: number;
      nextOffset: number | null;
    };
  }>(`/v2/admin/audit?${auditSearch(filters)}`);
}
export async function exportAdminAudit(filters: AuditFilters) {
  return transport.request<{ filename: string; csv: string; rows: number }>(
    `/v2/admin/audit/export?${auditSearch(filters)}`,
  );
}

export async function testAdminSmtp() {
  return transport.request<{
    ok: true;
    latencyMs: number;
    target: { hostname: string; address: string; family: number; port: number };
    stages: Array<{
      id: string;
      status: string;
      latencyMs?: number;
      mode?: string;
      method?: string;
    }>;
  }>("/v2/admin/smtp/test", { method: "POST" });
}

export async function sendAdminSmtpTest(recipient: string) {
  return transport.request<{
    ok: true;
    latencyMs: number;
    messageId?: string;
    accepted: number;
    rejected: number;
  }>("/v2/admin/smtp/test-message", { method: "POST", body: { recipient } });
}

export async function saveEmailTemplate(
  id: string,
  value: Pick<
    EmailTemplateItem,
    "label" | "description" | "subject" | "text" | "html"
  >,
) {
  return transport.request<{ template: EmailTemplateItem }>(
    `/v2/admin/email/templates/${encodeURIComponent(id)}`,
    { method: "PUT", body: value },
  );
}

export async function restoreEmailTemplate(id: string) {
  return transport.request<{ template: EmailTemplateItem }>(
    `/v2/admin/email/templates/${encodeURIComponent(id)}/restore`,
    { method: "POST" },
  );
}

export async function previewEmailTemplate(
  id: string,
  variables: Record<string, string | number>,
  template?: Pick<EmailTemplateItem, "label" | "description" | "subject" | "text" | "html">,
) {
  return transport.request<{ subject: string; text: string; html: string }>(
    `/v2/admin/email/templates/${encodeURIComponent(id)}/preview`,
    { method: "POST", body: { variables, template } },
  );
}

export async function testEmailTemplate(
  id: string,
  recipient: string,
  variables: Record<string, string | number>,
) {
  return transport.request<{ ok: true }>(
    `/v2/admin/email/templates/${encodeURIComponent(id)}/test`,
    { method: "POST", body: { recipient, variables } },
  );
}

export async function uploadBrandingAsset(
  kind: "logo" | "favicon" | "pwa",
  mime: string,
  data: string,
) {
  return transport.request<{ url: string; mime: string; bytes: number }>(
    `/v2/admin/branding/assets/${kind}`,
    { method: "POST", body: { mime, data } },
  );
}

// ─── E-mail domains ──────────────────────────────────────────────────────────
export type SignupRule = "AUTO" | "APPROVAL" | "INVITE" | "REFUSED";
export type SignInMode = "PASSWORD" | "OIDC_OPTIONAL" | "OIDC_REQUIRED";
export type DomainExceptionField = "ADDRESS" | "SUBDOMAIN" | "GROUP" | "CLAIM";
export interface DomainException {
  id: string; label: string; enabled: boolean; match: "ALL" | "ANY";
  conditions: Array<{ field: DomainExceptionField; claim?: string; not?: boolean; values: string[] }>;
  actions: { signIn?: SignInMode; signup?: SignupRule; accountTypeId?: string; expiresInDays?: number };
}
export type OidcPreset = "MICROSOFT" | "GOOGLE" | "OKTA" | "KEYCLOAK" | "OTHER";
interface OidcConnectorBase { label: string; preset: OidcPreset; issuer: string; clientId: string; scopes: string; enabled: boolean; fields: { email: string; name: string; groups?: string }; groupNames: Record<string, string> }
export interface OidcConnector extends OidcConnectorBase { id: string; secretConfigured: boolean; domains: string[]; accounts: number; updatedAt?: string; lastSuccessAt?: string; receivedFields?: string[]; seenGroups?: string[] }
export interface OidcOverview { redirectUri: string; items: OidcConnector[]; rescueAccountId: string | null }
const connectorUrl = (id: string) => `/v2/admin/oidc/${encodeURIComponent(id)}`;
export const loadOidc = () => transport.request<OidcOverview>("/v2/admin/oidc");
export const saveConnector = (id: string, input: OidcConnectorBase & { clientSecret?: string }) => transport.request<OidcOverview>(connectorUrl(id), { method: "PUT", body: input });
export const removeConnector = (id: string) => transport.request<OidcOverview>(connectorUrl(id), { method: "DELETE" });
export const checkConnector = (id: string) => transport.request<{ ok: boolean }>(`${connectorUrl(id)}/check`, { method: "POST" });
export const saveRescueAccount = (userId: string | null) => transport.request<OidcOverview>("/v2/admin/rescue-account", { method: "PUT", body: { userId } });
export const removeUserTwoFactor = (id: string) => transport.request<void>(`/v2/admin/users/${id}/two-factor`, { method: "DELETE" });
export interface MailDomain {
  id: string;
  signup: SignupRule;
  accountTypeId: string;
  profileSync: "ALWAYS" | "AT_CREATION";
  signIn: SignInMode;
  connectorId?: string;
  exceptions: DomainException[];
  verifiedAt?: string;
  checkedAt?: string;
  dnsRecord: { name: string; value: string } | null;
  accounts: { matching: number; following: number };
}
export interface PendingSignup { id: string; email: string; displayName: string; domainId: string; createdAt: string }
export type DomainRule = Pick<MailDomain, "signup" | "accountTypeId" | "profileSync" | "signIn" | "connectorId" | "exceptions">;
type DomainList = { items: MailDomain[] };
const domainUrl = (id: string) => `/v2/admin/domains/${encodeURIComponent(id)}`;
export const loadDomains = () => transport.request<DomainList & { signups: PendingSignup[]; mailReady: boolean }>("/v2/admin/domains");
export const addDomain = (domain: string) => transport.request<DomainList>("/v2/admin/domains", { method: "POST", body: { domain } });
export const saveDomain = (id: string, rule: DomainRule) =>
  transport.request<DomainList & { moved: number }>(domainUrl(id), { method: "PUT", body: rule });
export const verifyDomain = (id: string) => transport.request<DomainList & { verified: boolean }>(`${domainUrl(id)}/verify`, { method: "POST" });
export const removeDomain = (id: string) => transport.request<DomainList>(domainUrl(id), { method: "DELETE" });
export const testAddress = (email: string, groups: string[]) =>
  transport.request<{ domainId: string; outcome: SignupRule; accountTypeId: string; waitingForDns: boolean; signIn: SignInMode; exceptionLabel?: string; expiresInDays?: number; skipped: string[] }>("/v2/admin/domains/test", { method: "POST", body: { email, ...(groups.length ? { groups } : {}) } });
export const decideSignup = (id: string, decision: "approve" | "refuse") => transport.request<{ username?: string }>(`/v2/admin/signups/${id}/${decision}`, { method: "POST" });
export const followDomain = (userId: string) => transport.request<{ user: AdminUser }>(`/v2/admin/users/${userId}/follow-domain`, { method: "POST" });
export const loadAdminUsers = () => transport.request<{ items: AdminUser[] }>("/v2/admin/users?limit=500");
