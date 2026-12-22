import { intlLocale, t, tn } from "./i18n";
import { useEffect, useMemo, useState } from "react";
import type { AdminPermissionV2 } from "@s3aled/contracts";
import { OidcAdmin } from "./admin-oidc";
import { DomainsAdmin, PendingSignups } from "./admin-domains";
import { PageTabs, usePageTab } from "./design/page-tabs";
import {
  createAdminUser,
  loadAdminUsers,
  loadDomains,
  loadOidc,
  type OidcOverview,
  type MailDomain,
  type PendingSignup,
  type AdminState,
  type AdminUser,
} from "./control-api";
import { SectionTitle, SelectField, TextField, ToggleField } from "./control-fields";
import { adminValueLabels } from "./i18n-catalog";
import { SecretGenerator } from "./password-tools";
import { evaluatePasswordPolicy, friendlyApiError, type PublicUser } from "./upload-api";
import { formatSize } from "./upload-model";
import { initials } from "./admin-utils";
import { UserInspector } from "./admin-user-inspector";
import { Icon } from "./components/icon";
import { DataTableHeader, useDataTable, type TableColumn } from "./design/data-table";

const USER_COLUMNS: TableColumn<AdminUser>[] = [
  {
    key: "user", label: t("Utilisateur"), width: "minmax(230px, 1.4fr)", hideable: false,
    sortValue: (user) => user.displayName,
    render: (user) => (
      <>
        <i className="avatar">{initials(user.displayName)}</i>
        <i>
          <b>{user.displayName}</b>
          <small>@{user.username}{user.email ? ` · ${user.email}` : ""}</small>
        </i>
      </>
    ),
  },
  { key: "role", label: t("Rôle"), width: "0.65fr", sortValue: (user) => adminValueLabels[user.role] ?? user.role, render: (user) => adminValueLabels[user.role] ?? user.role },
  { key: "storage", label: t("Stockage"), width: "0.7fr", sortValue: (user) => user.storageUsedBytes, render: (user) => formatSize(user.storageUsedBytes) },
  {
    key: "balance", label: t("Solde"), width: "0.6fr", sortValue: (user) => user.creditBalanceMicros,
    render: (user) => (Math.round(user.creditBalanceMicros / 10_000) / 100 || 0).toLocaleString(intlLocale(), { maximumFractionDigits: 2 }),
  },
  {
    key: "status", label: t("État"), width: "0.65fr", sortValue: (user) => user.status,
    render: (user) => <><i className={`status-dot ${user.status.toLowerCase()}`} />{adminValueLabels[user.status] ?? user.status}</>,
  },
];

const NO_EMAIL = t("(aucune)");
const domainOf = (user: AdminUser) => user.email?.split("@")[1] ?? NO_EMAIL;
const expired = (user: AdminUser) => Boolean(user.accountExpiresAt && new Date(user.accountExpiresAt) <= new Date());

