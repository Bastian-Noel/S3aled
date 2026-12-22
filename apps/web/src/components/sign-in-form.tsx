/** The one sign-in of the service: password, company sign-in, second step, first password and new account. */
import { t } from "../i18n";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ClientApiError } from "@s3aled/client-core";
import { useI18n } from "../i18n";
import { TextField } from "../control-fields";
import { Icon } from "./icon";
import { SignupStep } from "./signup-step";
import { mustChoosePassword, NewPasswordStep } from "./new-password-step";
import { friendlyApiError, linkCompanyAccount, loadPublicConfig, login, signInOptions, startCompanySignIn, takeCompanyResult, type CompanyButton, type SignInOptions } from "../upload-api";

type Session = Awaited<ReturnType<typeof login>>;
type Step = "password" | "code" | "link" | "choose" | "create";
const codeOf = (error: unknown) => (error instanceof ClientApiError ? error.code : "");

export function SignInForm(props: { eyebrow: string; title: string; description: string; submitLabel: string; error?: string | null; onDone(session: Session): void | Promise<void>; children?: ReactNode }) {
  const { messages } = useI18n();
  // What the identity provider's trip ended with, read once from the address.
  const [returned] = useState(takeCompanyResult);
  const [step, setStep] = useState<Step>(returned === "LINK" ? "link" : "password");
  const [form, setForm] = useState({ username: "", password: "", code: "" });
  const [error, setError] = useState(props.error ?? (returned && !["LINK", "PENDING", "OK"].includes(returned) ? friendlyApiError(new ClientApiError(returned, 403, returned)) : ""));
  const [busy, setBusy] = useState(false);
  const [companies, setCompanies] = useState<CompanyButton[]>([]);
  const [signupOpen, setSignupOpen] = useState(false);
  const [rule, setRule] = useState<SignInOptions | null>(null);
  const linking = useRef(returned === "LINK");
  useEffect(() => { void loadPublicConfig().then((config) => { setCompanies(config.sso ?? []); setSignupOpen(config.signupOpen); }).catch(() => undefined); }, []);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => { setError(""); if (key === "username") setRule(null); setForm({ ...form, [key]: event.target.value }); };
  const required = rule?.signIn === "OIDC_REQUIRED";
  const company = companies.find((item) => item.id === rule?.connectorId);

  /** The address is enough to know how its domain signs in: no need to try a password first. */
  const readRule = async () => {
    if (!companies.length || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(form.username.trim())) return;
    setRule(await signInOptions(form.username.trim()).catch(() => null));
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (required && company) { startCompanySignIn(company.id); return; }
    setBusy(true); setError("");
    const code = form.code.trim();
    try {
      await props.onDone(linking.current ? await linkCompanyAccount(form.password, code) : await login(form.username, form.password, code));
    } catch (reason) {
      const failure = codeOf(reason);
      if (mustChoosePassword(reason)) setStep("choose");
      else if (failure === "TWO_FACTOR_REQUIRED") setStep("code");
      else if (failure === "OIDC_REQUIRED") {
        const { connectorId } = ((reason as ClientApiError).details ?? {}) as { connectorId?: string };
        setRule({ signIn: "OIDC_REQUIRED", ...(connectorId ? { connectorId } : {}) });
      } else {
        setError(friendlyApiError(reason));
        if (failure === "OIDC_FLOW_EXPIRED") { linking.current = false; setStep("password"); }
      }
    } finally { setBusy(false); }
  };
  const heading: Record<Step, [string, string]> = {
    password: [props.title, props.description],
    code: [t("Votre code"), t("Ouvrez votre application d’authentification, ou utilisez un code de secours.")],
    link: [t("Relier votre compte"), t("Un compte existe déjà avec cette adresse. Son mot de passe, une seule fois, le relie à la connexion de votre entreprise.")],
    choose: [t("Votre mot de passe"), t("Celui-ci était provisoire. Choisissez le vôtre pour continuer.")],
    create: [t("Créer un compte"), t("Un code envoyé à votre adresse prouve qu’elle est à vous.")],
  };
  return <>
    <span className="eyebrow mono">{props.eyebrow}</span>
    <h1 id="login-title">{heading[step][0]}</h1>
    <p>{heading[step][1]}</p>
    {step === "create" ? <SignupStep onBack={() => setStep("password")} onDone={props.onDone} />
      : step === "choose" ? <NewPasswordStep currentPassword={form.password} onDone={props.onDone} username={form.username} />
      : <form className="sign-in-form" onSubmit={(event) => void submit(event)}>
        {returned === "PENDING" && step === "password" && <p className="sign-in-note" role="status">{t("Votre demande est enregistrée. Un administrateur doit l’accepter : vous recevrez un e-mail.")}</p>}
        {step === "password" && <TextField autoComplete="username" autoFocus label={messages.common.username} onBlur={() => void readRule()} onChange={set("username")} required value={form.username} />}
        {step !== "code" && !required && <TextField autoComplete="current-password" autoFocus={step === "link"} label={messages.common.password} onChange={set("password")} required type="password" value={form.password} />}
        {step === "code" && <TextField autoComplete="one-time-code" autoFocus label={t("Code à 6 chiffres, ou code de secours")} onChange={set("code")} required value={form.code} />}
        {required && <p className="sign-in-note" role="status">{company ? t("Cette adresse se connecte avec {label}.", { label: company.label }) : t("Cette adresse se connecte avec la connexion de votre entreprise.")}</p>}
        {error && <p className="dialog-error" role="alert">{error}</p>}
        {(!required || company) && <button className="control-primary-action" disabled={busy} type="submit">{busy ? messages.common.signingIn : required ? t("Continuer avec {label}", { label: company!.label }) : step === "password" ? props.submitLabel : t("Continuer")}</button>}
        {step === "password" && !required && companies.length > 0 && <div className="sign-in-companies">
          <span>{t("ou")}</span>
          {companies.map((item) => <button className="ds-button secondary" key={item.id} onClick={() => startCompanySignIn(item.id)} type="button"><Icon name="shield-check" />{t("Continuer avec {label}", { label: item.label })}</button>)}
        </div>}
        {step === "password" && signupOpen && !required && <button className="login-switch" onClick={() => setStep("create")} type="button">{t("Créer un compte")}</button>}
        {(step === "code" || step === "link") && <button className="login-switch" onClick={() => { linking.current = false; setError(""); setForm({ username: "", password: "", code: "" }); setStep("password"); }} type="button">{t("Retour à la connexion")}</button>}
      </form>}
    {step === "password" && props.children}
  </>;
}
