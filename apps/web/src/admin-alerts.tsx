/** Alerts of the service: what happened, and who is told. */
import { t } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { announceAttention, ALERT_GROUPS, ALERT_KINDS, checkAlerts, closeAlerts, loadAlerts, readAlerts, saveAlertSettings, testAlerts, type AlertGroup, type AlertItem, type AlertKind, type AlertSettings, type AlertsOverview } from "./oversee-api";
import { FieldGroup, SectionTitle, SelectField, SizeField, TextField, ToggleField } from "./control-fields";
import { ControlNotice, formatDate, SaveBar } from "./control-shell";
import { Icon } from "./components/icon";
import { AddressesField } from "./design/chips-field";
import { EmptyState } from "./design/components";
import { PageTabs, usePageTab } from "./design/page-tabs";
import { ServerValue } from "./design/server-value";
import { friendlyApiError } from "./upload-api";

const KIND_IDS = Object.keys(ALERT_KINDS) as AlertKind[];
const SECTION_LABEL: Record<string, string> = { requests: t("Voir la demande"), users: t("Voir les comptes"), reports: t("Voir le signalement"), privacy: t("Voir la demande"), storage: t("Voir les stockages"), operations: t("Voir l’exploitation"), smtp: t("Voir les e-mails"), activity: t("Voir le journal"), "users/oidc": t("Voir la connexion"), "account-types": t("Voir les profils") };
const REPEATS = [[0, t("Une seule fois")], [6, t("Toutes les 6 heures")], [24, t("Chaque jour")], [72, t("Tous les 3 jours")], [168, t("Chaque semaine")]] as const;

