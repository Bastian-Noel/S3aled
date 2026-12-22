/** Public group of the administration: legal texts, reported links, and requests about personal data. */
import { intlLocale, rich, t, tn } from "./i18n";
import { useEffect, useMemo, useState } from "react";
import type { AdminState } from "./control-api";
import { ControlNotice, formatDate, SaveBar } from "./control-shell";
import { FieldGroup, SectionTitle, SelectField, TextAreaField, TextField, ToggleField } from "./control-fields";
import { Icon } from "./components/icon";
import { ConfirmButton, EmptyState } from "./design/components";
import { PageTabs, usePageTab } from "./design/page-tabs";
import { friendlyApiError } from "./upload-api";
import { formatSize } from "./upload-model";
import { LegalText } from "./public-info";
import { answerTime, decidePrivacyRequest, decideReport, describeFound, loadLegal, loadLegalFacts, PRIVACY_KINDS, recordLegalDocument, REPORT_REASONS, saveLegal, saveTextFile, type LegalFacts, type LegalPageId, type LegalRegion, type LegalSettings, type PrivacyRequestItem, type ReportDecision, type ReportItem } from "./care-api";
import { citedValues, contractRegions, draftValues, fillValues, LEGAL_DOCUMENTS, LEGAL_TITLES, legalTemplate, TO_FILL, type LegalDocument } from "./legal-templates";
import { COUNTRIES, countryName, LAW_CHECKED, REGION_IDS, REGIONS, tooSlowFor } from "./legal-regions";
import { answerPage, HOSTS, legalFields, OWN_SERVER, readHost, startPage, withServerHost, writeHost, type LegalField } from "./legal-fields";
import { diffLines, proposeUpdate } from "./legal-update";

const PAGE_PATH: Record<LegalPageId, string> = { notice: "/mentions-legales", privacy: "/confidentialite", terms: "/conditions" };
const PAGE_IDS = Object.keys(LEGAL_TITLES) as LegalPageId[];

function useLegal(onToast: (message: string) => void) {
  const [legal, setLegal] = useState<LegalSettings | null>(null);
  const [facts, setFacts] = useState<LegalFacts | null>(null);
  useEffect(() => { void Promise.all([loadLegal(), loadLegalFacts()]).then(([value, known]) => { setFacts(known); setLegal(value); }).catch((caught) => onToast(friendlyApiError(caught))); }, []);
  return { legal, setLegal, facts, setFacts };
}

/** What each chosen region is based on, and when it was read. */
function LawSources({ regions }: { regions: readonly LegalRegion[] }) {
  const shown = REGION_IDS.filter((id) => regions.includes(id) && REGIONS[id].sources.length);
  return <div className="legal-advice">
    <p>{t("Ces textes sont des modèles, pas un avis juridique : faites-les relire. Règles vérifiées le {value}.", { value: new Date(`${LAW_CHECKED}T12:00:00`).toLocaleDateString(intlLocale(), { dateStyle: "long" }) })}</p>
    {shown.length > 0 && <details><summary>{t("Voir les sources officielles")}</summary><ul>{shown.map((id) => <li key={id}><b>{REGIONS[id].label}</b> {REGIONS[id].sources.map(([label, url]) => <a href={url} key={url} rel="noopener noreferrer" target="_blank">{label}</a>)}</li>)}</ul></details>}
  </div>;
}

