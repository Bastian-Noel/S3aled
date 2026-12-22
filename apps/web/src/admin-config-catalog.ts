import { t } from "./i18n";
import {
  ADMIN_PARAMETER_CATALOG,
  PARAMETER_GROUPS,
  findParam,
  paramText,
  requireParam,
  SETTINGS_CATALOG,
  tabText,
  type ParameterCatalogEntry,
} from "@s3aled/contracts";

/** Specs are built once at load: they read the catalog's base language (the interface is French-only today). */
const SPEC_LOCALE = SETTINGS_CATALOG.fallbackLocale;
import type { AdminSectionKey, AdminSettings } from "./control-api";

export type FieldKind =
  | "text"
  | "url"
  | "color"
  | "number"
  | "money"
  | "bytes"
  | "boolean"
  | "select"
  | "list"
  | "tiers";

export interface FieldSpec {
  path: string;
  label: string;
  description?: string;
  kind: FieldKind;
  min?: number;
  max?: number;
  step?: number;
  nullable?: boolean;
  options?: Array<{ value: string; label: string }>;
  /** Unit shown inside the input, on the right (never in the title). */
  unit?: string;
}

/** Unit of a numeric parameter, from its kind and its name (the catalog has no unit field). */
export function unitFor(path: string, kind: FieldKind): string | undefined {
  if (kind === "bytes") return t("Gio");
  if (kind === "money") return "€";
  if (kind !== "number") return undefined;
  const name = path.split(".").at(-1) ?? path;
  if (/Days$/i.test(name)) return t("jours");
  if (/Hours$/i.test(name)) return "h";
  if (/Minutes$/i.test(name)) return "min";
  if (/(Seconds|Sec)$/i.test(name)) return "s";
  if (/Ms$/.test(name)) return "ms";
  if (/Bps$/.test(name)) return "pb";
  if (/(Percent|Pct|Ratio)$/i.test(name)) return "%";
  if (/MiB$|Mb$/.test(name)) return "Mio";
  if (/Bytes$/i.test(name)) return "o";
  if (/Downloads$/i.test(name)) return t("téléch.");
  if (/(Files|FileCount)$/i.test(name)) return t("fichiers");
  if (/Attempts$/i.test(name)) return t("essais");
  if (/Length$/i.test(name)) return "car.";
  return undefined;
}

export interface FieldSpecGroup {
  title: string;
  description?: string;
  fields: FieldSpec[];
}

export interface AdminConfigSpec {
  title: string;
  description: string;
  endpoint: AdminSectionKey;
  property: keyof AdminSettings;
  groups: FieldSpecGroup[];
}

const endpointMap: Record<string, { key: string; endpoint: AdminSectionKey; property: keyof AdminSettings }> = {
  interface: { key: "interface", endpoint: "interface", property: "interfacePolicy" },
  interfacePolicy: { key: "interface", endpoint: "interface", property: "interfacePolicy" },
  features: { key: "features", endpoint: "features", property: "featureFlags" },
  uploadPolicy: { key: "uploads", endpoint: "upload-policy", property: "uploadPolicy" },
  sharingPolicy: { key: "sharing", endpoint: "sharing-policy", property: "sharingPolicy" },
  creditCatalog: { key: "credits", endpoint: "credits", property: "creditCatalog" },
  security: { key: "security", endpoint: "security", property: "security" },
  retention: { key: "retention", endpoint: "retention", property: "retention" },
  smtp: { key: "smtp", endpoint: "smtp", property: "smtp" },
  pwa: { key: "pwa", endpoint: "pwa", property: "pwa" },
  customization: { key: "customization", endpoint: "customization", property: "userCustomization" },
  storage: { key: "storage-limits", endpoint: "global-limit-ceilings", property: "globalLimitCeilings" },
  defaultFinancialProfile: { key: "financial", endpoint: "default-financial-profile", property: "defaultFinancialProfile" },
};

