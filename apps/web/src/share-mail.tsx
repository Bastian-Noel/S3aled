/**
 * Message, e-mail and receipt of a share: three independent choices, the same for an account and for a guest.
 * Before the send they are settings; after it, the same e-mail and receipt stay available beside the link.
 */
import { rich, t, tn } from "./i18n";
import { useState } from "react";
import { Icon, type IconName } from "./components/icon";
import { TextAreaField, TextField } from "./control-fields";
import { AddressesField, splitAddresses } from "./design/chips-field";
import { SettingToggleCard } from "./design/components";
import { friendlyApiError, transport } from "./upload-api";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
export const MAX_RECIPIENTS = 20;

/** Addresses typed in a free field, and what is wrong with them. */
export function readAddresses(text: string, limit = MAX_RECIPIENTS) {
  const addresses = splitAddresses(text);
  const wrong = addresses.filter((item) => !EMAIL.test(item));
  const problem = addresses.length === 0 ? t("Indiquez au moins une adresse e-mail.")
    : wrong.length ? t("Adresse à corriger : {wrong}.", { wrong: wrong.join(", ") })
      : addresses.length > limit ? tn(limit, "{limit} adresse au plus. || {limit} adresses au plus.", { limit }) : null;
  return { addresses, problem };
}

export interface Delivery { message: string; send: boolean; addresses: string; subject: string; receipt: boolean }
export const EMPTY_DELIVERY: Delivery = { message: "", send: false, addresses: "", subject: "", receipt: false };
export const deliveryProblem = (delivery: Delivery, limit: number) => (delivery.send && limit > 0 ? readAddresses(delivery.addresses, limit).problem : null);

/** Acts on a share already created: as its owner, or as the guest who holds the proof received with it. */
export function shareMailer(share: { transferId: string; token: string; mailToken?: string | undefined }) {
  const base = `${share.mailToken ? "/v2/public" : "/v2"}/transfers/${encodeURIComponent(share.transferId)}`;
  const headers: Record<string, string> = share.mailToken ? { "x-mail-token": share.mailToken } : {};
  return {
    send: (emails: string[], subject: string) =>
      transport.request<{ sent: number }>(`${base}/email`, { method: "POST", headers, body: { token: share.token, emails, ...(subject.trim() ? { subject: subject.trim() } : {}) } }),
    setReceipt: (enabled: boolean) => transport.request<{ receipt: boolean }>(`${base}/receipt`, { method: "PUT", headers, body: { enabled } }),
  };
}
export type ShareMailer = ReturnType<typeof shareMailer>;

const CardIcon = ({ name }: { name: IconName }) => <span aria-hidden="true" className="state-icon feature-icon"><Icon name={name} /></span>;

function MailFields(props: { addresses: string; subject: string; limit: number; onAddresses(value: string): void; onSubject(value: string): void }) {
  return <div className="share-mail-fields">
    <AddressesField hint={tn(props.limit, "En copie cachée : personne ne voit les autres. {limit} adresse au plus. || En copie cachée : personne ne voit les autres. {limit} adresses au plus.", { limit: props.limit })} max={props.limit} onChange={(values) => props.onAddresses(values.join(", "))} values={splitAddresses(props.addresses)} />
    <TextField label={t("Objet (facultatif)")} maxLength={160} onChange={(event) => props.onSubject(event.target.value)} placeholder={t("Vous avez reçu des fichiers")} value={props.subject} />
  </div>;
}

