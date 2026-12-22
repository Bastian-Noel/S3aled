import { t } from "./language.js";
import type { AppSettingsV2, AccountTypeV2, FinancialProfileV2 } from "@s3aled/domain";
import { createDefaultAppSettings, DEFAULT_BRANDING_ASSET_PAYLOADS } from "@s3aled/contracts";

import { DEFAULT_AUTOMATION_RULES } from "./automation-defaults.js";

function brandingAsset(kind: keyof typeof DEFAULT_BRANDING_ASSET_PAYLOADS) {
  const asset = DEFAULT_BRANDING_ASSET_PAYLOADS[kind];
  return { mime: asset.mime, data: asset.dataBase64 };
}

// Default assets are kept as Base64 in the settings store as well. This means
// switching away from an uploaded asset replaces the old payload instead of
// leaving it addressable through the public asset endpoint.
export const DEFAULT_BRANDING_ASSETS = {
  logo: brandingAsset("logo"),
  favicon: brandingAsset("favicon"),
  pwa: brandingAsset("pwa"),
} as const;

export function defaultSettings(now = new Date()): AppSettingsV2 {
  return { ...(createDefaultAppSettings(now) as unknown as AppSettingsV2), defaultAutomationRules: structuredClone(DEFAULT_AUTOMATION_RULES) };
}

/**
 * §23 — Profils financiers par défaut.
 * - ADMIN (SUPERADMIN) : TRACK_ONLY + NONE  — suivi sans blocage.
 * - STANDARD (USER)    : PREPAID + BLOCK     — portefeuille, blocage si insuffisant.
 */
export const DEFAULT_FINANCIAL_PROFILES: Record<string, FinancialProfileV2> = {
  ADMIN: {
    fundingMode: "TRACK_ONLY",
    enforcementMode: "NONE",
    unlimitedUsagePolicy: "UNMETERED_BLOCKING_DISABLED",
    providerCostVisibility: "ADMIN_ONLY",
  },
  STANDARD: {
    fundingMode: "PREPAID",
    enforcementMode: "BLOCK",
    unlimitedUsagePolicy: "ROLLING_RESERVE",
    providerCostVisibility: "HIDDEN",
  },
};

export function defaultAccountTypes(
  settings: AppSettingsV2,
  now = new Date(),
): AccountTypeV2[] {
  const timestamp = now.toISOString();
  void settings;
  return [
    {
      id: "ADMIN",
      label: t("Administrateur"),
      description: t("Accès complet à l'application"),
      role: "SUPERADMIN" as const,
      enabled: true,
      limits: {},
      policies: emptyProfilePolicies(),
      automationRules: [],
      ...(DEFAULT_FINANCIAL_PROFILES.ADMIN
        ? { financialProfile: DEFAULT_FINANCIAL_PROFILES.ADMIN }
        : {}),
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: "STANDARD",
      label: t("Standard"),
      description: t("Compte utilisateur standard"),
      role: "USER" as const,
      enabled: true,
      limits: {},
      policies: emptyProfilePolicies(),
      automationRules: [],
      ...(DEFAULT_FINANCIAL_PROFILES.STANDARD
        ? { financialProfile: DEFAULT_FINANCIAL_PROFILES.STANDARD }
        : {}),
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}

function emptyProfilePolicies(): AccountTypeV2["policies"] {
  return {
    featureFlags: {},
    uploadPolicy: {},
    sharingPolicy: {},
    interfacePolicy: {},
    userCustomization: {},
    creditAutomation: {},
  };
}
