import { isLanguage } from "@s3aled/contracts";
import { currentLanguage, hasChosenLanguage, intlLocale, setLanguage, t } from "./i18n";
import { ClientApiError, JsonTransport, SpeedHistory } from "@s3aled/client-core";
import { beginBrandBusy } from "./design/brand-motion";
import { OwnerKeyVaultApi, V2UploadClient, type BrowserFileInput, type UploadedClientFile } from "@s3aled/upload-client";
import { decryptSecretForOwner, encryptSecretForOwner, reencryptOwnerKeyVault, unlockOwnerKeyVault, unwrapContentKeyForOwner, type EncryptedOwnerKeyVault, type UnlockedOwnerKeyVault } from "@s3aled/crypto";
import { clearPendingSend, describeFiles, readPendingSend, sameFiles, sameSettings, savePendingSend } from "./pending-send";

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  email?: string;
  role: "SUPERADMIN" | "ADMIN" | "USER";
  status: "ACTIVE" | "DISABLED" | "DELETED";
  accountTypeId: string;
  limits: import("@s3aled/contracts").LimitsV2;
  adminPermissions: import("@s3aled/contracts").AdminPermissionV2[];
  forcePasswordChange: boolean;
  /** Opened through its company: no password here. */
  passwordless?: boolean;
  twoFactorEnabled?: boolean;
  accountExpiresAt?: string;
  creditBalanceMicros: number;
  creditReservedMicros: number;
  storageUsedBytes: number;
  storageReservedBytes: number;
  preferences: {
    locale: string;
    timezone: string;
    theme: "herbier" | "brume" | "peche" | "lilas";
    compactTables: boolean;
    transferDefaults: {
      expiryDays: number;
      maxDownloads: number | null;
      integrityMode: "none" | "sha256" | "crc32c";
      encryptionEnabled: boolean;
      zipSuggestionEnabled: boolean;
    };
    notifyOnUpload: boolean;
    notifyOnDownload: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface CapabilityDecision {
  allowed: boolean;
  reasonCode?: string;
  source?: string;
}

export interface InterfaceConfig {
  /** Files reach the storage without going through the server. */
  directStorage?: boolean;
  financial?: FinancialPresentation;
  presentation: {
    navigation?: Array<{ id: "UPLOAD" | "TRANSFERS" | "RECEIVE" | "ACCOUNT"; visible: boolean }>;
    defaultAuthenticatedPage: "UPLOAD" | "FILES" | "TRANSFERS" | "RECEIVE" | "CREDITS" | "ACCOUNT";
    allowDragAndDrop: boolean;
    allowClipboardPaste: boolean;
  };
  capabilities: {
    upload: CapabilityDecision;
    createTransfer: CapabilityDecision;
    createFileRequest: CapabilityDecision;
    createGuestPass: CapabilityDecision;
    useEncryption: CapabilityDecision;
    disableIntegrity: CapabilityDecision;
    createZip: CapabilityDecision;
    unlimitedDownloads: CapabilityDecision;
    rotateTransferToken: CapabilityDecision;
    verifyLinkEmail: CapabilityDecision;
    sendLinkEmail: CapabilityDecision;
    rotateFileRequestToken: CapabilityDecision;
    requestLimitIncrease: CapabilityDecision;
    changePassword: CapabilityDecision;
    customizePreferences: CapabilityDecision;
    admin?: Record<string, CapabilityDecision>;
  };
  constraints: {
    limits: {
      maxFileSizeBytes: number;
      maxTransferBytes: number;
      maxFilesPerTransfer: number;
      maxShareExpiryDays: number;
      maxDownloadsPerTransfer: number | null;
      storageQuotaBytes: number;
    };
    usage?: {
      activeUploads: number;
      activeTransfers: number;
      activeFileRequests: number;
      activeGuestPasses: number;
      storageUsedBytes: number;
      storageReservedBytes: number;
    };
    upload: {
      fileFilterMode: "DISABLED" | "ALLOW" | "BLOCK";
      allowedExtensions: string[];
      blockedExtensions: string[];
      allowedMimeTypes: string[];
      blockedMimeTypes: string[];
      maxFileNameLength: number;
      maxRelativePathDepth: number;
      allowRelativePaths: boolean;
      requireCostEstimateForAccountUploads: boolean;
      encryptionPolicy: "ALLOWED" | "FORBIDDEN" | "REQUIRED";
      integrityPolicy: "ALLOWED" | "FORBIDDEN" | "REQUIRED";
      requiredIntegrityMode: "none" | "sha256" | "crc32c" | null;
      zipEnabled: boolean;
      maxZipSourceFiles: number;
    };
    sharing: {
      allowUnlimitedDownloads: boolean;
      downloadSessionTtlMinutes: number;
    };
    /** Days kept after the end of each thing, as set by the administration. */
    retention: {
      receivedFilesGraceDays: number;
      closedLinkRetentionDays: number;
      transferDetailsDays: number;
      transferHistoryDays: number;
    };
    credits: CreditDisplay;
    sessions?: { absoluteTtlHours: number; idleTtlMinutes: number; maximumActive: number };
    customization?: import("@s3aled/contracts").UserCustomizationV2;
    notifications: { smtpEnabled: boolean };
    password: PasswordPolicy;
  };
}

export interface CreditDisplay {
  enabled: boolean;
  displayMode: "TOKENS" | "CURRENCY" | "HIDDEN";
  tokenName: string;
  tokenSymbol: string;
  currency?: string;
  displayUnitMicros: number;
}

export interface CreditStatus {
  balanceDisplayMicros: number;
  reservedDisplayMicros: number;
  availableDisplayMicros: number;
  spentDisplayMicros: number;
  limitDisplayMicros: number | null;
  usagePercent: number | null;
  usageStartedAt: string;
  display: CreditDisplay;
}

export interface FinancialDisplay {
  mode: "TOKENS" | "CURRENCY" | "HIDDEN";
  currency?: string;
  tokenName: string;
  tokenSymbol: string;
  displayUnitMicros: number;
}

export interface FinancialPeriod {
  consumedDisplayMicros: number;
  heldDisplayMicros: number;
  startedAt: string;
}

export interface FinancialWallet {
  balanceDisplayMicros: number;
  heldDisplayMicros: number;
  availableDisplayMicros: number;
}

export interface FinancialBudget {
  limitDisplayMicros: number;
  consumedDisplayMicros: number;
  remainingDisplayMicros: number;
  usagePercent: number | null;
  periodStartedAt: string;
}

export interface FinancialPresentation {
  fundingMode: "TRACK_ONLY" | "PREPAID" | "POSTPAID";
  enforcementMode: "NONE" | "WARN" | "BLOCK";
  display: FinancialDisplay;
  period: FinancialPeriod;
  wallet: FinancialWallet | null;
  budget: FinancialBudget | null;
  allowances: unknown[];
  capabilities: {
    canSpend: boolean;
    requiresAuthorization: boolean;
    showProviderCost: boolean;
    showCustomerPrice: boolean;
    showBreakdown: boolean;
    showInHeader: boolean;
    canRequestIncrease: boolean;
    canCreateUnlimitedLink: boolean;
  };
}

export interface CostEstimate {
  id: string;
  uploadMicros: number;
  storageMicros: number;
  maximumDownloadMicros: number;
  downloadDiscountMicros: number;
  operationMicros: number;
  fixedMicros: number;
  immediateMicros: number;
  maximumLifecycleMicros: number;
  expiresAt: string;
  display: CreditDisplay;
}

export interface UploadProgress {
  phase: string;
  progressPercent: number;
  transferredBytes: number;
  totalBytes: number;
  averageBytesPerSecond: number;
  instantaneousBytesPerSecond?: number;
  maximumBytesPerSecond?: number;
  estimatedRemainingSeconds: number | null;
  elapsedSeconds?: number;
  samples?: Array<{ timestamp: number; transferredBytes: number; bytesPerSecond: number }>;
  fileName?: string;
  fileIndex?: number;
  fileCount?: number;
}

export interface TransferResult {
  transferId?: string;
  token: string;
  shareUrl: string;
  uploadedFiles: UploadedClientFile[];
}

// Once built, the site and its API share one address, unless the build names another.
const baseUrl = import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.PROD ? window.location.origin : "http://localhost:3000");
export const transport = new JsonTransport({ baseUrl, language: currentLanguage });
// Every API call (except live cost estimates and background polling) animates the logo while it runs.
const QUIET_PATHS = ["/v2/costs/estimate", "/v2/session/heartbeat"];
const rawRequest = transport.request.bind(transport);
transport.request = (<T,>(path: string, init?: Parameters<typeof rawRequest>[1]) => {
  if (QUIET_PATHS.some((quiet) => path.startsWith(quiet))) return rawRequest<T>(path, init);
  const end = beginBrandBusy();
  return rawRequest<T>(path, init).finally(end);
}) as typeof transport.request;
export const resolveApiUrl = (path: string) => new URL(path, baseUrl).toString();
export const uploadClient = new V2UploadClient({ transport });
export const keyVaultApi = new OwnerKeyVaultApi(transport);
let sessionOwnerVault: { encrypted: EncryptedOwnerKeyVault; unlocked: UnlockedOwnerKeyVault } | null = null;
const legacyDevelopmentVaultPassword = (role: "SUPERADMIN" | "USER") =>
  `s3aled-development-vault:${role}`;

