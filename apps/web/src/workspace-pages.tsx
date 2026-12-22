import { intlLocale, rich, t, tn } from "./i18n";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { QRCodeSVG } from "qrcode.react";
import { ControlNotice, ControlScene, ControlShell, PageLoader, formatDate, type ControlNavItem } from "./control-shell";
import { decryptOwnerTransferSecret, formatFinancialAmount, friendlyApiError, isUnauthenticated, loadPublicConfig, loadSession, storeOwnerTransferToken, transport, type CostEstimate, type CreditStatus, type FinancialPresentation, type PublicUser } from "./upload-api";
import { formatSize } from "./upload-model";
import { useI18n } from "./i18n";
import { MAX_RECIPIENTS, ShareMailPanel, shareMailer } from "./share-mail";
import { Icon } from "./components/icon";
import { ConfirmButton, EmptyState } from "./design/components";
import { useContextActions } from "./design/context-menu";
import { ReceiveWorkspace } from "./receive-pages";
import { listFileRequests, type FileRequestItem } from "./receive-api";
import { loadDeposits, receivedCount, useReceivedDownloads } from "./received-files";
import { navigate } from "./router";

interface TransferFile { id: string; name: string; relativePath?: string; sourceSizeBytes: number; encrypted: boolean; status: string }
interface TransferItem {
  blockedAt?: string;
  receipt?: boolean;
  id: string; label?: string; message?: string; status: string; expiresAt: string; maxDownloads: number | null;
  downloadCount: number; fileIds: string[]; files: TransferFile[]; ownerWrappedToken?: string; ownerWrappedShareSecret?: string; rotationCostDisplayMicros: number;
  /** Sent by a guest: the owner only sees the row, with a rounded size. */
  guestPassId?: string; guestSizeBytes?: number;
  terminalAt?: string; detailsForgottenAt?: string; historicalCostDisplayMicros?: number;
  creditCycle?: { consumedDisplayMicros: number; reservedDisplayMicros: number; maximumDisplayMicros: number; remainingForecastDisplayMicros: number; unlimitedDownloads: boolean; unlimitedEstimateCount: number | null };
}
interface TreeNode { name: string; path: string; size: number; file?: TransferFile; children: TreeNode[] }
interface WorkspaceSessionValue { user: PublicUser; session: Awaited<ReturnType<typeof loadSession>>; appName: string; financial: FinancialPresentation | null }
interface EditQuote { delta: number; loading: boolean; error?: string }

export function TransfersPage() { return <TransfersWorkspace />; }
export function ReceivePage() { return <ReceiveWorkspace />; }

