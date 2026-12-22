/** Reading the audit log: names, categories and filters shared by the journal page and its export. */
import { intlLocale, t } from "./language.js";
import type { AccountTypeV2, AuditEventV2, FileRequestV2, GuestPassV2, TransferV2, UserV2 } from "@s3aled/domain";
import { RECORD, type V2Context } from "./core.js";

export const AUDIT_CATEGORIES = ["ACCESS", "ACCOUNTS", "SHARES", "RECEIVING", "SETTINGS", "STORAGE", "MONEY", "AUTOMATION"] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

const actionLabels = (): Record<string, string> => ({
  "account_type.delete": t("Profil supprimé"),
  "account_type.update": t("Profil modifié"),
  "audit.export": t("Journal exporté"),
  "auth.login": t("Connexion"),
  "auth.login_failed": t("Connexion refusée"),
  "auth.oidc_failed": t("Connexion d’entreprise refusée"),
  "user.oidc_link": t("Compte lié à la connexion d’entreprise"),
  "user.domain_profile": t("Profil changé par la règle du domaine"),
  "user.two_factor_on": t("Double authentification activée"),
  "user.two_factor_off": t("Double authentification désactivée"),
  "user.key_vault.recovery": t("Clé de secours créée"),
  "domain.exception_skipped": t("Exception ignorée : information manquante"),
  "oidc.connector_save": t("Connecteur OIDC enregistré"),
  "oidc.connector_delete": t("Connecteur OIDC retiré"),
  "security.rescue_account": t("Compte de secours choisi"),
  "branding.asset_update": t("Image de marque modifiée"),
  "credit.adjust": t("Crédits ajustés"),
  "email_template.restore": t("Modèle d’e-mail restauré"),
  "email_template.test": t("E-mail de test envoyé"),
  "email_template.update": t("Modèle d’e-mail modifié"),
  "file_request.create": t("Demande de fichiers créée"),
  "backup.configure": t("Sauvegardes configurées"),
  "backup.run": t("Sauvegarde lancée"),
  "file_request.delete": t("Demande de fichiers supprimée"),
  "file_request.received": t("Fichiers reçus"),
  "file_request.rotate": t("Lien de la demande renouvelé"),
  "file_request.update": t("Demande de fichiers modifiée"),
  "guest_pass.create": t("Lien invité créé"),
  "guest_pass.revoke": t("Lien invité révoqué"),
  "guest_pass.update": t("Lien invité modifié"),
  "profile_automation.event_failed": t("Automatisation échouée"),
  "profile_automation.executed": t("Automatisation exécutée"),
  "profile_automation.failed": t("Automatisation échouée"),
  "profile_automation.retry": t("Automatisation relancée"),
  "profile_automation.reset_period": t("Compteurs de période remis à zéro"),
  "settings.update": t("Paramètres modifiés"),
  "setup.complete": t("Installation terminée"),
  "smtp.connectivity_test": t("Connexion e-mail testée"),
  "smtp.test_message": t("Message de test envoyé"),
  "storage.configuration_update": t("Stockage principal configuré"),
  "storage.connectivity_test": t("Stockage testé"),
  "storage.connector_create": t("Stockage ajouté"),
  "storage.connector_delete": t("Stockage retiré"),
  "storage.connector_update": t("Stockage modifié"),
  "storage.routing_update": t("Répartition des stockages modifiée"),
  "transfer.cleanup": t("Fichiers du partage supprimés"),
  "transfer.create": t("Partage créé"),
  "transfer.email": t("Partage envoyé par e-mail"),
  "transfer.revoke": t("Partage révoqué"),
  "transfer.token.rotate": t("Lien du partage renouvelé"),
  "transfer.update": t("Partage modifié"),
  "upload.complete": t("Fichier envoyé"),
  "user.bootstrap": t("Superadministrateur initialisé"),
  "domain.create": t("Domaine ajouté"),
  "domain.update": t("Règle de domaine modifiée"),
  "domain.delete": t("Domaine retiré"),
  "domain.verify": t("Domaine vérifié"),
  "signup.request": t("Demande de compte reçue"),
  "signup.approve": t("Demande de compte acceptée"),
  "signup.refuse": t("Demande de compte refusée"),
  "legal.update": t("Pages légales modifiées"),
  "report.create": t("Lien signalé"),
  "report.block": t("Lien bloqué"),
  "report.unblock": t("Lien débloqué"),
  "report.dismiss": t("Signalement classé"),
  "report.delete_files": t("Lien bloqué et fichiers supprimés"),
  "privacy.request": t("Demande sur des données personnelles"),
  "privacy.cancel": t("Demande de suppression annulée"),
  "privacy.done": t("Demande sur des données traitée"),
  "privacy.refuse": t("Demande sur des données refusée"),
  "user.data_export": t("Données personnelles téléchargées"),
  "user.follow_domain": t("Profil rendu à la règle du domaine"),
  "user.create": t("Compte créé"),
  "user.delete": t("Compte supprimé"),
  "user.key_vault.update": t("Coffre de clés modifié"),
  "user.password.admin_reset": t("Mot de passe réinitialisé par l’administration"),
  "user.password.change": t("Mot de passe modifié"),
  "user.password.reset": t("Mot de passe réinitialisé"),
  "user.profile.update": t("Profil personnel modifié"),
  "user.promote_superadmin": t("Compte promu superadministrateur"),
  "user.update": t("Compte modifié"),
});
const targetLabels = (): Record<string, string> => ({
  account_type: t("Profil"), domain: t("Domaine"), privacy_request: t("Demande sur les données"), signup: t("Demande de compte"), audit: t("Journal"), backup: t("Sauvegarde"), branding_asset: t("Image de marque"), email_template: t("Modèle d’e-mail"), file: t("Fichier"),
  file_request: t("Demande de fichiers"), guest_pass: t("Lien invité"), settings: t("Paramètres"), smtp: t("Service d’e-mail"), storage: t("Stockage"),
  submission: t("Dépôt reçu"), transfer: t("Partage"), upload: t("Envoi"), user: t("Compte"),
});
const readable = (code: string) => code.replaceAll(/[._-]+/gu, " ");