/** Whose law applies: the operator's, and that of the people who use the service. Shown wherever a text depends on it. */
function PlaceFields({ draft, onChange }: { draft: LegalSettings; onChange(draft: LegalSettings): void }) {
  const slow = tooSlowFor(draft.regions, draft.answerDays);
  return <>
    <SelectField hint={t("Pour les mentions légales, l’autorité compétente et le droit applicable.")} label={t("Votre pays")} onChange={(event) => onChange({ ...draft, country: event.target.value })} value={draft.country}>{COUNTRIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</SelectField>
    <div aria-labelledby="legal-regions" className="control-field" role="group">
      <span className="field-label" id="legal-regions">{t("Pays de vos utilisateurs")}</span>
      <div className="region-choice">{REGION_IDS.map((id) => { const on = draft.regions.includes(id); return <button aria-pressed={on} data-cursor="select" data-cursor-icon={on ? "✓" : "+"} data-cursor-label={on ? t("Retirer {label}", { label: REGIONS[id].label }) : t("Ajouter {label}", { label: REGIONS[id].label })} key={id} onClick={() => onChange({ ...draft, regions: REGION_IDS.filter((item) => (item === id ? !on : draft.regions.includes(item))) })} type="button"><i aria-hidden="true">{on && <Icon name="check" />}</i>{REGIONS[id].label}</button>; })}</div>
      <small>{t("Chaque choix ajoute ses lignes à la confidentialité et à la procédure en cas de fuite.")}</small>
    </div>
    <TextField hint={t("Un mois, c’est 30 jours. Vaut pour les prochaines demandes.")} label={t("Délai de réponse aux demandes, en jours")} max={90} min={1} onChange={(event) => onChange({ ...draft, answerDays: Math.min(90, Math.max(1, Math.round(Number(event.target.value)) || 1)) })} type="number" value={draft.answerDays} />
    {slow.length > 0 && <ControlNotice title={t("Délai trop long")} tone="warning">{slow.map((id) => t("{label} : {answerDays} au plus", { label: REGIONS[id].label, answerDays: answerTime(REGIONS[id].answerDays!) })).join(". ")}.</ControlNotice>}
  </>;
}

/** The passages to complete, asked one by one. */
function LegalForm(props: { page: LegalPageId; draft: LegalSettings; identity: boolean; onChange(draft: LegalSettings): void; onText(): void }) {
  const { page, draft, onChange } = props;
  const { fields, elsewhere } = legalFields(page, draft);
  const missing = fields.filter((field) => !field.value.trim() || TO_FILL.test(field.value)).length;
  const answer = (field: LegalField, value: string) => onChange(answerPage(page, draft, field, value));
  return <div className="legal-form">
    {fields.length > 0 && <p aria-live="polite" className="legal-progress">{missing === 0 ? t("Tout est rempli. Vos réponses vont directement dans le texte.") : tn(missing, "{missing} information à donner. Vos réponses vont directement dans le texte. || {missing} informations à donner. Vos réponses vont directement dans le texte.", { missing })}</p>}
    <div className="field-grid columns-2">
      {props.identity && <>
        <TextField hint={t("Votre société ou votre nom. Repris dans toutes les pages.")} label={t("Responsable du service")} maxLength={200} onChange={(event) => onChange({ ...draft, publisher: event.target.value })} value={draft.publisher} />
        <TextField hint={t("Repris dans toutes les pages.")} label={t("E-mail de contact")} onChange={(event) => onChange({ ...draft, contactEmail: event.target.value })} type="email" value={draft.contactEmail} />
      </>}
      {fields.map((field) => field.host ? <HostFields field={field} key={field.mark} onChange={(value) => answer(field, value)} />
        : <div className={`legal-answer${field.wide ? " span-2" : ""}`} key={field.mark}>
          <TextField hint={field.hint} label={field.label} maxLength={600} onChange={(event) => answer(field, event.target.value)} value={field.value} />
          <Choices choices={[...(field.choices ?? []), ...(field.label === t("Directeur de la publication") && draft.publisher.trim() ? [[draft.publisher.trim(), draft.publisher.trim()] as [string, string]] : [])]} onPick={(value) => answer(field, value)} value={field.value} />
        </div>)}
    </div>
    {elsewhere > 0 && <ControlNotice title={t("Passages dans un texte que vous avez réécrit")} tone="warning">{rich(t("Il en reste {elsewhere} entre crochets. <0>Compléter dans le texte</0>", { elsewhere }), [(text) => <button className="secret-keep" onClick={props.onText} type="button">{text}</button>])}</ControlNotice>}
    {fields.length === 0 && elsewhere === 0 && <p className="legal-progress">{t("Ce texte n’a aucun passage à compléter. Pour répondre aux questions du modèle, choisissez « Repartir du modèle » : votre texte sera remplacé.")}</p>}
  </div>;
}

function Choices({ choices, value, onPick }: { choices: Array<[string, string]>; value: string; onPick(value: string): void }) {
  return choices.length ? <div className="legal-choices">{choices.map(([label, text]) => <button aria-pressed={value === text} key={text} onClick={() => onPick(value === text ? "" : text)} type="button">{label}</button>)}</div> : null;
}

function HostFields({ field, onChange }: { field: LegalField; onChange(value: string): void }) {
  const own = field.value === OWN_SERVER;
  const host = own ? { name: "", address: "", phone: "" } : readHost(field.value);
  const known = HOSTS.find((item) => item.name === host.name);
  const set = (patch: Partial<typeof host>) => onChange(writeHost({ ...host, ...patch }));
  return <fieldset className="legal-host span-2">
    <SelectField hint={field.hint} label={field.label} onChange={(event) => { const id = event.target.value; onChange(id === "own" ? OWN_SERVER : id === "" ? "" : writeHost(HOSTS.find((item) => item.name === id)!)); }} value={own ? "own" : known?.name ?? ""}>
      <option value="">{t("Autre hébergeur")}</option>
      <option value="own">{t("Mon propre serveur")}</option>
      {HOSTS.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
    </SelectField>
    {!own && <>
      <TextField label={t("Nom de l’hébergeur")} maxLength={200} onChange={(event) => set({ name: event.target.value })} value={host.name} />
      <TextField label={t("Adresse de l’hébergeur")} maxLength={300} onChange={(event) => set({ address: event.target.value })} value={host.address} />
      <TextField hint={known && !known.phone ? t("Absent des pages que nous avons lues : prenez-le sur votre facture ou son site.") : undefined} label={t("Téléphone de l’hébergeur")} maxLength={60} onChange={(event) => set({ phone: event.target.value })} type="tel" value={host.phone} />
      {known && <small className="span-2">{t("Coordonnées lues sur le site de {name} le 22 décembre 2026 : vérifiez qu’elles sont encore bonnes.", { name: known.name })}</small>}
    </>}
  </fieldset>;
}

export function LegalAdmin({ onToast }: { onToast(message: string): void }) {
  const { legal: saved, setLegal: setSaved, facts } = useLegal(onToast);
  const [draft, setDraft] = useState<LegalSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"form" | "text" | "preview">("form");
  const [tab, openTab] = usePageTab(["contact", ...PAGE_IDS], "legal");
  useEffect(() => setDraft(saved), [saved]);
  if (!draft || !saved || !facts) return null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const setPage = (id: LegalPageId, patch: Partial<LegalSettings["pages"][LegalPageId]>) => setDraft({ ...draft, pages: { ...draft.pages, [id]: { ...draft.pages[id], ...patch } } });
  const save = async () => {
    setBusy(true);
    try { setSaved(await saveLegal(draft)); onToast(t("Pages légales enregistrées.")); } catch (caught) { onToast(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  const page = PAGE_IDS.find((id) => id === tab);
  const value = page && draft.pages[page];
  const values = draftValues(facts, draft);
  // What a visitor would read: a name still missing in the settings counts too.
  const unfinished = (id: LegalPageId) => TO_FILL.test(fillValues(draft.pages[id].text, values));
  const incomplete = page ? unfinished(page) : false;
  const waiting = PAGE_IDS.filter((id) => proposalFor(id, draft));
  const cited = value ? citedValues(value.text).filter((key) => key in values) : [];
  return <div className="control-section">
    <SectionTitle description={t("Ce que vos visiteurs lisent, et comment vous joindre.")} title={t("Pages légales")} />
    <PageTabs active={tab} label={t("Pages légales")} onChange={openTab} tabs={[{ id: "contact", label: t("Contact et pays"), description: t("Contact et liens visibles sans compte, en bas des pages de connexion, de téléchargement et de dépôt.") }, ...PAGE_IDS.map((id) => ({ id, label: LEGAL_TITLES[id].title, description: LEGAL_TITLES[id].hint, ...(waiting.includes(id) ? { badge: 1 } : {}) }))]} />
    {!page && <>
      <FieldGroup description={t("Repris dans les modèles et sur la page Contact.")} title={t("Responsable du service")}>
        {PAGE_IDS.some((id) => !draft.pages[id].text.trim()) && <div className="legal-start span-2"><span><b>{t("Préparer les pages vides")}</b><small>{t("Chacune reçoit son texte proposé, puis vous répondez à quelques questions. Rien n’est publié.")}</small></span><button className="ds-button secondary" onClick={() => { setDraft(PAGE_IDS.filter((id) => !draft.pages[id].text.trim()).reduce((next, id) => startPage(id, next), draft)); setView("form"); openTab("notice"); }} type="button"><Icon name="file" />{t("Préparer")}</button></div>}
        <TextField label={t("Nom")} maxLength={200} onChange={(event) => setDraft({ ...draft, publisher: event.target.value })} placeholder={t("Votre société ou votre nom")} value={draft.publisher} />
        <TextField hint={t("Reçoit aussi les signalements et les demandes. Vide : les superadministrateurs les reçoivent.")} label={t("E-mail de contact")} onChange={(event) => setDraft({ ...draft, contactEmail: event.target.value })} type="email" value={draft.contactEmail} />
        <TextAreaField label={t("Autres informations (facultatif)")} maxLength={2000} onChange={(event) => setDraft({ ...draft, contactText: event.target.value })} placeholder={t("Adresse, téléphone, horaires")} rows={3} value={draft.contactText} />
      </FieldGroup>
      <FieldGroup columns={1} description={t("Les modèles suivent ces choix. Vos textes déjà écrits ne changent pas : une mise à jour vous est proposée.")} title={t("Pays")}>
        <PlaceFields draft={draft} onChange={setDraft} />
        {waiting.length > 0 && <ControlNotice title={t("Mise à jour proposée")}>{t("{waiting} : ouvrez l’onglet pour voir ce qui changerait.", { waiting: waiting.map((id) => LEGAL_TITLES[id].title).join(", ") })}</ControlNotice>}
      </FieldGroup>
      <FieldGroup columns={1} title={t("Liens proposés aux visiteurs")}>
        <ToggleField checked={draft.reportsEnabled} description={t("Vous recevez le signalement et pouvez bloquer le lien.")} label={t("Signaler un lien")} onChange={(reportsEnabled) => setDraft({ ...draft, reportsEnabled })} />
        <ToggleField checked={draft.privacyRequestsEnabled} description={t("Une personne sans compte demande une copie ou l’effacement de ses données. Il faut un service d’e-mail pour prouver son adresse.")} label={t("Demandes sur les données")} onChange={(privacyRequestsEnabled) => setDraft({ ...draft, privacyRequestsEnabled })} />
      </FieldGroup>
    </>}
    {page && value && <UpdateProposal draft={draft} key={page} onApply={(text) => { setPage(page, { text, model: legalTemplate(page, draft), ...(TO_FILL.test(fillValues(text, values)) ? { published: false } : {}) }); onToast(t("Texte mis à jour ici. Enregistrez pour le garder.")); }} onKeep={() => setPage(page, { model: legalTemplate(page, draft) })} page={page} values={values} willUnpublish={(text) => value.published && TO_FILL.test(fillValues(text, values))} />}
    {page && value && <FieldGroup columns={1} title={LEGAL_TITLES[page].title}>
      <div className="legal-actions">
        {value.text.trim()
          ? <ConfirmButton confirmLabel={t("Remplacer le texte")} icon="file" label={t("Repartir du modèle")} onConfirm={() => { setDraft(startPage(page, draft)); setView("form"); }} />
          : <button className="ds-button secondary" onClick={() => { setDraft(startPage(page, draft)); setView("form"); }} type="button"><Icon name="file" />{t("Partir du modèle")}</button>}
        {saved.pages[page].published && <a className="ds-button secondary" href={PAGE_PATH[page]} rel="noopener" target="_blank"><Icon name="arrow-up-right" />{t("Voir la page")}</a>}
      </div>
      <div aria-label={t("Affichage de la page")} className="ds-segmented legal-view" role="group">{([["form", "Remplir"], ["text", t("Texte")], ["preview", t("Aperçu")]] as const).map(([id, label]) => <button aria-pressed={view === id} disabled={id === "preview" && !value.text.trim()} key={id} onClick={() => setView(id)} type="button">{label}</button>)}</div>
      {view === "form" ? (value.text.trim() ? <LegalForm draft={draft} identity={page === "notice" || !saved.publisher.trim() || !saved.contactEmail.trim()} onChange={setDraft} onText={() => setView("text")} page={page} /> : <p className="legal-progress">{t("Partez du modèle : vous répondrez ensuite à quelques questions, sans toucher au texte.")}</p>)
        : view === "preview" && value.text.trim() ? <div className="legal-preview paper"><LegalText text={fillValues(value.text, values)} /></div>
        : <TextAreaField hint={t("« ## » au début d’une ligne fait un titre, « - » une liste.")} label={t("Texte")} maxLength={60000} onChange={(event) => setPage(page, { text: event.target.value, ...(event.target.value.trim() ? {} : { published: false }) })} rows={18} value={value.text} />}
      {view === "text" && cited.length > 0 && <details className="legal-values"><summary>{tn(cited.length, "{count} valeur remplie depuis vos réglages || {count} valeurs remplies depuis vos réglages", { count: cited.length })}</summary><dl>{cited.map((key) => <div key={key}><dt><code>{`{{${key}}}`}</code></dt><dd>{values[key]}</dd></div>)}</dl></details>}
      {incomplete && <ControlNotice title={t("À compléter avant de publier")} tone="warning">{TO_FILL.test(value.text) ? view === "form" ? t("Répondez aux questions restées vides.") : t("Remplacez les passages entre crochets « [À compléter… ] ».") : t("Il manque une valeur dans vos réglages : l’aperçu la montre entre crochets.")}</ControlNotice>}
      <ToggleField checked={value.published} description={t("Le lien apparaît aussitôt en bas des pages publiques.")} disabled={!value.published && (!value.text.trim() || incomplete)} label={t("Publier cette page")} onChange={(published) => setPage(page, { published })} />
      <LawSources regions={draft.regions} />
    </FieldGroup>}
    <SaveBar dirty={dirty} onReset={() => setDraft(saved)} onSave={() => { if (PAGE_IDS.some((id) => draft.pages[id].published && unfinished(id))) onToast(t("Une page publiée contient encore un passage à compléter.")); else void save(); }} saving={busy} />
  </div>;
}

/** The change a page is offered, or null. A page left empty has nothing to update. */
function proposalFor(page: LegalPageId, draft: LegalSettings) {
  const { text, model } = draft.pages[page];
  const next = legalTemplate(page, draft);
  if (!text.trim() || model === next) return null;
  const proposal = proposeUpdate(text, model, next);
  return proposal.text !== text.replaceAll("\r\n", "\n") || proposal.left.length ? proposal : null;
}

function UpdateProposal(props: { page: LegalPageId; draft: LegalSettings; values: Record<string, string>; willUnpublish(text: string): boolean; onApply(text: string): void; onKeep(): void }) {
  const [open, setOpen] = useState(false);
  const { text } = props.draft.pages[props.page];
  const proposal = useMemo(() => proposalFor(props.page, props.draft), [props.page, props.draft]);
  if (!proposal) return null;
  const changes = diffLines(text.replaceAll("\r\n", "\n").split("\n"), proposal.text.split("\n")).filter((line) => line.kind !== "same" && line.text.trim());
  return <section aria-label={t("Mise à jour proposée")} className="legal-proposal paper">
    <header><Icon name="refresh" /><span><b>{t("Mise à jour proposée")}</b><small>{t("Le modèle a changé depuis votre texte. Rien ne change sans votre accord.")}</small></span></header>
    {open && <>
      {changes.length > 0 && <ul className="legal-diff">{changes.map((line, index) => <li className={line.kind} key={index}><span className="sr-only">{line.kind === "add" ? t("Ajouté : ") : t("Retiré : ")}</span>{fillValues(line.text, props.values)}</li>)}</ul>}
      {proposal.left.length > 0 && <div className="legal-left"><b>{t("À reprendre vous-même")}</b><p>{t("Vous avez réécrit ces passages, votre texte est gardé. Le modèle dit maintenant :")}</p><ul>{proposal.left.map((line, index) => <li key={index}>{fillValues(line, props.values)}</li>)}</ul></div>}
      {props.willUnpublish(proposal.text) && <p className="legal-advice">{t("Un passage sera à compléter : la page sera retirée de la publication jusque-là.")}</p>}
    </>}
    <footer>
      <button className="ds-button secondary" onClick={props.onKeep} type="button">{t("Garder mon texte")}</button>
      {!open ? <button className="ds-button primary" onClick={() => setOpen(true)} type="button"><Icon name="eye" />{t("Voir ce qui change")}</button>
        : changes.length > 0 && <button className="ds-button primary" onClick={() => props.onApply(proposal.text)} type="button"><Icon name="check" />{t("Appliquer")}</button>}
    </footer>
  </section>;
}

// ─── Reports ─────────────────────────────────────────────────────────────────

const LINK_NAMES = { transfer: t("Partage"), file_request: t("Demande de fichiers"), guest_pass: t("Lien invité") } as const;
const REPORT_STATES = { OPEN: t("À examiner"), BLOCKED: t("Bloqué"), DISMISSED: t("Classé"), REMOVED: t("Fichiers supprimés") } as const;

export function ReportsAdmin(props: { items: ReportItem[]; onItems(items: ReportItem[]): void; onToast(message: string): void }) {
  const open = props.items.filter((item) => item.status === "OPEN");
  const [tab, openTab] = usePageTab(["open", "done"], "reports");
  const shown = tab === "open" ? open : props.items.filter((item) => item.status !== "OPEN");
  return <div className="control-section">
    <SectionTitle description={t("Un lien bloqué ne s’ouvre plus, pour personne. Son propriétaire est averti et ne peut pas le rouvrir.")} title={t("Signalements")} />
    <PageTabs active={tab} label={t("Signalements")} onChange={openTab} tabs={[{ id: "open", label: t("À examiner"), badge: open.length }, { id: "done", label: t("Traités") }]} />
    {shown.length === 0 ? <EmptyState icon="shield-check" text={tab === "open" ? t("Les visiteurs signalent un lien depuis sa page.") : t("Vos décisions apparaîtront ici.")} title={tab === "open" ? t("Rien à examiner") : t("Aucun signalement traité")} />
      : <ul className="domain-list">{shown.map((item) => <ReportCard item={item} key={item.id} onItems={props.onItems} onToast={props.onToast} others={open.filter((other) => other.id !== item.id && other.target.id === item.target.id).length} />)}</ul>}
  </div>;
}

function ReportCard(props: { item: ReportItem; others: number; onItems(items: ReportItem[]): void; onToast(message: string): void }) {
  const { item } = props;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const decide = async (decision: ReportDecision, done: string) => {
    setBusy(true);
    try { props.onItems((await decideReport(item.id, decision, note)).items); props.onToast(done); } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  const waiting = item.status === "OPEN";
  const { link, owner } = item;
  return <li className="domain-card paper care-card">
    <header><span><b>{REPORT_REASONS[item.reason]}</b><small>{t("{LINK_NAMES} · signalé le {createdAt}{others}", { LINK_NAMES: LINK_NAMES[item.target.kind], createdAt: formatDate(item.createdAt), others: props.others > 0 && tn(props.others, " · {others} autre signalement ||  · {others} autres signalements", { others: props.others }) })}</small></span><em className={`domain-state${waiting ? "" : " is-ok"}`}>{REPORT_STATES[item.status]}</em></header>
    {item.details && <blockquote>{item.details}</blockquote>}
    <dl className="care-facts">
      <div><dt>{t("Propriétaire")}</dt><dd>{owner ? <a href="/admin#users">{owner.displayName} (@{owner.username})</a> : t("Compte introuvable")}{link?.byGuest && t(", envoi d’un invité")}</dd></div>
      <div><dt>{t("Lien")}</dt><dd>{link ? (link.blocked ? t("créé le {createdAt}, bloqué", { createdAt: formatDate(link.createdAt) }) : link.status === "ACTIVE" || link.status === "AVAILABLE" ? t("créé le {createdAt}, ouvert jusqu’au {expiresAt}", { createdAt: formatDate(link.createdAt), expiresAt: formatDate(link.expiresAt) }) : t("créé le {createdAt}, fermé", { createdAt: formatDate(link.createdAt) })) : t("supprimé depuis")}</dd></div>
      {link && item.target.kind === "transfer" && <div><dt>{t("Contenu")}</dt><dd>{tn(link.files, "{files} fichier, {bytes}{encrypted} || {files} fichiers, {bytes}{encrypted}", { files: link.files, bytes: formatSize(link.bytes), encrypted: link.encrypted && t(", chiffré : personne ici ne peut le lire") })}</dd></div>}
      {item.email && <div><dt>{t("Signalé par")}</dt><dd><a href={`mailto:${item.email}`}>{item.email}</a></dd></div>}
      {item.note && <div><dt>{t("Votre note")}</dt><dd>{item.note}</dd></div>}
      {item.handledAt && <div><dt>{t("Traité")}</dt><dd>{t("le {handledAt}", { handledAt: formatDate(item.handledAt) })}</dd></div>}
    </dl>
    {waiting && <TextField label={t("Message au propriétaire (facultatif)")} maxLength={1000} onChange={(event) => setNote(event.target.value)} value={note} />}
    <footer>
      {item.path && item.path !== "/" && <a className="ds-button secondary" href={item.path} rel="noopener noreferrer" target="_blank"><Icon name="arrow-up-right" />{t("Ouvrir le lien")}</a>}
      {waiting ? <>
        <button className="ds-button secondary" disabled={busy} onClick={() => void decide("DISMISS", t("Signalement classé, le lien reste ouvert."))} type="button">{t("Classer sans suite")}</button>
        {link && item.target.kind === "transfer" && <ConfirmButton confirmLabel={t("Bloquer et supprimer")} disabled={busy} icon="trash" label={t("Supprimer les fichiers")} onConfirm={() => void decide("DELETE_FILES", t("Lien bloqué et fichiers supprimés."))} variant="danger" />}
        {link && <button className="ds-button primary" disabled={busy} onClick={() => void decide("BLOCK", t("Lien bloqué."))} type="button"><Icon name="lock" />{t("Bloquer le lien")}</button>}
      </> : link?.blocked && item.status === "BLOCKED" && <ConfirmButton confirmLabel={t("Rouvrir le lien")} disabled={busy} label={t("Débloquer")} onConfirm={() => void decide("UNBLOCK", t("Lien débloqué."))} />}
    </footer>
  </li>;
}

// ─── Personal data ───────────────────────────────────────────────────────────

const REQUEST_STATES = { OPEN: t("À traiter"), DONE: t("Traitée"), REFUSED: t("Refusée"), CANCELLED: t("Annulée") } as const;

export function PrivacyAdmin(props: { items: PrivacyRequestItem[]; onItems(items: PrivacyRequestItem[]): void; onToast(message: string): void }) {
  const open = props.items.filter((item) => item.status === "OPEN").sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const [tab, openTab] = usePageTab(["requests", "done", "documents"], "privacy");
  const { legal, setLegal, facts, setFacts } = useLegal(props.onToast);
  const [draft, setDraft] = useState<LegalSettings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(legal), [legal]);
  const dirty = Boolean(legal && draft) && JSON.stringify(draft) !== JSON.stringify(legal);
  const savePlace = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      // Another tab may have changed the texts meanwhile: only the places are written.
      const saved = await saveLegal({ ...(await loadLegal()), country: draft.country, regions: draft.regions, answerDays: draft.answerDays });
      setFacts(await loadLegalFacts()); setLegal(saved);
      props.onToast(PAGE_IDS.some((id) => proposalFor(id, saved)) ? t("Enregistré. Une mise à jour vous est proposée dans « Pages légales ».") : t("Pays enregistrés."));
    } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setSaving(false); }
  };
  const outdated = legal && facts ? LEGAL_DOCUMENTS.filter((item) => changedSince(item, legal, facts).length).length : 0;
  const shown = tab === "requests" ? open : props.items.filter((item) => item.status !== "OPEN");
  return <div className="control-section">
    <SectionTitle description={legal ? t("Copies, corrections et effacements demandés par les personnes. Votre délai de réponse : {answerDays}.", { answerDays: answerTime(legal.answerDays) }) : t("Copies, corrections et effacements demandés par les personnes.")} title={t("Données personnelles")} />
    <PageTabs active={tab} label={t("Données personnelles")} onChange={openTab} tabs={[{ id: "requests", label: t("Demandes"), badge: open.length }, { id: "done", label: t("Traitées") }, { id: "documents", label: t("Pays et modèles"), badge: outdated, description: t("Des documents à garder chez vous, pour prouver ce que vous faites des données et savoir quoi faire en cas de fuite. Ils ne sont pas publiés. Complétez les passages entre crochets.") }]} />
    {tab === "documents" && draft && <FieldGroup columns={1} description={t("Les modèles suivent ces choix, ici et dans « Pages légales ». Vos textes déjà écrits ne changent pas sans votre accord.")} title={t("Pays")}><PlaceFields draft={draft} onChange={setDraft} /></FieldGroup>}
    {tab === "documents" ? (legal && facts && <><ul className="domain-list">{LEGAL_DOCUMENTS.map((item) => <DocumentCard facts={facts} item={item} key={item.id} legal={legal} onFacts={setFacts} onToast={props.onToast} />)}</ul><LawSources regions={legal.regions} /></>)
      : shown.length === 0 ? <EmptyState icon="shield-check" text={tab === "requests" ? t("Elles arrivent des comptes et de la page « Vos données ».") : t("Vos réponses restent ici un an, comme preuve.")} title={tab === "requests" ? t("Aucune demande en attente") : t("Aucune demande traitée")} />
        : <ul className="domain-list">{shown.map((item) => <PrivacyCard item={item} key={item.id} onItems={props.onItems} onToast={props.onToast} />)}</ul>}
    {tab === "documents" && <SaveBar dirty={dirty} onReset={() => setDraft(legal)} onSave={() => void savePlace()} saving={saving} />}
  </div>;
}

const writeDocument = (item: LegalDocument, legal: LegalSettings, facts: LegalFacts, region: LegalRegion) => withServerHost(item.text(legal, facts.storages, region), legal);
/** Settings the last download cited that no longer have the same value. */
function changedSince(item: LegalDocument, legal: LegalSettings, facts: LegalFacts): string[] {
  const last = facts.documents[item.id];
  if (!last) return [];
  const keys = [...item.cites, ...citedValues(writeDocument(item, legal, facts, last.region ?? "EU"))];
  return [...new Set(keys)].filter((key) => key in last.values && last.values[key] !== facts.values[key]);
}
const regionNames = (value: string) => value.split(", ").filter(Boolean).map((id) => REGIONS[id as LegalRegion]?.label ?? id).join(", ") || t("aucun");
const shownValue = (key: string, value = "") => (key === "pays" ? countryName(value) : key === "regions" ? regionNames(value) : value || t("aucun"));

function DocumentCard(props: { item: LegalDocument; legal: LegalSettings; facts: LegalFacts; onFacts(facts: LegalFacts): void; onToast(message: string): void }) {
  const { item, legal, facts } = props;
  const last = facts.documents[item.id];
  const regions = contractRegions(legal.regions);
  const [region, setRegion] = useState<LegalRegion>(last?.region && regions.includes(last.region) ? last.region : regions[0]!);
  const [busy, setBusy] = useState(false);
  const changed = changedSince(item, legal, facts);
  const download = async () => {
    setBusy(true);
    try {
      const fresh = await recordLegalDocument(item.id, item.perRegion && region);
      saveTextFile(item.file, fillValues(writeDocument(item, legal, fresh, region), fresh.values), "text/markdown");
      props.onFacts(fresh);
    } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  return <li className="domain-card paper care-document">
    <span><b>{item.title}</b><small>{item.hint}</small>{last && <small>{item.perRegion && last.region ? t("Téléchargé le {at}, client : {label}", { at: formatDate(last.at), label: REGIONS[last.region].label }) : t("Téléchargé le {at}", { at: formatDate(last.at) })}</small>}</span>
    {item.perRegion && <SelectField hideLabel label={t("Région du client")} onChange={(event) => setRegion(event.target.value as LegalRegion)} value={region}>{regions.map((id) => <option key={id} value={id}>{t("Client : {label}", { label: REGIONS[id].label })}</option>)}</SelectField>}
    <button className="ds-button secondary" disabled={busy} onClick={() => void download()} type="button"><Icon name="download" />{changed.length ? t("Télécharger à jour") : t("Télécharger")}</button>
    {changed.length > 0 && <div className="care-changed" role="status"><b>{t("Des réglages ont changé depuis ce téléchargement")}</b><ul>{changed.map((key) => <li key={key}>{facts.labels[key] ?? key} : <s>{shownValue(key, last!.values[key])}</s> {shownValue(key, facts.values[key])}</li>)}</ul></div>}
  </li>;
}

function PrivacyCard(props: { item: PrivacyRequestItem; onItems(items: PrivacyRequestItem[]): void; onToast(message: string): void }) {
  const { item } = props;
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const decide = async (decision: "ACCEPT" | "REFUSE" | "DONE", done: string) => {
    setBusy(true);
    try { props.onItems((await decidePrivacyRequest(item.id, decision, reply)).items); props.onToast(done); } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  const waiting = item.status === "OPEN";
  const left = Math.ceil((new Date(item.dueAt).getTime() - Date.now()) / 86_400_000);
  const erases = item.kind === "ERASE" || item.kind === "DELETE_ACCOUNT";
  const who = item.user && item.user.status !== "DELETED" ? `${item.user.displayName} (@${item.user.username})` : item.email ?? t("Identité effacée");
  return <li className="domain-card paper care-card">
    <header><span><b>{PRIVACY_KINDS[item.kind]}</b><small>{who} · {formatDate(item.createdAt)}</small></span><em className={`domain-state${waiting && left <= 7 ? "" : " is-ok"}`}>{waiting ? (left > 0 ? tn(left, "{left} jour pour répondre || {left} jours pour répondre", { left }) : t("En retard")) : REQUEST_STATES[item.status]}</em></header>
    {item.message && <blockquote>{item.message}</blockquote>}
    {waiting && item.kind === "DELETE_ACCOUNT" && item.user && <p>{item.user.files > 0 ? tn(item.user.files, "Accepter supprime son compte, ses {files} fichier et tous ses liens. Impossible de revenir en arrière. || Accepter supprime son compte, ses {files} fichiers et tous ses liens. Impossible de revenir en arrière.", { files: item.user.files }) : t("Accepter supprime son compte, ses fichiers et tous ses liens. Impossible de revenir en arrière.")}</p>}
    {item.found.length > 0 && <details><summary>{tn(item.found.length, "{count} élément avec cette adresse || {count} éléments avec cette adresse", { count: item.found.length })}</summary><ul className="privacy-found">{item.found.map((found, index) => <li key={index}><b>{describeFound(found)}</b><small>{formatDate(found.date)}</small></li>)}</ul></details>}
    {waiting && item.kind === "ERASE" && <p>{item.found.some((found) => found.kind === "ACCOUNT") ? t("Accepter efface le nom et l’adresse. Les fichiers déposés restent à la personne qui les a demandés, et le compte lié à cette adresse n’est pas supprimé.") : t("Accepter efface le nom et l’adresse. Les fichiers déposés restent à la personne qui les a demandés.")}</p>}
    {item.reply && <p><b>{t("Réponse :")}</b> {item.reply}</p>}
    {waiting && <TextAreaField hint={t("Envoyée par e-mail. Obligatoire pour refuser.")} label={t("Votre réponse")} maxLength={4000} onChange={(event) => setReply(event.target.value)} rows={2} value={reply} />}
    {waiting && <footer>
      <button className="ds-button secondary" disabled={busy || !reply.trim()} onClick={() => void decide("REFUSE", t("Demande refusée."))} type="button">{t("Refuser")}</button>
      {erases ? <ConfirmButton confirmLabel={t("Effacer pour de bon")} disabled={busy} icon="trash" label={item.kind === "ERASE" ? t("Effacer ces données") : t("Supprimer le compte")} onConfirm={() => void decide("ACCEPT", t("Effacement terminé."))} variant="danger" />
        : <button className="ds-button primary" disabled={busy || !reply.trim()} onClick={() => void decide("DONE", t("Réponse envoyée."))} type="button">{t("Répondre et clore")}</button>}
    </footer>}
  </li>;
}
