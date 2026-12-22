import { intlLocale, t } from "./i18n";
import { PageTabs, usePageTab } from "./design/page-tabs";
import { ServerValue } from "./design/server-value";
import { useState, type ReactNode } from "react";
import type { InterfacePolicyV2 } from "@s3aled/contracts";
import { saveAdminSection, testAdminSmtp, type AdminSectionKey, type AdminSettings, type StorageSummary } from "./control-api";
import { ControlNotice, SaveBar } from "./control-shell";
import { FieldGroup, InfoTip, SectionTitle, SelectField, SizeField, TextField, ToggleField } from "./control-fields";
import { friendlyApiError, resolveApiUrl } from "./upload-api";
import { adminConfigSpecs, CONFIG_TABS, type FieldSpec } from "./admin-config-catalog";
import { appPalettes, isAppPalette } from "./app-shell";
import { getPath, parseList, parseTiers, round, setPath, stripReadOnlySmtp } from "./admin-utils";
import { BrandAssetPicker, BrandAssetPreview } from "./admin-branding";
import { FileFilterModeControl } from "./admin-profile-fields";
import { Icon } from "./components/icon";
import { ChipsField } from "./design/chips-field";
import { ArrivalButton } from "./admin-profile-navigation";
import { ConfirmButton } from "./design/components";
import { pricingPresetFor } from "./pricing-presets";

