/**
 * catalog-helpers — API unifiée et typée pour accéder au catalogue settings.
 *
 * Remplace progressivement parameter-catalog.ts.
 * Tous les accès au catalogue doivent passer par ces helpers plutôt que
 * lire directement les propriétés brutes de SETTINGS_CATALOG.
 */
import { SETTINGS_CATALOG } from "./settings-catalog.js";
import type {
  SettingParameter,
  SettingsLocale,
  SettingGroup,
  SettingTab,
} from "./settings-catalog.js";

export type { SettingParameter, SettingsLocale, SettingGroup, SettingTab };

// ─── Accès aux textes localisés ──────────────────────────────────────────────

/** Retourne les textes localisés d'un paramètre (fallback fr). */
export function paramText(
  param: SettingParameter,
  locale: SettingsLocale,
): { title: string; description: string; tooltip: string } {
  return param.text[locale] ?? param.text.fr;
}

/** Retourne les textes localisés d'un groupe (fallback fr). */
export function groupText(
  group: SettingGroup,
  locale: SettingsLocale,
): { title: string; description: string } {
  return {
    title: group.label[locale] ?? group.label.fr,
    description: group.description[locale] ?? group.description.fr,
  };
}

/** Retourne les textes localisés d'un onglet (fallback fr). */
export function tabText(
  tab: SettingTab,
  locale: SettingsLocale,
): { title: string; description: string } {
  return {
    title: tab.label[locale] ?? tab.label.fr,
    description: tab.description[locale] ?? tab.description.fr,
  };
}

// ─── Lookups typés ───────────────────────────────────────────────────────────

/** Cherche un paramètre par id et scope optionnel. Lève une erreur si absent. */
export function requireParam(
  id: string,
  scope?: SettingParameter["scope"],
): SettingParameter {
  const found = SETTINGS_CATALOG.parameters.find(
    (p) => p.id === id && (!scope || p.scope === scope),
  );
  if (!found)
    throw new Error(`Paramètre introuvable dans le catalogue : ${id}`);
  return found;
}

/** Cherche un paramètre par id et scope optionnel. Retourne undefined si absent. */
export function findParam(
  id: string,
  scope?: SettingParameter["scope"],
): SettingParameter | undefined {
  return SETTINGS_CATALOG.parameters.find(
    (p) => p.id === id && (!scope || p.scope === scope),
  );
}

/** Retourne tous les paramètres d'un groupe, dans l'ordre du catalogue. */
export function groupParams(groupId: string): SettingParameter[] {
  const group = SETTINGS_CATALOG.groups.find((g) => g.id === groupId);
  if (!group) return [];
  return group.parameters
    .map((id) => SETTINGS_CATALOG.parameters.find((p) => p.id === id))
    .filter((p): p is SettingParameter => p !== undefined);
}

/** Retourne tous les groupes d'un onglet, dans l'ordre du catalogue. */
export function tabGroups(tabId: string): SettingGroup[] {
  const tab = SETTINGS_CATALOG.tabs.find((t) => t.id === tabId);
  if (!tab) return [];
  return tab.groups
    .map((id) => SETTINGS_CATALOG.groups.find((g) => g.id === id))
    .filter((g): g is SettingGroup => g !== undefined);
}

/** Retourne tous les onglets d'un scope, triés par order. */
export function scopeTabs(scope: SettingParameter["scope"]): SettingTab[] {
  return [...SETTINGS_CATALOG.tabs]
    .filter((t) => t.scope === scope)
    .sort((a, b) => a.order - b.order);
}

/** Retourne tous les paramètres d'un scope. */
export function scopeParams(scope: SettingParameter["scope"]): SettingParameter[] {
  return SETTINGS_CATALOG.parameters.filter((p) => p.scope === scope);
}

/** Retourne tous les groupes d'un scope. */
export function scopeGroups(scope: SettingParameter["scope"]): SettingGroup[] {
  const tabIds = new Set(scopeTabs(scope).map((t) => t.id));
  return SETTINGS_CATALOG.groups.filter((g) => tabIds.has(g.tabId));
}

// ─── Helpers de rendu ────────────────────────────────────────────────────────

