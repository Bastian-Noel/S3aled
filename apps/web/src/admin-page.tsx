import { t } from "./i18n";
import { GooeyBrandMark } from "./design/gooey";
import { SignInForm } from "./components/sign-in-form";
import { useEffect, useState, type FormEvent } from "react";
import { inferStorageProvider } from "./pricing-presets";
import {
  bootstrapAndLogin,
  loadAdminData,
  loadHealth,
  loadRuntimeConfig,
  type AdminState,
  type AdminUser,
} from "./control-api";
import {
  ControlNotice,
  ControlScene,
  ControlShell,
  PageLoader,
  type ControlNavItem,
} from "./control-shell";
import { TextField } from "./control-fields";
import {
  evaluatePasswordPolicy,
  friendlyApiError,
  isUnauthenticated,
  loadSession,
  login,
  type PasswordPolicy,
} from "./upload-api";
import { useI18n } from "./i18n";
import { BackupsAdmin } from "./admin-backups";
import { SetupAssistant, SetupShell } from "./admin-setup";
import { SecretGenerator } from "./password-tools";
import { adminConfigSpecs } from "./admin-config-catalog";

import { AlertsAdmin } from "./admin-alerts";
import { ConfigFileAdmin, ServerValuesAdmin } from "./admin-config-file";
import { RelatedSettings } from "./admin-related";
import { refreshEnvironment, useEnvironment } from "./design/server-value";
import { announceAttention, readAlerts, type Attention } from "./oversee-api";
import { AdminOverview } from "./admin-overview";
import { StatisticsAdmin } from "./admin-statistics";
import { ServiceStatus } from "./admin-storage-form";
import { StorageAdmin } from "./admin-storages";
import { BrandingEditor } from "./admin-branding";
import { ConfigEditor, InterfaceAdmin } from "./admin-config-editor";
import { UsersAdmin } from "./admin-users";
import { LegalAdmin, PrivacyAdmin, ReportsAdmin } from "./admin-care";
import { loadPrivacyRequests, loadReports, type PrivacyRequestItem, type ReportItem } from "./care-api";
import { PublicFooter } from "./public-info";
import { LimitRequestsAdmin } from "./admin-limit-requests";
import { EmailAdmin } from "./admin-email";
import { Activity } from "./admin-activity";
import { ProfileTypesAdmin } from "./admin-profiles";
import { GlyphIcon, Icon } from "./components/icon";

/** Section named by the address. Backups used to have their own: old links open Exploitation, where they now live. */
const SECTIONS = new Set([...Object.keys(adminConfigSpecs), "overview", "statistics", "alerts", "requests", "reports", "activity", "users", "account-types", "storage", "storage-rules", "storage-limits", "smtp", "interface", "branding", "legal", "privacy"]);
const sectionFromHash = () => {
  const id = window.location.hash.slice(1).split("/")[0] ?? "";
  if (id === "backups") return "operations";
  // An address nobody knows would show an empty page.
  return SECTIONS.has(id) ? id : "overview";
};

