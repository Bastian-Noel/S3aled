/**
 * What the law says in each region a service may address. Every line was read on an official source on LAW_CHECKED
 * (listed in `sources`); what could not be confirmed is left out or between brackets.
 */
import { currentLanguage, intlLocale, t } from "./i18n";
import type { LegalRegion } from "./care-api";

export const LAW_CHECKED = "2026-12-22";
export const toFill = (what: string) => `[${t("À compléter")}${currentLanguage().startsWith("fr") ? " : " : ": "}${what}]`;

interface Authority { country: string; name: string; url: string }
/** Data protection authority of each country (edpb.europa.eu for the European Union). */
export const AUTHORITIES: Record<string, Authority> = {
  FR: { country: t("France"), name: "CNIL", url: "https://www.cnil.fr/fr/plaintes" },
  DE: { country: t("Allemagne"), name: t("BfDI, ou l’autorité de votre Land"), url: "https://www.bfdi.bund.de" },
  AT: { country: t("Autriche"), name: t("Datenschutzbehörde"), url: "https://www.dsb.gv.at" },
  BE: { country: t("Belgique"), name: t("Autorité de protection des données"), url: "https://www.autoriteprotectiondonnees.be" },
  BG: { country: t("Bulgarie"), name: "CPDP", url: "https://www.cpdp.bg" },
  CY: { country: t("Chypre"), name: t("Commissaire à la protection des données"), url: "https://www.dataprotection.gov.cy" },
  HR: { country: t("Croatie"), name: "AZOP", url: "https://azop.hr" },
  DK: { country: t("Danemark"), name: "Datatilsynet", url: "https://www.datatilsynet.dk" },
  ES: { country: t("Espagne"), name: "AEPD", url: "https://www.aepd.es" },
  EE: { country: t("Estonie"), name: "Andmekaitse Inspektsioon", url: "https://www.aki.ee" },
  FI: { country: t("Finlande"), name: t("Médiateur à la protection des données"), url: "https://tietosuoja.fi/en" },
  GR: { country: t("Grèce"), name: "HDPA", url: "https://www.dpa.gr" },
  HU: { country: t("Hongrie"), name: "NAIH", url: "https://www.naih.hu" },
  IE: { country: t("Irlande"), name: "Data Protection Commission", url: "https://www.dataprotection.ie" },
  IT: { country: t("Italie"), name: t("Garante per la protezione dei dati personali"), url: "https://www.garanteprivacy.it" },
  LV: { country: t("Lettonie"), name: "DVI", url: "https://www.dvi.gov.lv" },
  LT: { country: t("Lituanie"), name: "VDAI", url: "https://vdai.lrv.lt" },
  LU: { country: t("Luxembourg"), name: "CNPD", url: "https://cnpd.lu" },
  MT: { country: t("Malte"), name: "IDPC", url: "https://idpc.org.mt" },
  NL: { country: t("Pays-Bas"), name: "Autoriteit Persoonsgegevens", url: "https://autoriteitpersoonsgegevens.nl" },
  PL: { country: t("Pologne"), name: "UODO", url: "https://uodo.gov.pl" },
  PT: { country: t("Portugal"), name: "CNPD", url: "https://www.cnpd.pt" },
  RO: { country: t("Roumanie"), name: "ANSPDCP", url: "https://www.dataprotection.ro" },
  SK: { country: t("Slovaquie"), name: t("ÚOOÚ SR"), url: "https://dataprotection.gov.sk" },
  SI: { country: t("Slovénie"), name: t("Commissaire à l’information"), url: "https://www.ip-rs.si" },
  SE: { country: t("Suède"), name: "IMY", url: "https://www.imy.se" },
  CZ: { country: t("Tchéquie"), name: t("ÚOOÚ"), url: "https://uoou.gov.cz" },
  GB: { country: t("Royaume-Uni"), name: "Information Commission (ICO)", url: "https://ico.org.uk" },
  CH: { country: t("Suisse"), name: "PFPDT", url: "https://www.edoeb.admin.ch" },
  CA: { country: t("Canada"), name: t("Commissariat à la protection de la vie privée"), url: "https://www.priv.gc.ca/en/report-a-concern/" },
  BR: { country: t("Brésil"), name: "ANPD", url: "https://www.gov.br/anpd" },
};
const OUTSIDE = ["GB", "CH", "CA", "BR"];
export const inUnion = (country: string) => country in AUTHORITIES && !OUTSIDE.includes(country);
/** For the select, France first then by name. */
export const COUNTRIES: Array<[string, string]> = [...Object.entries(AUTHORITIES).map(([code, item]): [string, string] => [code, item.country]), ["US", t("États-Unis")] as [string, string]]
  .sort(([a, left], [b, right]) => (a === "FR" ? -1 : b === "FR" ? 1 : left.localeCompare(right, intlLocale()))).concat([["OTHER", t("Autre pays")]]);
