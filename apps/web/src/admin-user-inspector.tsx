import { intlLocale, rich, t } from "./i18n";
import { useMemo, useState } from "react";
import type { AdminPermissionV2, LimitsV2, ParameterCatalogEntry } from "@s3aled/contracts";
import {
  adjustUserCredits,
  followDomain,
  removeUserTwoFactor,
  patchAdminUser,
  resetAdminUserPassword,
  type AccountTypeItem,
  type AdminUser,
} from "./control-api";
import { ControlNotice } from "./control-shell";
import { FieldGroup, InfoTip, SelectField, SizeField, TextField, ToggleField } from "./control-fields";
import { formatSize } from "./upload-model";
import { evaluatePasswordPolicy, friendlyApiError, type PasswordPolicy, type PublicUser } from "./upload-api";
import { SecretGenerator } from "./password-tools";
import { adminPermissionDescription, adminPermissionLabel, getPath, initials, round } from "./admin-utils";
import { ProfilePolicyFieldRow } from "./admin-profile-fields";

import { PARAMETER_CATALOG } from "@s3aled/contracts";
import { Icon } from "./components/icon";
import { ConfirmButton } from "./design/components";

export type LimitFieldDefinition = {
  key: keyof LimitsV2;
  label: string;
  title: string;
  subtitle: string;
  tooltip: string;
  description: string;
  section: "storage" | "activity" | "credits" | "permissions";
  kind: "bytes" | "number" | "money" | "boolean";
  nullable?: boolean;
};

export const LIMIT_FIELDS: LimitFieldDefinition[] = PARAMETER_CATALOG
  .filter((p) => p.scope === "profile" && (
    p.path.startsWith("limits.") || p.path.startsWith("defaultFinancialProfile.")
  ))
  .map((parameter) => ({
    key: parameter.id as keyof LimitsV2,
    label: parameter.title,
    title: parameter.title,
    subtitle: parameter.subtitle,
    tooltip: parameter.description ?? parameter.subtitle,
    description: parameter.description ?? parameter.subtitle,
    section: parameter.section as LimitFieldDefinition["section"],
    kind: parameter.type as LimitFieldDefinition["kind"],
    ...(parameter.nullable ? { nullable: true } : {}),
  }));

export function profileParameterHelp(field: { subtitle: string; tooltip: string }): string {
  if (!field.tooltip || field.tooltip === field.subtitle) return field.subtitle;
  if (!field.subtitle) return field.tooltip;
  return `${field.subtitle}\n\n${field.tooltip}`;
}

export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, " ")
    .trim();
}

export type ProfileCategoryLabel = string;

export const PROFILE_CATEGORY_ORDER: ProfileCategoryLabel[] = [
  t("Limites"),
  t("Dépôt"),
  t("Partage"),
  t("Crédits et quotas"),
  t("Interface"),
  t("Compte et notifications"),
  t("Automatisations"),
];

export function getProfileCategoryDisplayLabel(parameter: { section: string; path: string; id: string }): ProfileCategoryLabel {
  const p = `${parameter.section}.${parameter.path}.${parameter.id}`.toLowerCase();
  
  if (p.includes("credit") || p.includes("financial") || parameter.section === "credits") {
    return t("Crédits et quotas");
  }
  if (p.includes("sharing") || parameter.section === "permissions" || parameter.section === "sharing") {
    return t("Partage");
  }
  if (p.includes("interface") || parameter.section === "interface") {
    return t("Interface");
  }
  if (p.includes("customization") || parameter.section === "customization") {
    return t("Compte et notifications");
  }
  if (p.includes("automation") || parameter.section === "automations") {
    return t("Automatisations");
  }
  if (p.includes("upload") || parameter.section === "uploads") {
    return t("Dépôt");
  }
  return t("Limites");
}

export type ProfileOptionCandidate = {
  id: string;
  path: string;
  title: string;
  subtitle: string;
  tooltip: string;
  category: ProfileCategoryLabel;
  kind: "bytes" | "number" | "money" | "boolean" | "select" | "list" | "text" | "navigation";
  isLimit: boolean;
  limitKey?: keyof LimitsV2 | undefined;
  policyPath?: string | undefined;
  options?: readonly { value: string; label: string }[] | undefined;
  nullable?: boolean | undefined;
};

