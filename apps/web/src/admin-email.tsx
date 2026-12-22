import { intlLocale, rich, t, tn } from "./i18n";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ConfirmButton } from "./design/components";
import { SecretField, ServerValueNote, useEnvironment, useOwnValue } from "./design/server-value";
import {
  restoreEmailTemplate,
  saveAdminSection,
  saveEmailTemplate,
  sendAdminSmtpTest,
  testAdminSmtp,
  testEmailTemplate,
  previewEmailTemplate,
  type AdminSettings,
  type AdminState,
  type EmailFormField,
  type EmailProvider,
  type EmailTemplateItem,
} from "./control-api";
import { ControlNotice, SaveBar } from "./control-shell";
import { FieldGroup, InfoTip, SectionTitle, SelectField, TextField, ToggleField } from "./control-fields";
import { friendlyApiError } from "./upload-api";
import { stripReadOnlySmtp } from "./admin-utils";
import { GlyphIcon, Icon } from "./components/icon";
import { keyLetter } from "./design/keyboard";

export type EmailDraft = AdminSettings["smtp"] & {
  password?: string;
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  customCa?: string;
  clientCertificate?: string;
  clientPrivateKey?: string;
  clearSecrets?: string[];
};

export function EmailAdmin(props: {
  /** Inside the installation assistant: connection only, without the page title and the templates. */
  embedded?: boolean;
  onDirty?(dirty: boolean): void;
  state: AdminState;
  onState(state: AdminState): void;
  onToast(message: string): void;
}) {
  const source = props.state.settings!.smtp;
  const [draft, setDraft] = useState<EmailDraft>(() => structuredClone(source));
  const [providerId, setProviderId] = useState(source.providerId);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<"connection" | "message" | null>(null);
  const [diagnostics, setDiagnostics] = useState<Awaited<
    ReturnType<typeof testAdminSmtp>
  > | null>(null);
  const [testRecipient, setTestRecipient] = useState(source.fromEmail);
  const [tab, setTab] = useState<"connection" | "templates">(source.enabled && !props.embedded && window.location.hash !== "#smtp/connection" ? "templates" : "connection");
  // Setting search only indexes connection fields: bring them on screen before the field is revealed.
  useEffect(() => {
    const show = () => setTab("connection");
    window.addEventListener("s3aled:settings-tab", show);
    return () => window.removeEventListener("s3aled:settings-tab", show);
  }, []);
  const [selectedTemplateId, setSelectedTemplateId] = useState(
    props.state.emailTemplates[0]?.id ?? "",
  );

  const selectedProvider = props.state.emailProviders.find(
    (provider) => provider.id === providerId,
  );
  const selectedMode =
    providerId === draft.providerId
      ? selectedProvider?.modes.find((mode) => mode.id === draft.modeId)
      : undefined;

  const providers = useMemo(
    () => rankEmailProviders(props.state.emailProviders, query, showAll),
    [props.state.emailProviders, query, showAll],
  );

  const serverLock = useEnvironment()?.locks.find((item) => item.lock === "smtp");
  const { busy: switching, change } = useOwnValue();
  // The connection written on the server is used whole: nothing to fill in here.
  const fromServer = serverLock !== undefined && !serverLock.own;
  const dirty = !fromServer && JSON.stringify(draft) !== JSON.stringify(source);
  const { onDirty } = props;
  useEffect(() => onDirty?.(dirty), [dirty, onDirty]);
  // "No e-mail at all" is a first-class choice: the app then never tries to send, and hides what depends on it.
  const emailOff = !draft.enabled;
  const setEmailOff = (off: boolean) => {
    setDraft((current) => ({ ...current, enabled: !off }));
    if (!off) setTab("connection");
  };

  const chooseProvider = (id: string) => {
    setProviderId(id);
    setDiagnostics(null);
  };

  const chooseMode = (mode: EmailProvider["modes"][number]) => {
    if (!selectedProvider || !mode.implemented) return;
    const authType = mode.authTypes.includes(draft.authType)
      ? draft.authType
      : mode.authTypes[0]!;
    const tlsMode = mode.defaults?.tlsMode ?? draft.tlsMode;
    setDraft((current) => ({
      ...current,
      providerId: selectedProvider.id,
      modeId: mode.id,
      transport: mode.transport,
      authType,
      host: mode.defaults?.host ?? current.host,
      port: mode.defaults?.port ?? current.port,
      tlsMode,
      secure: tlsMode === "IMPLICIT",
      requireTls: tlsMode !== "OPPORTUNISTIC",
    }));
    setDiagnostics(null);
  };

  const updateField = (field: EmailFormField, value: unknown) =>
    setDraft((current) => {
      if (field.key === "tlsMode") {
        const tlsMode = value as EmailDraft["tlsMode"];
        return {
          ...current,
          tlsMode,
          secure: tlsMode === "IMPLICIT",
          requireTls: tlsMode !== "OPPORTUNISTIC",
        };
      }
      return { ...current, [field.key]: value };
    });

  const save = async () => {
    setSaving(true);
    try {
      const settings = await saveAdminSection("smtp", stripReadOnlySmtp(draft));
      props.onState({ ...props.state, settings });
      setDraft(structuredClone(settings.smtp));
      setProviderId(settings.smtp.providerId);
      props.onToast(t("Connexion e-mail enregistrée."));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async () => {
    setTesting("connection");
    setDiagnostics(null);
    try {
      const result = await testAdminSmtp();
      setDiagnostics(result);
      props.onToast(t("Connexion validée en {latencyMs} ms.", { latencyMs: result.latencyMs }));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setTesting(null);
    }
  };

  const sendTest = async () => {
    setTesting("message");
    try {
      const result = await sendAdminSmtpTest(testRecipient);
      props.onToast(t("E-mail de test accepté en {latencyMs} ms.", { latencyMs: result.latencyMs }));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setTesting(null);
    }
  };

  return (
    <div className="control-section email-admin email-setup">
      {!props.embedded && <SectionTitle
        title={t("E-mails")}
        description={emailOff ? t("L’application fonctionne sans envoyer d’e-mail.") : tab === "connection" ? t("Fournisseur, méthode de connexion et test d’envoi.") : t("Les messages envoyés par l’application, avec leurs variables.")}
      />}
      {serverLock && (fromServer || tab === "connection") && <ServerValueNote busy={switching} lock={{ ...serverLock, variable: "SMTP_*" }} onChange={(own) => void change("smtp", own)} />}
      <div aria-label={t("Système d’e-mail")} className="email-mode" data-setting-fallback data-setting-key="enabled" role="radiogroup">
        <button aria-checked={emailOff} className="ds-state email-mode-option" data-state={emailOff ? "on" : undefined} disabled={fromServer} onClick={() => setEmailOff(true)} role="radio" type="button">
          <b>{t("Aucun e-mail")}</b>
          <small>{t("Rien n’est envoyé. Pas de serveur à configurer.")}</small>
        </button>
        <button aria-checked={!emailOff} className="ds-state email-mode-option" data-state={!emailOff ? "on" : undefined} disabled={fromServer} onClick={() => setEmailOff(false)} role="radio" type="button">
          <b>{t("Envoyer des e-mails")}</b>
          <small>{t("Via un fournisseur ou votre serveur SMTP.")}</small>
        </button>
      </div>
      {!emailOff && !props.embedded && <div aria-label={t("Partie de la page")} className="email-tabs" role="tablist">
        <button aria-selected={tab === "connection"} onClick={() => setTab("connection")} role="tab" type="button">
          <Icon name="link" /><span><b>{t("Connexion")}</b><small>{source.enabled && source.host ? t("{label} · configurée", { label: selectedProvider?.label ?? source.host }) : t("Fournisseur, réglages et test")}</small></span>
        </button>
        <button aria-selected={tab === "templates"} onClick={() => setTab("templates")} role="tab" type="button">
          <Icon name="message" /><span><b>{t("Modèles")}</b><small>{tn(props.state.emailTemplates.length, "{count} message envoyé par l’application || {count} messages envoyés par l’application", { count: props.state.emailTemplates.length })}</small></span>
        </button>
      </div>}
      {emailOff && <section className="email-off-note paper">
        <h3>{t("Sans e-mail, l’application :")}</h3>
        <ul>
          <li>{t("ne propose pas l’e-mail de bienvenue à la création d’un compte ;")}</li>
          <li>{t("n’envoie pas de lien de réinitialisation de mot de passe : un administrateur le réinitialise lui-même ;")}</li>
          <li>{t("masque les préférences de notification et n’envoie aucune alerte (crédits, partages, automatisations).")}</li>
        </ul>
        <p>{t("Les modèles et la connexion déjà saisis sont conservés : vous les retrouverez en réactivant l’envoi.")}</p>
      </section>}
      {!emailOff && tab === "connection" && <>
      {fromServer && <ServerConnection smtp={source} />}
      {!fromServer && <>
      <section className="email-step paper">
        <header>
          <i>1</i>
          <span>
            <h3>{t("Fournisseur")}</h3>
            <p>
              {t("Une carte correspond à un fournisseur. La recherche tolère les fautes et classe les résultats les plus proches.")}
            </p>
          </span>
        </header>
        <TextField
          label={t("Rechercher")}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Gmail, Brevo, Postfix, smpt…")}
          value={query}
        />
        <div className="email-provider-simple-grid">
          {providers.map((provider) => (
            <button
              aria-pressed={provider.id === providerId}
              className={provider.id === providerId ? "selected" : ""}
              key={provider.id}
              onClick={() => chooseProvider(provider.id)}
              type="button"
            >
              <b>{provider.label}</b>
              {provider.id === providerId && <i><Icon name="check" /></i>}
            </button>
          ))}
        </div>
        {!query.trim() && (
          <button
            className="provider-catalog-toggle"
            onClick={() => setShowAll((value) => !value)}
            type="button"
          >
            {showAll
              ? t("Réduire la liste")
              : t("Afficher les {count} fournisseurs", { count: props.state.emailProviders.length })}
          </button>
        )}
      </section>
      {selectedProvider && (
        <section className="email-step paper">
          <header>
            <i>2</i>
            <span>
              <h3>{t("Méthode de connexion")}</h3>
              <p>
                {t("{label} peut proposer plusieurs protocoles ou modes d’authentification.", { label: selectedProvider.label })}
              </p>
            </span>
          </header>
          <div className="email-method-grid">
            {selectedProvider.modes.map((mode) => (
              <button
                aria-pressed={selectedMode?.id === mode.id}
                className={selectedMode?.id === mode.id ? "selected" : ""}
                disabled={!mode.implemented}
                key={mode.id}
                onClick={() => chooseMode(mode)}
                type="button"
              >
                <span>
                  <b>{mode.label}</b>
                  {mode.recommended && <em>{t("Recommandé")}</em>}
                </span>
                <small>
                  {mode.implemented ? mode.transport : t("Bientôt disponible")}
                </small>
              </button>
            ))}
          </div>
        </section>
      )}
      {selectedProvider && selectedMode ? (
        <section className="email-step email-dynamic-form paper">
          <header>
            <i>3</i>
            <span>
              <h3>{t("Configuration")}</h3>
              <p>{t("Seuls les paramètres utiles à cette méthode sont demandés.")}</p>
            </span>
          </header>
          <div className="email-selection-summary">
            <span>
              <small>{t("FOURNISSEUR")}</small>
              <b>{selectedProvider.label}</b>
            </span>
            <span>
              <small>{t("MÉTHODE")}</small>
              <b>{selectedMode.label}</b>
            </span>
            <button
              onClick={() => {
                setProviderId("");
                setDiagnostics(null);
              }}
              type="button"
            >
              {t("Changer")}
            </button>
          </div>
          {selectedMode.form.sections.map((section) => {
            const fields = section.fields.filter((field) =>
              emailFieldVisible(field, draft),
            );
            const content = (
              <div className="email-dynamic-fields">
                {fields.map((field) => (
                  <EmailDynamicField
                    draft={draft}
                    field={field}
                    key={field.key}
                    onChange={(value) => updateField(field, value)}
                  />
                ))}
              </div>
            );
            return section.advanced ? (
              <details className="email-form-section advanced" key={section.id}>
                <summary>
                  <span>
                    <b>{section.label}</b>
                    <small>
                      {section.description ?? t("Options rarement nécessaires")}
                    </small>
                  </span>
                </summary>
                {content}
              </details>
            ) : (
              <section className="email-form-section" key={section.id}>
                <header>
                  <h4>{section.label}</h4>
                  {section.description && <p>{section.description}</p>}
                </header>
                {content}
              </section>
            );
          })}
        </section>
      ) : selectedProvider ? (
        <ControlNotice tone="warning" title={t("Choisissez une méthode")}>
          {t("La configuration apparaîtra après la sélection d’une méthode disponible.")}
        </ControlNotice>
      ) : null}
      </>}
      {(selectedMode || fromServer) && (
        <section className="email-test-panel paper">
          <header>
            <span>
              <h3>{t("Validation")}</h3>
              <p>
                {t("Enregistrez d’abord la configuration, puis vérifiez la connexion et un envoi réel.")}
              </p>
            </span>
            <button
              disabled={dirty || testing !== null || !source.host}
              onClick={() => void testConnection()}
              type="button"
            >
              {testing === "connection"
                ? t("Vérification…")
                : t("Tester la connexion")}
            </button>
          </header>
          {diagnostics && (
            <div className="email-diagnostics">
              {diagnostics.stages.map((stage) => (
                <span key={stage.id}>
                  <i>
                    <GlyphIcon glyph={stage.status === "SUCCESS" ? "✓" : stage.status === "WARNING" ? "!" : "–"} />
                  </i>
                  <b>{stage.id}</b>
                  <small>
                    {stage.latencyMs !== undefined
                      ? `${stage.latencyMs} ms`
                      : (stage.mode ?? stage.method)}
                  </small>
                </span>
              ))}
            </div>
          )}
          <footer>
            <TextField
              label={t("Destinataire du test")}
              onChange={(event) => setTestRecipient(event.target.value)}
              type="email"
              value={testRecipient}
            />
            <button
              disabled={
                dirty || testing !== null || !source.enabled || !testRecipient
              }
              onClick={() => void sendTest()}
              type="button"
            >
              {testing === "message" ? t("Envoi…") : t("Envoyer un test")}
            </button>
          </footer>
        </section>
      )}
      </>}
      {/* Kept mounted while hidden so unsaved template drafts survive a tab switch. */}
      <div hidden={emailOff || tab !== "templates"}><EmailTemplatesEditor
        items={props.state.emailTemplates}
        onItems={(emailTemplates) =>
          props.onState({ ...props.state, emailTemplates })
        }
        onToast={props.onToast}
        selectedId={selectedTemplateId}
        onSelectedId={setSelectedTemplateId}
      /></div>
      {(dirty || (!props.embedded && (tab === "connection" || emailOff))) && <SaveBar
        dirty={dirty}
        onReset={() => {
          setDraft(structuredClone(source));
          setProviderId(source.providerId);
        }}
        onSave={() => void save()}
        saving={saving}
      />}
    </div>
  );
}

/** The connection given by the server, shown as it is and out of reach. */
function ServerConnection({ smtp }: { smtp: AdminSettings["smtp"] }) {
  const TLS = { IMPLICIT: t("TLS dès la connexion"), STARTTLS: "STARTTLS obligatoire", OPPORTUNISTIC: t("TLS si possible") } as const;
  return <section className="email-step paper"><fieldset className="server-connection" disabled>
    <TextField label={t("Serveur")} value={smtp.host} />
    <TextField label={t("Port")} value={smtp.port} />
    <TextField label={t("Sécurité")} value={TLS[smtp.tlsMode]} />
    <TextField label={t("Identifiant")} value={smtp.username || t("Sans identifiant")} />
    <TextField label={t("Mot de passe")} value={smtp.passwordConfigured ? "•••••••••• (secret)" : t("Aucun")} />
    <TextField label={t("Expéditeur")} value={`${smtp.fromName} <${smtp.fromEmail}>`} />
  </fieldset></section>;
}

/** Anchored by key so the setting search can reach provider-catalog fields whose labels differ from the settings catalog. */
export function EmailDynamicField(props: Parameters<typeof EmailDynamicFieldInner>[0]) {
  const key = props.field.key === "tlsMode" ? "tlsMode secure" : props.field.key;
  return <div className="setting-anchor" data-setting-key={key}><EmailDynamicFieldInner {...props} /></div>;
}

function EmailDynamicFieldInner(props: {
  field: EmailFormField;
  draft: EmailDraft;
  onChange(value: unknown): void;
}) {
  const value = props.draft[props.field.key as keyof EmailDraft];
  const configured =
    props.field.key === "password"
      ? props.draft.passwordConfigured
      : ["clientId", "clientSecret", "refreshToken", "accessToken"].includes(
            props.field.key,
          )
        ? props.draft.oauthConfigured
        : ["customCa"].includes(props.field.key)
          ? props.draft.customCaConfigured
          : ["clientCertificate", "clientPrivateKey"].includes(props.field.key)
            ? props.draft.clientCertificateConfigured
            : false;
  const label = `${props.field.label}${props.field.required ? " *" : ""}`;
  const hint = props.field.help;

  if (props.field.secret)
    return (
      <SecretField
        hint={props.field.help}
        label={label}
        multiline={props.field.type === "textarea"}
        onChange={props.onChange}
        placeholder={props.field.placeholder}
        stored={configured}
        value={typeof value === "string" ? value : ""}
      />
    );

  if (props.field.type === "boolean")
    return (
      <ToggleField
        checked={Boolean(value)}
        description={props.field.help ?? ""}
        label={label}
        onChange={props.onChange}
      />
    );

  if (props.field.type === "select")
    return (
      <SelectField
        disabled={props.field.readOnly}
        hint={hint}
        label={label}
        onChange={(event) => props.onChange(event.target.value)}
        value={String(value ?? "")}
      >
        {props.field.options?.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </SelectField>
    );

  if (props.field.type === "textarea")
    return (
      <label className="control-field">
        <span className="field-label">
          <span>{label}</span>
          {hint ? <InfoTip label={label}>{hint}</InfoTip> : null}
        </span>
        <textarea
          autoComplete="off"
          onChange={(event) => props.onChange(event.target.value)}
          placeholder={props.field.placeholder}
          value={typeof value === "string" ? value : ""}
        />
        {hint && <small>{hint}</small>}
      </label>
    );

  return (
    <TextField
      disabled={props.field.readOnly}
      hint={hint}
      label={label}
      min={props.field.type === "number" ? 1 : undefined}
      onChange={(event) =>
        props.onChange(
          props.field.type === "number"
            ? Number(event.target.value)
            : event.target.value,
        )
      }
      placeholder={props.field.placeholder}
      type={props.field.type}
      value={typeof value === "boolean" || value === undefined ? "" : value}
    />
  );
}

function emailFieldVisible(field: EmailFormField, draft: EmailDraft) {
  if (field.key === "username") return draft.authType !== "NONE";
  if (field.key === "password")
    return ["PLAIN", "LOGIN"].includes(draft.authType);
  if (
    ["clientId", "clientSecret", "refreshToken", "accessToken"].includes(
      field.key,
    )
  )
    return draft.authType === "OAUTH2";
  return true;
}

function rankEmailProviders(
  providers: EmailProvider[],
  query: string,
  showAll: boolean,
) {
  const normalized = normalizeSearch(query);
  const manual = providers.find((provider) => provider.id === "custom-smtp");
  if (!normalized) {
    if (showAll)
      return [...providers].sort((a, b) =>
        a.label.localeCompare(b.label, intlLocale()),
      );
    const preferred = [
      "custom-smtp",
      "stalwart",
      "mailcow",
      "mailu",
      "google",
      "microsoft",
      "brevo",
      "amazon-ses",
      "resend",
      "infomaniak",
    ];
    return preferred
      .map((id) => providers.find((provider) => provider.id === id))
      .filter((provider): provider is EmailProvider => Boolean(provider));
  }
  return providers
    .map((provider) => ({
      provider,
      score: emailProviderScore(provider, normalized),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.provider.label.localeCompare(b.provider.label, intlLocale()),
    )
    .slice(0, 10)
    .map(({ provider }) =>
      provider.id === manual?.id
        ? { ...provider, label: provider.label }
        : provider,
    );
}

function emailProviderScore(provider: EmailProvider, query: string) {
  const candidates = [
    provider.label,
    provider.id,
    ...provider.aliases,
    ...(provider.domains ?? []),
  ].map(normalizeSearch);
  let best = 0;
  for (const candidate of candidates) {
    if (candidate === query) best = Math.max(best, 1);
    else if (candidate.startsWith(query)) best = Math.max(best, 0.94);
    else if (candidate.includes(query)) best = Math.max(best, 0.86);
    const distance = levenshtein(candidate, query);
    best = Math.max(
      best,
      1 - distance / Math.max(candidate.length, query.length, 1),
    );
    for (const token of candidate.split(/\s+/u))
      best = Math.max(
        best,
        1 - levenshtein(token, query) / Math.max(token.length, query.length, 1),
      );
  }
  return best;
}

function normalizeSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

function levenshtein(left: string, right: string) {
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const current = row[j]!;
      row[j] = Math.min(
        row[j]! + 1,
        row[j - 1]! + 1,
        previous + (left[i - 1] === right[j - 1] ? 0 : 1),
      );
      previous = current;
    }
  }
  return row[right.length]!;
}

const EMAIL_SAMPLES: Record<string, string | number> = {
  appName: "S3aled",
  displayName: "Camille",
  username: "camille",
  temporaryPassword: t("miel-rivière-lune"),
  senderName: "Alex",
  senderContact: " (alex@exemple.fr)",
  filesSummary: t("devis.pdf, plan.png (4,2 Mo)"),
  fileCount: 3,
  requestLabel: t("Documents"),
  transferLabel: "Photos",
  downloadCount: 1,
  usagePercent: 80,
  threshold: 80,
  limitKind: t("Stockage"),
  requestedValue: "100 Gio",
};
function emailSamples(variables: string[]) {
  const dynamic: Record<string, string | number> = {
    loginUrl: location.origin,
    websiteUrl: location.origin,
    resetUrl: `${location.origin}/reset`,
    transferUrl: location.origin,
    expiresAt: new Date(Date.now() + 3600000).toLocaleString(intlLocale()),
  };
  return Object.fromEntries(variables.map((key) => [key, EMAIL_SAMPLES[key] ?? dynamic[key] ?? key]));
}
const sameTemplate = (left: EmailTemplateItem, right: EmailTemplateItem) =>
  left.label === right.label && left.description === right.description && left.subject === right.subject && left.html === right.html;

/**
 * Template studio: the list on the left keeps one draft per template (switching never loses work),
 * the editor and a live, server-rendered preview sit side by side.
 */
export function EmailTemplatesEditor(props: {
  items: EmailTemplateItem[];
  selectedId: string;
  onSelectedId(id: string): void;
  onItems(items: EmailTemplateItem[]): void;
  onToast(message: string): void;
}) {
  const source = props.items.find((item) => item.id === props.selectedId) ?? props.items[0];
  const [drafts, setDrafts] = useState<Record<string, EmailTemplateItem>>({});
  const [view, setView] = useState<"split" | "edit" | "preview">("split");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [recipient, setRecipient] = useState("");
  const [busy, setBusy] = useState<"save" | "restore" | "test" | null>(null);
  const [focus, setFocus] = useState<"subject" | "body">("body");
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyApi = useRef<RichEmailEditorApi | null>(null);

  const draft = source ? (drafts[source.id] ?? source) : undefined;
  const setDraft = (next: EmailTemplateItem) => setDrafts((current) => ({ ...current, [next.id]: next }));
  const dirtyIds = new Set(props.items.filter((item) => drafts[item.id] && !sameTemplate(drafts[item.id]!, item)).map((item) => item.id));
  const dirty = Boolean(source && dirtyIds.has(source.id));

  // Live preview, rendered by the server with the real layout, a moment after typing stops.
  useEffect(() => {
    if (!draft || view === "edit") return;
    let alive = true;
    const timer = window.setTimeout(() => {
      const html = normalizeEmailActionLinks(draft.html);
      previewEmailTemplate(draft.id, emailSamples(draft.variables), { ...draft, html, text: emailHtmlToText(html) })
        .then((result) => alive && setPreview(result))
        .catch(() => alive && setPreview({ subject: draft.subject, html: draft.html }));
    }, 450);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [draft, view]);

  if (!source || !draft)
    return <ControlNotice tone="warning" title={t("Aucun modèle")}>{t("Les modèles par défaut n’ont pas été initialisés.")}</ControlNotice>;

  const replaceItem = (template: EmailTemplateItem) => {
    props.onItems(props.items.map((item) => (item.id === template.id ? template : item)));
    setDrafts((current) => { const next = { ...current }; delete next[template.id]; return next; });
  };
  /** Resolves false when the server refused the template, so a test never mails the previous version. */
  const save = async (quiet = false) => {
    if (!quiet) setBusy("save");
    try {
      const html = normalizeEmailActionLinks(draft.html);
      replaceItem((await saveEmailTemplate(draft.id, { ...draft, html, text: emailHtmlToText(html) })).template);
      if (!quiet) props.onToast(t("Modèle enregistré."));
      return true;
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
      return false;
    } finally { if (!quiet) setBusy(null); }
  };
  const restore = async () => {
    setBusy("restore");
    try {
      replaceItem((await restoreEmailTemplate(draft.id)).template);
      props.onToast(t("Modèle d’origine restauré."));
    } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(null); }
  };
  const send = async () => {
    setBusy("test");
    try {
      if (dirty && !(await save(true))) return;
      await testEmailTemplate(draft.id, recipient, emailSamples(draft.variables));
      props.onToast(t("E-mail de test envoyé à {recipient}.", { recipient }));
    } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(null); }
  };
  const importFile = async (file: File) => {
    try {
      const content = await file.text();
      if (file.name.toLowerCase().endsWith(".json")) {
        const parsed = JSON.parse(content) as Partial<EmailTemplateItem>;
        setDraft({ ...draft, ...(typeof parsed.subject === "string" ? { subject: parsed.subject } : {}), ...(typeof parsed.html === "string" ? { html: parsed.html } : {}) });
      } else {
        const html = file.name.toLowerCase().endsWith(".txt")
          ? content.split(/\n{2,}/u).map((paragraph) => `<p>${escapeEditorText(paragraph).replaceAll("\n", "<br>")}</p>`).join("")
          : content;
        setDraft({ ...draft, html });
      }
      props.onToast(t("Contenu importé. Vérifiez l’aperçu puis enregistrez."));
    } catch {
      props.onToast(t("Le fichier de modèle est invalide."));
    }
  };
  const insertVariable = (variable: string) => {
    if (focus === "subject" && subjectRef.current) {
      const input = subjectRef.current;
      const token = `{{${variable}}}`;
      const start = input.selectionStart ?? draft.subject.length;
      const end = input.selectionEnd ?? start;
      setDraft({ ...draft, subject: draft.subject.slice(0, start) + token + draft.subject.slice(end) });
      requestAnimationFrame(() => { input.focus(); input.setSelectionRange(start + token.length, start + token.length); });
    } else bodyApi.current?.insertVariable(variable);
  };

  return (
    <section className="mail-studio paper">
      <aside className="mail-list" aria-label={t("Modèles d’e-mails")}>
        <h3>{t("Modèles")}</h3>
        {props.items.map((item) => (
          <button aria-current={item.id === source.id} data-cursor="select" key={item.id} onClick={() => props.onSelectedId(item.id)} type="button">
            <b>{(drafts[item.id] ?? item).label}{dirtyIds.has(item.id) && <i aria-label={t("Modifications non enregistrées")} className="mail-dirty" />}</b>
            <small>{item.description}</small>
          </button>
        ))}
      </aside>
      <div className="mail-main">
        <header className="mail-head">
          <span className="mail-title">
            <input aria-label={t("Nom du modèle")} onChange={(event) => setDraft({ ...draft, label: event.target.value })} value={draft.label} />
            <input aria-label={t("Description du modèle")} className="mail-description" onChange={(event) => setDraft({ ...draft, description: event.target.value })} value={draft.description} />
          </span>
          <span className="mail-head-actions">
            <span className={`mail-state${dirty ? " is-dirty" : ""}`}>{dirty ? t("Non enregistré") : t("Enregistré")}</span>
            <button className="ds-button secondary" disabled={!dirty || busy !== null} onClick={() => setDrafts((current) => { const next = { ...current }; delete next[source.id]; return next; })} type="button">{t("Annuler")}</button>
            <button className="ds-button primary" disabled={!dirty || busy !== null} onClick={() => void save()} type="button">{busy === "save" ? t("Enregistrement…") : t("Enregistrer")}</button>
          </span>
        </header>
        <label className="mail-subject">
          <span>{t("Objet")}</span>
          <input onChange={(event) => setDraft({ ...draft, subject: event.target.value })} onFocus={() => setFocus("subject")} ref={subjectRef} value={draft.subject} />
        </label>
        <div className="mail-variables" aria-label={t("Variables")}>
          <small>{focus === "subject" ? t("Insérer dans l’objet") : t("Insérer dans le message")}</small>
          {draft.variables.map((variable) => (
            <button key={variable} onClick={() => insertVariable(variable)} onMouseDown={(event) => event.preventDefault()} title={t("Exemple : {emailSamples}", { emailSamples: emailSamples([variable])[variable] })} type="button">{variable}</button>
          ))}
        </div>
        <div className="mail-viewbar">
          <div className="ds-segmented" role="radiogroup" aria-label={t("Affichage")}>
            {([["edit", t("Éditer")], ["split", t("Côte à côte")], ["preview", t("Aperçu")]] as const).map(([id, label]) => (
              <button aria-checked={view === id} key={id} onClick={() => setView(id)} role="radio" type="button">{label}</button>
            ))}
          </div>
          {view !== "edit" && (
            <div className="ds-segmented" role="radiogroup" aria-label={t("Largeur de l’aperçu")}>
              <button aria-checked={device === "desktop"} aria-label={t("Ordinateur")} onClick={() => setDevice("desktop")} role="radio" type="button"><Icon name="monitor" /></button>
              <button aria-checked={device === "mobile"} aria-label={t("Mobile")} onClick={() => setDevice("mobile")} role="radio" type="button"><Icon name="phone" /></button>
            </div>
          )}
        </div>
        <div className={`mail-canvas view-${view}`}>
          {view !== "preview" && (
            <RichEmailEditor apiRef={bodyApi} html={draft.html} onChange={(html) => setDraft({ ...draft, html })} onFocus={() => setFocus("body")} onToast={props.onToast} variables={draft.variables} />
          )}
          {view !== "edit" && (
            <figure className={`mail-preview device-${device}`}>
              <figcaption><small>{t("Objet")}</small><b>{preview?.subject ?? "…"}</b></figcaption>
              <iframe sandbox="" srcDoc={emailPreviewDocument(preview?.html ?? "")} title={t("Aperçu du message")} />
            </figure>
          )}
        </div>
        <footer className="mail-foot">
          <label className="mail-test">
            <Icon name="message" />
            <input aria-label={t("Adresse de test")} onChange={(event) => setRecipient(event.target.value)} placeholder={t("Adresse pour un e-mail de test")} type="email" value={recipient} />
            <button className="ds-button secondary" disabled={busy !== null || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/u.test(recipient)} onClick={() => void send()} type="button">{busy === "test" ? t("Envoi…") : t("Envoyer un test")}</button>
          </label>
          <span className="mail-foot-tools">
            <label className="ds-button secondary mail-import">
              <input accept=".html,.htm,.txt,.json,text/html,text/plain,application/json" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); event.target.value = ""; }} type="file" />
              <Icon name="file-plus" />{t("Importer")}
            </label>
            <ConfirmButton confirmLabel={t("Remplacer par l’original")} disabled={busy !== null} icon="refresh" label={t("Modèle d’origine")} onConfirm={() => void restore()} variant="secondary" />
          </span>
        </footer>
      </div>
    </section>
  );
}

