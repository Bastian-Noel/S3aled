/**
 * Texts of the server. The source texts are French, as in the web application; the other languages are in `locales/`.
 * - `t` / `tn`: a text for the person who asked, in the language their browser announces.
 * - `later` / `laterCount`: a text kept without a language (an alert), said by `say` to each reader in theirs.
 * - `mark`: a text of a constant, translated by `t` where it is used.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import {
  DEFAULT_LANGUAGE, fillMessage, intlLocaleOf, isLanguage, languageChain, parseAcceptLanguage, pickLanguage, pluralForm, sizeUnits,
  type Catalogue, type LanguageCode, type MessageValues,
} from "@s3aled/contracts";
import { catalogues } from "../locales/index.js";

const current = new AsyncLocalStorage<LanguageCode>();
const merged = new Map<LanguageCode, Catalogue>();
const messagesOf = (code: LanguageCode): Catalogue => {
  let messages = merged.get(code);
  if (!messages) merged.set(code, (messages = Object.assign({}, ...languageChain(code).map((item) => catalogues[item] ?? {}).reverse()) as Catalogue));
  return messages;
};

/** Without anyone asking (start of the server), the source language. */
export const currentLanguage = (): LanguageCode => current.getStore() ?? "fr";
export const askedLanguage = (): LanguageCode | undefined => current.getStore();
export const intlLocale = (): string => intlLocaleOf(currentLanguage());
export const inLanguage = <T>(code: string, run: () => T): T => current.run(isLanguage(code) ? code : DEFAULT_LANGUAGE, run);
export const requestLanguage = (header: string | undefined): LanguageCode => pickLanguage(parseAcceptLanguage(header)) ?? DEFAULT_LANGUAGE;

export const t = (source: string, values?: MessageValues): string => fillMessage(messagesOf(currentLanguage())[source] ?? source, values);
export const tn = (count: number, source: string, values?: MessageValues): string => {
  const translated = messagesOf(currentLanguage())[source];
  return fillMessage(pluralForm(translated ?? source, count, translated ? intlLocale() : "fr-FR"), values);
};
export const mark = (source: string): string => source;

/** 1 536 → « 1,5 Ko » */
export const formatBytes = (bytes: number, decimals = 1): string => {
  const units = sizeUnits(currentLanguage());
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value.toLocaleString(intlLocale(), { maximumFractionDigits: unit > 1 ? decimals : 0 })} ${units[unit]}`;
};
export const formatDay = (iso: string, timeZone?: string): string => new Date(iso).toLocaleDateString(intlLocale(), { dateStyle: "long", ...(timeZone ? { timeZone } : {}) });

/** A text without a language yet; a size or a date is written in the way of the reader too. */
export interface LaterText { text: string; count?: number; values?: Record<string, Text | number> }
export type Text = string | LaterText | { bytes: number } | { day: string; timeZone?: string } | Text[];
export const later = (text: string, values?: Record<string, Text | number>): LaterText => ({ text, ...(values ? { values } : {}) });
export const laterCount = (count: number, text: string, values?: Record<string, Text | number>): LaterText => ({ text, count, ...(values ? { values } : {}) });

export function say(text: Text): string {
  if (typeof text === "string") return text;
  if (Array.isArray(text)) return text.map(say).filter(Boolean).join(" ");
  if ("bytes" in text) return formatBytes(text.bytes);
  if ("day" in text) return formatDay(text.day, text.timeZone);
  const values = Object.fromEntries(Object.entries(text.values ?? {}).map(([key, value]) => [key, typeof value === "number" ? value : say(value)]));
  return text.count === undefined ? t(text.text, values) : tn(text.count, text.text, values);
}
