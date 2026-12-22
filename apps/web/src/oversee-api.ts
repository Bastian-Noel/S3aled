/** What an administrator keeps an eye on (alerts, tracking), the values decided by the server, and the configuration file. */
import { t } from "./i18n";
import { ClientApiError } from "@s3aled/client-core";
import type { AdminSettings } from "./control-api";
import { friendlyApiError, transport } from "./upload-api";

/** Families of the settings page, in the order they are shown. */
export const ALERT_GROUPS = { asks: t("Demandes à traiter"), accounts: t("Comptes"), security: t("Sécurité"), files: t("Stockage et envois"), service: t("Service") } as const;
export type AlertGroup = keyof typeof ALERT_GROUPS;
export const ALERT_KINDS = {
  LIMIT_REQUEST: { group: "asks", label: t("Demande de limite"), hint: t("Un compte demande plus de place ou de crédits.") },
  SIGNUP_REQUEST: { group: "asks", label: t("Demande de compte"), hint: t("Une personne attend votre accord pour entrer.") },
  REPORT: { group: "asks", label: t("Lien signalé"), hint: t("Un visiteur signale un partage.") },
  PRIVACY_REQUEST: { group: "asks", label: t("Données personnelles"), hint: t("Une personne attend une réponse sur ses données.") },
  ACCOUNT_CREATED: { group: "accounts", label: t("Compte créé"), hint: t("Par l’administration, ou seul grâce à la règle de son domaine.") },
  ACCOUNT_DELETED: { group: "accounts", label: t("Compte supprimé"), hint: t("Par l’administration, ou à la demande de la personne.") },
  ACCOUNT_EXPIRING: { group: "accounts", label: t("Compte bientôt expiré"), hint: t("Sa date de fin approche.") },
  ACCOUNT_FULL: { group: "accounts", label: t("Compte presque plein"), hint: t("Un compte approche de sa limite de stockage.") },
  ADMIN_RIGHTS: { group: "security", label: t("Nouvel administrateur"), hint: t("Un compte reçoit des droits d’administration.") },
  LOGIN_BLOCKED: { group: "security", label: t("Trop d’essais de connexion"), hint: t("Une adresse est bloquée après plusieurs mots de passe faux.") },
  TWO_FACTOR_OFF: { group: "security", label: t("Double authentification coupée"), hint: t("Sur un compte qui administre le service.") },
  SETTINGS_CHANGED: { group: "security", label: t("Réglage modifié"), hint: t("Par un autre administrateur : paramètres, stockages, domaines, connexion d’entreprise.") },
  STORAGE_FILLING: { group: "files", label: t("Stockage bientôt plein"), hint: t("Le seuil choisi est dépassé.") },
  STORAGE_FULL: { group: "files", label: t("Stockage plein"), hint: t("Un envoi est refusé, ou un stockage n’a plus de place.") },
  STORAGE_DOWN: { group: "files", label: t("Stockage injoignable"), hint: t("Un stockage ne répond plus.") },
  UPLOADS_FAILING: { group: "files", label: t("Envois en échec"), hint: t("Au moins cinq en 24 heures, et autant que d’envois réussis.") },
  LARGE_FILE: { group: "files", label: t("Gros fichier reçu"), hint: t("Un fichier dépasse la taille choisie.") },
  BACKUP_FAILED: { group: "service", label: t("Sauvegarde en échec"), hint: t("Sur ce serveur ou sur l’une des copies.") },
  MAIL_FAILED: { group: "service", label: t("E-mails bloqués"), hint: t("Visible ici seulement : un e-mail ne partirait pas non plus.") },
  OIDC_FAILED: { group: "service", label: t("Connexion d’entreprise en échec"), hint: t("Le fournisseur ne répond pas comme prévu.") },
  AUTOMATION_FAILED: { group: "service", label: t("Automatisation arrêtée"), hint: t("Une règle de profil a échoué plusieurs fois.") },
  MAINTENANCE_ON: { group: "service", label: t("Mode maintenance activé"), hint: t("Pour ne pas oublier de le couper.") },
} as const satisfies Record<string, { group: AlertGroup; label: string; hint: string }>;
export type AlertKind = keyof typeof ALERT_KINDS;
export interface AlertSettings {
  emailEnabled: boolean; recipients: string[]; storagePercent: number; accountPercent: number; expiringDays: number; largeFileBytes: number; repeatHours: number; tellRequester: boolean;
  kinds: Record<AlertKind, { enabled: boolean; email: boolean; recipients: string[] }>;
}
export interface AlertItem { id: string; kind: AlertKind; title: string; message: string; section: string; createdAt: string; updatedAt: string; mailedAt?: string; resolvedAt?: string; read: boolean; /** It happened, nothing to settle: it can be put away. */ event: boolean }
export interface Attention { unread: number; sections: Record<string, number> }
export interface AlertsOverview extends Attention { items: AlertItem[]; settings: AlertSettings; mailReady: boolean; defaultRecipients: string[] }

const post = <T,>(path: string, body: unknown = {}) => transport.request<T>(path, { method: "POST", body });
export const loadAttention = () => transport.request<Attention>("/v2/admin/attention");
export const loadAlerts = () => transport.request<AlertsOverview>("/v2/admin/alerts");
export const readAlerts = (body: { ids?: string[]; section?: string } = {}) => post<AlertsOverview>("/v2/admin/alerts/read", body);
export const closeAlerts = (ids: string[]) => post<AlertsOverview>("/v2/admin/alerts/close", { ids });
export const saveAlertSettings = (body: AlertSettings) => transport.request<AlertsOverview>("/v2/admin/alerts/settings", { method: "PUT", body });
export const testAlerts = () => post<{ recipients: string[] }>("/v2/admin/alerts/test");
export const checkAlerts = () => post<AlertsOverview>("/v2/admin/alerts/check");
/** The header's red dot listens to this. */
export const announceAttention = ({ unread, sections }: Attention) => window.dispatchEvent(new CustomEvent<Attention>("s3aled:attention", { detail: { unread, sections } }));