export interface DevelopmentAccess {
  enabled: boolean;
  warning?: string;
  accounts?: {
    superadmin: { username: string; password: string };
    user: { username: string; password: string };
  };
}

export async function prepareOwnerVaultForSession(password: string) {
  const encrypted = (await keyVaultApi.get()) ?? await keyVaultApi.create(password);
  sessionOwnerVault = { encrypted, unlocked: await unlockOwnerKeyVault(encrypted, password) };
  return encrypted;
}

async function prepareDevelopmentOwnerVault(
  password: string,
  role: "SUPERADMIN" | "USER",
) {
  const encrypted = await keyVaultApi.get();
  if (!encrypted) return prepareOwnerVaultForSession(password);
  try {
    sessionOwnerVault = {
      encrypted,
      unlocked: await unlockOwnerKeyVault(encrypted, password),
    };
  } catch {
    const migrated = await reencryptOwnerKeyVault(
      encrypted,
      legacyDevelopmentVaultPassword(role),
      password,
    );
    await keyVaultApi.put(migrated);
    sessionOwnerVault = {
      encrypted: migrated,
      unlocked: await unlockOwnerKeyVault(migrated, password),
    };
  }
}

/**
 * Opens the vault of the signed-in account again (page reloaded, or password reset by an administrator: the vault then
 * still answers to the previous password). Never creates one.
 */
export async function unlockOwnerVault(password: string) {
  const { keyVault, recovery } = await readVaults();
  if (!keyVault) throw new Error("OWNER_KEY_VAULT_NOT_INITIALIZED");
  sessionOwnerVault = { encrypted: keyVault, unlocked: await openWith(keyVault, recovery, password, (vault, secret) => unlockOwnerKeyVault(vault, secret)) };
}

