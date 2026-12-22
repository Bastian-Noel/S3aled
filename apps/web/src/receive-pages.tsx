/**
 * Recevoir: the owner creates deposit links and collects what arrives.
 * - Demandes de fichiers: reusable link, each deposit lands on the owner's quota and is listed here.
 * - Liens d'envoi invité: one external send, which becomes a share the visitor hands to their recipient.
 */
import { listOf, t, tn } from "./i18n";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { QRCodeSVG } from "qrcode.react";
import { ControlNotice, ControlScene, ControlShell, PageLoader, formatDate, type ControlNavItem } from "./control-shell";
import { friendlyApiError, isUnauthenticated, loadPublicConfig, loadSession, type FinancialPresentation, type PublicUser } from "./upload-api";
import { formatSize } from "./upload-model";
import { Icon } from "./components/icon";
import { ConfirmButton, EmptyState } from "./design/components";
import { loadDeposits, ReceivedFileLine, receivedCount, useReceivedDownloads } from "./received-files";
import { explainReceiving, NewPassForm, NewRequestForm, type EmailRights, type Limits, type UploadRules } from "./receive-forms";
import { useContextActions, type ContextAction } from "./design/context-menu";
import { navigate } from "./router";
import {
  deleteFileRequest, depositUrl, listFileRequests, listGuestPasses, 
  revokeGuestPass, rotateFileRequest,
  type FileRequestItem, type FollowedLimit, type GuestPassItem, type LinkEmails, type SubmissionItem,
} from "./receive-api";

type Kind = "requests" | "passes";
type Session = Awaited<ReturnType<typeof loadSession>>;
interface Workspace { user: PublicUser; session: Session; appName: string; financial: FinancialPresentation | null }

const REQUEST_STATUS: Record<FileRequestItem["status"], { label: string; tone: string }> = {
  ACTIVE: { label: t("Actif"), tone: "positive" }, CLOSED: { label: t("Fermé"), tone: "muted" }, EXPIRED: { label: t("Expiré"), tone: "muted" }, DELETED: { label: t("Supprimé"), tone: "muted" },
};
const PASS_STATUS: Record<GuestPassItem["status"], { label: string; tone: string }> = {
  AVAILABLE: { label: t("En attente"), tone: "positive" }, CLAIMED: { label: t("Envoi en cours"), tone: "warning" }, CONSUMED: { label: t("Utilisé"), tone: "muted" },
  REVOKED: { label: t("Révoqué"), tone: "muted" }, EXPIRED: { label: t("Expiré"), tone: "muted" },
};