export interface RichEmailEditorApi {
  insertVariable(variable: string): void;
}

const EMAIL_BLOCKS: Array<{ id: string; label: string; hint: string; html: string }> = [
  { id: "title", label: t("Titre"), hint: t("Grand titre de section"), html: "<h1>Titre</h1>" },
  { id: "subtitle", label: t("Sous-titre"), hint: t("Titre secondaire"), html: "<h2>Sous-titre</h2>" },
  { id: "callout", label: t("Encadré"), hint: t("Message mis en avant"), html: "<blockquote>Information importante.</blockquote>" },
  { id: "divider", label: t("Séparateur"), hint: t("Ligne horizontale"), html: "<hr>" },
  { id: "table", label: t("Tableau"), hint: t("Deux colonnes"), html: t("<table><tbody><tr><th>Élément</th><th>Valeur</th></tr><tr><td>…</td><td>…</td></tr></tbody></table>") },
  { id: "code", label: t("Code"), hint: t("Texte à copier tel quel"), html: "<pre>code</pre>" },
];

export function RichEmailEditor(props: {
  html: string;
  variables: string[];
  apiRef?: { current: RichEmailEditorApi | null };
  onChange(html: string): void;
  onFocus?: () => void;
  onToast(message: string): void;
}) {
  const editor = useRef<HTMLDivElement>(null);
  const lastRange = useRef<Range | null>(null);
  const selectedActionElement = useRef<HTMLElement | null>(null);
  const [formats, setFormats] = useState<Record<string, boolean>>({});
  const [block, setBlock] = useState("p");
  const [menu, setMenu] = useState<"blocks" | "link" | null>(null);
  const [linkUrl, setLinkUrl] = useState("https://");
  const [suggest, setSuggest] = useState<{ query: string; index: number } | null>(null);
  const [selectedAction, setSelectedAction] = useState<{ label: string; href: string; tone: EmailActionTone; size: EmailActionSize } | null>(null);

  useEffect(() => {
    if (editor.current && serializeEmailEditor(editor.current) !== props.html)
      editor.current.innerHTML = decorateEmailVariables(props.html);
  }, [props.html]);

  // Toolbar state follows the caret, and the caret is remembered so toolbar clicks insert where the admin was.
  useEffect(() => {
    const onSelection = () => {
      const selection = window.getSelection();
      if (!selection?.rangeCount || !editor.current?.contains(selection.anchorNode)) return;
      lastRange.current = selection.getRangeAt(0).cloneRange();
      setFormats({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
        insertUnorderedList: document.queryCommandState("insertUnorderedList"),
        insertOrderedList: document.queryCommandState("insertOrderedList"),
      });
      setBlock(String(document.queryCommandValue("formatBlock") || "p").toLowerCase());
      // "{{" opens the variable picker right at the caret.
      const node = selection.anchorNode;
      const before = node?.nodeType === Node.TEXT_NODE ? (node.textContent ?? "").slice(0, selection.anchorOffset) : "";
      const match = /\{\{([\w.]*)$/u.exec(before);
      setSuggest(match ? { query: match[1] ?? "", index: 0 } : null);
    };
    document.addEventListener("selectionchange", onSelection);
    return () => document.removeEventListener("selectionchange", onSelection);
  }, []);

  const commit = () => {
    if (editor.current) props.onChange(serializeEmailEditor(editor.current));
  };
  const restoreCaret = () => {
    editor.current?.focus();
    const selection = window.getSelection();
    if (lastRange.current && selection) {
      selection.removeAllRanges();
      selection.addRange(lastRange.current);
    }
  };
  const command = (name: string, value?: string) => {
    restoreCaret();
    document.execCommand(name, false, value);
    commit();
  };
  const chip = (variable: string) => `<span class="email-variable-chip" data-email-variable="${variable}" contenteditable="false">{{${variable}}}</span>&nbsp;`;
  const insertVariable = (variable: string) => command("insertHTML", chip(variable));
  if (props.apiRef) props.apiRef.current = { insertVariable };

  const matches = suggest ? props.variables.filter((variable) => variable.toLowerCase().includes(suggest.query.toLowerCase())) : [];
  const acceptSuggestion = (variable: string) => {
    const selection = window.getSelection();
    const node = selection?.anchorNode;
    if (!selection || !node || node.nodeType !== Node.TEXT_NODE || !suggest) return;
    const range = document.createRange();
    range.setStart(node, selection.anchorOffset - suggest.query.length - 2);
    range.setEnd(node, selection.anchorOffset);
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand("insertHTML", false, chip(variable));
    setSuggest(null);
    commit();
  };

  const actionVariables = props.variables.filter((variable) => /(url|link)$/iu.test(variable));
  const insertAction = (href: string, label: string) => {
    const tone: EmailActionTone = "primary";
    const size: EmailActionSize = "medium";
    restoreCaret();
    const id = `act-${Date.now()}`;
    document.execCommand("insertHTML", false, `<span class="email-action-chip ${tone} ${size}" contenteditable="false" data-email-action="true" data-email-action-tone="${tone}" data-email-action-size="${size}" data-email-action-href="${escapeEditorText(href)}" data-email-action-id="${id}" role="button">${escapeEditorText(label)}</span>&nbsp;`);
    const element = editor.current?.querySelector<HTMLElement>(`[data-email-action-id="${id}"]`) ?? null;
    element?.removeAttribute("data-email-action-id");
    selectedActionElement.current = element;
    setSelectedAction(element ? { label, href, tone, size } : null);
    setMenu(null);
    commit();
  };
  const updateAction = (patch: Partial<NonNullable<typeof selectedAction>>) => {
    const element = selectedActionElement.current;
    if (!element || !selectedAction) return;
    const next = { ...selectedAction, ...patch };
    element.textContent = next.label;
    element.dataset.emailActionHref = next.href;
    element.dataset.emailActionTone = next.tone;
    element.dataset.emailActionSize = next.size;
    element.className = `email-action-chip ${next.tone} ${next.size}`;
    setSelectedAction(next);
    commit();
  };
  const closeAction = () => { selectedActionElement.current = null; setSelectedAction(null); };

  const tool = (name: string, label: string, content: ReactNode, shortcut?: string, value?: string) => (
    <button aria-keyshortcuts={shortcut} aria-label={label} aria-pressed={formats[name] ?? undefined} onClick={() => command(name, value)} onMouseDown={(event) => event.preventDefault()} title={label} type="button">{content}</button>
  );

  return (
    <div className="mail-editor">
      <div className="mail-toolbar" role="toolbar" aria-label={t("Mise en forme")}>
        <span className="mail-tool-group">
          {tool("undo", t("Annuler"), <Icon name="arrow-left" />, "Control+Z")}
          {tool("redo", t("Rétablir"), <Icon name="arrow-right" />, "Control+Y")}
        </span>
        <span className="mail-tool-group">
          <select aria-label={t("Style du paragraphe")} onChange={(event) => command("formatBlock", event.target.value)} onMouseDown={() => lastRange.current && restoreCaret()} value={["h1", "h2", "blockquote", "pre"].includes(block) ? block : "p"}>
            <option value="p">{t("Texte")}</option>
            <option value="h1">{t("Titre")}</option>
            <option value="h2">{t("Sous-titre")}</option>
            <option value="blockquote">{t("Encadré")}</option>
            <option value="pre">{t("Code")}</option>
          </select>
        </span>
        <span className="mail-tool-group">
          {tool("bold", t("Gras"), <b>{t("G")}</b>, "Control+B")}
          {tool("italic", t("Italique"), <i>{t("I")}</i>, "Control+I")}
          {tool("underline", t("Souligné"), <u>{t("S")}</u>, "Control+U")}
          <label className="mail-color" title={t("Couleur du texte")}>
            <input aria-label={t("Couleur du texte")} defaultValue="#20251f" onInput={(event) => command("foreColor", event.currentTarget.value)} type="color" />
          </label>
        </span>
        <span className="mail-tool-group">
          {tool("insertUnorderedList", t("Liste à puces"), <Icon name="layout-list" />)}
          {tool("insertOrderedList", t("Liste numérotée"), <span className="mail-tool-text">1.</span>)}
          <button aria-expanded={menu === "link"} aria-keyshortcuts="Control+K" aria-label={t("Lien")} onClick={() => setMenu(menu === "link" ? null : "link")} onMouseDown={(event) => event.preventDefault()} title={t("Lien")} type="button"><Icon name="link" /></button>
        </span>
        <span className="mail-tool-group grow">
          <button aria-expanded={menu === "blocks"} className="mail-add" onClick={() => setMenu(menu === "blocks" ? null : "blocks")} onMouseDown={(event) => event.preventDefault()} type="button"><Icon name="plus" />{t("Bloc")}</button>
        </span>
        {menu === "link" && (
          <form className="mail-pop" onSubmit={(event) => { event.preventDefault(); command("createLink", linkUrl); setMenu(null); }}>
            <input aria-label={t("Adresse du lien")} autoFocus onChange={(event) => setLinkUrl(event.target.value)} value={linkUrl} />
            <button className="ds-button primary" type="submit">{t("Lier")}</button>
            <button className="ds-button secondary" onClick={() => command("unlink")} type="button">{t("Retirer")}</button>
          </form>
        )}
        {menu === "blocks" && (
          <div className="mail-pop mail-blocks">
            {actionVariables.map((variable) => (
              <button key={variable} onClick={() => insertAction(`{{${variable}}}`, emailActionVariableLabel(variable))} onMouseDown={(event) => event.preventDefault()} type="button">
                <b>{t("Bouton · {variable}", { variable: emailActionVariableLabel(variable) })}</b><small>{`{{${variable}}}`}</small>
              </button>
            ))}
            <button onClick={() => insertAction("https://", t("Ouvrir le lien"))} onMouseDown={(event) => event.preventDefault()} type="button"><b>{t("Bouton · lien libre")}</b><small>{"https://"}</small></button>
            {EMAIL_BLOCKS.map((item) => (
              <button key={item.id} onClick={() => { command("insertHTML", `${item.html}<p><br></p>`); setMenu(null); }} onMouseDown={(event) => event.preventDefault()} type="button"><b>{item.label}</b><small>{item.hint}</small></button>
            ))}
          </div>
        )}
      </div>
      {selectedAction && (
        <div className="mail-action-edit">
          <TextField hideLabel label={t("Texte du bouton")} onChange={(event) => updateAction({ label: event.target.value })} value={selectedAction.label} />
          <SelectField hideLabel label={t("Destination")} onChange={(event) => updateAction({ href: event.target.value })} value={emailActionDestinationOption(selectedAction.href, actionVariables)}>
            {actionVariables.map((variable) => <option key={variable} value={`{{${variable}}}`}>{emailActionVariableLabel(variable)}</option>)}
            <option value="https://">{t("URL personnalisée")}</option>
            <option value="mailto:">{t("Adresse e-mail")}</option>
          </SelectField>
          {!selectedAction.href.startsWith("{{") && (
            <TextField hideLabel label={t("Adresse")} onChange={(event) => updateAction({ href: selectedAction.href.startsWith("mailto:") ? `mailto:${event.target.value.replace(/^mailto:/iu, "")}` : event.target.value })} value={selectedAction.href.startsWith("mailto:") ? selectedAction.href.slice(7) : selectedAction.href} />
          )}
          <div className="auto-operators wide" role="radiogroup" aria-label={t("Style du bouton")}>
            {([["primary", t("Plein")], ["outline", t("Contour")], ["neutral", t("Sombre")], ["danger", t("Rouge")]] as const).map(([id, label]) => (
              <button aria-checked={selectedAction.tone === id} key={id} onClick={() => updateAction({ tone: id })} role="radio" type="button">{label}</button>
            ))}
          </div>
          <div className="auto-operators wide" role="radiogroup" aria-label={t("Taille du bouton")}>
            {([["small", "S"], ["medium", "M"], ["large", "L"]] as const).map(([id, label]) => (
              <button aria-checked={selectedAction.size === id} key={id} onClick={() => updateAction({ size: id })} role="radio" type="button">{label}</button>
            ))}
          </div>
          <span className="mail-action-tools">
            <button aria-label={t("Supprimer le bouton")} className="ds-icon-button" onClick={() => { selectedActionElement.current?.remove(); closeAction(); commit(); }} type="button"><Icon name="trash" /></button>
            <button aria-label={t("Terminer")} className="ds-icon-button" onClick={closeAction} type="button"><Icon name="check" /></button>
          </span>
        </div>
      )}
      <div className="mail-editor-surface">
        <div
          aria-label={t("Contenu de l’e-mail")}
          aria-multiline="true"
          className="rich-email-editor"
          contentEditable
          onBlur={commit}
          onClick={(event) => {
            const action = (event.target as HTMLElement).closest<HTMLElement>("[data-email-action]");
            if (!action) return closeAction();
            selectedActionElement.current = action;
            setSelectedAction({
              label: action.textContent?.trim() || t("Ouvrir le lien"),
              href: action.dataset.emailActionHref || (action.dataset.emailActionVariable ? `{{${action.dataset.emailActionVariable}}}` : "https://"),
              tone: emailActionTone(action.dataset.emailActionTone),
              size: emailActionSize(action.dataset.emailActionSize),
            });
          }}
          onFocus={props.onFocus}
          onInput={commit}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && keyLetter(event) === "k") { event.preventDefault(); setMenu("link"); return; }
            if (!suggest || matches.length === 0) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setSuggest({ ...suggest, index: (suggest.index + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length });
            } else if (event.key === "Enter" || event.key === "Tab") {
              event.preventDefault();
              acceptSuggestion(matches[suggest.index]!);
            } else if (event.key === "Escape") setSuggest(null);
          }}
          ref={editor}
          role="textbox"
          suppressContentEditableWarning
        />
        {suggest && matches.length > 0 && (
          <ul className="mail-suggest" role="listbox" aria-label={t("Variables")}>
            {matches.map((variable, index) => (
              <li aria-selected={index === suggest.index} key={variable} onMouseDown={(event) => { event.preventDefault(); acceptSuggestion(variable); }} role="option">{`{{${variable}}}`}</li>
            ))}
          </ul>
        )}
      </div>
      <small className="mail-editor-hint">{rich(t("Tapez <0>{{</0> pour insérer une variable · cliquez un bouton inséré pour le régler."), [(text) => <kbd>{text}</kbd>])}</small>
    </div>
  );
}