export interface VaultState { exists: boolean; recovery: boolean }
const readVaults = () => transport.request<{ keyVault: EncryptedOwnerKeyVault | null; recovery: EncryptedOwnerKeyVault | null }>("/v2/me/key-vault");
export const loadVaultState = async (): Promise<VaultState> => { const { keyVault, recovery } = await readVaults(); return { exists: Boolean(keyVault), recovery: Boolean(recovery) }; };
const recoveryForm = (value: string) => value.toUpperCase().replace(/[^A-Z2-7]/gu, "");
/** The secret first; if it is refused and looks like a recovery key, the copy that key opens. */
async function openWith<T>(vault: EncryptedOwnerKeyVault, recovery: EncryptedOwnerKeyVault | null, secret: string, use: (vault: EncryptedOwnerKeyVault, secret: string) => Promise<T>): Promise<T> {
  try { return await use(vault, secret); } catch (error) {
    const key = recoveryForm(secret);
    if (!recovery || key.length !== 32) throw error;
    return use(recovery, key);
  }
}
/** A second copy of the private key, opened by 160 random bits shown once. The service stores the copy, never the key. */
export async function createRecoveryKey(secret: string): Promise<string> {
  const { keyVault } = await readVaults();
  if (!keyVault) throw new Error("OWNER_KEY_VAULT_NOT_INITIALIZED");
  const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[byte & 31]).join("");
  await transport.request("/v2/me/key-recovery", { method: "PUT", body: await reencryptOwnerKeyVault(keyVault, secret, key) });
  return key.match(/.{4}/gu)!.join("-");
}
/** First phrase of an account without a password. Answers its recovery key. */
export async function createSecretPhrase(phrase: string): Promise<string> {
  await prepareOwnerVaultForSession(phrase);
  return createRecoveryKey(phrase);
}
export async function changeSecretPhrase(current: string, phrase: string) {
  const { keyVault, recovery } = await readVaults();
  if (!keyVault) throw new Error("OWNER_KEY_VAULT_NOT_INITIALIZED");
  const encrypted = await openWith(keyVault, recovery, current, (vault, secret) => reencryptOwnerKeyVault(vault, secret, phrase));
  await keyVaultApi.put(encrypted);
  sessionOwnerVault = { encrypted, unlocked: await unlockOwnerKeyVault(encrypted, phrase) };
}

export const startTwoFactor = () => transport.request<{ secret: string; uri: string }>("/v2/me/two-factor", { method: "POST" });
export const confirmTwoFactor = (code: string) => transport.request<{ recoveryCodes: string[] }>("/v2/me/two-factor/confirm", { method: "POST", body: { code } });
export const disableTwoFactor = (code: string) => transport.request<void>("/v2/me/two-factor/disable", { method: "POST", body: { code } });

export interface CompanyButton { id: string; label: string }
export interface SignInOptions { signIn: "PASSWORD" | "OIDC_OPTIONAL" | "OIDC_REQUIRED"; connectorId?: string }
export const signInOptions = (email: string) => transport.request<SignInOptions>("/v2/auth/sign-in-options", { method: "POST", body: { email } });
const RETURN_KEY = "s3aled-sign-in-return";
/** Leaves for the company's sign-in page; the browser comes back to this same page. */
export function startCompanySignIn(id: string) {
  sessionStorage.setItem(RETURN_KEY, window.location.pathname + window.location.hash);
  window.location.assign(resolveApiUrl(`/v2/auth/oidc/${encodeURIComponent(id)}/start`));
}
/** The page the sign-in started from, once signed in. */
export function companyReturnPage(): string | null {
  if (new URLSearchParams(window.location.search).get("sso") !== "OK") return null;
  const page = sessionStorage.getItem(RETURN_KEY);
  sessionStorage.removeItem(RETURN_KEY);
  return page?.startsWith("/") && !page.startsWith("//") && page !== "/" ? page : null;
}
/** Result code left in the address by the trip, removed so that a reload does not repeat it. */
let companyResult: string | null | undefined;
export function takeCompanyResult(): string | null {
  if (companyResult !== undefined) return companyResult;
  const url = new URL(window.location.href);
  const value = url.searchParams.get("sso");
  companyResult = value && /^[A-Z_]{2,60}$/u.test(value) ? value : null;
  if (value) { url.searchParams.delete("sso"); window.history.replaceState(window.history.state, "", url); }
  return companyResult;
}
export async function linkCompanyAccount(password: string, code?: string) {
  return openSession(await transport.request<{ user: PublicUser; csrfToken: string }>("/v2/auth/oidc/link", { method: "POST", body: { password, ...(code ? { code } : {}) } }), password);
}

export const ownerVaultUnlocked = () => sessionOwnerVault !== null;

/** Key of one received file, wrapped by its sender for this account. */
export async function unwrapOwnerFileKey(ownerWrappedCek: string) {
  if (!sessionOwnerVault) throw new Error("OWNER_VAULT_SESSION_LOCKED");
  return unwrapContentKeyForOwner(ownerWrappedCek, sessionOwnerVault.unlocked.privateKey).catch(() => { throw new Error("OWNER_FILE_KEY_INVALID"); });
}

export function sessionOwnerPublicKeySpki() {
  return sessionOwnerVault?.encrypted.publicKeySpki;
}

export async function decryptOwnerTransferSecret(encryptedSecret: string) {
  if (!sessionOwnerVault) throw new Error("OWNER_VAULT_SESSION_LOCKED");
  return decryptSecretForOwner(encryptedSecret, sessionOwnerVault.unlocked.privateKey);
}

export async function storeOwnerTransferToken(transferId: string, token: string) {
  if (!sessionOwnerVault) throw new Error("OWNER_VAULT_SESSION_LOCKED");
  const ownerWrappedToken = await encryptSecretForOwner(token, sessionOwnerVault.unlocked.publicKey);
  await transport.request(`/v2/transfers/${encodeURIComponent(transferId)}/link-envelope`, {
    method: "PUT",
    body: { ownerWrappedToken },
  });
  return ownerWrappedToken;
}

