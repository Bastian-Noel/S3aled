import catalogJson from "./settings-catalog.json" with { type: "json" };

/** The catalogue is written in French, the source language; localizeSettingsCatalog() puts it in the language of the page. */
export type SettingsLocale = "fr";
export type SettingsScope = "admin" | "profile" | "user";
export type LocalizedText = { fr: string };

export type SettingOption = {
  value: string;
  label: LocalizedText;
};

export type SettingTab = {
  id: string;
  scope: SettingsScope;
  order: number;
  label: LocalizedText;
  description: LocalizedText;
  groups: string[];
};

export type SettingGroup = {
  id: string;
  tabId: string;
  order: number;
  label: LocalizedText;
  description: LocalizedText;
  parameters: string[];
};

export type SettingParameter = {
  id: string;
  scope: SettingsScope;
  groupId: string;
  section: string;
  sourceGroupId: string;
  path: string;
  type: string;
  component?: string;
  defaultValue?: unknown;
  min?: number;
  max?: number;
  step?: number;
  nullable?: boolean;
  text: Record<SettingsLocale, { title: string; description: string; tooltip: string }>;
  options?: SettingOption[];
};

export type SettingsCatalog = {
  version: 1;
  defaultsSource?: string;
  locales: readonly SettingsLocale[];
  fallbackLocale: "fr";
  tabs: SettingTab[];
  groups: SettingGroup[];
  parameters: SettingParameter[];
};

export const SETTINGS_CATALOG = catalogJson as SettingsCatalog;

/** Every text of the catalogue, in place. Always starts from the source, so it can run again when more texts are loaded. */
const sources = new WeakMap<object, Record<string, string>>();
export function localizeSettingsCatalog(translate: (text: string) => string): void {
  const localize = (texts: Record<string, string>) => {
    if (!sources.has(texts)) sources.set(texts, { ...texts });
    for (const [name, source] of Object.entries(sources.get(texts)!)) texts[name] = translate(source);
  };
  for (const entry of [...SETTINGS_CATALOG.tabs, ...SETTINGS_CATALOG.groups]) { localize(entry.label); localize(entry.description); }
  for (const parameter of SETTINGS_CATALOG.parameters) {
    localize(parameter.text.fr);
    for (const option of parameter.options ?? []) localize(option.label);
  }
}

export function settingText(value: LocalizedText, locale: SettingsLocale): string {
  return value[locale];
}

export function findSetting(id: string, scope?: SettingsScope) {
  return SETTINGS_CATALOG.parameters.find((parameter) => parameter.id === id && (!scope || parameter.scope === scope));
}

export { createDefaultAppSettings, DEFAULT_BRANDING_ASSET_PAYLOADS, PWA_INSTALL_PROMPT_DEFAULTS, SETTINGS_DEFAULTS, settingDefaultAtPath } from "./settings-defaults.js";
export type { DefaultAppSettingsV2, SettingsDefaultsSnapshot } from "./settings-defaults.js";

/** Every type the admin, profile and account editors know how to render. */
export const KNOWN_PARAMETER_TYPES = new Set([
  "string", "email", "email|null", "url", "secret", "color", "theme", "asset", "locale", "timezone",
  "boolean", "number", "number|null", "money", "bytes", "select", "select|null", "list", "object", "limits", "navigation",
]);

export function validateSettingsCatalog(catalog = SETTINGS_CATALOG) {
  const tabIds = new Set(catalog.tabs.map((tab) => tab.id));
  const groupIds = new Set(catalog.groups.map((group) => group.id));
  const parameterIds = new Set<string>();
  if (catalog.tabs.some((tab) => tab.groups.some((group) => !groupIds.has(group)))) throw new Error("Catalogue invalide : groupe orphelin");
  if (catalog.groups.some((group) => !tabIds.has(group.tabId))) throw new Error("Catalogue invalide : onglet introuvable");
  for (const parameter of catalog.parameters) {
    if (parameterIds.has(`${parameter.scope}:${parameter.id}`)) throw new Error(`Catalogue invalide : paramètre dupliqué ${parameter.id}`);
    parameterIds.add(`${parameter.scope}:${parameter.id}`);
    if (!groupIds.has(parameter.groupId) || !parameter.text.fr.title || !parameter.text.fr.description || !parameter.text.fr.tooltip) throw new Error(`Catalogue invalide : paramètre incomplet ${parameter.id}`);
    if (!KNOWN_PARAMETER_TYPES.has(parameter.type)) throw new Error(`Catalogue invalide : type inconnu ${parameter.type} pour ${parameter.id}`);
    // A select without options renders as an empty list in the admin: always a catalog bug.
    if (parameter.type.startsWith("select") && (!parameter.options?.length || parameter.options.some((option) => !option.label.fr)))
      throw new Error(`Catalogue invalide : liste sans choix ${parameter.id}`);
  }
  const knownParameterIds = new Set(catalog.parameters.map((parameter) => parameter.id));
  if (catalog.groups.some((group) => group.parameters.some((parameter) => !knownParameterIds.has(parameter)))) throw new Error("Catalogue invalide : paramètre orphelin");
  return true;
}
