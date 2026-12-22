import { intlLocale, t, tn } from "./i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { findSetting, SETTINGS_CATALOG } from "@s3aled/contracts";
import { exportAdminAudit, loadAdminAudit, type AdminState, type AuditCategory, type AuditFilters, type AuditItem } from "./control-api";
import { ControlNotice } from "./control-shell";
import { SectionTitle, SelectField, TextField } from "./control-fields";
import { friendlyApiError } from "./upload-api";
import { formatSize } from "./upload-model";
import type { IconName } from "./components/icon";
import { EmptyState } from "./design/components";
import { foldNeighbours, Timeline, type TimelineEntry } from "./design/timeline";

const CATEGORIES: Record<AuditCategory, { label: string; icon: IconName }> = {
  ACCESS: { label: t("Connexions"), icon: "lock" },
  ACCOUNTS: { label: t("Comptes"), icon: "user" },
  SHARES: { label: t("Partages"), icon: "link" },
  RECEIVING: { label: t("Réception"), icon: "inbox" },
  SETTINGS: { label: t("Paramètres"), icon: "pencil" },
  STORAGE: { label: t("Stockage"), icon: "storage" },
  MONEY: { label: t("Argent"), icon: "wallet" },
  AUTOMATION: { label: t("Automatisations"), icon: "refresh" },
};
const PERIODS = [
  { id: "all", label: t("Tout"), days: null }, { id: "today", label: t("Aujourd’hui"), days: 0 }, { id: "week", label: t("7 jours"), days: 6 }, { id: "month", label: t("30 jours"), days: 29 }, { id: "custom", label: t("Dates…"), days: null },
] as const;
type Period = (typeof PERIODS)[number]["id"];

const DANGER = /(delete|revoke|failed)/u;
const SOURCES: Record<string, string> = { ACCOUNT: t("envoi d’un compte"), FILE_REQUEST: t("demande de fichiers"), GUEST_PASS: t("lien invité") };
const REASONS: Record<string, string> = { "Transfer revoked": t("partage révoqué"), "Transfer expired": t("partage expiré"), "Download limit reached": t("limite de téléchargements atteinte"), "Broken transfer repaired by orphan scan": t("partage abîmé, réparé par le nettoyage") };
const RULE_ACTIONS: Record<string, string> = { GRANT_WALLET_FUNDS: "versement", SET_BUDGET_LIMIT: t("budget de période fixé"), RESET_PERIOD_COUNTERS: t("compteurs de période"), SEND_THRESHOLD_ALERT: t("alerte envoyée"), SEND_EMAIL: t("e-mail envoyé") };
const USER_FIELDS: Record<string, string> = {
  displayName: t("nom affiché"), email: t("adresse e-mail"), role: t("rôle"), status: t("état"), accountTypeId: t("profil"), limitOverrides: t("limites"), policyOverrides: t("règles"),
  permissions: t("droits"), adminPermissions: t("droits d’administration"), mustChangePassword: t("changement de mot de passe"), username: t("identifiant"),
};
const text = (value: unknown) => typeof value === "string" ? value : typeof value === "number" ? value.toLocaleString(intlLocale()) : typeof value === "boolean" ? (value ? t("oui") : t("non")) : Array.isArray(value) ? value.join(", ") : JSON.stringify(value);
const settingName = (path: string) =>
  SETTINGS_CATALOG.parameters.find((parameter) => parameter.scope === "admin" && (parameter.path === path || path.startsWith(`${parameter.path}.`)))?.text.fr.title ?? findSetting(path)?.text.fr.title ?? path;
const sectionName = (section: string) => {
  const parameter = SETTINGS_CATALOG.parameters.find((item) => item.scope === "admin" && item.path.startsWith(section));
  const group = SETTINGS_CATALOG.groups.find((item) => item.id === parameter?.groupId);
  return group?.label.fr ?? section;
};

