/**
 * Reads the passages to complete of a legal text as simple fields, and writes the answers back in place. The text stays
 * the only thing saved: a line the operator rewrote is left alone, and its brackets are then completed in the text.
 */
import { t } from "./i18n";
import type { LegalPageId, LegalSettings } from "./care-api";
import { legalTemplate } from "./legal-templates";
import { toFill } from "./legal-regions";
import { FILL, typedIn } from "./legal-update";

const MARKS = new RegExp(FILL, "gu");
const what = (mark: string) => mark.replace(/^\[[^:：\]]*[:：]?\s*/u, "").replace(/\]$/u, "");

export interface LegalField { mark: string; value: string; line: number; label: string; hint?: string | undefined; wide?: true | undefined; choices?: Array<[label: string, value: string]> | undefined; host?: true | undefined }

const SERVER_HOST = toFill(t("hébergeur du serveur"));
/** How each passage is asked. Without an entry, the passage itself is the label. */
const ASKED: Array<[passage: string, field: Pick<LegalField, "label" | "hint" | "wide" | "choices" | "host">]> = [
  [t("forme juridique et capital, ou « entrepreneur individuel » (EI), ou rien pour un particulier"), { label: t("Forme juridique"), wide: true, hint: t("Société : ajoutez le capital, par exemple « SAS au capital de 5 000 € »."), choices: [[t("Entrepreneur individuel"), t("entrepreneur individuel (EI)")], [t("Association"), t("association déclarée (loi du 1er juillet 1901)")], [t("Particulier"), t("particulier")]] }],
  [t("siège ou adresse ; un particulier non professionnel peut ne citer que son hébergeur, s’il lui a donné son identité (LCEN, article 1-1)"), { label: t("Adresse"), hint: t("Siège de la société, ou votre adresse. Un particulier non professionnel peut ne citer que son hébergeur, s’il lui a donné son identité (LCEN, article 1-1)."), wide: true }],
  [t("numéro de téléphone"), { label: t("Téléphone") }],
  [t("numéro RCS ou RNE et numéro de TVA, ou « aucune »"), { label: t("Immatriculation"), hint: t("Numéro RCS ou RNE, et numéro de TVA."), choices: [[t("Aucune"), t("aucune")]] }],
  [t("registre du commerce et numéro, numéro de TVA, ou « aucune »"), { label: t("Immatriculation"), hint: t("Registre du commerce et numéro, numéro de TVA."), choices: [[t("Aucune"), t("aucune")]] }],
  [t("nom, adresse et téléphone de l’hébergeur du serveur"), { label: t("Hébergeur du serveur"), hint: t("Là où tourne cette application. Son nom est repris dans « Confidentialité »."), wide: true, host: true }],
  [t("nom"), { label: t("Directeur de la publication"), wide: true, hint: t("La personne qui répond du contenu du site. Dans une société, son dirigeant.") }],
  [t("ce que la loi de votre pays exige en plus, ou « aucune »"), { label: t("Autres mentions"), hint: t("Ce que la loi de votre pays exige en plus."), choices: [[t("Aucune"), t("aucune")]] }],
  [t("hébergeur du serveur"), { label: t("Hébergeur du serveur"), hint: t("Là où tourne cette application.") }],
  [t("pays où vont les données, et la garantie utilisée si elles sortent du vôtre"), { label: t("Où vont les données"), hint: t("Regardez la région de votre serveur et de vos stockages. Hors de votre pays, citez la garantie utilisée."), wide: true, choices: [[t("En France"), t("Les données restent en France.")], [t("Dans l’Union européenne"), t("Les données restent dans l’Union européenne.")], [t("Aussi ailleurs"), t("Certaines données sont traitées hors de l’Union européenne, avec les clauses contractuelles types de la Commission européenne.")]] }],
  [t("autorité compétente de votre pays, et son adresse"), { label: t("Autorité de protection des données"), hint: t("Son nom et son adresse, pour votre pays."), wide: true }],
  [t("engagement de disponibilité, ou absence d’engagement"), { label: t("Disponibilité"), wide: true, choices: [[t("Sans garantie"), t("Nous faisons de notre mieux pour garder le service ouvert, sans garantie de disponibilité.")], [t("Avec maintenances"), t("Le service peut être interrompu pour une maintenance, annoncée à l’avance quand c’est possible.")]] }],
  [t("État, province ou nation, et tribunaux compétents"), { label: t("État, province ou nation, et tribunaux"), wide: true }],
  [t("tribunaux compétents"), { label: t("Tribunaux"), hint: t("Avec un consommateur, la loi décide souvent du tribunal, quoi que dise le texte."), choices: [[t("Ceux que la loi désigne"), t("ceux que la loi désigne")]] }],
  [t("pays"), { label: t("Pays") }],
];
const describe = (mark: string) => ASKED.find(([passage]) => what(mark) === passage)?.[1] ?? { label: what(mark).replace(/^./u, (letter) => letter.toUpperCase()), wide: true as const };

