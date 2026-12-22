import { intlLocale, t } from "./i18n";
import { useState } from "react";
import { reviewLimitRequest, type AdminState, type LimitRequestItem } from "./control-api";
import { formatDate } from "./control-shell";
import { SectionTitle, SizeField, TextAreaField, TextField } from "./control-fields";
import { EmptyState } from "./design/components";
import { PageTabs, usePageTab } from "./design/page-tabs";
import { adminValueLabels } from "./i18n-catalog";
import { friendlyApiError, formatFinancialAmount, type FinancialPresentation } from "./upload-api";
import { formatSize } from "./upload-model";

const isSize = (kind: LimitRequestItem["kind"]) => kind === "STORAGE_QUOTA" || kind === "FILE_SIZE" || kind === "TRANSFER_SIZE";

export function LimitRequestsAdmin(props: {
  state: AdminState;
  financial?: FinancialPresentation | null | undefined;
  onState(state: AdminState): void;
  onToast(message: string): void;
}) {
  const waiting = props.state.limitRequests.filter((item) => item.status === "PENDING");
  const answered = props.state.limitRequests.filter((item) => item.status !== "PENDING");
  const [tab, openTab] = usePageTab(["attente", "traitees"], "requests");
  const items = tab === "attente" ? waiting : answered;
  const onReviewed = (request: LimitRequestItem) => props.onState({ ...props.state, limitRequests: props.state.limitRequests.map((item) => (item.id === request.id ? request : item)) });
  return (
    <div className="control-section">
      <SectionTitle description={t("Accepter change la limite de ce compte seulement. Son profil ne bouge pas.")} title={t("Demandes de limites")} />
      <PageTabs active={tab} label={t("Demandes de limites")} onChange={openTab} tabs={[{ id: "attente", label: t("À traiter"), badge: waiting.length }, { id: "traitees", label: t("Traitées") }]} />
      {items.length === 0
        ? <EmptyState icon="inbox" text={t("Un compte les envoie depuis « Mon compte », si son profil le permet.")} title={tab === "attente" ? t("Aucune demande en attente") : t("Aucune demande traitée")} />
        : <ul className="domain-list">{items.map((item) => <RequestCard financial={props.financial} item={item} key={item.id} onReviewed={onReviewed} onToast={props.onToast} state={props.state} />)}</ul>}
    </div>
  );
}

function RequestCard(props: { item: LimitRequestItem; state: AdminState; financial?: FinancialPresentation | null | undefined; onReviewed(item: LimitRequestItem): void; onToast(message: string): void }) {
  const { item } = props;
  const [granted, setGranted] = useState<number | null>(item.requestedValue);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const user = props.state.users.find((other) => other.id === item.userId);
  const amount = (value: number) => (isSize(item.kind) ? formatSize(value) : props.financial && props.financial.display.mode !== "HIDDEN" ? formatFinancialAmount(value, props.financial) : `${(value / 1_000_000).toLocaleString(intlLocale())} ${props.state.settings?.creditCatalog.currency ?? ""}`);
  const review = async (decision: "APPROVED" | "REJECTED") => {
    setBusy(true);
    try {
      const { request } = await reviewLimitRequest(item.id, decision, note.trim() || undefined, decision === "APPROVED" ? granted ?? item.requestedValue : undefined);
      props.onReviewed(request);
      props.onToast(decision === "APPROVED" ? t("Demande acceptée.") : t("Demande refusée."));
    } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  const waiting = item.status === "PENDING";
  return <li className="domain-card paper care-card">
    <header>
      <span><b>{user?.displayName ?? t("Compte supprimé")} · {adminValueLabels[item.kind] ?? item.kind}</b><small>{user && `@${user.username} · `}{formatDate(item.createdAt)}</small></span>
      <em className={`domain-state${item.status === "APPROVED" ? " is-ok" : ""}`}>{waiting ? t("Demande {requestedValue}", { requestedValue: amount(item.requestedValue) }) : `${adminValueLabels[item.status] ?? item.status} · ${amount(item.requestedValue)}`}</em>
    </header>
    {item.kind === "STORAGE_QUOTA" && user && waiting && <p>{t("Occupe {storageUsedBytes} aujourd’hui.", { storageUsedBytes: formatSize(user.storageUsedBytes) })}</p>}
    {item.reason && <blockquote>{item.reason}</blockquote>}
    {item.reviewNote && <p><b>{t("Réponse :")}</b> {item.reviewNote}</p>}
    {waiting && <div className="field-grid columns-2">
      {isSize(item.kind)
        ? <SizeField hint={t("Vous pouvez accorder moins que demandé.")} label={t("Limite accordée")} min={1} onChange={setGranted} value={granted} />
        : <TextField hint={t("Vous pouvez accorder moins que demandé.")} label={t("Montant accordé")} min={0} onChange={(event) => setGranted(Math.round(Number(event.target.value) * 1_000_000) || null)} step={0.01} type="number" unit={props.state.settings?.creditCatalog.currency} value={granted === null ? "" : granted / 1_000_000} />}
      <TextAreaField hint={t("Facultatif. La personne le lit dans son compte.")} label={t("Votre réponse")} maxLength={2000} onChange={(event) => setNote(event.target.value)} rows={2} value={note} />
    </div>}
    {waiting && <footer>
      <button className="ds-button secondary" disabled={busy} onClick={() => void review("REJECTED")} type="button">{t("Refuser")}</button>
      <button className="ds-button primary" disabled={busy || !granted} onClick={() => void review("APPROVED")} type="button">{t("Accepter")}</button>
    </footer>}
  </li>;
}