function useWorkspaceSession() {
  const [value, setValue] = useState<WorkspaceSessionValue | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void Promise.all([loadSession(), loadPublicConfig()]).then(([session, runtime]) => {
      setValue({ user: session.user, session, appName: runtime.branding.appName, financial: session.financial ?? null });
    }).catch((caught) => {
      if (isUnauthenticated(caught)) window.location.replace(`/?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      else setError(friendlyApiError(caught));
    });
  }, []);
  return { value, error };
}

function TransfersWorkspace() {
  const { locale } = useI18n();
  const { value, error: sessionError } = useWorkspaceSession();
  const [items, setItems] = useState<TransferItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ days: "", maxDownloads: "" });
  const [editQuote, setEditQuote] = useState<EditQuote | null>(null);
  const [resolvedLinks, setResolvedLinks] = useState<Record<string, string>>({});
  const [linkErrors, setLinkErrors] = useState<Record<string, string>>({});
  const [visibleSecrets, setVisibleSecrets] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "EXPIRING" | "ARCHIVED">("ALL");
  const [sortBy, setSortBy] = useState<"recent" | "expiry" | "downloads" | "size">("recent");
  const [viewMode, setViewMode] = useState<"comfortable" | "compact">("comfortable");
  const [qrItem, setQrItem] = useState<{ id: string; link: string } | null>(null);
  const load = async () => {
    setLoading(true); setError(null);
    try { setItems((await transport.request<{ items: TransferItem[] }>("/v2/transfers?limit=200")).items); }
    catch (caught) { setError(friendlyApiError(caught)); }
    finally { setLoading(false); }
  };
  useEffect(() => { if (value) void load(); }, [value]);
  /** File requests appear among the shares, with what they brought in. Their management stays in Recevoir. */
  const [requests, setRequests] = useState<FileRequestItem[]>([]);
  useEffect(() => {
    if (value)
      void listFileRequests().then((list) => setRequests(list.items.filter((item) => item.status !== "DELETED"))).catch(() => undefined);
  }, [value]);
  const visibleRequests = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return requests.filter((item) => {
      const state = requestVisualState(item).id;
      return (statusFilter === "ALL" || (statusFilter === "ACTIVE" && state !== "expired") || (statusFilter === "EXPIRING" && ["expiring", "critical"].includes(state)) || (statusFilter === "ARCHIVED" && state === "expired"))
        && (!needle || `${item.label} ${item.message ?? ""}`.toLocaleLowerCase().includes(needle));
    });
  }, [requests, query, statusFilter]);
  const visibleItems = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return items
      .filter((item) => {
        const days = daysRemaining(item.expiresAt);
        const visual = transferVisualState(item, days);
        const matchesStatus = statusFilter === "ALL" || (statusFilter === "ACTIVE" && ["active", "expiring", "critical"].includes(visual.id)) || (statusFilter === "EXPIRING" && ["expiring", "critical"].includes(visual.id)) || (statusFilter === "ARCHIVED" && ["expired", "revoked", "deleted", "archived"].includes(visual.id));
        const matchesQuery = !needle || `${item.label ?? ""} ${item.message ?? ""} ${item.files.map((file) => file.name).join(" ")}`.toLocaleLowerCase().includes(needle);
        return matchesStatus && matchesQuery;
      })
      .sort((left, right) => {
        if (sortBy === "expiry") return new Date(left.expiresAt).getTime() - new Date(right.expiresAt).getTime();
        if (sortBy === "downloads") return right.downloadCount - left.downloadCount;
        if (sortBy === "size") return transferBytes(right) - transferBytes(left);
        return new Date(right.expiresAt).getTime() - new Date(left.expiresAt).getTime();
      });
  }, [items, query, sortBy, statusFilter]);
  const shareUrl = async (item: TransferItem, tokenOverride?: string) => {
    const token = tokenOverride ?? (item.ownerWrappedToken ? await decryptOwnerTransferSecret(item.ownerWrappedToken) : "");
    if (!token) throw new Error(t("Ce lien ancien ne possède pas encore d’enveloppe récupérable. Renouvelez-le une fois."));
    const secret = item.ownerWrappedShareSecret ? await decryptOwnerTransferSecret(item.ownerWrappedShareSecret) : "";
    return `${window.location.origin}/${encodeURIComponent(token)}${secret ? `#key=${encodeURIComponent(secret)}` : ""}`;
  };
  const copy = async (item: TransferItem) => {
    try { await navigator.clipboard.writeText(await shareUrl(item)); setCopied(item.id); window.setTimeout(() => setCopied((current) => current === item.id ? null : current), 1800); setError(null); }
    catch (caught) { setError(ownerVaultError(caught)); }
  };
  const showQr = async (item: TransferItem) => {
    try {
      const link = resolvedLinks[item.id] ?? await shareUrl(item);
      setResolvedLinks((current) => ({ ...current, [item.id]: link }));
      setQrItem({ id: item.id, link });
      setError(null);
    } catch (caught) { setError(ownerVaultError(caught)); }
  };
  const toggleDetails = async (item: TransferItem) => {
    const opening = !expanded.has(item.id);
    setExpanded((current) => { const next = new Set(current); opening ? next.add(item.id) : next.delete(item.id); return next; });
    if (!opening || item.guestPassId || item.detailsForgottenAt || resolvedLinks[item.id]) return;
    try {
      const link = await shareUrl(item);
      setResolvedLinks((current) => ({ ...current, [item.id]: link }));
      setLinkErrors((current) => { const next = { ...current }; delete next[item.id]; return next; });
    }
    catch (caught) { setLinkErrors((current) => ({ ...current, [item.id]: ownerVaultError(caught) })); }
  };
  const rotate = async (item: TransferItem) => {
    try {
      if (item.files.some((file) => file.encrypted) && !item.ownerWrappedShareSecret)
        throw new Error(t("Ce partage chiffré provient d’une ancienne version et sa clé # n’a pas d’enveloppe propriétaire. Créez un nouveau partage pour éviter de produire un lien inutilisable."));
      const response = await transport.request<{ token: string }>(`/v2/transfers/${encodeURIComponent(item.id)}/rotate-token`, { method: "POST", body: { linkLocale: locale } });
      const ownerWrappedToken = await storeOwnerTransferToken(item.id, response.token);
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, ownerWrappedToken } : entry));
      setResolvedLinks((current) => ({ ...current, [item.id]: `${window.location.origin}/${encodeURIComponent(response.token)}${item.ownerWrappedShareSecret ? splitShareUrl(current[item.id] ?? "").fragment : ""}` }));
      setLinkErrors((current) => { const next = { ...current }; delete next[item.id]; return next; });
      await navigator.clipboard.writeText(await shareUrl(item, response.token));
      setError(null);
    } catch (caught) { setError(ownerVaultError(caught)); }
  };
  const beginEdit = (item: TransferItem) => {
    setEditing(item.id);
    setDraft({ days: String(daysRemaining(item.expiresAt)), maxDownloads: item.maxDownloads === null ? "" : String(item.maxDownloads) });
    setEditQuote({ delta: 0, loading: true });
  };
  const maxFileBytes = value?.session.config.constraints.limits.maxFileSizeBytes ?? Number.MAX_SAFE_INTEGER;
  useEffect(() => {
    if (!editing) { setEditQuote(null); return; }
    const item = items.find((entry) => entry.id === editing);
    const days = Number(draft.days); const maxDownloads = draft.maxDownloads ? Number(draft.maxDownloads) : null;
    if (!item || !Number.isInteger(days) || days < 1 || (maxDownloads !== null && (!Number.isInteger(maxDownloads) || maxDownloads < Math.max(1, item.downloadCount)))) {
      setEditQuote({ delta: 0, loading: false, error: t("Valeurs invalides") }); return;
    }
    const controller = new AbortController(); const timer = window.setTimeout(() => {
      setEditQuote((current) => ({ delta: current?.delta ?? 0, loading: true }));
      const estimate = (expiryDays: number, downloads: number | null) => transport.request<{ estimate: CostEstimate }>("/v2/costs/estimate", { method: "POST", body: { files: item.guestPassId ? [{ name: "envoi-invite", sizeBytes: Math.max(1, Math.min(item.guestSizeBytes ?? 1, maxFileBytes)), mimeType: "application/octet-stream" }] : item.files.map((file) => ({ name: file.name, sizeBytes: file.sourceSizeBytes, mimeType: "application/octet-stream", relativePath: file.relativePath })), expiryDays, maxDownloads: downloads, encrypted: item.files.some((file) => file.encrypted), zipBeforeUpload: false }, signal: controller.signal });
      void Promise.all([estimate(daysRemaining(item.expiresAt), item.maxDownloads), estimate(days, maxDownloads)])
        .then(([before, after]) => setEditQuote({ delta: after.estimate.maximumLifecycleMicros - before.estimate.maximumLifecycleMicros, loading: false }))
        .catch((caught) => { if ((caught as Error).name !== "AbortError") setEditQuote({ delta: 0, loading: false, error: friendlyApiError(caught) }); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [draft.days, draft.maxDownloads, editing, items, maxFileBytes]);
  const save = async (item: TransferItem) => {
    try {
      if (!editQuote || editQuote.loading || editQuote.error) return;
      const expiresAt = new Date(Date.now() + Number(draft.days) * 86_400_000).toISOString();
      const response = await transport.request<{ transfer: TransferItem; estimate: CostEstimate }>(`/v2/transfers/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        body: { expiresAt, maxDownloads: draft.maxDownloads ? Number(draft.maxDownloads) : null },
      });
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, ...response.transfer } : entry));
      setEditing(null);
      setEditQuote(null);
    } catch (caught) { setError(friendlyApiError(caught)); }
  };
  const revoke = async (item: TransferItem) => {
    try { await transport.request(`/v2/transfers/${encodeURIComponent(item.id)}`, { method: "DELETE" }); await load(); }
    catch (caught) { setError(friendlyApiError(caught)); }
  };
  if (!value) return <><ControlScene />{sessionError ? <main className="control-page"><ControlNotice tone="danger" title={t("Page indisponible")}>{sessionError}</ControlNotice></main> : <PageLoader label={t("Ouverture de vos partages…")} />}</>;
  const nav: ControlNavItem[] = [{ id: "transfers", label: t("Mes partages"), description: t("Liens, fichiers et téléchargements") }];
  return <ControlShell active="transfers" appName={value.appName} area="account" config={value.session.config} credits={value.session.credits} financial={value.financial} hideSidebar introduction="" items={nav} onActive={() => window.scrollTo({ top: 0, behavior: "smooth" })} title={t("Mes partages")} user={value.user}>
    <div className="control-section transfer-workspace">
      {(error || sessionError) && <ControlNotice tone="danger" title={t("Action impossible")}>{error || sessionError}</ControlNotice>}
      <ShareSummary items={items} quotaBytes={value.user.limits.storageQuotaBytes} />
      <div className="share-toolbar"><label className="share-search"><span aria-hidden="true"><Icon name="search" /></span><input aria-label={t("Rechercher dans les partages")} onChange={(event) => setQuery(event.target.value)} placeholder={t("Rechercher")} type="search" value={query} /></label><div className="share-filters"><div aria-label={t("Filtrer les partages")} className="ds-segmented share-filter-pills" role="group">{([["ALL", t("Tous")], ["ACTIVE", t("Actifs")], ["EXPIRING", t("Bientôt expirés")], ["ARCHIVED", t("Historique")]] as const).map(([id, label]) => <button aria-pressed={statusFilter === id} data-cursor="select" key={id} onClick={() => setStatusFilter(id)} type="button">{label}</button>)}</div><select aria-label={t("Trier les partages")} onChange={(event) => setSortBy(event.target.value as typeof sortBy)} value={sortBy}><option value="recent">{t("Plus récents")}</option><option value="expiry">{t("Expiration proche")}</option><option value="downloads">{t("Téléchargements")}</option><option value="size">{t("Volume")}</option></select><div className="share-view-toggle" role="group" aria-label={t("Mode d’affichage")}><button aria-pressed={viewMode === "comfortable"} onClick={() => setViewMode("comfortable")} type="button" aria-label={t("Affichage détaillé")}><Icon name="layout-grid" /></button><button aria-pressed={viewMode === "compact"} onClick={() => setViewMode("compact")} type="button" aria-label={t("Affichage compact")}><Icon name="layout-list" /></button></div></div>{value.session.config.capabilities.upload.allowed && value.session.config.capabilities.createTransfer.allowed && <a className="ds-button primary" data-cursor="navigate" href="/"><Icon name="plus" />{t("Nouvel envoi")}</a>}</div>
      {loading ? <PageLoader label={t("Actualisation…")} /> : items.length + requests.length === 0 ? <EmptyState action={{ label: t("Envoyer des fichiers"), href: "/", icon: "plus" }} icon="link" text={t("Vos liens apparaîtront ici dès votre premier envoi.")} title={t("Aucun partage")} /> : visibleItems.length + visibleRequests.length === 0 ? <EmptyState action={{ label: t("Effacer les filtres"), onClick: () => { setQuery(""); setStatusFilter("ALL"); } }} icon="search" title={t("Aucun résultat")} tone="filtered" /> : <div className={`transfer-card-list ${viewMode === "compact" ? "is-compact" : ""}`}>
        {mixRows(visibleItems, visibleRequests, sortBy).map((row) => row.request ? <RequestShareRow item={row.request} key={row.request.id} onError={setError} /> : ((item: TransferItem) => <ShareRow key={item.id} item={item} value={value} compact={viewMode === "compact"} expanded={expanded.has(item.id)} editing={editing === item.id} draft={draft} editQuote={editQuote} copied={copied === item.id} {...(resolvedLinks[item.id] ? { link: resolvedLinks[item.id] } : {})} {...(linkErrors[item.id] ? { linkError: linkErrors[item.id] } : {})} secretVisible={visibleSecrets.has(item.id)} onToggleDetails={() => void toggleDetails(item)} onCopy={() => void copy(item)} onShowQr={() => void showQr(item)} onToggleSecret={() => setVisibleSecrets((current) => { const next = new Set(current); next.has(item.id) ? next.delete(item.id) : next.add(item.id); return next; })} onBeginEdit={() => beginEdit(item)} onDraftChange={setDraft} onSave={() => void save(item)} onCancelEdit={() => { setEditing(null); setEditQuote(null); }} onRotate={() => void rotate(item)} onRevoke={() => void revoke(item)} />)(row.share))}
      </div>}
      {qrItem && <QrDialog link={qrItem.link} onClose={() => setQrItem(null)} />}
    </div>
  </ControlShell>;
}