export function AlertsAdmin(props: { onNavigate(id: string): void; onToast(message: string): void }) {
  const [overview, setOverview] = useState<AlertsOverview | null>(null);
  const [tab, openTab] = usePageTab(["ouvertes", "closes", "reglages"], "alerts");
  const [busy, setBusy] = useState(false);
  // What was new when the page opened stays marked while it is on screen.
  const fresh = useRef<Set<string>>(new Set());
  const show = (value: AlertsOverview) => {
    for (const item of value.items) if (!item.read) fresh.current.add(item.id);
    setOverview(value);
  };
  useEffect(() => {
    let alive = true;
    loadAlerts().then(async (value) => {
      if (!alive) return;
      show(value);
      if (value.unread) announceAttention(await readAlerts());
    }).catch((caught) => props.onToast(friendlyApiError(caught)));
    return () => { alive = false; };
  }, []);
  const check = async () => {
    setBusy(true);
    try { const value = await checkAlerts(); show(value); announceAttention(await readAlerts()); props.onToast(t("Vérification terminée.")); } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  const putAway = async (ids: string[]) => {
    setBusy(true);
    try { const value = await closeAlerts(ids); show(value); announceAttention(value); } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  const open = overview?.items.filter((item) => !item.resolvedAt) ?? [];
  const closed = overview?.items.filter((item) => item.resolvedAt) ?? [];
  const items = tab === "ouvertes" ? open : closed;
  const events = open.filter((item) => item.event);
  return <div className="control-section">
    <SectionTitle action={tab === "ouvertes" && <button className="ds-button secondary" disabled={busy || !overview} onClick={() => void check()} type="button"><Icon name="refresh" />{busy ? t("Vérification…") : t("Vérifier maintenant")}</button>} description={t("Ce qui demande votre attention. Un problème se ferme quand il est réglé, une simple nouvelle quand vous la rangez, ou après une semaine.")} title={t("Alertes")} />
    <PageTabs active={tab} label={t("Alertes")} onChange={openTab} tabs={[{ id: "ouvertes", label: t("En cours"), badge: open.length }, { id: "closes", label: t("Rangées") }, { id: "reglages", label: t("Réglages"), description: t("Ce qui doit vous prévenir, et à quelles adresses.") }]} />
    {overview && tab === "reglages" && <AlertSettingsForm key={JSON.stringify(overview.settings)} onSaved={show} onToast={props.onToast} overview={overview} />}
    {overview && tab !== "reglages" && (items.length === 0
      ? <EmptyState icon="shield-check" text={tab === "ouvertes" ? t("Demandes, comptes, stockages et sauvegardes : rien n’attend.") : t("Les alertes réglées ou rangées restent ici aussi longtemps que le journal.")} title={tab === "ouvertes" ? t("Tout va bien") : t("Aucune alerte rangée")} />
      : <>
        {tab === "ouvertes" && events.length > 1 && <div className="alert-tools"><button className="ds-button secondary" disabled={busy} onClick={() => void putAway(events.map((item) => item.id))} type="button"><Icon name="check" />{t("Ranger les {count} nouvelles", { count: events.length })}</button></div>}
        <ul className="alert-list">{items.map((item) => <AlertRow busy={busy} fresh={fresh.current.has(item.id)} item={item} key={item.id} onNavigate={props.onNavigate} onPutAway={() => void putAway([item.id])} />)}</ul>
      </>)}
  </div>;
}

export function AlertRow(props: { item: AlertItem; fresh: boolean; busy: boolean; onNavigate(id: string): void; onPutAway(): void }) {
  const { item } = props;
  return <li className={`alert-row paper${props.fresh ? " is-new" : ""}${item.resolvedAt ? " is-closed" : ""}`}>
    <span>
      <b>{item.title}{props.fresh && <em>{t("Nouveau")}</em>}</b>
      <p>{item.message}</p>
      <small>{ALERT_KINDS[item.kind]?.label ?? item.kind} · {formatDate(item.createdAt)}{item.resolvedAt ? (item.event ? t(" · rangée le {resolvedAt}", { resolvedAt: formatDate(item.resolvedAt) }) : t(" · réglée le {resolvedAt}", { resolvedAt: formatDate(item.resolvedAt) })) : item.mailedAt ? t(" · e-mail envoyé") : ""}</small>
    </span>
    {!item.resolvedAt && <span className="alert-actions">
      {item.event && <button className="ds-button secondary" disabled={props.busy} onClick={props.onPutAway} type="button"><Icon name="check" />{t("Ranger")}</button>}
      <button className="ds-button secondary" onClick={() => props.onNavigate(item.kind === "BACKUP_FAILED" ? "operations/sauvegardes" : item.section)} type="button">{item.kind === "BACKUP_FAILED" ? t("Voir les sauvegardes") : SECTION_LABEL[item.section] ?? t("Ouvrir")}</button>
    </span>}
  </li>;
}

function AlertSettingsForm(props: { overview: AlertsOverview; onSaved(value: AlertsOverview): void; onToast(message: string): void }) {
  const { overview } = props;
  const [draft, setDraft] = useState<AlertSettings>(() => structuredClone(overview.settings));
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState<Set<AlertKind>>(() => new Set(KIND_IDS.filter((kind) => overview.settings.kinds[kind].recipients.length)));
  const dirty = JSON.stringify(draft) !== JSON.stringify(overview.settings);
  const set = (patch: Partial<AlertSettings>) => setDraft((current) => ({ ...current, ...patch }));
  const setKind = (kind: AlertKind, patch: Partial<AlertSettings["kinds"][AlertKind]>) => setDraft((current) => ({ ...current, kinds: { ...current.kinds, [kind]: { ...current.kinds[kind], ...patch } } }));
  const run = async (task: () => Promise<string>) => { setBusy(true); try { props.onToast(await task()); } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(false); } };
  const fallback = overview.defaultRecipients.join(", ");
  return <>
    {!overview.mailReady && <ControlNotice title={t("Aucun e-mail ne partira")} tone="warning">{t("Le service d’e-mail n’est pas configuré. Les alertes restent visibles ici, avec un point rouge sur « Administration ».")}</ControlNotice>}
    <FieldGroup title={t("Par e-mail")}>
      <ToggleField checked={draft.emailEnabled} description={t("Coupé, plus aucune alerte ne part par e-mail.")} label={t("Prévenir par e-mail")} onChange={(emailEnabled) => set({ emailEnabled })} />
      <SelectField hint={t("Tant que le problème dure.")} label={t("Rappel")} onChange={(event) => set({ repeatHours: Number(event.target.value) })} value={draft.repeatHours}>
        {!REPEATS.some(([hours]) => hours === draft.repeatHours) && <option value={draft.repeatHours}>{t("Toutes les {repeatHours} heures", { repeatHours: draft.repeatHours })}</option>}
        {REPEATS.map(([hours, label]) => <option key={hours} value={hours}>{label}</option>)}
      </SelectField>
      <div className="span-2"><ServerValue path="alerts.recipients"><AddressesField hint={fallback ? t("Sans adresse ici : {fallback}.", { fallback }) : t("Sans adresse ici, personne ne sera prévenu : aucun superadministrateur n’a d’e-mail.")} label={t("Destinataires")} max={20} onChange={(recipients) => set({ recipients })} values={draft.recipients} /></ServerValue></div>
      <div className="field-action span-2"><button className="ds-button secondary" disabled={busy || dirty || !overview.mailReady} onClick={() => void run(async () => t("Test envoyé à {recipients}.", { recipients: (await testAlerts()).recipients.join(", ") }))} title={dirty ? t("Enregistrez d’abord.") : undefined} type="button"><Icon name="mail" />{t("Envoyer un test")}</button></div>
    </FieldGroup>
    <FieldGroup columns={1} description={t("Une alerte coupée n’apparaît plus nulle part. Sans e-mail, elle reste dans cette page.")} title={t("Ce qui vous prévient")}>
      {(Object.keys(ALERT_GROUPS) as AlertGroup[]).map((group) => <section className="alert-group" key={group}><h4>{ALERT_GROUPS[group]}</h4><ul className="alert-kinds">{KIND_IDS.filter((kind) => ALERT_KINDS[kind].group === group).map((kind) => {
        const rule = draft.kinds[kind];
        const canMail = kind !== "MAIL_FAILED";
        const mail = canMail && rule.enabled && rule.email && draft.emailEnabled;
        return <li key={kind}>
          <span><b>{ALERT_KINDS[kind].label}</b><small>{ALERT_KINDS[kind].hint}</small></span>
          <ToggleField checked={rule.enabled} compact description="" label={t("Alerte : {label}", { label: ALERT_KINDS[kind].label })} offLabel={t("Coupée")} onChange={(enabled) => setKind(kind, { enabled })} onLabel={t("Visible")} />
          {canMail ? <ToggleField checked={mail} compact description="" disabled={!rule.enabled || !draft.emailEnabled} label={`E-mail : ${ALERT_KINDS[kind].label}`} offLabel={t("Sans e-mail")} onChange={(email) => setKind(kind, { email })} onLabel={t("E-mail")} /> : <i />}
          {mail && (custom.has(kind)
            ? <div className="alert-kind-recipients"><AddressesField hint={t("Seules ces adresses reçoivent cette alerte.")} label={t("Destinataires : {label}", { label: ALERT_KINDS[kind].label })} max={20} onChange={(recipients) => setKind(kind, { recipients })} values={rule.recipients} />
              <button className="secret-keep" onClick={() => { setCustom((current) => new Set([...current].filter((item) => item !== kind))); setKind(kind, { recipients: [] }); }} type="button">{t("Revenir aux destinataires communs")}</button></div>
            : <button className="secret-keep alert-kind-recipients" onClick={() => setCustom((current) => new Set([...current, kind]))} type="button">{t("Envoyer à d’autres adresses")}</button>)}
        </li>;
      })}</ul></section>)}
    </FieldGroup>
    <FieldGroup title={t("Seuils et réponses")}>
      <TextField hint={t("Part de la place d’un stockage ou du service à partir de laquelle vous êtes prévenu.")} label={t("Stockage bientôt plein")} max={99} min={50} onChange={(event) => set({ storagePercent: Number(event.target.value) })} type="number" unit="%" value={draft.storagePercent} />
      <TextField hint={t("Part de la limite de stockage d’un compte.")} label={t("Compte presque plein")} max={100} min={50} onChange={(event) => set({ accountPercent: Number(event.target.value) })} type="number" unit="%" value={draft.accountPercent} />
      <TextField hint={t("Nombre de jours avant la date de fin.")} label={t("Compte bientôt expiré")} max={90} min={1} onChange={(event) => set({ expiringDays: Math.round(Number(event.target.value)) })} type="number" unit={t("jours")} value={draft.expiringDays} />
      <SizeField hint={t("Un fichier de cette taille ou plus vous est signalé.")} label={t("Gros fichier")} min={1024 ** 2} onChange={(bytes) => { if (bytes) set({ largeFileBytes: bytes }); }} value={draft.largeFileBytes} />
      <ToggleField checked={draft.tellRequester} description={t("La personne reçoit votre réponse et votre message par e-mail.")} label={t("Répondre aux demandes de limite")} onChange={(tellRequester) => set({ tellRequester })} />
    </FieldGroup>
    <SaveBar dirty={dirty} onReset={() => setDraft(structuredClone(overview.settings))} onSave={() => void run(async () => { props.onSaved(await saveAlertSettings(draft)); return t("Alertes enregistrées."); })} saving={busy} />
  </>;
}
