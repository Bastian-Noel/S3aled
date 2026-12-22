import { fillMessage, languageChain, parseAcceptLanguage, pickLanguage, pluralForm, sizeUnits } from "@s3aled/contracts";
import { describe, expect, it } from "vitest";
import { rich, t, tn } from "./i18n";

describe("texts", () => {
  it("fills the values and leaves the e-mail variables alone", () => {
    expect(fillMessage("Bonjour {name}, {{user.name}} {{name}} {other}", { name: "Ada" })).toBe("Bonjour Ada, {{user.name}} {{name}} {other}");
    expect(fillMessage("{a}{b}{c}", { a: 0, b: false, c: undefined })).toBe("0");
  });

  it("shows the source when nothing is loaded", () => {
    expect(t("Fermer")).toBe("Fermer");
    expect(tn(1, "{n} fichier || {n} fichiers", { n: 1 })).toBe("1 fichier");
    expect(tn(0, "{n} fichier || {n} fichiers", { n: 0 })).toBe("0 fichier");
    expect(tn(2, "{n} fichier || {n} fichiers", { n: 2 })).toBe("2 fichiers");
  });

  it("follows the plural rules of each language", () => {
    const russian = "файл || файла || файлов";
    expect([1, 2, 5, 11, 21, 22].map((count) => pluralForm(russian, count, "ru-RU"))).toEqual(["файл", "файла", "файлов", "файлов", "файл", "файла"]);
    expect([0, 1, 2].map((count) => pluralForm("file || files", count, "en-US"))).toEqual(["files", "file", "files"]);
    expect(pluralForm("ファイル", 5, "ja-JP")).toBe("ファイル");
    expect(pluralForm("archivo || archivos", 1_000_000, "es-ES")).toBe("archivos");
  });

  it("draws what a sentence marks", () => {
    expect(rich("Voir <0>ici</0>.", [(text) => <b>{text}</b>])).toHaveLength(3);
  });
});

describe("language of a visitor", () => {
  it("takes the first one the application speaks", () => {
    expect(pickLanguage(["cs", "de-AT", "en"])).toBe("de");
    expect(pickLanguage(["fr-CA"])).toBe("fr-CA");
    expect(pickLanguage(["fr-BE"])).toBe("fr");
    expect(pickLanguage(["es-MX"])).toBe("es-419");
    expect(pickLanguage(["en-AU"])).toBe("en-GB");
    expect(pickLanguage(["pt-PT"])).toBe("pt-PT");
    expect(pickLanguage(["zh-CN"])).toBe("zh-Hans");
    expect(pickLanguage(["zh-TW", "ja"])).toBe("ja");
    expect(pickLanguage(["cs"])).toBeUndefined();
    expect(pickLanguage(["fr", "es"], ["es", "en"])).toBe("es");
  });

  it("reads the header of a browser", () => {
    expect(parseAcceptLanguage("fr;q=0.5, en-GB, *;q=0")).toEqual(["en-GB", "fr"]);
    expect(languageChain("fr-CA")).toEqual(["fr-CA", "fr"]);
    expect(languageChain("zh-Hans")).toEqual(["zh-Hans"]);
    expect(sizeUnits("fr-CA")[2]).toBe("Mo");
  });
});