/** What an event recorded, in words. Anything unknown stays readable rather than hidden. */
const FACTS: Record<string, (value: unknown) => { label: string; value: string } | null> = {
  totalBytes: (value) => ({ label: t("Volume"), value: formatSize(Number(value)) }),
  sizeBytes: (value) => ({ label: t("Taille"), value: formatSize(Number(value)) }),
  bytes: (value) => ({ label: t("Taille"), value: formatSize(Number(value)) }),
  fileCount: (value) => ({ label: t("Fichiers"), value: text(value) }),
  releasedFileCount: (value) => ({ label: t("Fichiers libérés"), value: text(value) }),
  deleted: (value) => ({ label: t("Fichiers supprimés"), value: text(value) }),
  sourceKind: (value) => ({ label: t("Origine"), value: SOURCES[String(value)] ?? text(value) }),
  reason: (value) => ({ label: t("Motif"), value: REASONS[String(value)] ?? text(value) }),
  expiresAt: (value) => ({ label: t("Expire le"), value: new Date(String(value)).toLocaleDateString(intlLocale(), { dateStyle: "long" }) }),
  maxDownloads: (value) => ({ label: t("Téléchargements"), value: value === null ? t("illimités") : text(value) }),
  reserved: (value) => value ? { label: t("Accès"), value: t("réservé à des adresses e-mail") } : null,
  fields: (value) => ({ label: t("Modifié"), value: (value as string[]).map((field) => USER_FIELDS[field] ?? field).join(", ") }),
  changed: (value) => (value as string[]).length ? { label: t("Modifié"), value: [...new Set((value as string[]).map(settingName))].join(", ") } : null,
  sections: (value) => ({ label: t("Rubrique"), value: [...new Set((value as string[]).map(sectionName))].join(", ") }),
  actions: (value) => ({ label: t("Actions"), value: (value as string[]).map((action) => RULE_ACTIONS[action] ?? action.toLowerCase().replaceAll("_", " ")).join(", ") }),
  emailConfigured: (value) => ({ label: t("Adresse e-mail"), value: value ? t("renseignée") : t("retirée") }),
  label: (value) => ({ label: t("Nom"), value: text(value) }),
  kind: (value) => ({ label: t("Type"), value: value === "LOCAL" ? "disque du serveur" : text(value) }),
  mode: (value) => ({ label: t("Répartition"), value: value === "PREFERENCE" ? t("par ordre de préférence") : text(value).toLowerCase() }),
  order: (value) => ({ label: t("Ordre"), value: (value as string[]).map((id) => id === "main" ? t("principal") : id).join(", puis ") }),
  disabled: (value) => (value as string[]).length ? { label: t("Désactivés"), value: text(value) } : null,
  latencyMs: (value) => ({ label: t("Réponse en"), value: `${text(value)} ms` }),
  recipientDomain: (value) => ({ label: t("Envoyé vers"), value: text(value) }),
  rows: (value) => ({ label: t("Lignes"), value: text(value) }),
  version: (value) => ({ label: t("Version"), value: text(value) }),
  error: (value) => ({ label: t("Erreur"), value: text(value) }),
  // Internal identifiers and raw amounts say nothing to a reader; the CSV export keeps them.
  profileId: () => null, ruleId: () => null, actionId: () => null, iterations: () => null, providerId: () => null, modeId: () => null, emailRecipients: () => null,
};
function facts(item: AuditItem, money: (micros: number) => string): Array<{ label: string; value: string }> {
  return Object.entries(item.metadata).flatMap(([key, value]) => {
    if (value === undefined || (value === null && key !== "maxDownloads")) return [];
    if (/Micros$/u.test(key)) return value === 0 ? [] : [{ label: key === "amountMicros" ? t("Montant") : t("Coût"), value: money(Number(value)) }];
    if (key === "sections" && Array.isArray(item.metadata.changed) && item.metadata.changed.length) return [];
    const fact = FACTS[key] ? FACTS[key](value) : { label: key, value: text(value) };
    return fact ? [fact] : [];
  });
}

/** Files dropped by a visitor are recorded under the account that receives them. */
const fromVisitor = (item: AuditItem) => item.action === "file_request.received" || (item.action === "upload.complete" && item.metadata.sourceKind !== "ACCOUNT");
const who = (item: AuditItem) => item.actor.id ? (fromVisitor(item) ? t("chez {displayName}", { displayName: item.actor.displayName }) : t("par {displayName}", { displayName: item.actor.displayName })) : item.action === "auth.login_failed" ? null : t("automatique");

/** Revoking a share also records the removal of its files: one gesture, one line. */
function joinCleanups(items: AuditItem[]): AuditItem[] {
  const revoked = new Set(items.filter((item) => item.action === "transfer.revoke").map((item) => item.targetId));
  const removed = new Map(items.filter((item) => item.action === "transfer.cleanup" && revoked.has(item.targetId)).map((item) => [item.targetId, item]));
  return items.filter((item) => removed.get(item.targetId) !== item)
    .map((item) => item.action === "transfer.revoke" && removed.has(item.targetId) ? { ...item, metadata: { deleted: removed.get(item.targetId)!.metadata.deleted } } : item);
}

