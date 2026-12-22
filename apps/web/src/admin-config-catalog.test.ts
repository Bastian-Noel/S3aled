import { describe, expect, it } from "vitest";
import { createDefaultAppSettings } from "@s3aled/contracts";
import { ADMIN_CONFIG_SPECS } from "./admin-config-catalog";

describe("admin parameter wiring", () => {
  it("maps every generated field to its backend settings section", () => {
    const settings = createDefaultAppSettings(new Date("2026-08-06T00:00:00.000Z"));
    const virtualSecrets = new Set(["smtp.password"]);
    const disconnected: string[] = [];
    for (const spec of Object.values(ADMIN_CONFIG_SPECS)) {
      const root = (settings as Record<string, unknown>)[spec.property];
      for (const field of spec.groups.flatMap((group) => group.fields)) {
        if (virtualSecrets.has(`${String(spec.property)}.${field.path}`)) continue;
        let current = root;
        for (const segment of field.path.split(".")) {
          if (!current || typeof current !== "object" || !(segment in current)) {
            disconnected.push(`${spec.endpoint}:${String(spec.property)}.${field.path}`);
            break;
          }
          current = (current as Record<string, unknown>)[segment];
        }
      }
    }
    expect(disconnected).toEqual([]);
  });

  it("exposes canonical interface fields used by the profile editor", () => {
    const fields = new Set(
      ADMIN_CONFIG_SPECS.interface?.groups
        .flatMap((group) => group.fields)
        .map((field) => field.path) ?? [],
    );
    expect(fields.has("allowDragAndDrop")).toBe(true);
    expect(fields.has("allowClipboardPaste")).toBe(true);
  });
});