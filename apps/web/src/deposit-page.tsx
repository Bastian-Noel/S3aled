/**
 * Public deposit page: a visitor without an account sends files through a file request (/demande/<token>) or a guest
 * pass (/invite/<token>). Limits come from the link; the files land directly in storage, on the owner's quota.
 */
import { intlLocale, listOf, t, tn } from "./i18n";
import { GooeyBrandMark } from "./design/gooey";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClientApiError } from "@s3aled/client-core";
import { CursorTarget } from "./app-shell";
import { friendlyApiError, loadPublicConfig, type UploadProgress } from "./upload-api";
import { TransferProgressView, TransferSuccessPage } from "./upload-flow";
import { setFaviconProgress } from "./design/animated-favicon";
import { formatSize, type SelectedFile } from "./upload-model";
import { FilePicker, type ZipDecision } from "./components/file-picker";
import { DeliverySettings, EMPTY_DELIVERY, deliveryProblem, readAddresses, shareMailer, type Delivery, type ShareMailState } from "./share-mail";
import { SendSettings, downloadOptions, expiryOptions, toIntegrityMode, type IntegrityChoice, type SendSettingsConfig } from "./send-settings";
import { Icon } from "./components/icon";
import { TextField } from "./control-fields";
import { PublicFooter } from "./public-info";
import { hasDepositAttempt, loadPublicDeposit, requestLinkCode, sendDeposit, verifyLinkCode, type LockedDeposit, type PublicDeposit } from "./receive-api";

const LINK_ERRORS: Record<string, string> = {
  VALIDATION_ERROR: t("Cette adresse n’est pas un lien valable. Vérifiez que vous l’avez copiée en entier."),
  FILE_REQUEST_NOT_FOUND: t("Ce lien de dépôt n’existe pas ou a été supprimé par son propriétaire."),
  FILE_REQUEST_EXPIRED: t("Ce lien de dépôt a expiré. Demandez-en un nouveau à la personne qui vous l’a envoyé."),
  SUBMISSION_LIMIT_REACHED: t("Ce lien a reçu le nombre maximal de dépôts prévu."),
  GUEST_PASS_NOT_FOUND: t("Ce lien d’envoi n’existe pas ou a été révoqué."),
  GUEST_PASS_EXPIRED: t("Ce lien d’envoi a expiré."),
  GUEST_PASS_ALREADY_CLAIMED: t("Un envoi est déjà en cours avec ce lien, depuis un autre appareil ou un autre onglet."),
  GUEST_PASS_ALREADY_CONSUMED: t("Tous les envois prévus par ce lien ont été faits."),
  GUEST_CHOICE_FORBIDDEN: t("Les limites de ce lien ont changé. Rechargez la page pour voir les nouvelles."),
  ENCRYPTION_POLICY: t("Les règles de chiffrement de ce lien ont changé. Rechargez la page."),
  STORAGE_QUOTA_EXCEEDED: t("Il n’y a plus assez de place derrière ce lien. Prévenez la personne qui vous l’a envoyé."),
  INSUFFICIENT_CREDITS: t("Ce lien n’a plus assez de crédit. Prévenez la personne qui vous l’a envoyé."),
  LINK_ACCESS_REQUIRED: t("Ce lien est réservé, et votre vérification n’est plus valable. Rechargez la page pour recevoir un nouveau code."),
  LINK_CODE_INVALID: t("Ce code est faux ou n’est plus valable. Vérifiez-le ou demandez-en un autre."),
  LINK_EMAIL_UNAVAILABLE: t("Le service ne peut pas envoyer de code pour le moment. Prévenez la personne qui vous a envoyé le lien."),
  STORAGE_FULL: t("Il n’y a plus de place pour recevoir ces fichiers. Prévenez la personne qui vous a envoyé le lien."),
  FILE_REQUEST_UNAVAILABLE: t("Cette demande n’accepte plus de fichiers."),
  GUEST_PASS_UNAVAILABLE: t("Ce lien d’envoi n’est plus disponible."),
  SUBMISSION_LIMIT_EXCEEDED: t("La sélection dépasse ce que ce lien accepte."),
  GUEST_PASS_LIMIT_EXCEEDED: t("La sélection dépasse ce que ce lien accepte."),
  FEATURE_DISABLED: t("Le dépôt de fichiers est désactivé sur ce service pour le moment."),
};
const PASS_CLOSED: Partial<Record<NonNullable<PublicDeposit["status"]>, string | undefined>> = {
  CONSUMED: LINK_ERRORS.GUEST_PASS_ALREADY_CONSUMED,
  REVOKED: LINK_ERRORS.GUEST_PASS_NOT_FOUND,
  EXPIRED: LINK_ERRORS.GUEST_PASS_EXPIRED,
  CLAIMED: LINK_ERRORS.GUEST_PASS_ALREADY_CLAIMED,
};
const explain = (error: unknown) => (error instanceof ClientApiError && error.code && LINK_ERRORS[error.code]) || friendlyApiError(error);
const PHRASES: Record<string, string[]> = {
  compressing: [t("Création de l’archive ZIP…")],
  encrypting: [t("Chiffrement dans votre navigateur…"), t("La clé reste sur cet appareil…")],
  hashing: [t("Calcul de l’empreinte de chaque fichier…"), t("Préparation du contrôle d’intégrité…")],
  reserving: [t("Réservation de la place…"), t("Ouverture de l’envoi…")],
  transferring: [t("Envoi direct vers le stockage…"), t("Les fichiers partent sans passer par le serveur…"), t("Envoi en cours, gardez cet onglet ouvert…")],
  finalizing: [t("Vérification de la réception…")],
  completed: [t("Dépôt terminé.")],
};