function useWorkspace() {
  const [value, setValue] = useState<Workspace | null>(null);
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

export function ReceiveWorkspace() {
  const { value, error } = useWorkspace();
  const requested = new URLSearchParams(window.location.search).get("type") === "passes" ? "passes" : "requests";
  if (!value) return <><ControlScene />{error ? <main className="control-page"><ControlNotice tone="danger" title={t("Page indisponible")}>{error}</ControlNotice></main> : <PageLoader label={t("Ouverture de votre espace…")} />}</>;
  const config = value.session.config;
  // Being full or in maintenance only stops new links: the existing ones stay in reach.
  const { createFileRequest, createGuestPass } = config.capabilities;
  const refused = (decision: typeof createFileRequest) => !decision.allowed && (decision.source === "ACCOUNT" || decision.source === "GLOBAL");
  const canRequest = !refused(createFileRequest) || Boolean(config.constraints.usage?.activeFileRequests);
  const canPass = !refused(createGuestPass) || Boolean(config.constraints.usage?.activeGuestPasses);
  const nav: ControlNavItem[] = [
    ...(canRequest ? [{ id: "requests", label: t("Demandes de fichiers"), description: t("Un lien réutilisable, sur votre quota") }] : []),
    ...(canPass ? [{ id: "passes", label: t("Liens d’envoi invité"), description: t("Prêter un envoi à quelqu’un sans compte") }] : []),
  ];
  const kind: Kind = requested === "passes" && canPass ? "passes" : canRequest ? "requests" : "passes";
  return <ControlShell
    active={kind}
    appName={value.appName}
    area="account"
    config={config}
    credits={value.session.credits}
    financial={value.financial}
    introduction={kind === "passes" ? t("Laissez quelqu’un sans compte envoyer ses fichiers à qui il veut, dans vos limites.") : t("Faites-vous envoyer des fichiers par quelqu’un qui n’a pas de compte.")}
    items={nav}
    onActive={(id) => navigate(`/recevoir?type=${id}`)}
    title={kind === "passes" ? t("Prêter un envoi") : t("Recevoir des fichiers")}
    user={value.user}
  >
    <div className="control-section">
      {nav.length === 0
        ? <ControlNotice tone="info" title={t("Réception désactivée")}>{t("Votre profil ne permet pas de créer de lien de réception.")}</ControlNotice>
        : <ReceiveList canRotate={config.capabilities.rotateFileRequestToken.allowed} key={kind} kind={kind} blocked={whyNoNewLink(kind === "passes" ? createGuestPass : createFileRequest, kind)} limits={config.constraints.limits} unlimitedDownloads={config.capabilities.unlimitedDownloads.allowed} integrityOptional={config.capabilities.disableIntegrity.allowed} encryptionAllowed={config.capabilities.useEncryption.allowed} upload={config.constraints.upload} graceDays={config.constraints.retention.receivedFilesGraceDays} email={{ verify: config.capabilities.verifyLinkEmail.allowed, send: config.capabilities.sendLinkEmail.allowed, setup: value.user.role === "SUPERADMIN" && !config.constraints.notifications.smtpEnabled }} />}
    </div>
  </ControlShell>;
}

/** Why no new link can be created right now, or nothing when it can. */
function whyNoNewLink(decision: { allowed: boolean; source?: string }, kind: Kind): string | undefined {
  if (decision.allowed) return undefined;
  if (decision.source === "USAGE") return kind === "passes" ? t("Vous avez atteint votre nombre de liens ouverts. Supprimez-en un pour en créer un autre.") : t("Vous avez atteint votre nombre de demandes ouvertes. Supprimez-en une pour en créer une autre.");
  if (decision.source === "MAINTENANCE") return t("Une maintenance est en cours : vous pourrez créer un lien ensuite.");
  return t("Votre profil ne permet plus d’en créer. Ceux déjà envoyés n’acceptent plus de fichiers.");
}

function ReceiveList(props: { canRotate: boolean; blocked: string | undefined; kind: Kind; limits: Limits; unlimitedDownloads: boolean; integrityOptional: boolean; encryptionAllowed: boolean; upload: UploadRules; email: EmailRights; graceDays: number }) {
  const [requests, setRequests] = useState<FileRequestItem[] | null>(null);
  const [passes, setPasses] = useState<GuestPassItem[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(window.location.search).get("ouvrir"));
  const [sent, setSent] = useState<string | null>(null);
  /** Links are only returned at creation or rotation: kept for this visit so they can be copied again. */
  const [links, setLinks] = useState<Record<string, string>>({});
  const reload = useCallback(async () => {
    try {
      if (props.kind === "requests") setRequests((await listFileRequests()).items.filter((item) => item.status !== "DELETED"));
      else setPasses((await listGuestPasses()).items);
    } catch (caught) { setError(explainReceiving(caught)); }
  }, [props.kind]);
  useEffect(() => { void reload(); }, [reload]);

  const items = props.kind === "requests" ? requests : passes;
  const announce = (emailed: number) => setSent(emailed ? tn(emailed, "Le lien part maintenant vers {emailed} adresse. || Le lien part maintenant vers {emailed} adresses.", { emailed }) : null);
  const created = (id: string, link: string, emailed: number) => { announce(emailed); setLinks((current) => ({ ...current, [id]: link })); setCreating(false); setOpen(id); void reload(); };
  const isRequests = props.kind === "requests";

  return <section className="receive">
    <header className="receive-head">
      <div>
        <h2>{isRequests ? t("Demandes de fichiers") : t("Liens d’envoi invité")}</h2>
        <p>{isRequests
          ? t("Chaque dépôt arrive sur votre espace et compte dans votre quota. Chaque demande indique jusqu’à quand ses fichiers sont gardés.")
          : t("L’envoi compte dans votre quota et vos crédits, mais il reste privé : dans Mes partages vous voyez une ligne, sans les fichiers ni leur lien.")}</p>
      </div>
      {items && items.length > 0 && !creating && !props.blocked && <button className="ds-button primary" onClick={() => setCreating(true)} type="button"><Icon name="plus" />{isRequests ? t("Nouvelle demande") : t("Nouveau lien")}</button>}
    </header>
    {error && <ControlNotice tone="danger" title={t("Action impossible")}>{error}</ControlNotice>}
    {props.blocked && <ControlNotice tone="warning" title={t("Pas de nouveau lien pour le moment")}>{props.blocked}</ControlNotice>}
    {sent && <ControlNotice tone="success" title={t("Lien envoyé par e-mail")}>{sent}</ControlNotice>}
    {creating && (isRequests
      ? <NewRequestForm encryptionAllowed={props.encryptionAllowed} email={props.email} graceDays={props.graceDays} upload={props.upload} limits={props.limits} integrityOptional={props.integrityOptional} onCancel={() => setCreating(false)} onCreated={(item, token, emailed) => created(item.id, depositUrl("request", token), emailed)} />
      : <NewPassForm email={props.email} upload={props.upload} encryptionAllowed={props.encryptionAllowed} limits={props.limits} unlimitedDownloads={props.unlimitedDownloads} integrityOptional={props.integrityOptional} onCancel={() => setCreating(false)} onCreated={(item, token, emailed) => created(item.id, depositUrl("pass", token), emailed)} />)}
    {!items ? <p className="receive-loading" role="status">{t("Chargement…")}</p>
      : items.length === 0 && props.blocked ? null : items.length === 0 && !creating ? <EmptyState
        action={{ label: isRequests ? t("Créer une demande") : t("Créer un lien"), icon: "plus", onClick: () => setCreating(true) }}
        icon={isRequests ? "inbox" : "arrow-down-left"}
        text={isRequests ? t("Envoyez un lien : vos clients, collègues ou proches y déposent leurs fichiers, sans compte.") : t("Un lien qui permet à quelqu’un sans compte d’envoyer des fichiers à qui il veut, à vos frais et dans vos limites.")}
        title={isRequests ? t("Aucune demande") : t("Aucun lien d’envoi")}
      />
        : <ul className="receive-list">
          {isRequests
            ? requests!.map((item) => <RequestRow canRotate={props.canRotate} item={item} key={item.id} link={links[item.id]} open={open === item.id} onToggle={() => setOpen(open === item.id ? null : item.id)} onLink={(link, emailed) => { announce(emailed); setLinks((current) => ({ ...current, [item.id]: link })); }} onChanged={() => void reload()} onError={(text) => setError(text)} />)
            : passes!.map((item) => <PassRow item={item} key={item.id} link={links[item.id]} open={open === item.id} onToggle={() => setOpen(open === item.id ? null : item.id)} onChanged={() => void reload()} onError={(text) => setError(text)} />)}
        </ul>}
  </section>;
}

/** Right-click on a row: open it, copy its link, and reach its own buttons (renew, delete) without hunting for them. */
function useRowMenu(ref: RefObject<HTMLLIElement | null>, input: { title: string; open: boolean; link: string | undefined; onToggle(): void; extra: Array<Omit<ContextAction, "run"> & { selector: string }> }) {
  useContextActions(ref, () => {
    const reach = (selector: string) => () => {
      if (!input.open) input.onToggle();
      window.setTimeout(() => ref.current?.querySelector<HTMLElement>(selector)?.focus(), 80);
    };
    return {
      title: input.title,
      actions: [
        { id: "details", label: input.open ? t("Réduire") : t("Afficher le détail"), icon: input.open ? "chevron-up" : "chevron-down", run: input.onToggle },
        ...(input.link ? [{ id: "copy", label: t("Copier le lien"), icon: "copy" as const, run: () => void navigator.clipboard.writeText(input.link!).catch(() => undefined) }] : []),
        ...input.extra.map(({ selector, ...action }) => ({ ...action, run: reach(selector) })),
      ],
    };
  });
}

function RowHead(props: { icon: "inbox" | "arrow-down-left"; label: string; status: { label: string; tone: string }; meta: string; open: boolean; onToggle(): void }) {
  return <button aria-expanded={props.open} className="receive-row-head" data-cursor="open" onClick={props.onToggle} type="button">
    <span className="receive-row-icon" aria-hidden="true"><Icon name={props.icon} /></span>
    <span className="receive-row-title"><b>{props.label}</b><small>{props.meta}</small></span>
    <span className={`receive-status is-${props.status.tone}`}>{props.status.label}</span>
    <Icon name={props.open ? "chevron-up" : "chevron-down"} />
  </button>;
}

function LinkBox(props: { link: string | undefined; note: string }) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState(false);
  if (!props.link) return <p className="receive-link-missing">{props.note}</p>;
  const copy = async () => { await navigator.clipboard.writeText(props.link!).catch(() => undefined); setCopied(true); window.setTimeout(() => setCopied(false), 1600); };
  return <div className="receive-link">
    <code>{props.link}</code>
    <button className="ds-button secondary" onClick={() => setQr((value) => !value)} type="button"><Icon name="qr" />{t("QR code")}</button>
    <button className="ds-button primary" onClick={() => void copy()} type="button"><Icon name={copied ? "check" : "copy"} />{copied ? t("Copié") : t("Copier")}</button>
    {qr && <div className="receive-qr"><QRCodeSVG bgColor="#fff" fgColor="#151917" includeMargin size={168} value={props.link} /></div>}
  </div>;
}

