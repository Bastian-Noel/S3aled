/**
 * Options of a send (protection, integrity, expiry, downloads). One component for the "Envoyer" page and for the page
 * of a guest link, so both always offer the same controls.
 */
import { rich, t, tn } from "./i18n";
import { useRef, type ReactNode, type RefObject } from "react";
import { Icon } from "./components/icon";
import { ChoiceCards, SettingToggleCard } from "./design/components";
import { GooeyPill } from "./design/gooey";
import type { InterfaceConfig } from "./upload-api";

export type IntegrityChoice = "strong" | "fast" | "none";

/** The part of the interface configuration these options depend on. */
export interface SendSettingsConfig {
  capabilities: Pick<InterfaceConfig["capabilities"], "useEncryption" | "createZip" | "disableIntegrity" | "unlimitedDownloads">;
  constraints: { upload: Pick<InterfaceConfig["constraints"]["upload"], "encryptionPolicy" | "integrityPolicy" | "requiredIntegrityMode"> };
}

const expiryChoices = [1, 7, 14, 30, 90];
const expiryChoiceLabel = (days: number) =>
  days === 90 ? t("3 mois") : tn(days, "{days} jour || {days} jours", { days });
const downloadChoices = [1, 3, 10, 50];
/** Proposed values within the limit; a limit below the last one is itself proposed (1, 7, then "10 jours" for a limit of 10). */
const within = (choices: number[], max: number | null) =>
  max === null || max > choices.at(-1)! ? choices : [...choices.filter((value) => value < max), Math.max(1, max)];
export const expiryOptions = (maxDays: number) => within(expiryChoices, maxDays);
export const downloadOptions = (maxDownloads: number | null) => within(downloadChoices, maxDownloads);

export function toIntegrityMode(value: IntegrityChoice): "none" | "sha256" | "crc32c" {
  return value === "strong" ? "sha256" : value === "fast" ? "crc32c" : "none";
}

export const INTEGRITY_INFO = {
  text: t("Forte calcule une empreinte SHA-256 complète. Rapide utilise CRC32C avec moins de calcul. Aucune retire ce contrôle additionnel lorsqu’il est autorisé."),
  cursorLabel: t("Intégrité"),
};
const INTEGRITY_OPTIONS = [
  { value: "strong", label: t("Forte"), text: t("SHA-256, le plus sûr"), tone: "positive" },
  { value: "fast", label: t("Rapide"), text: t("CRC32C, plus léger"), tone: "warning" },
  { value: "none", label: t("Aucune"), text: t("Pas de vérification"), tone: "danger" },
] as const;
/** The file checks the account (or the link) allows. */
export function integrityOptions(rules: { policy: "ALLOWED" | "FORBIDDEN" | "REQUIRED" | undefined; required: "none" | "sha256" | "crc32c" | null | undefined; canDisable: boolean }) {
  return INTEGRITY_OPTIONS.filter(({ value }) => {
    if (rules.required) return toIntegrityMode(value) === rules.required;
    if (rules.policy === "FORBIDDEN") return value === "none";
    return value !== "none" || (rules.policy !== "REQUIRED" && rules.canDisable);
  });
}

export function FeatureIcon({
  kind,
}: {
  kind: "encryption" | "archive" | "integrity";
}) {
  const name = kind === "encryption" ? "lock" : kind === "archive" ? "file-zip" : "shield-check";
  return (
    <span aria-hidden="true" className={`state-icon feature-icon ${kind}`}>
      <Icon name={name} />
    </span>
  );
}

function DefaultHint(props: { isDefault: boolean; label: string | null; adminEditable: boolean; onReset(): void }) {
  if (!props.label) return null;
  // Transfer defaults are set by the administration (Valeurs par défaut), not by each user.
  if (props.isDefault)
    return props.adminEditable ? (
      <a className="default-hint" data-cursor="navigate" data-cursor-icon="→" data-cursor-label={t("Modifier dans l’administration")} href="/admin">
        {t("Par défaut : {label}", { label: props.label })}
      </a>
    ) : (
      <span className="default-hint is-static" data-tooltip={t("Valeur fixée par l’administration")}>{t("Par défaut : {label}", { label: props.label })}</span>
    );
  return (
    <button className="default-hint is-reset" data-cursor="select" data-cursor-icon="↻" data-cursor-label={t("Rétablir")} onClick={props.onReset} type="button">
      <Icon name="refresh" />{" "}{t("Rétablir {label}", { label: props.label })}
    </button>
  );
}

