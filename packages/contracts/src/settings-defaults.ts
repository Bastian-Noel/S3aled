import defaultsJson from "./settings-defaults.json" with { type: "json" };

type BrandingAssetPayload = { mime: string; dataBase64: string };

export type SettingsDefaultsSnapshot = typeof defaultsJson;

export const SETTINGS_DEFAULTS = defaultsJson as SettingsDefaultsSnapshot;

export const PWA_INSTALL_PROMPT_DEFAULTS = {
  enabled: SETTINGS_DEFAULTS.pwa.enabled,
  installPromptEnabled: SETTINGS_DEFAULTS.pwa.installPromptEnabled,
  appName: SETTINGS_DEFAULTS.pwa.appName,
} as const;

export function settingDefaultAtPath(path: string): unknown {
  return path.split(".").reduce<unknown>((value, segment) => {
    if (value === null || value === undefined || typeof value !== "object") return undefined;
    return (value as Record<string, unknown>)[segment];
  }, SETTINGS_DEFAULTS);
}

export function createDefaultAppSettings(now = new Date()) {
  const updatedAt = now.toISOString();
  const { brandingAssets: _brandingAssets, creditCatalog, ...settings } = SETTINGS_DEFAULTS;
  return {
    ...structuredClone(settings),
    creditCatalog: {
      ...structuredClone(creditCatalog),
      version: 1,
      updatedAt,
    },
    updatedAt,
  };
}

export type DefaultAppSettingsV2 = ReturnType<typeof createDefaultAppSettings>;

export const DEFAULT_BRANDING_ASSET_PAYLOADS = SETTINGS_DEFAULTS.brandingAssets;
