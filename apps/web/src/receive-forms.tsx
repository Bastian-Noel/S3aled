/**
 * Creating a receiving link. A file request and a guest link are built from the same parts, in the same order: the link,
 * the limits, the other person's side, the recipients, the protection. Each form only adds what is its own.
 */
import { rich, t, tn } from "./i18n";
import { useState, type FormEvent, type ReactNode } from "react";
import { ClientApiError } from "@s3aled/client-core";
import { ControlNotice } from "./control-shell";
import { friendlyApiError, type InterfaceConfig } from "./upload-api";
import { formatSize } from "./upload-model";
import { Icon, type IconName } from "./components/icon";
import { AddressesField } from "./design/chips-field";
import { ChoiceCards, SettingToggleCard } from "./design/components";
import { FeatureIcon, INTEGRITY_INFO, integrityOptions, toIntegrityMode, type IntegrityChoice } from "./send-settings";
import { SizeField, TextAreaField, TextField } from "./control-fields";
import { readAddresses } from "./share-mail";
import { createFileRequest, createGuestPass, type FileRequestItem, type FollowedLimit, type GuestPassItem, type PolicyMode } from "./receive-api";

const MB = 1024 ** 2;
const DAY = 86_400_000;

export interface Limits { maxTransferBytes: number; maxFilesPerTransfer: number; maxShareExpiryDays: number; maxDownloadsPerTransfer: number | null }
export type UploadRules = InterfaceConfig["constraints"]["upload"];
export interface EmailRights { verify: boolean; send: boolean; /** No mail service yet, and this person can set one up. */ setup: boolean }
type EncryptionChoice = "on" | "off" | "guest";

/** What both forms receive. */
interface LinkFormProps<Item> {
  limits: Limits; integrityOptional: boolean; encryptionAllowed: boolean; upload: UploadRules; email: EmailRights;
  onCancel(): void; onCreated(item: Item, token: string, emailed: number): void;
}

export const explainReceiving = (error: unknown) => {
  const code = error instanceof ClientApiError ? error.code : undefined;
  if (code === "RECEIVING_ENCRYPTION_CONFLICT") return t("Ce choix de chiffrement n’est plus autorisé par votre compte. Rechargez la page pour voir les choix possibles.");
  if (code === "OWNER_KEY_UNAVAILABLE") return t("Votre compte n’a pas encore de clé de chiffrement. Choisissez votre phrase secrète dans Mon compte, Sécurité, ou reconnectez-vous une fois.");
  if (code === "ACTIVE_PUBLIC_LINK_LIMIT") return t("Vous avez atteint le nombre maximal de liens actifs. Supprimez-en un pour en créer un autre.");
  if (code === "LINK_EMAIL_LIMIT") return t("Vous avez atteint la limite de 100 liens envoyés par e-mail en 24 heures. Créez le lien sans l’envoi et transmettez-le vous-même.");
  if (code === "LINK_EMAIL_UNAVAILABLE") return t("Le service d’e-mail n’est plus disponible. Désactivez les options par e-mail pour créer ce lien.");
  if (code === "LINK_EMAIL_FORBIDDEN") return t("Votre profil n’autorise pas cette option par e-mail.");
  return friendlyApiError(error);
};

const clampInt = (value: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(value) || min)));

/** Whole number that cannot stay outside its limits: leaving the field brings it back to the nearest allowed value. */
function CountField(props: { label: string; hint?: string; unit?: string; min: number; max?: number | undefined; placeholder?: string; value: string; onChange(value: string): void }) {
  const { onChange, ...field } = props;
  return <TextField {...field} onBlur={() => { if (props.value.trim()) onChange(String(clampInt(props.value, props.min, props.max ?? 1_000_000))); }} onChange={(event) => onChange(event.target.value)} type="number" />;
}

/** Below a limit: says it is the account's value, or gives that value back once changed. */
function AccountHint(props: { isAccount: boolean; label: string; onReset(): void }) {
  return props.isAccount
    ? <span className="default-hint is-static">{t("Valeur de votre compte")}</span>
    : <button className="default-hint is-reset" data-cursor="select" data-cursor-icon="↻" data-cursor-label={t("Rétablir")} onClick={props.onReset} type="button"><Icon name="refresh" />{" "}{t("Rétablir {label}", { label: props.label })}</button>;
}