/** Détermine si un paramètre est une limite (path commence par "limits."). */
export function isLimitParam(param: SettingParameter): boolean {
  return param.path.startsWith("limits.");
}

/** Retourne le composant de rendu effectif (fallback "generic"). */
export function paramComponent(param: SettingParameter): string {
  return param.component ?? "generic";
}

/**
 * Construit la vue complète d'un onglet pour le rendu UI :
 * groupes avec leurs paramètres localisés, dans l'ordre du catalogue.
 */
export function buildTabView(
  tabId: string,
  locale: SettingsLocale,
): Array<{
  id: string;
  title: string;
  description: string;
  params: Array<{
    param: SettingParameter;
    title: string;
    description: string;
    tooltip: string;
  }>;
}> {
  return tabGroups(tabId).map((group) => ({
    id: group.id,
    ...groupText(group, locale),
    params: groupParams(group.id).map((param) => ({
      param,
      ...paramText(param, locale),
    })),
  }));
}

// ─── Labels de valeurs (remplace frenchAdminValueLabels hardcodé) ────────────

/**
 * Traduit une valeur via les options du paramètre.
 * Fallback : valeur brute sous forme de string.
 */
export function paramValueLabel(
  param: SettingParameter,
  value: unknown,
  locale: SettingsLocale,
): string {
  if (param.options && typeof value === "string") {
    const option = param.options.find((o) => o.value === value);
    if (option) return option.label[locale] ?? option.label.fr;
  }
  return String(value ?? "");
}

// ─── Collections par scope (remplace PROFILE_PARAMETER_CATALOG etc.) ─────────

/** Tous les paramètres scope:"profile". Remplace PROFILE_PARAMETER_CATALOG. */
export const CATALOG_PROFILE_PARAMS: readonly SettingParameter[] =
  /*#__PURE__*/ SETTINGS_CATALOG.parameters.filter((p) => p.scope === "profile");

/** Tous les paramètres scope:"admin". Remplace ADMIN_PARAMETER_CATALOG. */
export const CATALOG_ADMIN_PARAMS: readonly SettingParameter[] =
  /*#__PURE__*/ SETTINGS_CATALOG.parameters.filter((p) => p.scope === "admin");

/** Tous les paramètres scope:"user". Remplace USER_PARAMETER_CATALOG. */
export const CATALOG_USER_PARAMS: readonly SettingParameter[] =
  /*#__PURE__*/ SETTINGS_CATALOG.parameters.filter((p) => p.scope === "user");

// ─── Fusion & Normalisation des Overrides ──────────────────────────────────────

/**
 * Lit les overrides d'un compte/profil/utilisateur sous forme d'un dictionnaire unifié `path -> value`.
 * Assure la rétro-compatibilité entre les anciens champs (limits, policies, limitOverrides, policyOverrides)
 * et le nouveau champ unifié `overrides`.
 */
export function readUnifiedOverrides(
  data: {
    overrides?: Record<string, unknown>;
    limits?: Record<string, unknown>;
    policies?: Record<string, Record<string, unknown>>;
    limitOverrides?: Record<string, unknown>;
    policyOverrides?: Record<string, Record<string, unknown>>;
  } | null | undefined
): Record<string, unknown> {
  if (!data) return {};
  if (data.overrides && Object.keys(data.overrides).length > 0) {
    return { ...data.overrides };
  }
  const result: Record<string, unknown> = {};
  const limits = data.limits ?? data.limitOverrides;
  if (limits) {
    for (const [k, v] of Object.entries(limits)) {
      if (v !== undefined) result[`limits.${k}`] = v;
    }
  }
  const policies = data.policies ?? data.policyOverrides;
  if (policies) {
    for (const [ns, obj] of Object.entries(policies)) {
      if (obj && typeof obj === "object") {
        for (const [k, v] of Object.entries(obj)) {
          if (v !== undefined) result[`${ns}.${k}`] = v;
        }
      }
    }
  }
  return result;
}

/** Tous les onglets scope:"profile" triés. */
export const CATALOG_PROFILE_TABS: readonly SettingTab[] =
  /*#__PURE__*/ [...SETTINGS_CATALOG.tabs]
    .filter((t) => t.scope === "profile")
    .sort((a, b) => a.order - b.order);
