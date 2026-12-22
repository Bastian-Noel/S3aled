import { rich, t } from "./i18n";
import type { LimitsV2 } from "@s3aled/contracts";
import type { AdminSectionKey } from "./control-api";
import { FieldGroup, InfoTip, SizeField, TextField, ToggleField } from "./control-fields";
import { formatSize } from "./upload-model";
import { adminValueLabels } from "./i18n-catalog";
import { adminConfigSpecs, unitFor, type FieldSpec } from "./admin-config-catalog";
import { DynamicField } from "./admin-config-editor";
import { getPath, round } from "./admin-utils";
import { profileParameterHelp, type LimitFieldDefinition } from "./admin-user-inspector";
import { GlyphIcon, Icon } from "./components/icon";

export function booleanStateLabel(path: string, value: boolean): string {
  const permission = /^(can|allow)|Policy$/u.test(path);
  return permission
    ? value
      ? t("Autorisé")
      : t("Interdit")
    : value
      ? t("Activé")
      : t("Désactivé");
}

export function profilePolicyFieldVisible(
  endpoint: AdminSectionKey,
  field: FieldSpec,
  filterMode: string,
): boolean {
  if (endpoint !== "upload-policy") return field.path !== "navigation";
  if (field.path.startsWith("allowed")) return filterMode === "ALLOW";
  if (field.path.startsWith("blocked")) return filterMode === "BLOCK";
  return true;
}

export function ProfileValuePreview(props: { field: FieldSpec; value: unknown }) {
  const translatedOption = props.field.options?.find(
    (option) => option.value === String(props.value ?? ""),
  )?.label;
  const translatedValue =
    translatedOption ?? adminValueLabels[String(props.value)];
  const value = Array.isArray(props.value)
    ? props.value.length
      ? props.value.join(", ")
      : t("Aucune valeur")
    : typeof props.value === "boolean"
      ? booleanStateLabel(props.field.path, props.value)
      : props.value === null
        ? t("Illimité")
        : props.field.path === "fileFilterMode"
          ? (
              {
                DISABLED: t("Tous les fichiers sont acceptés"),
                ALLOW: t("Liste d’autorisations"),
                BLOCK: t("Liste de blocage"),
              } as Record<string, string>
            )[String(props.value)]
          : (translatedValue ?? String(props.value ?? t("Non défini")));
  return (
    <div
      className={`profile-value-preview ${typeof props.value === "boolean" ? (props.value ? "positive" : "negative") : ""}`}
    >
      <strong>{value}</strong>
    </div>
  );
}