/** What applies to the guest, in words, for a limit they may or may not lower. */
function reduceText(allowed: boolean, value: number, quantity: (count: number) => string) {
  const amount = quantity(value);
  if (!allowed) return t("Non : toujours {amount}.", { amount });
  return value > 1 ? t("Oui : de 1 à {amount}.", { amount }) : t("Oui, mais rien à réduire sous {amount}.", { amount });
}

const LIMITS_NOTE = t("Changez seulement ce que vous voulez réduire. Une valeur de votre compte change avec lui, et un lien ne la dépasse jamais.");
/** Size of the account: only a first gigabyte is reserved, the reservation grows with what is really sent. */
const firstReservation = (limits: Limits) => Math.min(1024 * MB, limits.maxTransferBytes);

const OptionCard = (props: { checked: boolean; title: string; description: string; icon: IconName; onToggle(): void }) => <SettingToggleCard
  checked={props.checked} description={props.description} icon={<span aria-hidden="true" className="state-icon feature-icon"><Icon name={props.icon} /></span>}
  offLabel={t("Non")} onLabel={t("Oui")} onToggle={props.onToggle} title={props.title}
/>;

const MAX_RECIPIENTS = 20;

/** Who the link is for. Shown only when the account may use it and the service can send e-mail. */
function useLinkEmails(rights: EmailRights, person: string) {
  const [restrict, setRestrict] = useState(false);
  const [send, setSend] = useState(false);
  const [text, setText] = useState("");
  const active = restrict || send;
  const { addresses, problem: wrong } = readAddresses(text, MAX_RECIPIENTS);
  const problem = active ? wrong : null;
  const rules: { recipientEmails?: string[]; restrictToRecipients?: boolean; emailRecipients?: boolean } = active ? { recipientEmails: addresses, restrictToRecipients: restrict, emailRecipients: send } : {};
  const field = !rights.verify && !rights.send
    ? rights.setup ? <p className="receive-form-note">{rich(t("Pour réserver un lien à une adresse ou l’envoyer par e-mail, <0>activez le service d’e-mail</0>."), [(text) => <a href="/admin#smtp">{text}</a>])}</p> : null
    : <fieldset className="receive-form-group">
      <legend>{t("Destinataires")}</legend>
      <div className="receive-form-toggles">
        {rights.verify && <OptionCard checked={restrict} description={t("Un code reçu par e-mail ouvre le lien : seul {person} prévu y accède.", { person })} icon="shield-check" onToggle={() => setRestrict((value) => !value)} title={t("Réserver à ces adresses")} />}
        {rights.send && <OptionCard checked={send} description={t("L’application envoie le lien, vous n’avez rien à transmettre.")} icon="mail" onToggle={() => setSend((value) => !value)} title={t("Envoyer le lien par e-mail")} />}
      </div>
      {active && <AddressesField max={MAX_RECIPIENTS} onChange={(values) => setText(values.join(", "))} values={addresses} />}
      {active && <p className="receive-form-note">{addresses.length ? tn(addresses.length, "{count} adresse. || {count} adresses.", { count: addresses.length }) : t("{MAX_RECIPIENTS} au plus. Un espace ou une virgule valide chaque adresse.", { MAX_RECIPIENTS })}</p>}
    </fieldset>;
  return { rules, problem, field };
}

/** File check of a link: one imposed on the sender, or left to them. Only what the account allows is proposed. */
function useLinkIntegrity(upload: UploadRules, canDisable: boolean) {
  const choices = integrityOptions({ policy: upload.integrityPolicy, required: upload.requiredIntegrityMode, canDisable });
  const locked = choices.length === 1;
  const [value, setValue] = useState<IntegrityChoice | "guest">(locked ? choices[0]!.value : "guest");
  const canSkip = choices.some((choice) => choice.value === "none");
  const rules: { integrityPolicy: PolicyMode; requiredIntegrityMode: "none" | "sha256" | "crc32c" | null } = {
    integrityPolicy: value === "none" ? "FORBIDDEN" : value === "guest" && canSkip ? "ALLOWED" : "REQUIRED",
    requiredIntegrityMode: value === "guest" ? null : toIntegrityMode(value),
  };
  const field = (freeText: string) => <ChoiceCards<IntegrityChoice | "guest">
    description={t("Vérifier que les données reçues sont identiques.")}
    icon={<FeatureIcon kind="integrity" />}
    info={INTEGRITY_INFO}
    note={locked ? t("Imposée par votre compte.") : null}
    onChange={setValue}
    options={locked ? choices : [...choices, { value: "guest" as const, label: t("Au choix"), text: freeText, tone: "accent" as const }]}
    title={t("Intégrité des fichiers")}
    value={value}
  />;
  return { rules, field };
}

