/** Legal pages, reports and rights over personal data: the public side, the account's and the administration's. */
import { t, tn } from "./i18n";
import { transport } from "./upload-api";

export type LegalPageId = "notice" | "privacy" | "terms";
export type LegalRegion = "EU" | "UK" | "CH" | "CA" | "US" | "BR" | "OTHER";
export interface LegalPage { published: boolean; text: string; /** The proposed text it last followed. */ model?: string | undefined }
export interface LegalSettings {
  publisher: string; contactEmail: string; contactText: string;
  /** Country of the publisher, regions of the users, and days to answer a request about personal data. */
  country: string; regions: LegalRegion[]; answerDays: number;
  pages: Record<LegalPageId, LegalPage>;
  reportsEnabled: boolean; privacyRequestsEnabled: boolean; updatedAt?: string;
}
export interface PublicLegal { publisher: string; contactEmail: string; contactText: string; answerDays: number; updatedAt?: string; pages: Partial<Record<LegalPageId, string>>; codeAvailable: boolean }
export const loadPublicLegal = () => transport.request<PublicLegal>("/v2/public/legal");
export const loadLegal = () => transport.request<LegalSettings>("/v2/admin/legal");
export const saveLegal = ({ updatedAt: _date, ...body }: LegalSettings) => transport.request<LegalSettings>("/v2/admin/legal", { method: "PUT", body });
/** Current values of the settings the texts cite, and what each downloaded document said. */
export interface LegalFacts { values: Record<string, string>; labels: Record<string, string>; storages: Array<{ label: string; provider: string }>; documents: Record<string, { at: string; region?: LegalRegion; values: Record<string, string> }> }
export const loadLegalFacts = () => transport.request<LegalFacts>("/v2/admin/legal/facts");
export const recordLegalDocument = (id: string, region?: LegalRegion) => transport.request<LegalFacts>("/v2/admin/legal/documents", { method: "POST", body: { id, ...(region ? { region } : {}) } });
export const answerTime = (days: number) => (days === 30 ? t("un mois") : tn(days, "{days} jour || {days} jours", { days }));

// ─── Reports ─────────────────────────────────────────────────────────────────
export type LinkKind = "transfer" | "file_request" | "guest_pass";
export const REPORT_REASONS = {
  MALWARE: t("Virus ou fichier dangereux"), PHISHING: t("Hameçonnage ou arnaque"), ILLEGAL: t("Contenu illégal"), ABUSE: t("Violence, haine ou harcèlement"),
  COPYRIGHT: t("Droit d’auteur"), PRIVACY: t("Vie privée ou données personnelles"), OTHER: t("Autre raison"),
} as const;
export type ReportReason = keyof typeof REPORT_REASONS;
export interface ReportItem {
  id: string; target: { kind: LinkKind; id: string; ownerId: string }; reason: ReportReason; details: string; email?: string;
  status: "OPEN" | "BLOCKED" | "DISMISSED" | "REMOVED"; createdAt: string; handledAt?: string; note?: string; path?: string;
  owner: { id: string; displayName: string; username: string; status: string } | null;
  link: { status: string; createdAt: string; expiresAt: string; blocked: boolean; byGuest: boolean; encrypted: boolean; files: number; bytes: number } | null;
}
export type ReportDecision = "BLOCK" | "UNBLOCK" | "DISMISS" | "DELETE_FILES";
export const sendReport = (body: { kind: LinkKind; token: string; reason: ReportReason; details: string; email?: string; shareLink: boolean }) =>
  transport.request("/v2/public/reports", { method: "POST", body });
export const loadReports = () => transport.request<{ items: ReportItem[] }>("/v2/admin/reports");
export const decideReport = (id: string, decision: ReportDecision, note: string) =>
  transport.request<{ items: ReportItem[] }>(`/v2/admin/reports/${encodeURIComponent(id)}/decision`, { method: "POST", body: { decision, ...(note.trim() ? { note } : {}) } });

