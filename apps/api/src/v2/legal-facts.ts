/** What the legal texts say of the service itself, read from its settings each time: a duration or a storage is never copied. */
import { inLanguage, t, tn } from "./language.js";
import { z } from "zod";
import { backupState } from "./backups.js";
import { getSettings, type V2Context } from "./core.js";
import { getLegal, LEGAL_PAGES } from "./legal.js";
import { mailReady } from "./notifications.js";
import type { StorageConnectorV2 } from "./storage-registry.js";

export type Connectors = () => Promise<StorageConnectorV2[]>;
const DOCUMENTS_KEY = "legal:documents";
export const LEGAL_DOCUMENTS = ["register", "processors", "contract", "breach"] as const;
export const documentSchema = z.object({ id: z.enum(LEGAL_DOCUMENTS), region: z.string().max(10).optional() });
interface Downloaded { at: string; region?: string | undefined; values: Record<string, string> }

const days = (value: number) => tn(value, "{value} jour || {value} jours", { value });
const missing = (what: string) => `[${t("À compléter")} : ${what}]`;
const factLabels = (): Record<string, string> => ({
  service: t("Nom du service"), responsable: t("Responsable du service"), contact: t("E-mail de contact"), stockages: t("Stockages connectés"), "liste-stockages": t("Stockages connectés"), "service-emails": t("Service d’e-mail"), sauvegardes: t("Sauvegardes"),
  "delai-reponse": t("Délai de réponse aux demandes"), "duree-fichiers-recus": t("Fichiers reçus"), "duree-detail": t("Détail d’un partage terminé"), "duree-liens": t("Demandes et liens invités terminés"),
  "duree-technique": t("Sessions fermées et e-mails envoyés"), "duree-journal": t("Journal"), pays: t("Votre pays"), regions: t("Pays de vos utilisateurs"),
});

/** Who really holds the files, from the address of the storage. */
function providerOf(storage: StorageConnectorV2): string {
  if (storage.kind === "LOCAL") return t("disque du serveur de l’application");
  let host = "";
  try { host = new URL(storage.endpoint ?? "").hostname; } catch { /* named below */ }
  const known: Array<[RegExp, string]> = [[/\.r2\.cloudflarestorage\.com$/u, "Cloudflare, Inc. (stockage R2)"], [/\.amazonaws\.com$/u, "Amazon Web Services (stockage S3)"], [/\.backblazeb2\.com$/u, "Backblaze, Inc. (stockage B2)"], [/\.wasabisys\.com$/u, "Wasabi Technologies (stockage S3)"]];
  return known.find(([test]) => test.test(host))?.[1] ?? (host ? t("{host} (stockage compatible S3)", { host }) : missing(t("hébergeur des fichiers")));
}

/** The values go into texts and documents the administrator wrote: always in the language of the service, whoever reads. */
export async function legalFacts(context: V2Context, connectors: Connectors) {
  const facts = await inLanguage((await getSettings(context)).defaultPreferences.locale, () => readFacts(context, connectors));
  return { ...facts, labels: factLabels() };
}

async function readFacts(context: V2Context, connectors: Connectors) {
  const [settings, legal, stored, backups] = await Promise.all([getSettings(context), getLegal(context), connectors(), backupState(context)]);
  const storages = stored.map((item) => ({ label: item.label, provider: providerOf(item) }));
  const names = (ids?: string[]) => [...new Set(stored.filter((item) => !ids || ids.includes(item.id)).map(providerOf))].join(" ; ");
  const copies = names(backups.targets);
  const { retention, operations, smtp } = settings;
  const values: Record<string, string> = {
    service: settings.branding.appName,
    responsable: legal.publisher || missing(t("nom de l’organisme ou de la personne responsable")),
    contact: legal.contactEmail || missing(t("adresse e-mail de contact")),
    stockages: names() || missing(t("hébergeur des fichiers")),
    "service-emails": !smtp.enabled ? t("aucun, le service n’envoie pas d’e-mail") : /\.oraclecloud\.com$/u.test(smtp.host) ? "Oracle (Email Delivery)" : smtp.host || missing(t("service d’e-mail")),
    "liste-stockages": storages.map((item) => `${item.label} : ${item.provider}`).join(" ; "),
    sauvegardes: !backups.enabled ? t("aucune sauvegarde automatique") : !backups.made ? t("activées, mais aucune copie n’est encore faite") : (copies ? t("une copie chiffrée par jour, gardée {kept}, sur le serveur et chez : {copies}", { kept: days(backups.kept), copies }) : t("une copie chiffrée par jour, gardée {kept}, sur le serveur", { kept: days(backups.kept) })),
    "delai-reponse": legal.answerDays === 30 ? t("un mois") : days(legal.answerDays),
    "duree-fichiers-recus": days(retention.receivedFilesGraceDays),
    "duree-detail": days(retention.transferFullDetailRetentionDays),
    "duree-liens": days(retention.closedLinkRetentionDays),
    "duree-technique": days(retention.technicalRecordRetentionDays),
    "duree-journal": days(operations.auditRetentionDays),
    pays: legal.country,
    regions: [...legal.regions].sort().join(", "),
  };
  return { values, storages, documents: (await context.repository.getSetting<Record<string, Downloaded>>(DOCUMENTS_KEY)) ?? {} };
}

/** Remembers what a downloaded document said, to warn when it no longer holds. The document itself is not kept. */
export async function recordDocument(context: V2Context, connectors: Connectors, input: z.infer<typeof documentSchema>) {
  const facts = await legalFacts(context, connectors);
  const documents = { ...facts.documents, [input.id]: { at: context.now().toISOString(), ...(input.region ? { region: input.region } : {}), values: facts.values } };
  await context.repository.putSetting(DOCUMENTS_KEY, documents);
  return { ...facts, documents };
}

export const fillValues = (text: string, values: Record<string, string>) => text.replace(/\{\{\s*([a-z-]+)\s*\}\}/gu, (whole, key: string) => (Object.hasOwn(values, key) ? values[key]! : whole));

/** A draft stays private: only published texts leave the administration. */
export async function publicLegal(context: V2Context, connectors: Connectors) {
  const legal = await getLegal(context);
  const published = LEGAL_PAGES.filter((id) => legal.pages[id].published);
  const { values } = published.length ? await legalFacts(context, connectors) : { values: {} };
  return {
    publisher: legal.publisher, contactEmail: legal.contactEmail, contactText: legal.contactText, updatedAt: legal.updatedAt, answerDays: legal.answerDays,
    pages: Object.fromEntries(published.map((id) => [id, fillValues(legal.pages[id].text, values)])),
    codeAvailable: mailReady(await getSettings(context)),
  };
}