function toEntries(items: AuditItem[], money: (micros: number) => string): TimelineEntry[] {
  const single = (item: AuditItem): TimelineEntry => {
    const self = item.actorUserId === item.targetId;
    return {
      id: item.id, at: item.createdAt, icon: CATEGORIES[item.category].icon, title: item.actionLabel,
      tone: DANGER.test(item.action) ? "danger" : undefined,
      subtitle: [item.targetName && !self ? item.targetName : null, who(item)].filter(Boolean).join(" · "),
      facts: facts(item, money),
    };
  };
  return foldNeighbours(joinCleanups(items), (left, right) => left.action === right.action && left.actorUserId === right.actorUserId && fromVisitor(left) === fromVisitor(right)).map((group) => {
    const first = single(group[0]!);
    if (group.length === 1) return first;
    const { facts: _facts, ...head } = first;
    return { ...head, title: t("{title} × {count}", { title: first.title, count: group.length }), subtitle: who(group[0]!) ?? undefined, children: group.map(single) };
  });
}

const NOTIFICATIONS: Record<string, string> = {
  ACCOUNT_CREATED: t("Compte créé"), PASSWORD_RESET: t("Réinitialisation du mot de passe"), TRANSFER_READY: t("Partage prêt"), DOWNLOAD_COMPLETED: t("Partage téléchargé"), FILE_RECEIVED: t("Fichiers reçus"),
  CREDIT_ALERT: t("Alerte de crédits"), PROFILE_AUTOMATION: t("Automatisation"), SERVICE_NOTICE: t("Message du service"), LINK_INVITATION: t("Lien envoyé"), LINK_CODE: t("Code d’accès"),
};
const NOTIFICATION_STATE: Record<string, { label: string; tone?: "positive" | "danger" }> = {
  PENDING: { label: t("En attente") }, PROCESSING: { label: t("Envoi en cours") }, SENT: { label: t("Envoyé"), tone: "positive" }, FAILED: { label: t("Échec"), tone: "danger" },
};

