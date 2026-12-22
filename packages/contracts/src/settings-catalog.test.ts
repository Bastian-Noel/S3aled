import { describe, expect, it } from "vitest";
import defaults from "./settings-defaults.json" with { type: "json" };
import { KNOWN_PARAMETER_TYPES, SETTINGS_CATALOG, validateSettingsCatalog } from "./settings-catalog.js";

/** Catalog sections whose stored settings live under another key. */
const SECTION_STORAGE: Record<string, string> = { customization: "userCustomization" };
/** Stored server-side only (encrypted), never part of the defaults file. */
const NOT_IN_DEFAULTS = new Set(["smtp.password"]);

const valueAt = (path: string) => {
  const [head, ...rest] = path.split(".");
  return [SECTION_STORAGE[head!] ?? head!, ...rest].reduce<unknown>(
    (value, key) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined),
    defaults,
  );
};
const admin = SETTINGS_CATALOG.parameters.filter((parameter) => parameter.scope === "admin");

describe("settings catalog", () => {
  it("is structurally valid", () => {
    expect(validateSettingsCatalog()).toBe(true);
  });

  it("only uses renderable types and gives every list real choices", () => {
    for (const parameter of SETTINGS_CATALOG.parameters) {
      expect(KNOWN_PARAMETER_TYPES.has(parameter.type), parameter.id).toBe(true);
      if (parameter.type.startsWith("select")) expect(parameter.options?.length ?? 0, parameter.id).toBeGreaterThan(0);
    }
  });

  it("has a default for every admin parameter, inside its choices", () => {
    for (const parameter of admin) {
      if (NOT_IN_DEFAULTS.has(parameter.id)) continue;
      const value = valueAt(parameter.path);
      expect(value, `${parameter.id} → ${parameter.path}`).not.toBeUndefined();
      if (parameter.options?.length && value !== null && typeof value === "string")
        expect(parameter.options.map((option) => option.value), parameter.id).toContain(value);
    }
  });

  it("speaks French to the admin: no raw codes, null or English placeholders", () => {
    const rawCode = /\b[A-Z]+_[A-Z_]+\b|\b[Nn]ull\b|\b(?:ALLOW|BLOCK|ALLOWED|FORBIDDEN|REQUIRED|DISABLED|PASSPHRASE|CLASSIC|TOKENS|CURRENCY|HIDDEN)\b/u;
    for (const parameter of SETTINGS_CATALOG.parameters) {
      const { title, description, tooltip } = parameter.text.fr;
      for (const text of [title, description, tooltip]) expect(text, parameter.id).not.toMatch(rawCode);
      for (const option of parameter.options ?? []) expect(option.label.fr.trim(), `${parameter.id}=${option.value}`).not.toBe("");
    }
  });
});