export function InterfaceAdmin(props: {
  settings: AdminSettings;
  onSettings(settings: AdminSettings): void;
  onToast(message: string): void;
}) {
  const source = props.settings.interfacePolicy;
  const [draft, setDraft] = useState<InterfacePolicyV2>(() =>
    structuredClone(source),
  );
  const [saving, setSaving] = useState(false);
  const [dragged, setDragged] = useState<number | null>(null);

  const labels = {
    UPLOAD: t("Envoyer"),
    TRANSFERS: t("Mes partages"),
    RECEIVE: t("Recevoir"),
    ACCOUNT: t("Mon compte"),
  } as const;

  const arrivalNavigationId =
    draft.defaultAuthenticatedPage === "FILES" || draft.defaultAuthenticatedPage === "CREDITS"
      ? "ACCOUNT"
      : draft.defaultAuthenticatedPage;

  const move = (from: number, to: number) => {
    if (to < 0 || to >= draft.navigation.length || from === to) return;
    const navigation = [...draft.navigation];
    const [item] = navigation.splice(from, 1);
    navigation.splice(to, 0, item!);
    setDraft({ ...draft, navigation });
  };

  const save = async () => {
    setSaving(true);
    try {
      const settings = await saveAdminSection("interface", {
        ...draft,
      });
      props.onSettings(settings);
      setDraft(structuredClone(settings.interfacePolicy));
      props.onToast(t("Interface utilisateur enregistrée."));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="control-section">
      <SectionTitle
        title={t("Interface utilisateur")}
        description={t("Ordonnez les pages et contrôlez les options réellement proposées à tous les utilisateurs. Les profils peuvent ensuite restreindre ces choix.")}
      />
      <FieldGroup
        title={t("Navigation")}
        description={t("Glissez les pages ou utilisez les flèches. Le bouton rempli indique la page ouverte après connexion. Les permissions backend restent prioritaires.")}
      >
        <div className="navigation-editor span-2">
          {draft.navigation.map((item, index) => (
            <div
              draggable
              key={item.id}
              onDragEnd={() => setDragged(null)}
              onDragOver={(event) => event.preventDefault()}
              onDragStart={() => setDragged(index)}
              onDrop={() => {
                if (dragged !== null) move(dragged, index);
                setDragged(null);
              }}
            >
              <span className="drag-handle" aria-hidden="true">
                <Icon name="grip" />
              </span>
              <span>
                <b>{labels[item.id]}</b>
                <small>{t("Page de navigation")}</small>
              </span>
              <ToggleField
                checked={item.visible}
                description={t("Afficher dans le header.")}
                label={item.visible ? t("Visible") : t("Masquée")}
                onChange={(visible) =>
                  setDraft({
                    ...draft,
                    navigation: draft.navigation.map((entry) =>
                      entry.id === item.id ? { ...entry, visible } : entry,
                    ),
                  })
                }
              />
              <span className="nav-order-actions" aria-label={t("Réordonner")}>
                <button
                  aria-label={t("Monter {labels}", { labels: labels[item.id] })}
                  disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                  type="button"
                ><Icon name="arrow-up" /></button>
                <i aria-hidden="true" />
                <button
                  aria-label={t("Descendre {labels}", { labels: labels[item.id] })}
                  disabled={index === draft.navigation.length - 1}
                  onClick={() => move(index, index + 1)}
                  type="button"
                ><Icon name="arrow-down" /></button>
              </span>
              <ArrivalButton label={labels[item.id]} onSelect={() => setDraft({ ...draft, defaultAuthenticatedPage: item.id as InterfacePolicyV2["defaultAuthenticatedPage"] })} selected={arrivalNavigationId === item.id} />
            </div>
          ))}
        </div>
      </FieldGroup>
      <FieldGroup
        title={t("Ajout de fichiers")}
        description={t("Le sélecteur de dossier disparaît réellement lorsqu’il est désactivé. Le presse-papiers demande une permission navigateur.")}
      >
        <ToggleField
          checked={draft.allowDragAndDrop}
          description={t("Accepter les fichiers déposés dans la zone d’envoi.")}
          label={t("Glisser-déposer")}
          onChange={(allowDragAndDrop) =>
            setDraft({ ...draft, allowDragAndDrop })
          }
        />
        <ToggleField
          checked={draft.allowClipboardPaste}
          description={t("Accepter les fichiers copiés après autorisation.")}
          label={t("Coller depuis le presse-papiers")}
          onChange={(allowClipboardPaste) =>
            setDraft({ ...draft, allowClipboardPaste })
          }
        />
      </FieldGroup>
      <SaveBar
        dirty={JSON.stringify(draft) !== JSON.stringify(source)}
        onReset={() => setDraft(structuredClone(source))}
        onSave={() => void save()}
        saving={saving}
      />
    </div>
  );
}

export function ConfigEditor(props: {
  settings: AdminSettings;
  spec: (typeof adminConfigSpecs)[string];
  storageProvider?: StorageSummary["provider"] | undefined;
  /** Navigation id, when it differs from the endpoint. */
  page?: string;
  /** Tabs that are not part of this form (backups inside Exploitation). */
  extraTabs?: Array<{ id: string; label: string; description?: string; after?: boolean; content: ReactNode; holds?(field: string): boolean }>;
  /** Shown inside another page's tab: no title nor tabs of its own. */
  embedded?: boolean;
  mainTabLabel?: string;
  onSettings(settings: AdminSettings): void;
  onToast(message: string): void;
}) {
  const source = props.settings[props.spec.property];
  const [draft, setDraft] = useState<unknown>(() => structuredClone(source));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const page = props.page ?? props.spec.endpoint;
  const layout = CONFIG_TABS[page] ?? [{ id: "reglages", label: props.mainTabLabel ?? props.spec.title, groups: [] }];
  const tabOf = (group: string) => (layout.find((item) => item.groups.includes(group)) ?? layout.at(-1)!).id;
  const before = (props.extraTabs ?? []).filter((item) => !item.after);
  const after = (props.extraTabs ?? []).filter((item) => item.after);
  const tabs = [...before, ...layout, ...after];
  const [tab, setTab] = usePageTab(tabs.map((item) => item.id), page, props.embedded ? undefined : (id) => {
    const elsewhere = props.extraTabs?.find((item) => item.holds?.(id));
    if (elsewhere) return elsewhere.id;
    const group = props.spec.groups.find((item) => item.fields.some((field) => id.endsWith(`.${field.path}`)));
    return group && tabOf(group.title);
  });
  const extra = props.extraTabs?.find((item) => item.id === tab);


  const dirty = JSON.stringify(draft) !== JSON.stringify(source);

  const update = (path: string, value: unknown) =>
    setDraft((current: unknown) =>
      setPath(structuredClone(current), path, value),
    );

  const save = async () => {
    setSaving(true);
    try {
      const payload =
        props.spec.endpoint === "smtp" ? stripReadOnlySmtp(draft) : draft;
      const settings = await saveAdminSection(props.spec.endpoint, payload);
      props.onSettings(settings);
      setDraft(structuredClone(settings[props.spec.property]));
      props.onToast(t("{title} enregistré.", { title: props.spec.title }));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setSaving(false);
    }
  };

  const testSmtp = async () => {
    setTesting(true);
    try {
      const result = await testAdminSmtp();
      props.onToast(t("Connexion SMTP valide · {latencyMs} ms.", { latencyMs: result.latencyMs }));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setTesting(false);
    }
  };

  const visible = (field: FieldSpec) => {
    if (props.spec.endpoint === "pwa" && field.path === "iconUrl")
      return getPath(draft, "iconSource") === "URL";
    if (props.spec.endpoint === "credits") {
      const displayMode = getPath(draft, "displayMode");
      if (["tokenName", "tokenSymbol", "microsPerToken"].includes(field.path))
        return displayMode === "TOKENS";
    }
    if (props.spec.endpoint !== "upload-policy") return true;
    const mode = getPath(draft, "fileFilterMode");
    if (field.path.startsWith("allowed")) return mode === "ALLOW";
    if (field.path.startsWith("blocked")) return mode === "BLOCK";
    return true;
  };

  return (
    <div className="control-section">
      {!props.embedded && <SectionTitle
        title={props.spec.title}
        description={props.spec.description}
        action={
          props.spec.endpoint === "smtp" ? (
            <button
              className="inline-primary secondary"
              disabled={testing || dirty}
              onClick={() => void testSmtp()}
              type="button"
            >
              {testing ? t("Test…") : t("Tester la connexion")}
            </button>
          ) : undefined
        }
      />}
      <PageTabs active={tab} label={props.spec.title} onChange={setTab} tabs={tabs.map(({ id, label, description }) => ({ id, label, description }))} />
      {extra?.content}
      {!extra && <>
      {props.spec.endpoint === "smtp" &&
        Boolean(getPath(draft, "passwordConfigured")) && (
          <ControlNotice tone="success" title={t("Secret déjà configuré")}>
            {t("Le secret est chiffré dans un enregistrement DB séparé. Laissez le champ vide pour le conserver.")}
          </ControlNotice>
        )}
      {props.spec.endpoint === "credits" && tab === "prix" && (
        <PricingHelp
          draft={draft}
          onApply={(values) => setDraft((current: unknown) => ({ ...(current as object), ...values }))}
          provider={props.storageProvider}
        />
      )}
      {props.spec.groups.filter((group) => tabOf(group.title) === tab).map((group) => (
        <FieldGroup
          description={group.description}
          key={group.title}
          title={group.title}
        >
          {group.fields.filter(visible).map((field) => (
            <ServerValue key={field.path} path={`${props.spec.property}.${field.path}`}>
              <DynamicField
                field={field}
                onChange={(value) => update(field.path, value)}
                value={getPath(draft, field.path)}
              />
            </ServerValue>
          ))}
        </FieldGroup>
      ))}
      {props.spec.endpoint === "pwa" && tab === "nom" &&
        getPath(draft, "iconSource") === "URL" &&
        typeof getPath(draft, "iconUrl") === "string" &&
        Boolean(getPath(draft, "iconUrl")) && (
          <FieldGroup
            title={t("Aperçu de l’icône")}
            description={t("Aperçu de l’adresse configurée pour l’application installée.")}
          >
            <BrandAssetPreview
              label={t("Aperçu de l’icône PWA")}
              url={String(getPath(draft, "iconUrl"))}
            />
          </FieldGroup>
        )}
      {props.spec.endpoint === "pwa" && tab === "nom" &&
        getPath(draft, "iconSource") === "UPLOAD" && (
          <FieldGroup
            title={t("Icône dédiée")}
            description={t("Image carrée convertie localement en WebP 512 × 512 avant stockage.")}
          >
            <BrandAssetPicker
              currentUrl={resolveApiUrl("/v2/public/branding/assets/pwa")}
              kind="pwa"
              onUploaded={() => update("iconSource", "UPLOAD")}
              onToast={props.onToast}
            />
          </FieldGroup>
        )}
      <SaveBar
        dirty={dirty}
        onReset={() => setDraft(structuredClone(source))}
        onSave={() => void save()}
        saving={saving}
      />
      </>}
    </div>
  );
}

export function DynamicField(props: {
  field: FieldSpec;
  value: unknown;
  compactBoolean?: boolean;
  hideLabel?: boolean;
  onChange(value: unknown): void;
}) {
  const { field } = props;

  if (field.path === "allowedThemes") {
    const selected = Array.isArray(props.value)
      ? props.value.filter(isAppPalette)
      : [];
    const labels = {
      herbier: t("Herbier"),
      brume: t("Brume"),
      peche: t("Pêche"),
      lilas: t("Lilas"),
    } as const;
    return (
      <div className="control-field span-2">
        {!props.hideLabel && (
          <span className="field-label">
            <span>{t("Palettes proposées aux utilisateurs")}</span>
            <InfoTip label={t("Palettes proposées aux utilisateurs")}>
              {field.description ??
                t("Sélectionnez les palettes accessibles depuis le compte.")}
            </InfoTip>
          </span>
        )}
        <div className="admin-palette-grid">
          {appPalettes.map((palette) => (
            <button
              aria-pressed={selected.includes(palette)}
              className={selected.includes(palette) ? "selected" : ""}
              key={palette}
              onClick={() => {
                const next = selected.includes(palette)
                  ? selected.filter((item) => item !== palette)
                  : [...selected, palette];
                if (next.length) props.onChange(next);
              }}
              type="button"
            >
              <i className={`swatch ${palette}`} />
              <b>{labels[palette]}</b>
              <small>
                {selected.includes(palette) ? t("Disponible") : t("Masquée")}
              </small>
            </button>
          ))}
        </div>
        {!props.hideLabel && (
          <small>{t("Au moins une palette doit rester disponible.")}</small>
        )}
      </div>
    );
  }

  if (field.path === "theme") {
    const labels = {
      herbier: t("Herbier"),
      brume: t("Brume"),
      peche: t("Pêche"),
      lilas: t("Lilas"),
    } as const;
    return (
      <SelectField
        hideLabel={props.hideLabel}
        hint={t("Palette appliquée par défaut aux nouveaux comptes.")}
        label={t("Palette par défaut")}
        onChange={(event) => props.onChange(event.target.value)}
        value={isAppPalette(props.value) ? props.value : "herbier"}
      >
        {appPalettes.map((palette) => (
          <option key={palette} value={palette}>
            {labels[palette]}
          </option>
        ))}
      </SelectField>
    );
  }

  if (field.path === "fileFilterMode")
    return (
      <FileFilterModeControl
        onChange={props.onChange}
        value={
          props.value === "ALLOW" || props.value === "BLOCK"
            ? props.value
            : "DISABLED"
        }
      />
    );

  if (field.kind === "boolean") {
    const permission = /^(can|allow)/u.test(field.path);
    return (
      <ToggleField
        checked={Boolean(props.value)}
        {...(props.compactBoolean ? { compact: true } : {})}
        description={field.description ?? ""}
        label={field.label}
        offLabel={permission ? t("Interdit") : t("Désactivé")}
        onChange={props.onChange}
        onLabel={permission ? t("Autorisé") : t("Activé")}
      />
    );
  }

  if (field.kind === "select")
    return (
      <SelectField
        hideLabel={props.hideLabel}
        hint={field.description}
        label={field.label}
        onChange={(event) =>
          props.onChange(
            field.nullable && event.target.value === ""
              ? null
              : event.target.value,
          )
        }
        value={
          props.value === null || props.value === undefined
            ? ""
            : String(props.value)
        }
      >
        {field.options?.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </SelectField>
    );

  if (field.kind === "list")
    return (
      <ChipsField
        hideLabel={props.hideLabel}
        hint={field.description}
        label={field.label}
        normalize={/Extensions$/u.test(field.path) ? (text) => { const bare = text.toLowerCase().replace(/^[*.]+/u, ""); return bare && `.${bare}`; } : /MimeTypes$/u.test(field.path) ? (text) => text.toLowerCase() : undefined}
        problemOf={/Extensions$/u.test(field.path) ? (value) => (/^\.[a-z0-9][a-z0-9._+-]{0,31}$/u.test(value) ? null : t("Extension non reconnue. Exemple : .pdf")) : /MimeTypes$/u.test(field.path) ? (value) => (/^[a-z0-9*.+-]+\/[a-z0-9*.+-]+$/u.test(value) ? null : t("Type non reconnu. Exemples : image/png, video/*")) : undefined}
        onChange={(values) => props.onChange(parseList(values.join(","), props.value))}
        values={Array.isArray(props.value) ? props.value.map(String) : []}
      />
    );

  if (field.kind === "tiers")
    return (
      <TextField
        hideLabel={props.hideLabel}
        hint={field.description}
        label={field.label}
        onChange={(event) => props.onChange(parseTiers(event.target.value))}
        value={
          Array.isArray(props.value)
            ? props.value
                .map((item) => {
                  const tier = item as {
                    minDownloads: number;
                    discountBps: number;
                  };
                  return `${tier.minDownloads}:${tier.discountBps / 100}`;
                })
                .join(", ")
            : ""
        }
      />
    );

  if (field.kind === "bytes")
    return (
      <SizeField
        hideLabel={props.hideLabel}
        hint={field.description}
        label={field.label}
        min={1}
        nullable={field.nullable}
        onChange={(bytes) => props.onChange(bytes)}
        value={typeof props.value === "number" ? props.value : null}
      />
    );

  if (field.kind === "money")
    return (
      <TextField
        hideLabel={props.hideLabel}
        hint={field.description ?? t("Montant réel dans la devise configurée.")}
        label={field.label}
        unit={field.unit}
        min={field.min}
        onChange={(event) =>
          props.onChange(
            event.target.value === "" && field.nullable
              ? null
              : Math.round(Number(event.target.value) * 1_000_000),
          )
        }
        step={field.step ?? 0.000001}
        type="number"
        value={
          typeof props.value === "number"
            ? round(props.value / 1_000_000, 6)
            : ""
        }
      />
    );

  if (field.kind === "number")
    return (
      <TextField
        hideLabel={props.hideLabel}
        hint={field.description}
        label={field.label}
        unit={field.unit}
        max={field.max}
        min={field.min}
        onChange={(event) =>
          props.onChange(
            event.target.value === "" && field.nullable
              ? null
              : Number(event.target.value),
          )
        }
        step={field.step ?? 1}
        type="number"
        value={typeof props.value === "number" ? props.value : ""}
      />
    );

  return (
    <TextField
      autoComplete={field.path === "password" ? "new-password" : undefined}
      hideLabel={props.hideLabel}
      hint={field.description}
      label={field.label}
      onChange={(event) =>
        props.onChange(
          event.target.value === "" && field.nullable
            ? null
            : event.target.value,
        )
      }
      type={
        field.path === "password"
          ? "password"
          : field.kind === "url"
            ? "url"
            : field.kind === "color"
              ? "color"
              : "text"
      }
      value={
        props.value === null || props.value === undefined
          ? ""
          : String(props.value)
      }
    />
  );
}

/** Contextual help for pricing: a live worked example and the main storage's public reference prices. */
function PricingHelp(props: { draft: unknown; provider: StorageSummary["provider"] | undefined; onApply(values: Record<string, number>): void }) {
  const num = (path: string) => Number(getPath(props.draft, path) ?? 0) || 0;
  const currency = String(getPath(props.draft, "currency") ?? "EUR");
  const money = (micros: number, code = currency) =>
    new Intl.NumberFormat(intlLocale(), { style: "currency", currency: code, minimumFractionDigits: 2, maximumFractionDigits: micros > 0 && micros < 1_000_000 ? 4 : 2 }).format(micros / 1_000_000);
  // Worked example: 1 GiB kept 7 days and downloaded 3 times (operations: ~1 write per 16 MiB part, 1 read per download).
  const parts = 64;
  const raw =
    num("uploadGiBMicros") +
    (num("storageGiBMonthMicros") * 7) / 30 +
    num("downloadGiBMicros") * 3 +
    num("fixedTransferMicros") +
    (num("classAOperationsPerMillionMicros") * (parts + 2)) / 1_000_000 +
    (num("classBOperationsPerMillionMicros") * 3) / 1_000_000;
  const example = Math.max(raw, num("minimumChargeMicros"));
  const displayMode = String(getPath(props.draft, "displayMode") ?? "CURRENCY");
  const tokenValue = num("microsPerToken");
  const tokenName = String(getPath(props.draft, "tokenName") ?? "jeton");
  const tokenOne = tokenName.replace(/s$/u, "");
  const tokenMany = /[sx]$/u.test(tokenName) ? tokenName : `${tokenName}s`;
  const tokenSymbol = String(getPath(props.draft, "tokenSymbol") ?? "");
  const tokens = (micros: number) => tokenValue > 0 ? `${(micros / tokenValue).toLocaleString(intlLocale(), { maximumFractionDigits: 2 })} ${tokenSymbol || tokenMany}` : "—";
  const perUnit = tokenValue > 0 ? (1_000_000 / tokenValue).toLocaleString(intlLocale(), { maximumFractionDigits: 2 }) : "—";
  const preset = pricingPresetFor(props.provider);
  const rows: Array<[keyof NonNullable<typeof preset>["values"], string, string]> = [
    ["storageGiBMonthMicros", t("Stockage"), t("par Gio et par mois")],
    ["downloadGiBMicros", t("Sortie (téléchargement)"), t("par Gio")],
    ["uploadGiBMicros", t("Entrée (envoi)"), t("par Gio")],
    ["classAOperationsPerMillionMicros", t("Écritures"), t("par million")],
    ["classBOperationsPerMillionMicros", t("Lectures"), t("par million")],
  ];
  return (
    <section className="pricing-help">
      <div className="pricing-bridge">
        <span className="pricing-help-label">{t("Comment les montants s’enchaînent")}</span>
        <ol>
          <li><b>{t("Prix saisis en {currency}", { currency })}</b><small>{t("Toutes les grilles ci-dessous, quel que soit l’affichage.")}</small></li>
          {displayMode === "TOKENS" ? <li><b>1 {tokenOne}{tokenSymbol ? ` (${tokenSymbol})` : ""} = {money(tokenValue)}</b><small>{t("Soit {perUnit} {tokenMany} pour {money}.", { perUnit, tokenMany, money: money(1_000_000) })}</small></li> : null}
          <li><b>{displayMode === "TOKENS" ? t("Affichés en {tokenMany}", { tokenMany }) : displayMode === "HIDDEN" ? t("Montants masqués") : t("Affichés en {currency}", { currency })}</b><small>{displayMode === "HIDDEN" ? t("Les coûts sont calculés et suivis, mais les utilisateurs ne voient aucun montant.") : displayMode === "TOKENS" ? t("Les utilisateurs voient des jetons ; vous gardez les prix en devise.") : t("Les utilisateurs voient les montants dans la devise.")}</small></li>
        </ol>
      </div>
      <div className="pricing-example">
        <span className="pricing-help-label">{t("Exemple avec ces réglages")}</span>
        <strong>{money(example)}{displayMode === "TOKENS" ? <em> · {tokens(example)}</em> : null}</strong>
        <small>{example > raw ? t("pour 1 Gio gardé 7 jours et téléchargé 3 fois (minimum de facturation appliqué).") : t("pour 1 Gio gardé 7 jours et téléchargé 3 fois.")}</small>
      </div>
      {preset ? (
        <div className="pricing-reference">
          <header>
            <span className="pricing-help-label">{t("Prix de référence du stockage principal")}</span>
            <b>{preset.label}</b>
          </header>
          <dl>
            {rows.map(([key, label, unit]) => (
              <div key={key}>
                <dt>{label} <small>{unit}</small></dt>
                <dd>{money(preset.values[key], preset.currency)}</dd>
              </div>
            ))}
          </dl>
          {preset.notes.map((note) => <p className="pricing-note" key={note}>{note}</p>)}
          <p className="pricing-warning">
            <Icon name="info" />{" "}{currency !== "USD" ? t("Grille publique relevée en {recordedAt}, en dollars US : elle peut être inexacte ou datée. Les montants sont copiés tels quels en {currency}, sans conversion.", { recordedAt: preset.recordedAt, currency }) : t("Grille publique relevée en {recordedAt}, en dollars US : elle peut être inexacte ou datée. Les montants sont copiés tels quels.", { recordedAt: preset.recordedAt })}{" "}
            <a href={preset.sourceUrl} rel="noreferrer" target="_blank">{t("Vérifier chez le fournisseur")}</a>
          </p>
          <ConfirmButton
            confirmLabel={t("Remplacer les 5 coûts ci-dessus")}
            icon="download"
            label={t("Utiliser ces coûts")}
            onConfirm={() => props.onApply({ ...preset.values })}
            variant="secondary"
          />
        </div>
      ) : (
        <div className="pricing-reference is-empty">
          <span className="pricing-help-label">{t("Prix de référence")}</span>
          <small>{props.provider ? t("Stockage auto-hébergé ou personnalisé : renseignez vos propres coûts.") : t("Configurez d’abord le stockage pour voir les prix de référence de son fournisseur.")}</small>
        </div>
      )}
    </section>
  );
}