type MixedRow = { share: TransferItem; request?: undefined } | { request: FileRequestItem; share?: undefined };
/** Shares and file requests in one list, in the chosen order. */
function mixRows(shares: TransferItem[], requests: FileRequestItem[], sortBy: "recent" | "expiry" | "downloads" | "size"): MixedRow[] {
  const rows: MixedRow[] = [...shares.map((share) => ({ share })), ...requests.map((request) => ({ request }))];
  const time = (row: MixedRow) => new Date((row.share ?? row.request).expiresAt).getTime();
  const count = (row: MixedRow) => row.share ? row.share.downloadCount : 0;
  const size = (row: MixedRow) => row.share ? transferBytes(row.share) : row.request.receivedBytes ?? 0;
  return rows.sort((a, b) => sortBy === "expiry" ? time(a) - time(b) : sortBy === "downloads" ? count(b) - count(a) : sortBy === "size" ? size(b) - size(a) : time(b) - time(a));
}

const requestVisualState = (item: FileRequestItem) => {
  if (item.blockedAt) return { id: "expired", label: t("Bloquée") };
  const days = daysRemaining(item.expiresAt);
  if (item.status !== "ACTIVE" || new Date(item.expiresAt).getTime() <= Date.now()) return { id: "expired", label: item.status === "CLOSED" ? t("Fermée") : t("Expirée") };
  return days <= 3 ? { id: "critical", label: tn(days, "{days} j restant || {days} j restants", { days }) } : days <= 7 ? { id: "expiring", label: t("{days} j restants", { days }) } : { id: "active", label: t("Active") };
};