/** The public part of a link of this service. What follows « # » is the key: it is dropped here and never sent. */
export function readLink(text: string): { kind: LinkKind; token: string } | null {
  let path = text.trim().split("#")[0]!.split("?")[0]!;
  try { path = new URL(path, window.location.origin).pathname; } catch { return null; }
  const parts = path.split("/").filter(Boolean).map((part) => { try { return decodeURIComponent(part); } catch { return ""; } });
  if (parts.length === 2 && parts[1]) {
    if (parts[0] === "demande") return { kind: "file_request", token: parts[1] };
    if (parts[0] === "invite") return { kind: "guest_pass", token: parts[1] };
    if (parts[0] === "download") return { kind: "transfer", token: parts[1] };
  }
  return parts.length === 1 && parts[0] ? { kind: "transfer", token: parts[0] } : null;
}

// ─── Personal data ───────────────────────────────────────────────────────────
export type PrivacyKind = "ACCESS" | "ERASE" | "CORRECT" | "OBJECT";
export const PRIVACY_KINDS: Record<PrivacyKind | "DELETE_ACCOUNT", string> = {
  ACCESS: t("Voir ses données"), ERASE: t("Effacer ses données"), CORRECT: t("Corriger une erreur"), OBJECT: t("S’opposer à une utilisation"), DELETE_ACCOUNT: t("Supprimer son compte"),
};
export interface FoundItem { kind: "ACCOUNT" | "DEPOSIT" | "LINK" | "GUEST_SEND" | "RECEIPT" | "EMAIL" | "SIGNUP" | "REPORT"; date: string; with?: string; about?: string; name?: string }
export function describeFound(item: FoundItem): string {
  const about = item.about ? ` ${t("« {name} »", { name: item.about })}` : "";
  switch (item.kind) {
    case "ACCOUNT": return t("Un compte avec cette adresse");
    case "DEPOSIT": return item.name ? t("Fichiers déposés pour {with}, demande{about}, sous le nom « {name} »", { with: item.with, about, name: item.name }) : t("Fichiers déposés pour {with}, demande{about}", { with: item.with, about });
    case "LINK": return t("Adresse indiquée par {with} pour le lien{about}", { with: item.with, about });
    case "GUEST_SEND": return t("Envoi en cours par le lien invité{about} de {with}", { about, with: item.with });
    case "RECEIPT": return t("Adresse donnée pour un accusé de réception");
    case "EMAIL": return t("E-mail envoyé à cette adresse");
    case "SIGNUP": return t("Demande de création de compte");
    case "REPORT": return t("Signalement envoyé avec cette adresse");
  }
}
export interface MyPrivacyRequest { id: string; kind: PrivacyKind | "DELETE_ACCOUNT"; message: string; status: "OPEN" | "DONE" | "REFUSED" | "CANCELLED"; createdAt: string; dueAt: string; closedAt?: string; reply?: string }
export interface PrivacyRequestItem extends MyPrivacyRequest { email?: string; user: { id: string; displayName: string; username: string; status: string; files: number } | null; found: FoundItem[] }
export const sendPrivacyCode = (email: string) => transport.request("/v2/public/privacy/code", { method: "POST", body: { email } });
export const sendPrivacyRequest = (body: { email: string; code: string; kind: PrivacyKind; message: string }) =>
  transport.request<{ answered: boolean; dueAt: string; hasAccount: boolean; found: FoundItem[] }>("/v2/public/privacy/requests", { method: "POST", body });
export const loadMyPrivacyRequests = () => transport.request<{ items: MyPrivacyRequest[]; answerDays: number }>("/v2/me/privacy-requests");
export const askAccountDeletion = (message: string) => transport.request<{ items: MyPrivacyRequest[] }>("/v2/me/privacy-requests", { method: "POST", body: { message } });
export const cancelMyPrivacyRequest = (id: string) => transport.request<{ items: MyPrivacyRequest[] }>(`/v2/me/privacy-requests/${encodeURIComponent(id)}`, { method: "DELETE" });
export const loadPrivacyRequests = () => transport.request<{ items: PrivacyRequestItem[] }>("/v2/admin/privacy-requests");
export const decidePrivacyRequest = (id: string, decision: "ACCEPT" | "REFUSE" | "DONE", reply: string) =>
  transport.request<{ items: PrivacyRequestItem[] }>(`/v2/admin/privacy-requests/${encodeURIComponent(id)}/decision`, { method: "POST", body: { decision, ...(reply.trim() ? { reply } : {}) } });

export function saveTextFile(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = name; anchor.hidden = true;
  document.body.append(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export const downloadMyData = async () => saveTextFile(`mes-donnees-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await transport.request<unknown>("/v2/me/data-export"), null, 2), "application/json");