/** Encryption of a link: imposed on the sender, refused, or left to them. Only what the account allows is proposed. */
function useLinkEncryption(upload: UploadRules, allowed: boolean) {
  const locked = !allowed || upload.encryptionPolicy === "FORBIDDEN" ? "off" as const : upload.encryptionPolicy === "REQUIRED" ? "on" as const : null;
  const [value, setValue] = useState<EncryptionChoice>(locked ?? "guest");
  const policy: PolicyMode = value === "guest" ? "ALLOWED" : value === "on" ? "REQUIRED" : "FORBIDDEN";
  const field = (text: { description: string; info: string; free: string }) => <ChoiceCards<EncryptionChoice>
    description={text.description}
    icon={<FeatureIcon kind="encryption" />}
    info={{ text: text.info, cursorLabel: t("Chiffrement") }}
    note={locked === "on" ? t("Imposé par votre compte.") : locked === "off" ? t("Non disponible sur votre compte.") : null}
    onChange={setValue}
    options={([
      { value: "on", label: t("Activé"), text: t("Toujours chiffré"), tone: "positive" },
      { value: "off", label: t("Désactivé"), text: t("Jamais chiffré"), tone: "danger" },
      { value: "guest", label: t("Au choix"), text: text.free, tone: "accent" },
    ] as const).filter((option) => !locked || option.value === locked)}
    title={t("Chiffrement de bout en bout")}
    value={value}
  />;
  return { value, policy, field };
}

interface LinkWords {
  title: string;
  /** Name of the link's field, and what to say when it is empty. */
  placeholder: string; nameless: string;
  /** "l’expéditeur" / "l’invité", also as a sentence start. */
  person: string; Person: string;
  /** "dépôt" / "envoi". */
  unit: string;
  validHint: string;
  encryption: { description: string; info: string };
}

