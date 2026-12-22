import { t } from "../i18n";
import { useEffect, useState, type FormEvent } from "react";
import { TextField } from "../control-fields";
import { SecretGenerator } from "../password-tools";
import { ClientApiError } from "@s3aled/client-core";
import {
  changeSessionAccountPassword,
  evaluatePasswordPolicy,
  friendlyApiError,
  loadPublicConfig,
  login,
  type PasswordPolicy,
} from "../upload-api";

/** The account signed in, but the server refuses everything until its temporary password is replaced. */
export function mustChoosePassword(error: unknown): boolean {
  return error instanceof ClientApiError && error.code === "PASSWORD_CHANGE_REQUIRED";
}

/** Replaces the sign-in fields when an administrator set the password: choose a new one, then go on signed in. */
export function NewPasswordStep(props: {
  username: string;
  currentPassword: string;
  onDone(session: Awaited<ReturnType<typeof login>>): void | Promise<void>;
}) {
  const [policy, setPolicy] = useState<PasswordPolicy>();
  const [secret, setSecret] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void loadPublicConfig().then((config) => setPolicy(config.passwordPolicy)).catch(() => undefined);
  }, []);

  const problem = !secret
    ? null
    : policy && !evaluatePasswordPolicy(policy, secret).accepted
      ? policy.mode === "CLASSIC"
        ? t("Il faut au moins {minimumLength} caractères{Boolean}.", { minimumLength: policy.minimumLength, Boolean: [policy.requireUppercase && t("une majuscule"), policy.requireLowercase && t("une minuscule"), policy.requireNumber && t("un chiffre"), policy.requireSymbol && t("un symbole")].filter(Boolean).map((rule) => `, ${rule}`).join("") })
        : t("Trop simple. Une phrase de {passphraseMinimumWords} mots et {passphraseMinimumLength} caractères au moins convient.", { passphraseMinimumWords: policy.passphraseMinimumWords, passphraseMinimumLength: policy.passphraseMinimumLength })
      : policy?.forbidUsername && secret.toLocaleLowerCase("en-US").includes(props.username.trim().toLocaleLowerCase("en-US"))
        ? t("Le mot de passe ne doit pas contenir votre identifiant.")
      : secret === props.currentPassword
        ? t("Choisissez un mot de passe différent du provisoire.")
        : confirmation && confirmation !== secret
          ? t("Les deux saisies sont différentes.")
          : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await changeSessionAccountPassword(props.currentPassword, secret);
      // The change closes every session, this one included.
      await props.onDone(await login(props.username, secret));
    } catch (reason) {
      setError(friendlyApiError(reason));
      setBusy(false);
    }
  };

  return (
    <form className="new-password-step" onSubmit={(event) => void submit(event)}>
      <TextField autoComplete="new-password" autoFocus label={t("Nouveau mot de passe")} onChange={(event) => setSecret(event.target.value)} required type="password" value={secret} />
      <TextField autoComplete="new-password" label={t("Le même, une seconde fois")} onChange={(event) => setConfirmation(event.target.value)} required type="password" value={confirmation} />
      {policy && <SecretGenerator onGenerate={(value) => { setSecret(value); setConfirmation(value); }} policy={policy} username={props.username} />}
      {(error || problem) && <p className="new-password-problem" role="alert">{error || problem}</p>}
      <button className="control-primary-action" disabled={busy || !secret || secret !== confirmation || Boolean(problem)} type="submit">
        {busy ? t("Enregistrement…") : t("Enregistrer et continuer")}
      </button>
    </form>
  );
}
