/** Account operations: what was paid and given back, in plain words, neighbours of the same kind added up. */
import { intlLocale, t } from "./i18n";
import { useState } from "react";
import { ControlNotice } from "./control-shell";
import { loadLedger, LEDGER_PAGE, type LedgerItem } from "./control-api";
import { friendlyApiError, type CreditStatus } from "./upload-api";
import type { IconName } from "./components/icon";
import { EmptyState } from "./design/components";
import { foldNeighbours, Timeline, type TimelineEntry } from "./design/timeline";

const KINDS: Record<string, { one: string; many: string; icon: IconName }> = {
  INITIAL_ALLOCATION: { one: t("Crédit de départ"), many: t("Crédits de départ"), icon: "wallet" },
  MONTHLY_ALLOCATION: { one: t("Versement mensuel"), many: t("Versements mensuels"), icon: "wallet" },
  SCHEDULED_ALLOCATION: { one: t("Versement automatique"), many: t("Versements automatiques"), icon: "refresh" },
  ADMIN_ADJUSTMENT: { one: t("Ajustement par l’administration"), many: t("Ajustements par l’administration"), icon: "pencil" },
  UPLOAD: { one: t("Envoi d’un fichier"), many: t("Envoi de fichiers"), icon: "arrow-up" },
  STORAGE: { one: t("Stockage"), many: t("Stockage"), icon: "storage" },
  DOWNLOAD: { one: t("Téléchargement"), many: t("Téléchargements"), icon: "download" },
  REFUND: { one: t("Remboursement"), many: t("Remboursements"), icon: "arrow-down-left" },
};
/** Reasons written by the server; any other was typed by a person or a rule and is shown as is. */
const REASONS: Record<string, string> = {
  "Upload and storage charge": t("envoi et stockage"),
  "Direct object-storage download charge": "",
  "Unused storage after early file deletion": t("stockage non utilisé"),
  "Transfer duration or download allowance reduced": t("durée ou téléchargements réduits"),
  "Transfer duration or download allowance increased": t("durée ou téléchargements augmentés"),
  "Initial account allocation": "",
};
const NEAR_MS = 10 * 60_000;

/** Signed amount. A tiny one never reads as zero: a line that says "0" looks like a mistake. */
export function signedCredit(displayMicros: number, credits: CreditStatus): string {
  if (credits.display.displayMode === "HIDDEN") return "";
  const unit = credits.display.displayMode === "CURRENCY" ? credits.display.currency ?? "EUR" : credits.display.tokenSymbol;
  const value = Math.abs(displayMicros) / 1_000_000;
  const sign = displayMicros > 0 ? "+" : displayMicros < 0 ? "−" : "";
  if (value > 0 && value < 0.01) return t("moins de 0,01 {unit}", { unit });
  return `${sign}${value.toLocaleString(intlLocale(), { maximumFractionDigits: 2 })} ${unit}`;
}

export function LedgerList(props: { initial: LedgerItem[]; credits: CreditStatus }) {
  const [items, setItems] = useState(props.initial);
  const [more, setMore] = useState(props.initial.length === LEDGER_PAGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setBusy(true); setError(null);
    try {
      const next = await loadLedger(items.length);
      // An operation recorded meanwhile shifts the pages: never list one twice.
      setItems((current) => { const seen = new Set(current.map((item) => item.id)); return [...current, ...next.items.filter((item) => !seen.has(item.id))]; });
      setMore(next.page.nextOffset !== null);
    } catch (caught) { setError(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  if (!items.length) return <EmptyState icon="wallet" text={t("Vos envois, téléchargements et versements apparaîtront ici.")} title={t("Aucune opération")} />;

  const reason = (item: LedgerItem) => REASONS[item.reason] ?? item.reason;
  const single = (item: LedgerItem): TimelineEntry => {
    const kind = KINDS[item.kind] ?? { one: item.kind, many: item.kind, icon: "wallet" as const };
    return { id: item.id, at: item.createdAt, icon: kind.icon, title: kind.one, subtitle: reason(item) || undefined, value: signedCredit(item.amountMicros, props.credits), tone: item.amountMicros > 0 ? "positive" : undefined };
  };
  const entries = foldNeighbours(items, (left, right) => left.kind === right.kind && left.reason === right.reason && left.kind !== "ADMIN_ADJUSTMENT" && Math.abs(Date.parse(left.createdAt) - Date.parse(right.createdAt)) < NEAR_MS)
    .map((group): TimelineEntry => {
      const first = single(group[0]!);
      if (group.length === 1) return first;
      const total = group.reduce((sum, item) => sum + item.amountMicros, 0);
      return { ...first, title: t("{many} × {count}", { many: KINDS[group[0]!.kind]?.many ?? group[0]!.kind, count: group.length }), value: signedCredit(total, props.credits), children: group.map(single) };
    });
  return <>
    <Timeline entries={entries} label={t("Opérations")} />
    {error && <ControlNotice tone="danger" title={t("Suite indisponible")}>{error}</ControlNotice>}
    {more && <button className="ds-button secondary timeline-more" disabled={busy} onClick={() => void load()} type="button">{busy ? t("Chargement…") : t("Afficher plus")}</button>}
  </>;
}