function RequestRow(props: { canRotate: boolean; item: FileRequestItem; link: string | undefined; open: boolean; onToggle(): void; onLink(link: string, emailed: number): void; onChanged(): void; onError(text: string): void }) {
  const { item } = props;
  const [submissions, setSubmissions] = useState<SubmissionItem[] | null>(null);
  const active = item.status === "ACTIVE" && new Date(item.expiresAt).getTime() > Date.now();
  useEffect(() => {
    if (!props.open) return;
    void loadDeposits(item.id).then(setSubmissions).catch((caught) => props.onError(explainReceiving(caught)));
  }, [props.open, item.id, item.submissionCount]);
  const status = item.blockedAt ? { label: t("Bloquée par l’administration"), tone: "muted" as const } : active ? REQUEST_STATUS.ACTIVE : item.status === "ACTIVE" ? REQUEST_STATUS.EXPIRED : REQUEST_STATUS[item.status];
  const rowRef = useRef<HTMLLIElement>(null);
  useRowMenu(rowRef, {
    title: item.label, open: props.open, link: active ? props.link : undefined, onToggle: props.onToggle,
    extra: [
      ...(active && props.canRotate ? [{ id: "rotate", label: t("Nouveau lien…"), icon: "refresh" as const, selector: ".receive-row-actions .ds-confirm.secondary" }] : []),
      { id: "delete", label: t("Supprimer…"), icon: "trash", danger: true, selector: ".receive-row-actions .danger" },
    ],
  });
  const downloads = useReceivedDownloads(props.onError);
  const total = receivedCount(item);
  const count = item.maxSubmissions ? tn(item.submissionCount, "{submissionCount} dépôt / {maxSubmissions} || {submissionCount} dépôts / {maxSubmissions}", { submissionCount: item.submissionCount, maxSubmissions: item.maxSubmissions }) : tn(item.submissionCount, "{submissionCount} dépôt || {submissionCount} dépôts", { submissionCount: item.submissionCount });
  return <li className={`receive-row ${props.open ? "is-open" : ""}`} ref={rowRef}>
    <div className="receive-row-top">
      <RowHead icon="inbox" label={item.label} meta={active ? t("{count} · expire le {expiresAt}", { count, expiresAt: formatDate(item.expiresAt) }) : t("{count} · expirée le {expiresAt}", { count, expiresAt: formatDate(item.expiresAt) })} onToggle={props.onToggle} open={props.open} status={status} />
      {total > 0 && <button aria-label={tn(total, "Télécharger le fichier reçu || Télécharger les {total} fichiers reçus", { total })} className="ds-button secondary receive-row-download" disabled={downloads.active !== null} onClick={() => void downloads.run("all", async () => (await loadDeposits(item.id)).flatMap((submission) => submission.files))} type="button">
        <Icon name="download" /><span>{downloads.active?.key === "all" ? downloads.active.label : tn(total, "{total} fichier || {total} fichiers", { total })}</span>
      </button>}
    </div>
    {downloads.unlock}
    {props.open && <div className="receive-row-body">
      {!submissions ? <p className="receive-loading">{t("Chargement…")}</p>
        : submissions.length === 0 ? <p className="receive-empty">{t("Rien pour l’instant. Les dépôts apparaîtront ici dès qu’ils seront terminés.")}</p>
          : <ul className="received-deposits">{submissions.map((submission) => <li key={submission.id}>
            <header>
              <b>{submission.submitterName || submission.submitterEmail || t("Anonyme")}</b>
              {submission.submitterName && submission.submitterEmail && <small>{submission.submitterEmail}</small>}
              {submission.submitterEmailVerified && <small className="receive-verified"><Icon name="shield-check" />{t("adresse vérifiée")}</small>}
              <time>{submission.state === "COMPLETED" ? "" : submission.state === "EXPIRED" ? t("Interrompu · ") : t("En cours · ")}{formatDate(submission.completedAt ?? submission.createdAt)}</time>
            </header>
            {submission.files.map((file) => <ReceivedFileLine downloads={downloads} file={file} key={file.id} />)}
            {submission.files.length < submission.fileIds.length && <p className="received-gone">{t("{count} fichier(s) supprimé(s)", { count: submission.fileIds.length - submission.files.length })}</p>}
          </li>)}</ul>}
      {item.message && <p className="receive-message">{item.message}</p>}
      {active && props.link && <LinkBox link={props.link} note="" />}
      <details className="receive-more">
        <summary>{t("Réglages et dates")}<Icon name="chevron-down" /></summary>
        <dl className="receive-facts">
          <div><dt>{t("Taille par dépôt")}</dt><dd>{item.followLimits?.includes("SIZE") ? t("celle de votre compte") : formatSize(item.maxSubmissionBytes)}</dd></div>
          <div><dt>{t("Fichiers par dépôt")}</dt><dd>{item.followLimits?.includes("FILES") ? t("ceux de votre compte") : item.maxFilesPerSubmission}</dd></div>
          <div><dt>{t("Protection")}</dt><dd>{protectionLabel(item)}</dd></div>
          <div><dt>{t("Demandé à l’expéditeur")}</dt><dd>{listOf([item.requireSubmitterName && t("nom"), item.requireSubmitterEmail && t("e-mail")].filter((part) => part !== false)) || t("rien")}</dd></div>
          <RecipientsFact item={item} />
          <div><dt>{t("Créée le")}</dt><dd>{formatDate(item.createdAt)}</dd></div>
          <div><dt>{t("Quitte la liste le")}</dt><dd>{formatDate(item.removedAt)}</dd></div>
        </dl>
      </details>
      <footer className="receive-row-actions">
        <p>{item.filesDeletedAt ? t("Fichiers supprimés le {filesDeletedAt}.", { filesDeletedAt: formatDate(item.filesDeletedAt) }) : t("Fichiers gardés jusqu’au {filesDeleteAt}.", { filesDeleteAt: formatDate(item.filesDeleteAt) })}{active && !props.link && t(" Le lien n’est montré qu’à sa création.")}</p>
        {active && props.canRotate && <ConfirmButton confirmLabel={t("L’ancien lien ne marchera plus")} icon="refresh" label={t("Nouveau lien")} onConfirm={() => void rotateFileRequest(item.id).then((rotated) => props.onLink(depositUrl("request", rotated.token), rotated.emailed)).catch((caught) => props.onError(explainReceiving(caught)))} variant="secondary" />}
        <ConfirmButton confirmLabel={item.submissionCount ? t("Supprimer avec les fichiers reçus ?") : t("Supprimer la demande ?")} icon="trash" label={t("Supprimer")} onConfirm={() => void deleteFileRequest(item.id).then(props.onChanged).catch((caught) => props.onError(explainReceiving(caught)))} variant="danger" />
      </footer>
    </div>}
  </li>;
}

