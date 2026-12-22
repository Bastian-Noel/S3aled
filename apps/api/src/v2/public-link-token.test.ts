import { describe, expect, it } from "vitest";
import { wordlist as french } from "@scure/bip39/wordlists/french.js";
import {
  generatePublicLinkToken,
  normalizePublicLinkWord,
  PUBLIC_LINK_WORD_COUNT,
} from "./public-link-token.js";

describe("public link tokens", () => {
  it("generates five distinct French dictionary words", () => {
    const normalizedFrench = new Set(french.map(normalizePublicLinkWord));
    for (let index = 0; index < 100; index += 1) {
      const words = generatePublicLinkToken("fr-FR").split("-");
      expect(words).toHaveLength(PUBLIC_LINK_WORD_COUNT);
      expect(new Set(words)).toHaveLength(PUBLIC_LINK_WORD_COUNT);
      expect(words.every((word) => normalizedFrench.has(word))).toBe(true);
      expect(words.every((word) => /^[a-z0-9]+$/u.test(word))).toBe(true);
    }
  });

  it("removes accents, capitals, punctuation and French elisions", () => {
    expect(normalizePublicLinkWord("DÉBORDER")).toBe("deborder");
    expect(normalizePublicLinkWord("MURÈNE")).toBe("murene");
    expect(normalizePublicLinkWord("d’Été")).toBe("ete");
    expect(normalizePublicLinkWord("L\"Orage")).toBe("orage");
    expect(normalizePublicLinkWord("cœur")).toBe("coeur");
  });

  it("falls back to English for an unsupported interface locale", () => {
    expect(generatePublicLinkToken("unknown").split("-")).toHaveLength(5);
  });

  it("keeps every supported locale URL-safe without percent encoding", () => {
    for (const locale of ["en", "es", "fr", "zh"]) {
      expect(generatePublicLinkToken(locale)).toMatch(
        /^[a-z0-9]+(?:-[a-z0-9]+){4}$/u,
      );
    }
  });

  it("writes a short code of unambiguous letters and digits when asked", () => {
    const seen = new Set<string>();
    for (let index = 0; index < 200; index += 1) {
      const code = generatePublicLinkToken("fr", "CODE");
      expect(code).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{4}-[abcdefghjkmnpqrstuvwxyz23456789]{4}-[abcdefghjkmnpqrstuvwxyz23456789]{4}$/u);
      seen.add(code);
    }
    expect(seen.size).toBe(200);
  });
});
