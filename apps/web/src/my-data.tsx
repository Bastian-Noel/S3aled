/** Rights of an account over its own data: a copy at once, and the deletion of the account by the administration. */
import { intlLocale, rich, t } from "./i18n";
import { useEffect, useState } from "react";
import { FieldGroup, TextAreaField } from "./control-fields";
import { formatDate } from "./control-shell";
import { Icon } from "./components/icon";
import { PublicFooter } from "./public-info";
import { ConfirmButton } from "./design/components";
import { friendlyApiError } from "./upload-api";
import { answerTime, askAccountDeletion, cancelMyPrivacyRequest, downloadMyData, loadMyPrivacyRequests, type MyPrivacyRequest } from "./care-api";

const STATE = { OPEN: t("En attente"), DONE: t("Acceptée"), REFUSED: t("Refusée"), CANCELLED: t("Annulée") } as const;

export function MyData({ onToast }: { onToast(message: string): void }) {
  const [items, setItems] = useState<MyPrivacyRequest[]>([]);
  const [days, setDays] = useState(30);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { void loadMyPrivacyRequests().then((result) => { setItems(result.items); setDays(result.answerDays); }).catch((caught) => onToast(friendlyApiError(caught))); }, []);
  const run = async (work: () => Promise<{ items: MyPrivacyRequest[] } | void>, done: string) => {
    setBusy(true);
    try { const result = await work(); if (result) setItems(result.items); onToast(done); } catch (caught) { onToast(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  const open = items.find((item) => item.status === "OPEN");
  const past = items.filter((item) => item.status !== "OPEN");
  return <div className="control-section">
    <FieldGroup columns={1} description={t("Profil, appareils, partages, demandes, e-mails et activité, dans un fichier lisible par une machine. Vos fichiers n’y sont pas : téléchargez-les depuis vos partages.")} title={t("Une copie de vos données")}>
      <button className="ds-button secondary my-data-action" disabled={busy} onClick={() => void run(downloadMyData, t("Copie téléchargée."))} type="button"><Icon name="download" />{t("Télécharger mes données")}</button>
    </FieldGroup>
    <FieldGroup columns={1} description={t("Votre compte, vos fichiers et tous vos liens sont supprimés pour de bon. Un administrateur s’en occupe, en {days} au plus.", { days: answerTime(days) })} title={t("Supprimer mon compte")}>
      {open ? <div className="my-data-request" role="status">
        <p>{rich(t("<0>Demande envoyée le {createdAt}.</0> Réponse au plus tard le {value}.", { createdAt: formatDate(open.createdAt), value: new Intl.DateTimeFormat(intlLocale(), { dateStyle: "long" }).format(new Date(open.dueAt)) }), [(text) => <b>{text}</b>])}</p>
        <button className="ds-button secondary" disabled={busy} onClick={() => void run(() => cancelMyPrivacyRequest(open.id), t("Demande annulée. Votre compte reste ouvert."))} type="button">{t("Annuler la demande")}</button>
      </div> : <>
        <TextAreaField label={t("Message à l’administrateur (facultatif)")} maxLength={4000} onChange={(event) => setMessage(event.target.value)} rows={2} value={message} />
        <span className="my-data-action"><ConfirmButton confirmLabel={t("Confirmer la demande")} disabled={busy} icon="trash" label={t("Demander la suppression")} onConfirm={() => void run(() => askAccountDeletion(message), t("Demande envoyée."))} variant="danger" /></span>
      </>}
      {past.length > 0 && <ul className="privacy-found">{past.map((item) => <li key={item.id}><b>{STATE[item.status]}{item.reply ? ` : ${item.reply}` : ""}</b><small>{formatDate(item.closedAt ?? item.createdAt)}</small></li>)}</ul>}
    </FieldGroup>
    <PublicFooter />
  </div>;
}