type EmailActionTone = "primary" | "outline" | "neutral" | "danger";
type EmailActionSize = "small" | "medium" | "large";

function emailActionTone(value: string | undefined): EmailActionTone {
  return value === "danger" || value === "outline" || value === "neutral" ? value : "primary";
}

function emailActionSize(value: string | undefined): EmailActionSize {
  return value === "small" || value === "large" ? value : "medium";
}

function emailActionVariableLabel(variable: string) {
  const known: Record<string, string> = {
    loginUrl: t("Se connecter"),
    resetUrl: t("Réinitialiser le mot de passe"),
    transferUrl: t("Ouvrir le partage"),
    websiteUrl: t("Ouvrir le site"),
  };
  return known[variable] ?? variable.replace(/Url$/u, "").replace(/([a-z])([A-Z])/gu, "$1 $2");
}

function emailActionDestinationOption(href: string, variables: string[]) {
  if (variables.some((variable) => href === `{{${variable}}}`)) return href;
  return href.startsWith("mailto:") ? "mailto:" : "https://";
}

function emailActionFromLink(link: HTMLAnchorElement) {
  const href = link.getAttribute("href") ?? "";
  const variable = href.match(/^\{\{([a-zA-Z0-9_]+)\}\}$/u)?.[1] ?? "";
  const explicitAction = link.hasAttribute("data-email-action-tone");
  if (!explicitAction && !/(url|link)$/iu.test(variable)) return null;
  return {
    href,
    variable,
    tone: emailActionTone(link.dataset.emailActionTone),
    size: emailActionSize(link.dataset.emailActionSize),
  };
}