export function Activity({ state }: { state: AdminState }) {
  const [mode, setMode] = useState<"audit" | "notifications">("audit");
  const failed = state.notifications.filter((item) => item.state === "FAILED").length;
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<AuditFilters>({});

  const exportCsv = async () => {
    setExporting(true);
    try {
      const result = await exportAdminAudit(filters);
      const url = URL.createObjectURL(new Blob([result.csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url; link.download = result.filename; link.click();
      URL.revokeObjectURL(url);
    } catch (caught) { setError(friendlyApiError(caught)); } finally { setExporting(false); }
  };

  return <div className="control-section journal-page">
    <SectionTitle
      action={<button className="section-action" disabled={exporting || mode !== "audit"} onClick={() => void exportCsv()} type="button">{exporting ? t("Export…") : t("Exporter la sélection")}</button>}
      description={state.settings ? t("Qui a fait quoi, et quand. Les événements sont gardés {auditRetentionDays} jours.", { auditRetentionDays: state.settings.operations.auditRetentionDays }) : t("Qui a fait quoi, et quand.")}
      title={t("Journal")}
    />
    <div className="profile-section-tabs">
      <button className={mode === "audit" ? "active" : ""} onClick={() => setMode("audit")} type="button">{t("Événements")}</button>
      <button className={mode === "notifications" ? "active" : ""} onClick={() => setMode("notifications")} type="button">{failed ? t("E-mails ({failed} en échec)", { failed }) : t("E-mails")}</button>
    </div>
    {error && <ControlNotice tone="danger" title={t("Export impossible")}>{error}</ControlNotice>}
    {mode === "audit" ? <Events money={(micros) => formatMoney(micros, state)} onFilters={setFilters} /> : <Emails items={state.notifications} />}
  </div>;
}

const formatMoney = (micros: number, state: AdminState) => {
  const amount = (micros / 1_000_000).toLocaleString(intlLocale(), { maximumFractionDigits: 6 });
  return `${amount} ${state.settings?.creditCatalog.currency ?? "USD"}`;
};

const PAGE = 100;
function Events(props: { money(micros: number): string; onFilters(filters: AuditFilters): void }) {
  const { onFilters } = props;
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<AuditCategory | "">("");
  const [action, setAction] = useState("");
  const [actorUserId, setActorUserId] = useState("");
  const [period, setPeriod] = useState<Period>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<Awaited<ReturnType<typeof loadAdminAudit>> | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const filters = useCallback((): AuditFilters => {
    const start = PERIODS.find((item) => item.id === period)?.days;
    const since = new Date();
    if (typeof start === "number") { since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - start); }
    return {
      ...(query.trim() ? { query: query.trim() } : {}), ...(category ? { category } : {}), ...(action ? { action } : {}), ...(actorUserId ? { actorUserId } : {}),
      ...(typeof start === "number" ? { from: since.toISOString() } : {}),
      ...(period === "custom" && from ? { from: new Date(`${from}T00:00:00`).toISOString() } : {}),
      ...(period === "custom" && to ? { to: new Date(`${to}T23:59:59.999`).toISOString() } : {}),
    };
  }, [query, category, action, actorUserId, period, from, to]);

  const load = useCallback(async (offset: number) => {
    const id = ++request.current;
    setBusy(true); setError(null);
    try {
      const next = await loadAdminAudit({ ...filters(), limit: PAGE, offset });
      if (id === request.current) setData((current) => offset && current ? { ...next, items: [...current.items, ...next.items] } : next);
    } catch (caught) { if (id === request.current) setError(friendlyApiError(caught)); } finally { if (id === request.current) setBusy(false); }
  }, [filters]);
  // Every change applies by itself; typing waits for a pause.
  useEffect(() => {
    onFilters(filters());
    const timer = window.setTimeout(() => void load(0), 250);
    return () => window.clearTimeout(timer);
  }, [load, filters, onFilters]);

  const filtered = Boolean(query.trim() || category || action || actorUserId || period !== "all");
  const reset = () => { setQuery(""); setCategory(""); setAction(""); setActorUserId(""); setPeriod("all"); setFrom(""); setTo(""); };
  const actions = (data?.facets.actions ?? []).filter((item) => !category || item.category === category);
  return <>
    <section aria-label={t("Filtres")} className="journal-filters">
      <div className="chips" role="group" aria-label={t("Catégorie")}>
        <button aria-pressed={!category} className={category ? "" : "selected"} onClick={() => { setCategory(""); setAction(""); }} type="button">{t("Tout")}</button>
        {(data?.facets.categories ?? []).filter((item) => item.count > 0 || item.id === category).map((item) => <button aria-pressed={category === item.id} className={category === item.id ? "selected" : ""} key={item.id} onClick={() => { setCategory(item.id); setAction(""); }} type="button">{CATEGORIES[item.id].label}</button>)}
      </div>
      <div className="journal-fields">
        <TextField label={t("Recherche")} onChange={(event) => setQuery(event.target.value)} placeholder={t("Nom, action, élément…")} type="search" value={query} />
        <SelectField label={t("Action")} onChange={(event) => setAction(event.target.value)} value={action}><option value="">{t("Toutes")}</option>{actions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</SelectField>
        <SelectField label={t("Par")} onChange={(event) => setActorUserId(event.target.value)} value={actorUserId}><option value="">{t("Tout le monde")}</option>{(data?.facets.actors ?? []).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</SelectField>
        <SelectField label={t("Période")} onChange={(event) => setPeriod(event.target.value as Period)} value={period}>{PERIODS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</SelectField>
        {period === "custom" && <><TextField label={t("Du")} onChange={(event) => setFrom(event.target.value)} type="date" value={from} /><TextField label={t("Au")} onChange={(event) => setTo(event.target.value)} type="date" value={to} /></>}
      </div>
      <p aria-live="polite" className="journal-count">{data ? tn(data.page.total, "{total} événement || {total} événements", { total: data.page.total.toLocaleString(intlLocale()) }) : t("Chargement…")}{filtered && <button onClick={reset} type="button">{t("Effacer les filtres")}</button>}</p>
    </section>
    {error && <ControlNotice tone="danger" title={t("Journal indisponible")}>{error}</ControlNotice>}
    {data && (data.items.length === 0
      ? <EmptyState icon="search" text={filtered ? t("Aucun événement ne correspond à ces filtres.") : t("Les actions des comptes et de l’administration apparaîtront ici.")} title={t("Rien à afficher")} />
      : <Timeline entries={toEntries(data.items, props.money)} label={t("Événements")} />)}
    {data?.page.nextOffset != null && <button className="ds-button secondary timeline-more" disabled={busy} onClick={() => void load(data.page.nextOffset!)} type="button">{busy ? t("Chargement…") : t("Afficher plus")}</button>}
  </>;
}

function Emails({ items }: { items: AdminState["notifications"] }) {
  if (!items.length) return <EmptyState icon="mail" text={t("Les e-mails envoyés par l’application apparaîtront ici, avec leur état.")} title={t("Aucun e-mail")} />;
  return <Timeline
    entries={items.map((item) => {
      const status = NOTIFICATION_STATE[item.state] ?? { label: item.state };
      return {
        id: item.id, at: item.createdAt, icon: "mail" as const, title: NOTIFICATIONS[item.kind] ?? item.kind, subtitle: item.recipient, value: status.label, tone: status.tone,
        facts: [...(item.attempts > 1 || item.lastError ? [{ label: t("Tentatives"), value: t("{attempts} sur 5", { attempts: item.attempts }) }] : []), ...(item.lastError ? [{ label: t("Erreur"), value: item.lastError }] : [])],
      };
    })}
    label={t("E-mails")}
  />;
}