/** The shared part of both forms: state, checks, the rules sent to the server, and the groups in their common order. */
function useLinkForm<Item>(props: LinkFormProps<Item>, words: LinkWords) {
  const { limits } = props;
  const maxDays = Math.max(1, limits.maxShareExpiryDays);
  const account = { bytes: limits.maxTransferBytes, files: String(limits.maxFilesPerTransfer) };
  const [label, setLabel] = useState("");
  const [days, setDays] = useState(String(Math.min(7, maxDays)));
  const [bytes, setBytes] = useState<number | null>(account.bytes);
  const [files, setFiles] = useState(account.files);
  const integrity = useLinkIntegrity(props.upload, props.integrityOptional);
  const encryption = useLinkEncryption(props.upload, props.encryptionAllowed);
  const emails = useLinkEmails(props.email, words.person);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const followsSize = bytes !== null && bytes >= account.bytes;
  const followsFiles = Number(files) >= limits.maxFilesPerTransfer;
  const rules = {
    label: label.trim(),
    bytes: followsSize ? firstReservation(limits) : bytes ?? 0,
    files: clampInt(files, 1, limits.maxFilesPerTransfer),
    follows: [...(followsSize ? ["SIZE" as const] : []), ...(followsFiles ? ["FILES" as const] : [])],
    restricted: emails.rules.restrictToRecipients === true,
  };
  /** Same for both kinds of link, whatever their own fields are. */
  const common = () => ({
    label: rules.label,
    expiresAt: new Date(Date.now() + clampInt(days, 1, maxDays) * DAY).toISOString(),
    encryptionPolicy: encryption.policy,
    ...integrity.rules,
    ...emails.rules,
  });
  const submit = async (problem: string | null, create: () => Promise<{ item: Item; token: string; emailed: number }>) => {
    const wrong = !rules.label ? words.nameless : !bytes ? t("Indiquez une taille maximale.") : emails.problem ?? problem;
    if (wrong) { setError(wrong); return; }
    setBusy(true); setError(null);
    try {
      const created = await create();
      props.onCreated(created.item, created.token, created.emailed);
    } catch (caught) { setError(explainReceiving(caught)); } finally { setBusy(false); }
  };
  const render = (own: { count: ReactNode; message?: ReactNode; limits?: ReactNode; side: { legend: string; cards: ReactNode }; protectionNote?: string | null; onSubmit(): void }) => {
    const submitForm = (event: FormEvent) => { event.preventDefault(); own.onSubmit(); };
    return <form className="receive-form" onSubmit={submitForm}>
      <h3>{words.title}</h3>
      <fieldset className="receive-form-group">
        <legend>{t("Le lien")}</legend>
        <div className="receive-form-grid">
          <TextField autoFocus label={t("Nom affiché")} maxLength={255} onChange={(event) => setLabel(event.target.value)} placeholder={words.placeholder} value={label} />
          <CountField hint={words.validHint} label={t("Lien valable")} max={maxDays} min={1} onChange={setDays} unit={t("jours")} value={days} />
          {own.count}
        </div>
        {own.message}
      </fieldset>
      <fieldset className="receive-form-group">
        <legend>{t("Limites de chaque {unit}", { unit: words.unit })}</legend>
        <div className={`receive-limits ${own.limits ? "" : "is-pair"}`}>
          {own.limits}
          <div><SizeField label={t("Taille maximale")} max={account.bytes} min={MB} onChange={setBytes} value={bytes} /><AccountHint isAccount={followsSize} label={formatSize(account.bytes)} onReset={() => setBytes(account.bytes)} /></div>
          <div><CountField label={t("Nombre de fichiers")} max={limits.maxFilesPerTransfer} min={1} onChange={setFiles} value={files} /><AccountHint isAccount={followsFiles} label={account.files} onReset={() => setFiles(account.files)} /></div>
        </div>
        <p className="receive-form-note">{LIMITS_NOTE}</p>
      </fieldset>
      <fieldset className="receive-form-group">
        <legend>{own.side.legend}</legend>
        <div className="receive-form-toggles">{own.side.cards}</div>
      </fieldset>
      {emails.field}
      <fieldset className="receive-form-group">
        <legend>{t("Protection")}</legend>
        {encryption.field({ ...words.encryption, free: t("{Person} décide", { Person: words.Person }) })}
        {own.protectionNote && encryption.value !== "off" && <p className="receive-form-note">{own.protectionNote}</p>}
        {integrity.field(t("{Person} décide", { Person: words.Person }))}
      </fieldset>
      {error && <ControlNotice tone="danger" title={t("Création impossible")}>{error}</ControlNotice>}
      <footer><button className="ds-button secondary" onClick={props.onCancel} type="button">{t("Annuler")}</button><button className="ds-button primary" disabled={busy} type="submit"><Icon name="link" />{busy ? t("Création…") : t("Créer le lien")}</button></footer>
    </form>;
  };
  return { maxDays, rules, common, submit, render };
}