function decorateEmailVariables(html: string) {
  const template = document.createElement("template");
  template.innerHTML = safeEmailEditorHtml(html);
  template.content.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((link) => {
    const descriptor = emailActionFromLink(link);
    if (!descriptor) return;
    const action = document.createElement("span");
    const { href, size, tone, variable } = descriptor;
    action.className = `email-action-chip ${tone} ${size}`;
    action.contentEditable = "false";
    action.dataset.emailAction = "true";
    action.dataset.emailActionTone = tone;
    action.dataset.emailActionSize = size;
    action.dataset.emailActionHref = href;
    action.dataset.emailActionVariable = variable;
    action.setAttribute("role", "button");
    action.textContent = link.textContent?.trim() || t("Ouvrir le lien");
    link.replaceWith(action);
  });
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    if (!/\{\{[a-zA-Z0-9_]+\}\}/u.test(node.data)) continue;
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const match of node.data.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/gu)) {
      fragment.append(node.data.slice(offset, match.index));
      const chip = document.createElement("span");
      chip.className = "email-variable-chip";
      chip.contentEditable = "false";
      chip.dataset.emailVariable = match[1];
      chip.textContent = match[0];
      fragment.append(chip);
      offset = (match.index ?? 0) + match[0].length;
    }
    fragment.append(node.data.slice(offset));
    node.replaceWith(fragment);
  }
  return template.innerHTML;
}