export function FileFilterModeControl(props: {
  value: "DISABLED" | "ALLOW" | "BLOCK";
  onChange(value: "DISABLED" | "ALLOW" | "BLOCK"): void;
}) {
  const choices = [
    {
      id: "DISABLED",
      label: t("Tout accepter"),
      description: t("Aucun filtrage par extension ou type MIME."),
    },
    {
      id: "ALLOW",
      label: t("Autoriser une liste"),
      description: t("Seuls les formats indiqués sont acceptés."),
    },
    {
      id: "BLOCK",
      label: t("Bloquer une liste"),
      description: t("Tous les formats sont acceptés sauf ceux indiqués."),
    },
  ] as const;

  return (
    <div
      className="file-filter-mode"
      role="radiogroup"
      aria-label={t("Mode de filtrage des fichiers")}
    >
      {choices.map((choice) => (
        <button
          aria-checked={props.value === choice.id}
          className={props.value === choice.id ? "selected" : ""}
          key={choice.id}
          onClick={() => props.onChange(choice.id)}
          role="radio"
          type="button"
        >
          <i><GlyphIcon glyph={props.value === choice.id ? "✓" : ""} /></i>
          <span>
            <b>{choice.label}</b>
            <small>{choice.description}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

export function ProfilePolicyFieldRow(props: {
  field: FieldSpec;
  policy: Record<string, unknown>;
  overrides: Record<string, unknown>;
  global: boolean;
  onChange(path: string, value: unknown): void;
  onInherit(path: string): void;
}) {
  const overrides = props.overrides ?? {};
  const inherited =
    !props.global &&
    !Object.prototype.hasOwnProperty.call(overrides, props.field.path);
  const value = getPath(props.policy, props.field.path);
  const customize = () =>
    props.onChange(props.field.path, structuredClone(value));
  const filterMode = String(
    getPath(props.policy, "fileFilterMode") ?? "DISABLED",
  );

  return (
    <div
      className={`profile-setting-row ${inherited ? "inherited" : "custom"}`}
    >
      <header>
        <span>
          <b>
            {props.field.label}
            {props.field.description ? (
              <InfoTip label={props.field.label}>
                {props.field.description}
              </InfoTip>
            ) : null}
          </b>
          <small>
            {inherited
              ? t("Valeur héritée des paramètres globaux")
              : props.global
                ? t("Valeur globale")
                : t("Exception personnalisée")}
          </small>
        </span>
        {!props.global && (
          <button
            className="profile-customize"
            onClick={() =>
              inherited ? customize() : props.onInherit(props.field.path)
            }
            type="button"
          >
            {inherited ? t("Personnaliser") : t("Revenir à l’héritage")}
          </button>
        )}
      </header>
      {inherited ? (
        <ProfileValuePreview field={props.field} value={value} />
      ) : props.field.path === "fileFilterMode" ? (
        <FileFilterModeControl
          onChange={(next) => props.onChange(props.field.path, next)}
          value={filterMode as "DISABLED" | "ALLOW" | "BLOCK"}
        />
      ) : (
        <DynamicField
          compactBoolean={props.field.kind === "boolean"}
          field={props.field}
          hideLabel
          onChange={(next) => props.onChange(props.field.path, next)}
          value={value}
        />
      )}
    </div>
  );
}

export function ProfileLimitRow(props: {
  field: LimitFieldDefinition;
  value: LimitsV2[keyof LimitsV2] | undefined;
  base: LimitsV2[keyof LimitsV2];
  ceiling: LimitsV2[keyof LimitsV2];
  isBase: boolean;
  isCeiling: boolean;
  onChange(value: LimitsV2[keyof LimitsV2] | undefined): void;
}) {
  const custom = props.isBase || props.value !== undefined;
  const current = props.isBase
    ? props.value !== undefined
      ? props.value
      : props.base
    : props.value;

  const updateNumber = (raw: string) => {
    if (props.field.nullable && raw === "") props.onChange(null);
    else {
      const value = Number(raw);
      props.onChange(
        props.field.kind === "bytes"
          ? Math.round(value * 1024 ** 3)
          : props.field.kind === "money"
            ? Math.round(value * 1_000_000)
            : Math.round(value),
      );
    }
  };

  const display =
    props.field.kind === "bytes" && typeof current === "number"
      ? round(current / 1024 ** 3, 3)
      : props.field.kind === "money" && typeof current === "number"
        ? round(current / 1_000_000, 6)
        : current;

  const numericMaximum =
    !props.isBase && !props.isCeiling && typeof props.ceiling === "number"
      ? props.field.kind === "bytes"
        ? props.ceiling / 1024 ** 3
        : props.field.kind === "money"
          ? props.ceiling / 1_000_000
          : props.ceiling
      : undefined;

  const formatLimitValue = (value: LimitsV2[keyof LimitsV2]) =>
    value === null
      ? t("Illimité")
      : typeof value === "boolean"
        ? booleanStateLabel(props.field.key, value)
        : props.field.kind === "bytes" && typeof value === "number"
          ? formatSize(value)
          : props.field.kind === "money" && typeof value === "number"
            ? t("{round} crédits", { round: round(value / 1_000_000, 6) })
            : String(value);

  const inheritedValue = formatLimitValue(props.base);

  return (
    <div className={`profile-setting-row ${props.isBase || props.isCeiling ? "base" : custom ? "custom" : "inherited"}`}>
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
          {props.isCeiling ? (
            <small>{t("Plafond global")}</small>
          ) : props.isBase ? null : custom ? (
            <small>{rich(t("<0>Personnalisé</0> défaut : {inheritedValue}", { inheritedValue }), [(text) => <em className="profile-chip is-custom">{text}</em>])}</small>
          ) : (
            <small><em className="profile-chip">{t("Hérité")}</em></small>
          )}
        </span>
        {!props.isBase && (
          <button
            className="profile-customize"
            data-cursor={custom ? "remove" : "add"}
            data-cursor-label={custom ? t("Revenir à {inheritedValue}", { inheritedValue }) : t("Personnaliser pour ce profil")}
            onClick={() => props.onChange(custom ? undefined : props.base)}
            type="button"
          >
            <Icon name={custom ? "refresh" : "plus"} />
            {custom ? t("Rétablir") : t("Personnaliser")}
          </button>
        )}
      </header>
      {custom &&
        (props.field.kind === "boolean" ? (
          <ToggleField
            checked={Boolean(current)}
            compact
            description={
              props.isCeiling
                ? t("Autorisation maximale")
                : props.isBase
                  ? t("Valeur commune")
                  : t("Valeur spécifique au profil")
            }
            disabled={!props.isCeiling && props.ceiling === false}
            label={props.field.label}
            offLabel={t("Interdit")}
            onChange={(value) => props.onChange(value)}
            onLabel={t("Autorisé")}
          />
        ) : props.field.kind === "bytes" ? (
          <SizeField
            hideLabel
            hint={props.isCeiling ? t("Borne absolue appliquée à tous les comptes.") : props.isBase ? t("Valeur appliquée par défaut à chaque compte.") : t("Valeur commune maximale : {ceiling}", { ceiling: formatLimitValue(props.ceiling) })}
            label={props.field.label}
            {...(typeof numericMaximum === "number" ? { max: Math.round(numericMaximum * 1024 ** 3) } : {})}
            min={0}
            nullable={props.field.nullable}
            onChange={(bytes) => props.onChange(bytes as LimitsV2[keyof LimitsV2])}
            placeholder={props.field.nullable ? t("Illimité") : undefined}
            value={typeof current === "number" ? current : null}
          />
        ) : (
          <TextField
            hideLabel
            hint={
              props.isCeiling
                ? t("Borne absolue appliquée à tous les comptes.")
                : props.isBase
                  ? t("Valeur appliquée par défaut à chaque compte.")
                  : t("Valeur commune maximale : {ceiling}", { ceiling: formatLimitValue(props.ceiling) })
            }
            label={props.field.label}
            unit={props.field.kind === "money" ? t("crédits") : unitFor(props.field.key, "number")}
            max={numericMaximum}
            min={0}
            onChange={(event) => updateNumber(event.target.value)}
            step={props.field.kind === "number" ? 1 : 0.001}
            type="number"
            value={current === null ? "" : String(display ?? "")}
          />
        ))}
      {!custom && (
        <div
          className={`profile-value-preview ${typeof props.base === "boolean" ? (props.base ? "positive" : "negative") : ""}`}
        >
          <strong>{inheritedValue}</strong>
        </div>
      )}
    </div>
  );
}