/** A line made only of brackets has nothing to be recognised by, except the line it follows. */
function locate(lines: string[], model: string[], index: number, from: number): number {
  for (let at = from; at < lines.length; at++) if (typedIn(lines[at]!, model[index]!, false)) return at;
  let previous = index - 1;
  while (previous >= 0 && !model[previous]!.trim()) previous--;
  if (previous < 0) return -1;
  const before = lines.findIndex((line, at) => at >= from - 1 && typedIn(line, model[previous]!, false) !== null);
  const only = model[index]!.replace(MARKS, "").trim() === "";
  return only && before >= 0 && lines[before + 1]?.trim() ? before + 1 : -1;
}
function answers(line: string, model: string): Map<string, string> {
  const marks = model.match(MARKS) ?? [];
  const typed = typedIn(line, model, false);
  return new Map(marks.map((mark) => { const value = typed ? typed.get(mark) ?? "" : line; return [mark, value === mark ? "" : value]; }));
}

const modelOf = (page: LegalPageId, legal: LegalSettings) => legal.pages[page].model ?? legalTemplate(page, legal);

/** The passages of a page, in order, and how many brackets remain in lines written by hand. */
export function legalFields(page: LegalPageId, legal: LegalSettings): { fields: LegalField[]; elsewhere: number } {
  const lines = legal.pages[page].text.replaceAll("\r\n", "\n").split("\n");
  const model = modelOf(page, legal).split("\n");
  const fields: LegalField[] = [];
  let from = 0;
  model.forEach((line, index) => {
    if (!MARKS.test(line)) { MARKS.lastIndex = 0; return; }
    MARKS.lastIndex = 0;
    const at = locate(lines, model, index, from);
    if (at < 0) return;
    from = at + 1;
    for (const [mark, value] of answers(lines[at]!, line)) fields.push({ mark, value, line: at, ...describe(mark) });
  });
  const known = new Set(fields.map((field) => field.line));
  return { fields, elsewhere: lines.filter((line, index) => !known.has(index) && line.match(MARKS)).length };
}

/** The text with this answer in place. An emptied field puts its bracket back, so the page cannot be published by mistake. */
export function answerField(page: LegalPageId, legal: LegalSettings, field: Pick<LegalField, "mark" | "line">, value: string): string {
  const lines = legal.pages[page].text.replaceAll("\r\n", "\n").split("\n");
  const line = modelOf(page, legal).split("\n").find((item) => item.includes(field.mark));
  if (line === undefined || lines[field.line] === undefined) return legal.pages[page].text;
  const all = answers(lines[field.line]!, line).set(field.mark, value.replaceAll(/[\r\n]+/gu, " "));
  lines[field.line] = [...all].reduce((text, [mark, answer]) => text.replace(mark, () => (answer.trim() ? answer : mark)), line);
  return lines.join("\n");
}

// ─── The server's host ───────────────────────────────────────────────────────

