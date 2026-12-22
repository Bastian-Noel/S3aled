/** The service right now: figures that may need a hand today, each leading to the page that settles them. */
import { intlLocale, t, tn } from "./i18n";
import { useEffect, useState, type ReactNode } from "react";
import { formatDate } from "./control-shell";
import { Icon } from "./components/icon";
import { loadTracking, type Tracking } from "./oversee-api";
import { friendlyApiError } from "./upload-api";
import { formatSize } from "./upload-model";


export function TrackingPanels(props: { onNavigate(id: string): void; onToast(message: string): void }) {
  const [data, setData] = useState<Tracking | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => loadTracking().then((value) => { if (alive) setData(value); }).catch((caught) => { if (alive) props.onToast(friendlyApiError(caught)); });
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);
  if (!data) return <div aria-busy="true" className="tracking is-loading" />;
  const { storages, service, mail, backups, accounts, links, uploads } = data;
  const panel = (title: string, target: string, link: string, children: ReactNode) => <section className="tracking-panel paper">
    <header><h3>{title}</h3><button onClick={() => props.onNavigate(target)} type="button">{link}<Icon name="chevron-right" /></button></header>
    {children}
  </section>;
  const backupLate = backups.enabled && (!backups.lastSuccessAt || Date.now() - Date.parse(backups.lastSuccessAt) > 2 * 86_400_000);
  return <div className="tracking">
    {panel(t("Place disponible"), "storage-limits", t("Limites"), <>
      {service.capacityBytes !== null && <Level label={t("Tout le service")} limit={service.capacityBytes} percent={service.percent} used={service.usedBytes} />}
      {storages.map((item) => <Level detail={item.paused ? t("en pause") : undefined} key={item.id} label={item.label} limit={item.capacityBytes} percent={item.percent} used={item.usedBytes} />)}
      {!storages.length && <p className="tracking-empty">{t("Aucun stockage connecté.")}</p>}
    </>)}
    {panel(t("Comptes"), "users", t("Comptes"), <>
      <Facts items={[[t("Connectés maintenant"), accounts.connected], [t("Nouveaux cette semaine"), accounts.newWeek], [t("Expirent sous 14 jours"), accounts.expiringSoon], [t("Attendent votre accord"), accounts.signups, accounts.signups > 0]]} />
      {accounts.nearFull.map((user) => <Level key={user.id} label={user.displayName} limit={user.quotaBytes} percent={user.percent} used={user.usedBytes} />)}
    </>)}
    {panel(t("Envois et liens"), "activity", t("Journal"), <Facts items={[[t("Envois en cours"), uploads.running], [t("Terminés cette semaine"), uploads.doneWeek], [t("Interrompus cette semaine"), uploads.failedWeek, uploads.failedWeek > 0 && uploads.failedWeek > uploads.doneWeek], [t("Partages ouverts"), links.shares], [t("Se ferment d’ici demain"), links.sharesEndingToday], [t("Demandes de fichiers ouvertes"), links.requests], [t("Liens invités ouverts"), links.passes]]} />)}
    {panel(t("E-mails"), "smtp", t("E-mails"), mail.ready
      ? <Facts items={[[t("Envoyés cette semaine"), mail.sentWeek], [t("En attente"), mail.waiting], [t("Abandonnés"), mail.failed, mail.failed > 0]]} />
      : <p className="tracking-empty">{t("Aucun envoi configuré : personne ne reçoit d’e-mail.")}</p>)}
    {panel(t("Sauvegardes"), "operations/sauvegardes", t("Sauvegardes"), !backups.supported ? <p className="tracking-empty">{t("Base PostgreSQL : sauvegardez-la avec pg_dump.")}</p>
      : !backups.enabled ? <p className="tracking-empty is-danger">{t("Aucune sauvegarde automatique.")}</p>
        : <Facts items={[[t("Dernière réussie"), backups.lastSuccessAt ? formatDate(backups.lastSuccessAt) : t("Aucune"), backupLate], [t("Copies ailleurs"), backups.copies ? tn(backups.copies, "{copies} stockage || {copies} stockages", { copies: backups.copies }) : t("Aucune")], ...(backups.copiesFailed ? [[t("Copies en échec"), backups.copiesFailed, true] as [string, number, boolean]] : [])]} />)}
  </div>;
}

export function Facts({ items }: { items: Array<[string, string | number, boolean?]> }) {
  return <dl className="tracking-facts">{items.map(([label, value, alarming]) => <div key={label}><dt>{label}</dt><dd className={alarming ? "is-danger" : undefined}>{typeof value === "number" ? value.toLocaleString(intlLocale()) : value}</dd></div>)}</dl>;
}

/** Used space against its limit; without a limit, only the amount. */
export function Level(props: { label: string; used: number; limit: number | null; percent: number | null; detail?: string | undefined }) {
  const percent = props.percent ?? 0;
  return <div className={`storage-gauge tracking-level${percent >= 85 ? " is-high" : ""}`}>
    <small><b>{props.label}</b>{props.detail && ` (${props.detail})`}</small>
    <small>{props.limit === null ? t("{used}, sans limite", { used: formatSize(props.used) }) : t("{used} sur {limit}", { used: formatSize(props.used), limit: formatSize(props.limit) })}</small>
    {props.limit !== null && <i aria-hidden="true"><b style={{ width: `${Math.max(percent, 1)}%` }} /></i>}
  </div>;
}