/** A file request among the shares: what arrived can be downloaded from the line, the rest is one click away in Recevoir. */
function RequestShareRow(props: { item: FileRequestItem; onError(text: string): void }) {
  const { item } = props;
  const downloads = useReceivedDownloads(props.onError);
  const visual = requestVisualState(item);
  const files = receivedCount(item);
  const open = () => navigate(`/recevoir?type=demandes&ouvrir=${encodeURIComponent(item.id)}`);
  return <article className={`share-row-card status-${visual.id}`}>
    <header className="share-row" data-cursor="open" data-cursor-icon="arrow-right" data-cursor-label={t("Ouvrir la demande")} onClick={(event) => { if (!(event.target as Element).closest("button")) open(); }} onKeyDown={(event) => { if ((event.key === "Enter" || event.key === " ") && event.target === event.currentTarget) { event.preventDefault(); open(); } }} role="link" tabIndex={0}>
      <div className="share-row-status"><span className="share-status-label">{visual.label}</span></div>
      <div className="share-row-identity"><div className="share-row-title"><h3>{item.label}</h3></div><div className="share-row-subline"><span className="share-guest-tag"><Icon name="inbox" />{t("Demande")}</span><span>{item.filesDeletedAt ? t("fichiers supprimés") : files ? tn(files, "{files} fichier reçu || {files} fichiers reçus", { files }) : t("rien reçu")}</span>{files > 0 && <span>{formatSize(item.receivedBytes ?? 0)}</span>}</div></div>
      <div className="share-row-stat"><small>{t("Dépôts")}</small><strong>{item.submissionCount} <i>/</i> {item.maxSubmissions ?? <Icon name="infinity" label={t("illimité")} />}</strong></div>
      <div className="share-row-stat share-row-expiry"><small>{visual.id === "expired" ? t("Fin") : t("Expire")}</small><strong>{visual.id === "expired" ? visual.label : t("dans {expiresAt} j", { expiresAt: daysRemaining(item.expiresAt) })}</strong><span>{formatDate(item.expiresAt)}</span></div>
      <div className="share-row-actions">
        {files > 0 && <button aria-label={files > 1 ? t("Télécharger les {files} fichiers reçus", { files }) : t("Télécharger le fichier reçu")} className="row-icon-action is-progress" data-cursor-icon="download" data-cursor-label={t("Télécharger")} disabled={downloads.active !== null} onClick={() => void downloads.run("all", async () => (await loadDeposits(item.id)).flatMap((submission) => submission.files))} type="button">{downloads.active ? downloads.active.label : <Icon name="download" />}</button>}
        <span aria-hidden="true" className="share-row-chevron"><Icon name="arrow-right" /></span>
      </div>
    </header>
    {downloads.unlock}
  </article>;
}