const LIMITS_GROUP = t("Liens et envois");

/** One catalog tab feeds these two pages: each keeps the name it has in the menu. */
const SECTION_TITLES: Record<string, { title: string; description: string }> = {
  retention: { title: t("Nettoyage"), description: t("Combien de temps les fichiers, les détails et l’historique sont gardés.") },
  operations: { title: t("Exploitation"), description: t("Sauvegarder, mettre en pause et protéger le service.") },
  security: { title: t("Connexion et mots de passe"), description: t("Comment vos comptes se connectent, et ce qui protège leur accès.") },
  pwa: { title: t("Application installée"), description: t("L’application ajoutée à l’écran d’accueil d’un téléphone ou au bureau d’un ordinateur.") },
};

/** A section's title and description otherwise come from the catalog tab holding the parameter. */
function sectionText(entry: ParameterCatalogEntry) {
  const parameter = SETTINGS_CATALOG.parameters.find((candidate) => candidate.id === entry.id && candidate.scope === "admin");
  const group = SETTINGS_CATALOG.groups.find((candidate) => candidate.id === parameter?.groupId);
  const tab = SETTINGS_CATALOG.tabs.find((candidate) => candidate.id === group?.tabId);
  return tab ? tabText(tab, SPEC_LOCALE) : { title: entry.section, description: "" };
}

function mapKind(entry: ParameterCatalogEntry): FieldKind {
  if (entry.id === "creditCatalog.downloadDiscountTiers") return "tiers";
  if (entry.type === "boolean") return "boolean";
  if (entry.type === "money") return "money";
  if (entry.type === "bytes") return "bytes";
  if (entry.type === "number") return "number";
  if (entry.type === "list") return "list";
  if (entry.type === "tiers" || entry.type === "money-map") return "tiers";
  if (entry.type === "color") return "color";
  if (entry.type === "url") return "url";
  if (entry.type === "select" || entry.type.endsWith("|null") || entry.type === "theme" || entry.type === "timezone") return "select";
  return "text";
}

function relativePath(entry: ParameterCatalogEntry, property: string) {
  const prefix = `${property}.`;
  return entry.path.startsWith(prefix) ? entry.path.slice(prefix.length) : entry.path;
}

function resolveEntry(entry: ParameterCatalogEntry) {
  const raw = entry.id.split(".")[0] ?? "";
  if (raw === "retention" && /^(maintenance|notificationBatch|auditRetention)/u.test(entry.id.split(".")[1] ?? ""))
    return { key: "operations", endpoint: "operations" as AdminSectionKey, property: "operations" as keyof AdminSettings };
  if (raw === "creditCatalog" && (entry.id.includes("alert") || entry.id.includes("LimitRequest")))
    return { ...endpointMap.creditCatalog, key: "automation", endpoint: "credit-automation" as AdminSectionKey, property: "creditAutomation" as keyof AdminSettings };
  return endpointMap[raw];
}

function toField(entry: ParameterCatalogEntry, property: string): FieldSpec {
  const param = findParam(entry.id) ?? requireParam(entry.id);
  const localized = paramText(param, SPEC_LOCALE);
  const rawProperty = entry.id.split(".")[0] ?? property;
  const path = relativePath(entry, property).replace(new RegExp(`^${rawProperty}\\.`), "");
  const field: FieldSpec = {
    path,
    label: localized.title,
    // The tooltip carries the example or the caveat: shown with the description in the field help.
    description: localized.tooltip && localized.tooltip !== localized.description ? `${localized.description}\n\n${localized.tooltip}` : localized.description,
    kind: mapKind(entry),
    ...(entry.min === undefined ? {} : { min: entry.min }),
    ...(entry.max === undefined ? {} : { max: entry.max }),
    ...(entry.step === undefined ? {} : { step: entry.step }),
    ...(entry.nullable ? { nullable: true } : {}),
    ...(entry.options ? { options: [...entry.options] } : {}),
  };
  const unit = unitFor(path, field.kind);
  if (unit) field.unit = unit;
  return field;
}

