/** Pages anyone may open without an account: legal texts, contact, reporting a link, and personal data requests. */
import { isLanguage } from "@s3aled/contracts";
import { intlLocale, rich, setLanguage, t, useI18n } from "./i18n";
import { updateMyPreferences } from "./control-api";
import { GooeyBrandMark } from "./design/gooey";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ClientApiError } from "@s3aled/client-core";
import { SelectField, TextAreaField, TextField, ToggleField } from "./control-fields";
import { formatDate } from "./control-shell";
import { Icon } from "./components/icon";
import { friendlyApiError, loadPublicConfig, loadSession, type LegalLinks } from "./upload-api";
import { answerTime, describeFound, loadPublicLegal, PRIVACY_KINDS, readLink, REPORT_REASONS, sendPrivacyCode, sendPrivacyRequest, sendReport, type LegalPageId, type PrivacyKind, type PublicLegal, type ReportReason } from "./care-api";

const PAGES: Record<string, { title: string; page?: LegalPageId }> = {
  "/mentions-legales": { title: t("Mentions légales"), page: "notice" },
  "/confidentialite": { title: t("Confidentialité"), page: "privacy" },
  "/conditions": { title: t("Conditions d’utilisation"), page: "terms" },
  "/contact": { title: t("Contact") },
  "/signaler": { title: t("Signaler un lien") },
  "/mes-donnees": { title: t("Vos données personnelles") },
};

