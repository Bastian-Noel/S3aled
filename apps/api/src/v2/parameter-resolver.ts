import { effectiveAutomationRules } from "./automation-defaults.js";
import {
  ADMIN_PARAMETER_CATALOG,
  PARAMETER_GROUPS,
  PROFILE_PARAMETER_CATALOG,
  USER_PARAMETER_CATALOG,
} from "@s3aled/contracts";
import type { AccountTypeV2, AppSettingsV2, EffectiveContextV2, UserV2 } from "@s3aled/domain";
import type { LimitsV2, UserPreferencesV2 } from "@s3aled/contracts";
import {
  getAccountType,
  getEffectiveContext,
  getSettings,
  type V2Context,
} from "./core.js";

export type ParameterResolutionSource =
  | "admin"
  | "profile-default"
  | "profile-exception"
  | "user-exception"
  | "personal";

/**
 * Single read model for the parameter editor and the client runtime.
 *
 * Resolution order is explicit: admin settings → profile defaults → profile
 * exceptions for this user → direct user exceptions → personal settings.
 * `effective` is the value that
 * enforcement code must consume.
 * Catalogs are returned alongside values so clients never need to duplicate
 * the list of editable parameters.
 */
export async function getApplicableParameters(
  context: V2Context,
  user: UserV2,
): Promise<{
  catalogs: {
    admin: typeof ADMIN_PARAMETER_CATALOG;
    profile: typeof PROFILE_PARAMETER_CATALOG;
    user: typeof USER_PARAMETER_CATALOG;
  };
  groups: typeof PARAMETER_GROUPS;
  global: AppSettingsV2;
  profile: Pick<AccountTypeV2, "id" | "label" | "description" | "limits" | "policies" | "automationRules">;
  user: Pick<UserV2, "id" | "accountTypeId" | "preferences" | "limitOverrides" | "policyOverrides" | "profileLimitOverrides" | "profilePolicyOverrides">;
  effective: EffectiveContextV2;
  effectivePreferences: UserPreferencesV2;
  layers: {
    admin: AppSettingsV2;
    profileDefault: Pick<AccountTypeV2, "id" | "label" | "description" | "limits" | "policies" | "automationRules">;
    profileException: { limits: Partial<LimitsV2>; policies: UserV2["policyOverrides"] };
    userException: { limits: Partial<LimitsV2>; policies: UserV2["policyOverrides"] };
    personal: UserPreferencesV2;
  };
  sourceByParameter: Record<string, ParameterResolutionSource>;
}> {
  const [global, profile, effective] = await Promise.all([
    getSettings(context),
    getAccountType(context, user.accountTypeId),
    getEffectiveContext(context, user),
  ]);
  const sourceByParameter: Record<string, ParameterResolutionSource> = {};
  const profileLimitException = user.profileLimitOverrides ?? {};
  const profilePolicyException = user.profilePolicyOverrides ?? {};
  for (const parameter of ADMIN_PARAMETER_CATALOG) {
    const profilePolicyPath = normalizeAdminParameterPath(parameter.path).split(".");
    const policyRoot = profilePolicyPath[0] as keyof AccountTypeV2["policies"];
    const isProfilePolicy = [
      "featureFlags",
      "uploadPolicy",
      "sharingPolicy",
      "interfacePolicy",
      "userCustomization",
      "creditAutomation",
    ].includes(policyRoot);
    if (!isProfilePolicy) {
      sourceByParameter[parameter.id] = "admin";
      continue;
    }
    sourceByParameter[parameter.id] = hasPath(user.policyOverrides?.[policyRoot], profilePolicyPath.slice(1))
      ? "user-exception"
      : hasPath(profilePolicyException[policyRoot], profilePolicyPath.slice(1))
        ? "profile-exception"
        : hasPath(profile.policies[policyRoot], profilePolicyPath.slice(1))
          ? "profile-default"
          : "admin";
  }
  for (const parameter of PROFILE_PARAMETER_CATALOG) {
    const key = parameter.id as keyof LimitsV2;
    sourceByParameter[parameter.id] = Object.prototype.hasOwnProperty.call(user.limitOverrides, key)
      ? "user-exception"
      : Object.prototype.hasOwnProperty.call(profileLimitException, key)
        ? "profile-exception"
        : Object.prototype.hasOwnProperty.call(profile.limits, key)
          ? "profile-default"
          : "admin";
  }
  for (const parameter of USER_PARAMETER_CATALOG) sourceByParameter[parameter.id] = "personal";
  const profileDefault = {
    id: profile.id,
    label: profile.label,
    description: profile.description,
    limits: profile.limits,
    policies: profile.policies,
    automationRules: effectiveAutomationRules(global.defaultAutomationRules, profile),
  };
  const effectivePreferences = resolvePersonalPreferences(global, effective, user.preferences);
  return {
    catalogs: {
      admin: ADMIN_PARAMETER_CATALOG,
      profile: PROFILE_PARAMETER_CATALOG,
      user: USER_PARAMETER_CATALOG,
    },
    groups: PARAMETER_GROUPS,
    global,
    profile: profileDefault,
    user: {
      id: user.id,
      accountTypeId: user.accountTypeId,
      profileLimitOverrides: profileLimitException,
      profilePolicyOverrides: profilePolicyException,
      preferences: user.preferences,
      limitOverrides: user.limitOverrides,
      policyOverrides: user.policyOverrides ?? {},
    },
    effective,
    effectivePreferences,
    layers: {
      admin: global,
      profileDefault,
      profileException: {
        limits: profileLimitException,
        policies: profilePolicyException,
      },
      userException: {
        limits: user.limitOverrides,
        policies: user.policyOverrides ?? {},
      },
      personal: user.preferences,
    },
    sourceByParameter,
  };
}

function normalizeAdminParameterPath(path: string): string {
  const [root, ...tail] = path.split(".");
  const mappedRoot = {
    features: "featureFlags",
    interface: "interfacePolicy",
    customization: "userCustomization",
  }[root ?? ""] ?? root;
  return [mappedRoot, ...tail].filter(Boolean).join(".");
}

function hasPath(value: unknown, path: string[]): boolean {
  let current = value;
  for (const segment of path) {
    if (!current || typeof current !== "object") return false;
    current = (current as Record<string, unknown>)[segment];
  }
  return current !== undefined;
}

function resolvePersonalPreferences(
  settings: AppSettingsV2,
  ctx: EffectiveContextV2,
  personal: UserPreferencesV2,
): UserPreferencesV2 {
  const defaults = settings.defaultPreferences;
  return {
    ...defaults,
    ...personal,
    locale: ctx.userCustomization.allowedLocales.includes(personal.locale)
      ? personal.locale
      : defaults.locale,
    theme: ctx.userCustomization.allowedThemes.includes(personal.theme)
      ? personal.theme
      : defaults.theme,
    timezone: ctx.userCustomization.allowTimezoneChange
      ? personal.timezone
      : defaults.timezone,
    compactTables:
      ctx.userCustomization.allowCompactTables &&
      ctx.interfacePolicy.allowUserTableDensityChoice
        ? personal.compactTables
        : false,
    notifyOnUpload: ctx.userCustomization.allowNotificationPreferences
      ? personal.notifyOnUpload
      : defaults.notifyOnUpload,
    notifyOnDownload: ctx.userCustomization.allowNotificationPreferences
      ? personal.notifyOnDownload
      : defaults.notifyOnDownload,
    // Transfer defaults are controlled by the administrator, never by the
    // personal settings layer.
    transferDefaults: defaults.transferDefaults,
  };
}
