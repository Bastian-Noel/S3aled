import { SETTINGS_CATALOG } from "./settings-catalog.js";
export { SETTINGS_CATALOG, findSetting, settingText, validateSettingsCatalog } from "./settings-catalog.js";
export type { LocalizedText, SettingGroup, SettingParameter, SettingTab, SettingsCatalog, SettingsLocale } from "./settings-catalog.js";

export type ParameterScope = "global" | "profile" | "user";
export type ParameterGroup = {
  id: string;
  scope: ParameterScope;
  title: string;
  description: string;
};
export type ParameterCatalogEntry = {
  id: string;
  section: string;
  path: string;
  title: string;
  subtitle: string;
  description?: string;
  type: string;
  scope: ParameterScope;
  group?: string;
  min?: number;
  max?: number;
  step?: number;
  nullable?: boolean;
  options?: readonly { value: string; label: string }[];
  component?: "generic" | "palette" | "asset-picker" | "smtp" | "pwa" | "password-rotation" | "email-editor" | "navigation";
};

/** Texts are read when shown: the catalogue may be put in another language after this module is loaded. */
const toLegacyEntry = (parameter: (typeof SETTINGS_CATALOG.parameters)[number]): ParameterCatalogEntry => ({
  id: parameter.id,
  section: parameter.section,
  group: parameter.sourceGroupId,
  path: parameter.path,
  get title() { return parameter.text.fr.title; },
  get subtitle() { return parameter.text.fr.description; },
  get description() { return parameter.text.fr.tooltip; },
  type: parameter.type,
  scope: parameter.scope === "admin" ? "global" : parameter.scope,
  ...(parameter.min === undefined ? {} : { min: parameter.min }),
  ...(parameter.max === undefined ? {} : { max: parameter.max }),
  ...(parameter.step === undefined ? {} : { step: parameter.step }),
  ...(parameter.nullable ? { nullable: true } : {}),
  ...(parameter.options ? { options: parameter.options.map((option) => ({ value: option.value, get label() { return option.label.fr; } })) } : {}),
  ...(parameter.component ? { component: parameter.component as NonNullable<ParameterCatalogEntry["component"]> } : {}),
});

const allLegacy = SETTINGS_CATALOG.parameters.map(toLegacyEntry);
export const PROFILE_PARAMETER_CATALOG = allLegacy.filter((parameter) => parameter.scope === "profile");
export const ADMIN_PARAMETER_CATALOG = allLegacy.filter((parameter) => parameter.scope === "global");
export const USER_PARAMETER_CATALOG = allLegacy.filter((parameter) => parameter.scope === "user");
export const PARAMETER_GROUPS = SETTINGS_CATALOG.groups.map((group) => {
  const first = SETTINGS_CATALOG.parameters.find((parameter) => parameter.groupId === group.id);
  return {
    id: first?.sourceGroupId ?? group.id,
    scope: group.tabId.startsWith("profile.") ? "profile" : group.tabId.startsWith("user.") ? "user" : "global",
    get title() { return group.label.fr; },
    get description() { return group.description.fr; },
  };
}).filter((group, index, all) => all.findIndex((candidate) => candidate.id === group.id && candidate.scope === group.scope) === index) as readonly ParameterGroup[];
export const PARAMETER_CATALOG = allLegacy as readonly ParameterCatalogEntry[];

export function findParameterDefinition(id: string): ParameterCatalogEntry | undefined {
  return PARAMETER_CATALOG.find((parameter) => parameter.id === id);
}
