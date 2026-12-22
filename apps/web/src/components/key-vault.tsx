/** The key that opens encrypted files: created and unlocked here, in the browser. The service never sees the phrase. */
import { t } from "../i18n";
import { useEffect, useState, type FormEvent } from "react";
import { FieldGroup, TextField } from "../control-fields";
import { generateAccountSecret } from "../password-tools";
import { changeSecretPhrase, createRecoveryKey, createSecretPhrase, friendlyApiError, loadVaultState, type PasswordPolicy, type PublicUser, type VaultState } from "../upload-api";
import { CopyButton } from "../design/copy-button";
import { Icon } from "./icon";

const MINIMUM = 12;
const explain = (error: unknown) => (error instanceof Error && error.message === "OWNER_VAULT_PASSWORD_INVALID" ? t("Ce secret n’ouvre pas vos fichiers. Vérifiez la saisie.") : friendlyApiError(error));

/** Shown once: it cannot be read again. */
export function RecoveryKey(props: { value: string; onDone(): void }) {
  return <div className="recovery-key" role="status">
    <b>{t("Votre clé de secours")}</b>
    <p>{t("Gardez-la hors de cet appareil. Elle seule rouvre vos fichiers chiffrés si vous oubliez votre secret. Elle ne sera plus affichée.")}</p>
    <code>{props.value}</code>
    <span><CopyButton label={t("Copier")} value={props.value} /><button className="ds-button primary" onClick={props.onDone} type="button">{t("Je l’ai notée")}</button></span>
  </div>;
}

function PhraseForm(props: { policy?: PasswordPolicy | undefined; current?: string | undefined; submitLabel: string; onSubmit(phrase: string, current: string): Promise<void> }) {
  const [current, setCurrent] = useState("");
  const [phrase, setPhrase] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const problem = phrase && phrase.length < MINIMUM ? t("Il faut au moins {MINIMUM} caractères : quatre ou cinq mots conviennent.", { MINIMUM }) : again && again !== phrase ? t("Les deux saisies sont différentes.") : "";
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError("");
    try { await props.onSubmit(phrase, current); } catch (caught) { setError(explain(caught)); } finally { setBusy(false); }
  };
  return <form className="phrase-form" onSubmit={(event) => void submit(event)}>
    {props.current && <TextField autoComplete="off" label={props.current} onChange={(event) => setCurrent(event.target.value)} required type="password" value={current} />}
    <TextField autoComplete="new-password" label={t("Phrase secrète")} onChange={(event) => setPhrase(event.target.value)} required type="password" value={phrase} />
    <TextField autoComplete="new-password" label={t("La même, une seconde fois")} onChange={(event) => setAgain(event.target.value)} required type="password" value={again} />
    {(error || problem) && <p className="new-password-problem" role="alert">{error || problem}</p>}
    <span>
      {props.policy && <button className="ds-button secondary" onClick={() => { const value = generateAccountSecret(props.policy!, "PASSPHRASE"); setPhrase(value); setAgain(value); }} type="button"><Icon name="refresh" />{t("Proposer une phrase")}</button>}
      <button className="ds-button primary" disabled={busy || !phrase || phrase !== again || Boolean(problem) || (Boolean(props.current) && !current)} type="submit">{busy ? t("Un instant…") : props.submitLabel}</button>
    </span>
  </form>;
}

/** After a first company sign-in: without this phrase, encrypted sending and receiving stay closed. */
export function VaultWelcome(props: { user: PublicUser; policy?: PasswordPolicy | undefined }) {
  const [needed, setNeeded] = useState(false);
  const [recovery, setRecovery] = useState("");
  const { passwordless, id } = props.user;
  useEffect(() => { if (passwordless && sessionStorage.getItem("s3aled-vault-later") !== id) void loadVaultState().then((state) => setNeeded(!state.exists)).catch(() => undefined); }, [id, passwordless]);
  if (!needed) return null;
  const later = () => { sessionStorage.setItem("s3aled-vault-later", id); setNeeded(false); };
  return <section aria-label={t("Votre phrase secrète")} className="vault-welcome paper">
    {recovery ? <RecoveryKey onDone={() => setNeeded(false)} value={recovery} /> : <>
      <header><span><b>{t("Choisissez une phrase secrète")}</b><small>{t("Elle ouvre vos fichiers chiffrés, sur vos appareils seulement. Votre entreprise et ce service ne la connaissent pas.")}</small></span>
        <button className="ds-button secondary" onClick={later} type="button">{t("Plus tard")}</button></header>
      <PhraseForm onSubmit={async (phrase) => setRecovery(await createSecretPhrase(phrase))} policy={props.policy} submitLabel={t("Enregistrer")} />
    </>}
  </section>;
}

/** Account page: phrase of a company account, and the recovery key of every account. */
export function VaultSettings(props: { user: PublicUser; policy?: PasswordPolicy | undefined; onToast(message: string): void }) {
  const [state, setState] = useState<VaultState | null>(null);
  const [recovery, setRecovery] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => void loadVaultState().then(setState).catch(() => undefined);
  useEffect(load, []);
  if (!state) return null;
  const secretName = props.user.passwordless ? t("phrase secrète") : t("mot de passe");
  const make = async () => {
    setBusy(true);
    try { setRecovery(await createRecoveryKey(secret)); setSecret(""); load(); } catch (caught) { props.onToast(explain(caught)); } finally { setBusy(false); }
  };
  return <>
    {props.user.passwordless && <FieldGroup title={t("Phrase secrète")} description={state.exists ? t("Elle ouvre vos fichiers chiffrés. Pour la changer, donnez l’actuelle ou votre clé de secours.") : t("Elle est nécessaire pour envoyer et recevoir des fichiers chiffrés. Ce service ne la connaît pas.")}>
      <div className="span-2"><PhraseForm
        current={state.exists ? t("Phrase actuelle, ou clé de secours") : undefined}
        key={String(state.exists)}
        onSubmit={async (phrase, current) => {
          if (state.exists) { await changeSecretPhrase(current, phrase); props.onToast(t("Phrase secrète changée.")); }
          else setRecovery(await createSecretPhrase(phrase));
          load();
        }}
        policy={props.policy}
        submitLabel={t("Enregistrer")}
      /></div>
    </FieldGroup>}
    {state.exists && <FieldGroup title={t("Clé de secours")} description={state.recovery ? t("Vous en avez une. En créer une nouvelle remplace l’ancienne.") : t("Elle rouvre vos fichiers chiffrés si vous oubliez votre {secretName}. Personne d’autre ne peut le faire.", { secretName })}>
      {recovery ? <div className="span-2"><RecoveryKey onDone={() => setRecovery("")} value={recovery} /></div> : <>
        <TextField autoComplete="current-password" label={t("Votre {secretName}", { secretName })} onChange={(event) => setSecret(event.target.value)} type="password" value={secret} />
        <div className="field-action"><button className="ds-button secondary" disabled={busy || !secret} onClick={() => void make()} type="button">{busy ? t("Un instant…") : state.recovery ? t("Remplacer la clé") : t("Créer la clé")}</button></div>
      </>}
    </FieldGroup>}
  </>;
}