function ShareRow(props: {
  item: TransferItem;
  value: WorkspaceSessionValue;
  compact: boolean;
  expanded: boolean;
  editing: boolean;
  draft: { days: string; maxDownloads: string };
  editQuote: EditQuote | null;
  copied: boolean;
  link?: string;
  linkError?: string;
  secretVisible: boolean;
  onToggleDetails(): void;
  onCopy(): void;
  onShowQr(): void;
  onToggleSecret(): void;
  onBeginEdit(): void;
  onDraftChange(next: { days: string; maxDownloads: string }): void;
  onSave(): void;
  onCancelEdit(): void;
  onRotate(): void;
  onRevoke(): void;
}) {
  const { item } = props;
  const rowRef = useRef<HTMLElement>(null);
  const days = daysRemaining(item.expiresAt);
  const visual = transferVisualState(item, days);
  const bytes = transferBytes(item);
  const isActive = item.status === "ACTIVE";
  const guest = Boolean(item.guestPassId);
  const credits = props.value.session.credits;
  const canRotate = isActive && !guest && props.value.session.config.capabilities.rotateTransferToken.allowed;
  const rotateCost = formatCreditImpact(item.rotationCostDisplayMicros, credits);
  const validationLabel = props.editQuote?.loading ? t("Calcul…") : props.editQuote?.error ? t("Valeurs invalides") : t("Valider · {delta}", { delta: formatCreditImpact(props.editQuote?.delta ?? 0, credits) });
  const encryptedCount = item.files.filter((file) => file.encrypted).length;
  const used = item.maxDownloads ? Math.min(1, item.downloadCount / item.maxDownloads) : 0;
  // Which value the edit was opened from: its field takes the focus.
  const [focusField, setFocusField] = useState<"downloads" | "days">("days");
  const beginEdit = (field: "downloads" | "days") => { setFocusField(field); props.onBeginEdit(); };
  const editKeys = (event: ReactKeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); props.onCancelEdit(); } };
  useContextActions(rowRef, () => ({
    title: item.label || t("Partage"),
    actions: [
      { id: "details", label: props.expanded ? t("Réduire") : t("Afficher le détail"), icon: props.expanded ? "chevron-up" : "chevron-down", run: props.onToggleDetails },
      ...(isActive ? [
        ...(guest ? [] : [
          { id: "copy", label: t("Copier le lien"), icon: "copy" as const, run: props.onCopy },
          { id: "qr", label: "QR code", icon: "qr" as const, run: props.onShowQr },
        ]),
        { id: "edit", label: t("Modifier les limites"), icon: "pencil" as const, run: () => beginEdit("days") },
        ...(canRotate ? [{ id: "rotate", label: t("Renouveler le lien · {rotateCost}", { rotateCost }), icon: "refresh" as const, run: props.onRotate }] : []),
        { id: "revoke", label: t("Révoquer…"), icon: "trash" as const, danger: true, run: () => { if (!props.expanded) props.onToggleDetails(); window.setTimeout(() => rowRef.current?.querySelector<HTMLElement>(".share-detail-actions .ds-button.danger")?.focus(), 80); } },
      ] : []),
    ],
  }));
  // The whole row opens the detail; buttons, links and fields inside it keep their own action.
  const onRowClick = (event: ReactMouseEvent) => {
    if ((event.target as Element).closest("button, a, input, select, textarea, label")) return;
    if (window.getSelection()?.toString()) return;
    props.onToggleDetails();
  };
  return <article className={`share-row-card status-${visual.id} ${props.compact ? "is-compact" : ""} ${props.expanded ? "is-expanded" : ""}`} ref={rowRef}>
    <header aria-expanded={props.expanded} className="share-row" data-cursor="open" data-cursor-icon={props.expanded ? "chevron-up" : "chevron-down"} data-cursor-label={props.expanded ? t("Réduire") : t("Détail")} onClick={onRowClick} onKeyDown={(event) => { if ((event.key === "Enter" || event.key === " ") && event.target === event.currentTarget) { event.preventDefault(); props.onToggleDetails(); } }} role="button" tabIndex={0}>
      <div className="share-row-status"><span className="share-status-label">{visual.id === "critical" || visual.id === "expiring" ? tn(days, "{days} j restant || {days} j restants", { days }) : visual.label}</span></div>
      <div className="share-row-identity"><div className="share-row-title"><h3>{item.label || (item.detailsForgottenAt ? t("Historique financier") : t("Partage sans titre"))}</h3>{item.message && <span title={t("Message inclus")}><Icon name="message" label={t("Message inclus")} /></span>}{encryptedCount > 0 && <span title={t("Chiffré de bout en bout")}><Icon name="lock" label={t("Chiffré")} /></span>}</div><div className="share-row-subline">{guest ? <><span className="share-guest-tag"><Icon name="lock" />{t("Envoi invité")}</span>{bytes > 0 && <span>{t("moins de {bytes}", { bytes: formatSize(bytes) })}</span>}</> : <><span>{tn(item.files.length, "{count} fichier || {count} fichiers", { count: item.files.length })}</span><span>{formatSize(bytes)}</span></>}</div></div>
      <div className="share-row-stat"><small>{t("Téléchargements")}</small>{props.editing ? <span className="share-inline-editor"><b>{item.downloadCount}</b><i>/</i><input aria-label={t("Nombre maximal de téléchargements")} autoFocus={focusField === "downloads"} min={Math.max(1, item.downloadCount)} onChange={(event) => props.onDraftChange({ ...props.draft, maxDownloads: event.target.value })} onKeyDown={editKeys} placeholder="∞" type="number" value={props.draft.maxDownloads} /></span> : <EditableValue enabled={isActive} label={t("Modifier la limite de téléchargements")} onEdit={() => beginEdit("downloads")}><strong>{item.downloadCount} <i>/</i> {item.maxDownloads ?? <Icon name="infinity" label={t("illimité")} />}</strong>{item.maxDownloads ? <span className="share-usage" style={{ "--used": used } as CSSProperties} /> : null}</EditableValue>}</div>
      <div className="share-row-stat share-row-expiry"><small>{isActive ? t("Expire") : t("Fin")}</small>{props.editing ? <span className="share-inline-editor"><input aria-label={t("Nombre de jours avant expiration")} autoFocus={focusField === "days"} min="1" onChange={(event) => props.onDraftChange({ ...props.draft, days: event.target.value })} onKeyDown={editKeys} type="number" value={props.draft.days} /><i>{t("jours")}</i></span> : <EditableValue enabled={isActive} label={t("Modifier l’expiration")} onEdit={() => beginEdit("days")}><strong>{isActive ? t("dans {days} j", { days }) : visual.label}</strong><span>{formatDate(item.terminalAt ?? item.expiresAt)}</span></EditableValue>}</div>
      <div className="share-row-actions">
        {props.editing ? <>
          <ConfirmButton confirmLabel={t("Confirmer · {delta}", { delta: formatCreditImpact(props.editQuote?.delta ?? 0, credits) })} disabled={Boolean(props.editQuote?.loading || props.editQuote?.error)} label={validationLabel} onConfirm={props.onSave} variant="primary" />
          <button className="share-action-quiet" onClick={props.onCancelEdit} type="button">{t("Annuler")}</button>
        </> : isActive && <>
          {!guest && <><button aria-label={t("Copier le lien")} className="row-icon-action" data-cursor="success" data-cursor-label={props.copied ? t("Copié") : t("Copier le lien")} onClick={props.onCopy} type="button"><Icon name={props.copied ? "check" : "copy"} /></button>
          <button aria-label={t("Afficher le QR code")} className="row-icon-action" data-cursor-label="QR code" onClick={props.onShowQr} type="button"><Icon name="qr" /></button></>}
          <button aria-label={t("Modifier les limites")} className="row-icon-action" data-cursor-label={t("Modifier")} onClick={() => beginEdit("days")} type="button"><Icon name="pencil" /></button>
        </>}
        <span aria-hidden="true" className="share-row-chevron"><Icon name={props.expanded ? "chevron-up" : "chevron-down"} /></span>
      </div>
    </header>
    {props.editing && props.editQuote?.error && <div className="share-edit-error">{props.editQuote.error}</div>}
    {props.expanded && <section className="share-detail-panel">
      {guest && <p className="share-guest-note"><Icon name="lock" />{t("Cet envoi appartient à votre invité : ses fichiers, son message et son lien vous sont masqués, et le poids est arrondi au-dessus. Vous pouvez modifier ses limites ou le révoquer.")}</p>}
      {!guest && !item.detailsForgottenAt && <ShareLinkPanel copied={props.copied} {...(props.linkError ? { error: props.linkError } : {})} {...(props.link ? { link: props.link } : {})} onCopy={props.onCopy} onQr={props.onShowQr} onToggleSecret={props.onToggleSecret} secretVisible={props.secretVisible} />}
      {isActive && !guest && props.link && props.value.session.config.capabilities.sendLinkEmail.allowed && <ShareMailPanel
        emailLimit={MAX_RECIPIENTS}
        encrypted={encryptedCount > 0}
        mailer={shareMailer({ transferId: item.id, token: decodeURIComponent(new URL(props.link).pathname.slice(1)) })}
        receipt={item.receipt ?? props.value.session.user.preferences.notifyOnDownload}
        receiptEmail={props.value.session.user.email ?? null}
      />}
      {item.creditCycle && <CreditCyclePanel cycle={item.creditCycle} credits={credits} financial={props.value.financial} />}
      {item.detailsForgottenAt && <p className="share-detail-total">{t("Coût total : {historicalCostDisplayMicros}", { historicalCostDisplayMicros: formatCreditAmount(item.historicalCostDisplayMicros ?? 0, credits) })}</p>}
      {item.message && <p className="share-detail-message"><Icon name="message" />{item.message}</p>}
      {guest ? null : !item.detailsForgottenAt ? <TransferTree files={item.files} /> : <p className="share-forgotten-note">{t("Le lien, le message, l’arborescence, les noms et les tailles ont été définitivement supprimés. Seul l’historique financier est conservé.")}</p>}
      <p className="share-lifecycle">{shareLifecycle(item, props.value.session.config.constraints.retention)}</p>
      {isActive && <div className="share-detail-actions">
        {canRotate && <ConfirmButton confirmLabel={t("Confirmer · l’ancien lien cessera · {rotateCost}", { rotateCost })} icon="refresh" label={t("Renouveler le lien · {rotateCost}", { rotateCost })} onConfirm={props.onRotate} />}
        <ConfirmButton confirmLabel={t("Confirmer : lien coupé, fichiers supprimés")} icon="trash" label={t("Révoquer")} onConfirm={props.onRevoke} variant="danger" />
      </div>}
    </section>}
  </article>;
}

