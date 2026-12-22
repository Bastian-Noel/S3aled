import { intlLocale, t } from "./i18n";
import { PageTabs } from "./design/page-tabs";
import { useEffect, useState } from "react";
import { ServerValue } from "./design/server-value";
import {
  SETTINGS_CATALOG,
  groupParams,
  groupText,
  isLimitParam,
  paramText,
  settingText,
  tabGroups,
  type InterfacePolicyV2,
  type LimitsV2,
  type SettingsLocale,
} from "@s3aled/contracts";
import {
  deleteAccountType,
  saveAccountType,
  saveAdminSection,
  type AccountTypeItem,
  type AdminSectionKey,
  type AdminSettings,
  type AdminState,
} from "./control-api";
import { SaveBar } from "./control-shell";
import { FieldGroup, SectionTitle, TextField, ToggleField } from "./control-fields";
import { friendlyApiError } from "./upload-api";
import { getPath, setPath } from "./admin-utils";
import { profileParamFieldKey, profileParamPolicyNamespace } from "./catalog-ui-helpers";
import { AutomationCurrency, COMMON_RULES, InheritedRules, ProfileAutomationEditor } from "./admin-automations";
import { adminConfigSpecs, type FieldSpec } from "./admin-config-catalog";
import { ProfileNavigationEditor } from "./admin-profile-navigation";
import { ProfileLimitRow, ProfilePolicyFieldRow, profilePolicyFieldVisible } from "./admin-profile-fields";
import { LIMIT_FIELDS, type LimitFieldDefinition } from "./admin-user-inspector";
import { Icon } from "./components/icon";
import { ConfirmButton } from "./design/components";

export type ProfileTab =
  | "limits"
  | "interface"
  | "uploads"
  | "sharing"
  | "credits"
  | "customization"
  | "automations";

export const profileTabs: Array<{ id: ProfileTab; label: string }> = [
  ...SETTINGS_CATALOG.tabs
    .filter((tab) => tab.scope === "profile")
    .sort((left, right) => left.order - right.order)
    .map((tab) => ({
      id: tab.id.replace(/^profile\./u, "") as ProfileTab,
      label: settingText(tab.label, SETTINGS_CATALOG.fallbackLocale),
    })),
];

export type ProfilePolicyProperty =
  | "featureFlags"
  | "interfacePolicy"
  | "uploadPolicy"
  | "sharingPolicy"
  | "creditAutomation"
  | "userCustomization"
  | "financialProfile";

export type ProfileOrganizedItem =
  | { kind: "limit"; key: keyof LimitsV2 }
  | {
      kind: "policy";
      property: ProfilePolicyProperty;
      endpoint: AdminSectionKey;
      field: FieldSpec;
    }
  | { kind: "navigation" };

export interface ProfileOrganizedGroup {
  title: string;
  description?: string;
  items: ProfileOrganizedItem[];
}

export function profilePolicyItem(
  specification:
    | "features"
    | "interface"
    | "uploads"
    | "sharing"
    | "automation"
    | "customization"
    | "financial",
  property: ProfilePolicyProperty,
  path: string,
): ProfileOrganizedItem {
  const spec = adminConfigSpecs[specification];
  const field = spec?.groups
    .flatMap((group) => group.fields)
    .find((candidate) => candidate.path === path)
    ?? Object.values(adminConfigSpecs)
      .filter((candidate) => candidate.property === property)
      .flatMap((candidate) => candidate.groups)
      .flatMap((group) => group.fields)
      .find((candidate) => candidate.path === path);
  if (!field)
    throw new Error(t("Paramètre de profil introuvable : {specification}.{path}", { specification, path }));
  const endpoint = spec?.endpoint ?? Object.values(adminConfigSpecs).find((candidate) => candidate.property === property)!.endpoint;
  return { kind: "policy", property, endpoint, field };
}

export const profileLimitItem = (key: keyof LimitsV2): ProfileOrganizedItem => ({
  kind: "limit",
  key,
});