export const ALL_PROFILE_CANDIDATES: ProfileOptionCandidate[] = PARAMETER_CATALOG
  .filter((p) => p.scope === "profile")
  .map((p) => {
    const isLimit = p.path.startsWith("limits.") || p.path.startsWith("defaultFinancialProfile.");
    const category = getProfileCategoryDisplayLabel(p);
    return {
      id: p.id,
      path: p.path,
      title: p.title,
      subtitle: p.subtitle,
      tooltip: p.description ?? p.subtitle,
      category,
      kind: p.type as ProfileOptionCandidate["kind"],
      isLimit,
      limitKey: isLimit ? (p.id as keyof LimitsV2) : undefined,
      policyPath: !isLimit ? p.path.replace(/^profile\./u, "") : undefined,
      options: p.options,
      ...(p.nullable ? { nullable: true } : {}),
    };
  });

export function LimitOverrideRow(props: {
  field: LimitFieldDefinition;
  value: LimitsV2[keyof LimitsV2] | undefined;
  ceiling: LimitsV2[keyof LimitsV2];
  base: LimitsV2[keyof LimitsV2];
  profile: LimitsV2[keyof LimitsV2] | undefined;
  effective: LimitsV2[keyof LimitsV2] | undefined;
  source: string;
  advanced: boolean;
  onChange(value: LimitsV2[keyof LimitsV2] | undefined): void;
  onInherit(): void;
}) {
  const custom = props.value !== undefined;
  const display = (value: LimitsV2[keyof LimitsV2] | undefined) =>
    value === null
      ? t("Illimité")
      : props.field.kind === "bytes" && typeof value === "number"
        ? formatSize(value)
        : props.field.kind === "money" && typeof value === "number"
          ? `${round(value / 1_000_000, 6)}`
          : typeof value === "boolean"
            ? value
              ? t("Autorisé")
              : t("Interdit")
            : String(value ?? "—");

  const editorValue = props.value ?? props.effective;

  const updateNumber = (raw: string) => {
    if (props.field.nullable && raw === "") props.onChange(null);
    else {
      const parsed = Number(raw);
      props.onChange(
        props.field.kind === "bytes"
          ? Math.round(parsed * 1024 ** 3)
          : props.field.kind === "money"
            ? Math.round(parsed * 1_000_000)
            : Math.round(parsed),
      );
    }
  };

  const numericMaximum =
    typeof props.ceiling === "number"
      ? props.field.kind === "bytes"
        ? props.ceiling / 1024 ** 3
        : props.field.kind === "money"
          ? props.ceiling / 1_000_000
          : props.ceiling
      : undefined;

  return (
    <div className={`limit-override-row ${custom ? "custom" : "inherited"}`}>
      <header>
        <span>
          <b>
            {props.field.label}
            {props.field.description ? (
              <InfoTip label={props.field.label}>
                {profileParameterHelp(props.field)}
              </InfoTip>
            ) : null}
          </b>
          <small>{props.source === "PROFILE" ? t("Exception utilisateur · héritage du profil : {effective}", { effective: display(props.effective) }) : t("Exception utilisateur · héritage du socle : {effective}", { effective: display(props.effective) })}</small>
        </span>
        <button
          onClick={props.onInherit}
          type="button"
        >
          {t("Supprimer")}
        </button>
      </header>
      {custom &&
        (props.field.kind === "boolean" ? (
          <ToggleField
            checked={Boolean(editorValue)}
            compact
            description={t("Dérogation appliquée uniquement à ce compte pour « {label} ».", { label: props.field.label })}
            disabled={props.ceiling === false}
            label={props.field.label}
            onLabel={t("Autorisé")}
            offLabel={t("Interdit")}
            onChange={(value) => props.onChange(value)}
          />
        ) : props.field.kind === "bytes" ? (
          <SizeField
            hideLabel
            hint={t("Valeur commune maximale : {ceiling}", { ceiling: display(props.ceiling) })}
            label={props.field.label}
            {...(typeof props.ceiling === "number" ? { max: props.ceiling } : {})}
            min={0}
            nullable={props.field.nullable}
            onChange={(bytes) => props.onChange(bytes as LimitsV2[keyof LimitsV2])}
            placeholder={props.field.nullable ? t("Illimité") : undefined}
            value={typeof editorValue === "number" ? editorValue : null}
          />
        ) : (
          <TextField
            hideLabel
            hint={t("Valeur commune maximale : {ceiling}", { ceiling: display(props.ceiling) })}
            label={props.field.label}
            unit={props.field.kind === "money" ? t("crédits") : undefined}
            max={numericMaximum}
            min={0}
            onChange={(event) => updateNumber(event.target.value)}
            step={props.field.kind === "number" ? 1 : 0.001}
            type="number"
            value={
              editorValue === null
                ? ""
                : props.field.kind === "money" &&
                    typeof editorValue === "number"
                  ? round(editorValue / 1_000_000, 6)
                  : String(editorValue ?? "")
            }
          />
        ))}
      <div className="limit-effective">
        <b>{display(props.value)}</b>
        <small>{t("Valeur de l’exception")}</small>
      </div>
      {props.advanced && (
        <dl>
          <div>
            <dt>{t("Valeur commune maximale")}</dt>
            <dd>{display(props.ceiling)}</dd>
          </div>
          <div>
            <dt>{t("Socle")}</dt>
            <dd>{display(props.base)}</dd>
          </div>
          <div>
            <dt>{t("Profil")}</dt>
            <dd>
              {props.profile === undefined ? t("Hérité") : display(props.profile)}
            </dd>
          </div>
          <div>
            <dt>{t("Utilisateur")}</dt>
            <dd>{custom ? display(props.value) : t("Hérité")}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}

export function PolicyOverrideRow(props: {
  candidate: ProfileOptionCandidate;
  value: unknown;
  effective: unknown;
  onChange(value: unknown): void;
  onInherit(): void;
}) {
  const custom = props.value !== undefined;
  const editorValue = props.value ?? props.effective;
  const displayValue = (val: unknown) =>
    typeof val === "boolean"
      ? val
        ? t("Autorisé")
        : t("Interdit")
      : val === null || val === undefined
        ? t("Non défini")
        : String(val);

  return (
    <div className={`limit-override-row ${custom ? "custom" : "inherited"}`}>
      <header>
        <span>
          <b>
            {props.candidate.title}
            {props.candidate.tooltip ? (
              <InfoTip label={props.candidate.title}>
                {props.candidate.tooltip}
              </InfoTip>
            ) : null}
          </b>
          <small>
            {t("Exception utilisateur ({category}) · Valeur effective : {effective}", { category: props.candidate.category, effective: displayValue(props.effective) })}
          </small>
        </span>
        <button onClick={props.onInherit} type="button">
          {t("Revenir à l’héritage")}
        </button>
      </header>
      {custom && (
        props.candidate.kind === "boolean" ? (
          <ToggleField
            checked={Boolean(editorValue)}
            compact
            description={props.candidate.subtitle}
            label={props.candidate.title}
            onChange={(val) => props.onChange(val)}
            onLabel={t("Autorisé")}
            offLabel={t("Interdit")}
          />
        ) : props.candidate.options ? (
          <SelectField
            hideLabel
            label={props.candidate.title}
            onChange={(event) => props.onChange(event.target.value)}
            value={String(editorValue ?? "")}
          >
            {props.candidate.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </SelectField>
        ) : (
          <TextField
            hideLabel
            label={props.candidate.title}
            onChange={(event) => props.onChange(event.target.value)}
            value={String(editorValue ?? "")}
          />
        )
      )}
      <div className="limit-effective">
        <b>{displayValue(props.value)}</b>
        <small>{t("Valeur de l’exception")}</small>
      </div>
    </div>
  );
}

export function UserInspector(props: {
  user: AdminUser;
  accountTypes: AccountTypeItem[];
  passwordPolicy: PasswordPolicy;
  onUpdated(user: AdminUser): void;
  onToast(message: string): void;
}) {
  const [displayName, setDisplayName] = useState(props.user.displayName);
  const [email, setEmail] = useState(props.user.email ?? "");
  const [role, setRole] = useState(props.user.role);
  const [accountTypeId, setAccountTypeId] = useState(props.user.accountTypeId);
  const [expiresAt, setExpiresAt] = useState(
    props.user.accountExpiresAt?.slice(0, 10) ?? "",
  );
  const [permissions, setPermissions] = useState<AdminPermissionV2[]>(
    props.user.adminPermissions,
  );
  const [overrides, setOverrides] = useState<Partial<LimitsV2>>(() =>
    structuredClone(props.user.limitOverrides),
  );
  const [policyOverrides, setPolicyOverrides] = useState<Record<string, unknown>>(() =>
    structuredClone(props.user.policyOverrides ?? {}),
  );
  const [addKey, setAddKey] = useState("");
  const [creditDirection, setCreditDirection] = useState<"ADD" | "SUBTRACT" | "SET">("ADD");
  const [creditAmount, setCreditAmount] = useState(0);
  const [reason, setReason] = useState(t("Ajustement manuel"));
  const [resetSecret, setResetSecret] = useState("");
  const [forceSecretChange, setForceSecretChange] = useState(true);
  const [busy, setBusy] = useState(false);

  const [exceptionSearchQuery, setExceptionSearchQuery] = useState("");
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);

  const availableCandidates = useMemo(
    () =>
      ALL_PROFILE_CANDIDATES.filter((candidate) =>
        candidate.isLimit
          ? overrides[candidate.limitKey!] === undefined
          : policyOverrides[candidate.policyPath!] === undefined,
      ),
    [overrides, policyOverrides],
  );

  const activeCandidates = useMemo(
    () =>
      ALL_PROFILE_CANDIDATES.filter((candidate) =>
        candidate.isLimit
          ? overrides[candidate.limitKey!] !== undefined
          : policyOverrides[candidate.policyPath!] !== undefined,
      ),
    [overrides, policyOverrides],
  );

  const searchResults = useMemo(() => {
    const q = normalizeSearchText(exceptionSearchQuery);
    if (!q) return availableCandidates;
    const words = q.split(/\s+/);
    return availableCandidates.filter((candidate) => {
      const haystack = normalizeSearchText(
        `${candidate.title} ${candidate.subtitle} ${candidate.tooltip} ${candidate.category} ${candidate.id} ${candidate.path}`,
      );
      return words.every((word) => haystack.includes(word));
    });
  }, [availableCandidates, exceptionSearchQuery]);

  const groupedSearchResults = useMemo(() => {
    const groups: Array<{ category: ProfileCategoryLabel; candidates: ProfileOptionCandidate[] }> = [];
    for (const category of PROFILE_CATEGORY_ORDER) {
      const items = searchResults.filter((c) => c.category === category);
      if (items.length > 0) {
        groups.push({ category, candidates: items });
      }
    }
    return groups;
  }, [searchResults]);

  const groupedActiveCandidates = useMemo(() => {
    const groups: Array<{ category: ProfileCategoryLabel; candidates: ProfileOptionCandidate[] }> = [];
    for (const category of PROFILE_CATEGORY_ORDER) {
      const items = activeCandidates.filter((c) => c.category === category);
      if (items.length > 0) {
        groups.push({ category, candidates: items });
      }
    }
    return groups;
  }, [activeCandidates]);

  const patch = async (value: Record<string, unknown>) => {
    setBusy(true);
    try {
      const { user } = await patchAdminUser(props.user.id, value);
      props.onUpdated({ ...props.user, ...user });
      props.onToast(t("Compte mis à jour."));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setBusy(false);
    }
  };

  const giveBackToDomain = async () => {
    setBusy(true);
    try {
      const { user } = await followDomain(props.user.id);
      props.onUpdated({ ...props.user, ...user });
      setAccountTypeId(user.accountTypeId);
      props.onToast(t("Le compte suit la règle de son domaine."));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setBusy(false);
    }
  };

  const adjust = async () => {
    setBusy(true);
    try {
      const result = await adjustUserCredits(
        props.user.id,
        creditDirection === "SET"
          ? Math.round(creditAmount * 1_000_000)
          : (creditDirection === "SUBTRACT" ? -1 : 1) * Math.round(creditAmount * 1_000_000),
        reason,
        creditDirection,
      );
      const balanceAfterMicros = (result as { entry?: { balanceAfterMicros?: number } })?.entry?.balanceAfterMicros;
      if (typeof balanceAfterMicros === "number") {
        props.onUpdated({ ...props.user, creditBalanceMicros: balanceAfterMicros });
      }
      props.onToast(t("Crédits ajustés."));
      setCreditAmount(0);
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setBusy(false);
    }
  };

  const dropTwoFactor = async () => {
    setBusy(true);
    try { await removeUserTwoFactor(props.user.id); props.onUpdated({ ...props.user, twoFactorEnabled: false }); props.onToast(t("Double authentification désactivée pour ce compte.")); }
    catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(false); }
  };

  const resetPassword = async () => {
    setBusy(true);
    try {
      await resetAdminUserPassword(props.user.id, resetSecret, forceSecretChange);
      setResetSecret("");
      props.onToast(t("Secret du compte réinitialisé."));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setBusy(false);
    }
  };

  const togglePermission = (permission: AdminPermissionV2) =>
    setPermissions((current) =>
      current.includes(permission)
        ? current.filter((item) => item !== permission)
        : [...current, permission],
    );

  const saveOverrides = () => patch({
    limits: overrides,
    clearLimitOverrides: Object.keys(props.user.limitOverrides ?? {}).filter(
      (k) => !Object.prototype.hasOwnProperty.call(overrides, k),
    ),
    policyOverrides,
  });

  return (
    <section className="user-inspector paper">
      <header>
        <span className="avatar large">{initials(props.user.displayName)}</span>
        <span>
          <h3>{props.user.displayName}</h3>
          <p>
            @{props.user.username} · {props.user.accountTypeId}
          </p>
        </span>
        <button
          className={props.user.status === "ACTIVE" ? "danger" : ""}
          disabled={busy}
          onClick={() =>
            void patch({
              status: props.user.status === "ACTIVE" ? "DISABLED" : "ACTIVE",
              ...(props.user.status === "ACTIVE"
                ? { disabledReason: t("Désactivation depuis l’administration") }
                : {}),
            })
          }
          type="button"
        >
          {props.user.status === "ACTIVE" ? t("Désactiver") : t("Réactiver")}
        </button>
      </header>
      <FieldGroup title={t("Profil")}>
        <TextField
          label={t("Nom affiché")}
          onChange={(event) => setDisplayName(event.target.value)}
          value={displayName}
        />
        <TextField
          label={t("E-mail")}
          onChange={(event) => setEmail(event.target.value)}
          value={email}
        />
        <button
          className="inline-primary secondary"
          disabled={
            busy ||
            (displayName === props.user.displayName &&
              email === (props.user.email ?? ""))
          }
          onClick={() => void patch({ displayName, email: email || null })}
          type="button"
        >
          {t("Enregistrer le profil")}
        </button>
      </FieldGroup>
      <FieldGroup title={t("Accès et rôle")}>
        <SelectField
          label={t("Rôle")}
          onChange={(event) =>
            setRole(event.target.value as PublicUser["role"])
          }
          value={role}
        >
          <option value="USER">{t("Utilisateur")}</option>
          <option value="ADMIN">{t("Administrateur délégué")}</option>
          <option value="SUPERADMIN">{t("Superadministrateur")}</option>
        </SelectField>
        <SelectField
          label={t("Profil de compte")}
          onChange={(event) => setAccountTypeId(event.target.value)}
          value={accountTypeId}
        >
          {props.accountTypes.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </SelectField>
        {props.user.role === "USER" && props.user.email && <div className="profile-origin span-2">
          <span>{props.user.profileSource === "DOMAIN"
            ? <>{props.user.domainId === "*" ? rich(t("Profil donné par la règle de <0>Tous les autres domaines</0>{domainExceptionId}.", { domainExceptionId: props.user.domainExceptionId && t(", par une de ses exceptions") }), [(text) => <b>{text}</b>]) : rich(t("Profil donné par la règle de <0>{domainId}</0>{domainExceptionId}.", { domainId: props.user.domainId, domainExceptionId: props.user.domainExceptionId && t(", par une de ses exceptions") }), [(text) => <b>{text}</b>])}</>
            : t("Profil choisi à la main : la règle du domaine ne le change pas.")}</span>
          {props.user.profileSource !== "DOMAIN" && <button className="ds-button secondary" disabled={busy} onClick={() => void giveBackToDomain()} type="button">{t("Suivre la règle du domaine")}</button>}
        </div>}
        <TextField
          label={t("Expiration du compte")}
          onChange={(event) => setExpiresAt(event.target.value)}
          type="date"
          value={expiresAt}
        />
        <button
          className="inline-primary secondary"
          disabled={
            busy ||
            (role === props.user.role &&
              accountTypeId === props.user.accountTypeId &&
              expiresAt === (props.user.accountExpiresAt?.slice(0, 10) ?? ""))
          }
          onClick={() =>
            void patch({
              role,
              accountTypeId,
              accountExpiresAt: expiresAt
                ? new Date(`${expiresAt}T23:59:59.000Z`).toISOString()
                : null,
              ...(role === "ADMIN" ? { adminPermissions: permissions } : {}),
            })
          }
          type="button"
        >
          {t("Appliquer les accès")}
        </button>
        {role === "ADMIN" && (
          <div className="permission-grid span-2">
            {(
              [
                "DASHBOARD_VIEW",
                "AUDIT_VIEW",
                "NOTIFICATIONS_VIEW",
                "NOTIFICATIONS_PROCESS",
                "MAINTENANCE_RUN",
              ] as AdminPermissionV2[]
            ).map((permission) => (
              <ToggleField
                checked={permissions.includes(permission)}
                description={adminPermissionDescription(permission)}
                key={permission}
                label={adminPermissionLabel(permission)}
                onChange={() => togglePermission(permission)}
              />
            ))}
          </div>
        )}
      </FieldGroup>
      <FieldGroup
        title={t("Dérogations et limites")}
        description={t("Recherchez un paramètre disponible dans les profils pour ajouter une exception personnalisée à ce compte.")}
      >
        <div className="user-exception-search-container span-2">
          <div className="search-input-wrapper">
            <TextField
              autoComplete="off"
              label={t("Rechercher une option à déroger")}
              onBlur={() => setTimeout(() => setShowSearchDropdown(false), 250)}
              onChange={(event) => {
                setExceptionSearchQuery(event.target.value);
                setShowSearchDropdown(true);
              }}
              onFocus={() => setShowSearchDropdown(true)}
              placeholder={t("Ex: stockage, taille fichier, expiration, solde...")}
              value={exceptionSearchQuery}
            />
            {exceptionSearchQuery ? (
              <button
                className="clear-search-btn"
                onClick={() => setExceptionSearchQuery("")}
                type="button"
              >
                <Icon name="close" />
              </button>
            ) : null}
          </div>

          {showSearchDropdown && (
            <div className="user-exception-dropdown paper">
              {groupedSearchResults.length === 0 ? (
                <div className="dropdown-empty">
                  {t("Aucune option disponible trouvée pour « {exceptionSearchQuery} ».", { exceptionSearchQuery })}
                </div>
              ) : (
                groupedSearchResults.map((group) => (
                  <div className="dropdown-category-group" key={group.category}>
                    <div className="dropdown-category-header">{group.category}</div>
                    {group.candidates.map((candidate) => (
                      <div className="dropdown-item" key={candidate.id}>
                        <div className="item-info">
                          <div className="item-header">
                            <strong className="item-title">{candidate.title}</strong>
                            {candidate.tooltip ? (
                              <InfoTip label={candidate.title}>
                                {candidate.tooltip}
                              </InfoTip>
                            ) : null}
                          </div>
                          <p className="item-subtitle">{candidate.subtitle}</p>
                        </div>
                        <button
                          className="add-exception-btn"
                          onClick={() => {
                            if (candidate.isLimit) {
                              const initialValue =
                                props.user.effectiveLimits?.[candidate.limitKey!] ??
                                props.user.profileLimits?.[candidate.limitKey!] ??
                                props.user.baseLimits?.[candidate.limitKey!] ??
                                (candidate.kind === "boolean" ? false : 0);
                              setOverrides((current) => ({
                                ...current,
                                [candidate.limitKey!]: initialValue,
                              }));
                            } else {
                              const initialValue =
                                props.user.effectivePolicies?.[candidate.policyPath!] ??
                                (candidate.kind === "boolean" ? false : "");
                              setPolicyOverrides((current) => ({
                                ...current,
                                [candidate.policyPath!]: initialValue,
                              }));
                            }
                            setExceptionSearchQuery("");
                            setShowSearchDropdown(false);
                          }}
                          type="button"
                        >
                          <Icon name="plus" />{t("Ajouter l’exception")}
                        </button>
                      </div>
                    ))}
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <div className="limit-override-list span-2">
          {groupedActiveCandidates.length === 0 ? (
            <div className="empty-overrides-notice">
              <p>{t("Aucune dérogation personnalisée appliquée à ce compte.")}</p>
              <small>{t("Utilisez l’outil de recherche ci-dessus pour ajouter une dérogation spécifique.")}</small>
            </div>
          ) : (
            groupedActiveCandidates.map((group) => (
              <div className="active-override-category-section" key={group.category}>
                <div className="active-override-category-header">
                  <span>{group.category}</span>
                </div>
                {group.candidates.map((candidate) => {
                  if (candidate.isLimit) {
                    const limitField = LIMIT_FIELDS.find((f) => f.key === candidate.limitKey);
                    if (!limitField) return null;
                    const effective = props.user.effectiveLimits?.[limitField.key];
                    const ceiling = props.user.ceilingLimits?.[limitField.key] ?? null;
                    const base = props.user.baseLimits?.[limitField.key] ?? null;
                    const profile = props.user.profileLimits?.[limitField.key];
                    const source = props.user.limitSources?.[limitField.key] ?? "BASE";
                    return (
                      <LimitOverrideRow
                        advanced={false}
                        base={base}
                        ceiling={ceiling}
                        effective={effective}
                        field={limitField}
                        key={candidate.id}
                        onChange={(value) =>
                          setOverrides((current) => ({
                            ...current,
                            [limitField.key]: value,
                          }))
                        }
                        onInherit={() =>
                          setOverrides((current) => {
                            const next = { ...current };
                            delete next[limitField.key];
                            return next;
                          })
                        }
                        profile={profile}
                        source={source}
                        value={overrides[limitField.key]}
                      />
                    );
                  }
                  return (
                    <PolicyOverrideRow
                      candidate={candidate}
                      effective={props.user.effectivePolicies?.[candidate.policyPath!]}
                      key={candidate.id}
                      onChange={(value) =>
                        setPolicyOverrides((current) => ({
                          ...current,
                          [candidate.policyPath!]: value,
                        }))
                      }
                      onInherit={() =>
                        setPolicyOverrides((current) => {
                          const next = { ...current };
                          delete next[candidate.policyPath!];
                          return next;
                        })
                      }
                      value={policyOverrides[candidate.policyPath!]}
                    />
                  );
                })}
              </div>
            ))
          )}
        </div>

        <button
          className="inline-primary secondary span-2"
          disabled={busy}
          onClick={() => void saveOverrides()}
          type="button"
        >
          {t("Enregistrer les dérogations")}
        </button>
      </FieldGroup>
      {props.user.passwordless ? <FieldGroup title={t("Connexion")} description={t("Ce compte se connecte avec son entreprise : il n’a pas de mot de passe ici.")}><></></FieldGroup> : <FieldGroup
        title={t("Réinitialiser le secret")}
        description={t("Créez un secret conforme à la politique puis transmettez-le par un canal sûr.")}
      >
        <TextField
          autoComplete="new-password"
          label={t("Nouveau secret temporaire")}
          onChange={(event) => setResetSecret(event.target.value)}
          type="password"
          value={resetSecret}
        />
        <ToggleField
          checked={forceSecretChange}
          description={t("Le compte devra choisir un nouveau secret à sa prochaine connexion.")}
          label={t("Imposer le changement à la connexion")}
          onChange={setForceSecretChange}
        />
        <SecretGenerator
          onGenerate={(secret) => setResetSecret(secret)}
          policy={props.passwordPolicy}
          username={props.user.username}
        />
        <button
          className="inline-primary secondary span-2"
          disabled={busy || !evaluatePasswordPolicy(props.passwordPolicy, resetSecret).accepted}
          onClick={() => void resetPassword()}
          type="button"
        >
          {t("Réinitialiser le secret")}
        </button>
        {props.user.twoFactorEnabled && <div className="profile-origin span-2">
          <span>{t("Double authentification active. Si la personne a perdu son téléphone et ses codes, désactivez-la.")}</span>
          <ConfirmButton confirmLabel={t("Désactiver")} disabled={busy} label={t("Désactiver la double authentification")} onConfirm={() => void dropTwoFactor()} variant="danger" />
        </div>}
      </FieldGroup>}
      <FieldGroup
        title={t("Crédits")}
        description={t("Le solde, les réservations et le disponible sont actualisés après chaque opération. Toute modification est journalisée.")}
      >
        <div className="credit-balance-summary span-2">
          <div className="credit-balance-card primary">
            <span>{t("Solde total")}</span>
            <strong>{formatAdminCredit(props.user.creditBalanceMicros)}</strong>
            <small>{t("Crédits attribués au compte")}</small>
          </div>
          <div className="credit-balance-card">
            <span>{t("Disponible")}</span>
            <strong>{formatAdminCredit(props.user.creditBalanceMicros - props.user.creditReservedMicros)}</strong>
            <small>{t("Utilisable immédiatement")}</small>
          </div>
          <div className="credit-balance-card reserved">
            <span>{t("Réservé")}</span>
            <strong>{formatAdminCredit(props.user.creditReservedMicros)}</strong>
            <small>{t("Bloqué par des opérations actives")}</small>
          </div>
        </div>
        <SelectField
          label={t("Opération")}
          onChange={(event) => setCreditDirection(event.target.value as "ADD" | "SUBTRACT" | "SET")}
          value={creditDirection}
        >
          <option value="ADD">{t("Ajouter des crédits")}</option>
          <option value="SUBTRACT">{t("Diminuer les crédits")}</option>
          <option value="SET">{t("Définir le solde exact")}</option>
        </SelectField>
        <TextField
          label={creditDirection === "SET" ? t("Nouveau solde") : t("Montant")}
          unit={t("crédits")}
          min={0}
          onChange={(event) => setCreditAmount(Number(event.target.value))}
          step="0.000001"
          type="number"
          value={creditAmount}
        />
        <TextField
          label={t("Motif")}
          onChange={(event) => setReason(event.target.value)}
          value={reason}
        />
        <button
          className="inline-primary secondary"
          disabled={busy || creditAmount < 0 || reason.trim().length < 3 || (creditDirection !== "SET" && creditAmount === 0) || (creditDirection === "SUBTRACT" && creditAmount * 1_000_000 > props.user.creditBalanceMicros - props.user.creditReservedMicros) || (creditDirection === "SET" && creditAmount * 1_000_000 < props.user.creditReservedMicros)}
          onClick={() => void adjust()}
          type="button"
        >
          {creditDirection === "ADD" ? t("Ajouter au solde") : creditDirection === "SUBTRACT" ? t("Diminuer le disponible") : t("Définir le solde")}
        </button>
      </FieldGroup>
    </section>
  );
}

function formatAdminCredit(valueMicros: number) {
  return (valueMicros / 1_000_000).toLocaleString(intlLocale(), {
    maximumFractionDigits: 2,
  });
}