/** What becomes of a share, and when. */
function shareLifecycle(item: TransferItem, retention: { transferDetailsDays: number; transferHistoryDays: number }): string {
  const after = (days: number, from: string) => new Date(new Date(from).getTime() + days * 86_400_000).toLocaleDateString(intlLocale(), { dateStyle: "long" });
  if (item.status === "ACTIVE") return t("À l’expiration, le lien est coupé et les fichiers sont supprimés. Le détail reste visible {transferDetailsDays} jours, puis seul le coût est gardé.", { transferDetailsDays: retention.transferDetailsDays });
  const end = item.terminalAt ?? item.expiresAt;
  // The history delay starts when the details are forgotten, not when the share ends.
  return item.detailsForgottenAt
    ? t("Cette ligne quitte la liste le {transferHistoryDays}.", { transferHistoryDays: after(retention.transferHistoryDays, item.detailsForgottenAt) })
    : t("Fichiers supprimés. Le détail est oublié le {transferDetailsDays}, la ligne quitte la liste le {transferDetailsDays2}.", { transferDetailsDays: after(retention.transferDetailsDays, end), transferDetailsDays2: after(retention.transferDetailsDays + retention.transferHistoryDays, end) });
}

/** An active share's value opens its own edit on click; a finished share just shows it. */
function EditableValue(props: { enabled: boolean; label: string; onEdit(): void; children: ReactNode }) {
  if (!props.enabled) return <>{props.children}</>;
  return <button aria-label={props.label} className="share-value-edit" data-cursor-icon="pencil" data-cursor-label={t("Modifier")} onClick={props.onEdit} type="button">
    <span className="share-value-body">{props.children}</span>
    <span aria-hidden="true" className="share-value-pen"><Icon name="pencil" /></span>
  </button>;
}