export function buildDynamicProfileGroups(
  tabKey: Exclude<ProfileTab, "automations">,
  locale: SettingsLocale = SETTINGS_CATALOG.fallbackLocale,
): ProfileOrganizedGroup[] {
  const catalogTabId = `profile.${tabKey}`;
  const groups = tabGroups(catalogTabId);

  return groups.map((group) => {
    const text = groupText(group, locale);
    const params = groupParams(group.id);
    const items = params.map((param): ProfileOrganizedItem => {
      if (param.component === "navigation") {
        return { kind: "navigation" };
      }
      if (isLimitParam(param)) {
        const key = profileParamFieldKey(param) as keyof LimitsV2;
        return { kind: "limit", key };
      }
      const ns = profileParamPolicyNamespace(param);
      const property = (ns ?? "interfacePolicy") as ProfilePolicyProperty;
      const specKey = param.section as keyof typeof adminConfigSpecs;
      const endpoint: AdminSectionKey = adminConfigSpecs[specKey]?.endpoint ?? "upload-policy";
      const pText = paramText(param, locale);
      const field: FieldSpec = {
        path: profileParamFieldKey(param),
        label: pText.title,
        description: pText.description,
        kind: param.type as FieldSpec["kind"],
        ...(param.nullable !== undefined ? { nullable: param.nullable } : {}),
        ...(param.options !== undefined
          ? {
              options: param.options.map((o) => ({
                value: o.value,
                label: o.label.fr,
              })),
            }
          : {}),
      };
      return { kind: "policy", property, endpoint, field };
    });

    return {
      title: text.title,
      description: text.description,
      items,
    };
  });
}

