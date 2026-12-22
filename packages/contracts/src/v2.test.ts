import { describe, expect, it } from "vitest";
import {
  brandingSettingsSchema,
  byteCountSchema,
  creditAutomationSchema,
  creditCatalogSchema,
  featureFlagsSchema,
  interfacePolicySchema,
  limitsSchema,
  operationsSettingsSchema,
  pwaSettingsSchema,
  patchUserV2Schema,
  relativePathSchema,
  retentionSettingsSchema,
  securitySettingsSchema,
  sharingPolicySchema,
  smtpSettingsSchema,
  uploadPolicySchema,
  userCustomizationSchema,
  userPreferencesSchema,
  usernameSchema,
} from "./v2.js";
import { createDefaultAppSettings, SETTINGS_DEFAULTS } from "./settings-defaults.js";
import { SETTINGS_CATALOG, validateSettingsCatalog } from "./settings-catalog.js";

describe("public V2 contracts", () => {
  it("accepts normalized usernames and rejects ambiguous ones", () => {
    expect(usernameSchema.parse("  alice.test  ")).toBe("alice.test");
    expect(usernameSchema.safeParse("-alice").success).toBe(false);
    expect(usernameSchema.safeParse("al").success).toBe(false);
    expect(usernameSchema.safeParse("alice test").success).toBe(false);
  });

  it("rejects absolute paths and traversal segments", () => {
    expect(relativePathSchema.parse("folder/sub/file.txt")).toBe(
      "folder/sub/file.txt",
    );
    for (const value of [
      "../secret.txt",
      "folder/../secret.txt",
      "/absolute.txt",
      "C:\\secret.txt",
      "folder//file.txt",
    ]) {
      expect(relativePathSchema.safeParse(value).success).toBe(false);
    }
  });
  it("enforces safe integer byte counts and non-empty patches", () => {
    expect(byteCountSchema.parse(0)).toBe(0);
    expect(byteCountSchema.safeParse(-1).success).toBe(false);
    expect(byteCountSchema.safeParse(Number.MAX_SAFE_INTEGER + 1).success).toBe(
      false,
    );
    expect(patchUserV2Schema.safeParse({}).success).toBe(false);
    expect(
      patchUserV2Schema.safeParse({ displayName: "Updated user" }).success,
    ).toBe(true);
  });

  it("validates the shared settings catalog", () => {
    expect(validateSettingsCatalog()).toBe(true);
  });

  it("declares admin parameter types that match the real default values", () => {
    const defaults = createDefaultAppSettings(new Date("2026-08-06T00:00:00.000Z")) as unknown as Record<string, unknown>;
    // Same section aliases as the admin editor (apps/web/src/admin-config-catalog.ts endpointMap).
    const alias: Record<string, string> = { customization: "userCustomization", storage: "globalLimitCeilings", interface: "interfacePolicy", features: "featureFlags" };
    const jsType: Record<string, string> = { number: "number", bytes: "number", money: "number", string: "string", color: "string", url: "string", email: "string", locale: "string", timezone: "string", boolean: "boolean", list: "array" };
    const read = (path: string) => {
      const [head, ...rest] = path.split(".");
      return [alias[head!] ?? head!, ...rest].reduce<unknown>((value, key) => (value as Record<string, unknown> | null | undefined)?.[key], defaults);
    };
    const offenders = SETTINGS_CATALOG.parameters
      .filter((entry) => entry.scope === "admin" && entry.path && jsType[entry.type.replace("|null", "")])
      .flatMap((entry) => {
        const value = read(entry.path!);
        if (value === null) return entry.nullable || entry.type.endsWith("|null") ? [] : [`${entry.path}: null without nullable`];
        const actual = Array.isArray(value) ? "array" : typeof value;
        if (actual !== jsType[entry.type.replace("|null", "")]) return [`${entry.path}: ${entry.type} but default is ${actual}`];
        if (entry.type === "color" && !/^#[0-9a-f]{6}$/i.test(String(value))) return [`${entry.path}: color must be #rrggbb`];
        return [];
      });
    expect(offenders).toEqual([]);
  });

  it("keeps human-written parameter texts (no generated placeholders or camelCase titles)", () => {
    const placeholder = /Définit la règle de configuration pour|Définit le comportement de cette option|Ajuste la valeur de|Paramètres de cette catégorie/;
    const camelCaseTitle = /^(?:[A-Z][a-z]+ ){2,}[A-Z][a-z]+$/;
    const offenders = SETTINGS_CATALOG.parameters
      .filter((parameter) => placeholder.test(`${parameter.text.fr.description} ${parameter.text.fr.tooltip}`) || camelCaseTitle.test(parameter.text.fr.title))
      .map((parameter) => `${parameter.scope}:${parameter.id}`);
    const genericGroups = SETTINGS_CATALOG.groups.filter((group) => placeholder.test(group.description.fr)).map((group) => group.id);
    expect(offenders).toEqual([]);
    expect(genericGroups).toEqual([]);
  });

  it("does not expose aggregate settings objects as generic editable fields", () => {
    const defaults = createDefaultAppSettings(new Date("2026-08-06T00:00:00.000Z"));
    const adminAliases: Record<string, string> = {
      features: "featureFlags",
      interface: "interfacePolicy",
      customization: "userCustomization",
    };
    const editableTypes = new Set([
      "boolean", "money", "bytes", "number", "list", "tiers", "money-map",
      "color", "url", "select", "theme", "timezone", "text",
    ]);
    const aggregateFields = SETTINGS_CATALOG.parameters.filter((parameter) => {
      const editable = editableTypes.has(parameter.type) || parameter.type.endsWith("|null");
      if (parameter.scope !== "admin" || parameter.component || !editable) return false;
      const [rawRoot = "", ...tail] = parameter.path.split(".");
      const mapped = [adminAliases[rawRoot] ?? rawRoot, ...tail];
      const value = mapped.reduce<unknown>((current, segment) => {
        if (!current || typeof current !== "object") return undefined;
        return (current as Record<string, unknown>)[segment];
      }, defaults);
      return value !== null && typeof value === "object" && !Array.isArray(value);
    });
    expect(aggregateFields.map(({ id, path }) => ({ id, path }))).toEqual([]);
  });

  it("connects every catalog parameter to a persisted or protected backend field", () => {
    const defaults = createDefaultAppSettings(new Date("2026-08-06T00:00:00.000Z"));
    const adminAliases: Record<string, string> = {
      features: "featureFlags",
      interface: "interfacePolicy",
      customization: "userCustomization",
    };
    const protectedVirtualPaths = new Set(["smtp.password"]);
    const profileLimitKeys = new Set([
      ...Object.keys(defaults.defaultTransferLimits),
      ...(defaults.defaultFinancialProfile ? Object.keys(defaults.defaultFinancialProfile) : []),
    ]);
    // Profile-scoped policy parameters mirror admin policy paths (featureFlags, uploadPolicy, etc.)
    const profilePolicyRoots = new Set([
      "featureFlags", "uploadPolicy", "sharingPolicy", "interfacePolicy", "userCustomization", "creditAutomation",
    ]);
    const userPaths = new Set([
      "displayName",
      "email",
      "preferences.locale",
      "preferences.theme",
      "preferences.timezone",
      "preferences.notifyOnUpload",
      "preferences.notifyOnDownload",
      "password",
    ]);
    const hasPath = (root: unknown, path: string) => {
      let current = root;
      for (const segment of path.split(".")) {
        if (!current || typeof current !== "object" || !(segment in current)) return false;
        current = (current as Record<string, unknown>)[segment];
      }
      return true;
    };
    const disconnected = SETTINGS_CATALOG.parameters.filter((parameter) => {
      if (parameter.scope === "profile") {
        if (profileLimitKeys.has(parameter.id)) return false;
        const [root] = parameter.path.split(".");
        if (profilePolicyRoots.has(root ?? "")) return !hasPath(defaults, parameter.path);
        return true;
      }
      if (parameter.scope === "user") return !userPaths.has(parameter.path);
      if (protectedVirtualPaths.has(parameter.path)) return false;
      const [rawRoot = "", ...tail] = parameter.path.split(".");
      const mapped = [adminAliases[rawRoot] ?? rawRoot, ...tail].join(".");
      return !hasPath(defaults, mapped);
    });
    expect(disconnected.map(({ id, path }) => ({ id, path }))).toEqual([]);
  });

  it("keeps every editable catalog parameter mapped to a unique backend field", () => {
    const aliases: Record<string, string> = {
      features: "featureFlags",
      interface: "interfacePolicy",
      customization: "userCustomization",
    };
    const targets = SETTINGS_CATALOG.parameters
      .filter((parameter) => parameter.type !== "object")
      .map((parameter) => {
        const [rawRoot = "", ...tail] = parameter.path.split(".");
        const path = [aliases[rawRoot] ?? rawRoot, ...tail].join(".");
        return `${parameter.scope}:${path}`;
      });
    expect(new Set(targets).size).toBe(targets.length);
  });

  it("validates every JSON-backed default settings section", () => {
    const settings = createDefaultAppSettings(new Date("2026-08-06T00:00:00.000Z"));
    expect(brandingSettingsSchema.parse(settings.branding)).toEqual(settings.branding);
    expect(pwaSettingsSchema.parse(settings.pwa)).toEqual(settings.pwa);
    expect(featureFlagsSchema.parse(settings.featureFlags)).toEqual(settings.featureFlags);
    expect(uploadPolicySchema.parse(settings.uploadPolicy)).toEqual(settings.uploadPolicy);
    expect(sharingPolicySchema.parse(settings.sharingPolicy)).toEqual(settings.sharingPolicy);
    expect(userCustomizationSchema.parse(settings.userCustomization)).toEqual(settings.userCustomization);
    expect(interfacePolicySchema.parse(settings.interfacePolicy)).toEqual(settings.interfacePolicy);
    expect(operationsSettingsSchema.parse(settings.operations)).toEqual(settings.operations);
    expect(limitsSchema.parse(settings.globalLimitCeilings)).toEqual(settings.globalLimitCeilings);
    expect(limitsSchema.parse(settings.defaultTransferLimits)).toEqual(settings.defaultTransferLimits);
    expect(userPreferencesSchema.parse(settings.defaultPreferences)).toEqual(settings.defaultPreferences);
    expect(creditAutomationSchema.parse(settings.creditAutomation)).toEqual(settings.creditAutomation);
    expect(smtpSettingsSchema.parse(settings.smtp)).toEqual(settings.smtp);
    expect(securitySettingsSchema.parse(settings.security)).toEqual(settings.security);
    expect(retentionSettingsSchema.parse(settings.retention)).toEqual(settings.retention);
    expect(creditCatalogSchema.parse(settings.creditCatalog)).toMatchObject(SETTINGS_DEFAULTS.creditCatalog);
  });

});