function ShareSummary(props: { items: TransferItem[]; quotaBytes: number }) {
  const active = props.items.filter((item) => item.status === "ACTIVE").length;
  const downloads = props.items.reduce((sum, item) => sum + item.downloadCount, 0);
  const bytes = props.items.filter((item) => item.status === "ACTIVE").reduce((sum, item) => sum + transferBytes(item), 0);
  const expiring = props.items.filter((item) => ["expiring", "critical"].includes(transferVisualState(item, daysRemaining(item.expiresAt)).id)).length;
  return <div className="share-summary-line" role="list">
    <span role="listitem">{rich(tn(active, "<0>{active}</0> actif || <0>{active}</0> actifs", { active }), [(text) => <b>{text}</b>])}</span>
    <span role="listitem">{rich(tn(downloads, "<0>{downloads}</0> téléchargement || <0>{downloads}</0> téléchargements", { downloads: downloads.toLocaleString(intlLocale()) }), [(text) => <b>{text}</b>])}</span>
    <span role="listitem">{rich(t("<0>{bytes}</0> sur {quotaBytes}", { bytes: formatSize(bytes), quotaBytes: formatSize(props.quotaBytes) }), [(text) => <b>{text}</b>])}</span>
    {expiring > 0 && <span className="is-warning" role="listitem"><Icon name="clock" />{rich(tn(expiring, "<0>{expiring}</0> expire bientôt || <0>{expiring}</0> expirent bientôt", { expiring }), [(text) => <b>{text}</b>])}</span>}
  </div>;
}