export function ProfileTypesAdmin(props: {
  state: AdminState;
  onState(state: AdminState): void;
  onToast(message: string): void;
}) {
  const settings = props.state.settings!;
  const [selectedId, setSelectedId] = useState("GLOBAL");
  const [tab, setTab] = useState<ProfileTab>("limits");
  const profile =
    props.state.accountTypes.find((item) => item.id === selectedId) ?? null;
  const [draft, setDraft] = useState<AccountTypeItem | null>(
    profile ? structuredClone(profile) : null,
  );
  const [globalDraft, setGlobalDraft] = useState<AdminSettings>(() =>
    structuredClone(settings),
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(profile ? structuredClone(profile) : null);
  }, [
    profile?.id,
    profile?.label,
    profile?.description,
    profile?.enabled,
    profile?.limits,
    profile?.policies,
    profile?.automationRules,
    profile?.disabledDefaultRuleIds,
  ]);

  useEffect(() => {
    setGlobalDraft(structuredClone(settings));
  }, [settings.updatedAt]);

  const isGlobal = selectedId === "GLOBAL";
  const source = isGlobal ? settings : profile;
  const current = isGlobal ? globalDraft : draft;
  const dirty = JSON.stringify(current) !== JSON.stringify(source);

  // The setting search asks for a sub-tab (limits, uploads…) before scrolling to the field.
  useEffect(() => {
    const onTab = (event: Event) => {
      const wanted = (event as CustomEvent<string>).detail;
      if (profileTabs.some((item) => item.id === wanted)) setTab(wanted as ProfileTab);
    };
    window.addEventListener("s3aled:settings-tab", onTab);
    return () => window.removeEventListener("s3aled:settings-tab", onTab);
  }, []);

  const selectProfile = (id: string) => {
    setSelectedId(id);
    setTab("limits");
  };

  const builtIn = (id: string) => id === "ADMIN" || id === "STANDARD";
  const removeProfile = async () => {
    if (!draft || builtIn(draft.id)) return;
    setSaving(true);
    try {
      await deleteAccountType(draft.id);
      props.onState({
        ...props.state,
        accountTypes: props.state.accountTypes.filter(
          (item) => item.id !== draft.id,
        ),
      });
      setSelectedId("GLOBAL");
      props.onToast(t("Profil « {label} » supprimé.", { label: draft.label }));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      if (isGlobal) {
        const sections: Array<[AdminSectionKey, keyof AdminSettings]> = [
          ["default-limits", "defaultTransferLimits"],
          ["default-financial-profile", "defaultFinancialProfile"],
          ["interface", "interfacePolicy"],
          ["upload-policy", "uploadPolicy"],
          ["sharing-policy", "sharingPolicy"],
          ["features", "featureFlags"],
          ["credit-automation", "creditAutomation"],
          ["customization", "userCustomization"],
          ["default-automations", "defaultAutomationRules"],
        ];
        let next = settings;
        for (const [endpoint, property] of sections)
          if (
            JSON.stringify(globalDraft[property]) !==
            JSON.stringify(settings[property])
          )
            next = await saveAdminSection(endpoint, globalDraft[property]);
        props.onState({ ...props.state, settings: next });
        setGlobalDraft(structuredClone(next));
        props.onToast(t("Paramètres globaux enregistrés."));
      } else if (draft) {
        const { accountType } = await saveAccountType(draft);
        props.onState({
          ...props.state,
          accountTypes: props.state.accountTypes.map((item) =>
            item.id === accountType.id ? accountType : item,
          ),
        });
        setDraft(structuredClone(accountType));
        props.onToast(t("Profil enregistré."));
      }
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setSaving(false);
    }
  };

  const setProfileLimit = (
    key: keyof LimitsV2,
    value: LimitsV2[keyof LimitsV2] | undefined,
  ) =>
    setDraft((valueDraft: AccountTypeItem | null) => {
      if (!valueDraft) return valueDraft;
      const limits = { ...valueDraft.limits };
      if (value === undefined) delete limits[key];
      else (limits as Record<string, unknown>)[key] = value;
      return {
        ...valueDraft,
        limits,
        effectiveLimits: { ...settings.defaultTransferLimits, ...limits },
      };
    });

  const setPolicyValue = (
    property: ProfilePolicyProperty,
    path: string,
    value: unknown,
  ) => {
    if (property === "financialProfile") {
      if (isGlobal)
        setGlobalDraft((valueDraft: AdminSettings) => ({
          ...valueDraft,
          defaultFinancialProfile: setPath(
            structuredClone(valueDraft.defaultFinancialProfile),
            path,
            value,
          ) as typeof valueDraft.defaultFinancialProfile,
        }));
      else
        setDraft((valueDraft: AccountTypeItem | null) =>
          valueDraft
            ? {
                ...valueDraft,
                financialProfile: setPath(
                  structuredClone(valueDraft.financialProfile ?? settings.defaultFinancialProfile),
                  path,
                  value,
                ) as import("@s3aled/contracts").FinancialProfileV2,
              }
            : null,
        );
      return;
    }
    if (isGlobal)
      setGlobalDraft((valueDraft: AdminSettings) => ({
        ...valueDraft,
        [property]: setPath(
          structuredClone(valueDraft[property]),
          path,
          value,
        ),
      }));
    else
      setDraft((valueDraft: AccountTypeItem | null) =>
        valueDraft
          ? {
              ...valueDraft,
              policies: {
                ...valueDraft.policies,
                [property]: setPath(
                  structuredClone(valueDraft.policies[property]),
                  path,
                  value,
                ),
              },
            }
          : null,
      );
  };

  const inheritPolicyValue = (
    property: ProfilePolicyProperty,
    path: string,
  ) => {
    if (!draft) return;
    if (property === "financialProfile") {
      if (!draft.financialProfile) return;
      const financialProfile = { ...(draft.financialProfile as unknown as Record<string, unknown>) };
      delete financialProfile[path];
      if (Object.keys(financialProfile).length === 0) {
        const { financialProfile: _fp, ...rest } = draft;
        void _fp;
        setDraft(rest as typeof draft);
      } else {
        setDraft({
          ...draft,
          financialProfile: financialProfile as unknown as import("@s3aled/contracts").FinancialProfileV2,
        });
      }
      return;
    }
    const policy = structuredClone(draft.policies[property]) as Record<
      string,
      unknown
    >;
    delete policy[path];
    setDraft({
      ...draft,
      policies: { ...draft.policies, [property]: policy },
    });
  };

  const effectivePolicy = (property: ProfilePolicyProperty) => {
    if (property === "financialProfile")
      return (isGlobal
        ? (globalDraft.defaultFinancialProfile as unknown as Record<string, unknown>)
        : {
            ...settings.defaultFinancialProfile,
            ...(draft?.financialProfile ?? {}),
          } as Record<string, unknown>);
    return (isGlobal
      ? globalDraft[property]
      : {
          ...settings[property],
          ...(draft?.policies[property] ?? {}),
        }) as Record<string, unknown>;
  };

  const policyOverrides = (property: ProfilePolicyProperty) => {
    if (property === "financialProfile")
      return draft?.financialProfile
        ? (draft.financialProfile as unknown as Record<string, unknown>)
        : ({} as Record<string, unknown>);
    return draft
      ? (draft.policies[property] as Record<string, unknown>)
      : ({} as Record<string, unknown>);
  };

  const organizedGroups =
    tab === "automations" ? [] : buildDynamicProfileGroups(tab);

  const uploadFilterMode = String(
    getPath(effectivePolicy("uploadPolicy"), "fileFilterMode") ?? "DISABLED",
  );

  /** A rule of the profile that replaces a common one: shown with the common rules, not among the profile's own. */
  const isCommonRule = (rule: { id: string }) => settings.defaultAutomationRules.some((common) => common.id === rule.id);

  const protectedProfile = isGlobal || selectedId === "ADMIN";
  const profileOrder = [
    ...["STANDARD", "ADMIN"].map((id) => props.state.accountTypes.find((entry) => entry.id === id)).filter((entry): entry is AccountTypeItem => Boolean(entry)),
    ...props.state.accountTypes.filter((entry) => !builtIn(entry.id)).sort((left, right) => left.label.localeCompare(right.label, intlLocale())),
  ];
  const createProfile = async (label: string) => {
    const base = label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "PROFIL";
    let id = base.length < 2 ? `P_${base}` : base;
    for (let index = 2; props.state.accountTypes.some((entry) => entry.id === id); index += 1) id = `${base}_${index}`;
    const template = props.state.accountTypes.find((entry) => entry.id === "STANDARD");
    setSaving(true);
    try {
      // Starts empty: every value is inherited from the defaults until customised.
      const response = await saveAccountType({
        id,
        label: label.trim(),
        description: "",
        role: "USER",
        enabled: true,
        limits: {},
        policies: { featureFlags: {}, uploadPolicy: {}, sharingPolicy: {}, interfacePolicy: {}, userCustomization: {}, creditAutomation: {} },
        automationRules: [],
        ...(template?.financialProfile ? { financialProfile: template.financialProfile } : {}),
      } as unknown as AccountTypeItem);
      props.onState({ ...props.state, accountTypes: [...props.state.accountTypes, response.accountType] });
      selectProfile(id);
      props.onToast(t("Profil « {label} » créé : il hérite de toutes les valeurs par défaut.", { label: label.trim() }));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="control-section profile-admin">
      <SectionTitle
        title={t("Profils de comptes")}
        description={t("Les valeurs communes s’appliquent à chaque compte. Standard et Administrateur n’enregistrent que leurs différences.")}
      />
      <div className="account-type-tabs profile-main-tabs">
        <button
          className={isGlobal ? "active" : ""}
          onClick={() => selectProfile("GLOBAL")}
          type="button"
        >
          <b>{t("Valeurs par défaut")}</b>
          <small>{t("Appliquées à tous les comptes")}</small>
        </button>
        {profileOrder.map((item) => {
          const id = item.id;
          return item ? (
            <button
              className={selectedId === id ? "active" : ""}
              key={id}
              onClick={() => selectProfile(id)}
              type="button"
            >
              <b>{id === "ADMIN" ? t("Administrateur") : item.label}</b>
              <small>
                {t("{count} personnalisation(s)", { count: Object.keys(item.limits).length +
                  (Object.values(item.policies) as Array<Record<string, unknown> | undefined>).reduce(
                    (sum, policy) => sum + (policy ? Object.keys(policy).length : 0),
                    0,
                  ) +
                  (item.automationRules ?? []).length + (item.disabledDefaultRuleIds ?? []).length })}
              </small>
            </button>
          ) : null;
        })}
        <NewProfileBlock busy={saving} onCreate={(label) => void createProfile(label)} />
      </div>
      {!isGlobal && draft && (
        <section className="profile-identity paper">
          <div>
            <span className="eyebrow mono">{t("PROFIL {id}", { id: draft.id })}</span>
            <TextField
              disabled={protectedProfile}
              label={t("Nom du profil")}
              onChange={(event) =>
                setDraft({ ...draft, label: event.target.value })
              }
              value={draft.label}
            />
            <TextField
              label={t("Description")}
              onChange={(event) =>
                setDraft({ ...draft, description: event.target.value })
              }
              value={draft.description}
            />
          </div>
          <div className="profile-actions">
            <ToggleField
              checked={draft.enabled}
              description={t("Empêche toute nouvelle attribution lorsqu’il est désactivé.")}
              label={t("Profil disponible")}
              onChange={(enabled) => setDraft({ ...draft, enabled })}
            />
            {builtIn(draft.id) ? (
              <small className="profile-builtin-note">{t("Profil intégré : il ne peut pas être supprimé.")}</small>
            ) : (
              <ConfirmButton
                confirmLabel={t("Confirmer la suppression")}
                disabled={saving}
                icon="trash"
                label={t("Supprimer le profil")}
                onConfirm={() => void removeProfile()}
                variant="danger"
              />
            )}
          </div>
        </section>
      )}
      <PageTabs active={tab} label={t("Réglages du profil")} onChange={(id) => setTab(id as ProfileTab)} tabs={profileTabs.map((item) => ({ id: item.id, label: item.label }))} />
      {organizedGroups.map((group) => (
        <FieldGroup
          description={group.description}
          key={group.title}
          title={group.title}
        >
          {group.items
            .filter(
              (item) =>
                item.kind !== "policy" ||
                profilePolicyFieldVisible(
                  item.endpoint,
                  item.field,
                  uploadFilterMode,
                ),
            )
            .map((item) => {
              if (item.kind === "navigation") {
                const policy = effectivePolicy("interfacePolicy");
                const overrides = policyOverrides("interfacePolicy");
                return (
                  <ProfileNavigationEditor
                    embedded
                    global={isGlobal}
                    inherited={
                      !isGlobal &&
                      !Object.prototype.hasOwnProperty.call(
                        overrides,
                        "navigation",
                      )
                    }
                    key="navigation"
                    onChange={(navigation) =>
                      setPolicyValue(
                        "interfacePolicy",
                        "navigation",
                        navigation,
                      )
                    }
                    onInherit={() =>
                      inheritPolicyValue("interfacePolicy", "navigation")
                    }
                    defaultAuthenticatedPage={policy.defaultAuthenticatedPage as InterfacePolicyV2["defaultAuthenticatedPage"]}
                    onDefaultAuthenticatedPageChange={(page) =>
                      setPolicyValue("interfacePolicy", "defaultAuthenticatedPage", page)
                    }
                    value={
                      (policy.navigation ?? []) as InterfacePolicyV2["navigation"]
                    }
                  />
                );
              }
              if (item.kind === "limit") {
                const field = LIMIT_FIELDS.find(
                  (candidate: LimitFieldDefinition) => candidate.key === item.key,
                )!;
                const k = field.key as keyof LimitsV2;
                // How many links may stay open only matters where creating them is allowed.
                const right = k === "maxActiveFileRequests" ? "canCreateFileRequests" : k === "maxActiveGuestPasses" ? "canCreateGuestPasses" : null;
                if (right && !(isGlobal ? globalDraft.defaultTransferLimits[right] : draft?.limits[right] ?? settings.defaultTransferLimits[right])) return null;
                return isGlobal ? (
                  <ServerValue key={`limit-${k}`} path={`defaultTransferLimits.${k}`}><ProfileLimitRow
                    base={globalDraft.defaultTransferLimits[k]}
                    ceiling={globalDraft.globalLimitCeilings[k]}
                    field={field}
                    isBase
                    isCeiling={false}
                    onChange={(value) =>
                      value !== undefined &&
                      setGlobalDraft({
                        ...globalDraft,
                        defaultTransferLimits: {
                          ...globalDraft.defaultTransferLimits,
                          [k]: value,
                        },
                      })
                    }
                    value={globalDraft.defaultTransferLimits[k]}
                  /></ServerValue>
                ) : draft ? (
                  <ProfileLimitRow
                    base={settings.defaultTransferLimits[k]}
                    ceiling={settings.globalLimitCeilings[k]}
                    field={field}
                    isBase={false}
                    isCeiling={false}
                    key={`limit-${k}`}
                    onChange={(value) => setProfileLimit(k, value)}
                    value={draft.limits[k]}
                  />
                ) : null;
              }
              const policy = effectivePolicy(item.property);
              const overrides = policyOverrides(item.property);
              const row = (
                <ProfilePolicyFieldRow
                  field={item.field}
                  global={isGlobal}
                  key={`${item.property}-${item.field.path}`}
                  onChange={(path, value) =>
                    setPolicyValue(item.property, path, value)
                  }
                  onInherit={(path) =>
                    inheritPolicyValue(item.property, path)
                  }
                  overrides={overrides}
                  policy={policy}
                />
              );
              return isGlobal ? <ServerValue key={`${item.property}-${item.field.path}`} path={`${item.property}.${item.field.path}`}>{row}</ServerValue> : row;
            })}
        </FieldGroup>
      ))}
      {tab === "automations" && <AutomationCurrency value={settings.creditCatalog.currency}>
        {isGlobal ? (
          <ProfileAutomationEditor
            key={COMMON_RULES}
            onChange={(defaultAutomationRules) => setGlobalDraft({ ...globalDraft, defaultAutomationRules })}
            profileId={COMMON_RULES}
            rules={globalDraft.defaultAutomationRules}
          />
        ) : (
          draft && <>
            <InheritedRules
              common={settings.defaultAutomationRules}
              disabled={draft.disabledDefaultRuleIds ?? []}
              key={`common-${draft.id}`}
              onChange={(automationRules, disabledDefaultRuleIds) => setDraft({ ...draft, automationRules, disabledDefaultRuleIds })}
              profileId={profile ? draft.id : null}
              rules={draft.automationRules ?? []}
            />
            <ProfileAutomationEditor
              key={draft.id}
              onChange={(own) => setDraft({ ...draft, automationRules: [...own, ...(draft.automationRules ?? []).filter(isCommonRule)] })}
              profileId={profile ? draft.id : null}
              rules={(draft.automationRules ?? []).filter((rule) => !isCommonRule(rule))}
            />
          </>
        )}
      </AutomationCurrency>}
      <SaveBar
        dirty={dirty}
        onReset={() =>
          isGlobal
            ? setGlobalDraft(structuredClone(settings))
            : setDraft(profile ? structuredClone(profile) : null)
        }
        onSave={() => void save()}
        saving={saving}
      />
    </div>
  );
}

/** "+" block next to the profile tabs: one click opens a name field, Enter creates the profile. */
function NewProfileBlock(props: { busy: boolean; onCreate(label: string): void }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const submit = () => {
    if (!label.trim()) return;
    props.onCreate(label);
    setLabel("");
    setOpen(false);
  };
  if (!open)
    return (
      <button aria-label={t("Créer un profil")} className="profile-new-block" data-cursor="add" data-cursor-label={t("Nouveau profil")} onClick={() => setOpen(true)} type="button">
        <Icon name="plus" />
        <small>{t("Nouveau profil")}</small>
      </button>
    );
  return (
    <form className="profile-new-block is-open" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <input
        aria-label={t("Nom du nouveau profil")}
        autoFocus
        maxLength={60}
        onBlur={() => { if (!label.trim()) setOpen(false); }}
        onChange={(event) => setLabel(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Escape") { setLabel(""); setOpen(false); } }}
        placeholder={t("Nom du profil")}
        value={label}
      />
      <button aria-label={t("Créer")} className="ds-button primary" disabled={props.busy || !label.trim()} type="submit"><Icon name="check" /></button>
    </form>
  );
}