export function NewRequestForm(props: LinkFormProps<FileRequestItem> & { graceDays: number }) {
  const { graceDays } = props;
  const [message, setMessage] = useState("");
  const [maxSubmissions, setMaxSubmissions] = useState("");
  const [requireName, setRequireName] = useState(true);
  const [requireEmail, setRequireEmail] = useState(false);
  const form = useLinkForm(props, {
    title: t("Nouvelle demande de fichiers"),
    placeholder: t("Pièces du dossier Martin"), nameless: t("Donnez un nom à la demande : il s’affiche sur la page de dépôt."),
    person: t("l’expéditeur"), Person: t("L’expéditeur"), unit: t("dépôt"),
    validHint: graceDays ? tn(graceDays, "Les fichiers reçus restent {graceDays} jour de plus. || Les fichiers reçus restent {graceDays} jours de plus.", { graceDays }) : t("Les fichiers reçus sont supprimés à l’expiration."),
    encryption: {
      description: t("Seul votre compte peut ouvrir les fichiers reçus."),
      info: t("Les fichiers sont chiffrés dans le navigateur de l’expéditeur, pour la clé de votre compte. Le serveur ne peut pas les lire. Vous les ouvrez ici, déchiffrés dans votre navigateur."),
    },
  });
  const { rules } = form;
  const submit = () => form.submit(null, async () => {
    const created = await createFileRequest({
      ...form.common(),
      ...(message.trim() ? { message: message.trim() } : {}),
      followLimits: rules.follows,
      maxSubmissionBytes: rules.bytes,
      maxFilesPerSubmission: rules.files,
      maxSubmissions: maxSubmissions.trim() ? clampInt(maxSubmissions, 1, 1_000_000) : null,
      requireSubmitterName: requireName,
      // A reserved link already knows who sends.
      requireSubmitterEmail: requireEmail && !rules.restricted,
    });
    return { item: created.request, token: created.token, emailed: created.emailed };
  });
  return form.render({
    onSubmit: () => void submit(),
    count: <CountField hint={t("Vide : autant que nécessaire.")} label={t("Nombre de dépôts")} min={1} onChange={setMaxSubmissions} placeholder={t("Illimité")} value={maxSubmissions} />,
    message: <TextAreaField label={t("Message pour l’expéditeur (facultatif)")} maxLength={4000} onChange={(event) => setMessage(event.target.value)} rows={2} value={message} />,
    side: {
      legend: t("Ce que l’expéditeur doit indiquer"),
      cards: <>
        <OptionCard checked={requireName} description={requireName ? t("Oui : il l’indique avant d’envoyer.") : t("Non : il peut rester anonyme.")} icon="user" onToggle={() => setRequireName((value) => !value)} title={t("Son nom")} />
        {!rules.restricted && <OptionCard checked={requireEmail} description={requireEmail ? t("Oui : sans vérification de l’adresse.") : t("Non : le champ reste facultatif.")} icon="mail" onToggle={() => setRequireEmail((value) => !value)} title={t("Son e-mail")} />}
      </>,
    },
    protectionNote: t("Les fichiers chiffrés s’ouvrent avec votre mot de passe. Si un administrateur le réinitialise, l’ancien reste nécessaire pour les lire."),
  });
}