export async function changeSessionAccountPassword(currentPassword: string, newPassword: string) {
  const encrypted = await keyVaultApi.changeAccountPassword(currentPassword, newPassword);
  const unlocked = encrypted ? await unlockOwnerKeyVault(encrypted, newPassword).catch(() => null) : null;
  // Kept under an older password (see changeAccountPassword): a vault opened with it stays open.
  if (!encrypted) sessionOwnerVault = null;
  else if (unlocked) sessionOwnerVault = { encrypted, unlocked };
  publicConfigRequest = undefined;
}

/** Which public pages exist, so no link leads to nothing. */
export interface LegalLinks { pages: Array<"notice" | "privacy" | "terms">; contact: boolean; reports: boolean; privacyRequests: boolean }
type PublicConfigResponse = { legal: LegalLinks; signupOpen: boolean; sso: CompanyButton[]; branding: { appName: string; defaultTheme: "herbier" | "brume" | "peche" | "lilas"; logoMode: string; logoUrl: string | null; faviconMode: string; faviconUrl: string | null }; pwa: { enabled: boolean; appName: string; shortName: string; description: string; display: string; orientation: string; backgroundColor: string; themeColor: string; iconSource: string; iconUrl: string | null; installPromptEnabled: boolean; offlineShellEnabled: boolean }; credits: CreditDisplay; interface: InterfaceConfig["presentation"]; developmentAccess: DevelopmentAccess; bootstrapRequired: boolean; passwordPolicy: PasswordPolicy };
let publicConfigRequest: Promise<PublicConfigResponse> | undefined;
export async function loadPublicConfig() {
  publicConfigRequest ??= transport.request<PublicConfigResponse>("/v2/public/config").catch((error) => { publicConfigRequest = undefined; throw error; });
  return publicConfigRequest;
}

export interface PasswordPolicy {
  mode: "PASSPHRASE" | "CLASSIC" | "BOTH";
  minimumLength: number;
  maximumLength: number;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireNumber: boolean;
  requireSymbol: boolean;
  forbidUsername: boolean;
  passphraseMinimumLength: number;
  passphraseMaximumLength: number;
  passphraseMinimumWords: number;
  passphraseMaximumWords: number;
  passphraseDefaultWords: number;
  passphraseDictionaries: Array<"FR" | "EN" | "CUSTOM">;
  passphraseSeparator: string;
  customPassphraseWords: string[];
}

export function evaluatePasswordPolicy(policy: PasswordPolicy, secret: string) {
  const classic = secret.length >= policy.minimumLength && secret.length <= policy.maximumLength &&
    (!policy.requireUppercase || /[A-Z]/u.test(secret)) && (!policy.requireLowercase || /[a-z]/u.test(secret)) &&
    (!policy.requireNumber || /\p{N}/u.test(secret)) && (!policy.requireSymbol || /[^\p{L}\p{N}\s]/u.test(secret));
  const separator = policy.passphraseSeparator.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const wordCount = secret.split(new RegExp(`(?:\\s+|${separator})`, "u")).filter(Boolean).length;
  const passphrase = secret.length >= policy.passphraseMinimumLength && secret.length <= policy.passphraseMaximumLength && wordCount >= policy.passphraseMinimumWords && wordCount <= policy.passphraseMaximumWords;
  return { classic, passphrase, wordCount, accepted: policy.mode === "CLASSIC" ? classic : policy.mode === "PASSPHRASE" ? passphrase : classic || passphrase };
}

export async function loadSession(): Promise<{ user: PublicUser; config: InterfaceConfig; credits: CreditStatus; financial: FinancialPresentation | null }> {
  const me = await transport.request<{ user: PublicUser; language?: string | null }>("/v2/auth/me");
  // A language chosen in the account is found again on a new device; one chosen on this device wins.
  if (isLanguage(me.language) && !hasChosenLanguage()) setLanguage(me.language);
  const rotated = await transport.request<{ csrfToken: string }>("/v2/auth/csrf", { method: "POST" });
  transport.setCsrfToken(rotated.csrfToken);
  if (!sessionOwnerVault) {
    const development = (await loadPublicConfig()).developmentAccess;
    const account = development.accounts?.superadmin.username === me.user.username
      ? { ...development.accounts.superadmin, role: "SUPERADMIN" as const }
      : development.accounts?.user.username === me.user.username
        ? { ...development.accounts.user, role: "USER" as const }
        : undefined;
    if (development.enabled && account)
      await prepareDevelopmentOwnerVault(account.password, account.role);
  }
  const [config, credits] = await Promise.all([
    transport.request<InterfaceConfig>("/v2/me/interface-config"),
    transport.request<CreditStatus>("/v2/credits/status"),
  ]);
  const financial = config.financial ?? null;
  return { user: me.user, config, credits, financial };
}

export async function hasAuthenticatedSession(): Promise<boolean> {
  const response = await transport.request<{ authenticated: boolean }>("/v2/auth/status");
  return response.authenticated;
}

export type SignupOutcome = "AUTO" | "APPROVAL" | "INVITE" | "REFUSED" | "OIDC";
export const requestSignup = (email: string) =>
  transport.request<{ outcome: SignupOutcome }>("/v2/auth/signup/request", { method: "POST", body: { email } });
export const completeSignup = (input: { email: string; code: string; displayName: string; password: string }) =>
  transport.request<{ outcome: "CREATED" | "PENDING"; username?: string }>("/v2/auth/signup/complete", { method: "POST", body: input });

export async function login(username: string, password: string, code?: string) {
  return openSession(await transport.request<{ user: PublicUser; csrfToken: string }>("/v2/auth/login", {
    method: "POST",
    body: { username, password, ...(code ? { code } : {}) },
  }), password);
}

