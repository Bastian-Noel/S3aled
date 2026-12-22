/**
 * @fileoverview User Account Settings & Profile Management View (React).
 * 
 * Ce composant gère l'espace personnel de l'utilisateur ("Mon Compte") :
 * - Profil et préférences utilisateur (langue, thème, notifications).
 * - Sécurité du compte (changement de mot de passe, trousseau de clés, sessions actives).
 * - Solde de crédits, historique du livre journal et demandes d'augmentation de limites.
 * - Automatisations associées au profil utilisateur.
 * 
 * @module @s3aled/web/account-page
 */

import { currentLanguage, intlLocale, listOf, rich, setLanguage, t, tn } from "./i18n";
import { GooeyBrandMark } from "./design/gooey";
import { VaultSettings } from "./components/key-vault";
import { TwoFactorSettings } from "./components/two-factor";
import { SignInForm } from "./components/sign-in-form";
import { PublicFooter } from "./public-info";
import { MyData } from "./my-data";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  PARAMETER_GROUPS,
  USER_PARAMETER_CATALOG,
  type CreditAutomationV2,
  type ProfileAutomationRuleV2,
  isLanguage,
  type UserPreferencesV2,
} from "@s3aled/contracts";
import {
  cancelLimitRequest,
  changeMyPassword,
  createLimitRequest,
  loadAccountData,
  loadRuntimeConfig,
  revokeMySession,
  updateMyPreferences,
  updateMyProfile,
  type AccountTransferSummary,
  type LedgerItem,
  type LimitRequestItem,
  type SessionItem,
} from "./control-api";
import {
  ControlNotice,
  ControlScene,
  ControlShell,
  PageLoader,
  SaveBar,
  formatDate,
  type ControlNavItem,
} from "./control-shell";
import { LedgerList } from "./ledger-list";
import {
  FieldGroup,
  InfoTip,
  Metric,
  SectionTitle,
  SelectField,
  SizeField,
  TextAreaField,
  TextField,
  ToggleField,
} from "./control-fields";
import {
  evaluatePasswordPolicy,
  formatFinancialAmount,
  friendlyApiError,
  isUnauthenticated,
  loadSession,
  login,
  type CreditStatus,
  type FinancialPresentation,
  type InterfaceConfig,
  type PasswordPolicy,
  type PublicUser,
} from "./upload-api";
import { formatSize } from "./upload-model";
import { useI18n } from "./i18n";
import { adminValueLabels } from "./i18n-catalog";
import type { AppLocale } from "./i18n";
import { applyAppPalette, appPalettes, isAppPalette } from "./app-shell";
import { SecretGenerator } from "./password-tools";
import type { ParameterCatalogModel } from "./control-api";
import { GlyphIcon, Icon } from "./components/icon";

interface AccountState {
  user: PublicUser;
  config: InterfaceConfig;
  credits: CreditStatus;
  financial?: FinancialPresentation | null;
  sessions: SessionItem[];
  currentSessionId: string;
  ledger: LedgerItem[];
  requests: LimitRequestItem[];
  transfers: AccountTransferSummary[];
  parameters: ParameterCatalogModel;
}

const userParameter = (id: string) =>
  USER_PARAMETER_CATALOG.find((parameter) => parameter.id === id);
const userGroup = (id: string) =>
  PARAMETER_GROUPS.find((group) => group.id === id && group.scope === "user");