export interface Host { name: string; address: string; phone: string }
/** Read on each company's own site on 22 December 2026. A telephone it does not give there is left to complete. */
export const HOSTS: Host[] = [
  { name: "OVH SAS", address: "2 rue Kellermann, 59100 Roubaix, France", phone: "" },
  { name: "Scaleway SAS", address: t("8 rue de la Ville-l’Évêque, 75008 Paris, France"), phone: "" },
  { name: "IONOS SARL", address: t("7 place de la Gare, BP 70109, 57200 Sarreguemines Cedex, France"), phone: "0970 808 911" },
  { name: "Clever Cloud SAS", address: "4 rue Voltaire, 44000 Nantes, France", phone: "+33 2 85 52 07 69" },
  { name: "Hetzner Online GmbH", address: "Industriestr. 25, 91710 Gunzenhausen, Allemagne", phone: "+49 9831 505-0" },
  { name: "Infomaniak Network SA", address: t("Rue Eugène-Marziano 25, 1227 Genève, Suisse"), phone: "" },
];
export const OWN_SERVER = t("{{responsable}}, sur son propre serveur, aux coordonnées ci-dessus");
const MISSING: Host = { name: toFill(t("nom de l’hébergeur")), address: toFill(t("adresse de l’hébergeur")), phone: toFill(t("téléphone de l’hébergeur")) };
const PHONE = t(", tél. ");
/** « Nom, adresse, tél. numéro », each missing part keeping its own bracket. */
export function writeHost(host: Host): string {
  if (![host.name, host.address, host.phone].some((part) => part.trim())) return "";
  const part = (key: keyof Host) => (host[key].trim() ? host[key] : MISSING[key]);
  return `${part("name").replaceAll(",", " ")}, ${part("address")}${PHONE}${part("phone")}`;
}
export function readHost(value: string): Host {
  if (!value) return { name: "", address: "", phone: "" };
  const cut = value.lastIndexOf(PHONE);
  const place = cut < 0 ? value : value.slice(0, cut);
  const comma = place.indexOf(", ");
  const host = { name: comma < 0 ? place : place.slice(0, comma), address: comma < 0 ? "" : place.slice(comma + 2), phone: cut < 0 ? "" : value.slice(cut + PHONE.length) };
  for (const key of ["name", "address", "phone"] as const) if (host[key] === MISSING[key]) host[key] = "";
  return host;
}
const shortHost = (value: string) => (value === OWN_SERVER ? t("{{responsable}}, sur son propre serveur") : readHost(value).name.trim());

const serverHost = (legal: LegalSettings) => shortHost(legalFields("notice", legal).fields.find((field) => field.host)?.value ?? "");
/** The name given in the legal notice, wherever a text still asks for it. */
export const withServerHost = (text: string, legal: LegalSettings) => { const name = serverHost(legal); return name ? text.replaceAll(SERVER_HOST, () => name) : text; };

/** A page started from its proposed text, with what another page already answers. */
export function startPage(page: LegalPageId, legal: LegalSettings): LegalSettings {
  const model = legalTemplate(page, legal);
  return { ...legal, pages: { ...legal.pages, [page]: { published: false, text: withServerHost(model, legal), model } } };
}
export function answerPage(page: LegalPageId, legal: LegalSettings, field: LegalField, value: string): LegalSettings {
  const put = (draft: LegalSettings, id: LegalPageId, target: LegalField, answer: string): LegalSettings => {
    const text = answerField(id, draft, target, answer);
    return { ...draft, pages: { ...draft.pages, [id]: { ...draft.pages[id], text } } };
  };
  const next = put(legal, page, field, value);
  if (!field.host || !next.pages.privacy.text.trim()) return next;
  // Follows in the other page only what was never given there, or what came from here.
  const other = legalFields("privacy", next).fields.find((item) => item.mark === SERVER_HOST);
  return other && (!other.value || other.value === shortHost(field.value)) ? put(next, "privacy", other, shortHost(value)) : next;
}
