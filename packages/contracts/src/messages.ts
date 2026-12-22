/**
 * Texts of the application. The source language is French: each text is its own key, and a language file gives its
 * translation. `scripts/i18n.mjs` checks that no language misses one.
 *
 *   « Bonjour {name} »                       {name} is replaced by a value
 *   « {count} fichier || {count} fichiers »  one form per plural category of the language, in the order one, few, many, other
 *   « Voir <0>mes données</0> »              <0> marks a link or an emphasis inside the sentence
 */
export type Catalogue = Readonly<Record<string, string>>;
export type MessageValues = Readonly<Record<string, string | number | false | null | undefined>>;

export const PLURAL_SEPARATOR = " || ";

/** Languages offered, each under its own name. A region is listed only where its texts really differ. */
export const LANGUAGES = [
  { code: "en", label: "English", intl: "en-US" },
  { code: "en-GB", label: "English (UK)", intl: "en-GB" },
  { code: "fr", label: "Français", intl: "fr-FR" },
  { code: "fr-CA", label: "Français (Québec)", intl: "fr-CA" },
  { code: "es", label: "Español", intl: "es-ES" },
  { code: "es-419", label: "Español (Latinoamérica)", intl: "es-419" },
  { code: "pt", label: "Português (Brasil)", intl: "pt-BR" },
  { code: "pt-PT", label: "Português (Portugal)", intl: "pt-PT" },
  { code: "de", label: "Deutsch", intl: "de-DE" },
  { code: "it", label: "Italiano", intl: "it-IT" },
  { code: "nl", label: "Nederlands", intl: "nl-NL" },
  { code: "ru", label: "Русский", intl: "ru-RU" },
  { code: "el", label: "Ελληνικά", intl: "el-GR" },
  { code: "id", label: "Bahasa Indonesia", intl: "id-ID" },
  { code: "hi", label: "हिन्दी", intl: "hi-IN" },
  { code: "bn", label: "বাংলা", intl: "bn-BD" },
  { code: "zh-Hans", label: "简体中文", intl: "zh-CN" },
  { code: "ja", label: "日本語", intl: "ja-JP" },
] as const;
export type LanguageCode = (typeof LANGUAGES)[number]["code"];
export const LANGUAGE_CODES: readonly LanguageCode[] = LANGUAGES.map((language) => language.code);
export const DEFAULT_LANGUAGE: LanguageCode = "en";

export const intlLocaleOf = (code: LanguageCode): string => LANGUAGES.find((language) => language.code === code)!.intl;
export const isLanguage = (code: unknown): code is LanguageCode => LANGUAGE_CODES.includes(code as LanguageCode);
/** The files to read for a language, the most precise first: fr-CA only holds what differs from fr. */
export const languageChain = (code: LanguageCode): LanguageCode[] => {
  const base = code.split("-")[0];
  return code !== base && isLanguage(base) ? [code, base] : [code];
};

/** The best language offered for the ones a browser asks for, in its order of preference. */
export function pickLanguage(wanted: readonly string[], offered: readonly string[] = LANGUAGE_CODES): LanguageCode | undefined {
  const choices = LANGUAGE_CODES.filter((code) => offered.includes(code));
  for (const tag of wanted) {
    const [base, ...rest] = tag.toLowerCase().split(/[-_]/u);
    const region = rest.at(-1);
    const exact = choices.find((code) => code.toLowerCase() === tag.toLowerCase());
    if (exact) return exact;
    if (base === "es" && region && region !== "es" && choices.includes("es-419")) return "es-419";
    if (base === "en" && region && ["au", "ie", "nz", "za", "in"].includes(region) && choices.includes("en-GB")) return "en-GB";
    const general = choices.find((code) => code.toLowerCase().split("-")[0] === base && !(base === "zh" && /^(?:tw|hk|mo|hant)$/u.test(region ?? "")));
    if (general) return general;
  }
  return undefined;
}

/** « fr-CA,fr;q=0.9,en;q=0.8 » as a list, most wanted first. */
export function parseAcceptLanguage(header: string | undefined): string[] {
  return (header ?? "").slice(0, 300).split(",").map((part) => {
    const [tag, quality] = part.trim().split(/;\s*q=/u);
    return { tag: tag ?? "", quality: quality === undefined ? 1 : Number(quality) || 0 };
  }).filter((entry) => entry.tag && entry.quality > 0).sort((left, right) => right.quality - left.quality).map((entry) => entry.tag);
}

export function fillMessage(message: string, values?: MessageValues): string {
  if (!values) return message;
  // « {{name}} » belongs to the e-mail templates: left as it is.
  return message.replace(/(?<!\{)\{(\w+)\}(?!\})/gu, (whole, name: string) => (name in values ? String(values[name] || (values[name] === 0 ? 0 : "")) : whole));
}

const PLURAL_INDEX: Partial<Record<Intl.LDMLPluralRule, number>> = { one: 0, few: 1, many: 2 };
const pluralRules = new Map<string, Intl.PluralRules>();

export function pluralForm(message: string, count: number, intlLocale: string): string {
  const forms = message.split(PLURAL_SEPARATOR);
  if (forms.length === 1) return message;
  let rules = pluralRules.get(intlLocale);
  if (!rules) pluralRules.set(intlLocale, (rules = new Intl.PluralRules(intlLocale)));
  return forms[Math.min(PLURAL_INDEX[rules.select(Math.abs(count))] ?? forms.length - 1, forms.length - 1)]!;
}

/** Units of a file size, from the byte up. */
export function sizeUnits(code: LanguageCode): readonly [string, string, string, string, string] {
  const base = code.split("-")[0];
  return base === "fr" ? ["o", "Ko", "Mo", "Go", "To"] : base === "ru" ? ["Б", "КБ", "МБ", "ГБ", "ТБ"] : ["B", "KB", "MB", "GB", "TB"];
}
