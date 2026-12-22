/**
 * @fileoverview Login Form Page Component.
 * 
 * Composant de connexion utilisateur avec support de l'authentification standard
 * et des comptes d'accès rapide pour l'environnement de développement.
 * 
 * @module @s3aled/web/components/login-page
 */

import { t } from "../i18n";
import { GooeyBrandMark } from "../design/gooey";
import { useState } from "react";
import { useI18n } from "../i18n";
import { SignInForm } from "./sign-in-form";
import { PublicFooter } from "../public-info";
import {
  friendlyApiError,
  loginAsDevelopmentUser,
  type DevelopmentAccess,
  type login,
} from "../upload-api";

export interface LoginPageProps {
  /** Nom de l'application affiché dans l'en-tête de marque. */
  appName: string;
  /** Informations sur les comptes de développement préconfigurés. */
  developmentAccess: DevelopmentAccess;
  /** Callback exécutée lors de la réussite de la connexion. */
  onSuccess(value: Awaited<ReturnType<typeof login>>): void;
}

/**
 * Composant de formulaire de connexion au service.
 */
export function LoginPage(props: LoginPageProps) {
  const { messages } = useI18n();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const devLogin = async (
    role: "SUPERADMIN" | "USER",
    account: { username: string; password: string },
  ) => {
    setLoading(true);
    setError("");
    try {
      props.onSuccess(await loginAsDevelopmentUser(account, role));
    } catch (reason) {
      setError(friendlyApiError(reason));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="login-page">
      <a
        className="brand login-brand"
        data-cursor="navigate"
        data-cursor-icon="↗"
        data-cursor-label={props.appName}
        href="/"
      >
        <GooeyBrandMark />
        <span>{props.appName}</span>
      </a>
      <section
        aria-labelledby="login-title"
        className="app-dialog login-card paper"
      >
        <SignInForm description={messages.upload.login.description} eyebrow={messages.upload.login.eyebrow} onDone={props.onSuccess} submitLabel={messages.common.signIn} title={messages.upload.login.title}>
        {props.developmentAccess.enabled &&
          props.developmentAccess.accounts && (
          <div className="dev-login">
            <span className="eyebrow mono">
              {messages.upload.login.development}
            </span>
            <p className="dev-login-warning" role="alert">
              <b>{t("Mode développement actif")}</b>
              <span>{props.developmentAccess.warning}</span>
            </p>
            <div className="dev-login-accounts">
              <button
                data-cursor="open"
                data-cursor-icon="↗"
                data-cursor-label={messages.upload.login.asSuperadmin}
                disabled={loading}
                onClick={() =>
                  void devLogin(
                    "SUPERADMIN",
                    props.developmentAccess.accounts!.superadmin,
                  )
                }
                type="button"
              >
                <b>{messages.upload.login.asSuperadmin}</b>
                <code>
                  <span>{props.developmentAccess.accounts.superadmin.username}</span>
                  <span>{props.developmentAccess.accounts.superadmin.password}</span>
                </code>
              </button>
              <button
                data-cursor="open"
                data-cursor-icon="↗"
                data-cursor-label={messages.upload.login.asUser}
                disabled={loading}
                onClick={() =>
                  void devLogin(
                    "USER",
                    props.developmentAccess.accounts!.user,
                  )
                }
                type="button"
              >
                <b>{messages.upload.login.asUser}</b>
                <code>
                  <span>{props.developmentAccess.accounts.user.username}</span>
                  <span>{props.developmentAccess.accounts.user.password}</span>
                </code>
              </button>
            </div>
            {error && <p className="dialog-error" role="alert">{error}</p>}
          </div>
        )}
        </SignInForm>
      </section>
      <PublicFooter />
    </main>
  );
}