async function openSession(response: { user: PublicUser; csrfToken: string }, password: string) {
  transport.setCsrfToken(response.csrfToken);
  sessionOwnerVault = null;
  // Nothing else answers until the temporary password is replaced: the sign-in pages show that step.
  if (response.user.forcePasswordChange) throw new ClientApiError("Password must be changed before continuing", 403, "PASSWORD_CHANGE_REQUIRED");
  // After a reset by an administrator the vault still has the previous password: that must not prevent signing in.
  await prepareOwnerVaultForSession(password).catch((error: unknown) => {
    if (!(error instanceof Error) || error.message !== "OWNER_VAULT_PASSWORD_INVALID") throw error;
  });
  return loadSession();
}

export async function loginAsDevelopmentUser(
  account: { username: string; password: string },
  role: "SUPERADMIN" | "USER",
) {
  const response = await transport.request<{ user: PublicUser; csrfToken: string }>("/v2/auth/login", {
    method: "POST",
    body: account,
  });
  transport.setCsrfToken(response.csrfToken);
  await prepareDevelopmentOwnerVault(account.password, role);
  return loadSession();
}

export async function logout(): Promise<void> {
  await transport.request("/v2/auth/logout", { method: "POST" });
  transport.setCsrfToken(undefined);
  sessionOwnerVault = null;
}

export async function requestEstimate(
  files: BrowserFileInput[],
  input: { expiryDays: number; maxDownloads: number | null; encrypted: boolean; zipBeforeUpload: boolean },
): Promise<CostEstimate> {
  const response = await transport.request<{ estimate: CostEstimate }>("/v2/costs/estimate", {
    method: "POST",
    body: {
      files: files.map(({ file, relativePath }) => ({
        name: file.name,
        sizeBytes: file.size,
        mimeType: file.type || "application/octet-stream",
        relativePath,
      })),
      expiryDays: input.expiryDays,
      maxDownloads: input.maxDownloads,
      encrypted: input.encrypted,
      zipBeforeUpload: input.zipBeforeUpload,
    },
  });
  return response.estimate;
}

