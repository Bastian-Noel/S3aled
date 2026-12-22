import { cloneElement, Fragment, type ReactElement, type ReactNode } from "react";
import {
  DEFAULT_LANGUAGE, fillMessage, intlLocaleOf, isLanguage, languageChain, LANGUAGES, localizeSettingsCatalog, pickLanguage, pluralForm,
  sizeUnits, type Catalogue, type LanguageCode, type MessageValues,
} from "@s3aled/contracts";
import type { InterfaceCatalog } from "./i18n-catalog";

export type AppLocale = LanguageCode;

const STORAGE_KEY = "s3aled.interface-locale.v2";
/** French is the language of the source texts: it needs no file. */
const FILES = import.meta.glob<Catalogue>("./locales/*/*.json", { import: "default" });

let language: LanguageCode = "fr";
let messages: Catalogue = {};
const loaded = new Set<string>();

/** The text in the language of the page. Every page is imported after its texts are loaded: constants can use it too. */
export function t(source: string, values?: MessageValues): string {
  return fillMessage(messages[source] ?? source, values);
}

/** « one || several »: the form that suits the number, in the language of the page. */
export function tn(count: number, source: string, values?: MessageValues): string {
  const translated = messages[source];
  return fillMessage(pluralForm(translated ?? source, count, translated ? intlLocale() : "fr-FR"), values);
}

/** A sentence with a link or an emphasis inside: <0>…</0> is drawn by the first function, <1>…</1> by the second. */
export function rich(text: string, wraps: ReadonlyArray<(text: string) => ReactElement>): ReactNode {
  return text.split(/(<\d>.*?<\/\d>)/gsu).map((part, index) => {
    const match = /^<(\d)>(.*)<\/\d>$/su.exec(part);
    const wrap = match && wraps[Number(match[1])];
    return wrap ? cloneElement(wrap(match[2]!), { key: index }) : <Fragment key={index}>{part}</Fragment>;
  });
}

export const currentLanguage = (): LanguageCode => language;
/** For dates and numbers. */
export const intlLocale = (): string => intlLocaleOf(language);
export const byteUnits = () => sizeUnits(language);

function chosenLanguage(): LanguageCode | undefined {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isLanguage(stored) ? stored : undefined;
  } catch {
    return undefined;
  }
}
/** Someone who picked a language here keeps it, whatever the account says. */
export const hasChosenLanguage = (): boolean => chosenLanguage() !== undefined;

/** « app »: what every visitor reads. « admin »: the texts of the administration, loaded with it. */
export async function loadTexts(part: "app" | "admin"): Promise<void> {
  if (loaded.has(part)) return;
  loaded.add(part);
  if (part === "app") {
    language = chosenLanguage() ?? pickLanguage(navigator.languages) ?? DEFAULT_LANGUAGE;
    document.documentElement.lang = language;
  }
  const files = await Promise.all(languageChain(language).map((code) => FILES[`./locales/${code}/${part}.json`]?.()));
  // The most precise file is written last: it wins.
  messages = Object.assign({}, messages, ...files.reverse());
  localizeSettingsCatalog(t);
}

/** Texts are read when a page starts: another language needs a new start. */
export function setLanguage(code: LanguageCode): void {
  if (code === language && chosenLanguage() === code) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, code);
  } catch {
    // Storage can be unavailable in hardened or private browser contexts.
  }
  if (code !== language) window.location.reload();
}

/** « a, b et c », or « a, b ou c ». */
export const listOf = (parts: string[], link: "and" | "or" = "and") => new Intl.ListFormat(intlLocale(), { type: link === "and" ? "conjunction" : "disjunction" }).format(parts);

let interfaceTexts: InterfaceCatalog;
export const provideInterfaceTexts = (texts: InterfaceCatalog) => { interfaceTexts = texts; };

export function useI18n() {
  return { locale: language, intlLocale: intlLocale(), messages: interfaceTexts, availableLocales: LANGUAGES, setLocale: setLanguage };
}
