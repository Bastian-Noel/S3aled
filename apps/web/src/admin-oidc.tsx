/** Sign-in through a company: its connectors, what they send, and the account that always gets in. */
import { t, tn } from "./i18n";
import { useEffect, useState } from "react";
import { SecretField } from "./design/server-value";
import { checkConnector, removeConnector, saveConnector, saveRescueAccount, type AdminUser, type OidcConnector, type OidcOverview, type OidcPreset } from "./control-api";
import { FieldGroup, SelectField, TextField, ToggleField } from "./control-fields";
import { formatDate } from "./control-shell";
import { Icon } from "./components/icon";
import { ConfirmButton, EmptyState } from "./design/components";
import { CopyButton } from "./design/copy-button";
import { friendlyApiError, resolveApiUrl, takeCompanyResult } from "./upload-api";
import { ClientApiError } from "@s3aled/client-core";

const PRESETS: Record<OidcPreset, { label: string; issuer: string; hint: string; scopes: string; groups: string; steps: string[] }> = {
  MICROSOFT: { label: t("Microsoft Entra"), issuer: "", hint: `https://login.microsoftonline.com/<${t("identifiant du locataire")}>/v2.0`, scopes: "openid email profile", groups: "groups", steps: [
    t("Dans le centre Entra, créez une inscription d’application de type Web, pour ce locataire seulement."),
    t("Collez l’adresse de retour ci-dessous, puis créez un secret client."),
    t("Dans Configuration du jeton, ajoutez les revendications « email » et « groups »."),
    t("Entra envoie les groupes sous forme d’identifiants : nommez-les plus bas."),
  ] },
  GOOGLE: { label: t("Google Workspace"), issuer: "https://accounts.google.com", hint: "https://accounts.google.com", scopes: "openid email profile", groups: "", steps: [
    t("Dans Google Cloud, créez un identifiant client OAuth de type Application Web."),
    t("Collez l’adresse de retour ci-dessous."),
    t("Choisissez l’écran de consentement « Interne » pour réserver l’accès à votre organisation."),
    t("Google n’envoie pas les groupes : les exceptions par groupe ne s’appliquent pas."),
  ] },
  OKTA: { label: t("Okta"), issuer: "", hint: "https://votre-entreprise.okta.com", scopes: "openid email profile groups", groups: "groups", steps: [
    t("Créez une intégration OIDC, Application Web, avec le code d’autorisation."),
    t("Collez l’adresse de retour ci-dessous."),
    t("Ajoutez un champ « groups » dans le jeton d’identité si vous utilisez les groupes."),
  ] },
  KEYCLOAK: { label: t("Keycloak"), issuer: "", hint: "https://connexion.entreprise.fr/realms/<royaume>", scopes: "openid email profile", groups: "groups", steps: [
    t("Dans votre royaume, créez un client OpenID Connect avec authentification du client."),
    t("Collez l’adresse de retour ci-dessous."),
    t("Ajoutez un mappeur « Group Membership » nommé groups, sans chemin complet."),
  ] },
  OTHER: { label: t("Autre"), issuer: "", hint: "https://connexion.entreprise.fr", scopes: "openid email profile", groups: "groups", steps: [
    t("Créez un client OpenID Connect avec le code d’autorisation et PKCE."),
    t("Collez l’adresse de retour ci-dessous."),
    t("L’adresse du fournisseur est celle qui précède /.well-known/openid-configuration."),
  ] },
};
const NEW: OidcConnector = { id: "", label: "", preset: "OTHER", issuer: "", clientId: "", scopes: "openid email profile", enabled: true, fields: { email: "email", name: "name", groups: "groups" }, groupNames: {}, secretConfigured: false, domains: [], accounts: 0 };