function category(event: AuditEventV2): AuditCategory {
  if (event.action.startsWith("auth.")) return "ACCESS";
  if (event.action.startsWith("credit.")) return "MONEY";
  if (event.action.startsWith("privacy.")) return "ACCOUNTS";
  if (event.action.startsWith("profile_automation.")) return "AUTOMATION";
  if (event.action === "upload.complete") return event.metadata.sourceKind === "ACCOUNT" ? "SHARES" : "RECEIVING";
  if (["file_request", "guest_pass", "submission"].includes(event.targetType)) return "RECEIVING";
  if (event.targetType === "transfer") return "SHARES";
  if (event.targetType === "storage") return "STORAGE";
  return ["user", "account_type"].includes(event.targetType) ? "ACCOUNTS" : "SETTINGS";
}

export interface AuditFilter {
  query?: string | undefined; action?: string | undefined; targetType?: string | undefined; actorUserId?: string | undefined;
  category?: AuditCategory | undefined; from?: string | undefined; to?: string | undefined;
}

/** Every event the viewer may read, with the names they may see: the titles others gave to their links stay private. */
export async function readAudit(context: V2Context, viewer: UserV2, filter: AuditFilter) {
  const { repository } = context;
  const own = { ownerId: viewer.id };
  const [records, users, types, transfers, requests, passes] = await Promise.all([
    repository.listRecords<AuditEventV2>(RECORD.audit, { limit: 5000, offset: 0 }),
    repository.listRecords<UserV2>(RECORD.user, { limit: 5000, offset: 0 }),
    repository.listRecords<AccountTypeV2>(RECORD.accountType),
    repository.listRecords<TransferV2>(RECORD.transfer, own),
    repository.listRecords<FileRequestV2>(RECORD.fileRequest, own),
    repository.listRecords<GuestPassV2>(RECORD.guestPass, own),
  ]);
  const people = new Map(users.map(({ data }) => [data.id, { id: data.id, displayName: data.displayName, username: data.username }]));
  const names = new Map<string, string>([
    ...users.map(({ data }) => [data.id, data.displayName] as const),
    ...types.map(({ data }) => [data.id, data.label] as const),
    ...transfers.filter(({ data }) => data.label && !data.guestPassId).map(({ data }) => [data.id, data.label!] as const),
    ...requests.map(({ data }) => [data.id, data.label] as const),
    ...passes.map(({ data }) => [data.id, data.label] as const),
  ]);
  const exposeCosts = viewer.role === "SUPERADMIN";
  const all = records.map(({ data }) => {
    const label = data.metadata.label;
    const targetName = data.targetId ? names.get(data.targetId) ?? (typeof label === "string" ? label : undefined) : undefined;
    return {
      ...data,
      metadata: exposeCosts ? data.metadata : Object.fromEntries(Object.entries(data.metadata).filter(([key]) => !/(micros|currency|price|cost|rate)/i.test(key))),
      actor: !data.actorUserId
        ? { id: null, displayName: t("Système"), username: null }
        : people.get(data.actorUserId) ?? { id: data.actorUserId, displayName: t("Compte supprimé"), username: null },
      actionLabel: actionLabels()[data.action] ?? readable(data.action),
      targetLabel: targetLabels()[data.targetType] ?? readable(data.targetType),
      ...(targetName ? { targetName } : {}),
      category: category(data),
    };
  });
  const query = filter.query?.toLocaleLowerCase();
  const items = all.filter((event) =>
    (!filter.category || event.category === filter.category) &&
    (!filter.action || event.action === filter.action) &&
    (!filter.targetType || event.targetType === filter.targetType) &&
    (!filter.actorUserId || (filter.actorUserId === "SYSTEM" ? !event.actorUserId : event.actorUserId === filter.actorUserId)) &&
    (!filter.from || event.createdAt >= filter.from) &&
    (!filter.to || event.createdAt <= filter.to) &&
    (!query || `${event.action} ${event.actionLabel} ${event.targetLabel} ${event.targetName ?? ""} ${event.targetId ?? ""} ${event.actor.displayName} ${event.actor.username ?? ""} ${JSON.stringify(event.metadata)}`.toLocaleLowerCase().includes(query)));
  const unique = <T extends { label: string }>(entries: Array<readonly [string, T]>) =>
    [...new Map(entries)].map(([id, value]) => ({ id, ...value })).sort((left, right) => left.label.localeCompare(right.label, intlLocale()));
  return {
    items,
    /** What the filters can offer: everything present in the log, not just the page shown. */
    facets: {
      actions: unique(all.map((event) => [event.action, { label: event.actionLabel, category: event.category }] as const)),
      actors: unique(all.map((event) => [event.actorUserId ?? "SYSTEM", { label: event.actor.username ? `${event.actor.displayName} · @${event.actor.username}` : event.actor.displayName }] as const)),
      categories: AUDIT_CATEGORIES.map((id) => ({ id, count: all.filter((event) => event.category === id).length })),
    },
  };
}
