import { randomInt } from "node:crypto";
import { wordlist as english } from "@scure/bip39/wordlists/english.js";
import { wordlist as french } from "@scure/bip39/wordlists/french.js";
import { wordlist as spanish } from "@scure/bip39/wordlists/spanish.js";
import { wordlist as simplifiedChinese } from "@scure/bip39/wordlists/simplified-chinese.js";

export const PUBLIC_LINK_WORD_COUNT = 5;
/** Letters and digits without look-alikes (0/o, 1/l/i): 31 symbols, 12 of them ≈ 59 bits, as strong as five words. */
export const PUBLIC_LINK_CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const PUBLIC_LINK_CODE_LENGTH = 12;
export type PublicLinkFormat = "WORDS" | "CODE";

/** A short public-link capability, grouped by four for reading aloud: "k7m2-x9qa-3fhp". */
export function generatePublicLinkCode(): string {
  let code = "";
  for (let index = 0; index < PUBLIC_LINK_CODE_LENGTH; index += 1) code += PUBLIC_LINK_CODE_ALPHABET[randomInt(PUBLIC_LINK_CODE_ALPHABET.length)];
  return code.match(/.{4}/gu)!.join("-");
}

const dictionaries: Record<string, readonly string[]> = {
  en: english,
  es: spanish,
  fr: french,
  zh: simplifiedChinese,
};

/** Converts dictionary entries into a single, unescaped URL path segment. */
export function normalizePublicLinkWord(word: string): string {
  return word
    .trim()
    .toLowerCase()
    .replace(/^([dl])[’'"]+/u, "")
    .replace(/œ/gu, "oe")
    .replace(/æ/gu, "ae")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .replace(/[^a-z0-9]/gu, "");
}

/** Generates a readable public-link capability using five cryptographically selected words. */
export function generatePublicLinkToken(locale: string, format: PublicLinkFormat = "WORDS"): string {
  if (format === "CODE") return generatePublicLinkCode();
  const language = locale.trim().toLowerCase().split(/[-_]/u)[0] ?? "en";
  const requestedDictionary = dictionaries[language] ?? english;
  const normalizedDictionary = [
    ...new Set(
      requestedDictionary.map(normalizePublicLinkWord).filter(Boolean),
    ),
  ];
  // Dictionaries using a non-Latin script cannot be converted safely without
  // transliteration. Fall back to the English list to keep every link ASCII.
  const dictionary =
    normalizedDictionary.length >= PUBLIC_LINK_WORD_COUNT
      ? normalizedDictionary
      : [...new Set(english.map(normalizePublicLinkWord).filter(Boolean))];
  const selected = new Set<number>();
  while (selected.size < PUBLIC_LINK_WORD_COUNT)
    selected.add(randomInt(dictionary.length));
  return [...selected].map((index) => dictionary[index]!).join("-");
}