export function AdminPage() {
  const { messages } = useI18n();
  const [runtime, setRuntime] = useState<Awaited<
    ReturnType<typeof loadRuntimeConfig>
  > | null>(null);
  const [health, setHealth] = useState<Awaited<
    ReturnType<typeof loadHealth>
  > | null>(null);
  const [state, setState] = useState<AdminState | null>(null);
  const [financial, setFinancial] = useState<import("./upload-api").FinancialPresentation | null>(null);
  const [loading, setLoading] = useState(true);
  const [guest, setGuest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [active, setActive] = useState(sectionFromHash);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [privacyRequests, setPrivacyRequests] = useState<PrivacyRequestItem[]>([]);
  const [attention, setAttention] = useState<Attention>({ unread: 0, sections: {} });
  const isSuperadmin = state?.user.role === "SUPERADMIN";
  const environment = useEnvironment();
  useEffect(() => {
    const heard = (event: Event) => setAttention((event as CustomEvent<Attention>).detail);
    const changed = (event: Event) => {
      const { settings, error: problem } = (event as CustomEvent<{ settings?: AdminState["settings"]; error?: string }>).detail;
      if (problem) setToast(problem);
      if (settings) setState((current) => current && { ...current, settings });
    };
    window.addEventListener("s3aled:attention", heard);
    window.addEventListener("s3aled:admin-settings", changed);
    return () => { window.removeEventListener("s3aled:attention", heard); window.removeEventListener("s3aled:admin-settings", changed); };
  }, []);
  useEffect(() => { if (isSuperadmin) void refreshEnvironment().catch((caught) => setToast(friendlyApiError(caught))); }, [isSuperadmin]);
  // Opening the page an alert leads to counts as having seen it.
  const waitingHere = attention.sections[active] ?? 0;
  useEffect(() => {
    if (isSuperadmin && waitingHere > 0) void readAlerts({ section: active }).then(announceAttention).catch(() => undefined);
  }, [isSuperadmin, active, waitingHere]);
  useEffect(() => {
    if (!isSuperadmin) return;
    void Promise.all([loadReports().then((value) => setReports(value.items)), loadPrivacyRequests().then((value) => setPrivacyRequests(value.items))]).catch((caught) => setToast(friendlyApiError(caught)));
  }, [isSuperadmin, active === "reports" || active === "privacy"]);

  const refresh = async () => {
    setLoading(true);
    try {
      const session = await loadSession();
      if (session.user.role === "USER") {
        setError(t("Ce compte n'a pas accès à l'administration."));
        setGuest(false);
        setState(null);
        return;
      }
      const data = await loadAdminData(session.config.capabilities.admin);
      setState({ user: session.user as unknown as AdminUser, config: session.config, ...data });
      setFinancial(session.financial ?? null);
      setGuest(false);
      setError(null);
    } catch (caught) {
      if (isUnauthenticated(caught)) setGuest(true);
      else setError(friendlyApiError(caught));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void Promise.all([
      loadRuntimeConfig().then(setRuntime),
      loadHealth().then(setHealth),
    ])
      .catch((caught) => setError(friendlyApiError(caught)))
      .finally(() => void refresh());
  }, []);

  useEffect(() => {
    const syncHash = () => setActive(sectionFromHash());
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const navigate = (id: string) => {
    history.replaceState(null, "", `#${id}`);
    setActive(sectionFromHash());
    // « operations/sauvegardes »: tells a page already open which of its tabs is wanted.
    if (id.includes("/")) window.dispatchEvent(new HashChangeEvent("hashchange"));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (runtime?.bootstrapRequired)
    return (
      <BootstrapPage
        appName={runtime.branding.appName}
        health={health}
        onReady={() =>
          void Promise.all([loadRuntimeConfig().then(setRuntime), refresh()])
        }
        passwordPolicy={runtime.passwordPolicy}
      />
    );

  if (loading && !state)
    return (
      <>
        <ControlScene />
        <PageLoader label={messages.admin.loading} />
      </>
    );

  if (guest || !state)
    return (
      <AdminLogin
        appName={runtime?.branding.appName ?? "S3aled"}
        error={error}
        onLogin={refresh}
      />
    );

  if (state.setupPending && state.settings)
    return (
      <>
        <SetupAssistant onDone={() => setState((current) => current && { ...current, setupPending: false })} onState={setState} onToast={setToast} state={state} />
        {toast && <div className="control-toast" role="status">{toast}</div>}
      </>
    );

  const canSettings =
    state.config.capabilities.admin?.manageSettings?.allowed ??
    state.user.role === "SUPERADMIN";
  const canUsers =
    state.config.capabilities.admin?.manageUsers?.allowed ??
    state.user.role === "SUPERADMIN";
  const navText = messages.admin.nav;

  const canAudit = state.config.capabilities.admin?.audit?.allowed ?? true;
  const pendingRequests = state.limitRequests.filter((item) => item.status === "PENDING").length;
  const failedMails = state.notifications.filter((item) => item.state === "FAILED").length;
  // Five groups of three to six, so the list stays balanced: a new page belongs inside one of these before it gets its own entry.
  const nav = [
    { group: t("Suivi"), id: "overview", label: navText.overview[0], description: navText.overview[1], shown: true },
    { group: t("Suivi"), id: "statistics", label: t("Statistiques"), description: t("L’usage dans le temps"), shown: isSuperadmin },
    { group: t("Suivi"), id: "alerts", label: t("Alertes"), description: t("Ce qui demande votre attention"), badge: attention.unread, shown: isSuperadmin },
    { group: t("Suivi"), id: "requests", label: navText.requests[0], description: navText.requests[1], badge: pendingRequests, shown: canUsers },
    { group: t("Suivi"), id: "reports", label: t("Signalements"), description: t("Liens signalés et blocage"), badge: reports.filter((item) => item.status === "OPEN").length, shown: canUsers },
    { group: t("Suivi"), id: "activity", label: t("Journal"), description: t("Qui a fait quoi, et quand"), badge: failedMails, shown: canAudit },
    { group: t("Personnes"), id: "users", label: navText.users[0], description: t("Créer, modifier, désactiver"), badge: state.users.length, shown: canUsers },
    { group: t("Personnes"), id: "account-types", label: t("Profils de comptes"), description: t("Limites et droits communs"), badge: state.accountTypes.length, shown: canUsers },
    { group: t("Personnes"), id: "security", label: t("Connexion et mots de passe"), description: t("Sessions, règles, phrases secrètes"), shown: canSettings },
    { group: t("Stockage"), id: "storage", label: t("Stockages"), description: t("Principal, secondaires, connexion"), shown: canSettings },
    { group: t("Stockage"), id: "storage-rules", label: t("Répartition"), description: t("Quel fichier va où"), shown: canSettings },
    { group: t("Stockage"), id: "storage-limits", label: t("Limites"), description: t("Place du service et de chacun"), shown: canSettings },
    { group: t("Stockage"), id: "retention", label: t("Nettoyage"), description: t("Durées de conservation"), shown: canSettings },
    { group: t("Service"), id: "credits", label: t("Tarification"), description: t("Prix, monnaie et jetons"), shown: canSettings },
    { group: t("Service"), id: "smtp", label: t("E-mails"), description: t("Serveur d’envoi et modèles"), shown: canSettings },
    { group: t("Service"), id: "operations", label: t("Exploitation"), description: t("Sauvegardes, configuration, fonctions"), shown: canSettings },
    { group: t("Service"), id: "pwa", label: t("Application installée"), description: t("Installation, icône, hors connexion"), shown: canSettings },
    { group: t("Public"), id: "branding", label: t("Identité"), description: t("Nom, thème, logo et favicon"), shown: canSettings },
    { group: t("Public"), id: "legal", label: t("Pages légales"), description: t("Mentions, confidentialité, contact"), shown: canSettings },
    { group: t("Public"), id: "privacy", label: t("Données personnelles"), description: t("Demandes et modèles de documents"), badge: privacyRequests.filter((item) => item.status === "OPEN").length, shown: canUsers },
  ].filter((item) => item.shown).map(({ shown: _shown, ...item }): ControlNavItem => ({ ...item, alert: item.id === "alerts" ? attention.unread > 0 : (attention.sections[item.id] ?? 0) > 0 }));
  // Values given back to the server, or taken from it, start the form again.
  const decided = environment?.locks.map((item) => `${item.lock}${item.own}`).join() ?? "";

  const config = adminConfigSpecs[active];

  return (
    <>
      <ControlShell
        active={active}
        appName={
          state.settings?.branding.appName ??
          runtime?.branding.appName ??
          "S3aled"
        }
        area="admin"
        config={state.config}
        financial={financial}
        introduction={messages.admin.introduction}
        groupHints={{ Suivi: t("Ce qui se passe sur le service."), Personnes: t("Qui entre, et avec quels droits."), Stockage: t("Où vont les fichiers, et combien de temps."), Service: t("Ce qui fait tourner l’application."), Public: t("Ce que voient vos visiteurs.") }}
        items={nav}
        onActive={navigate}
        title={messages.admin.title}
        user={state.user}
        status={state.storage?.configured ? undefined : <ServiceStatus storage={state.storage} />}
      >
        {active === "overview" && (
          <AdminOverview
            state={state}
            onNavigate={navigate}
            onToast={setToast}
          />
        )}
        {active === "statistics" && isSuperadmin && <StatisticsAdmin onNavigate={navigate} onToast={setToast} />}
        {(active === "storage" || active === "storage-rules" || active === "storage-limits") && (
          <StorageAdmin key={active} state={state} onState={setState} onToast={setToast} view={active === "storage" ? "list" : active === "storage-rules" ? "rules" : "limits"} />
        )}
        {active === "users" && (
          <UsersAdmin state={state} onState={setState} onToast={setToast} />
        )}
        {active === "account-types" && (
          <ProfileTypesAdmin
            state={state}
            onState={setState}
            onToast={setToast}
          />
        )}
        {active === "alerts" && isSuperadmin && <AlertsAdmin onNavigate={navigate} onToast={setToast} />}
        {active === "requests" && (
          <LimitRequestsAdmin
            financial={financial}
            state={state}
            onState={setState}
            onToast={setToast}
          />
        )}
        {active === "activity" && <Activity state={state} />}
        {active === "legal" && state.settings && <LegalAdmin onToast={setToast} />}
        {active === "reports" && <ReportsAdmin items={reports} onItems={setReports} onToast={setToast} />}
        {active === "privacy" && <PrivacyAdmin items={privacyRequests} onItems={setPrivacyRequests} onToast={setToast} />}
        {active === "smtp" && state.settings && (
          <EmailAdmin key={decided} state={state} onState={setState} onToast={setToast} />
        )}
        {active === "interface" && state.settings && (
          <InterfaceAdmin
            settings={state.settings}
            onSettings={(settings) => setState({ ...state, settings })}
            onToast={setToast}
          />
        )}
        {active === "branding" && state.settings && (
          <BrandingEditor
            key={`${state.settings.updatedAt}${decided}`}
            settings={state.settings}
            onSettings={(settings) => setState({ ...state, settings })}
            onToast={setToast}
          />
        )}
        {config &&
          !["branding", "smtp", "interface"].includes(active) &&
          state.settings && (
            <ConfigEditor
              key={`${active}:${state.settings.updatedAt}${decided}`}
              page={active}
              {...(active === "operations" ? { mainTabLabel: t("Maintenance"), extraTabs: [
                { id: "sauvegardes", label: t("Sauvegardes"), description: t("Une copie chiffrée de la base chaque jour, les 7 derniers jours conservés."), content: <BackupsAdmin onToast={setToast} /> },
                ...(isSuperadmin ? [
                  { id: "configuration", label: t("Configuration"), after: true, content: <ConfigFileAdmin onReload={refresh} onToast={setToast} /> },
                  { id: "serveur", label: t("Valeurs du serveur"), after: true, content: <ServerValuesAdmin onToast={setToast} /> },
                ] : []),
                { id: "fonctions", label: t("Fonctions"), description: t("Coupez une fonction pour tout le monde, sans fermer le service. Pour certains comptes seulement, passez par leur profil."), after: true, holds: (field) => field.startsWith("featureFlags."), content: (
                  <ConfigEditor embedded onSettings={(settings) => setState({ ...state, settings })} onToast={setToast} page="features" settings={state.settings} spec={adminConfigSpecs.features!} />
                ) },
                { id: "limites", label: t("Limites techniques"), after: true, holds: (field) => adminConfigSpecs.limits!.groups.some((group) => group.fields.some((item) => field.endsWith(`.${item.path}`))), content: (
                  <ConfigEditor embedded onSettings={(settings) => setState({ ...state, settings })} onToast={setToast} page="limits" settings={state.settings} spec={adminConfigSpecs.limits!} />
                ) },
              ] } : {})}
              settings={state.settings}
              spec={config}
              storageProvider={inferStorageProvider(state.storage)}
              onSettings={(settings) => setState({ ...state, settings })}
              onToast={setToast}
            />
          )}
        <RelatedSettings onNavigate={navigate} page={active} reachable={new Set(nav.map((item) => item.id))} />
      </ControlShell>
      {toast && (
        <div className="control-toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}

/** The installer opens « /admin#code=… » : nothing to copy by hand. */
const CODE_FROM_LINK = new URLSearchParams(location.hash.slice(1)).get("code") ?? "";

function BootstrapPage(props: {
  appName: string;
  health: Awaited<ReturnType<typeof loadHealth>> | null;
  passwordPolicy: PasswordPolicy;
  onReady(): void;
}) {
  const [installCode, setInstallCode] = useState(CODE_FROM_LINK);
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("admin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const passwordState = evaluatePasswordPolicy(props.passwordPolicy, password);
  const valid =
    installCode.trim() &&
    displayName.trim() &&
    username.trim().length >= 3 &&
    password === confirm &&
    passwordState.accepted;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await bootstrapAndLogin({
        installCode,
        displayName,
        username,
        ...(email ? { email } : {}),
        password,
      });
      props.onReady();
    } catch (caught) {
      setError(friendlyApiError(caught));
    } finally {
      setBusy(false);
    }
  };

  const policyHint =
    props.passwordPolicy.mode === "CLASSIC"
      ? t("Mot de passe classique : {minimumLength} caractères minimum.", { minimumLength: props.passwordPolicy.minimumLength })
      : props.passwordPolicy.mode === "PASSPHRASE"
        ? t("Phrase secrète : {passphraseMinimumWords} mots et {passphraseMinimumLength} caractères minimum.", { passphraseMinimumWords: props.passwordPolicy.passphraseMinimumWords, passphraseMinimumLength: props.passwordPolicy.passphraseMinimumLength })
        : t("Mot de passe classique ou phrase d’au moins {passphraseMinimumWords} mots.", { passphraseMinimumWords: props.passwordPolicy.passphraseMinimumWords });

  return (
    <SetupShell appName={props.appName} step="account">
        <div className="setup-layout">
          <section className="setup-intro">
            <h1>{t("Créer le compte qui contrôle tout.")}</h1>
            <p>
              {t("Ce premier compte devient l’unique superadministrateur initial. Viennent ensuite le stockage, le nom, la devise, les e-mails et les limites.")}
            </p>
            <div className="setup-checks">
              <span className="ok">
                <i><Icon name="check" /></i>
                <b>{t("API v2 prête")}</b>
              </span>
              <span
                className={props.health?.storageConfigured ? "ok" : "warning"}
              >
                <i><GlyphIcon glyph={props.health?.storageConfigured ? "✓" : "!"} /></i>
                <b>
                  {props.health?.storageConfigured
                    ? t("Stockage S3/R2 configuré")
                    : t("Stockage S3/R2 à configurer à l’étape suivante")}
                </b>
              </span>
              <span className="ok">
                <i><Icon name="check" /></i>
                <b>{t("Chiffrement local disponible")}</b>
              </span>
            </div>
          </section>
          <form
            className="setup-form paper"
            onSubmit={(event) => void submit(event)}
          >
            <h2>{t("Superadministrateur")}</h2>
            <p>{t("Aucune adresse e-mail n’est imposée pour se connecter.")}</p>
            {error && (
              <ControlNotice tone="danger" title={t("Création impossible")}>
                {error}
              </ControlNotice>
            )}
            <TextField
              autoComplete="off"
              hint={t("Affiché dans la console du serveur à son démarrage. Il ne sert qu’une fois.")}
              label={t("Code d’installation")}
              onChange={(event) => setInstallCode(event.target.value)}
              placeholder="XXXX-XXXX-XXXX"
              required
              value={installCode}
            />
            <TextField
              label={t("Nom affiché")}
              onChange={(event) => setDisplayName(event.target.value)}
              required
              value={displayName}
            />
            <TextField
              autoComplete="username"
              label={t("Identifiant")}
              onChange={(event) => setUsername(event.target.value)}
              required
              value={username}
            />
            <TextField
              hint={t("Facultative, pour les notifications après activation SMTP.")}
              label={t("Adresse e-mail")}
              onChange={(event) => setEmail(event.target.value)}
              type="email"
              value={email}
            />
            <TextField
              autoComplete="new-password"
              hint={policyHint}
              label={t("Secret du compte")}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
            <TextField
              autoComplete="new-password"
              label={t("Confirmer le secret")}
              onChange={(event) => setConfirm(event.target.value)}
              required
              type="password"
              value={confirm}
            />
            <SecretGenerator
              onGenerate={(secret) => {
                setPassword(secret);
                setConfirm(secret);
              }}
              policy={props.passwordPolicy}
              username={username}
            />
            <button
              className="control-primary-action"
              disabled={!valid || busy}
              type="submit"
            >
              {busy ? t("Création…") : t("Créer et continuer")}
            </button>
          </form>
        </div>
    </SetupShell>
  );
}

function AdminLogin(props: {
  appName: string;
  error: string | null;
  onLogin(): Promise<void>;
}) {
  const { messages } = useI18n();
  return (
    <>
      <ControlScene />
      <main className="access-page">
        <a className="brand" href="/">
          <GooeyBrandMark />
          <span>{props.appName}</span>
        </a>
        <section className="access-panel paper">
          <SignInForm description={messages.admin.login.description} error={props.error} eyebrow={messages.admin.login.eyebrow} onDone={() => props.onLogin()} submitLabel={messages.admin.login.open} title={messages.admin.login.title} />
          <a href="/">{messages.common.backToUpload}</a>
        </section>
        <PublicFooter />
      </main>
    </>
  );
}