const protectionLabel = (item: Pick<GuestPassItem, "encryptionPolicy" | "integrityPolicy" | "requiredIntegrityMode">) =>
  `${{ REQUIRED: t("chiffrement activé"), FORBIDDEN: t("sans chiffrement"), ALLOWED: t("chiffrement au choix") }[item.encryptionPolicy]} · ${integrityLabel(item)}`;
const integrityLabel = (item: Pick<GuestPassItem, "integrityPolicy" | "requiredIntegrityMode">) =>
  item.integrityPolicy === "FORBIDDEN" ? t("sans contrôle d’intégrité") : item.requiredIntegrityMode === "sha256" ? t("intégrité forte") : item.requiredIntegrityMode === "crc32c" ? t("intégrité rapide") : t("intégrité au choix");
const followsAccount = (item: GuestPassItem, limit: FollowedLimit) =>
  item.followLimits?.includes(limit) || Boolean(item.followOwnerLimits && (limit === "SIZE" || limit === "FILES"));

/** Who the link was made for, when it was. */
const RecipientsFact = ({ item }: { item: LinkEmails }) => item.recipientEmails?.length
  ? <div><dt>{item.restrictToRecipients ? t("Réservé à") : t("Envoyé à")}</dt><dd>{item.recipientEmails.join(", ")}</dd></div> : null;