function TransferTree({ files }: { files: TransferFile[] }) {
  const tree = useMemo(() => buildTree(files), [files]);
  return <div className="transfer-tree" aria-label={t("Arborescence du partage")}>{tree.map((node) => <TreeRow key={node.path} node={node} depth={0} />)}</div>;
}
function ShareLinkPanel(props: { link?: string; error?: string; secretVisible: boolean; copied: boolean; onCopy: () => void; onQr: () => void; onToggleSecret: () => void }) {
  const parts = splitShareUrl(props.link ?? "");
  return <section className={`share-link-panel ${props.error ? "has-error" : ""}`}><header><span className="share-link-icon" aria-hidden="true"><Icon name="link" /></span><span><b>{t("Lien de partage")}</b>{props.error && <small>{t("Ce partage ancien doit recevoir un nouveau lien.")}</small>}</span></header><div className="share-link-box" aria-label={t("Lien de partage complet")}><code><span>{parts.publicPart || (props.error ? t("Lien indisponible · utilisez « Renouveler le lien » ci-dessous") : t("Déchiffrement local…"))}</span>{parts.fragment && <span className={`share-link-secret ${props.secretVisible ? "visible" : "masked"}`}>{props.secretVisible ? parts.fragment : `#${"●".repeat(12)}`}</span>}</code>{parts.fragment && <button className="share-link-reveal" onClick={props.onToggleSecret} type="button">{props.secretVisible ? t("Masquer") : t("Afficher")}</button>}<button className="share-link-qr" disabled={!props.link} onClick={props.onQr} title={t("Afficher en QR code")} type="button"><Icon name="qr" />{" "}{t("QR code")}</button><button className="share-link-copy" disabled={!props.link} onClick={props.onCopy} title={t("Copier le lien complet")} type="button"><Icon name={props.copied ? "check" : "copy"} />{props.copied ? t("Copié") : t("Copier")}</button></div></section>;
}
function QrDialog(props: { link: string; onClose: () => void }) {
  return <div className="qr-dialog-backdrop" role="presentation" onClick={props.onClose}><section aria-label={t("QR code du partage")} className="qr-dialog paper" onClick={(event) => event.stopPropagation()}><header><div><span className="eyebrow mono">{t("LIEN DE PARTAGE")}</span><h2>{t("Afficher en QR code")}</h2></div><button aria-label={t("Fermer")} onClick={props.onClose} type="button"><Icon name="close" /></button></header><div className="qr-code-frame"><QRCodeSVG bgColor="#fff" fgColor="#151917" includeMargin size={230} value={props.link} /></div><p>{t("Scannez ce code pour ouvrir le lien complet. La clé cryptographique reste intégrée dans le lien.")}</p><button className="qr-close" onClick={props.onClose} type="button">{t("Fermer")}</button></section></div>;
}
function CreditCyclePanel(props: { cycle: NonNullable<TransferItem["creditCycle"]>; credits: CreditStatus | null | undefined; financial: FinancialPresentation | null }) {
  const ccl = creditCycleLabels(props.financial);
  return <div className="share-detail-credit-grid">
    <CreditCycleMetric label={ccl.consumed} value={formatCreditAmount(props.cycle.consumedDisplayMicros, props.credits, props.financial)} />
    <CreditCycleMetric label={ccl.held} value={formatCreditAmount(props.cycle.reservedDisplayMicros, props.credits, props.financial)} />
    <CreditCycleMetric label={ccl.maximum} value={formatCreditAmount(props.cycle.maximumDisplayMicros, props.credits, props.financial)} />
    <CreditCycleMetric label={ccl.forecast} value={formatCreditAmount(props.cycle.remainingForecastDisplayMicros, props.credits, props.financial)} />
    {props.cycle.unlimitedDownloads && <p>{rich(t("<0>Téléchargements sans limite de nombre.</0> L'estimation utilise {unlimitedEstimateCount} téléchargements.", { unlimitedEstimateCount: props.cycle.unlimitedEstimateCount ?? 0 }), [(text) => <b>{text}</b>])}</p>}
  </div>;
}
function CreditCycleMetric({ label, value }: { label: string; value: string }) { return <span><small>{label}</small><b>{value}</b></span>; }
function splitShareUrl(link: string) { const hashIndex = link.indexOf("#"); return hashIndex < 0 ? { publicPart: link, fragment: "" } : { publicPart: link.slice(0, hashIndex), fragment: link.slice(hashIndex) }; }
function TreeRow({ node, depth }: { node: TreeNode; depth: number }) {
  return <><div className={`transfer-tree-row ${node.file ? "file" : "folder"}`} style={{ "--depth": depth } as CSSProperties}><span>{node.file ? fileIcon(node.name) : <Icon name="folder" />}</span><b>{node.name}</b><small>{node.file ? (node.file.encrypted ? t("{count} · chiffré", { count: formatSize(node.size) }) : formatSize(node.size)) : t("{count} élément(s)", { count: node.children.length })}</small></div>{node.children.map((child) => <TreeRow depth={depth + 1} key={child.path} node={child} />)}</>;
}
function buildTree(files: TransferFile[]) {
  const roots: TreeNode[] = [];
  for (const file of files) {
    const path = (file.relativePath || file.name).replaceAll("\\", "/"); const parts = path.split("/").filter(Boolean); let level = roots; let current = "";
    parts.forEach((part, index) => { current = current ? `${current}/${part}` : part; let node = level.find((entry) => entry.name === part); if (!node) { node = { name: part, path: current, size: index === parts.length - 1 ? file.sourceSizeBytes : 0, ...(index === parts.length - 1 ? { file } : {}), children: [] }; level.push(node); } level = node.children; });
  }
  const sort = (nodes: TreeNode[]) => nodes.sort((a, b) => Number(Boolean(a.file)) - Number(Boolean(b.file)) || a.name.localeCompare(b.name, intlLocale())).forEach((node) => sort(node.children)); sort(roots); return roots;
}
function fileIcon(name: string) { return name.includes(".") ? name.split(".").at(-1)!.slice(0, 3).toUpperCase() : "FIC"; }
function daysRemaining(expiresAt: string) { return Math.max(1, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86_400_000)); }
function transferBytes(item: TransferItem) { if (item.guestPassId) return item.guestSizeBytes ?? 0; return item.files.reduce((sum, file) => sum + file.sourceSizeBytes, 0); }
function transferVisualState(item: TransferItem, remainingDays: number) {
  if (item.blockedAt) return { id: "revoked", label: t("Bloqué") };
  if (item.detailsForgottenAt) return { id: "archived", label: t("Détails oubliés") };
  if (item.status === "REVOKED") return { id: "revoked", label: t("Révoqué") };
  if (item.status === "EXPIRED") return { id: "expired", label: t("Expiré") };
  if (item.status === "DELETED") return { id: "deleted", label: t("Supprimé") };
  if (remainingDays <= 3) return { id: "critical", label: t("Expire bientôt") };
  if (remainingDays <= 7) return { id: "expiring", label: t("Expire bientôt") };
  return { id: "active", label: t("Actif") };
}
/** §13.3 — Labels sémantiques pour creditCycle selon fundingMode. */
function creditCycleLabels(financial: FinancialPresentation | null) {
  if (!financial) return { consumed: t("Consommé"), held: t("Bloqué maintenant"), maximum: t("Coût maximal"), forecast: t("Reste prévisionnel") };
  const mode = financial.fundingMode;
  if (mode === "PREPAID") return { consumed: t("Débité"), held: t("Provision temporaire"), maximum: t("Autorisation maximale"), forecast: t("Reste prévu") };
  if (mode === "POSTPAID") return { consumed: t("Facturé estimé"), held: t("En cours"), maximum: t("Plafond"), forecast: t("Reste prévu") };
  return { consumed: t("Consommé"), held: t("Provision"), maximum: t("Coût maximal"), forecast: t("Reste prévisionnel") };
}

function formatCreditImpact(amountMicros: number, credits?: CreditStatus | null, financial?: FinancialPresentation | null) {
  const fp = financial ?? credits;
  if (!fp) return t("Sans coût");
  // For legacy CreditStatus, check the enabled flag
  if ("display" in fp && "enabled" in fp.display && !fp.display.enabled) return t("Sans coût");
  const mode = "fundingMode" in fp ? fp.display.mode : fp.display.displayMode;
  if (mode === "HIDDEN" || amountMicros === 0) return t("Sans coût");
  const prefix = amountMicros > 0 ? "−" : "+";
  return prefix + formatFinancialAmount(Math.abs(amountMicros), "fundingMode" in fp ? fp : fp.display);
}
function formatCreditAmount(amountMicros: number, credits?: CreditStatus | null, financial?: FinancialPresentation | null) {
  const fp = financial ?? credits;
  if (!fp) return t("Coût masqué");
  if ("display" in fp && "enabled" in fp.display && !fp.display.enabled) return t("Coût masqué");
  const mode = "fundingMode" in fp ? fp.display.mode : fp.display.displayMode;
  if (mode === "HIDDEN") return t("Coût masqué");
  return formatFinancialAmount(amountMicros, "fundingMode" in fp ? fp : fp.display);
}
function ownerVaultError(error: unknown) { return error instanceof Error && error.message === "OWNER_VAULT_SESSION_LOCKED" ? t("Votre coffre est verrouillé dans cet onglet. Reconnectez-vous pour copier ou renouveler un lien chiffré.") : friendlyApiError(error); }