/** The link's rules in the shape the shared send options expect. */
function guestSettingsConfig(deposit: PublicDeposit): SendSettingsConfig {
  const decision = (allowed: boolean) => ({ allowed });
  const { encryptionPolicy } = deposit;
  return {
    capabilities: {
      useEncryption: decision(encryptionPolicy !== "FORBIDDEN"),
      createZip: decision(deposit.zipAllowed),
      disableIntegrity: decision(deposit.integrityPolicy !== "REQUIRED"),
      unlimitedDownloads: decision(deposit.guest?.maxDownloads === null),
    },
    constraints: { upload: { encryptionPolicy, integrityPolicy: deposit.integrityPolicy, requiredIntegrityMode: deposit.requiredIntegrityMode } },
  };
}

/** The server keeps the address the guest proved with a code: this page only names it. */
const RECEIPT_ADDRESS = t("votre adresse vérifiée");

export function DepositPage() {
  const route = useMemo(() => {
    const [, kind = "", token = ""] = window.location.pathname.split("/");
    return { kind: kind === "invite" ? "pass" as const : "request" as const, token: decodeURIComponent(token) };
  }, []);
  const [appName, setAppName] = useState("S3aled");
  const [deposit, setDeposit] = useState<PublicDeposit | null>(null);
  const [locked, setLocked] = useState<LockedDeposit | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [encryption, setEncryption] = useState(false);
  const [zip, setZip] = useState(false);
  const [zipDecision, setZipDecision] = useState<ZipDecision>(null);
  const chooseZip = useCallback((value: boolean, decision: ZipDecision) => { setZip(value); setZipDecision(decision); }, []);
  const [integrity, setIntegrity] = useState<IntegrityChoice>("strong");
  const [days, setDays] = useState<{ value: number | null; custom: boolean }>({ value: null, custom: false });
  const [downloads, setDownloads] = useState<{ value: number | null; custom: boolean }>({ value: null, custom: false });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [delivery, setDelivery] = useState<Delivery>(EMPTY_DELIVERY);
  const [shareMail, setShareMail] = useState<ShareMailState>();
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [reconnecting, setReconnecting] = useState<{ offline: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ shareUrl?: string; count: number; bytes: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const open = (value: PublicDeposit | LockedDeposit) => {
    if ("locked" in value) { setDeposit(null); setLocked(value); return; }
    setLocked(null);
    setDeposit(value);
    if (value.verifiedEmail) setEmail(value.verifiedEmail);
    const mode = value.requiredIntegrityMode;
    setIntegrity(mode === "crc32c" ? "fast" : mode === "none" || value.integrityPolicy === "FORBIDDEN" ? "none" : "strong");
    setEncryption(value.encryptionPolicy !== "FORBIDDEN");
    if (!value.guest) return;
    // The link owner pays: a free choice starts from the usual values, not from the maximum the link allows.
    const { expiryDays, maxDownloads, allowGuestExpiry, allowGuestDownloads } = value.guest;
    const startDays = allowGuestExpiry ? Math.min(7, expiryDays) : expiryDays;
    const startDownloads = allowGuestDownloads ? Math.min(10, maxDownloads ?? 10) : maxDownloads;
    setDays({ value: startDays, custom: !expiryOptions(expiryDays).includes(startDays) });
    setDownloads({ value: startDownloads, custom: startDownloads !== null && !downloadOptions(maxDownloads).includes(startDownloads) });
  };

  useEffect(() => {
    void loadPublicConfig().then((config) => setAppName(config.branding.appName)).catch(() => undefined);
    loadPublicDeposit(route.kind, route.token).then((value) => {
      // "In use" by this very device (a reload mid-send) is not closed: the kept claim lets it finish.
      const ours = value.status === "CLAIMED" && hasDepositAttempt(route.token);
      const closed = value.status && !ours ? PASS_CLOSED[value.status] : undefined;
      if (closed) setFatal(closed);
      else open(value);
    }).catch((caught) => setFatal(explain(caught)));
  }, [route]);
  useEffect(() => { document.title = deposit ? `${deposit.label} · ${appName}` : appName; }, [deposit, appName]);
  // Leaving mid-send loses the deposit: ask first.
  useEffect(() => {
    if (!progress || result) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    // In-app links (the logo) go through the router, which never fires beforeunload: veto those too.
    const veto = (event: Event) => { if (!window.confirm(t("Un envoi est en cours. Quitter la page l’interrompt."))) event.preventDefault(); };
    window.addEventListener("beforeunload", guard);
    window.addEventListener("s3aled:navigate", veto);
    return () => { window.removeEventListener("beforeunload", guard); window.removeEventListener("s3aled:navigate", veto); };
  }, [progress, result]);

  const guest = deposit?.guest;
  const total = files.reduce((sum, item) => sum + item.file.size, 0);
  const problems = deposit ? [
    files.length > deposit.maxFiles ? t("{count} fichiers sélectionnés : ce lien en accepte {maxFiles} au maximum.", { count: files.length, maxFiles: deposit.maxFiles }) : "",
    total > deposit.maxBytes ? t("{total} sélectionnés : ce lien accepte {maxBytes} au maximum.", { total: formatSize(total), maxBytes: formatSize(deposit.maxBytes) }) : "",
    files.some((item) => item.file.size === 0) ? t("Les fichiers vides ne peuvent pas être envoyés.") : "",
    files.some((item) => item.file.size > deposit.maxFileBytes) ? t("Un fichier dépasse {maxFileBytes}, la taille maximale par fichier.", { maxFileBytes: formatSize(deposit.maxFileBytes) }) : "",
    guest && files.length > 0 ? deliveryProblem(delivery, guest.guestEmailLimit) ?? "" : "",
    guest?.allowGuestExpiry && !days.value ? t("Indiquez une durée.") : "",
    guest?.allowGuestDownloads && downloads.custom && !downloads.value ? t("Indiquez un nombre de téléchargements.") : "",
    deposit.kind === "request" && encryption && !deposit.ownerPublicKeySpki ? t("Ce lien exige le chiffrement, mais la clé de son propriétaire n’est pas disponible. Prévenez la personne qui vous l’a envoyé.") : "",
  ].filter(Boolean) : [];
  const missing = deposit ? [
    deposit.requireName && !name.trim() ? t("votre nom") : "",
    deposit.requireEmail && !/^\S+@\S+\.\S+$/u.test(email.trim()) ? t("votre adresse e-mail") : "",
  ].filter(Boolean) : [];
  const ready = Boolean(deposit) && files.length > 0 && problems.length === 0 && missing.length === 0;

  const send = async () => {
    if (!deposit || !ready) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setProgress({ phase: "reserving", progressPercent: 0, transferredBytes: 0, totalBytes: total, averageBytesPerSecond: 0, estimatedRemainingSeconds: null });
    try {
      const sent = await sendDeposit({
        deposit, token: route.token, files, signal: controller.signal,
        ...(name.trim() ? { submitterName: name.trim() } : {}),
        ...(email.trim() ? { submitterEmail: email.trim() } : {}),
        ...(guest?.allowGuestMessage && delivery.message.trim() ? { message: delivery.message.trim() } : {}),
        ...(guest?.allowGuestReceipt && delivery.receipt ? { receipt: true } : {}),
        options: {
          encrypted: encryption, zip, integrityMode: toIntegrityMode(integrity),
          ...(guest?.allowGuestExpiry && days.value ? { expiryDays: days.value } : {}),
          ...(guest?.allowGuestDownloads ? { maxDownloads: downloads.value } : {}),
        },
        onProgress: (snapshot) => { setReconnecting(null); setProgress(snapshot); setFaviconProgress(snapshot.progressPercent); },
        onRetry: (info) => setReconnecting({ offline: info.offline }),
      });
      if (guest && sent.transferId && sent.token && sent.mailToken) {
        const mailer = shareMailer({ transferId: sent.transferId, token: sent.token, mailToken: sent.mailToken });
        const state: ShareMailState = { mailer, emailLimit: guest.guestEmailLimit, receiptEmail: guest.allowGuestReceipt ? RECEIPT_ADDRESS : null, receipt: delivery.receipt, encrypted: encryption };
        if (delivery.send && guest.guestEmailLimit)
          await mailer.send(readAddresses(delivery.addresses).addresses, delivery.subject).then((mailed) => { state.sent = mailed.sent; }, (caught) => { state.error = friendlyApiError(caught); });
        setShareMail(state);
      }
      setResult({ ...sent, count: files.length, bytes: total });
    } catch (caught) {
      setError(controller.signal.aborted ? t("Envoi annulé. Renvoyez la même sélection pour reprendre là où il s’est arrêté.") : explain(caught));
      // The link itself is closed (revoked, expired, used up): nothing left to retry here. Too large a selection can be reduced.
      if (deposit.kind === "pass" && !controller.signal.aborted && caught instanceof ClientApiError && caught.code?.startsWith("GUEST_PASS") && caught.code !== "GUEST_PASS_LIMIT_EXCEEDED") setFatal(explain(caught));
    } finally {
      setProgress(null);
      setReconnecting(null);
      setFaviconProgress(null);
      abortRef.current = null;
    }
  };

  /** Another send through the same link: its limits may have changed since. */
  const again = async () => {
    setResult(null); setFiles([]); setDelivery(EMPTY_DELIVERY); setShareMail(undefined); chooseZip(false, null);
    try { open(await loadPublicDeposit(route.kind, route.token)); } catch (caught) { setFatal(explain(caught)); }
  };

  const phase = progress?.phase ?? "reserving";
  return <div className="public-download-page deposit-page">
    <header className="public-download-header">
      <CursorTarget interaction={{ intent: "navigate", icon: "→", label: t("Accueil") }}>
        <a className="brand" href="/"><GooeyBrandMark /><span>{appName}</span></a>
      </CursorTarget>
      <span>{route.kind === "pass" ? t("Envoi invité") : t("Dépôt sécurisé")}</span>
    </header>
    {result?.shareUrl ? <TransferSuccessPage
      bytes={result.bytes}
      fileCount={result.count}
      mail={shareMail}
      note={t("Gardez ce lien : il n’est affiché qu’ici. La personne qui vous a invité ne voit ni vos fichiers, ni ce lien.")}
      result={{ token: "", shareUrl: result.shareUrl, uploadedFiles: [] }}
      {...((guest?.sendsLeft ?? 1) > 1 ? { onNewTransfer: () => void again() } : {})}
    /> : <main className="download-shell">
      {fatal ? <section className="deposit-closed"><span className="deposit-closed-icon" aria-hidden="true"><Icon name="lock" /></span><h1>{t("Lien indisponible")}</h1><p>{fatal}</p></section>
        : locked ? <LinkGate codeAvailable={locked.codeAvailable} kind={route.kind} onOpen={again} token={route.token} />
        : !deposit ? <section className="download-loading" role="status"><span className="download-spinner" /><p>{t("Ouverture du lien…")}</p></section>
          : deposit.closed && !result && !progress && files.length === 0 ? <section className="deposit-closed"><span className="deposit-closed-icon" aria-hidden="true"><Icon name={deposit.closed === "MAINTENANCE" ? "clock" : "storage"} /></span><h1>{deposit.closed === "MAINTENANCE" ? t("Service en pause") : t("Plus de place pour le moment")}</h1><p>{deposit.closed === "MAINTENANCE" ? t("Une maintenance est en cours. Votre lien reste valable : revenez un peu plus tard.") : t("Ce lien ne peut plus recevoir de fichier pour l’instant. Prévenez la personne qui vous l’a envoyé ; il marchera de nouveau dès que de la place sera libérée.")}</p><button className="ds-button secondary" onClick={() => void again()} type="button"><Icon name="refresh" />{t("Réessayer")}</button></section>
          : result ? <section className="deposit-done">
            <span className="deposit-done-icon" aria-hidden="true"><Icon name="check" /></span>
            <h1>{t("Fichiers déposés")}</h1>
            <p>{tn(result.count, "{count} fichier · {bytes} — bien reçus.{encryption} || {count} fichiers · {bytes} — bien reçus.{encryption}", { count: result.count, bytes: formatSize(result.bytes), encryption: encryption && t(" Ils sont chiffrés : seule la personne qui les a demandés peut les ouvrir.") })}</p>
            {deposit.kind === "request" && <button className="ds-button secondary" onClick={() => void again()} type="button"><Icon name="plus" />{t("Déposer d’autres fichiers")}</button>}
          </section>
            : progress ? <TransferProgressView
              cancelLabel={t("Annuler l’envoi")}
              detailsAvailable
              detailsOpenByDefault={false}
              direction="up"
              facts={[{ label: t("Destination"), value: deposit.label }, { label: t("Fichiers"), value: String(files.length) }, { label: t("Volume"), value: formatSize(total) }]}
              fileName={progress.fileName ?? null}
              filePosition={progress.fileIndex && progress.fileCount ? `${progress.fileIndex} / ${progress.fileCount}` : tn(files.length, "{count} fichier || {count} fichiers", { count: files.length })}
              metrics={[{ label: t("Envoyé"), value: `${formatSize(progress.transferredBytes)} / ${formatSize(progress.totalBytes || total)}` }, { label: t("Débit"), value: `${formatSize(progress.averageBytesPerSecond)}/s` }]}
              onCancel={() => abortRef.current?.abort()}
              percent={progress.progressPercent}
              phaseKey={phase}
              phrases={PHRASES[phase] ?? PHRASES.transferring!}
              progress={progress}
              reconnecting={reconnecting}
              speed={progress.averageBytesPerSecond}
            />
              : <>
                <section className="download-intro">
                  <span className="eyebrow mono">{deposit.kind === "request" ? t("DÉPOSER DES FICHIERS") : t("ENVOYER DES FICHIERS")}</span>
                  <h1>{deposit.label}</h1>
                  {deposit.message && <p>{deposit.message}</p>}
                  {guest && <p>{t("On vous prête un espace d’envoi. Vous obtenez un lien à transmettre à qui vous voulez ; vos fichiers restent privés, même pour la personne qui vous a invité.")}</p>}
                  <div className="download-meta">
                    <span><small>{t("JUSQU’À")}</small><b>{formatSize(deposit.maxBytes)}</b></span>
                    <span><small>{t("FICHIERS")}</small><b>{t("{maxFiles} max.", { maxFiles: deposit.maxFiles })}</b></span>
                    {guest && <span><small>{t("ENVOIS RESTANTS")}</small><b>{guest.sendsLeft}</b></span>}
                    <span><small>{t("EXPIRE LE")}</small><b>{new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium" }).format(new Date(deposit.expiresAt))}</b></span>
                  </div>
                </section>
                <FilePicker
                  files={files}
                  maxFileBytes={deposit.maxFileBytes}
                  onFiles={setFiles}
                  onZip={chooseZip}
                  zip={zip}
                  zipAllowed={deposit.zipAllowed}
                  zipDecision={zipDecision}
                />
                <SendSettings
                  adminEditable={false}
                  config={guestSettingsConfig(deposit)}
                  customDays={days.custom}
                  customDownloads={downloads.custom}
                  days={days.value}
                  defaultDays={null}
                  defaultDownloads={undefined}
                  downloads={downloads.value}
                  encryption={encryption}
                  deposit={deposit.kind === "request"}
                  guest={{ chooseDays: guest?.allowGuestExpiry ?? false, chooseDownloads: guest?.allowGuestDownloads ?? false }}
                  hasFiles={files.length > 0}
                  integrity={integrity}
                  invalid={false}
                  maxDays={guest?.expiryDays ?? 1}
                  maxDownloads={guest?.maxDownloads ?? null}
                  onDays={(value, custom) => setDays({ value, custom })}
                  onDownloads={(value, custom) => setDownloads({ value, custom })}
                  onEncryption={() => setEncryption((value) => !value)}
                  onIntegrity={setIntegrity}
                  onZip={() => chooseZip(!zip, zip ? "separate" : "zip")}
                  zip={zip}
                >
                  {guest && (guest.allowGuestMessage || guest.guestEmailLimit > 0 || guest.allowGuestReceipt) && <DeliverySettings
                    canMessage={guest.allowGuestMessage}
                    emailLimit={guest.guestEmailLimit}
                    invalid
                    onChange={setDelivery}
                    receiptEmail={guest.allowGuestReceipt ? RECEIPT_ADDRESS : null}
                    value={delivery}
                  />}
                </SendSettings>
                {guest && (!guest.allowGuestExpiry || !guest.allowGuestDownloads) && <p className="deposit-fixed">
                  <Icon name="clock" />{t("{Boolean}, fixé par la personne qui vous invite.", { Boolean: [!guest.allowGuestExpiry && tn(guest.expiryDays, "lien valable {expiryDays} jour || lien valable {expiryDays} jours", { expiryDays: guest.expiryDays }), !guest.allowGuestDownloads && (guest.maxDownloads === null ? t("téléchargements illimités") : tn(guest.maxDownloads, "{maxDownloads} téléchargement au plus || {maxDownloads} téléchargements au plus", { maxDownloads: guest.maxDownloads }))].filter(Boolean).join(" · ") })}
                </p>}
                <div className="deposit-fields">
                  {(deposit.kind === "request") && <>
                    <TextField autoComplete="name" label={deposit.requireName ? t("Votre nom") : t("Votre nom (facultatif)")} maxLength={120} onChange={(event) => setName(event.target.value)} value={name} />
                    {deposit.verifiedEmail ? <p className="deposit-verified"><Icon name="shield-check" />{deposit.verifiedEmail}</p> : <TextField autoComplete="email" label={deposit.requireEmail ? t("Votre e-mail") : t("Votre e-mail (facultatif)")} onChange={(event) => setEmail(event.target.value)} type="email" value={email} />}
                  </>}
                </div>
                {deposit.kind === "request" && <p className="deposit-fixed">{t("Votre nom et votre e-mail sont donnés à la personne qui demande ces fichiers, et effacés avec sa demande.")}</p>}
                {[...problems, ...(error ? [error] : [])].map((text) => <div className="download-warning" key={text} role="alert">{text}</div>)}
                <div className="deposit-actions">
                  {missing.length > 0 && files.length > 0 && <small>{t("Indiquez {missing}.", { missing: listOf(missing) })}</small>}
                  {guest?.sendsLeft === 1 && <small>{t("C’est le dernier envoi de ce lien : vérifiez votre sélection avant d’envoyer.")}</small>}
                  <CursorTarget interaction={{ intent: "success", icon: "↑", label: t("Envoyer") }}>
                    <button className="ds-button primary" disabled={!ready} onClick={() => void send()} type="button"><Icon name="arrow-up" />{files.length ? tn(files.length, "Envoyer le fichier || Envoyer {count} fichiers", { count: files.length }) : t("Envoyer")}</button>
                  </CursorTarget>
                </div>
              </>}
      <p className="download-security-note">{t("Les fichiers partent directement vers le stockage, avec un contrôle d’intégrité. Le serveur ne transporte jamais leur contenu.")}</p>
    </main>}
    <PublicFooter reportPath={window.location.pathname} />
  </div>;
}

/** Reserved link: the visitor proves they hold one of its addresses. Never says whether an address is on the list. */
function LinkGate(props: { kind: "request" | "pass"; token: string; codeAvailable: boolean; onOpen(): Promise<void> }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await action(); } catch (caught) {
      setError(caught instanceof ClientApiError && caught.status === 429 ? t("Trop de demandes pour cette adresse. Réessayez plus tard.") : explain(caught));
    } finally { setBusy(false); }
  };
  const address = email.trim().toLowerCase();
  const ask = () => run(async () => { await requestLinkCode(props.kind, props.token, address); setCode(""); setAsked(true); });
  const verify = () => run(async () => { await verifyLinkCode(props.kind, props.token, address, code); await props.onOpen(); });
  return <section className="deposit-closed deposit-gate">
    <span className="deposit-closed-icon" aria-hidden="true"><Icon name={asked ? "mail" : "lock"} /></span>
    <h1>{asked ? t("Entrez votre code") : t("Lien réservé")}</h1>
    {!props.codeAvailable ? <p>{LINK_ERRORS.LINK_EMAIL_UNAVAILABLE}</p> : <>
      <p>{asked ? t("Si {address} fait partie des adresses prévues, un code à 6 chiffres vient de lui être envoyé. Il est valable 10 minutes.", { address }) : t("Indiquez l’adresse à laquelle vous attendiez ce lien. Vous y recevrez un code pour l’ouvrir.")}</p>
      <form onSubmit={(event) => { event.preventDefault(); void (asked ? verify() : ask()); }}>
        {asked
          ? <TextField autoComplete="one-time-code" autoFocus inputMode="numeric" key="code" label={t("Code à 6 chiffres")} maxLength={6} onChange={(event) => setCode(event.target.value.replace(/\D/gu, ""))} value={code} />
          : <TextField autoComplete="email" autoFocus key="email" label={t("Votre adresse e-mail")} onChange={(event) => setEmail(event.target.value)} required type="email" value={email} />}
        {error && <div className="download-warning" role="alert">{error}</div>}
        <button className="ds-button primary" disabled={busy || (asked ? code.length !== 6 : !address)} type="submit"><Icon name={asked ? "check" : "mail"} />{busy ? t("Un instant…") : asked ? t("Ouvrir le lien") : t("Recevoir un code")}</button>
        {asked && <button className="ds-button secondary" disabled={busy} onClick={() => { setAsked(false); setError(null); }} type="button">{t("Changer d’adresse ou renvoyer un code")}</button>}
      </form>
    </>}
  </section>;
}
