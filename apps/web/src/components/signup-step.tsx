import { rich, t } from "../i18n";
import { useEffect, useState, type FormEvent } from "react";
import { TextField } from "../control-fields";
import { completeSignup, evaluatePasswordPolicy, friendlyApiError, loadPublicConfig, login, requestSignup, type PasswordPolicy } from "../upload-api";

/** Creates an account: the address, then the code it received with a name and a password. */
export function SignupStep(props: { onDone(session: Awaited<ReturnType<typeof login>>): void | Promise<void>; onBack(): void }) {
  const [policy, setPolicy] = useState<PasswordPolicy>();
  const [step, setStep] = useState<"address" | "code" | "pending">("address");
  const [form, setForm] = useState({ email: "", code: "", displayName: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { void loadPublicConfig().then((config) => setPolicy(config.passwordPolicy)).catch(() => undefined); }, []);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => { setError(""); setForm({ ...form, [key]: event.target.value }); };
  const accepted = !policy || evaluatePasswordPolicy(policy, form.password).accepted;

  const run = (work: () => Promise<void>) => async (event?: FormEvent) => {
    event?.preventDefault();
    setBusy(true); setError("");
    try { await work(); } catch (reason) { setError(friendlyApiError(reason)); }
    finally { setBusy(false); }
  };
  const ask = run(async () => {
    const { outcome } = await requestSignup(form.email);
    if (outcome === "INVITE") setError(t("Les comptes de ce domaine sont créés par un administrateur. Demandez-lui le vôtre."));
    else if (outcome === "OIDC") setError(t("Ce domaine se connecte avec son entreprise : revenez à la connexion et saisissez votre adresse."));
    else if (outcome === "REFUSED") setError(t("Ce service n’accepte pas les adresses de ce domaine."));
    else setStep("code");
  });
  const finish = run(async () => {
    const result = await completeSignup({ ...form, code: form.code.trim() });
    if (result.outcome === "PENDING") setStep("pending");
    else await props.onDone(await login(form.email, form.password));
  });

  if (step === "pending") return <div className="signup-step">
    <p role="status">{t("Votre adresse est vérifiée. Un administrateur doit encore accepter votre demande : vous recevrez un e-mail.")}</p>
    <button className="login-switch" onClick={props.onBack} type="button">{t("Retour à la connexion")}</button>
  </div>;
  return <form className="signup-step new-password-step" onSubmit={(event) => void (step === "address" ? ask : finish)(event)}>
    {step === "address"
      ? <TextField autoComplete="email" autoFocus label={t("Votre adresse e-mail")} onChange={set("email")} required type="email" value={form.email} />
      : <>
        <p role="status">{rich(t("Un code est parti vers <0>{email}</0>. Il est valable 10 minutes.", { email: form.email }), [(text) => <b>{text}</b>])}</p>
        <TextField autoComplete="one-time-code" autoFocus inputMode="numeric" label={t("Code reçu")} maxLength={6} onChange={set("code")} required value={form.code} />
        <TextField autoComplete="name" label={t("Votre nom")} onChange={set("displayName")} required value={form.displayName} />
        <TextField autoComplete="new-password" label={t("Votre mot de passe")} onChange={set("password")} required type="password" value={form.password} />
      </>}
    {(error || (form.password && !accepted)) && <p className="new-password-problem" role="alert">{error || (policy?.mode === "CLASSIC"
      ? t("Il faut au moins {minimumLength} caractères et les types de caractères demandés.", { minimumLength: policy.minimumLength })
      : t("Trop simple. Une phrase de {passphraseMinimumWords} mots et {passphraseMinimumLength} caractères au moins convient.", { passphraseMinimumWords: policy?.passphraseMinimumWords, passphraseMinimumLength: policy?.passphraseMinimumLength }))}</p>}
    <button className="control-primary-action" disabled={busy || (step === "code" && (!accepted || !/^\d{6}$/u.test(form.code.trim())))} type="submit">{busy ? t("Un instant…") : step === "address" ? t("Recevoir un code") : t("Créer mon compte")}</button>
    {step === "code" && <button className="login-switch" disabled={busy} onClick={() => void ask()} type="button">{t("Renvoyer un code")}</button>}
    <button className="login-switch" onClick={props.onBack} type="button">{t("J’ai déjà un compte")}</button>
  </form>;
}
