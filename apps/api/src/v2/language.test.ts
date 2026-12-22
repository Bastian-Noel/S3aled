import { describe, expect, it } from "vitest";
import { formatBytes, inLanguage, later, requestLanguage, say, t } from "./language.js";

describe("language of the server", () => {
  it("picks the language a browser announces, English when none is known", () => {
    expect(requestLanguage("es-MX,es;q=0.9,en;q=0.5")).toBe("es-419");
    expect(requestLanguage("fr-CA")).toBe("fr-CA");
    expect(requestLanguage("zh-CN")).toBe("zh-Hans");
    expect(requestLanguage("xx")).toBe("en");
    expect(requestLanguage(undefined)).toBe("en");
  });
  it("answers in that language, and a region falls back on its language", () => {
    expect(t("Alertes")).toBe("Alertes");
    expect(inLanguage("es", () => t("Alertes"))).toBe("Alertas");
    expect(inLanguage("es-419", () => t("Alertes"))).toBe("Alertas");
    expect(inLanguage("ru", () => formatBytes(1536))).toBe("2 КБ");
  });
  it("says a stored text to each reader in theirs", () => {
    const stored = later("« {name} »", { name: later("Alertes") });
    expect(inLanguage("en", () => say(stored))).toBe("“Alerts”");
    expect(inLanguage("ja", () => say(stored))).toBe("「アラート」");
  });
});