/** Links to what exists, and nothing when the service has none. `reportPath` is the link the visitor is looking at. */
export function PublicFooter({ reportPath }: { reportPath?: string }) {
  const [links, setLinks] = useState<LegalLinks | null>(null);
  useEffect(() => { void loadPublicConfig().then((config) => setLinks(config.legal ?? null)).catch(() => undefined); }, []);
  const items: Array<[string, string]> = links ? [
    ...Object.entries(PAGES).filter(([, item]) => item.page && links.pages.includes(item.page)).map(([href, item]): [string, string] => [href, item.title]),
    ...(links.contact ? [["/contact", t("Contact")] as [string, string]] : []),
    ...(links.privacyRequests ? [["/mes-donnees", t("Vos données")] as [string, string]] : []),
    ...(links.reports ? [[`/signaler${reportPath ? `#lien=${encodeURIComponent(reportPath)}` : ""}`, reportPath ? t("Signaler ce lien") : t("Signaler un lien")] as [string, string]] : []),
  ] : [];
  return <footer className="public-footer"><nav aria-label={t("Informations")}>{items.map(([href, label]) => <a href={href} key={href}>{label}</a>)}<LanguageChoice /></nav></footer>;
}

/** Each language by its own name: the one a visitor looks for is readable whatever the page shows. */
function LanguageChoice() {
  const { locale, availableLocales } = useI18n();
  const choose = (code: string) => {
    if (!isLanguage(code)) return;
    void (async () => {
      const { user } = await loadSession().catch(() => ({ user: null }));
      if (user) await updateMyPreferences({ ...user.preferences, locale: code }).catch(() => undefined);
      setLanguage(code);
    })();
  };
  return <label className="language-choice"><Icon name="globe" /><select aria-label={t("Langue")} onChange={(event) => choose(event.target.value)} value={locale}>
    {availableLocales.map((item) => <option key={item.code} lang={item.intl} value={item.code}>{item.label}</option>)}
  </select></label>;
}

/** Headings (##), lists (-) and paragraphs, always as text: nothing typed by an administrator runs in the page. */
export function LegalText({ text }: { text: string }) {
  const blocks = text.replaceAll("\r\n", "\n").split(/\n{2,}/u).flatMap((block) => {
    const lines = block.split("\n").filter((line) => line.trim());
    const parts: Array<{ kind: "h" | "ul" | "p"; lines: string[] }> = [];
    for (const line of lines) {
      const kind = /^#{1,3}\s/u.test(line) ? "h" : /^[-*]\s/u.test(line) ? "ul" : "p";
      const last = parts.at(-1);
      if (last && last.kind === kind && kind !== "h") last.lines.push(line); else parts.push({ kind, lines: [line] });
    }
    return parts;
  });
  return <div className="legal-text">{blocks.map((block, index) => block.kind === "h" ? <h2 key={index}>{block.lines[0]!.replace(/^#+\s/u, "")}</h2>
    : block.kind === "ul" ? <ul key={index}>{block.lines.map((line, row) => <li key={row}>{withLinks(line.replace(/^[-*]\s/u, ""))}</li>)}</ul>
      : <p key={index}>{block.lines.map((line, row) => <span key={row}>{row > 0 && <br />}{withLinks(line)}</span>)}</p>)}</div>;
}
const LINK = /(https:\/\/[^\s<>()]+[^\s<>().,;:]|[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,})/giu;
const withLinks = (line: string): ReactNode[] => line.split(LINK).map((part, index) => index % 2 === 0 ? part
  : <a href={part.startsWith("https://") ? part : `mailto:${part}`} key={index} rel="noopener noreferrer nofollow">{part}</a>);

export function PublicInfoPage({ path }: { path: string }) {
  const info = PAGES[path]!;
  const [appName, setAppName] = useState("S3aled");
  const [links, setLinks] = useState<LegalLinks | null>(null);
  const [legal, setLegal] = useState<PublicLegal | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void Promise.all([loadPublicConfig(), loadPublicLegal()]).then(([config, value]) => { setAppName(config.branding.appName); setLinks(config.legal); setLegal(value); }).catch((caught) => setError(friendlyApiError(caught)));
  }, []);
  const text = info.page ? legal?.pages[info.page] : undefined;
  return <div className="public-download-page public-info-page">
    <header className="public-download-header">
      <a className="brand" href="/"><GooeyBrandMark /><span>{appName}</span></a>
      <span>{t("Informations")}</span>
    </header>
    <main className="public-info">
      <h1>{info.title}</h1>
      {error ? <p role="alert">{error}</p> : !legal || !links ? <p role="status">{t("Ouverture…")}</p>
        : info.page ? (text ? <><LegalText text={text} />{legal.updatedAt && <p className="public-info-date">{t("Mise à jour le {value}", { value: new Intl.DateTimeFormat(intlLocale(), { dateStyle: "long" }).format(new Date(legal.updatedAt)) })}</p>}</> : <p>{t("Cette page n’a pas encore été publiée.")}</p>)
          : path === "/contact" ? <Contact legal={legal} />
            : path === "/signaler" ? (links.reports ? <ReportForm /> : <p>{t("Les signalements ne se font pas ici.")}</p>)
              : links.privacyRequests ? <PrivacyForm legal={legal} /> : <><p>{t("Les demandes ne se font pas ici.")}</p><Contact legal={legal} /></>}
    </main>
    <PublicFooter />
  </div>;
}

function Contact({ legal }: { legal: PublicLegal }) {
  if (!legal.contactEmail && !legal.contactText) return <p>{t("Aucun contact n’a été publié.")}</p>;
  return <>{legal.publisher && <p><b>{legal.publisher}</b></p>}{legal.contactEmail && <p><a href={`mailto:${legal.contactEmail}`}>{legal.contactEmail}</a></p>}{legal.contactText && <LegalText text={legal.contactText} />}</>;
}

function Done(props: { title: string; children: ReactNode }) {
  return <section className="deposit-done"><span aria-hidden="true" className="deposit-done-icon"><Icon name="check" /></span><h2>{props.title}</h2>{props.children}</section>;
}

function ReportForm() {
  const [link, setLink] = useState(() => {
    const path = new URLSearchParams(window.location.hash.slice(1)).get("lien");
    return path ? `${window.location.origin}${path}` : "";
  });
  const [reason, setReason] = useState<ReportReason | "">("");
  const [details, setDetails] = useState("");
  const [email, setEmail] = useState("");
  const [shareLink, setShareLink] = useState(true);
  const [state, setState] = useState<"form" | "busy" | "done">("form");
  const [error, setError] = useState("");
  const target = readLink(link);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!target) { setError(t("Collez le lien complet, tel que vous l’avez reçu.")); return; }
    setState("busy"); setError("");
    try { await sendReport({ ...target, reason: reason as ReportReason, details, shareLink, ...(email.trim() ? { email: email.trim() } : {}) }); setState("done"); }
    catch (caught) { setError(caught instanceof ClientApiError && caught.code === "REPORT_LINK_UNKNOWN" ? t("Ce lien n’existe pas sur ce service. Vérifiez que vous l’avez collé en entier.") : friendlyApiError(caught)); setState("form"); }
  };
  if (state === "done") return <Done title={t("Signalement envoyé")}><p>{t("L’administration du service va l’examiner et peut bloquer le lien.")}</p></Done>;
  return <form className="public-info-form" onSubmit={(event) => void submit(event)}>
    <p>{t("L’administration reçoit votre signalement et peut bloquer le lien. La personne qui l’a créé ne sait pas qui l’a signalé.")}</p>
    <TextField label={t("Lien")} onChange={(event) => setLink(event.target.value)} placeholder={`${window.location.origin}/…`} required value={link} />
    <SelectField label={t("Raison")} onChange={(event) => setReason(event.target.value as ReportReason)} required value={reason}>
      <option disabled value="">{t("Choisissez")}</option>
      {Object.entries(REPORT_REASONS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </SelectField>
    <TextAreaField label={t("Ce que vous avez constaté")} maxLength={4000} onChange={(event) => setDetails(event.target.value)} rows={4} value={details} />
    <TextField autoComplete="email" hint={t("Pour pouvoir vous répondre.")} label={t("Votre e-mail (facultatif)")} onChange={(event) => setEmail(event.target.value)} type="email" value={email} />
    <ToggleField checked={shareLink} description={t("Elle verra ce que le lien montre. La clé des fichiers chiffrés n’est jamais envoyée.")} label={t("Laisser l’administration ouvrir le lien")} onChange={setShareLink} />
    {error && <p className="dialog-error" role="alert">{error}</p>}
    <button className="ds-button primary" disabled={state === "busy" || !link.trim() || !reason} type="submit">{state === "busy" ? t("Envoi…") : t("Envoyer le signalement")}</button>
  </form>;
}

const ASK: Array<[PrivacyKind, string]> = [["ACCESS", t("Voir ce que le service garde sur moi")], ["ERASE", t("Effacer mon nom et mon adresse")], ["CORRECT", t("Corriger une erreur")], ["OBJECT", t("M’opposer à une utilisation")]];

function PrivacyForm({ legal }: { legal: PublicLegal }) {
  const [kind, setKind] = useState<PrivacyKind>("ACCESS");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"ask" | "code">("ask");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof sendPrivacyRequest>> | null>(null);
  const account = <p>{rich(t("Vous avez un compte ? Tout se trouve dans <0>Mes données</0>."), [(text) => <a href="/compte?section=data">{text}</a>])}</p>;
  if (!legal.codeAvailable) return <>{account}<p>{t("Sans compte, écrivez au responsable du service. Délai de réponse : {answerDays} au plus.", { answerDays: answerTime(legal.answerDays) })}</p><Contact legal={legal} /></>;
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(""); try { await work(); } catch (caught) { setError(friendlyApiError(caught)); } finally { setBusy(false); } };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (step === "ask") { await sendPrivacyCode(email.trim()); setCode(""); setStep("code"); }
      else setResult(await sendPrivacyRequest({ email: email.trim(), code, kind, message }));
    });
  };
  const needsMessage = (kind === "CORRECT" || kind === "OBJECT") && !message.trim();
  if (result) return <>
    <Done title={result.answered ? t("Voici ce que nous gardons") : t("Demande enregistrée")}>{!result.answered && <p>{t("Le responsable du service vous répondra par e-mail avant le {value}.", { value: new Intl.DateTimeFormat(intlLocale(), { dateStyle: "long" }).format(new Date(result.dueAt)) })}</p>}</Done>
    {result.found.length ? <ul className="privacy-found">{result.found.map((item, index) => <li key={index}><b>{describeFound(item)}</b><small>{formatDate(item.date)}</small></li>)}</ul> : <p>{t("Rien n’est enregistré avec cette adresse, à part cette demande.")}</p>}
    {result.hasAccount && account}
  </>;
  return <form className="public-info-form" onSubmit={submit}>
    {step === "ask" ? <>
      <p>{t("Vous avez déposé des fichiers ou reçu un lien sans compte ? Demandez ici ce que le service garde sur vous, ou son effacement.")}</p>
      {account}
      <SelectField label={t("Votre demande")} onChange={(event) => setKind(event.target.value as PrivacyKind)} value={kind}>{ASK.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</SelectField>
      <TextField autoComplete="email" hint={t("Un code y sera envoyé, pour prouver qu’elle est à vous.")} label={t("Votre adresse e-mail")} onChange={(event) => setEmail(event.target.value)} required type="email" value={email} />
      <TextAreaField label={kind === "CORRECT" || kind === "OBJECT" ? t("Expliquez votre demande") : t("Précision (facultatif)")} maxLength={4000} onChange={(event) => setMessage(event.target.value)} rows={3} value={message} />
    </> : <>
      <p>{t("Un code vient d’être envoyé à {email}. Il est valable 10 minutes.", { email: email.trim() })}</p>
      <TextField autoComplete="one-time-code" autoFocus inputMode="numeric" label={t("Code à 6 chiffres")} maxLength={6} onChange={(event) => setCode(event.target.value.replace(/\D/gu, ""))} value={code} />
    </>}
    {error && <p className="dialog-error" role="alert">{error}</p>}
    <div className="public-info-actions">
      {step === "code" && <button className="ds-button secondary" disabled={busy} onClick={() => { setStep("ask"); setError(""); }} type="button">{t("Retour")}</button>}
      <button className="ds-button primary" disabled={busy || needsMessage || (step === "code" ? code.length !== 6 : !email.trim())} type="submit">{busy ? t("Un instant…") : step === "code" ? PRIVACY_KINDS[kind] : t("Recevoir un code")}</button>
    </div>
  </form>;
}