export function UsersAdmin(props: {
  state: AdminState;
  onState(state: AdminState): void;
  onToast(message: string): void;
}) {
  const [tab, setTab] = usePageTab(["liste", "domaines", "oidc"], "users");
  const [oidc, setOidc] = useState<OidcOverview>({ redirectUri: "", items: [], rescueAccountId: null });
  const [filters, setFilters] = useState({ domain: "", profile: "", signIn: "", status: "" });
  const [domains, setDomains] = useState<MailDomain[]>([]);
  const [signups, setSignups] = useState<PendingSignup[]>([]);
  const [canMail, setCanMail] = useState(true);
  useEffect(() => {
    void loadOidc().then(setOidc).catch((caught) => props.onToast(friendlyApiError(caught)));
    void loadDomains().then((result) => { setDomains(result.items); setSignups(result.signups); setCanMail(result.mailReady); }).catch((caught) => props.onToast(friendlyApiError(caught)));
  }, []);
  const refreshUsers = () => void loadAdminUsers().then(({ items }) => props.onState({ ...props.state, users: items })).catch(() => undefined);
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const users = useMemo(
    () =>
      props.state.users.filter((user) =>
        `${user.displayName} ${user.username} ${user.email ?? ""}`
          .toLowerCase()
          .includes(query.toLowerCase()) &&
        (!filters.domain || domainOf(user) === filters.domain) &&
        (!filters.profile || user.accountTypeId === filters.profile) &&
        (!filters.signIn || (filters.signIn === "PASSWORD" ? !user.passwordless : filters.signIn === "TWO_FACTOR" ? Boolean(user.twoFactorEnabled) : user.linkedConnectors.includes(filters.signIn))) &&
        (!filters.status || (filters.status === "EXPIRED" ? expired(user) : filters.status === "ACTIVE" ? user.status === "ACTIVE" && !expired(user) : user.status === filters.status)),
      ),
    [props.state.users, query, filters],
  );
  const domainNames = [...new Set(props.state.users.map(domainOf))].filter((name) => name !== NO_EMAIL).sort();
  const filtering = Object.values(filters).some(Boolean);
  const filter = (key: keyof typeof filters, label: string, all: string, options: Array<[string, string]>) => (
    <SelectField label={label} onChange={(event) => setFilters({ ...filters, [key]: event.target.value })} value={filters[key]}>
      <option value="">{all}</option>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </SelectField>
  );

  const table = useDataTable("accounts", USER_COLUMNS, users, { trailing: "20px" });
  const selected =
    props.state.users.find((user) => user.id === selectedId) ?? null;

  return (
    <div className="control-section">
      <SectionTitle
        title={t("Comptes")}
        description={t("Créez, désactivez ou ajustez un compte. Les limites effectives combinent le type de compte et ses exceptions.")}
        action={tab === "liste" &&
          <button
            className="section-action"
            onClick={() => setCreateOpen((open) => !open)}
            type="button"
          >
            {createOpen ? t("Fermer") : t("Créer un compte")}
          </button>
        }
      />
      <PageTabs active={tab} label={t("Comptes")} onChange={setTab} tabs={[
        { id: "liste", label: t("Liste"), ...(signups.length ? { badge: signups.length } : {}) },
        { id: "domaines", label: t("Domaines"), description: t("Qui peut ouvrir un compte selon son adresse e-mail, et avec quel profil.") },
        { id: "oidc", label: t("Connexion OIDC"), description: t("La connexion avec le compte de l’entreprise : Microsoft, Google, Okta, Keycloak ou autre.") },
      ]} />
      {tab === "oidc" && <OidcAdmin onOverview={setOidc} onToast={props.onToast} overview={oidc} users={props.state.users} />}
      {tab === "domaines" && <DomainsAdmin domains={domains} mailReady={canMail} onAccountsMoved={refreshUsers} onDomains={(items) => { setDomains(items); void loadOidc().then(setOidc).catch(() => undefined); }} oidc={oidc} onToast={props.onToast} profiles={props.state.accountTypes} />}
      {tab === "liste" && <>
      <PendingSignups items={signups} onDecided={(id, approved) => { setSignups(signups.filter((item) => item.id !== id)); if (approved) refreshUsers(); }} onToast={props.onToast} />
      {createOpen && (
        <CreateUserForm
          state={props.state}
          onCreated={(user) => {
            props.onState({
              ...props.state,
              users: [user, ...props.state.users],
            });
            setCreateOpen(false);
            props.onToast(t("Compte créé."));
          }}
          onToast={props.onToast}
        />
      )}
      <div className="table-toolbar">
        <TextField
          aria-label={t("Rechercher un compte")}
          label={t("Rechercher")}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Nom, identifiant ou e-mail")}
          value={query}
        />
        <span>
          {tn(users.length, "{count} compte || {count} comptes", { count: users.length })}
        </span>
      </div>
      <div className="account-filters">
        {filter("domain", t("Domaine"), t("Tous"), [...domainNames.map((name): [string, string] => [name, name]), [NO_EMAIL, t("Sans adresse")]])}
        {filter("profile", t("Profil"), t("Tous"), props.state.accountTypes.map((item) => [item.id, item.label]))}
        {filter("signIn", t("Connexion"), t("Toutes"), [["PASSWORD", t("Mot de passe")], ["TWO_FACTOR", t("Double authentification")], ...oidc.items.map((item): [string, string] => [item.id, item.label])])}
        {filter("status", t("État"), t("Tous"), [["ACTIVE", t("Actif")], ["DISABLED", t("Désactivé")], ["EXPIRED", t("Expiré")]])}
        {filtering && <button className="ds-button secondary" onClick={() => setFilters({ domain: "", profile: "", signIn: "", status: "" })} type="button">{t("Effacer")}</button>}
      </div>
      <div className="admin-table user-table">
        <DataTableHeader className="table-head" table={table} trailing={<span />} />
        {table.rows.map((user) => (
          <button
            className={selectedId === user.id ? "selected" : ""}
            key={user.id}
            onClick={() =>
              setSelectedId(user.id === selectedId ? null : user.id)
            }
            style={{ gridTemplateColumns: table.gridTemplate }}
            type="button"
          >
            {table.visible.map((column) => <span key={column.key}>{column.render(user)}</span>)}
            <span><Icon name="chevron-right" /></span>
          </button>
        ))}
      </div>
      {selected && (
        <UserInspector
          accountTypes={props.state.accountTypes}
          passwordPolicy={props.state.config.constraints.password}
          key={selected.id}
          onUpdated={(user) =>
            props.onState({
              ...props.state,
              users: props.state.users.map((item) =>
                item.id === user.id ? user : item,
              ),
            })
          }
          onToast={props.onToast}
          user={selected}
        />
      )}
      </>}
    </div>
  );
}