function groupTitle(id: string) {
  const group = PARAMETER_GROUPS.find((candidate) => candidate.id === id);
  return group ?? { title: id, description: t("Paramètres de cette catégorie.") };
}

/** Rebuilds a page as named groups, in this order. A field named nowhere is kept, in a last group. */
function regroup(spec: AdminConfigSpec | undefined, groups: Array<[title: string, description: string, paths: string[]]>, rest: { title: string; description: string }) {
  if (!spec) return;
  const fields = spec.groups.flatMap((group) => group.fields);
  const named = new Set(groups.flatMap(([, , paths]) => paths));
  spec.groups = [
    ...groups.map(([title, description, paths]) => ({ title, description, fields: paths.flatMap((path) => fields.filter((field) => field.path === path)) })),
    { ...rest, fields: fields.filter((field) => !named.has(field.path)) },
  ].filter((group) => group.fields.length > 0);
}
const OTHER = { title: t("Autres réglages"), description: t("Réglages particuliers.") };

export const ADMIN_CONFIG_SPECS: Record<string, AdminConfigSpec> = (() => {
  const specs: Record<string, AdminConfigSpec> = {};
  for (const entry of ADMIN_PARAMETER_CATALOG) {
    const resolved = resolveEntry(entry);
    if (!resolved) continue;
    if (entry.type === "object") continue;
    const section = sectionText(entry);
    const spec = specs[resolved.key] ?? {
      title: SECTION_TITLES[resolved.key]?.title ?? section.title,
      description: SECTION_TITLES[resolved.key]?.description ?? section.description,
      endpoint: resolved.endpoint,
      property: resolved.property,
      groups: [],
    };
    const groupId = entry.group ?? entry.section;
    let group = spec.groups.find((candidate) => candidate.title === groupTitle(groupId).title);
    if (!group) {
      const metadata = groupTitle(groupId);
      group = { title: metadata.title, description: metadata.description, fields: [] };
      spec.groups.push(group);
    }
    const field = toField(entry, String(resolved.property));
    if (!group.fields.some((candidate) => candidate.path === field.path)) group.fields.push(field);
    specs[resolved.key] = spec;
  }

  const credits = specs.credits;
  if (credits) {
    const fields = credits.groups.flatMap((group) => group.fields);
    const pick = (...paths: string[]) => paths
      .map((path) => fields.find((field) => field.path === path))
      .filter((field): field is FieldSpec => Boolean(field));
    const used = new Set<string>();
    const group = (title: string, description: string, paths: string[]): FieldSpecGroup => {
      const selected = pick(...paths);
      selected.forEach((field) => used.add(field.path));
      return { title, description, fields: selected };
    };
    credits.title = t("Tarification");
    credits.description = t("Ce que coûte un envoi, et comment ce prix s’affiche.");
    credits.groups = [
      group(t("Affichage"), t("Choisissez comment les montants apparaissent dans l’application."), [
        "enabled", "displayMode", "currency", "tokenName", "tokenSymbol", "microsPerToken",
      ]),
      group(t("Prix essentiels"), t("Les quatre composantes principales du prix d’un partage."), [
        "uploadGiBMicros", "storageGiBMonthMicros", "downloadGiBMicros", "fixedTransferMicros",
      ]),
      group(t("Téléchargements et remises"), t("Estimation des liens illimités et réductions selon le volume prévu."), [
        "unlimitedDownloadEstimateCount", "publicLinkUnlimitedReserveCount", "downloadDiscountTiers",
      ]),
      group(t("Coûts techniques"), t("Tarifs des opérations de stockage. Ils restent généralement faibles face au volume transféré."), [
        "classAOperationsPerMillionMicros", "classBOperationsPerMillionMicros",
      ]),
      group(t("Minimums et remboursements"), t("Garde-fous de facturation et restitution du stockage inutilisé."), [
        "minimumChargeMicros", "earlyDeletionRefundEnabled", "earlyDeletionRefundRateBps", "minimumRefundMicros",
      ]),
      {
        title: t("Paramètres avancés"),
        description: t("Options conservées pour compatibilité et réglages particuliers."),
        fields: fields.filter((field) => !used.has(field.path)),
      },
    ].filter((group) => group.fields.length > 0);
  }
  regroup(specs.security, [
      [t("Sessions"), t("Combien de temps et sur combien d’appareils un compte reste connecté."), ["sessionTtlHours", "idleSessionTtlMinutes", "maxActiveSessionsPerUser", "sessionLimitMode"]],
      [t("Tentatives de connexion"), t("Freine quelqu’un qui essaie des mots de passe au hasard."), ["maxLoginAttempts", "loginWindowMinutes"]],
      [t("Type de mot de passe"), t("Ce qui est accepté comme mot de passe."), ["passwordMode", "forbidUsernameInPassword"]],
      [t("Mot de passe classique"), t("Longueur et caractères demandés."), ["minAccountPasswordLength", "maxAccountPasswordLength", "requirePasswordUppercase", "requirePasswordLowercase", "requirePasswordNumber", "requirePasswordSymbol"]],
      [t("Changement et réinitialisation"), t("Quand un mot de passe doit être remplacé."), ["forcePasswordChangeForNewUsers", "forcePasswordChangeOnAdminReset", "passwordResetTtlMinutes", "passwordResetLimitPerHour"]],
      [t("Phrases secrètes"), t("Plusieurs mots au hasard, plus faciles à retenir."), ["passphraseDefaultWords", "passphraseMinimumWords", "passphraseMaximumWords", "passphraseMinimumLength", "passphraseMaximumLength", "passphraseSeparator", "passphraseDictionaries"]],
  ], { title: LIMITS_GROUP, description: t("Évite qu’un lien ou un envoi oublié occupe le service.") });
  // Stored with the security settings, but it is about the service, not about signing in: shown in Exploitation.
  if (specs.security) {
    const isLimit = (group: FieldSpecGroup) => group.title === LIMITS_GROUP;
    specs.limits = { ...specs.security, title: t("Limites techniques"), description: "", groups: specs.security.groups.filter(isLimit) };
    specs.security.groups = specs.security.groups.filter((group) => !isLimit(group));
  }
  // The password switch belongs to the account settings: here, only what opens or closes the service.
  regroup(specs.features, [
    [t("Envois et partages"), t("Ce que vos utilisateurs font avec leurs fichiers."), ["uploadsEnabled", "transfersEnabled", "publicDownloadsEnabled"]],
    [t("Demandes de fichiers"), t("Les liens où d’autres déposent des fichiers."), ["fileRequestsEnabled", "publicFileRequestSubmissionsEnabled"]],
    [t("Liens invités"), t("Les envois prêtés à des personnes sans compte."), ["guestPassesEnabled", "publicGuestPassClaimsEnabled"]],
  ], OTHER);
  if (specs.features) specs.features = { ...specs.features, title: t("Fonctions"), description: "", groups: specs.features.groups.filter((group) => group.title !== OTHER.title) };
  regroup(specs.retention, [
    [t("Partages terminés"), t("Ce qui reste d’un partage après sa fin."), ["transferFullDetailRetentionDays", "transferCostHistoryRetentionDays"]],
    [t("Demandes et liens invités"), t("Ce que vos utilisateurs ont reçu, une fois le lien fermé."), ["receivedFilesGraceDays", "closedLinkRetentionDays"]],
    [t("Stockage"), t("Efface les objets que plus aucun fichier n’utilise."), ["orphanCleanupEnabled", "orphanScanIntervalMinutes"]],
    [t("Traces techniques"), t("Sessions, devis et e-mails déjà traités."), ["technicalRecordRetentionDays"]],
  ], OTHER);
  regroup(specs.operations, [
    [t("Mode maintenance"), t("Met les envois en pause et prévient vos utilisateurs."), ["maintenanceMode", "maintenanceMessage"]],
    [t("Tâches automatiques"), t("À quel rythme le service nettoie et envoie ses e-mails."), ["maintenanceIntervalMinutes", "notificationBatchSize"]],
    [t("Journal"), t("Combien de temps les événements restent consultables."), ["auditRetentionDays"]],
  ], OTHER);
  regroup(specs.pwa, [
    [t("Installation"), t("Proposer l’application et l’ouvrir sans réseau."), ["enabled", "installPromptEnabled", "offlineShellEnabled"]],
    [t("Nom"), t("Ce qui s’affiche sous l’icône et au moment de l’installation."), ["appName", "shortName", "description"]],
    [t("Icône"), t("L’image de l’application sur l’appareil."), ["iconSource", "iconUrl"]],
    [t("Fenêtre"), t("Comment l’application s’ouvre."), ["display", "orientation"]],
    [t("Couleurs"), t("Au lancement et dans la barre du système."), ["backgroundColor", "themeColor"]],
  ], OTHER);
  // Paramètres de profil qui ne sont pas dans ADMIN_PARAMETER_CATALOG (ex. financialProfile)
  // mais qui doivent être éditables via l'interface admin des profils.
  const fundingModeEntry = findParam("fundingMode", "profile");
  if (fundingModeEntry) {
    const resolved = endpointMap["defaultFinancialProfile"]!;
    const field: FieldSpec = {
      path: "fundingMode",
      label: paramText(fundingModeEntry, SPEC_LOCALE).title,
      description: paramText(fundingModeEntry, SPEC_LOCALE).description,
      kind: fundingModeEntry.type as FieldKind,
      ...(fundingModeEntry.nullable !== undefined ? { nullable: fundingModeEntry.nullable } : {}),
      ...(fundingModeEntry.options !== undefined
        ? {
            options: fundingModeEntry.options.map((o) => ({
              value: o.value,
              label: o.label.fr,
            })),
          }
        : {}),
    };
    specs["financial"] = {
      title: t("Financement"),
      description: t("Mode de financement appliqué aux comptes de ce profil."),
      endpoint: resolved.endpoint,
      property: resolved.property,
      groups: [{ title: t("Mode de financement"), fields: [field] }],
    };
  }

  return specs;
})();