function serializeEmailEditor(editor: HTMLElement) {
  const clone = editor.cloneNode(true) as HTMLElement;
  clone.querySelectorAll<HTMLElement>("[data-email-action]").forEach((action) => {
    const link = document.createElement("a");
    const tone = emailActionTone(action.dataset.emailActionTone);
    const size = emailActionSize(action.dataset.emailActionSize);
    const variable = action.dataset.emailActionVariable ?? "";
    const href = action.dataset.emailActionHref || (variable ? `{{${variable}}}` : "https://");
    link.setAttribute("href", href);
    link.dataset.emailActionTone = tone;
    link.dataset.emailActionSize = size;
    link.setAttribute("style", emailActionInlineStyle(tone, size));
    link.textContent = action.textContent?.trim() || t("Ouvrir le lien");
    action.replaceWith(link);
  });
  clone.querySelectorAll<HTMLElement>("[data-email-variable]").forEach((chip) =>
    chip.replaceWith(document.createTextNode(`{{${chip.dataset.emailVariable ?? ""}}}`)),
  );
  return safeEmailEditorHtml(clone.innerHTML);
}

function emailActionInlineStyle(tone: EmailActionTone, size: EmailActionSize) {
  const padding = size === "small" ? "8px 12px" : size === "large" ? "15px 24px" : "12px 18px";
  const fontSize = size === "small" ? "12px" : size === "large" ? "16px" : "14px";
  const palette = tone === "danger"
    ? "background:#c93636;color:#ffffff;border:1px solid #c93636"
    : tone === "outline"
      ? "background:#ffffff;color:#2563eb;border:1px solid #2563eb"
      : tone === "neutral"
        ? "background:#273142;color:#ffffff;border:1px solid #273142"
        : "background:#2563eb;color:#ffffff;border:1px solid #2563eb";
  return `display:inline-block;padding:${padding};border-radius:8px;${palette};font-size:${fontSize};text-decoration:none;font-weight:700;line-height:1.2`;
}