export const countryName = (code: string) => COUNTRIES.find(([id]) => id === code)?.[1] ?? code;

export interface RegionRule {
  label: string;
  /** Longest time to answer a request about personal data. */
  answerDays?: number;
  /** A few lines of the privacy page. */
  privacy(country: string): string[];
  /** What a leak asks for: when, and whom to tell. */
  breach(country: string): string[];
  /** Clauses a client of this region needs. */
  contract: { law: string; clauses: string[] };
  sources: Array<[string, string]>;
}

const GDPR_CLAUSES = [
  t("Traiter les données seulement sur instruction écrite du client, y compris pour un transfert vers un autre pays."),
  t("Réserver l’accès aux personnes tenues à la confidentialité."),
  t("Aider le client à répondre aux demandes des personnes, à protéger les données, à mener ses analyses d’impact et ses échanges avec l’autorité."),
  t("Prévenir le client si une instruction semble contraire à la loi."),
];

export const REGIONS: Record<LegalRegion, RegionRule> = {
  EU: {
    label: t("Union européenne"), answerDays: 30,
    privacy: (country) => [t("Union européenne : vous pouvez saisir l’autorité de protection des données du pays où vous vivez ou travaillez."),
      ...(inUnion(country) ? [] : [t("Union européenne, notre représentant : {toFill}", { toFill: toFill(t("nom et contact du représentant dans l’Union (RGPD, article 27), ou retirer cette ligne si vous en êtes dispensé")) })])],
    breach: (country) => [(inUnion(country) ? country === "FR" ? t("Autorité : {name}, https://notifications.cnil.fr/notifications/. 72 heures après la découverte, sauf si le risque pour les personnes est improbable (RGPD, article 33). Passé ce délai, expliquer le retard.", { name: AUTHORITIES[country]!.name }) : t("Autorité : {name}, {url}. 72 heures après la découverte, sauf si le risque pour les personnes est improbable (RGPD, article 33). Passé ce délai, expliquer le retard.", { name: AUTHORITIES[country]!.name, url: AUTHORITIES[country]!.url }) : t("Autorité : {toFill}. 72 heures après la découverte, sauf si le risque pour les personnes est improbable (RGPD, article 33). Passé ce délai, expliquer le retard.", { toFill: toFill(t("autorité du pays concerné")) })),
      t("Personnes : dès que possible si le risque est élevé (RGPD, article 34)."), t("Registre : noter toutes les fuites, même celles qui ne sont pas notifiées.")],
    contract: { law: t("RGPD, article 28"), clauses: GDPR_CLAUSES },
    sources: [[t("RGPD, articles 12 à 22"), "https://www.cnil.fr/fr/reglement-europeen-protection-donnees/chapitre3"], [t("RGPD, articles 27, 28, 30, 33 et 34"), "https://www.cnil.fr/fr/reglement-europeen-protection-donnees/chapitre4"], [t("Autorités des 27 pays"), "https://www.edpb.europa.eu/about-edpb/about-edpb/members_en"]],
  },
  UK: {
    label: t("Royaume-Uni"), answerDays: 30,
    privacy: (country) => [t("Royaume-Uni : si vous nous adressez une réclamation, nous en accusons réception sous 30 jours. Vous pouvez aussi saisir l’Information Commission (ICO) : https://ico.org.uk"),
      ...(country === "GB" ? [] : [t("Royaume-Uni, notre représentant : {toFill}", { toFill: toFill(t("nom et contact du représentant au Royaume-Uni (UK GDPR, article 27), ou retirer cette ligne si vous en êtes dispensé")) })])],
    breach: () => [t("Autorité : Information Commission (ICO), https://ico.org.uk. 72 heures après la découverte, sauf si le risque pour les personnes est improbable (UK GDPR, article 33)."), t("Personnes : dès que possible si le risque est élevé."), t("Registre : noter toutes les fuites.")],
    contract: { law: t("UK GDPR, article 28"), clauses: GDPR_CLAUSES },
    sources: [[t("UK GDPR, articles 12 et 12A"), "https://www.legislation.gov.uk/eur/2016/679/chapter/III/section/1"], [t("UK GDPR, article 27"), "https://www.legislation.gov.uk/eur/2016/679/article/27"], [t("UK GDPR, article 28"), "https://www.legislation.gov.uk/eur/2016/679/article/28"], [t("UK GDPR, article 33"), "https://www.legislation.gov.uk/eur/2016/679/article/33"], [t("Réclamations, article 164A"), "https://www.legislation.gov.uk/ukpga/2018/12/section/164A"]],
  },
  CH: {
    label: t("Suisse"), answerDays: 30,
    privacy: (country) => [t("Suisse : la réponse à une demande d’accès est gratuite, en principe sous 30 jours. Vous pouvez vous adresser au Préposé fédéral (PFPDT) : https://www.edoeb.admin.ch"),
      ...(country === "CH" ? [] : [t("Suisse, notre représentant : {toFill}", { toFill: toFill(t("nom et adresse du représentant, obligatoire seulement pour un traitement régulier, à grande échelle et à risque élevé (LPD, article 14), sinon retirer cette ligne")) })])],
    breach: () => [t("Autorité : PFPDT, https://databreach.edoeb.admin.ch/report. Dans les meilleurs délais, si le risque pour les personnes est vraisemblablement élevé (LPD, article 24)."), t("Personnes : si c’est nécessaire à leur protection, ou si le PFPDT l’exige.")],
    contract: { law: t("Loi fédérale sur la protection des données (LPD), article 9"), clauses: [t("Faire seulement les traitements que le client pourrait faire lui-même."), t("Garantir la sécurité des données et permettre au client de s’en assurer."), t("Ne faire appel à un autre sous-traitant qu’avec l’autorisation préalable du client."), t("Annoncer au client toute violation de la sécurité des données dans les meilleurs délais (article 24).")] },
    sources: [[t("LPD, articles 9, 14, 19, 24 et 25"), "https://www.fedlex.admin.ch/eli/cc/2022/491/fr"], [t("Droit d’accès, PFPDT"), "https://www.edoeb.admin.ch/fr/droit-dacces"]],
  },
  CA: {
    label: t("Canada"), answerDays: 30,
    privacy: () => [t("Canada : la personne responsable de vos renseignements personnels est {toFill}. Réponse sous 30 jours. Ils peuvent être traités dans un autre pays, où les autorités peuvent y accéder selon ses lois.", { toFill: toFill(t("nom ou titre, et coordonnées")) }),
      t("Canada, plainte : Commissariat à la protection de la vie privée, https://www.priv.gc.ca/en/report-a-concern/ . Au Québec : Commission d’accès à l’information, https://www.cai.gouv.qc.ca")],
    breach: () => [t("Autorité : Commissariat à la protection de la vie privée, https://www.priv.gc.ca/en/report-a-concern/ . Dès que possible, si le risque de préjudice grave est réel."), t("Personnes : dès que possible, dans le même cas."), t("Registre : toutes les fuites, deux ans."), t("Québec : prévenir aussi la Commission d’accès à l’information et les personnes, sans attendre, si le risque de préjudice est sérieux. Registre : cinq ans.")],
    contract: { law: t("LPRPDE et, au Québec, loi sur le secteur privé"), clauses: [t("Donner aux renseignements une protection comparable à celle que la loi impose au client."), t("Les utiliser seulement pour ce contrat, et garder leur caractère confidentiel."), t("Ne pas les garder après la fin du contrat."), t("Prévenir sans délai la personne responsable chez le client de tout manquement à la confidentialité, et lui permettre de vérifier."), t("Québec : évaluer les effets sur la vie privée avant tout envoi hors du Québec.")] },
    sources: [[t("Accès, 30 jours"), "https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/p_principle/principles/p_access/"], [t("Fuites"), "https://www.priv.gc.ca/en/privacy-topics/business-privacy/breaches-and-safeguards/privacy-breaches-at-your-business/gd_pb_201810/"], [t("Québec, incidents"), "https://www.cai.gouv.qc.ca/protection-renseignements-personnels/information-entreprises-privees/incidents-confidentialite-mesures-securite-entreprises"], [t("Québec, loi P-39.1"), "https://www.legisquebec.gouv.qc.ca/fr/document/lc/p-39.1"]],
  },
  US: {
    label: t("États-Unis"), answerDays: 45,
    privacy: () => [t("Californie, si la loi CCPA s’applique à nous : vous pouvez savoir ce que nous gardons, le corriger, l’effacer, refuser sa vente ou son partage et limiter l’usage des données sensibles, sans être désavantagé. Accusé de réception sous 10 jours ouvrés, réponse sous 45 jours. Nous ne vendons ni ne partageons vos données à des fins publicitaires."),
      t("Droit d’auteur (DMCA) : pour demander le retrait d’une œuvre, écrivez à {toFill}", { toFill: toFill(t("nom, adresse, téléphone et e-mail de l’agent déclaré au Copyright Office")) })],
    breach: () => [t("Californie : prévenir les personnes sous 30 jours après la découverte. Au-delà de 500 personnes, envoyer un modèle du message au procureur général sous 15 jours après les avoir prévenues : https://oag.ca.gov/privacy/databreach/reporting"), t("Autres États : {toFill}", { toFill: toFill(t("règles des États des personnes touchées, elles diffèrent")) })],
    contract: { law: t("Californie, CCPA (Civil Code, sections 1798.100 et 1798.140)"), clauses: [t("Traiter les données seulement pour les buts limités de ce contrat."), t("Ne pas les vendre ni les partager, ni les utiliser hors de la relation directe avec le client."), t("Ne pas les croiser avec celles d’autres clients."), t("Donner le même niveau de protection que la loi, et prévenir le client si ce n’est plus possible."), t("Laisser le client vérifier cet usage, et faire cesser un usage non autorisé."), t("Annoncer tout autre sous-traitant, lié par les mêmes obligations.")] },
    sources: [[t("CCPA, questions fréquentes"), "https://cppa.ca.gov/faq.html"], [t("CCPA, texte"), "https://cppa.ca.gov/regulations/pdf/ccpa_statute.pdf"], [t("Fuites, loi SB 446"), "https://leginfo.legislature.ca.gov/faces/billNavClient.xhtml?bill_id=202520260SB446"], [t("Agent DMCA"), "https://www.copyright.gov/dmca-directory/"]],
  },
  BR: {
    label: t("Brésil"), answerDays: 15,
    privacy: () => [t("Brésil : vous pouvez aussi demander la confirmation du traitement, l’anonymisation, la portabilité et la liste de ceux qui reçoivent vos données. Déclaration complète sous 15 jours. Responsable des données (encarregado) : {toFill}. Autorité : ANPD, https://www.gov.br/anpd", { toFill: toFill(t("nom et contact")) })],
    breach: () => [t("Autorité et personnes : ANPD, https://www.gov.br/anpd. 3 jours ouvrés, si la fuite peut causer un risque ou un dommage important (LGPD, article 48). À compléter sous 20 jours ouvrés.")],
    contract: { law: t("LGPD, article 39"), clauses: [t("Traiter les données selon les instructions du client, qui peut en vérifier le respect."), t("Aider le client à répondre aux personnes et à l’ANPD dans leurs délais.")] },
    sources: [[t("LGPD, articles 18, 19, 39, 41 et 48"), "https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm"]],
  },
  OTHER: {
    label: t("Autre pays"),
    privacy: () => [t("Ailleurs : vous avez les droits communs décrits plus haut.")],
    breach: () => [t("Autres pays : {toFill}", { toFill: toFill(t("autorité, délai et règles des pays concernés")) })],
    contract: { law: toFill(t("loi du pays du client")), clauses: [...GDPR_CLAUSES.slice(0, 2), toFill(t("clauses exigées par le pays du client"))] },
    sources: [],
  },
};
export const REGION_IDS = Object.keys(REGIONS) as LegalRegion[];
/** Chosen regions whose own limit is shorter than the answer time set. */
export const tooSlowFor = (regions: readonly LegalRegion[], answerDays: number) => REGION_IDS.filter((id) => regions.includes(id) && (REGIONS[id].answerDays ?? Infinity) < answerDays);