export function CreateUserForm(props: {
  state: AdminState;
  onCreated(user: AdminUser): void;
  onToast(message: string): void;
}) {
  const [form, setForm] = useState({
    username: "",
    displayName: "",
    email: "",
    password: "",
    sendWelcomeEmail: false,
    generatedSecretKind: "PASSPHRASE" as "CLASSIC" | "PASSPHRASE",
    role: "USER" as PublicUser["role"],
    accountTypeId:
      props.state.accountTypes.find((item) => item.id === "STANDARD")?.id ??
      props.state.accountTypes[0]?.id ??
      "STANDARD",
    initialCredit: 0,
  });
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      const { user } = await createAdminUser({
        username: form.username,
        displayName: form.displayName,
        ...(form.email ? { email: form.email } : {}),
        password: form.sendWelcomeEmail ? "" : form.password,
        sendWelcomeEmail: form.sendWelcomeEmail,
        ...(form.sendWelcomeEmail
          ? { generatedSecretKind: form.generatedSecretKind }
          : {}),
        role: form.role,
        accountTypeId: form.accountTypeId,
        initialCreditMicros: Math.round(form.initialCredit * 1_000_000),
        accountExpiresAt: null,
        ...(form.role === "ADMIN"
          ? { adminPermissions: ["DASHBOARD_VIEW"] as AdminPermissionV2[] }
          : {}),
      });
      props.onCreated(user);
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setBusy(false);
    }
  };

  const smtpReady = Boolean(props.state.settings?.smtp.enabled);
  const secretValid = evaluatePasswordPolicy(
    props.state.config.constraints.password,
    form.password,
  ).accepted;

  return (
    <section className="create-user-panel paper">
      <h3>{t("Nouveau compte")}</h3>
      <div className="field-grid columns-3">
        <TextField
          label={t("Nom affiché")}
          onChange={(event) =>
            setForm({ ...form, displayName: event.target.value })
          }
          value={form.displayName}
        />
        <TextField
          label={t("Identifiant")}
          onChange={(event) =>
            setForm({ ...form, username: event.target.value })
          }
          value={form.username}
        />
        <TextField
          label={t("E-mail facultatif")}
          onChange={(event) =>
            setForm({
              ...form,
              email: event.target.value,
              ...(!event.target.value ? { sendWelcomeEmail: false } : {}),
            })
          }
          type="email"
          value={form.email}
        />
        <ToggleField
          checked={form.sendWelcomeEmail}
          description={t("Le serveur génère et envoie le secret sans l’afficher à l’administrateur.")}
          disabled={!smtpReady || !form.email}
          label={t("Envoyer l’accès par e-mail")}
          onChange={(sendWelcomeEmail) =>
            setForm({ ...form, sendWelcomeEmail })
          }
        />
        {!form.sendWelcomeEmail && (
          <>
            <div className="generated-password">
              <TextField
                label={t("Secret temporaire")}
                onChange={(event) =>
                  setForm({ ...form, password: event.target.value })
                }
                type="password"
                value={form.password}
              />
            </div>
            <SecretGenerator
              onGenerate={(password, generatedSecretKind) =>
                setForm({ ...form, password, generatedSecretKind })
              }
              policy={props.state.config.constraints.password}
              username={form.username}
            />
          </>
        )}
        {form.sendWelcomeEmail &&
          props.state.config.constraints.password.mode === "BOTH" && (
            <SelectField
              hint={t("Le secret reste invisible dans l’administration et est envoyé uniquement au destinataire.")}
              label={t("Type de secret généré")}
              onChange={(event) =>
                setForm({
                  ...form,
                  generatedSecretKind: event.target.value as "CLASSIC" | "PASSPHRASE",
                })
              }
              value={form.generatedSecretKind}
            >
              <option value="PASSPHRASE">{t("Phrase secrète")}</option>
              <option value="CLASSIC">{t("Mot de passe classique")}</option>
            </SelectField>
          )}
        <SelectField
          label={t("Rôle")}
          onChange={(event) =>
            setForm({ ...form, role: event.target.value as PublicUser["role"] })
          }
          value={form.role}
        >
          <option value="USER">{t("Utilisateur")}</option>
          <option value="ADMIN">{t("Administrateur délégué")}</option>
          <option value="SUPERADMIN">{t("Superadministrateur")}</option>
        </SelectField>
        <SelectField
          label={t("Profil de compte")}
          onChange={(event) =>
            setForm({ ...form, accountTypeId: event.target.value })
          }
          value={form.accountTypeId}
        >
          {props.state.accountTypes
            .filter((item) => item.enabled)
            .map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
        </SelectField>
        <TextField
          label={t("Crédit initial")}
          unit={t("crédits")}
          min={0}
          onChange={(event) =>
            setForm({ ...form, initialCredit: Number(event.target.value) })
          }
          type="number"
          value={form.initialCredit}
        />
      </div>
      <button
        className="inline-primary"
        disabled={
          busy ||
          !form.username ||
          !form.displayName ||
          (!form.sendWelcomeEmail && !secretValid)
        }
        onClick={() => void create()}
        type="button"
      >
        {busy
          ? t("Création…")
          : form.sendWelcomeEmail
            ? t("Créer et envoyer l’accès")
            : t("Créer le compte")}
      </button>
    </section>
  );
}