export function AccountPage({
  initialSection = "overview",
}: {
  initialSection?: string;
}) {
  const { messages } = useI18n();
  const [runtime, setRuntime] = useState<Awaited<
    ReturnType<typeof loadRuntimeConfig>
  > | null>(null);
  const [state, setState] = useState<AccountState | null>(null);
  const [loading, setLoading] = useState(true);
  const [guest, setGuest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [active, setActive] = useState(
    () =>
      new URLSearchParams(window.location.search).get("section") ||
      initialSection,
  );

  const refresh = async () => {
    setLoading(true);
    try {
      const session = await loadSession();
      const account = await loadAccountData();
      setState({
        ...account,
        user: session.user,
        config: session.config,
        credits: session.credits,
        financial: session.financial,
      });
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
    void loadRuntimeConfig()
      .then(setRuntime)
      .catch((caught) => setError(friendlyApiError(caught)));
    void refresh();
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const changeSection = (id: string) => {
    setActive(id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (loading && !state)
    return (
      <>
        <ControlScene />
        <PageLoader />
      </>
    );
  if (guest || !state)
    return (
      <AccountLogin
        appName={runtime?.branding.appName ?? "S3aled"}
        error={error}
        onLogin={refresh}
      />
    );

  const navText = messages.account.nav;
  const accountItems: ControlNavItem[] = [
    {
      id: "overview",
      label: navText.overview[0],
      description: navText.overview[1],
    },
    {
      id: "profile",
      label: navText.profile[0],
      description: navText.profile[1],
    },
    {
      id: "appearance",
      label: navText.appearance[0],
      description: navText.appearance[1],
    },
    {
      id: "notifications",
      label: navText.notifications[0],
      description: navText.notifications[1],
    },
    {
      id: "security",
      label: navText.security[0],
      description: navText.security[1],
    },
    {
      id: "sessions",
      label: navText.sessions[0],
      description: navText.sessions[1],
    },
    {
      id: "credits",
      label: financialPageTitle(state.financial),
      description: navText.credits[1],
    },
    { id: "data", label: t("Mes données"), description: t("Copie, suppression du compte") },
  ];
  const items = accountItems.map((item, index) => ({ ...item, group: index < 4 ? t("Mon compte") : t("Sécurité et données") })).map((item) =>
    item.id === "sessions"
      ? {
          ...item,
          badge: state.sessions.filter((session) => !session.revokedAt).length,
        }
      : item.id === "credits" &&
          state.requests.some((request) => request.status === "PENDING")
        ? {
            ...item,
            badge: state.requests.filter(
              (request) => request.status === "PENDING",
            ).length,
          }
        : item,
  );
  return (
    <>
      <ControlShell
        active={active}
        appName={runtime?.branding.appName ?? "S3aled"}
        area="account"
        config={state.config}
        credits={state.credits}
        financial={state.financial}
        introduction={messages.account.introduction}
        groupHints={{ [t("Mon compte")]: t("Vous, vos préférences, vos alertes."), [t("Sécurité et données")]: t("Votre accès, vos appareils, votre usage.") }}
        items={items}
        onActive={changeSection}
        title={messages.account.title}
        user={state.user}
        status={<AccountStatus state={state} />}
      >
        {active === "overview" && (
          <Overview state={state} onNavigate={changeSection} />
        )}
        {active === "profile" && (
          <Profile state={state} onState={setState} onToast={setToast} />
        )}
        {active === "appearance" && (
          <AppearancePreferences
            state={state}
            onState={setState}
            onToast={setToast}
          />
        )}
        {active === "notifications" && (
          <NotificationPreferences
            state={state}
            onState={setState}
            onToast={setToast}
          />
        )}
        {active === "security" && (
          <Security
            state={state}
            passwordPolicy={runtime?.passwordPolicy}
            onToast={setToast}
          />
        )}
        {active === "sessions" && (
          <Sessions state={state} onState={setState} onToast={setToast} />
        )}
        {active === "data" && <MyData onToast={setToast} />}
        {active === "credits" && (
          <CreditsAndLimits
            state={state}
            onState={setState}
            onToast={setToast}
          />
        )}
      </ControlShell>
      {toast && (
        <div className="control-toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}

function AccountLogin(props: {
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
          <SignInForm description={messages.account.login.description} error={props.error} eyebrow={messages.account.login.eyebrow} onDone={() => props.onLogin()} submitLabel={messages.account.login.open} title={messages.account.login.title} />
          <a href="/">{messages.common.backToUpload}</a>
        </section>
        <PublicFooter />
      </main>
    </>
  );
}

function AccountStatus({ state }: { state: AccountState }) {
  const used = state.user.storageUsedBytes + state.user.storageReservedBytes;
  const ratio = Math.min(
    100,
    (used / state.user.limits.storageQuotaBytes) * 100,
  );
  return (
    <div className="account-status">
      <span>
        <small>{t("ESPACE UTILISÉ")}</small>
        <b>
          {formatSize(used)} / {formatSize(state.user.limits.storageQuotaBytes)}
        </b>
      </span>
      <i>
        <i style={{ transform: `scaleX(${ratio / 100})` }} />
      </i>
    </div>
  );
}

function Overview(props: {
  state: AccountState;
  onNavigate(id: string): void;
}) {
  const { messages } = useI18n();
  const { state } = props;
  const automation = (state.parameters.effective?.policies as {
    creditAutomation?: CreditAutomationV2;
  } | undefined)?.creditAutomation;
  const limits = state.user.limits;
  const integrity = state.config.constraints.upload.integrityPolicy === "REQUIRED"
    ? t("Obligatoire")
    : state.config.constraints.upload.integrityPolicy === "FORBIDDEN"
      ? t("Désactivé")
      : state.config.capabilities.disableIntegrity.allowed ? t("Activé (optionnel)") : t("Obligatoire");
  const rules = (state.parameters.profile?.automationRules ?? []).filter((rule) => rule.enabled);
  return (
    <div className="control-section">
      <SectionTitle description={t("Bonjour {value}. Votre espace en un coup d’œil.", { value: state.user.displayName.split(" ")[0] })} title={messages.account.nav.overview[0]} />
      <section className="overview-meters" aria-label={t("Utilisation du compte")}>
        <StorageMeter state={state} />
        <ShareMeter maxActive={limits.maxActiveTransfers} transfers={state.transfers} />
        <FinancialMeter credits={state.credits} financial={state.financial ?? null} />
      </section>
      <section className="overview-limits" aria-label={t("Vos limites")}>
        <h3>{t("Vos limites")}</h3>
        <dl>
          <div><dt>{t("Expiration maximale")}</dt><dd>{t("{maxShareExpiryDays} jours", { maxShareExpiryDays: limits.maxShareExpiryDays })}</dd></div>
          <div><dt>{t("Téléchargements par lien")}</dt><dd>{limits.maxDownloadsPerTransfer ?? t("Illimités")}</dd></div>
          <div><dt>{t("Taille par fichier")}</dt><dd>{formatSize(limits.maxFileSizeBytes)}</dd></div>
          <div><dt>{t("Chiffrement")}</dt><dd>{state.config.capabilities.useEncryption.allowed ? t("Disponible") : t("Indisponible")}</dd></div>
          <div><dt>{t("Contrôle d’intégrité")}</dt><dd>{integrity}</dd></div>
        </dl>
        {automation?.allowLimitRequests && state.config.capabilities.requestLimitIncrease.allowed && (
          <button className="ds-button secondary" onClick={() => props.onNavigate("credits")} type="button">{t("Demander plus")}{" "}<Icon name="arrow-right" /></button>
        )}
      </section>
      {rules.length > 0 && <ProfileAutomationsCard rules={rules} />}
    </div>
  );
}

/** One line of the overview: label, value, thin gauge, one detail. No icon tiles, no eyebrow. */
function Meter(props: { label: string; value: ReactNode; ratio?: number | null; tone?: "default" | "warning" | "danger"; detail?: ReactNode; segments?: Array<{ ratio: number; className: string }> }) {
  return (
    <div className={`overview-meter tone-${props.tone ?? "default"}`}>
      <span className="overview-meter-label">{props.label}</span>
      <strong className="overview-meter-value">{props.value}</strong>
      {(props.segments || props.ratio != null) && (
        <span className="overview-meter-track" aria-hidden="true">
          {props.segments
            ? props.segments.map((segment) => <i className={segment.className} key={segment.className} style={{ width: `${Math.min(100, segment.ratio * 100)}%` }} />)
            : <i style={{ width: `${Math.min(100, (props.ratio ?? 0) * 100)}%` }} />}
        </span>
      )}
      {props.detail && <small className="overview-meter-detail">{props.detail}</small>}
    </div>
  );
}

function StorageMeter({ state }: { state: AccountState }) {
  const used = state.user.storageUsedBytes;
  const reserved = state.user.storageReservedBytes;
  const total = Math.max(1, state.user.limits.storageQuotaBytes);
  const ratio = (used + reserved) / total;
  return <Meter
    detail={reserved > 0 ? t("dont {reserved} en cours d’envoi", { reserved: formatSize(reserved) }) : `${formatSize(Math.max(0, total - used))} disponibles`}
    label={t("Stockage")}
    segments={[{ ratio: used / total, className: "used" }, { ratio: reserved / total, className: "reserved" }]}
    tone={ratio >= 0.9 ? "danger" : ratio >= 0.75 ? "warning" : "default"}
    value={<>{formatSize(used + reserved)} <i>/ {formatSize(total)}</i></>}
  />;
}

function ShareMeter({ transfers, maxActive }: { transfers: AccountTransferSummary[]; maxActive: number }) {
  const active = transfers.filter((item) => item.status === "ACTIVE");
  const soon = active.filter((item) => { const days = daysRemaining(item.expiresAt); return days > 0 && days <= 7; }).length;
  const downloads = transfers.reduce((sum, item) => sum + item.downloadCount, 0);
  return <Meter
    detail={<>{soon > 0 ? <span className="is-warning">{tn(soon, "{soon} expire bientôt || {soon} expirent bientôt", { soon })}</span> : t("Aucune expiration proche")}{" "}{tn(downloads, "· {downloads} téléchargement · || · {downloads} téléchargements ·", { downloads: downloads.toLocaleString(intlLocale()) })}{" "}<a href="/transferts">{t("Gérer")}</a></>}
    label={t("Partages actifs")}
    ratio={active.length / Math.max(1, maxActive)}
    value={<>{active.length} <i>/ {maxActive}</i></>}
  />;
}

function FinancialMeter({ credits, financial }: { credits: CreditStatus; financial: FinancialPresentation | null }) {
  const fp = financial;
  const mode = fp?.display.mode ?? credits.display.displayMode;
  if (mode === "HIDDEN") return null;
  if (fp?.fundingMode === "PREPAID" && fp.wallet) {
    const fmt = (micros: number) => formatFinancialAmount(micros, fp);
    const ratio = fp.budget ? fp.budget.consumedDisplayMicros / Math.max(1, fp.budget.limitDisplayMicros) : null;
    return <Meter
      detail={<>{fp.wallet.heldDisplayMicros > 0 ? t("{heldDisplayMicros} réservés · ", { heldDisplayMicros: fmt(fp.wallet.heldDisplayMicros) }) : ""}{fp.budget ? t("{remainingDisplayMicros} restants sur le budget", { remainingDisplayMicros: fmt(fp.budget.remainingDisplayMicros) }) : t("Aucun plafond mensuel")}</>}
      label={t("Solde disponible")}
      ratio={ratio}
      tone={ratio !== null && ratio >= 0.9 ? "danger" : ratio !== null && ratio >= 0.75 ? "warning" : "default"}
      value={fmt(fp.wallet.availableDisplayMicros)}
    />;
  }
  if (fp) {
    const fmt = (micros: number) => formatFinancialAmount(micros, fp);
    return <Meter
      detail={fp.budget ? t("Budget {limitDisplayMicros}", { limitDisplayMicros: fmt(fp.budget.limitDisplayMicros) }) : fp.fundingMode === "POSTPAID" ? t("Facturé en fin de période") : t("Suivi seulement, rien n’est débité")}
      label={fp.fundingMode === "POSTPAID" ? t("Facturation estimée") : t("Usage de la période")}
      ratio={fp.budget ? fp.period.consumedDisplayMicros / Math.max(1, fp.budget.limitDisplayMicros) : null}
      value={fmt(fp.period.consumedDisplayMicros)}
    />;
  }
  const consumed = creditUnits(credits.spentDisplayMicros, credits);
  const available = creditUnits(credits.availableDisplayMicros, credits);
  const total = credits.limitDisplayMicros === null ? consumed + available : creditUnits(credits.limitDisplayMicros, credits);
  return <Meter
    detail={`${formatCredit(credits.availableDisplayMicros, credits)} disponibles`}
    label={t("Crédits utilisés")}
    ratio={total > 0 ? consumed / total : null}
    value={`${formatCompactNumber(consumed)} / ${formatCompactNumber(total)}`}
  />;
}

function ProfileAutomationsCard({ rules }: { rules: ProfileAutomationRuleV2[] }) {
  const activeRules = rules.filter((rule) => rule.enabled);
  const [selected, setSelected] = useState<ProfileAutomationRuleV2 | null>(null);
  return <>
    <section className="overview-insight-card profile-automation-card">
      <header><h3>{t("Règles automatiques de votre profil")}</h3></header>
      {activeRules.length === 0 ? <div className="automation-card-empty">{t("Aucune règle active pour ce profil.")}</div> : <div className="automation-rule-list">{activeRules.map((rule) => <button className="automation-rule-summary" key={rule.id} onClick={() => setSelected(rule)} type="button"><span className="automation-rule-mark"><Icon name={rule.editorMode === "SIMPLE" ? "diamond" : "diamond-filled"} /></span><span><b>{rule.label}</b><small>{ruleSummary(rule)}</small></span><i><Icon name="arrow-right" /></i></button>)}</div>}
    </section>
    {selected && <AutomationRuleReadOnly rule={selected} onClose={() => setSelected(null)} />}
  </>;
}

function AutomationRuleReadOnly({ rule, onClose }: { rule: ProfileAutomationRuleV2; onClose(): void }) {
  return <div className="automation-readonly-backdrop" role="presentation" onClick={onClose}><section aria-modal="true" className="automation-readonly-modal" onClick={(event) => event.stopPropagation()} role="dialog"><header><div><span className="insight-kicker">{t("RÈGLE ACTIVE")}</span><h2>{rule.label}</h2></div><button aria-label={t("Fermer")} onClick={onClose} type="button"><Icon name="close" /></button></header><div className="automation-rule-preview"><p className="automation-simple-sentence">{ruleSimpleDescription(rule)}</p><div className="automation-technical"><span>{rich(t("Logique : <0>{logic}</0>", { logic: rule.logic }), [(text) => <b>{text}</b>])}</span><span>{tn(rule.conditions.length, "{count} condition || {count} conditions", { count: rule.conditions.length })}</span><span>{tn(rule.actions.length, "{count} action || {count} actions", { count: rule.actions.length })}</span></div><div className="automation-flow"><div><small>{t("SI")}</small>{rule.conditions.map((condition) => <p key={condition.id}>{conditionDescription(condition)}</p>)}</div><i><Icon name="arrow-right" /></i><div><small>{t("ALORS")}</small>{rule.actions.map((action) => <p key={action.id}>{actionDescription(action)}</p>)}</div></div></div><footer><button className="secondary" onClick={onClose} type="button">{t("Fermer")}</button></footer></section></div>;
}

function ruleSummary(rule: ProfileAutomationRuleV2) {
  return `${tn(rule.conditions.length, "{count} condition || {count} conditions", { count: rule.conditions.length })} · ${tn(rule.actions.length, "{count} action || {count} actions", { count: rule.actions.length })}`;
}
function ruleSimpleDescription(rule: ProfileAutomationRuleV2) {
  if (rule.editorMode !== "SIMPLE") return t("Règle avancée : consultez le détail technique ci-dessous.");
  return t("Lorsque {conditions}, alors {actions}.", { conditions: listOf(rule.conditions.map(conditionDescription), rule.logic === "AND" ? "and" : "or"), actions: rule.actions.map(actionDescription).join(" puis ") });
}
function conditionDescription(condition: ProfileAutomationRuleV2["conditions"][number]) {
  if (condition.type === "RECURRENCE") return t("la récurrence est {value}", { value: ({ DAILY: t("quotidienne"), WEEKLY: t("hebdomadaire"), MONTHLY: t("mensuelle"), QUARTERLY: t("trimestrielle"), SEMIANNUAL: t("semestrielle"), ANNUAL: t("annuelle") } as Record<string, string>)[condition.cadence] });
  if (condition.type === "EVENT") return t("l’événement « {event} » survient", { event: condition.event });
  return `${condition.metric.toLocaleLowerCase().replaceAll("_", " ")} ${({ LT: t("est inférieur à"), LTE: t("est inférieur ou égal à"), EQ: t("est égal à"), GTE: t("atteint"), GT: t("dépasse") } as Record<string, string>)[condition.operator]} ${condition.value}`;
}
function actionDescription(action: ProfileAutomationRuleV2["actions"][number]) {
  if (action.type === "SET_BUDGET_LIMIT" && "valueMicros" in action)
    return t("définir le budget à {valueMicros}", { valueMicros: formatAutomationAmount(action.valueMicros) });
  if (action.type === "GRANT_WALLET_FUNDS" && "valueMicros" in action)
    return `alimenter le portefeuille de ${formatAutomationAmount(action.valueMicros)}`;
  if (action.type === "RESET_PERIOD_COUNTERS")
    return t("réinitialiser les compteurs de période");
  if ("subject" in action) return t("envoyer un e-mail « {subject} »", { subject: action.subject });
  return (action as { type: string }).type;
}
function formatAutomationAmount(value: number) { return `${(value / 1_000_000).toLocaleString(intlLocale(), { maximumFractionDigits: 2 })}`; }

function Profile(props: {
  state: AccountState;
  onState(state: AccountState): void;
  onToast(message: string): void;
}) {
  const [displayName, setDisplayName] = useState(props.state.user.displayName);
  const [email, setEmail] = useState(props.state.user.email ?? "");
  const [saving, setSaving] = useState(false);
  const dirty =
    displayName.trim() !== props.state.user.displayName ||
    email.trim() !== (props.state.user.email ?? "");
  const save = async () => {
    setSaving(true);
    try {
      const { user } = await updateMyProfile(displayName, email.trim() || null);
      props.onState({ ...props.state, user });
      props.onToast(t("Profil enregistré."));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="control-section">
      <SectionTitle
        title={t("Profil")}
        description={t("L’identifiant de connexion ne peut être modifié que par un superadministrateur. L’adresse e-mail est facultative et sert uniquement aux notifications activées.")}
      />
      <FieldGroup title={t("Identité")}>
        <TextField
          label={userParameter("displayName")?.title ?? t("Nom affiché")}
          maxLength={120}
          onChange={(event) => setDisplayName(event.target.value)}
          required
          value={displayName}
        />
        <TextField
          disabled
          label={t("Identifiant")}
          value={props.state.user.username}
        />
      </FieldGroup>
      <FieldGroup
        title={t("Contact")}
        description={
          props.state.config.constraints.notifications?.smtpEnabled
            ? t("Le service d’e-mail est actif.")
            : t("Le service d’e-mail n’est pas encore activé par l’administration.")
        }
      >
        <TextField
          label={userParameter("email")?.title ?? t("Adresse e-mail facultative")}
          onChange={(event) => setEmail(event.target.value)}
          placeholder={t("nom@exemple.fr")}
          type="email"
          value={email}
        />
        <TextField
          disabled
          label={t("Type de compte")}
          value={
            adminValueLabels[props.state.user.accountTypeId] ??
            props.state.user.accountTypeId
          }
        />
      </FieldGroup>
      <SaveBar
        dirty={dirty}
        onReset={() => {
          setDisplayName(props.state.user.displayName);
          setEmail(props.state.user.email ?? "");
        }}
        onSave={() => void save()}
        saving={saving}
      />
    </div>
  );
}

interface PreferenceProps {
  state: AccountState;
  onState(state: AccountState): void;
  onToast(message: string): void;
}

function AppearancePreferences(props: PreferenceProps) {
  const { availableLocales, messages } = useI18n();
  const [draft, setDraft] = useState(props.state.user.preferences);
  const rules = props.state.config.constraints.customization;
  const locales = availableLocales.filter((locale) =>
    !rules?.allowedLocales || rules.allowedLocales.includes(locale.code),
  );
  const themes = (rules?.allowedThemes ?? appPalettes).filter(isAppPalette);
  const themeLabels = {
    herbier: t("Herbier"),
    brume: t("Brume"),
    peche: t("Pêche"),
    lilas: t("Lilas"),
  } as const;
  const selectedTheme =
    isAppPalette(draft.theme) && themes.includes(draft.theme)
      ? draft.theme
      : (themes[0] ?? "herbier");
  const timezones = (() => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return ["Europe/Paris", "UTC"];
    }
  })();
  if (!timezones.includes(draft.timezone)) timezones.unshift(draft.timezone);
  return (
    <PreferenceSection
      draft={{ ...draft, theme: selectedTheme }}
      setDraft={setDraft}
      state={props.state}
      onState={props.onState}
      onToast={props.onToast}
    >
      <SectionTitle
        title={messages.account.nav.appearance[0]}
        description={userGroup("preferences")?.description ?? t("Choisissez la palette appliquée à toutes les pages de votre espace.")}
      />
      <FieldGroup title={userGroup("preferences")?.title ?? t("Région et apparence")}>
        <SelectField
          disabled={
            !props.state.config.capabilities.customizePreferences.allowed
          }
          label={userParameter("locale")?.title ?? t("Langue")}
          onChange={(event) => {
            const locale = event.target.value as AppLocale;
            setDraft((current) => ({ ...current, locale }));
          }}
          value={
            locales.some((locale) => locale.code === draft.locale)
              ? draft.locale
              : currentLanguage()
          }
        >
          {locales.map((locale) => (
            <option key={locale.code} value={locale.code}>
              {locale.label}
            </option>
          ))}
        </SelectField>
        <div className="control-field">
          <span className="field-label"><span>{userParameter("timezone")?.title ?? t("Fuseau horaire")}</span><InfoTip label={userParameter("timezone")?.title ?? t("Fuseau horaire")}>{userParameter("timezone")?.subtitle ?? t("Commencez à saisir une ville ou une région, puis choisissez une valeur IANA.")}</InfoTip></span>
          <input
            disabled={!rules?.allowTimezoneChange}
            list="account-timezones"
            onChange={(event) => setDraft((current) => ({ ...current, timezone: event.target.value }))}
            placeholder={t("Rechercher une ville…")}
            value={draft.timezone}
          />
          <datalist id="account-timezones">
            {timezones.map((timezone) => <option key={timezone} value={timezone} />)}
          </datalist>
          <small>{t("Exemple : Europe/Paris")}</small>
        </div>
        <div className="control-field span-2">
          <span className="field-label"><span>{userParameter("theme")?.title ?? t("Palette de l’application")}</span><InfoTip label={userParameter("theme")?.title ?? t("Palette de l’application")}>{userParameter("theme")?.subtitle ?? t("Prévisualisée immédiatement et utilisée sur l’envoi, le compte et l’administration.")}</InfoTip></span>
          <div className="admin-palette-grid account-palette-grid">
            {themes.map((theme) => (
              <button
                aria-pressed={selectedTheme === theme}
                className={selectedTheme === theme ? "selected" : ""}
                disabled={!props.state.config.capabilities.customizePreferences.allowed}
                key={theme}
                onClick={() => {
                  applyAppPalette(theme);
                  setDraft((current) => ({ ...current, theme }));
                }}
                type="button"
              >
                <i className={`swatch ${theme}`} />
                <b>{themeLabels[theme]}</b>
                <small>{selectedTheme === theme ? t("Sélectionnée") : t("Choisir")}</small>
              </button>
            ))}
          </div>
        </div>
      </FieldGroup>
    </PreferenceSection>
  );
}

function NotificationPreferences(props: PreferenceProps) {
  const [draft, setDraft] = useState(props.state.user.preferences);
  const enabled = Boolean(
    props.state.config.constraints.customization
      ?.allowNotificationPreferences &&
    props.state.config.constraints.notifications?.smtpEnabled &&
    props.state.user.email,
  );
  return (
    <PreferenceSection
      draft={draft}
      setDraft={setDraft}
      state={props.state}
      onState={props.onState}
      onToast={props.onToast}
    >
      <SectionTitle
        title={userGroup("notifications")?.title ?? t("Notifications")}
        description={userGroup("notifications")?.description ?? t("Recevez uniquement les événements utiles. Une adresse e-mail et un serveur SMTP administrateur sont nécessaires.")}
      />
      {!enabled && (
        <ControlNotice tone="warning" title={t("Notifications indisponibles")}>
          {!props.state.user.email
            ? t("Ajoutez d’abord une adresse dans votre profil.")
            : t("Le service SMTP ou la personnalisation des notifications est désactivé par l’administration.")}
        </ControlNotice>
      )}
      <FieldGroup title={userGroup("notifications")?.title ?? t("Événements")}>
        <ToggleField
          checked={draft.notifyOnUpload}
          description={t("Confirmation lorsqu’un dépôt ou une collecte est terminé.")}
          disabled={!enabled}
          label={userParameter("notifyOnUpload")?.title ?? t("Dépôt terminé")}
          onChange={(value) =>
            setDraft((current) => ({ ...current, notifyOnUpload: value }))
          }
        />
        <ToggleField
          checked={draft.notifyOnDownload}
          description={t("Alerte lorsqu’un partage est téléchargé.")}
          disabled={!enabled}
          label={userParameter("notifyOnDownload")?.title ?? t("Téléchargement effectué")}
          onChange={(value) =>
            setDraft((current) => ({ ...current, notifyOnDownload: value }))
          }
        />
      </FieldGroup>
    </PreferenceSection>
  );
}

function PreferenceSection(
  props: PreferenceProps & {
    draft: UserPreferencesV2;
    setDraft(
      value:
        UserPreferencesV2 | ((current: UserPreferencesV2) => UserPreferencesV2),
    ): void;
    children: ReactNode;
  },
) {
  const [saving, setSaving] = useState(false);
  const dirty =
    JSON.stringify(props.draft) !==
    JSON.stringify(props.state.user.preferences);
  const save = async () => {
    setSaving(true);
    try {
      const { user } = await updateMyPreferences(props.draft);
      props.onState({ ...props.state, user });
      if (isLanguage(user.preferences.locale) && user.preferences.locale !== props.state.user.preferences.locale) setLanguage(user.preferences.locale);
      props.onToast(t("Préférences enregistrées."));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="control-section">
      {props.children}
      <SaveBar
        dirty={dirty}
        onReset={() => props.setDraft(props.state.user.preferences)}
        onSave={() => void save()}
        saving={saving}
      />
    </div>
  );
}

function Security(props: {
  state: AccountState;
  passwordPolicy?: PasswordPolicy | undefined;
  onToast(message: string): void;
}) {
  const { messages } = useI18n();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const policy = props.passwordPolicy;
  const passwordState = policy
    ? evaluatePasswordPolicy(policy, newPassword)
    : {
        accepted: newPassword.length >= 10,
        classic: newPassword.length >= 10,
        passphrase: false,
        wordCount: 1,
      };
  const valid = passwordState.accepted && newPassword === confirmation;
  const change = async () => {
    setBusy(true);
    try {
      await changeMyPassword(currentPassword, newPassword);
      props.onToast(t("Mot de passe modifié. Reconnexion nécessaire."));
      window.setTimeout(() => window.location.reload(), 900);
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setBusy(false);
    }
  };
  const acceptsClassic = !policy || policy.mode !== "PASSPHRASE";
  const acceptsPassphrase = policy?.mode !== "CLASSIC";
  return (
    <div className="control-section">
      <SectionTitle
        title={messages.account.nav.security[0]}
        description={userParameter("passwordRotation")?.subtitle ?? t("Modifiez votre mot de passe et protégez l’accès à votre compte.")}
      />
      {props.state.user.passwordless ? <FieldGroup title={t("Connexion")} description={t("Vous vous connectez avec votre entreprise : aucun mot de passe n’est gardé ici.")}><></></FieldGroup> : <FieldGroup
        title={userParameter("passwordRotation")?.title ?? t("Modifier le mot de passe")}
        description={userParameter("passwordRotation")?.subtitle ?? t("Le secret peut être un mot de passe classique ou une phrase secrète selon la politique.")}
      >
        <TextField
          autoComplete="current-password"
          label={t("Secret actuel")}
          onChange={(event) => setCurrentPassword(event.target.value)}
          type="password"
          value={currentPassword}
        />
        <div />
        <TextField
          autoComplete="new-password"
          label={t("Nouveau secret")}
          onChange={(event) => setNewPassword(event.target.value)}
          type="password"
          value={newPassword}
        />
        <TextField
          autoComplete="new-password"
          label={t("Confirmer")}
          onChange={(event) => setConfirmation(event.target.value)}
          type="password"
          value={confirmation}
        />
        {policy && (
          <SecretGenerator
            onGenerate={(secret) => {
              setNewPassword(secret);
              setConfirmation(secret);
            }}
            policy={policy}
            username={props.state.user.username}
          />
        )}
        {acceptsClassic && (
          <div
            className={`password-rules password-policy-block ${passwordState.classic ? "accepted" : ""}`}
          >
            <b>{t("Mot de passe classique")}</b>
            <span
              className={
                newPassword.length >= (policy?.minimumLength ?? 10) ? "ok" : ""
              }
            >
              {t("{minimumLength} caractères minimum", { minimumLength: policy?.minimumLength ?? 10 })}
            </span>
            {policy?.requireUppercase && (
              <span className={/[A-Z]/u.test(newPassword) ? "ok" : ""}>
                {t("Une majuscule")}
              </span>
            )}
            {policy?.requireLowercase && (
              <span className={/[a-z]/u.test(newPassword) ? "ok" : ""}>
                {t("Une minuscule")}
              </span>
            )}
            {policy?.requireNumber && (
              <span className={/\p{N}/u.test(newPassword) ? "ok" : ""}>
                {t("Un chiffre")}
              </span>
            )}
            {policy?.requireSymbol && (
              <span
                className={/[^\p{L}\p{N}\s]/u.test(newPassword) ? "ok" : ""}
              >
                {t("Un symbole")}
              </span>
            )}
          </div>
        )}
        {acceptsPassphrase && policy && (
          <div
            className={`password-rules password-policy-block ${passwordState.passphrase ? "accepted" : ""}`}
          >
            <b>{t("Phrase secrète")}</b>
            <span
              className={
                newPassword.length >= policy.passphraseMinimumLength ? "ok" : ""
              }
            >
              {t("{passphraseMinimumLength} caractères minimum", { passphraseMinimumLength: policy.passphraseMinimumLength })}
            </span>
            <span
              className={
                passwordState.wordCount >= policy.passphraseMinimumWords &&
                passwordState.wordCount <= policy.passphraseMaximumWords
                  ? "ok"
                  : ""
              }
            >
              {t("{passphraseMinimumWords} à {passphraseMaximumWords} mots", { passphraseMinimumWords: policy.passphraseMinimumWords, passphraseMaximumWords: policy.passphraseMaximumWords })}
            </span>
            <small>
              {t("Les contraintes de majuscule, chiffre et symbole ne s’appliquent pas.")}
            </small>
          </div>
        )}
        <button
          className="inline-primary"
          disabled={
            !valid ||
            !currentPassword ||
            busy ||
            !props.state.config.capabilities.changePassword.allowed
          }
          onClick={() => void change()}
          type="button"
        >
          {t("Modifier et déconnecter les sessions")}
        </button>
      </FieldGroup>}
      {!props.state.user.passwordless && <TwoFactorSettings enabled={Boolean(props.state.user.twoFactorEnabled)} onToast={props.onToast} />}
      <VaultSettings onToast={props.onToast} policy={policy} user={props.state.user} />
    </div>
  );
}

function Sessions(props: {
  state: AccountState;
  onState(state: AccountState): void;
  onToast(message: string): void;
}) {
  const { messages } = useI18n();
  const revoke = async (session: SessionItem) => {
    try {
      await revokeMySession(session.id);
      props.onToast(
        session.id === props.state.currentSessionId
          ? t("Session actuelle révoquée.")
          : t("Session révoquée."),
      );
      if (session.id === props.state.currentSessionId) window.location.reload();
      else
        props.onState({
          ...props.state,
          sessions: props.state.sessions.map((item) =>
            item.id === session.id
              ? { ...item, revokedAt: new Date().toISOString() }
              : item,
          ),
        });
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    }
  };
  return (
    <div className="control-section">
      <SectionTitle
        title={messages.account.nav.sessions[0]}
        description={t("Maximum {maximumActive} appareils. Durée absolue : {absoluteTtlHours} h.", { maximumActive: props.state.config.constraints.sessions?.maximumActive ?? "—", absoluteTtlHours: props.state.config.constraints.sessions?.absoluteTtlHours ?? "—" })}
      />
      <div className="session-list">
        {props.state.sessions.map((session) => (
          <article
            className={session.revokedAt ? "revoked" : ""}
            key={session.id}
          >
            <div className="session-device">
              <i aria-hidden="true">{deviceIcon(session.userAgent)}</i>
              <span>
                <b>{deviceName(session.userAgent)}</b>
                <small>
                  {session.id === props.state.currentSessionId
                    ? t("Cette session")
                    : t("Dernière activité {lastSeenAt}", { lastSeenAt: formatDate(session.lastSeenAt) })}
                </small>
              </span>
            </div>
            <dl>
              <div>
                <dt>{t("Créée")}</dt>
                <dd>{formatDate(session.createdAt)}</dd>
              </div>
              <div>
                <dt>{t("Expiration")}</dt>
                <dd>{formatDate(session.expiresAt)}</dd>
              </div>
            </dl>
            <button
              disabled={Boolean(session.revokedAt)}
              onClick={() => void revoke(session)}
              type="button"
            >
              {session.revokedAt ? t("Révoquée") : t("Déconnecter")}
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}

/**
 * §13.6 — Titre de la page financière par fundingMode.
 */
function financialPageTitle(fp: FinancialPresentation | null | undefined): string {
  if (!fp) return t("Crédits et limites");
  if (fp.fundingMode === "PREPAID") return t("Portefeuille");
  if (fp.fundingMode === "POSTPAID") return t("Facturation");
  return t("Usage et coûts");
}

function financialPageDescription(fp: FinancialPresentation | null | undefined): string {
  if (!fp) return t("Le solde affiché peut être exprimé en jetons ou en monnaie selon la politique globale.");
  if (fp.fundingMode === "PREPAID") return t("Votre portefeuille prépayé, les provisions actives et l'historique des opérations.");
  if (fp.fundingMode === "POSTPAID") return t("Facturation estimée sur la période en cours, plafond et historique.");
  return t("Usage et coûts de la période — aucune limite financière bloquante.");
}

function CreditsAndLimits(props: {
  state: AccountState;
  onState(state: AccountState): void;
  onToast(message: string): void;
}) {
  const fp = props.state.financial ?? null;
  const [kind, setKind] = useState<LimitRequestItem["kind"]>("STORAGE_QUOTA");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const canRequest =
    props.state.config.capabilities.requestLimitIncrease.allowed;
  const submit = async () => {
    setBusy(true);
    try {
      const requestedValue = limitRawValue(
        kind,
        Number(value),
        props.state.credits,
      );
      const { request } = await createLimitRequest({
        kind,
        requestedValue,
        reason,
      });
      props.onState({
        ...props.state,
        requests: [request, ...props.state.requests],
      });
      setValue("");
      setReason("");
      props.onToast(t("Demande envoyée au superadministrateur."));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setBusy(false);
    }
  };
  const cancel = async (id: string) => {
    try {
      await cancelLimitRequest(id);
      props.onState({
        ...props.state,
        requests: props.state.requests.map((request) =>
          request.id === id ? { ...request, status: "CANCELLED" } : request,
        ),
      });
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    }
  };
  const fmt = (m: number) => formatFinancialAmount(m, fp);
  return (
    <div className="control-section">
      <SectionTitle
        title={financialPageTitle(fp)}
        description={financialPageDescription(fp)}
      />
      {/* §13.6 — Section PREPAID : portefeuille */}
      {fp?.fundingMode === "PREPAID" && fp.wallet && (
        <div className="metric-strip compact credit-overview financial-wallet-strip">
          <Metric
            label={t("Solde")}
            value={`${fmt(fp.wallet.balanceDisplayMicros)}`}
          />
          <Metric
            label={t("Provision active")}
            value={`${fmt(fp.wallet.heldDisplayMicros)}`}
          />
          <Metric
            label={t("Disponible")}
            value={`${fmt(fp.wallet.availableDisplayMicros)}`}
            tone="positive"
          />
          {fp.budget && (
            <Metric
              label={fp.budget.usagePercent !== null ? t("Budget ({usagePercent} %)", { usagePercent: Math.round(fp.budget.usagePercent) }) : t("Budget ")}
              value={`${fmt(fp.budget.consumedDisplayMicros)} / ${fmt(fp.budget.limitDisplayMicros)}`}
              tone={
                (fp.budget.usagePercent ?? 0) >= 75 ? "warning" : undefined
              }
            />
          )}
        </div>
      )}
      {/* §13.6 — Section POSTPAID : estimation de période */}
      {fp?.fundingMode === "POSTPAID" && (
        <div className="metric-strip compact credit-overview financial-wallet-strip">
          <Metric
            label={t("Facturé sur la période")}
            value={`${fmt(fp.period.consumedDisplayMicros)}`}
          />
          <Metric
            label={t("Provision active")}
            value={`${fmt(fp.period.heldDisplayMicros)}`}
          />
          {fp.budget && (
            <Metric
              label={t("Plafond")}
              value={`${fmt(fp.budget.limitDisplayMicros)}`}
            />
          )}
          {fp.budget && (
            <Metric
              label={t("Plafond restant")}
              value={`${fmt(fp.budget.remainingDisplayMicros)}`}
              tone={
                (fp.budget.usagePercent ?? 0) >= 75 ? "warning" : undefined
              }
            />
          )}
        </div>
      )}
      {/* §13.6 — Section TRACK_ONLY : usage de période sans limite */}
      {fp?.fundingMode === "TRACK_ONLY" && (
        <div className="metric-strip compact credit-overview financial-wallet-strip">
          <Metric
            label={t("Usage de la période")}
            value={`${fmt(fp.period.consumedDisplayMicros)}`}
          />
          <Metric
            label={t("Période depuis")}
            value={new Date(fp.period.startedAt).toLocaleDateString(intlLocale())}
          />
          {fp.budget && (
            <Metric
              label={t("Budget indicatif")}
              value={`${fmt(fp.budget.limitDisplayMicros)}`}
            />
          )}
        </div>
      )}

      {/* Fallback legacy : affichage ancien si pas de FinancialPresentation */}
      {!fp && (
        <div className="metric-strip compact credit-overview">
          <Metric
            label={t("Solde")}
            value={formatCredit(
              props.state.credits.balanceDisplayMicros,
              props.state.credits,
            )}
          />
          <Metric
            label={t("Réservé")}
            value={formatCredit(
              props.state.credits.reservedDisplayMicros,
              props.state.credits,
            )}
          />
          <Metric
            label={t("Disponible")}
            value={formatCredit(
              props.state.credits.availableDisplayMicros,
              props.state.credits,
            )}
            tone="positive"
          />
        </div>
      )}
      <FieldGroup
        title={t("Demander une limite supérieure")}
        description={t("La demande est examinée manuellement. Une seule demande identique en attente peut être conservée.")}
      >
        <SelectField
          disabled={!canRequest}
          label={t("Limite concernée")}
          onChange={(event) =>
            setKind(event.target.value as LimitRequestItem["kind"])
          }
          value={kind}
        >
          <option value="STORAGE_QUOTA">{t("Quota de stockage")}</option>
          <option value="FILE_SIZE">{t("Taille d’un fichier")}</option>
          <option value="TRANSFER_SIZE">{t("Taille d’un partage")}</option>
          <option value="MONTHLY_CREDITS">{t("Plafond mensuel")}</option>
          <option value="CREDIT_BALANCE">{t("Solde de crédits")}</option>
        </SelectField>
        {kind.includes("SIZE") || kind === "STORAGE_QUOTA" ? <SizeField
          disabled={!canRequest}
          label={t("Valeur demandée")}
          min={1}
          onChange={(bytes) => setValue(bytes === null ? "" : String(bytes / 1024 ** 3))}
          value={value.trim() === "" ? null : Math.round(Number(value) * 1024 ** 3)}
        /> : <TextField
          disabled={!canRequest}
          label={t("Valeur demandée")}
          unit={props.state.credits.display.tokenSymbol}
          min={1}
          onChange={(event) => setValue(event.target.value)}
          type="number"
          value={value}
        />}
        <TextAreaField
          className="span-2"
          disabled={!canRequest}
          label={t("Justification")}
          minLength={10}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t("Expliquez l’usage prévu et la durée du besoin.")}
          rows={4}
          value={reason}
        />
        <button
          className="inline-primary span-2"
          disabled={!canRequest || !value || reason.trim().length < 10 || busy}
          onClick={() => void submit()}
          type="button"
        >
          {t("Envoyer la demande")}
        </button>
      </FieldGroup>
      <section className="field-group">
        <header>
          <h3>{t("Demandes récentes")}</h3>
        </header>
        <div className="request-list">
          {props.state.requests.length === 0 ? (
            <p>{t("Aucune demande envoyée.")}</p>
          ) : (
            props.state.requests.map((request) => (
              <article key={request.id}>
                <span>
                  <b>{limitKindLabel(request.kind)}</b>
                  <small>
                    {formatDate(request.createdAt)} · {REQUEST_STATUS[request.status]}
                  </small>
                </span>
                <p>{request.reason}{request.reviewNote && <><br />{t("Réponse : {reviewNote}", { reviewNote: request.reviewNote })}</>}</p>
                {request.status === "PENDING" && (
                  <button onClick={() => void cancel(request.id)} type="button">
                    {t("Annuler")}
                  </button>
                )}
              </article>
            ))
          )}
        </div>
      </section>
      <section className="field-group">
        <header>
          <h3>{t("Dernières opérations")}</h3>
          <p>{t("Les opérations proches et identiques sont additionnées. Ouvrez une ligne pour le détail.")}</p>
        </header>
        <LedgerList credits={props.state.credits} initial={props.state.ledger} />
      </section>
    </div>
  );
}

function creditUnits(value: number, credits: CreditStatus) {
  return Math.round((value / credits.display.displayUnitMicros) * 100) / 100;
}
function formatCompactNumber(value: number) {
  return value.toLocaleString(intlLocale(), { maximumFractionDigits: 2 });
}
function daysRemaining(expiresAt: string) {
  return Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86_400_000);
}
function formatCredit(value: number, credits: CreditStatus) {
  if (credits.display.displayMode === "HIDDEN") return t("Masqué");
  const number = creditUnits(value, credits).toLocaleString(intlLocale(), {
    maximumFractionDigits: 2,
  });
  return credits.display.displayMode === "CURRENCY"
    ? `${number} ${credits.display.currency ?? "EUR"}`
    : `${number} ${credits.display.tokenSymbol}`;
}
function limitRawValue(
  kind: LimitRequestItem["kind"],
  value: number,
  credits: CreditStatus,
) {
  return kind === "STORAGE_QUOTA" ||
    kind === "FILE_SIZE" ||
    kind === "TRANSFER_SIZE"
    ? Math.round(value * 1024 ** 3)
    : Math.round(value * credits.display.displayUnitMicros);
}
function limitKindLabel(kind: LimitRequestItem["kind"]) {
  return (
    {
      STORAGE_QUOTA: t("Quota de stockage"),
      MONTHLY_CREDITS: t("Plafond mensuel"),
      CREDIT_BALANCE: t("Solde"),
      FILE_SIZE: t("Taille d’un fichier"),
      TRANSFER_SIZE: t("Taille d’un partage"),
    } as const
  )[kind];
}
const REQUEST_STATUS: Record<LimitRequestItem["status"], string> = { PENDING: t("En attente"), APPROVED: t("Acceptée"), REJECTED: t("Refusée"), CANCELLED: t("Annulée") };
function deviceName(userAgent?: string) {
  if (!userAgent) return t("Navigateur inconnu");
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /Firefox\//.test(userAgent)
      ? "Firefox"
      : /Chrome\//.test(userAgent)
        ? "Chrome"
        : /Safari\//.test(userAgent)
          ? "Safari"
          : t("Navigateur");
  const system = /Windows/.test(userAgent)
    ? "Windows"
    : /Mac OS/.test(userAgent)
      ? "macOS"
      : /Android/.test(userAgent)
        ? "Android"
        : /iPhone|iPad/.test(userAgent)
          ? "iOS"
          : t("appareil inconnu");
  return t("{browser} sur {system}", { browser, system });
}
function deviceIcon(userAgent?: string) {
  return <Icon name={/Android|iPhone|iPad/.test(userAgent ?? "") ? "phone" : "monitor"} />;
}