function normalizeEmailActionLinks(html: string) {
  const template = document.createElement("template");
  template.innerHTML = safeEmailEditorHtml(html);
  template.content.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((link) => {
    const descriptor = emailActionFromLink(link);
    if (!descriptor) return;
    const { size, tone } = descriptor;
    link.dataset.emailActionTone = tone;
    link.dataset.emailActionSize = size;
    link.setAttribute("style", emailActionInlineStyle(tone, size));
  });
  return safeEmailEditorHtml(template.innerHTML);
}

function safeEmailEditorHtml(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  template.content.querySelectorAll("script,iframe,object,embed,form,input,button,meta,base,link").forEach((node) => node.remove());
  template.content.querySelectorAll<HTMLElement>("*").forEach((node) => {
    for (const attribute of [...node.attributes]) {
      if (/^on/iu.test(attribute.name) || attribute.name === "srcdoc" || (/^(href|src)$/iu.test(attribute.name) && /^\s*javascript:/iu.test(attribute.value)))
        node.removeAttribute(attribute.name);
    }
  });
  return template.innerHTML;
}

function emailHtmlToText(html: string) {
  const template = document.createElement("template");
  template.innerHTML = safeEmailEditorHtml(html);
  template.content.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((link) => {
    const href = link.getAttribute("href") ?? "";
    if (href && link.textContent?.trim() !== href) link.after(document.createTextNode(` (${href})`));
  });
  template.content.querySelectorAll("p,div,h1,h2,h3,blockquote,pre,li,tr").forEach((node) => node.append("\n"));
  return (template.content.textContent ?? "").replace(/\n{3,}/gu, "\n\n").trim();
}

function escapeEditorText(value: string) {
  const span = document.createElement("span");
  span.textContent = value;
  return span.innerHTML;
}

function emailPreviewDocument(html: string) {
  return t("<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><style>body{margin:0;padding:28px;background:#fff;color:#20251f;font:15px/1.55 Arial,sans-serif}table{border-collapse:collapse;width:100%}th,td{padding:9px;border:1px solid #d9ddd7;text-align:left}blockquote{margin-left:0;padding-left:16px;border-left:3px solid #8da98c}pre,code{font-family:monospace;background:#f2f4f1;border-radius:5px}pre{padding:12px;white-space:pre-wrap}a{color:#416d4b}</style></head><body>{html}</body></html>", { html: safeEmailEditorHtml(html) });
}