export function DeliverySettings(props: {
  value: Delivery;
  onChange(value: Delivery): void;
  canMessage: boolean;
  /** Addresses allowed (0: the service or the account cannot e-mail, and the switch is not shown). */
  emailLimit: number;
  /** Where the receipt goes; null hides the switch. */
  receiptEmail: string | null;
  /** The account could ask for a receipt if it had an address. */
  receiptNeedsEmail?: boolean;
  invalid: boolean;
}) {
  const { value } = props;
  const set = (patch: Partial<Delivery>) => props.onChange({ ...value, ...patch });
  if (!props.canMessage && !props.emailLimit && !props.receiptEmail) return null;
  const problem = props.invalid ? deliveryProblem(value, props.emailLimit) : null;
  return <article className="settings-card delivery-settings reveal is-visible" id="delivery">
      <div className="card-intro"><div><h3>{t("Destinataire")}</h3><p>{t("Ce qu’il lit, comment il reçoit le lien, et si vous êtes prévenu.")}</p></div></div>
      <div className="settings-content">
        {props.canMessage && <TextAreaField hint={value.send && props.emailLimit ? t("Affiché sur la page de téléchargement et repris dans l’e-mail.") : t("Affiché sur la page de téléchargement.")} label={t("Message (facultatif)")} maxLength={4000} onChange={(event) => set({ message: event.target.value })} rows={2} value={value.message} />}
        {props.emailLimit > 0 && <SettingToggleCard checked={value.send} description={t("L’application envoie le lien, vous n’avez rien à transmettre")} icon={<CardIcon name="mail" />} offLabel={t("Non")} onLabel={t("Oui")} onToggle={() => set({ send: !value.send })} title={t("Envoyer le lien par e-mail")} />}
        {props.emailLimit > 0 && value.send && <MailFields addresses={value.addresses} limit={props.emailLimit} onAddresses={(addresses) => set({ addresses })} onSubject={(subject) => set({ subject })} subject={value.subject} />}
        {problem && <p className="share-mail-error" role="alert">{problem}</p>}
        {props.receiptEmail && <SettingToggleCard checked={value.receipt} description={t("Un e-mail à {receiptEmail} quand les fichiers sont téléchargés, même si vous copiez le lien", { receiptEmail: props.receiptEmail })} icon={<CardIcon name="check" />} offLabel={t("Non")} onLabel={t("Oui")} onToggle={() => set({ receipt: !value.receipt })} title={t("Accusé de réception")} />}
        {!props.receiptEmail && props.receiptNeedsEmail && <p className="share-mail-note">{rich(t("Pour recevoir un accusé de réception, <0>ajoutez une adresse e-mail à votre compte</0>."), [(text) => <a href="/compte">{text}</a>])}</p>}
      </div>
    </article>;
}

export interface ShareMailState {
  mailer: ShareMailer;
  emailLimit: number;
  receiptEmail: string | null;
  receipt: boolean;
  encrypted: boolean;
  /** What happened to the e-mail asked for before the send. */
  sent?: number;
  error?: string;
  onReceipt?(enabled: boolean): void;
}

/** Beside "Copier le lien": e-mail it now or again, and switch the receipt on or off, separately. */
export function ShareMailPanel(props: ShareMailState) {
  const [open, setOpen] = useState(Boolean(props.error));
  const [addresses, setAddresses] = useState("");
  const [subject, setSubject] = useState("");
  const [receipt, setReceipt] = useState(props.receipt);
  const [sent, setSent] = useState(props.sent ?? 0);
  const [error, setError] = useState(props.error ?? "");
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await work(); } catch (caught) { setError(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  const send = () => {
    const read = readAddresses(addresses, props.emailLimit);
    if (read.problem) { setError(read.problem); return; }
    void run(async () => { const result = await props.mailer.send(read.addresses, subject); setSent((count) => count + result.sent); setAddresses(""); setOpen(false); });
  };
  if (!props.emailLimit && !props.receiptEmail) return null;
  return <div className="share-mail">
    <div className="share-mail-actions">
      {props.emailLimit > 0 && <button aria-expanded={open} className="ds-button secondary" onClick={() => setOpen((value) => !value)} type="button"><Icon name="mail" />{t("Envoyer par e-mail")}</button>}
      {props.receiptEmail && <button aria-checked={receipt} className="ds-button secondary share-receipt" disabled={busy} onClick={() => void run(async () => { const next = (await props.mailer.setReceipt(!receipt)).receipt; setReceipt(next); props.onReceipt?.(next); })} role="switch" type="button"><Icon name={receipt ? "check" : "close"} />{receipt ? t("Accusé de réception : oui") : t("Accusé de réception : non")}</button>}
    </div>
    {open && <form className="share-mail-form" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <MailFields addresses={addresses} limit={props.emailLimit} onAddresses={setAddresses} onSubject={setSubject} subject={subject} />
      <button className="ds-button primary" disabled={busy} type="submit">{busy ? t("Envoi…") : t("Envoyer")}</button>
    </form>}
    {sent > 0 && <p className="share-mail-note" role="status">{tn(sent, "Lien envoyé à {sent} adresse. || Lien envoyé à {sent} adresses.", { sent })}</p>}
    {props.encrypted && (open || sent > 0) && <p className="share-mail-note"><Icon name="lock" />{t("La clé n’est pas dans l’e-mail, pour que le serveur ne la voie jamais : transmettez-la à part.")}</p>}
    {error && <p className="share-mail-error" role="alert">{error}</p>}
  </div>;
}