export const adminConfigSpecs = ADMIN_CONFIG_SPECS;

/** Third navigation level of a page: which of its groups each tab shows. Groups named nowhere go to the last tab. */
export const CONFIG_TABS: Record<string, Array<{ id: string; label: string; description?: string; groups: string[] }>> = {
  credits: [
    { id: "affichage", label: t("Affichage"), groups: [t("Affichage")] },
    { id: "prix", label: t("Prix"), groups: [t("Prix essentiels")] },
    { id: "telechargements", label: t("Téléchargements"), groups: [t("Téléchargements et remises")] },
    { id: "avance", label: t("Avancé"), groups: [] },
  ],
  security: [
    { id: "connexion", label: t("Connexion"), groups: [t("Sessions"), t("Tentatives de connexion")] },
    { id: "mots-de-passe", label: t("Mots de passe"), groups: [t("Type de mot de passe"), t("Mot de passe classique"), t("Changement et réinitialisation")] },
    { id: "phrases", label: t("Phrases secrètes"), groups: [] },
  ],
  pwa: [
    { id: "installation", label: t("Installation"), groups: [t("Installation")] },
    { id: "nom", label: t("Nom et icône"), groups: [t("Nom"), t("Icône")] },
    { id: "affichage", label: t("Affichage"), groups: [] },
  ],
};
