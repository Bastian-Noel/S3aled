/** Statistics of the service over a period. The overview stays a glance; this page is for looking closer. */
import { intlLocale, t, tn } from "./i18n";
import { useEffect, useState, type ReactNode } from "react";
import { saveTextFile } from "./care-api";
import { SectionTitle } from "./control-fields";
import { Icon } from "./components/icon";
import { EmptyState } from "./design/components";
import { PageTabs, usePageTab } from "./design/page-tabs";
import { Facts, TrackingPanels } from "./admin-tracking";
import { loadStatistics, STATISTIC_PERIODS, type Statistics, type StatisticMeasure, type StatisticPeriod } from "./oversee-api";
import { friendlyApiError } from "./upload-api";
import { formatAmount, formatSize } from "./upload-model";

const MEASURES: Record<StatisticMeasure, { label: string; kind: "size" | "count" | "money"; /** Built from records that are forgotten after a while. */ fades?: true }> = {
  bytes: { label: t("Volume envoyé"), kind: "size", fades: true }, files: { label: t("Fichiers envoyés"), kind: "count", fades: true },
  shares: { label: t("Partages créés"), kind: "count" }, downloads: { label: t("Téléchargements"), kind: "count", fades: true },
  downloadedBytes: { label: t("Volume téléchargé"), kind: "size", fades: true }, deposits: { label: t("Dépôts reçus"), kind: "count", fades: true },
  accounts: { label: t("Comptes créés"), kind: "count" }, spent: { label: t("Coût compté"), kind: "money" },
};
const PERIOD_LABELS: Record<StatisticPeriod, string> = { 7: t("7 jours"), 30: t("30 jours"), 90: t("3 mois"), 365: t("12 mois") };
const TABS = ["activite", "fichiers", "partages", "comptes", "maintenant"];
const share = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)} %` : t("Aucun"));
const decimal = (value: number | null, unit = "") => (value === null ? t("Aucun") : `${value.toLocaleString(intlLocale(), { maximumFractionDigits: 1 })}${unit}`);

export function StatisticsAdmin(props: { onNavigate(id: string): void; onToast(message: string): void }) {
  const [tab, openTab] = usePageTab(TABS, "statistics");
  const [days, setDays] = useState<StatisticPeriod>(30);
  const [data, setData] = useState<Statistics | null>(null);
  const [measure, setMeasure] = useState<StatisticMeasure>("bytes");
  useEffect(() => {
    let alive = true;
    loadStatistics(days).then((value) => { if (alive) setData(value); }).catch((caught) => { if (alive) props.onToast(friendlyApiError(caught)); });
    return () => { alive = false; };
  }, [days]);
  const now = tab === "maintenant";
  const format = (id: StatisticMeasure, value: number) => (MEASURES[id].kind === "size" ? formatSize(value)
    : MEASURES[id].kind === "money" ? formatAmount(value / 1_000_000, data?.money.currency ?? data?.money.tokenSymbol ?? "") : value.toLocaleString(intlLocale()));
  const measures = (Object.keys(MEASURES) as StatisticMeasure[]).filter((id) => id !== "spent" || (data?.money.enabled && data.money.displayMode !== "HIDDEN"));
  const forgotten = data && Date.parse(data.starts[0]!) < Date.now() - data.keptDays.files * 86_400_000;
  const exportCsv = () => {
    if (!data) return;
    const rows = data.starts.map((start, index) => [start.slice(0, 10), ...measures.map((id) => String(MEASURES[id].kind === "money" ? data.measures[id].values[index]! / 1_000_000 : data.measures[id].values[index]!).replace(".", ","))]);
    const head = [t("Début"), ...measures.map((id) => (MEASURES[id].kind === "size" ? t("{label} (octets)", { label: MEASURES[id].label }) : MEASURES[id].label))];
    // The mark makes spreadsheets read the accents.
    saveTextFile(`statistiques-${days}-jours.csv`, `\uFEFF${[head, ...rows].map((row) => row.join(";")).join("\r\n")}`, "text/csv;charset=utf-8");
  };
  return <div className="control-section">
    <SectionTitle action={!now && <button className="ds-button secondary" disabled={!data} onClick={exportCsv} type="button"><Icon name="download" />{t("Exporter en CSV")}</button>} description={t("L’activité du service en détail. Des quantités seulement : aucun nom de fichier.")} title={t("Statistiques")} />
    <PageTabs active={tab} label={t("Statistiques")} onChange={openTab} tabs={[{ id: "activite", label: t("Activité") }, { id: "fichiers", label: t("Fichiers") }, { id: "partages", label: t("Partages et envois") }, { id: "comptes", label: t("Comptes") }, { id: "maintenant", label: t("En ce moment"), description: t("L’état du service à cet instant, mis à jour chaque minute.") }]} />
    {now ? <TrackingPanels onNavigate={props.onNavigate} onToast={props.onToast} /> : <>
      <div aria-label={t("Période")} className="ds-segmented stat-period" role="group">{STATISTIC_PERIODS.map((value) => <button aria-pressed={days === value} key={value} onClick={() => setDays(value)} type="button">{PERIOD_LABELS[value]}</button>)}</div>
      {!data ? <div aria-busy="true" className="tracking is-loading" /> : <div aria-busy={data.days !== days} className={`stat-body${data.days !== days ? " is-refreshing" : ""}`}>
        {tab === "activite" && <>
          <div aria-label={t("Mesure affichée")} className="stat-tiles" role="group">{measures.map((id) => {
            const { total, previous } = data.measures[id];
            return <button aria-pressed={measure === id} key={id} onClick={() => setMeasure(id)} type="button"><small>{MEASURES[id].label}</small><b>{format(id, total)}</b><Change hidden={Boolean(MEASURES[id].fades) && comparedTooOld(data)} previous={previous} total={total} /></button>;
          })}</div>
          <Columns format={(value) => format(measure, value)} key={`${measure}-${data.days}`} labels={data.starts.map((start) => columnName(start, data.unit))} size={MEASURES[measure].kind === "size"} title={MEASURES[measure].label} total={data.measures[measure].total} values={data.measures[measure].values} />
          <Columns format={(value) => tn(value, "{value} fichier || {value} fichiers", { value: value.toLocaleString(intlLocale()) })} labels={data.hours.map((_, hour) => `${hour} h`)} title={t("Fichiers envoyés selon l’heure")} values={data.hours} />
        </>}
        {tab === "fichiers" && (data.measures.files.total === 0 && !data.files.storages.length ? <Nothing /> : <div className="tracking">
          <Panel title={t("Par type")}><Bars rows={data.files.families} /><p className="tracking-empty">{t("Le type d’un fichier chiffré est celui annoncé par le navigateur.")}</p></Panel>
          <Panel title={t("Par taille")}><Bars by="count" rows={data.files.sizes} /></Panel>
          <Panel title={t("Par origine")}><Bars rows={data.files.sources} /></Panel>
          <Panel link={[t("Répartition"), () => props.onNavigate("storage-rules")]} title={t("Par stockage, aujourd’hui")}><Bars rows={data.files.storages} /></Panel>
        </div>)}
        {tab === "partages" && <div className="tracking">
          <Panel title={t("Partages créés")}><Facts items={[[t("Créés"), data.measures.shares.total], [t("Protégés par mot de passe"), share(data.shares.withPassword, data.measures.shares.total)], [t("Téléchargements limités"), share(data.shares.withLimit, data.measures.shares.total)], [t("Envoyés par e-mail"), share(data.shares.byMail, data.measures.shares.total)], [t("Créés par un invité"), share(data.shares.byGuest, data.measures.shares.total)], [t("Jamais téléchargés"), share(data.shares.neverDownloaded, data.measures.shares.total)], [t("Téléchargements par partage"), decimal(data.shares.downloadsEach)], [t("Durée habituelle"), decimal(data.shares.lifetimeDays, t(" jours"))]]} /></Panel>
          <Panel title={t("Envois")}><Facts items={[[t("Terminés"), data.uploads.completed], [t("En échec"), data.uploads.failed], [t("Abandonnés"), data.uploads.abandoned], [t("Réussite"), share(data.uploads.completed, data.uploads.completed + data.uploads.failed + data.uploads.abandoned)], [t("Débit habituel"), data.uploads.bytesPerSecond === null ? t("Aucun") : `${formatSize(data.uploads.bytesPerSecond)}/s`], [t("Fichiers chiffrés"), share(data.files.encrypted, data.measures.files.total)]]} /></Panel>
          <Panel title={t("Réception")}><Facts items={[[t("Demandes créées"), data.receiving.requests], [t("Dépôts reçus"), data.measures.deposits.total], [t("Liens invités créés"), data.receiving.passes], [t("Volume reçu"), formatSize(data.receiving.bytes)]]} /></Panel>
          <Panel link={[t("Journal"), () => props.onNavigate("activity")]} title={t("E-mails")}><Facts items={[[t("Envoyés"), data.mail.sent], [t("Abandonnés"), data.mail.failed, data.mail.failed > 0]]} /></Panel>
        </div>}
        {tab === "comptes" && <div className="tracking">
          <Panel link={[t("Comptes"), () => props.onNavigate("users")]} title={t("Utilisation")}><Facts items={[[t("Comptes"), data.accounts.total], [t("Créés sur la période"), data.measures.accounts.total], [t("Se sont connectés"), data.accounts.signedIn], [t("Ont envoyé un fichier"), data.accounts.senders], [t("Double authentification"), share(data.accounts.twoFactor, data.accounts.total)]]} /></Panel>
          <Panel link={[t("Profils"), () => props.onNavigate("account-types")]} title={t("Par profil, aujourd’hui")}><Bars rows={data.accounts.profiles} quantity={(count) => tn(count, "{count} compte || {count} comptes", { count: count.toLocaleString(intlLocale()) })} /></Panel>
          <Panel title={t("Comptes qui envoient le plus")}>{data.accounts.top.length ? <Bars rows={data.accounts.top.map((row) => ({ label: row.displayName, count: row.files, bytes: row.bytes }))} /> : <p className="tracking-empty">{t("Personne n’a envoyé de fichier sur cette période.")}</p>}</Panel>
        </div>}
        {forgotten && <p className="tracking-empty">{t("Le détail des fichiers est effacé {files} jours après la fin d’un partage (réglage « Nettoyage ») : avant, les chiffres des fichiers et des téléchargements sont plus bas que la réalité.", { files: data.keptDays.files })}</p>}
      </div>}
    </>}
  </div>;
}

/** The time before the period is partly forgotten: comparing with it would announce a rise that never was. */
const comparedTooOld = (data: Statistics) => Date.parse(data.starts[0]!) * 2 - Date.now() < Date.now() - data.keptDays.files * 86_400_000;

function columnName(start: string, unit: Statistics["unit"]): string {
  const date = new Date(start);
  if (unit === "month") return date.toLocaleDateString(intlLocale(), { month: "long", year: "numeric" });
  const day = date.toLocaleDateString(intlLocale(), { day: "numeric", month: "short" });
  return unit === "week" ? t("Semaine du {day}", { day }) : day;
}

function Change({ total, previous, hidden }: { total: number; previous: number; hidden: boolean }) {
  if (hidden) return <span>{t("Sur la période")}</span>;
  if (!previous) return <span>{total ? t("Rien juste avant") : t("Rien non plus avant")}</span>;
  const percent = Math.round(((total - previous) / previous) * 100);
  return <span>{percent === 0 ? t("Comme juste avant") : (percent > 0 ? t("+{percent} % par rapport à avant", { percent: Math.abs(percent).toLocaleString(intlLocale()) }) : t("−{percent} % par rapport à avant", { percent: Math.abs(percent).toLocaleString(intlLocale()) }))}</span>;
}

function Panel(props: { title: string; link?: [string, () => void]; children: ReactNode }) {
  return <section className="tracking-panel paper"><header><h3>{props.title}</h3>{props.link && <button onClick={props.link[1]} type="button">{props.link[0]}<Icon name="chevron-right" /></button>}</header>{props.children}</section>;
}
const Nothing = () => <EmptyState icon="archive" text={t("Choisissez une période plus longue.")} title={t("Aucun fichier sur cette période")} />;

/** Quantities side by side. `by`: what the bar measures; both figures are always written. */
function Bars({ rows, by = "bytes", quantity = (count) => tn(count, "{count} fichier || {count} fichiers", { count: count.toLocaleString(intlLocale()) }) }: { rows: Array<{ label: string; count: number; bytes: number }>; by?: "bytes" | "count"; quantity?: (count: number) => string }) {
  const max = Math.max(...rows.map((row) => row[by]), 1);
  if (!rows.some((row) => row.count)) return <p className="tracking-empty">{t("Rien sur cette période.")}</p>;
  return <ul className="stat-bars">{rows.map((row, index) => <li key={`${row.label}-${index}`}><span><b>{row.label}</b><small>{formatSize(row.bytes)}, {quantity(row.count)}</small></span><i aria-hidden="true">{row[by] > 0 && <b style={{ width: `${Math.max(1, (row[by] / max) * 100)}%` }} />}</i></li>)}</ul>;
}

/** A round top for the scale: 1, 2 or 5 times a power of ten, counted in Ko, Mo or Go for sizes. */
export function roundTop(value: number, size: boolean): number {
  if (value <= 0) return 1;
  const base = size ? 1024 ** Math.min(4, Math.floor(Math.log(value) / Math.log(1024))) : 1;
  const ten = 10 ** Math.floor(Math.log10(value / base));
  const step = [1, 2, 5, 10].find((item) => item * ten >= value / base - 1e-9)!;
  return step * ten * base;
}

/** One measure in columns. The figure of the column under the pointer, or reached with the keyboard, replaces the total. */
function Columns(props: { title: string; labels: string[]; values: number[]; total?: number; size?: boolean; format(value: number): string }) {
  const { values, labels, format } = props;
  const [at, setAt] = useState<number | null>(null);
  const highest = Math.max(...values);
  const top = roundTop(highest, props.size === true);
  const middle = Math.floor((labels.length - 1) / 2);
  return <section className="tracking-panel stat-chart paper">
    <header><h3>{props.title}</h3><p aria-live="polite"><small>{at === null ? (props.total === undefined ? t("Pointez une colonne") : t("Total")) : labels[at]}</small>{(at !== null || props.total !== undefined) && <b>{format(at === null ? props.total! : values[at]!)}</b>}</p></header>
    {highest <= 0 ? <p className="tracking-empty">{t("Rien sur cette période.")}</p> : <>
      <div className="stat-plot">
        <span aria-hidden="true">{format(top)}</span>
        <div aria-label={t("{title} : flèches gauche et droite pour lire chaque colonne", { title: props.title })} aria-valuemax={labels.length - 1} aria-valuemin={0} aria-valuenow={at ?? 0} aria-valuetext={at === null ? undefined : `${labels[at]} : ${format(values[at]!)}`} onBlur={() => setAt(null)} onKeyDown={(event) => {
          const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
          if (step) { event.preventDefault(); setAt((current) => (current === null ? (step > 0 ? 0 : labels.length - 1) : Math.min(labels.length - 1, Math.max(0, current + step)))); }
        }} onPointerLeave={() => setAt(null)} role="slider" tabIndex={0}>
          {values.map((value, index) => <i className={at === index ? "is-on" : undefined} key={labels[index]} onPointerEnter={() => setAt(index)}>{value > 0 && <b style={{ height: `${Math.max(1.5, (value / top) * 100)}%` }} />}</i>)}
        </div>
      </div>
      <div aria-hidden="true" className="stat-axis"><span>{labels[0]}</span><span>{labels[middle]}</span><span>{labels.at(-1)}</span></div>
      <details className="stat-table"><summary>{t("Voir les chiffres")}</summary><table><tbody>{labels.map((label, index) => <tr key={label}><th scope="row">{label}</th><td>{format(values[index]!)}</td></tr>)}</tbody></table></details>
    </>}
  </section>;
}