export function SendSettings(props: {
  config: SendSettingsConfig | null;
  encryption: boolean;
  zip: boolean;
  integrity: IntegrityChoice;
  days: number | null;
  customDays: boolean;
  downloads: number | null;
  customDownloads: boolean;
  maxDays: number;
  maxDownloads: number | null;
  /** The user's own defaults (Paramètres → préférences d'envoi), already clamped to the account limits. */
  defaultDays: number | null;
  defaultDownloads: number | null | undefined;
  adminEditable: boolean;
  invalid: boolean;
  onEncryption(): void;
  onZip(): void;
  onIntegrity(value: IntegrityChoice): void;
  onDays(value: number | null, custom: boolean): void;
  onDownloads(value: number | null, custom: boolean): void;
  hasFiles: boolean;
  /** Page of a guest link: the limits come from the link, costs are not the visitor's concern. */
  guest?: { chooseDays: boolean; chooseDownloads: boolean };
  /** Page of a file request: the files go to its owner, there is no share to set up. */
  deposit?: boolean;
  /** Last card of the section: the recipient. */
  children?: ReactNode;
}) {
  const limitedBy = props.guest ? t("ce lien") : t("votre compte");
  const advancedAllowed = true;
  const daysInput = useRef<HTMLInputElement>(null);
  const downloadsInput = useRef<HTMLInputElement>(null);
  const focusSoon = (input: RefObject<HTMLInputElement | null>) => window.setTimeout(() => { input.current?.focus(); input.current?.select(); }, 40);
  const encryptionPolicy = props.config?.constraints.upload.encryptionPolicy;
  // Never show an option that cannot be chosen; one imposed by a rule stays, to say so.
  const encryptionVisible = encryptionPolicy === "REQUIRED" || (encryptionPolicy !== "FORBIDDEN" && props.config?.capabilities.useEncryption.allowed !== false);
  const encryptionLocked =
    !props.config ||
    encryptionPolicy === "FORBIDDEN" ||
    encryptionPolicy === "REQUIRED" ||
    !props.config.capabilities.useEncryption.allowed;
  const zipLocked = props.config
    ? !props.config.capabilities.createZip.allowed
    : false;
  const zipVisible = !zipLocked;
  const requiredIntegrity =
    props.config?.constraints.upload.requiredIntegrityMode;
  const integrityPolicy = props.config?.constraints.upload.integrityPolicy;
  const integrityVisible = integrityPolicy !== "FORBIDDEN";
  const protectionVisible =
    encryptionVisible || zipVisible || integrityVisible;
  // Say why a control cannot be changed instead of only greying it out.
  const encryptionNote = encryptionPolicy === "REQUIRED"
    ? t("Imposé par {limitedBy}", { limitedBy })
    : props.config && !props.config.capabilities.useEncryption.allowed
      ? t("Non disponible sur {limitedBy}", { limitedBy })
      : null;
  const daysIsDefault = !props.customDays && props.days === props.defaultDays;
  const downloadsIsDefault = !props.customDownloads && props.downloads === props.defaultDownloads;
  if (props.guest && !protectionVisible && !props.guest.chooseDays && !props.guest.chooseDownloads && !props.children) return null;
  return (
    <section
      className={`settings ${props.invalid ? "validation-error" : ""}`}
      id="settings"
    >
      <header className="section-heading reveal is-visible">
        <div>
          <h2 className="reveal-lines" data-cursor-text>
            <span>{props.deposit ? rich(t("Options <0>du dépôt</0>"), [(text) => <em>{text}</em>]) : rich(t("Options <0>du partage</0>"), [(text) => <em>{text}</em>])}</span>
          </h2>
          <div className="settings-heading-actions">
            <p data-cursor-text>{props.deposit ? t("Comment vos fichiers sont préparés et contrôlés.") : t("Protection, contrôle des fichiers, durée du lien, téléchargements et destinataire.")}</p>
          </div>
        </div>
      </header>
      {advancedAllowed && protectionVisible && (
        <article className="settings-card reveal is-visible">
          <div className="card-intro">
            <div>
              <h3>{t("Protection")}</h3>
              <p>{t("Ce qui est fait aux fichiers avant leur envoi.")}</p>
            </div>
          </div>
          <div className="settings-content">
            {encryptionVisible && (
              <SettingToggleCard
                checked={props.encryption}
                description={props.deposit ? t("Seule la personne qui demande ces fichiers pourra les ouvrir") : t("AES-256-GCM, la clé ne quitte jamais votre navigateur")}
                icon={<FeatureIcon kind="encryption" />}
                id="setting-encryption"
                info={{
                  title: t("Chiffrement de bout en bout"),
                  text: props.deposit
                    ? t("Vos fichiers sont chiffrés dans votre navigateur avant leur envoi, pour la clé de la personne qui les demande. Le serveur ne peut pas les lire.")
                    : t("Le fichier est chiffré localement avant son envoi. La clé reste dans le navigateur et n’est jamais envoyée en clair au serveur."),
                  cursorLabel: t("Clé locale"),
                }}
                lockedReason={encryptionLocked ? (encryptionNote ?? t("Non modifiable sur {limitedBy}", { limitedBy })) : null}
                onToggle={props.onEncryption}
                title={t("Chiffrement de bout en bout")}
              />
            )}
            {zipVisible && (
              <SettingToggleCard
                checked={props.zip}
                description={
                  !props.hasFiles
                    ? (props.zip ? t("Sera appliqué dès l’ajout des fichiers : un seul téléchargement") : t("Choisissez maintenant, appliqué dès l’ajout des fichiers"))
                    : props.zip ? t("Un seul téléchargement pour le destinataire") : t("Fichiers conservés séparément")
                }
                icon={<FeatureIcon kind="archive" />}
                id="setting-zip"
                lockedReason={zipLocked ? t("Non modifiable sur {limitedBy}", { limitedBy }) : null}
                onLabel={t("Activée")}
                offLabel={t("Désactivée")}
                onToggle={props.onZip}
                title={t("Archive ZIP")}
              />
            )}
            {integrityVisible && <ChoiceCards
              description={t("Vérifier que les données reçues sont identiques.")}
              disabled={!props.config}
              icon={<FeatureIcon kind="integrity" />}
              id="setting-integrity"
              info={INTEGRITY_INFO}
              note={requiredIntegrity ? t("Imposée par {limitedBy}", { limitedBy }) : null}
              onChange={props.onIntegrity}
              options={integrityOptions({ policy: integrityPolicy, required: requiredIntegrity, canDisable: props.config?.capabilities.disableIntegrity.allowed !== false })}
              title={t("Intégrité des fichiers")}
              value={props.integrity}
            />}
          </div>
        </article>
      )}
      {(!props.guest || props.guest.chooseDays || props.guest.chooseDownloads) && <article className="settings-card life-card reveal is-visible">
        <div className="card-intro">
          <div>
            <h3>{t("Durée et téléchargements")}</h3>
            <p>{t("Combien de temps et combien de fois le lien fonctionne.")}</p>
          </div>
        </div>
        <div className="settings-content">
          {(!props.guest || props.guest.chooseDays) && <div className="choice-block" id="setting-expiry">
            <div className="choice-title">
              <div>
                <b>{t("Expiration")}</b>
                <small>{props.guest ? tn(props.maxDays, "Jusqu’à {maxDays} jour avec ce lien. || Jusqu’à {maxDays} jours avec ce lien.", { maxDays: props.maxDays }) : t("Une durée plus courte coûte moins cher.")}</small>
              </div>
              <DefaultHint
                adminEditable={props.adminEditable}
                isDefault={daysIsDefault}
                label={props.defaultDays ? t("{defaultDays} jours", { defaultDays: props.defaultDays }) : null}
                onReset={() => props.defaultDays && props.onDays(props.defaultDays, false)}
              />
            </div>
            <div className="chips">
              <GooeyPill watch={`${props.customDays}:${props.days}`} />
              {expiryOptions(props.maxDays).map((value) => {
                const selected = !props.customDays && props.days === value;
                return (
                  <button
                    className={selected ? "selected" : ""}
                    data-cursor="select"
                    data-cursor-icon={selected ? "✓" : "+"}
                    data-cursor-label={expiryChoiceLabel(value)}
                    key={value}
                    onClick={() => props.onDays(value, false)}
                    type="button"
                  >
                    {expiryChoiceLabel(value)}
                  </button>
                );
              })}
              {props.maxDays > expiryOptions(props.maxDays).length && <button
                className={props.customDays ? "selected" : ""}
                data-cursor="open"
                data-cursor-icon={props.customDays ? "✓" : "+"}
                data-cursor-label={t("Personnaliser")}
                onClick={() => { props.onDays(props.days ?? props.defaultDays, true); focusSoon(daysInput); }}
                type="button"
              >
                {t("Personnaliser")}
              </button>}
            </div>
            <div
              className={`custom-field ${props.customDays ? "open" : ""} ${props.customDays && !props.days ? "field-error" : ""}`}
            >
              <label>
                {t("Durée")}{" "}
                <input
                  ref={daysInput}
                  aria-invalid={props.customDays && !props.days}
                  data-cursor-text
                  inputMode="numeric"
                  max={props.maxDays}
                  min="1"
                  onChange={(event) =>
                    props.onDays(
                      event.target.value
                        ? Math.min(
                            props.maxDays,
                            Number(event.target.value.replace(/\D/g, "")),
                          )
                        : null,
                      true,
                    )
                  }
                  placeholder="0"
                  type="text"
                  value={props.days ?? ""}
                />{" "}{t("jours")}
              </label>
              <span className="field-error-message" role="alert">
                {t("Saisissez une valeur entre 1 et {maxDays}.", { maxDays: props.maxDays })}
              </span>
            </div>
          </div>}
          {(!props.guest || props.guest.chooseDownloads) && <div className="choice-block" id="setting-downloads">
            <div className="choice-title">
              <div>
                <b>{t("Nombre maximal de téléchargements")}</b>
                <small>{props.guest ? (props.maxDownloads === null ? t("Sans limite imposée par ce lien.") : t("Jusqu’à {maxDownloads} avec ce lien.", { maxDownloads: props.maxDownloads })) : t("Le coût est réservé jusqu’à cette limite ; ce qui n’est pas téléchargé est rendu.")}</small>
              </div>
              <DefaultHint
                adminEditable={props.adminEditable}
                isDefault={downloadsIsDefault}
                label={props.defaultDownloads === undefined ? null : props.defaultDownloads === null ? t("illimité") : String(props.defaultDownloads)}
                onReset={() => props.defaultDownloads !== undefined && props.onDownloads(props.defaultDownloads, false)}
              />
            </div>
            <div className="chips">
              <GooeyPill watch={`${props.customDownloads}:${props.downloads}`} />
              {downloadOptions(props.maxDownloads).map((value) => {
                const selected =
                  !props.customDownloads && props.downloads === value;
                return (
                  <button
                    className={selected ? "selected" : ""}
                    data-cursor="select"
                    data-cursor-icon={selected ? "✓" : "+"}
                    data-cursor-label={tn(value, "{value} téléchargement || {value} téléchargements", { value })}
                    key={value}
                    onClick={() => props.onDownloads(value, false)}
                    type="button"
                  >
                    {value}
                  </button>
                );
              })}
              {props.config?.capabilities.unlimitedDownloads.allowed !== false && <button
                className={
                  !props.customDownloads && props.downloads === null
                    ? "selected"
                    : ""
                }
                data-cursor="select"
                data-cursor-icon={
                  !props.customDownloads && props.downloads === null ? "✓" : "+"
                }
                data-cursor-label={t("Illimité")}
                onClick={() => props.onDownloads(null, false)}
                type="button"
              >
                {t("Illimité")}
              </button>}
              {(props.maxDownloads === null || props.maxDownloads > downloadOptions(props.maxDownloads).length) && <button
                className={props.customDownloads ? "selected" : ""}
                data-cursor="open"
                data-cursor-icon={props.customDownloads ? "✓" : "+"}
                data-cursor-label={t("Personnaliser")}
                onClick={() => { props.onDownloads(props.downloads ?? props.defaultDownloads ?? props.maxDownloads ?? 10, true); focusSoon(downloadsInput); }}
                type="button"
              >
                {t("Personnaliser")}
              </button>}
            </div>
            <div
              className={`custom-field ${props.customDownloads ? "open" : ""} ${props.customDownloads && props.downloads === null ? "field-error" : ""}`}
            >
              <label>
                {t("Limite")}{" "}
                <input
                  ref={downloadsInput}
                  aria-invalid={
                    props.customDownloads && props.downloads === null
                  }
                  data-cursor-text
                  inputMode="numeric"
                  max={props.maxDownloads ?? 1_000_000}
                  min="1"
                  onChange={(event) =>
                    props.onDownloads(
                      event.target.value
                        ? Math.min(
                            props.maxDownloads ?? 1_000_000,
                            Number(event.target.value.replace(/\D/g, "")),
                          )
                        : null,
                      true,
                    )
                  }
                  placeholder="0"
                  type="text"
                  value={props.downloads ?? ""}
                />{" "}{t("téléchargements")}
              </label>
              <span className="field-error-message" role="alert">
                {t("Saisissez une valeur autorisée.")}
              </span>
            </div>
          </div>}
        </div>
      </article>}
      {props.children}
    </section>
  );
}