export function NewPassForm(props: LinkFormProps<GuestPassItem> & { unlimitedDownloads: boolean }) {
  const { limits } = props;
  const downloadCap = limits.maxDownloadsPerTransfer;
  // What the account allows, proposed first. No download cap and no right to unlimited: nothing to propose but a number.
  const accountDays = String(Math.max(1, limits.maxShareExpiryDays));
  const accountDownloads = props.unlimitedDownloads ? "" : downloadCap === null ? null : String(downloadCap);
  const [sends, setSends] = useState("1");
  const [shareDays, setShareDays] = useState(accountDays);
  const [downloads, setDownloads] = useState(accountDownloads ?? "10");
  const [chooseDays, setChooseDays] = useState(true);
  const [chooseDownloads, setChooseDownloads] = useState(true);
  const [message, setMessage] = useState(true);
  const [guestMail, setGuestMail] = useState(false);
  const [guestMailLimit, setGuestMailLimit] = useState("5");
  const [guestReceipt, setGuestReceipt] = useState(false);
  const form = useLinkForm(props, {
    title: t("Nouveau lien d’envoi invité"),
    placeholder: t("Envoi de Claire"), nameless: t("Donnez un nom au lien : il s’affiche sur la page d’envoi."),
    person: t("l’invité"), Person: t("L’invité"), unit: t("envoi"),
    validHint: t("Durée pendant laquelle le lien peut servir."),
    encryption: {
      description: t("La clé reste dans le navigateur de l’invité et dans le lien qu’il partage."),
      info: t("Les fichiers sont chiffrés dans le navigateur de l’invité avant leur envoi. Ni vous ni le serveur ne pouvez les lire."),
    },
  });
  const { rules } = form;
  const followsDays = Number(shareDays) >= form.maxDays;
  const followsDownloads = accountDownloads !== null && (accountDownloads === "" ? downloads.trim() === "" : Number(downloads) >= Number(accountDownloads));
  const followLimits: FollowedLimit[] = [...rules.follows, ...(followsDays ? ["EXPIRY" as const] : []), ...(followsDownloads ? ["DOWNLOADS" as const] : [])];
  const submit = () => form.submit(!downloads.trim() && !props.unlimitedDownloads ? t("Indiquez un nombre de téléchargements : votre profil n’autorise pas l’illimité.") : null, async () => {
    const created = await createGuestPass({
      ...form.common(),
      maxSends: clampInt(sends, 1, 1000),
      followLimits,
      maxUploadBytes: rules.bytes,
      maxFiles: rules.files,
      transferExpiryDays: clampInt(shareDays, 1, form.maxDays),
      transferMaxDownloads: downloads.trim() ? clampInt(downloads, 1, downloadCap ?? 1_000_000) : null,
      allowGuestExpiry: chooseDays,
      allowGuestDownloads: chooseDownloads,
      allowGuestMessage: message,
      guestEmailLimit: props.email.send && guestMail ? clampInt(guestMailLimit, 1, MAX_RECIPIENTS) : 0,
      allowGuestReceipt: props.email.send && rules.restricted && guestReceipt,
      allowRecipientEmail: false,
    });
    return { item: created.pass, token: created.token, emailed: created.emailed };
  });
  return form.render({
    onSubmit: () => void submit(),
    count: <CountField hint={t("Chaque envoi crée son propre partage.")} label={t("Nombre d’envois")} max={1000} min={1} onChange={setSends} value={sends} />,
    limits: <>
      <div><CountField label={chooseDays ? t("Durée maximale du partage") : t("Durée du partage")} max={form.maxDays} min={1} onChange={setShareDays} unit={t("jours")} value={shareDays} /><AccountHint isAccount={followsDays} label={t("{accountDays} jours", { accountDays })} onReset={() => setShareDays(accountDays)} /></div>
      <div><CountField label={chooseDownloads ? t("Téléchargements maximum") : t("Téléchargements")} max={downloadCap ?? undefined} min={1} onChange={setDownloads} placeholder={props.unlimitedDownloads ? t("Illimité") : ""} value={downloads} />{accountDownloads !== null && <AccountHint isAccount={followsDownloads} label={accountDownloads || t("l’illimité")} onReset={() => setDownloads(accountDownloads)} />}</div>
    </>,
    side: {
      legend: t("Ce que l’invité peut faire"),
      cards: <>
        <OptionCard checked={chooseDays} description={reduceText(chooseDays, Number(shareDays) || 1, (count) => tn(count, "{count} jour || {count} jours", { count }))} icon="clock" onToggle={() => setChooseDays((value) => !value)} title={t("Réduire la durée du partage")} />
        <OptionCard checked={chooseDownloads} description={downloads.trim() ? reduceText(chooseDownloads, Number(downloads) || 1, (count) => tn(count, "{count} téléchargement || {count} téléchargements", { count })) : chooseDownloads ? t("Oui : le nombre qu’il veut, ou illimité.") : t("Non : toujours illimité.")} icon="download" onToggle={() => setChooseDownloads((value) => !value)} title={t("Réduire les téléchargements")} />
        <OptionCard checked={message} description={message ? t("Oui : son destinataire le lit, jamais vous.") : t("Non : il n’y a pas de champ de message.")} icon="message" onToggle={() => setMessage((value) => !value)} title={t("Écrire un message")} />
        {props.email.send && <OptionCard checked={guestMail} description={guestMail ? t("Oui : l’application écrit à ses destinataires.") : t("Non : il transmet son lien lui-même.")} icon="mail" onToggle={() => setGuestMail((value) => !value)} title={t("Envoyer son lien par e-mail")} />}
        {props.email.send && guestMail && <CountField hint={t("Pour chacun de ses envois.")} label={t("Adresses au plus")} max={MAX_RECIPIENTS} min={1} onChange={setGuestMailLimit} value={guestMailLimit} />}
        {props.email.send && rules.restricted && <OptionCard checked={guestReceipt} description={guestReceipt ? t("Oui : il est prévenu quand ses fichiers sont téléchargés.") : t("Non : il ne sera pas prévenu.")} icon="check" onToggle={() => setGuestReceipt((value) => !value)} title={t("Demander un accusé de réception")} />}
        {props.email.send && !rules.restricted && <p className="receive-form-note">{t("L’accusé de réception demande un lien réservé à des adresses : activez « Réserver à ces adresses » plus bas.")}</p>}
      </>,
    },
  });
}