function PassRow(props: { item: GuestPassItem; link: string | undefined; open: boolean; onToggle(): void; onChanged(): void; onError(text: string): void }) {
  const { item } = props;
  const expired = new Date(item.expiresAt).getTime() <= Date.now() && (item.status === "AVAILABLE" || item.status === "CLAIMED");
  const status = item.blockedAt ? { label: t("Bloqué par l’administration"), tone: "muted" as const } : expired ? PASS_STATUS.EXPIRED : PASS_STATUS[item.status];
  const waiting = item.status === "AVAILABLE" && !expired;
  const rowRef = useRef<HTMLLIElement>(null);
  useRowMenu(rowRef, {
    title: item.label, open: props.open, link: waiting ? props.link : undefined, onToggle: props.onToggle,
    extra: (item.status === "AVAILABLE" || item.status === "CLAIMED") && !expired ? [{ id: "revoke", label: t("Révoquer…"), icon: "close", danger: true, selector: ".receive-row-actions .danger" }] : [],
  });
  return <li className={`receive-row ${props.open ? "is-open" : ""}`} ref={rowRef}>
    <RowHead icon="arrow-down-left" label={item.label} meta={item.status === "CONSUMED" && item.consumedAt ? t("Envoyé le {consumedAt} · quitte la liste le {removedAt}", { consumedAt: formatDate(item.consumedAt), removedAt: formatDate(item.removedAt) }) : item.status === "REVOKED" || expired || item.status === "EXPIRED" ? t("Quitte la liste le {removedAt}", { removedAt: formatDate(item.removedAt) }) : t("Valable jusqu’au {expiresAt}", { expiresAt: formatDate(item.expiresAt) })} onToggle={props.onToggle} open={props.open} status={status} />
    {props.open && <div className="receive-row-body">
      {waiting && <LinkBox link={props.link} note={t("Le lien n’est affiché qu’à sa création. Pour en obtenir un autre, révoquez celui-ci et créez-en un nouveau.")} />}
      <dl className="receive-facts">
        <div><dt>{t("Envois")}</dt><dd>{t("{sendCount} sur {maxSends}", { sendCount: item.sendCount ?? (item.status === "CONSUMED" ? 1 : 0), maxSends: item.maxSends ?? 1 })}</dd></div>
        <div><dt>{t("Par envoi")}</dt><dd>{followsAccount(item, "SIZE") ? t("taille de votre compte") : formatSize(item.maxUploadBytes)} · {followsAccount(item, "FILES") ? t("nombre de fichiers de votre compte") : tn(item.maxFiles, "{maxFiles} fichier || {maxFiles} fichiers", { maxFiles: item.maxFiles })}</dd></div>
        <div><dt>{t("Partage")}</dt><dd>{item.transferMaxDownloads === null ? tn(item.transferExpiryDays, "{transferExpiryDays} jour · téléchargements illimités || {transferExpiryDays} jours · téléchargements illimités", { transferExpiryDays: item.transferExpiryDays }) : tn(item.transferExpiryDays, "{transferExpiryDays} jour · {transferMaxDownloads} téléchargements || {transferExpiryDays} jours · {transferMaxDownloads} téléchargements", { transferExpiryDays: item.transferExpiryDays, transferMaxDownloads: item.transferMaxDownloads })}</dd></div>
        <div><dt>{t("Protection")}</dt><dd>{protectionLabel(item)}</dd></div>
        <div><dt>{t("L’invité choisit")}</dt><dd>{[item.allowGuestExpiry && t("durée"), item.allowGuestDownloads && t("téléchargements"), item.guestEmailLimit ? `e-mail (${item.guestEmailLimit} adresse${item.guestEmailLimit > 1 ? "s" : ""})` : false, item.allowGuestReceipt && t("accusé de réception"), item.allowGuestMessage !== false && t("message")].filter(Boolean).join(", ") || t("rien")}</dd></div>
        <RecipientsFact item={item} />
        <div><dt>{t("Quitte la liste")}</dt><dd>{waiting || item.status === "CLAIMED" ? t("au plus tard le {removedAt}", { removedAt: formatDate(item.removedAt) }) : t("le {removedAt}", { removedAt: formatDate(item.removedAt) })}</dd></div>
      </dl>
      <footer className="receive-row-actions">
        {(item.sendCount || item.status === "CONSUMED") && <a className="ds-button secondary" href="/transferts"><Icon name="arrow-right" />{t("Voir dans Mes partages")}</a>}
        {(item.status === "AVAILABLE" || item.status === "CLAIMED") && !expired && <ConfirmButton confirmLabel={t("Révoquer le lien ?")} icon="close" label={t("Révoquer")} onConfirm={() => void revokeGuestPass(item.id).then(props.onChanged).catch((caught) => props.onError(explainReceiving(caught)))} variant="danger" />}
      </footer>
    </div>}
  </li>;
}