export async function executeTransfer(input: {
  files: BrowserFileInput[];
  linkLocale: string;
  expiryDays: number;
  maxDownloads: number | null;
  encrypted: boolean;
  integrityMode: "none" | "sha256" | "crc32c";
  zip: boolean;
  message?: string;
  receipt?: boolean;
  ownerPublicKeySpki?: string;
  onProgress: (progress: UploadProgress) => void;
  onRetry?: (info: { fileName: string; attempt: number; offline: boolean }) => void;
  signal?: AbortSignal;
}): Promise<TransferResult> {
  const history = new SpeedHistory();
  const emit = (progress: UploadProgress, start: number, span: number) => {
    if (progress.phase === "transferring") {
      history.record(String(progress.fileIndex ?? 0), progress.samples?.at(-1)?.transferredBytes ?? 0);
    }
    input.onProgress({ ...progress, ...measured(history, progress), progressPercent: Math.min(100, start + progress.progressPercent * span) });
  };
  const prepared = await uploadClient.prepareFiles(input.files, {
    zipMode: input.zip ? "ALWAYS" : "NEVER",
    onProgress: (progress) => emit(progress, 0, input.zip ? 0.12 : 0),
    ...(input.signal ? { signal: input.signal } : {}),
  });
  // Same files and settings as an interrupted send (reload, app update, retry): reuse its quote so the parts already
  // on the server are resumed. Encrypted and zipped payloads are rebuilt with new bytes, so they never resume.
  const settings = { expiryDays: input.expiryDays, maxDownloads: input.maxDownloads, encrypted: input.encrypted, zip: input.zip };
  const described = describeFiles(input.files);
  const pending = readPendingSend();
  const reusable = !input.encrypted && !input.zip && pending?.estimateId && sameFiles(pending.files, described) && sameSettings(pending.settings, settings)
    ? pending.estimateId
    : undefined;
  const freshEstimate = () => requestEstimate(prepared, {
    expiryDays: input.expiryDays,
    maxDownloads: input.maxDownloads,
    encrypted: input.encrypted,
    zipBeforeUpload: input.zip,
  });
  const estimate = reusable ? { id: reusable } : await freshEstimate();
  savePendingSend({ files: described, settings, estimateId: estimate.id, startedAt: pending && reusable ? pending.startedAt : Date.now() });
  input.onProgress({ phase: "reserving", progressPercent: input.zip ? 12 : 0, transferredBytes: 0, totalBytes: prepared.reduce((sum, item) => sum + item.file.size, 0), averageBytesPerSecond: 0, estimatedRemainingSeconds: null });
  const upload = (costEstimateId: string) => uploadClient.uploadPreparedFiles(prepared, {
    source: { kind: "ACCOUNT" },
    encrypted: input.encrypted,
    integrityMode: input.integrityMode,
    costEstimateId,
    onProgress: (progress) => emit(progress, input.zip ? 12 : 0, input.zip ? 0.84 : 0.96),
    ...(input.onRetry ? { onRetry: input.onRetry } : {}),
    ...(input.ownerPublicKeySpki ? { ownerPublicKeySpki: input.ownerPublicKeySpki } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
  });
  let uploadedFiles: Awaited<ReturnType<typeof upload>>;
  try {
    uploadedFiles = await upload(estimate.id);
  } catch (error) {
    // The reused quote expired or is taken by an abandoned session: quote again once and start over.
    const code = error instanceof ClientApiError ? error.code : undefined;
    if (!reusable || !code || !["COST_ESTIMATE_INVALID", "COST_ESTIMATE_ALLOCATION_EXCEEDED"].includes(code)) throw error;
    const renewed = await freshEstimate();
    estimate.id = renewed.id;
    savePendingSend({ files: described, settings, estimateId: renewed.id, startedAt: Date.now() });
    uploadedFiles = await upload(renewed.id);
  }
  const expiresAt = new Date(Date.now() + input.expiryDays * 86_400_000).toISOString();
  const transfer = await uploadClient.createTransfer(uploadedFiles, {
    expiresAt,
    linkLocale: input.linkLocale,
    maxDownloads: input.maxDownloads,
    costEstimateId: estimate.id,
    ...(input.message ? { message: input.message } : {}),
    ...(input.receipt !== undefined ? { receipt: input.receipt } : {}),
    ...(input.ownerPublicKeySpki ? { ownerPublicKeySpki: input.ownerPublicKeySpki } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
  });
  clearPendingSend();
  emit({ phase: "completed", progressPercent: 100, transferredBytes: uploadedFiles.reduce((sum, file) => sum + file.storedSizeBytes, 0), totalBytes: uploadedFiles.reduce((sum, file) => sum + file.storedSizeBytes, 0), averageBytesPerSecond: 0, estimatedRemainingSeconds: 0, fileCount: uploadedFiles.length }, 100, 0);
  return {
    transferId: transfer.transfer.id,
    token: transfer.token,
    shareUrl: new URL(transfer.shareUrlPath, window.location.origin).toString(),
    uploadedFiles,
  };
}

/** Speed figures of the whole transfer, instead of those of the file being sent. */
export function measured(history: SpeedHistory, progress: Pick<UploadProgress, "phase" | "totalBytes" | "transferredBytes" | "estimatedRemainingSeconds">) {
  const { recentBytesPerSecond, ...figures } = history.summary();
  const left = Math.max(0, progress.totalBytes - progress.transferredBytes);
  return {
    ...figures,
    instantaneousBytesPerSecond: recentBytesPerSecond,
    estimatedRemainingSeconds: progress.phase === "completed" ? 0 : recentBytesPerSecond > 0 ? left / recentBytesPerSecond : null,
  };
}

export function isUnauthenticated(error: unknown): boolean {
  return error instanceof ClientApiError && error.status === 401;
}

export function friendlyApiError(error: unknown): string {
  if (!(error instanceof ClientApiError)) return error instanceof Error ? error.message : t("Une erreur inattendue a interrompu l’envoi.");
  const messages: Record<string, string> = {
    STORAGE_FULL: t("Il n’y a plus de place sur le service. L’administration est prévenue ; réessayez plus tard."),
    STORAGE_LOCATION_UNKNOWN: t("Le serveur n’autorise pas cet emplacement."),
    STORAGE_FOLDER_TAKEN: t("Ce dossier sert déjà à un autre stockage ou aux sauvegardes. Choisissez-en un autre."),
    SETTING_FROM_ENVIRONMENT: t("Cette connexion vient du serveur. Choisissez d’abord « Mettre ma valeur »."),
    ENVIRONMENT_SETTING_UNKNOWN: t("Le serveur ne définit plus ce réglage."),
    ALERT_RECIPIENT_MISSING: t("Personne ne recevrait ces alertes : ajoutez une adresse."),
    CONFIG_FILE_UNREADABLE: t("Ce fichier n’est pas un YAML valide."),
    CONFIG_FILE_UNKNOWN: t("Ce fichier n’est pas une configuration de cette application."),
    CONFIG_FILE_EMPTY: t("Ce fichier ne contient rien à importer."),
    CONFIG_PASSWORD_INVALID: t("Ce mot de passe n’ouvre pas les secrets du fichier. Rien n’a été importé."),
    LINK_BLOCKED: t("Ce lien a été bloqué par l’administration après un signalement."),
    REPORT_NOT_FOUND: t("Ce signalement n’existe plus."),
    REPORT_LINK_GONE: t("Ce lien n’existe déjà plus : classez le signalement."),
    REPORTS_CLOSED: t("Les signalements ne se font pas ici."),
    PRIVACY_REQUEST_OPEN: t("Une demande attend déjà une réponse."),
    PRIVACY_REQUEST_NOT_FOUND: t("Cette demande a déjà été traitée."),
    PRIVACY_REASON_REQUIRED: t("Expliquez pourquoi vous refusez : la loi le demande."),
    PRIVACY_REQUESTS_CLOSED: t("Les demandes ne peuvent pas être envoyées d’ici. Écrivez au contact du service."),
    PRIVACY_CODE_INVALID: t("Ce code est faux ou n’est plus valable. Demandez-en un nouveau."),
    TWO_FACTOR_INVALID: t("Ce code est faux ou a déjà servi."),
    TWO_FACTOR_ACTIVE: t("La double authentification est déjà active."),
    PASSWORDLESS_ACCOUNT: t("Ce compte se connecte avec son entreprise : il n’a pas de mot de passe ici."),
    OIDC_REQUIRED: t("Cette adresse doit utiliser la connexion de son entreprise."),
    OIDC_PROVIDER_FAILED: t("La connexion de l’entreprise n’a pas répondu comme prévu. Le journal de l’administration en donne la raison."),
    OIDC_CANCELLED: t("Connexion annulée."),
    OIDC_FLOW_EXPIRED: t("Cette connexion a expiré. Recommencez."),
    OIDC_EMAIL_MISSING: t("Votre entreprise n’a pas transmis votre adresse e-mail. Prévenez votre administrateur."),
    OIDC_EMAIL_UNVERIFIED: t("Votre entreprise n’a pas confirmé votre adresse e-mail."),
    OIDC_DOMAIN_NOT_ALLOWED: t("Cette adresse ne peut pas utiliser cette connexion."),
    OIDC_INVITE_ONLY: t("Les comptes de ce domaine sont créés par un administrateur. Demandez-lui le vôtre."),
    OIDC_REFUSED: t("Ce service n’accepte pas cette adresse."),
    OIDC_ACCOUNT_CLOSED: t("Ce compte est désactivé ou a expiré."),
    OIDC_ADDRESS_INVALID: t("L’adresse du fournisseur doit commencer par https."),
    OIDC_ISSUER_LOCKED: t("Des comptes sont liés à ce fournisseur : ajoutez un autre connecteur au lieu de changer son adresse."),
    OIDC_IN_USE: t("Un domaine utilise ce connecteur. Changez d’abord sa connexion."),
    OIDC_ACCOUNTS_DEPEND: t("Des comptes sans mot de passe ne pourraient plus se connecter. Supprimez-les d’abord."),
    OIDC_CONNECTOR_MISSING: t("Choisissez le connecteur de ce domaine."),
    OIDC_DISABLED: t("Ce connecteur est arrêté."),
    OIDC_UNKNOWN: t("Ce connecteur n’existe plus."),
    OIDC_NOT_TESTED: t("Testez d’abord ce connecteur jusqu’au bout, dans « Connexion OIDC »."),
    DOMAIN_NOT_VERIFIED: t("Vérifiez d’abord ce domaine."),
    RESCUE_ACCOUNT_REQUIRED: t("Choisissez d’abord un compte de secours, dans « Connexion OIDC »."),
    RESCUE_ACCOUNT_INVALID: t("Le compte de secours doit être un superadministrateur actif, avec un mot de passe et sans date d’expiration."),
    RESCUE_ACCOUNT_PROTECTED: t("C’est le compte de secours. Choisissez-en d’abord un autre."),
    LOGIN_RATE_LIMITED: t("Trop d’essais. Attendez quelques minutes avant de recommencer."),
    RATE_LIMITED: t("Trop de demandes à la suite. Attendez un peu avant de recommencer."),
    EMAIL_AUTH_REFUSED: t("Le serveur d’e-mail refuse l’identifiant ou le mot de passe. S’il vient d’un fichier .env, un « $$ » y représente souvent un seul « $ »."),
    EMAIL_ADDRESS_REFUSED: t("Le serveur d’e-mail refuse l’adresse de l’expéditeur ou du destinataire. L’expéditeur doit être autorisé chez votre fournisseur."),
    EMAIL_TLS_FAILED: t("La connexion chiffrée au serveur d’e-mail a échoué. Vérifiez le port et le mode TLS."),
    EMAIL_UNREACHABLE: t("Le serveur d’e-mail ne répond pas. Vérifiez l’adresse et le port."),
    EMAIL_REFUSED: t("Le serveur d’e-mail a refusé la demande."),
    LINK_EMAIL_UNAVAILABLE: t("Aucun service d’e-mail n’est configuré."),
    LINK_EMAIL_FORBIDDEN: t("Ce compte ne peut pas envoyer de liens par e-mail."),
    LINK_EMAIL_LIMIT: t("La limite de 100 e-mails par jour est atteinte. Réessayez demain."),
    GUEST_RECEIPT_REQUIRES_RESERVED: t("L’accusé de réception demande un lien réservé à des adresses."),
    GUEST_EMAIL_LIMIT: t("Ce lien ne permet pas d’écrire à autant d’adresses."),
    RECEIPT_EMAIL_REQUIRED: t("Ajoutez une adresse e-mail à votre compte pour recevoir un accusé de réception."),
    SIGNUP_UNAVAILABLE: t("La création de compte est fermée : aucun service d’e-mail n’est configuré."),
    SIGNUP_CODE_INVALID: t("Ce code est faux ou n’est plus valable. Demandez-en un nouveau."),
    SIGNUP_ACCOUNT_EXISTS: t("Cette adresse a déjà un compte."),
    SIGNUP_CLOSED: t("Les comptes ne sont plus ouverts pour cette adresse."),
    SIGNUP_NOT_FOUND: t("Cette demande a déjà été traitée."),
    DOMAIN_EXISTS: t("Ce domaine est déjà dans la liste."),
    DOMAIN_REFUSED: t("La règle de ce domaine refuse les comptes. Changez-la dans l’onglet Domaines."),
    DOMAIN_PROFILE_FORBIDDEN: t("Un profil administrateur se donne à la main, jamais par un domaine."),
    DOMAIN_EMAIL_REQUIRED: t("Ajoutez d’abord une adresse e-mail à ce compte."),
    EMAIL_MANAGED_BY_DOMAIN: t("Votre adresse est gérée par votre organisation. Demandez à un administrateur de la changer."),
    INVALID_CREDENTIALS: t("Identifiant ou mot de passe incorrect."),
    PASSWORD_POLICY_USERNAME: t("Le mot de passe ne doit pas contenir votre identifiant."),
    PASSWORD_POLICY_LENGTH: t("Ce mot de passe n’a pas la longueur demandée."),
    PASSWORD_POLICY_UPPERCASE: t("Ajoutez une majuscule au mot de passe."),
    PASSWORD_POLICY_LOWERCASE: t("Ajoutez une minuscule au mot de passe."),
    PASSWORD_POLICY_NUMBER: t("Ajoutez un chiffre au mot de passe."),
    PASSWORD_POLICY_SYMBOL: t("Ajoutez un symbole au mot de passe."),
    PASSWORD_POLICY_INVALID: t("Ce mot de passe ne respecte pas les règles demandées."),
    PASSWORD_POLICY_NO_ACCEPTED_MODE: t("Ce mot de passe ne respecte pas les règles demandées."),
    PASSWORD_CHANGE_REQUIRED: t("Choisissez un nouveau mot de passe avant de continuer."),
    INSTALL_CODE_INVALID: t("Ce code d’installation n’est pas le bon. Le code valable est le dernier affiché dans la console du serveur ; il change à chaque démarrage."),
    BACKUP_KEY_INVALID: t("Cette clé de sauvegarde n’est pas valable."),
    BACKUP_KEY_REQUIRED: t("Créez d’abord une clé de sauvegarde."),
    BACKUP_UNSUPPORTED: t("Cette base de données n’est pas sauvegardée par l’application."),
    BACKUP_FAILED: t("La sauvegarde n’a pas pu être écrite. Le détail est affiché dans l’état ci-dessous."),
    FEATURE_DISABLED: t("Les dépôts sont temporairement désactivés par l’administrateur."),
    UPLOAD_FORBIDDEN: t("Votre compte n’est pas autorisé à déposer des fichiers."),
    STORAGE_LAST: t("Il faut garder au moins un stockage connecté."),
    STORAGE_PRIMARY: t("C’est le stockage principal. Mettez d’abord l’étoile sur un autre."),
    STORAGE_ASSIGNED: t("Une règle de répartition utilise encore ce stockage."),
    STORAGE_IN_USE: t("Ce stockage contient encore des fichiers : son adresse et son bucket ne peuvent pas changer, et il ne peut pas être retiré."),
    STORAGE_ALL_DISABLED: t("Au moins un stockage doit accepter les nouveaux envois."),
    STORAGE_UNAVAILABLE: t("Aucun stockage n’accepte ce fichier pour le moment. Réessayez plus tard ou prévenez l’administrateur."),
    STORAGE_NOT_CONFIGURED: t("Aucun stockage n’est connecté."),
    STORAGE_ACCESS_DENIED: t("Le stockage refuse ces identifiants. Vérifiez la clé, le secret et leurs droits sur le bucket."),
    STORAGE_BUCKET_NOT_FOUND: t("Ce bucket n’existe pas à cette adresse. Vérifiez son nom, la région et l’endpoint."),
    STORAGE_UNREACHABLE: t("Le stockage ne répond pas. Vérifiez l’endpoint, la région et l’adressage path-style."),
    COMMON_RULE_MONEY_FORBIDDEN: t("Les règles communes ne peuvent pas verser d’argent : réglez-le dans un profil."),
    STORAGE_QUOTA_EXCEEDED: t("Votre espace disponible est insuffisant pour ce partage."),
    INSUFFICIENT_CREDITS: t("Solde insuffisant pour ce partage. Réduisez la durée ou le nombre de téléchargements, ou demandez des crédits."),
    INSUFFICIENT_WALLET_BALANCE: t("Solde insuffisant pour ce partage. Réduisez la durée ou le nombre de téléchargements, ou demandez des crédits."),
    BUDGET_HARD_LIMIT_REACHED: t("Ce partage dépasserait le budget de la période."),
    CREDIT_HOLD_LIMIT: t("Ce partage dépasse le montant maximal qu’un envoi peut réserver sur votre compte."),
    CREDIT_HOLD_EXHAUSTED: t("Le montant réservé ne suffit plus. Relancez l’envoi pour recalculer le coût."),
    MONTHLY_CREDIT_LIMIT: t("Ce partage dépasserait votre limite mensuelle."),
    FILE_TOO_LARGE: t("Au moins un fichier dépasse la taille autorisée."),
    COST_ESTIMATE_INVALID: t("Le devis a expiré. Relancez l’envoi pour le recalculer."),
    COST_ESTIMATE_ALLOCATION_EXCEEDED: t("Le devis ne correspond plus aux fichiers. Relancez l’envoi pour le recalculer."),
    TRANSFER_COST_ESTIMATE_REQUIRED: t("Les fichiers ont été envoyés sous des devis différents. Relancez l’envoi : un seul devis sera utilisé."),
    TRANSFER_COST_ESTIMATE_MISMATCH: t("Les fichiers ne correspondent plus au devis accepté. Relancez l’envoi."),
    TRANSFER_COST_POLICY_MISMATCH: t("La durée ou le nombre de téléchargements a changé depuis le devis. Relancez l’envoi."),
    COST_CONFIRMATION_REQUIRED: t("Le coût doit être recalculé avant l’envoi. Relancez l’envoi."),
    SESSION_INVALID: t("Votre session a expiré. Reconnectez-vous pour continuer."),
  };
  return (error.code && messages[error.code]) || error.message;
}

/** Formate un montant en micros selon la présentation financière résolue. */
export function formatFinancialAmount(
  micros: number,
  fp: FinancialPresentation | FinancialDisplay | CreditDisplay | null | undefined,
): string {
  if (!fp) return "—";
  // Support FinancialPresentation, FinancialDisplay, or legacy CreditDisplay
  const mode = "fundingMode" in fp ? fp.display.mode : "mode" in fp ? fp.mode : fp.displayMode;
  const unitMicros = "fundingMode" in fp ? fp.display.displayUnitMicros : fp.displayUnitMicros;
  const value = Math.abs(micros) / Math.max(1, unitMicros);
  if (mode === "HIDDEN") return "—";
  if (mode === "CURRENCY") {
    const currency = ("fundingMode" in fp ? fp.display.currency : "currency" in fp ? fp.currency : undefined) ?? "EUR";
    return new Intl.NumberFormat(intlLocale(), { style: "currency", currency, maximumFractionDigits: 4 }).format(value);
  }
  const symbol = "fundingMode" in fp ? fp.display.tokenSymbol : "tokenSymbol" in fp ? fp.tokenSymbol : "";
  return `${new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 3 }).format(value)}${symbol ? ` ${symbol}` : ""}`;
}
