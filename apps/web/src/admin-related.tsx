/** Shortcuts at the bottom of a settings page towards what is set elsewhere but goes with it. */
import { t } from "./i18n";
import { Icon, type IconName } from "./components/icon";

interface Related { label: string; hint: string; to: string; /** Tab of the profiles page, on the common values. */ profile?: string }
const profile = (tab: string, label: string, hint: string): Related => ({ label: t("Profils › Par défaut › {label}", { label }), hint, to: "account-types", profile: tab });
const ALERTS: Related = { label: t("Alertes › Réglages"), hint: t("Qui est prévenu, et quand"), to: "alerts/reglages" };
const BACKUPS: Related = { label: t("Exploitation › Sauvegardes"), hint: t("Copie chiffrée de la base"), to: "operations/sauvegardes" };

const RELATED: Record<string, Related[]> = {
  statistics: [{ label: t("Journal"), hint: t("Qui a fait quoi, et quand"), to: "activity" }, ALERTS, { label: t("Nettoyage"), hint: t("Combien de temps le détail est gardé"), to: "retention" }],
  alerts: [{ label: t("E-mails › Connexion"), hint: t("Sans elle, aucune alerte ne part"), to: "smtp/connection" }, { label: t("Limites de stockage"), hint: t("La place à surveiller"), to: "storage-limits" }, BACKUPS],
  requests: [profile("limits", t("Limites"), t("Pour tout le monde plutôt qu’un compte")), profile("credits", t("Crédits"), t("Qui peut demander, et combien")), ALERTS],
  reports: [{ label: t("Pages légales"), hint: t("Ouvrir ou fermer les signalements"), to: "legal" }, ALERTS],
  activity: [{ label: t("Exploitation"), hint: t("Durée de conservation du journal"), to: "operations/reglages" }, ALERTS],
  users: [{ label: t("Profils de comptes"), hint: t("Limites et droits communs"), to: "account-types" }, { label: t("Connexion et mots de passe"), hint: t("Sessions et règles"), to: "security" }, { label: t("Demandes de limites"), hint: t("Ce que les comptes demandent"), to: "requests" }],
  "account-types": [{ label: t("Comptes › Domaines"), hint: t("Quel profil pour quelle adresse"), to: "users/domaines" }, { label: t("Limites de stockage"), hint: t("La place de tout le service"), to: "storage-limits" }, { label: t("Tarification"), hint: t("Prix et monnaie"), to: "credits" }],
  security: [{ label: t("Comptes › Connexion OIDC"), hint: t("Entrer avec son entreprise"), to: "users/oidc" }, { label: t("Comptes › Domaines"), hint: t("Qui peut créer un compte"), to: "users/domaines" }, { label: t("Exploitation › Limites techniques"), hint: t("Nombre de requêtes et de connexions"), to: "operations/limites" }],
  storage: [{ label: t("Répartition"), hint: t("Quel fichier va où"), to: "storage-rules" }, { label: t("Limites de stockage"), hint: t("Place de chaque stockage"), to: "storage-limits" }, BACKUPS, ALERTS],
  "storage-rules": [{ label: t("Stockages"), hint: t("Le principal, et ceux en pause"), to: "storage" }, { label: t("Profils de comptes"), hint: t("Une règle peut suivre le profil"), to: "account-types" }],
  "storage-limits": [profile("limits", t("Limites"), t("Place de chaque compte")), ALERTS, { label: t("Nettoyage"), hint: t("Libérer de la place"), to: "retention" }],
  retention: [profile("sharing", t("Partage"), t("Durée maximale d’un lien")), { label: t("Limites de stockage"), hint: t("Place du service"), to: "storage-limits" }, BACKUPS],
  credits: [profile("credits", t("Crédits"), t("Solde, budget et recrédits")), { label: t("Demandes de limites"), hint: t("Crédits demandés par les comptes"), to: "requests" }, { label: t("Stockages"), hint: t("Le prix dépend du fournisseur"), to: "storage" }],
  smtp: [ALERTS, { label: t("Identité"), hint: t("Nom repris dans les messages"), to: "branding" }, profile("sharing", t("Partage"), t("Qui peut envoyer ses liens par e-mail"))],
  operations: [ALERTS, { label: t("Stockages"), hint: t("Où partent les copies des sauvegardes"), to: "storage" }, { label: t("Nettoyage"), hint: t("Durées de conservation"), to: "retention" }],
  pwa: [{ label: t("Identité"), hint: t("Nom, logo et favicon"), to: "branding" }, profile("interface", t("Interface"), t("Menu et page d’arrivée"))],
  branding: [profile("interface", t("Interface"), t("Menu, page d’arrivée, ajout de fichiers")), profile("customization", t("Personnalisation"), t("Thèmes laissés au choix")), { label: t("Application installée"), hint: t("Son nom et son icône"), to: "pwa" }, { label: t("E-mails"), hint: t("Modèles des messages"), to: "smtp" }],
  legal: [{ label: t("Signalements"), hint: t("Liens signalés par les visiteurs"), to: "reports" }, { label: t("Données personnelles"), hint: t("Demandes et modèles de documents"), to: "privacy" }, { label: t("Nettoyage"), hint: t("Durées citées dans les textes"), to: "retention" }, { label: t("Stockages"), hint: t("Cités comme sous-traitants"), to: "storage" }],
  privacy: [{ label: t("Pages légales"), hint: t("Vos pays, le délai de réponse et les textes"), to: "legal" }, { label: t("Nettoyage"), hint: t("Durées de conservation"), to: "retention" }, ALERTS],
};

const ICONS: Record<string, IconName> = {
  "account-types": "layout-list", statistics: "layout-grid", alerts: "alert", users: "user", security: "lock", requests: "inbox", reports: "warning", activity: "clock",
  storage: "storage", "storage-rules": "arrow-up-right", "storage-limits": "archive", retention: "trash", credits: "wallet", smtp: "mail",
  operations: "refresh", pwa: "phone", branding: "diamond", legal: "file", privacy: "shield-check",
};

export function RelatedSettings(props: { page: string; reachable: Set<string>; onNavigate(id: string): void }) {
  const items = (RELATED[props.page] ?? []).filter((item) => props.reachable.has(item.to.split("/")[0]!));
  if (!items.length) return null;
  const open = (item: Related) => {
    props.onNavigate(item.to);
    const { profile: tab } = item;
    if (tab) window.setTimeout(() => window.dispatchEvent(new CustomEvent("s3aled:settings-tab", { detail: tab })), 60);
  };
  return <nav aria-label={t("Réglages liés")} className="related-settings">
    <h3>{t("À régler aussi ailleurs")}</h3>
    <ul>{items.map((item) => {
      const path = item.label.split(" › ");
      return <li key={item.label}><button data-cursor="navigate" data-cursor-label={t("Ouvrir")} onClick={() => open(item)} type="button">
        <i aria-hidden="true"><Icon name={ICONS[item.to.split("/")[0]!] ?? "link"} /></i>
        <span>{path.length > 1 && <em>{path.slice(0, -1).join(" › ")}</em>}<b>{path.at(-1)}</b><small>{item.hint}</small></span>
        <Icon name="arrow-right" />
      </button></li>;
    })}</ul>
  </nav>;
}