export interface Tracking {
  storages: Array<{ id: string; label: string; kind: "S3" | "LOCAL"; usedBytes: number; files: number; uploads: number; capacityBytes: number | null; freeBytes: number | null; percent: number | null; paused: boolean }>;
  service: { usedBytes: number; capacityBytes: number | null; percent: number | null };
  mail: { ready: boolean; waiting: number; failed: number; sentWeek: number };
  backups: { supported: boolean; enabled: boolean; lastSuccessAt: string | null; error: string | null; copies: number; copiesFailed: number };
  accounts: { active: number; connected: number; newWeek: number; expiringSoon: number; signups: number; nearFull: Array<{ id: string; displayName: string; usedBytes: number; quotaBytes: number; percent: number }> };
  links: { shares: number; sharesEndingToday: number; requests: number; passes: number };
  uploads: { running: number; doneWeek: number; failedWeek: number };
}
export const loadTracking = () => transport.request<Tracking>("/v2/admin/tracking");

// ─── Statistics ──────────────────────────────────────────────────────────────
export const STATISTIC_PERIODS = [7, 30, 90, 365] as const;
export type StatisticPeriod = (typeof STATISTIC_PERIODS)[number];
export type StatisticMeasure = "bytes" | "files" | "shares" | "downloads" | "downloadedBytes" | "deposits" | "accounts" | "spent";
export interface StatisticRow { label: string; count: number; bytes: number }
export interface Statistics {
  generatedAt: string; days: StatisticPeriod; unit: "day" | "week" | "month"; starts: string[]; keptDays: { files: number };
  money: { enabled: boolean; displayMode: string; currency?: string; tokenSymbol?: string };
  measures: Record<StatisticMeasure, { values: number[]; total: number; previous: number }>;
  hours: number[];
  files: { families: StatisticRow[]; sizes: StatisticRow[]; sources: StatisticRow[]; storages: StatisticRow[]; encrypted: number };
  shares: { withPassword: number; withLimit: number; byMail: number; byGuest: number; neverDownloaded: number; downloadsEach: number | null; lifetimeDays: number | null };
  receiving: { requests: number; passes: number; bytes: number };
  uploads: { completed: number; failed: number; abandoned: number; bytesPerSecond: number | null };
  mail: { sent: number; failed: number };
  accounts: { total: number; signedIn: number; senders: number; twoFactor: number; profiles: StatisticRow[]; top: Array<{ id: string; displayName: string; bytes: number; files: number }> };
}
export const loadStatistics = (days: StatisticPeriod) => transport.request<Statistics>(`/v2/admin/statistics?days=${days}&offset=${new Date().getTimezoneOffset()}`);

// ─── Values decided by the server ────────────────────────────────────────────
export interface EnvironmentLock { path: string; variable: string; lock: string; secret: boolean; own: boolean }
export interface EnvironmentView {
  locks: EnvironmentLock[];
  problems: Array<{ variable: string; reason: "UNKNOWN" | "INVALID" }>;
  server: Array<{ variable: string; label: string; secret: boolean; fromEnvironment: boolean; value: string | null }>;
}
export const loadEnvironment = () => transport.request<EnvironmentView>("/v2/admin/environment");
export const setOwnValue = (lock: string, own: boolean) => transport.request<EnvironmentView & { settings: AdminSettings }>("/v2/admin/environment/own", { method: "PUT", body: { lock, own } });

// ─── Configuration file ──────────────────────────────────────────────────────
export const CONFIG_SECTIONS = {
  identity: { label: t("Identité et interface"), hint: t("Nom, thèmes, menu, application installée") },
  rules: { label: t("Règles communes"), hint: t("Limites, fichiers acceptés, partage, connexion, nettoyage") },
  profiles: { label: t("Profils de comptes"), hint: t("Limites, droits et automatisations de chacun") },
  pricing: { label: t("Tarification"), hint: t("Prix, monnaie et recrédits") },
  email: { label: t("E-mails"), hint: t("Connexion et modèles modifiés") },
  storages: { label: t("Stockages"), hint: t("Connexions, répartition et limites") },
  access: { label: t("Domaines et OIDC"), hint: t("Règles des domaines, connexions d’entreprise") },
  legal: { label: t("Pages légales"), hint: t("Textes, contact, formulaires publics") },
  alerts: { label: t("Alertes"), hint: t("Destinataires et seuils") },
} as const;
export type ConfigSection = keyof typeof CONFIG_SECTIONS;
export interface ConfigPreview { exportedAt: string | null; hasSecrets: boolean; sections: Array<{ id: ConfigSection; changes: number; names: string[] }> }
export const exportConfig = (sections: ConfigSection[], password?: string) => post<{ fileName: string; content: string }>("/v2/admin/config/export", { sections, ...(password ? { password } : {}) });
export const previewConfig = (content: string) => post<ConfigPreview>("/v2/admin/config/preview", { content });
export const importConfig = (content: string, sections: ConfigSection[], password?: string) =>
  post<{ applied: number; problems: Array<{ section: ConfigSection; label: string; code: string }> }>("/v2/admin/config/import", { content, sections, ...(password ? { password } : {}) });
export const explainCode = (code: string) => friendlyApiError(new ClientApiError(code, 400, code));