export function OidcAdmin(props: { overview: OidcOverview; users: AdminUser[]; onOverview(value: OidcOverview): void; onToast(message: string): void }) {
  const { overview, onToast } = props;
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const result = takeCompanyResult();
    if (result) onToast(result === "TEST_OK" ? t("Le connecteur fonctionne : la connexion est allée jusqu’au bout.") : friendlyApiError(new ClientApiError(result, 403, result)));
  }, []);
  const run = async (work: () => Promise<OidcOverview | void>, done: string) => {
    setBusy(true);
    try { const next = await work(); if (next) props.onOverview(next); onToast(done); return true; } catch (caught) { onToast(friendlyApiError(caught)); return false; } finally { setBusy(false); }
  };
  const rescuers = props.users.filter((user) => user.role === "SUPERADMIN" && user.status === "ACTIVE" && !user.passwordless && !user.accountExpiresAt);
  const save = async (id: string, input: Parameters<typeof saveConnector>[1]) => {
    if (await run(() => saveConnector(id, input), t("Connecteur enregistré. Testez-le avant de l’imposer à un domaine."))) { setCreating(false); setOpen(id); }
  };
  const newId = (label: string) => {
    const base = label.normalize("NFD").replace(/[^a-zA-Z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").toLowerCase().slice(0, 32) || "connecteur";
    let id = base.length < 2 ? `${base}-1` : base;
    for (let index = 2; overview.items.some((item) => item.id === id); index += 1) id = `${base}-${index}`;
    return id;
  };
  return <div className="domains">
    <FieldGroup title={t("Compte de secours")} description={t("Il se connecte toujours avec son mot de passe, même si votre fournisseur est en panne. Il est obligatoire avant d’imposer l’OIDC à un domaine.")}>
      <SelectField label={t("Superadministrateur")} onChange={(event) => void run(() => saveRescueAccount(event.target.value || null), t("Compte de secours enregistré."))} value={overview.rescueAccountId ?? ""}>
        <option value="">{t("Aucun")}</option>
        {rescuers.map((user) => <option key={user.id} value={user.id}>{user.displayName} (@{user.username})</option>)}
      </SelectField>
    </FieldGroup>
    <header className="auto-editor-head">
      <span><b>{t("Connecteurs")}</b><small>{t("Un par fournisseur d’identité. Chaque domaine choisit ensuite le sien.")}</small></span>
      {!creating && <button className="ds-button primary" data-cursor="add" onClick={() => setCreating(true)} type="button"><Icon name="plus" />{t("Ajouter un connecteur")}</button>}
    </header>
    {creating && <section className="domain-card paper is-open"><ConnectorForm busy={busy} connector={NEW} onCancel={() => setCreating(false)} onSave={(input) => void save(newId(input.label), input)} redirectUri={overview.redirectUri} /></section>}
    {!creating && overview.items.length === 0 && <EmptyState icon="shield-check" text={t("Microsoft, Google, Okta, Keycloak ou tout service compatible OpenID Connect.")} title={t("Aucun connecteur")} />}
    <ul className="domain-list">{overview.items.map((item) => <li className={`domain-card paper${open === item.id ? " is-open" : ""}`} key={item.id}>
      <button aria-expanded={open === item.id} className="domain-head" onClick={() => setOpen(open === item.id ? null : item.id)} type="button">
        <span><b>{item.label}</b><small>{item.domains.length ? tn(item.accounts, "{label} · {domains} · {accounts} compte lié || {label} · {domains} · {accounts} comptes liés", { label: PRESETS[item.preset].label, domains: item.domains.map((id) => (id === "*" ? t("tous les autres domaines") : id)).join(", "), accounts: item.accounts }) : tn(item.accounts, "{label} · aucun domaine · {accounts} compte lié || {label} · aucun domaine · {accounts} comptes liés", { label: PRESETS[item.preset].label, accounts: item.accounts })}</small></span>
        <em className={`domain-state${item.enabled && item.lastSuccessAt ? " is-ok" : ""}`}>{!item.enabled ? t("Arrêté") : item.lastSuccessAt ? t("Fonctionne") : t("À tester")}</em>
        <Icon name={open === item.id ? "chevron-up" : "chevron-down"} />
      </button>
      {open === item.id && <ConnectorForm busy={busy} connector={item} key={item.updatedAt} onCheck={() => void run(async () => { await checkConnector(item.id); }, t("Le fournisseur répond et sa description est correcte."))} onRemove={() => void run(() => removeConnector(item.id), t("Connecteur retiré."))} onSave={(input) => void save(item.id, input)} redirectUri={overview.redirectUri} />}
    </li>)}</ul>
  </div>;
}

function ConnectorForm(props: { connector: OidcConnector; busy: boolean; redirectUri: string; onSave(input: Parameters<typeof saveConnector>[1]): void; onCheck?(): void; onRemove?(): void; onCancel?(): void }) {
  const { connector } = props;
  const [draft, setDraft] = useState({ label: connector.label, preset: connector.preset, issuer: connector.issuer, clientId: connector.clientId, clientSecret: "", scopes: connector.scopes, enabled: connector.enabled, email: connector.fields.email, name: connector.fields.name, groups: connector.fields.groups ?? "", groupNames: connector.groupNames });
  const [first] = useState(() => JSON.stringify(draft));
  const [more, setMore] = useState(false);
  const isNew = !connector.id;
  const dirty = JSON.stringify(draft) !== first;
  const preset = PRESETS[draft.preset];
  const set = (key: "label" | "issuer" | "clientId" | "clientSecret" | "scopes" | "email" | "name" | "groups") => (event: { target: { value: string } }) => setDraft({ ...draft, [key]: event.target.value });
  const choose = (id: OidcPreset) => setDraft({ ...draft, preset: id, scopes: PRESETS[id].scopes, groups: PRESETS[id].groups, issuer: PRESETS[id].issuer || (Object.values(PRESETS).some((item) => item.issuer === draft.issuer) ? "" : draft.issuer), label: !draft.label || Object.values(PRESETS).some((item) => item.label === draft.label) ? (id === "OTHER" ? "" : PRESETS[id].label) : draft.label });
  const complete = draft.label.trim() && draft.issuer.trim() && draft.clientId.trim() && draft.email.trim() && draft.name.trim();
  const save = () => props.onSave({
    label: draft.label, preset: draft.preset, issuer: draft.issuer, clientId: draft.clientId, scopes: draft.scopes, enabled: draft.enabled,
    ...(draft.clientSecret ? { clientSecret: draft.clientSecret } : {}),
    fields: { email: draft.email, name: draft.name, ...(draft.groups.trim() ? { groups: draft.groups } : {}) },
    groupNames: Object.fromEntries(Object.entries(draft.groupNames).filter(([, name]) => name.trim())),
  });
  const locked = connector.accounts > 0;
  return <div className="domain-body">
    <section>
      <h4>{t("Fournisseur")}</h4>
      <div aria-label={t("Fournisseur")} className="ds-segmented" role="radiogroup">{Object.entries(PRESETS).map(([id, item]) => <button aria-checked={draft.preset === id} className={draft.preset === id ? "active" : ""} key={id} onClick={() => choose(id as OidcPreset)} role="radio" type="button">{item.label}</button>)}</div>
      <ol className="storage-guide" key={draft.preset}>{preset.steps.map((step) => <li key={step}>{step}</li>)}</ol>
      <dl className="domain-dns"><div><dt>{t("Retour")}</dt><dd><code>{props.redirectUri}</code></dd></div></dl>
      <CopyButton label={t("Copier l’adresse de retour")} value={props.redirectUri} />
    </section>
    <section>
      <h4>{t("Connexion")}</h4>
      <div className="field-grid columns-2">
        <TextField hint={t("Affiché sur le bouton « Continuer avec… ».")} label={t("Nom")} maxLength={60} onChange={set("label")} value={draft.label} />
        <TextField disabled={locked} hint={locked ? t("Des comptes y sont liés : elle ne change plus.") : undefined} label={t("Adresse du fournisseur")} onChange={set("issuer")} placeholder={preset.hint} type="url" value={draft.issuer} />
        <TextField autoComplete="off" label={t("Identifiant client")} onChange={set("clientId")} value={draft.clientId} />
        <SecretField hint={t("Chiffré, et jamais renvoyé au navigateur.")} label={t("Secret client")} onChange={(clientSecret) => setDraft({ ...draft, clientSecret })} stored={connector.secretConfigured} value={draft.clientSecret} />
      </div>
      {!isNew && <ToggleField checked={draft.enabled} description={t("Arrêté, plus personne ne peut l’utiliser.")} label={t("Connecteur actif")} onChange={(enabled) => setDraft({ ...draft, enabled })} />}
    </section>
    <section>
      <h4>{t("Champs reçus")}</h4>
      {connector.lastSuccessAt && <p>{t("Dernière connexion réussie : {lastSuccessAt}. Reçu :", { lastSuccessAt: formatDate(connector.lastSuccessAt) })}{" "}{connector.receivedFields?.map((name) => <code className="oidc-field" key={name}>{name}</code>)}</p>}
      {more ? <div className="field-grid columns-2">
        <TextField label={t("E-mail")} onChange={set("email")} value={draft.email} />
        <TextField label={t("Nom")} onChange={set("name")} value={draft.name} />
        <TextField hint={t("Vide si le fournisseur n’envoie pas les groupes.")} label={t("Groupes")} onChange={set("groups")} value={draft.groups} />
        <TextField label={t("Portées demandées")} onChange={set("scopes")} value={draft.scopes} />
      </div> : <button className="ds-button secondary" onClick={() => setMore(true)} type="button">{t("Adapter les noms des champs")}</button>}
    </section>
    {Boolean(connector.seenGroups?.length) && <section>
      <h4>{t("Noms des groupes")}</h4>
      <p>{t("Pour les reconnaître dans les exceptions, surtout s’ils arrivent sous forme d’identifiants.")}</p>
      <div className="field-grid columns-2">{connector.seenGroups!.map((group) => <TextField key={group} label={group} maxLength={120} onChange={(event) => setDraft({ ...draft, groupNames: { ...draft.groupNames, [group]: event.target.value } })} placeholder={t("Nom lisible")} value={draft.groupNames[group] ?? ""} />)}</div>
    </section>}
    <footer>
      {props.onRemove && <ConfirmButton confirmLabel={t("Retirer ce connecteur")} disabled={props.busy} icon="trash" label={t("Retirer")} onConfirm={props.onRemove} variant="danger" />}
      {props.onCancel && <button className="ds-button secondary" onClick={props.onCancel} type="button">{t("Annuler")}</button>}
      {!isNew && <button className="ds-button secondary" disabled={props.busy || dirty} onClick={props.onCheck} type="button">{t("Vérifier l’adresse")}</button>}
      {!isNew && <button className="ds-button secondary" disabled={props.busy || dirty} onClick={() => window.location.assign(resolveApiUrl(`/v2/auth/oidc/${connector.id}/start?test=1`))} title={dirty ? t("Enregistrez d’abord.") : t("Ouvre la page de votre fournisseur, sans changer votre session.")} type="button">{t("Tester")}</button>}
      <button className="ds-button primary" disabled={props.busy || !dirty || !complete} onClick={save} type="button">{t("Enregistrer")}</button>
    </footer>
  </div>;
}
